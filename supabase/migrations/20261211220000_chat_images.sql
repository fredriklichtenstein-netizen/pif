-- Photos in chat messages (Trello #156).
--
-- A photo lives in the PRIVATE bucket `chat-images` at
--   <conversation_id>/<sender_id>/<random>.webp
-- and the message points at it with `messages.image_path`. Only the chat's
-- participants can read it (signed URLs), and only while the message is not
-- deleted. A moderator can read the photo of a message someone reported,
-- and nothing else. Image-only messages carry the text '📷 Bild' in
-- `content`, so older app builds and every text-only path (push, inbox
-- preview, email digest) still show something sensible.
--
-- Idempotent: safe to replay on a fresh branch.

-- 1. Column ---------------------------------------------------------------
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS image_path text;
CREATE INDEX IF NOT EXISTS messages_image_path_idx
  ON public.messages (image_path) WHERE image_path IS NOT NULL;

-- 2. Bucket ---------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('chat-images', 'chat-images', false, 5242880,
        ARRAY['image/webp', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO UPDATE
  SET public = false,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 3. Helpers --------------------------------------------------------------
-- Path shape check: <uuid>/<uuid>/<file>
CREATE OR REPLACE FUNCTION public._chat_image_path_ok(p_name text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$
  SELECT p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9._-]{1,100}$';
$$;

-- May the caller upload this path? Own folder, in a chat they are part of.
CREATE OR REPLACE FUNCTION public._chat_image_can_upload(p_name text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public._chat_image_path_ok(p_name)
     AND split_part(p_name, '/', 2) = (SELECT auth.uid())::text
     AND EXISTS (
       SELECT 1 FROM public.conversation_participants cp
       WHERE cp.conversation_id = split_part(p_name, '/', 1)::uuid
         AND cp.user_id = (SELECT auth.uid())
     );
$$;

-- May the caller read this photo? Its sender (own folder; Storage needs read
-- access to delete a file too), a participant while the message exists and
-- is not deleted, and a moderator only when that message has been reported.
CREATE OR REPLACE FUNCTION public._chat_image_can_read(p_name text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT split_part(p_name, '/', 2) = (SELECT auth.uid())::text
  OR EXISTS (
    SELECT 1
    FROM public.messages m
    JOIN public.conversation_participants cp
      ON cp.conversation_id = m.conversation_id
     AND cp.user_id = (SELECT auth.uid())
    WHERE m.image_path = p_name AND m.deleted_at IS NULL
  )
  OR (
    public.is_moderator()
    AND EXISTS (
      SELECT 1
      FROM public.messages m
      JOIN public.reports r ON r.target_kind = 'message' AND r.target_id = m.id
      WHERE m.image_path = p_name AND m.deleted_at IS NULL
    )
  );
$$;

-- May the caller delete this file? The sender (own folder), or a moderator
-- when the message has been reported (the page removes the photo just before
-- hiding the message, while it can still read it).
CREATE OR REPLACE FUNCTION public._chat_image_can_delete(p_name text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT split_part(p_name, '/', 2) = (SELECT auth.uid())::text
  OR (
    public.is_moderator()
    AND EXISTS (
      SELECT 1
      FROM public.messages m
      JOIN public.reports r ON r.target_kind = 'message' AND r.target_id = m.id
      WHERE m.image_path = p_name
    )
  );
$$;

REVOKE ALL ON FUNCTION public._chat_image_can_upload(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._chat_image_can_read(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._chat_image_can_delete(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._chat_image_can_upload(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public._chat_image_can_read(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public._chat_image_can_delete(text) TO authenticated;

-- 4. Storage policies -----------------------------------------------------
DROP POLICY IF EXISTS "Chat images: participants upload own" ON storage.objects;
CREATE POLICY "Chat images: participants upload own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'chat-images' AND public._chat_image_can_upload(name));

DROP POLICY IF EXISTS "Chat images: participants read" ON storage.objects;
CREATE POLICY "Chat images: participants read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'chat-images' AND public._chat_image_can_read(name));

DROP POLICY IF EXISTS "Chat images: sender or moderator delete" ON storage.objects;
CREATE POLICY "Chat images: sender or moderator delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'chat-images' AND public._chat_image_can_delete(name));

-- 5. A message may only point at the sender's own file in this chat ------
CREATE OR REPLACE FUNCTION public._guard_message_image()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF new.image_path IS NOT NULL THEN
    IF NOT public._chat_image_path_ok(new.image_path)
       OR split_part(new.image_path, '/', 1) <> new.conversation_id::text
       OR split_part(new.image_path, '/', 2) <> coalesce(new.sender_id::text, '') THEN
      RAISE EXCEPTION 'invalid_image_path' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_message_image ON public.messages;
CREATE TRIGGER trg_guard_message_image
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public._guard_message_image();

-- 6. Inbox preview and push say "📷" for photos ---------------------------
CREATE OR REPLACE FUNCTION public._message_preview_text(p_content text, p_image_path text)
RETURNS text
LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_image_path IS NULL THEN p_content
    WHEN p_content IS NULL OR btrim(p_content) = '' OR p_content = '📷 Bild' THEN '📷 Bild'
    ELSE '📷 ' || p_content
  END;
$$;

CREATE OR REPLACE FUNCTION public._bump_conversation_on_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.conversations c
  set
    updated_at = new.created_at,
    last_message_text = case
      when new.target_user_id is null
        and coalesce(new.is_system_message, false) = false
        and new.deleted_at is null
        and (new.image_path is not null
             or (new.content is not null and length(btrim(new.content)) > 0))
      then public._message_preview_text(new.content, new.image_path)
      else c.last_message_text
    end
  where c.id = new.conversation_id;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public._push_for_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sender text;
  v_rec record;
BEGIN
  IF coalesce(new.is_system_message, false) OR new.deleted_at IS NOT NULL OR new.sender_id IS NULL THEN
    RETURN new;
  END IF;
  SELECT coalesce(
           nullif(trim(concat_ws(' ', nullif(trim(first_name), ''), nullif(trim(last_name), ''))), ''),
           nullif(trim(username), ''),
           'PIF')
    INTO v_sender
    FROM public.profiles WHERE id = new.sender_id;
  FOR v_rec IN
    SELECT user_id FROM public.conversation_participants
    WHERE conversation_id = new.conversation_id AND user_id <> new.sender_id
  LOOP
    PERFORM public._trigger_push(
      v_rec.user_id, 'push_messages', coalesce(v_sender, 'PIF'),
      left(public._message_preview_text(new.content, new.image_path), 140),
      '/messages?conversation=' || new.conversation_id
    );
  END LOOP;
  RETURN new;
END;
$function$;

-- 7. Account deletion: the delete-account function lists the user's chat
--    photos with this and removes them through the Storage API.
CREATE OR REPLACE FUNCTION public._chat_image_paths_of_user(p_user uuid)
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'storage'
AS $$
  SELECT o.name FROM storage.objects o
  WHERE o.bucket_id = 'chat-images'
    AND split_part(o.name, '/', 2) = p_user::text;
$$;
REVOKE ALL ON FUNCTION public._chat_image_paths_of_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._chat_image_paths_of_user(uuid) TO service_role;

-- 8. Moderation list: the reported message's photo path (signed by the page).
CREATE OR REPLACE FUNCTION public.mod_list_reports(p_status text DEFAULT 'open'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._require_moderator();
  RETURN coalesce((
    SELECT jsonb_agg(row_to_json(x) ORDER BY x.created_at DESC)
    FROM (
      SELECT
        r.id, r.created_at, r.status, r.handled_at, r.reason,
        r.details AS reason_text, r.comments AS description,
        coalesce(r.target_kind, CASE WHEN r.item_id IS NOT NULL THEN 'post' ELSE 'user' END) AS target_kind,
        r.target_id, r.reported_text,
        r.item_id,
        i.title AS item_title, i.item_type, i.pif_status AS item_status,
        r.reported_user_id,
        nullif(btrim(concat_ws(' ', rp.first_name, rp.last_name)), '') AS reported_name,
        public._is_suspended(r.reported_user_id) AS reported_suspended,
        EXISTS (SELECT 1 FROM public.moderators m WHERE m.user_id = r.reported_user_id) AS reported_is_moderator,
        (SELECT count(*) FROM public.reports r2
          WHERE r2.reported_user_id = r.reported_user_id AND r2.id <> r.id) AS other_reports,
        nullif(btrim(concat_ws(' ', rep.first_name, left(rep.last_name, 1) || '.')), '') AS reporter_name,
        CASE WHEN r.target_kind = 'comment'
          THEN EXISTS (SELECT 1 FROM public.comments c WHERE c.id = r.target_id) END AS comment_exists,
        CASE WHEN r.target_kind = 'message'
          THEN (SELECT msg.deleted_at IS NOT NULL FROM public.messages msg WHERE msg.id = r.target_id) END AS message_hidden,
        CASE WHEN r.target_kind = 'message'
          THEN (SELECT msg.image_path FROM public.messages msg
                 WHERE msg.id = r.target_id AND msg.deleted_at IS NULL) END AS message_image_path,
        (SELECT coalesce(jsonb_agg(jsonb_build_object(
                  'action', a.action, 'reason', a.reason, 'note', a.note, 'created_at', a.created_at,
                  'moderator', nullif(btrim(concat_ws(' ', mp.first_name, left(mp.last_name, 1) || '.')), ''))
                ORDER BY a.created_at), '[]'::jsonb)
           FROM public.moderation_actions a
           LEFT JOIN public.profiles mp ON mp.id = a.moderator_id
          WHERE a.report_id = r.id) AS actions
      FROM public.reports r
      LEFT JOIN public.items i ON i.id = r.item_id
      LEFT JOIN public.profiles rp ON rp.id = r.reported_user_id
      LEFT JOIN public.profiles rep ON rep.id = r.reporter_id
      WHERE p_status IS NULL OR r.status = p_status
      ORDER BY r.created_at DESC
      LIMIT 200
    ) x
  ), '[]'::jsonb);
END;
$function$;
