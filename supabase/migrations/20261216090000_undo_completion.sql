-- Trello #161: the owner can undo a completed pif or wish ("Ångra genomförd"),
-- within 30 days of completion (decided by Fredrik 2026-12-15).
-- Pif: the post is active again with nobody chosen; the person who was chosen
--      goes back in the queue (like "Återpublicera"). Their rating is removed.
-- Wish: the wish is open again; chosen helpers stay chosen and keep their
--      handover confirmations; ratings they gave are removed.
-- The post's chats open again (a system note in each), and everyone who was
-- chosen gets a notification.

CREATE OR REPLACE FUNCTION public.undo_completion(p_item_id bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_owner uuid; v_type text; v_status text; v_completed timestamptz; v_title text;
  v_is_wish boolean;
  v_chosen uuid[];
  v_user uuid;
  v_conv record;
  v_note text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;

  SELECT user_id, lower(coalesce(item_type, 'offer')), coalesce(pif_status, 'active'), completed_at, title
    INTO v_owner, v_type, v_status, v_completed, v_title
    FROM public.items WHERE id = p_item_id FOR UPDATE;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'Item not found' USING ERRCODE = 'P0002'; END IF;
  IF v_uid <> v_owner THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501'; END IF;
  IF v_status <> 'completed' THEN RAISE EXCEPTION 'Item is not completed' USING ERRCODE = '22023'; END IF;
  IF v_completed IS NULL OR v_completed < now() - interval '30 days' THEN
    RAISE EXCEPTION 'undo_window_expired' USING ERRCODE = '22023';
  END IF;
  v_is_wish := v_type IN ('request', 'wish');

  SELECT coalesce(array_agg(user_id), '{}') INTO v_chosen
    FROM public.interests WHERE item_id = p_item_id AND status = 'selected' AND user_id <> v_owner;

  UPDATE public.items
     SET pif_status = 'active',
         completed_at = NULL,
         piffer_confirmed_handoff = false,
         receiver_confirmed_receipt = false,
         piffer_overruled = false,
         stale_reminder_stage = 0,
         stale_reminder_clock_start = now()
   WHERE id = p_item_id;

  IF v_is_wish THEN
    UPDATE public.interests
       SET owner_rating = NULL, owner_rating_comment = NULL
     WHERE item_id = p_item_id;
  ELSE
    UPDATE public.interests
       SET status = 'pending', selected_at = NULL,
           receiver_rating = NULL, rating_comment = NULL
     WHERE item_id = p_item_id AND status IN ('selected', 'not_selected');
    UPDATE public.interests
       SET receiver_rating = NULL, rating_comment = NULL
     WHERE item_id = p_item_id AND receiver_rating IS NOT NULL;
  END IF;

  v_note := CASE WHEN v_is_wish
    THEN 'Önskan är öppen igen. Önskaren har ångrat att den var uppfylld.'
    ELSE 'Piffen är inte längre markerad som genomförd. Givaren har ångrat det, så konversationen är öppen igen.' END;

  FOR v_conv IN
    SELECT id FROM public.conversations WHERE item_id = p_item_id
  LOOP
    UPDATE public.conversations
       SET closed_at = NULL, reopened_at = NULL,
           reopen_requested_by = NULL, reopen_requested_at = NULL, reopen_request_comment = NULL
     WHERE id = v_conv.id;
    BEGIN
      INSERT INTO public.messages (conversation_id, sender_id, content, is_system_message)
        VALUES (v_conv.id, v_owner, v_note, true);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'undo_completion note %: %', v_conv.id, SQLERRM;
    END;
  END LOOP;

  FOREACH v_user IN ARRAY v_chosen LOOP
    PERFORM public.create_notification(
      p_user_id => v_user,
      p_type    => 'completion_undone',
      p_payload => jsonb_build_object(
        'title', CASE WHEN v_is_wish
          THEN 'Önskan "' || coalesce(v_title, '') || '" är öppen igen.'
          ELSE '"' || coalesce(v_title, '') || '" är inte längre markerad som piffad.' END,
        'content', CASE WHEN v_is_wish
          THEN 'Önskaren har ångrat att den var uppfylld.'
          ELSE 'Givaren har ångrat det. Du står kvar i kön.' END,
        'action_url', '/item/' || p_item_id::text,
        'reference_id', p_item_id::text, 'reference_type', 'item',
        'item_id', p_item_id, 'item_title', v_title, 'actor_id', v_owner));
  END LOOP;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.undo_completion(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.undo_completion(bigint) TO authenticated;
