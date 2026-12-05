-- Trello #87: tag (@mention) people in a comment.
--
-- Only people already visible on the post can be tagged: its owner, people
-- who commented and people who showed interest. Saves stay private, so
-- people who only saved the post are never offered or accepted (decided by
-- Fredrik 2026-12-05). Blocked pairs (either way) are left out.
--
-- New comments with tags go through add_comment(), which hands the tagged
-- ids to notify_comment_activity() via a transaction-local setting. The
-- trigger checks every id against the rule above, stores the accepted ones
-- in comment_mentions and sends a comment_mention notification (in-app,
-- push, email under the "mentions" preference) instead of the ordinary
-- comment notification for that person.
--
-- Additive: installed app builds keep inserting into comments directly and
-- get exactly the old behaviour. Idempotent.

CREATE TABLE IF NOT EXISTS public.comment_mentions (
  comment_id bigint NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);

CREATE INDEX IF NOT EXISTS comment_mentions_user_idx ON public.comment_mentions (user_id);

ALTER TABLE public.comment_mentions ENABLE ROW LEVEL SECURITY;

-- Comments are public; who is tagged is visible in the comment anyway.
DROP POLICY IF EXISTS "Public read" ON public.comment_mentions;
CREATE POLICY "Public read" ON public.comment_mentions
  FOR SELECT TO anon, authenticated USING (true);

REVOKE ALL ON public.comment_mentions FROM anon, authenticated;
GRANT SELECT ON public.comment_mentions TO anon, authenticated;

-- Who may be tagged on a post (also used by the server-side check).
CREATE OR REPLACE FUNCTION public._can_be_mentioned(p_item_id bigint, p_user_id uuid, p_actor uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT p_user_id IS NOT NULL
     AND p_user_id <> p_actor
     AND (
       EXISTS (SELECT 1 FROM public.items i WHERE i.id = p_item_id AND i.user_id = p_user_id)
       OR EXISTS (SELECT 1 FROM public.comments c WHERE c.item_id = p_item_id AND c.user_id = p_user_id)
       OR EXISTS (SELECT 1 FROM public.interests it WHERE it.item_id = p_item_id AND it.user_id = p_user_id)
     )
     AND NOT public.is_blocked_between(p_user_id, p_actor);
$function$;

REVOKE ALL ON FUNCTION public._can_be_mentioned(bigint, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- The picker's list: owner first, then everyone else by latest activity.
DROP FUNCTION IF EXISTS public.get_mention_candidates(bigint);
CREATE FUNCTION public.get_mention_candidates(p_item_id bigint)
 RETURNS TABLE (user_id uuid, first_name text, last_name text, avatar_url text, is_owner boolean)
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH people AS (
    SELECT i.user_id AS uid, true AS is_owner, i.created_at AS at
      FROM public.items i WHERE i.id = p_item_id
    UNION ALL
    SELECT c.user_id, false, c.created_at FROM public.comments c WHERE c.item_id = p_item_id
    UNION ALL
    SELECT it.user_id, false, it.created_at FROM public.interests it WHERE it.item_id = p_item_id
  ), grouped AS (
    SELECT uid, bool_or(is_owner) AS is_owner, max(at) AS last_at
      FROM people WHERE uid IS NOT NULL GROUP BY uid
  )
  SELECT g.uid, p.first_name, p.last_name, p.avatar_url, g.is_owner
    FROM grouped g
    JOIN public.profiles p ON p.id = g.uid
   WHERE (SELECT auth.uid()) IS NOT NULL
     AND g.uid <> (SELECT auth.uid())
     AND NOT public.is_blocked_between(g.uid, (SELECT auth.uid()))
   ORDER BY g.is_owner DESC, g.last_at DESC
   LIMIT 100;
$function$;

REVOKE ALL ON FUNCTION public.get_mention_candidates(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_mention_candidates(bigint) TO authenticated;

-- Insert a comment with tags. Runs as the caller, so the comments RLS
-- (own row, open post) and the block guard apply as for a direct insert.
DROP FUNCTION IF EXISTS public.add_comment(bigint, text, bigint, uuid[]);
CREATE FUNCTION public.add_comment(
  p_item_id bigint,
  p_content text,
  p_parent_id bigint DEFAULT NULL,
  p_mentions uuid[] DEFAULT NULL
)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_id bigint;
BEGIN
  PERFORM set_config('pif.comment_mentions',
                     coalesce(array_to_string(p_mentions[1:10], ','), ''), true);
  INSERT INTO public.comments (item_id, user_id, parent_id, content)
  VALUES (p_item_id, (SELECT auth.uid()), p_parent_id, p_content)
  RETURNING id INTO v_id;
  PERFORM set_config('pif.comment_mentions', '', true);
  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.add_comment(bigint, text, bigint, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_comment(bigint, text, bigint, uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.notify_comment_activity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_owner uuid;
  v_item_title text;
  v_actor_name text;
  v_thread_root bigint;
  v_rec record;
  v_owner_notified boolean := false;
  v_raw text;
  v_mentioned uuid[] := ARRAY[]::uuid[];
  v_m uuid;
BEGIN
  SELECT user_id, title INTO v_owner, v_item_title
    FROM public.items WHERE id = new.item_id;

  SELECT coalesce(nullif(trim(coalesce(first_name,'') || ' ' || coalesce(last_name,'')), ''), 'Någon')
    INTO v_actor_name
    FROM public.profiles WHERE id = new.user_id;

  v_thread_root := coalesce(new.parent_id, new.id);

  -- Tags (only from add_comment). Each one is checked here, whatever the
  -- client sent; anything not allowed is dropped silently.
  v_raw := nullif(current_setting('pif.comment_mentions', true), '');
  IF v_raw IS NOT NULL THEN
    BEGIN
      FOR v_m IN
        SELECT DISTINCT s::uuid
          FROM unnest(string_to_array(v_raw, ',')) AS s
         WHERE s ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         LIMIT 10
      LOOP
        IF public._can_be_mentioned(new.item_id, v_m, new.user_id) THEN
          INSERT INTO public.comment_mentions (comment_id, user_id)
          VALUES (new.id, v_m) ON CONFLICT DO NOTHING;
          v_mentioned := v_mentioned || v_m;

          PERFORM public.create_notification(
            p_user_id => v_m,
            p_type    => 'comment_mention',
            p_payload => jsonb_build_object(
              'title', v_actor_name || ' taggade dig i en kommentar i "' || coalesce(v_item_title, '') || '".',
              'actor_id', new.user_id,
              'actor_name', v_actor_name,
              'item_id', new.item_id,
              'item_title', v_item_title,
              'comment_id', new.id,
              'reference_id', new.id::text,
              'reference_type', 'comment',
              'action_url', '/item/' || new.item_id::text || '?comment=' || new.id::text
            )
          );

          PERFORM public._trigger_notification_email(
            p_user_id  => v_m,
            p_type     => 'new_comment',
            p_pref_key => 'email_mentions',
            p_data     => jsonb_build_object(
              'commentType', 'comment_mention',
              'commenterName', v_actor_name,
              'itemId', new.item_id,
              'itemTitle', v_item_title,
              'commentContent', new.content,
              'commentId', new.id
            )
          );
        END IF;
      END LOOP;
    EXCEPTION WHEN OTHERS THEN
      -- A tag must never stop the comment itself.
      RAISE WARNING 'comment mentions failed for comment %: %', new.id, SQLERRM;
    END;
    IF v_owner = ANY (v_mentioned) THEN
      v_owner_notified := true;
    END IF;
  END IF;

  FOR v_rec IN
    SELECT recipient_id, bool_or(is_direct_parent) AS is_direct_parent
    FROM (
      SELECT c.user_id AS recipient_id, true AS is_direct_parent
        FROM public.comments c
       WHERE new.parent_id IS NOT NULL AND c.id = new.parent_id AND c.user_id <> new.user_id

      UNION ALL

      SELECT c.user_id AS recipient_id, false AS is_direct_parent
        FROM public.comments c
       WHERE (c.id = v_thread_root OR c.parent_id = v_thread_root)
         AND c.user_id <> new.user_id
    ) x
    GROUP BY recipient_id
  LOOP
    IF v_rec.recipient_id = v_owner THEN
      v_owner_notified := true;
    END IF;

    -- Already told by the tag notification.
    IF v_rec.recipient_id = ANY (v_mentioned) THEN
      CONTINUE;
    END IF;

    IF public.is_blocked_between(v_rec.recipient_id, new.user_id) THEN
      CONTINUE;
    END IF;

    PERFORM public.create_notification(
      p_user_id => v_rec.recipient_id,
      p_type    => CASE WHEN v_rec.is_direct_parent THEN 'comment_reply' ELSE 'thread_comment' END,
      p_payload => jsonb_build_object(
        'title', CASE WHEN v_rec.is_direct_parent
                       THEN v_actor_name || ' svarade på din kommentar i "' || coalesce(v_item_title, '') || '".'
                       ELSE v_actor_name || ' kommenterade i en tråd du är med i, i "' || coalesce(v_item_title, '') || '".'
                  END,
        'actor_id', new.user_id,
        'actor_name', v_actor_name,
        'item_id', new.item_id,
        'item_title', v_item_title,
        'comment_id', new.id,
        'reference_id', new.id::text,
        'reference_type', 'comment',
        'action_url', '/item/' || new.item_id::text || '?comment=' || new.id::text
      )
    );

    PERFORM public._trigger_notification_email(
      p_user_id  => v_rec.recipient_id,
      p_type     => 'new_comment',
      p_pref_key => 'email_mentions',
      p_data     => jsonb_build_object(
        'commentType', CASE WHEN v_rec.is_direct_parent THEN 'comment_reply' ELSE 'thread_comment' END,
        'commenterName', v_actor_name,
        'itemId', new.item_id,
        'itemTitle', v_item_title,
        'commentContent', new.content,
        'commentId', new.id
      )
    );
  END LOOP;

  IF v_owner IS NOT NULL AND v_owner <> new.user_id AND NOT v_owner_notified THEN
    PERFORM public.create_notification(
      p_user_id => v_owner,
      p_type    => 'post_commented',
      p_payload => jsonb_build_object(
        'title', v_actor_name || ' kommenterade ditt inlägg "' || coalesce(v_item_title, '') || '".',
        'actor_id', new.user_id,
        'actor_name', v_actor_name,
        'item_id', new.item_id,
        'item_title', v_item_title,
        'comment_id', new.id,
        'reference_id', new.id::text,
        'reference_type', 'comment',
        'action_url', '/item/' || new.item_id::text || '?comment=' || new.id::text
      )
    );

    PERFORM public._trigger_notification_email(
      p_user_id  => v_owner,
      p_type     => 'new_comment',
      p_pref_key => 'email_item_updates',
      p_data     => jsonb_build_object(
        'commentType', 'post_commented',
        'commenterName', v_actor_name,
        'itemId', new.item_id,
        'itemTitle', v_item_title,
        'commentContent', new.content,
        'commentId', new.id
      )
    );
  END IF;

  RETURN new;
END;
$function$;

-- Push for a tag follows the "mentions" push preference.
CREATE OR REPLACE FUNCTION public._push_for_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pref text;
  v_body text;
  v_url text;
BEGIN
  v_pref := CASE new.type
    WHEN 'comment_reply' THEN 'push_mentions'
    WHEN 'thread_comment' THEN 'push_mentions'
    WHEN 'comment_mention' THEN 'push_mentions'
    WHEN 'scheduled_item_published' THEN 'push_scheduled_published'
    WHEN 'conversation_reopen_requested' THEN 'push_messages'
    WHEN 'conversation_reopen_responded' THEN 'push_messages'
    ELSE 'push_item_updates'
  END;
  v_body := coalesce(
    new.payload ->> 'title',
    CASE WHEN new.type = 'interest_received' THEN
      coalesce(new.payload ->> 'actor_name', 'Någon') || ' visade intresse för "'
        || coalesce(new.payload ->> 'item_title', 'din piff') || '".'
    END
  );
  v_url := coalesce(
    new.payload ->> 'action_url',
    CASE WHEN new.payload ? 'item_id' THEN '/item/' || (new.payload ->> 'item_id') END,
    '/'
  );
  PERFORM public._trigger_push(new.user_id, v_pref, NULL, v_body, v_url);
  RETURN new;
END;
$function$;
