-- A3: reopen-conversation lifecycle (Trello A3, 2026-12-15).
-- 1) A completed post's chat can be asked open again at any time (the 7-day window is gone).
-- 2) A reopened chat with no messages for 30 days closes by itself (daily job), with a note in the chat.

CREATE OR REPLACE FUNCTION public.request_conversation_reopen(p_conversation_id uuid, p_comment text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_conv record;
  v_item record;
  v_other_user uuid;
  v_is_participant boolean;
  v_url text;
  v_secret text;
  v_requester_name text;
  v_comment text;
BEGIN
  SELECT * INTO v_conv FROM public.conversations WHERE id = p_conversation_id FOR UPDATE;
  IF v_conv IS NULL THEN
    RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.conversation_participants
    WHERE conversation_id = p_conversation_id AND user_id = auth.uid()
  ) INTO v_is_participant;
  IF NOT v_is_participant THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT id, title, pif_status, completed_at, item_type INTO v_item
  FROM public.items WHERE id = v_conv.item_id FOR UPDATE;

  IF v_item.pif_status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'Item is not completed' USING ERRCODE = '22023';
  END IF;
  IF v_conv.reopened_at IS NOT NULL THEN
    RAISE EXCEPTION 'Conversation is already open' USING ERRCODE = '22023';
  END IF;
  IF v_conv.reopen_requested_by IS NOT NULL AND v_conv.reopen_requested_by <> auth.uid() THEN
    RAISE EXCEPTION 'A reopen request is already pending' USING ERRCODE = '22023';
  END IF;

  v_comment := left(btrim(coalesce(p_comment, '')), 500);
  IF v_comment = '' THEN
    v_comment := NULL;
  END IF;

  UPDATE public.conversations
    SET reopen_requested_by = auth.uid(),
        reopen_requested_at = now(),
        reopen_request_comment = v_comment
    WHERE id = p_conversation_id;

  SELECT user_id INTO v_other_user
  FROM public.conversation_participants
  WHERE conversation_id = p_conversation_id AND user_id <> auth.uid()
  LIMIT 1;

  IF v_other_user IS NULL THEN
    RETURN;
  END IF;

  SELECT coalesce(nullif(trim(coalesce(first_name,'') || ' ' || coalesce(last_name,'')), ''), 'En granne')
    INTO v_requester_name FROM public.profiles WHERE id = auth.uid();

  PERFORM public.create_notification(
    p_user_id => v_other_user,
    p_type    => 'conversation_reopen_requested',
    p_payload => jsonb_build_object(
      'title', v_requester_name || ' vill öppna konversationen om "' || coalesce(v_item.title,'') || '" igen.',
      'item_id', v_item.id, 'item_title', v_item.title,
      'conversation_id', p_conversation_id,
      'reference_id', p_conversation_id::text, 'reference_type', 'conversation',
      'action_url', '/messages?conversation=' || p_conversation_id::text
    )
  );

  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'notification_email_function_url';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'internal_function_secret';
  IF v_url IS NOT NULL AND v_secret IS NOT NULL THEN
    PERFORM net.http_post(
      url => v_url,
      headers => jsonb_build_object('Content-Type','application/json','x-internal-secret', v_secret),
      body => jsonb_build_object(
        'userId', v_other_user, 'type', 'conversation_reopen_requested',
        'data', jsonb_build_object(
          'itemId', v_item.id, 'itemTitle', v_item.title, 'itemType', v_item.item_type,
          'conversationId', p_conversation_id, 'requesterName', v_requester_name,
          'comment', v_comment
        )
      )
    );
  END IF;
END;
$function$;


CREATE OR REPLACE FUNCTION public._close_idle_reopened_conversations()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
  n integer := 0;
BEGIN
  FOR r IN
    SELECT c.id, i.user_id AS owner_id
    FROM public.conversations c
    JOIN public.items i ON i.id = c.item_id
    WHERE c.reopened_at IS NOT NULL
      AND c.closed_at IS NOT NULL
      AND c.reopened_at < now() - interval '30 days'
      AND NOT EXISTS (
        SELECT 1 FROM public.messages m
        WHERE m.conversation_id = c.id AND m.deleted_at IS NULL
          AND m.created_at > now() - interval '30 days')
  LOOP
    BEGIN
      UPDATE public.conversations SET reopened_at = NULL WHERE id = r.id;
      INSERT INTO public.messages (conversation_id, sender_id, content, is_system_message)
      VALUES (r.id, r.owner_id,
        'Konversationen stängdes automatiskt efter 30 dagar utan meddelanden.', true);
      n := n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING '_close_idle_reopened_conversations %: %', r.id, SQLERRM;
    END;
  END LOOP;
  RETURN n;
END;
$function$;

REVOKE ALL ON FUNCTION public._close_idle_reopened_conversations() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'close-idle-reopened-chats') THEN
    PERFORM cron.unschedule('close-idle-reopened-chats');
  END IF;
  PERFORM cron.schedule('close-idle-reopened-chats', '10 6 * * *', 'SELECT public._close_idle_reopened_conversations()');
END $$;
