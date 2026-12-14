-- Reopened chats (Trello #158, #159).
-- 1. The "opened again" / "declined" notification carries item_id, so the
--    inbox puts it in the post's thread instead of "Övrigt".
-- 2. close_reopened_conversation(): either person can close a reopened chat
--    again. Only reopened_at is cleared; the post's own state is untouched.
-- 3. Already-sent notifications without item_id get it from the conversation.

CREATE OR REPLACE FUNCTION public.respond_conversation_reopen(p_conversation_id uuid, p_approve boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_conv record;
  v_item record;
  v_is_participant boolean;
  v_requester uuid;
  v_url text;
  v_secret text;
  v_responder_name text;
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

  IF v_conv.reopen_requested_by IS NULL THEN
    RAISE EXCEPTION 'No pending reopen request' USING ERRCODE = 'P0002';
  END IF;
  IF v_conv.reopen_requested_by = auth.uid() THEN
    RAISE EXCEPTION 'Cannot respond to your own request' USING ERRCODE = '42501';
  END IF;

  v_requester := v_conv.reopen_requested_by;

  IF p_approve THEN
    UPDATE public.conversations
      SET reopened_at = now(),
          reopen_requested_by = NULL,
          reopen_requested_at = NULL,
          reopen_request_comment = NULL
      WHERE id = p_conversation_id;
  ELSE
    UPDATE public.conversations
      SET reopen_requested_by = NULL,
          reopen_requested_at = NULL,
          reopen_request_comment = NULL
      WHERE id = p_conversation_id;
  END IF;

  SELECT title, item_type INTO v_item FROM public.items WHERE id = v_conv.item_id;

  SELECT coalesce(nullif(trim(coalesce(first_name,'') || ' ' || coalesce(last_name,'')), ''), 'Den andra parten')
    INTO v_responder_name FROM public.profiles WHERE id = auth.uid();

  PERFORM public.create_notification(
    p_user_id => v_requester,
    p_type    => 'conversation_reopen_responded',
    p_payload => jsonb_build_object(
      'title', CASE WHEN p_approve
        THEN v_responder_name || ' har öppnat konversationen om "' || coalesce(v_item.title,'') || '" igen.'
        ELSE v_responder_name || ' avböjde din förfrågan om att öppna konversationen om "' || coalesce(v_item.title,'') || '" igen.'
      END,
      'item_id', v_conv.item_id, 'item_title', v_item.title, 'conversation_id', p_conversation_id, 'approved', p_approve,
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
        'userId', v_requester, 'type', 'conversation_reopen_responded',
        'data', jsonb_build_object(
          'itemTitle', v_item.title, 'itemType', v_item.item_type,
          'conversationId', p_conversation_id, 'responderName', v_responder_name,
          'isApproved', p_approve
        )
      )
    );
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.close_reopened_conversation(p_conversation_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.conversation_participants
    WHERE conversation_id = p_conversation_id AND user_id = (SELECT auth.uid())
  ) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  UPDATE public.conversations
    SET reopened_at = NULL
    WHERE id = p_conversation_id AND reopened_at IS NOT NULL;
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.close_reopened_conversation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_reopened_conversation(uuid) TO authenticated;

UPDATE public.notifications n
   SET payload = n.payload || jsonb_build_object('item_id', c.item_id)
  FROM public.conversations c
 WHERE n.type = 'conversation_reopen_responded'
   AND NOT (n.payload ? 'item_id')
   AND c.id::text = n.payload->>'conversation_id'
   AND c.item_id IS NOT NULL;
