-- App icon badge (Trello #162): the number on the app icon is the same sum as
-- the Inbox badge in the bottom nav: unread notifications + unread chat
-- messages (counted like useUnreadMessagesCount: others' messages, and system
-- messages aimed at you or at everyone, newer than your last_read_at).
-- send-push reads it (service role) to put the count in each push.
CREATE OR REPLACE FUNCTION public._app_badge_count(p_user_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT (
    (SELECT count(*) FROM public.notifications n
      WHERE n.user_id = p_user_id AND n.read IS NOT TRUE)
    +
    (SELECT count(*)
       FROM public.conversation_participants cp
       JOIN public.messages m ON m.conversation_id = cp.conversation_id
      WHERE cp.user_id = p_user_id
        AND (cp.last_read_at IS NULL OR m.created_at > cp.last_read_at)
        AND CASE WHEN coalesce(m.is_system_message, false)
                 THEN m.target_user_id IS NULL OR m.target_user_id = p_user_id
                 ELSE m.sender_id IS DISTINCT FROM p_user_id END)
  )::integer;
$function$;

REVOKE ALL ON FUNCTION public._app_badge_count(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._app_badge_count(uuid) TO service_role;
