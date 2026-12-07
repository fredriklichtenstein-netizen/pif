-- Moderation (Trello D6, 2026-12-07).
--
-- Moderators (granted by SQL only) handle reports in the app: delete a
-- comment, archive a post, hide a reported chat message, suspend an account,
-- mark a report handled. Every action is logged. Moderators get an in-app
-- notification (and push) for each new report. A suspended account can't
-- post, comment, message or show interest (BEFORE INSERT guards).
--
-- Moderators never read chats: a message can only be hidden through a report
-- that names it, and only the reported text (snapshotted on the report) is
-- shown. Nothing here returns addresses or emails.
--
-- Idempotent, so a fresh branch can replay it.

-- ---------------------------------------------------------------- tables

CREATE TABLE IF NOT EXISTS public.moderators (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.moderators ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.moderators FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.user_suspensions (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  suspended_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reason text,
  report_id bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.user_suspensions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_suspensions FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.moderation_actions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  moderator_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  report_id bigint REFERENCES public.reports(id) ON DELETE SET NULL,
  target_user_id uuid,
  item_id bigint,
  comment_id bigint,
  message_id bigint,
  reason text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS moderation_actions_report_idx ON public.moderation_actions (report_id);
ALTER TABLE public.moderation_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.moderation_actions FROM anon, authenticated;

-- What a report points at (set by send-report) and whether it's handled.
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS target_kind text;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS target_id bigint;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS reported_text text;
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open';
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS handled_at timestamptz;

UPDATE public.reports
   SET target_kind = CASE WHEN item_id IS NOT NULL THEN 'post' ELSE 'user' END
 WHERE target_kind IS NULL;

-- ---------------------------------------------------------------- helpers

CREATE OR REPLACE FUNCTION public.is_moderator()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.moderators WHERE user_id = (SELECT auth.uid()));
$$;
REVOKE ALL ON FUNCTION public.is_moderator() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_moderator() TO authenticated;

CREATE OR REPLACE FUNCTION public._is_suspended(p_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_user_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.user_suspensions WHERE user_id = p_user_id);
$$;
REVOKE ALL ON FUNCTION public._is_suspended(uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_my_moderation_status()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object(
    'is_moderator', EXISTS (SELECT 1 FROM public.moderators WHERE user_id = (SELECT auth.uid())),
    'suspended', s.user_id IS NOT NULL,
    'suspension_reason', s.reason
  )
  FROM (SELECT 1) one
  LEFT JOIN public.user_suspensions s ON s.user_id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.get_my_moderation_status() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_my_moderation_status() TO authenticated;

CREATE OR REPLACE FUNCTION public._require_moderator()
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.moderators WHERE user_id = v_uid) THEN
    RAISE EXCEPTION 'not_moderator' USING ERRCODE = '42501';
  END IF;
  RETURN v_uid;
END;
$$;
REVOKE ALL ON FUNCTION public._require_moderator() FROM public, anon, authenticated;

-- Mark a report handled (no-op without a report).
CREATE OR REPLACE FUNCTION public._mod_handle_report(p_report_id bigint)
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path TO 'public'
AS $$
  UPDATE public.reports SET status = 'handled', handled_at = now()
   WHERE id = p_report_id AND status <> 'handled';
$$;
REVOKE ALL ON FUNCTION public._mod_handle_report(bigint) FROM public, anon, authenticated;

-- ---------------------------------------------------------------- suspension guard

CREATE OR REPLACE FUNCTION public._guard_suspended()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row jsonb := to_jsonb(new);
  v_uid uuid;
BEGIN
  IF coalesce((v_row ->> 'is_system_message')::boolean, false) THEN
    RETURN new;
  END IF;
  v_uid := coalesce(nullif(v_row ->> 'sender_id', ''), nullif(v_row ->> 'user_id', ''))::uuid;
  IF public._is_suspended(v_uid) THEN
    RAISE EXCEPTION 'user_suspended' USING ERRCODE = 'P0001';
  END IF;
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_suspended ON public.items;
CREATE TRIGGER trg_guard_suspended BEFORE INSERT ON public.items
  FOR EACH ROW EXECUTE FUNCTION public._guard_suspended();
DROP TRIGGER IF EXISTS trg_guard_suspended ON public.comments;
CREATE TRIGGER trg_guard_suspended BEFORE INSERT ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public._guard_suspended();
DROP TRIGGER IF EXISTS trg_guard_suspended ON public.messages;
CREATE TRIGGER trg_guard_suspended BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public._guard_suspended();
DROP TRIGGER IF EXISTS trg_guard_suspended ON public.interests;
CREATE TRIGGER trg_guard_suspended BEFORE INSERT ON public.interests
  FOR EACH ROW EXECUTE FUNCTION public._guard_suspended();

-- ---------------------------------------------------------------- new report → moderators

CREATE OR REPLACE FUNCTION public._notify_moderators_of_report()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_mod record;
  v_what text;
BEGIN
  v_what := CASE new.target_kind
    WHEN 'comment' THEN 'kommentar'
    WHEN 'message' THEN 'chattmeddelande'
    WHEN 'user' THEN 'profil'
    ELSE 'inlägg'
  END;
  FOR v_mod IN SELECT user_id FROM public.moderators WHERE user_id IS DISTINCT FROM new.reporter_id LOOP
    PERFORM public.create_notification(
      p_user_id => v_mod.user_id,
      p_type    => 'moderation_report',
      p_payload => jsonb_build_object(
        'title', 'Ny anmälan (' || v_what || '): ' || coalesce(new.reason, 'okänd anledning'),
        'content', 'Hanteras inom 24 timmar.',
        'reference_id', new.id::text,
        'reference_type', 'report',
        'action_url', '/moderering?report=' || new.id::text
      )
    );
  END LOOP;
  RETURN new;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '_notify_moderators_of_report failed: %', SQLERRM;
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_moderators_of_report ON public.reports;
CREATE TRIGGER trg_notify_moderators_of_report AFTER INSERT ON public.reports
  FOR EACH ROW EXECUTE FUNCTION public._notify_moderators_of_report();

-- Push for a new report always goes out (no preference switch can stop it).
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
    WHEN 'moderation_report' THEN NULL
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

-- ---------------------------------------------------------------- moderator RPCs

CREATE OR REPLACE FUNCTION public.mod_list_reports(p_status text DEFAULT 'open')
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
$$;

CREATE OR REPLACE FUNCTION public.mod_delete_comment(p_comment_id bigint, p_reason text, p_report_id bigint DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_mod uuid := public._require_moderator();
  v_c record;
  v_title text;
BEGIN
  SELECT c.id, c.user_id, c.item_id INTO v_c FROM public.comments c WHERE c.id = p_comment_id;
  IF v_c.id IS NULL THEN RETURN false; END IF;
  SELECT title INTO v_title FROM public.items WHERE id = v_c.item_id;

  DELETE FROM public.comments WHERE id = p_comment_id;

  INSERT INTO public.moderation_actions (moderator_id, action, report_id, target_user_id, item_id, comment_id, reason)
  VALUES (v_mod, 'delete_comment', p_report_id, v_c.user_id, v_c.item_id, p_comment_id, p_reason);
  PERFORM public._mod_handle_report(p_report_id);

  PERFORM public.create_notification(
    p_user_id => v_c.user_id,
    p_type    => 'moderation_comment_removed',
    p_payload => jsonb_build_object(
      'title', 'Din kommentar på "' || coalesce(v_title, 'ett inlägg') || '" har tagits bort av PIF:s moderering.',
      'content', CASE WHEN nullif(btrim(p_reason), '') IS NOT NULL THEN 'Anledning: ' || btrim(p_reason) END,
      'item_id', v_c.item_id,
      'item_title', v_title,
      'reference_id', v_c.item_id::text,
      'reference_type', 'item',
      'action_url', '/villkor'
    )
  );
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.mod_archive_item(p_item_id bigint, p_reason text, p_report_id bigint DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_mod uuid := public._require_moderator();
  v_owner uuid; v_item_type text; v_title text; v_status text;
  v_noun text;
  v_conv record;
  v_other uuid;
BEGIN
  SELECT user_id, coalesce(item_type, 'offer'), title, pif_status
    INTO v_owner, v_item_type, v_title, v_status
    FROM public.items WHERE id = p_item_id FOR UPDATE;
  IF v_owner IS NULL THEN RETURN false; END IF;
  IF v_status = 'archived' THEN
    PERFORM public._mod_handle_report(p_report_id);
    RETURN true;
  END IF;
  v_noun := CASE WHEN v_item_type = 'request' THEN 'önskan' ELSE 'piffen' END;

  FOR v_conv IN
    SELECT c.id FROM public.conversations c WHERE c.item_id = p_item_id AND c.closed_at IS NULL
  LOOP
    FOR v_other IN
      SELECT cp.user_id FROM public.conversation_participants cp WHERE cp.conversation_id = v_conv.id
    LOOP
      INSERT INTO public.messages (conversation_id, sender_id, content, is_system_message, target_user_id)
      VALUES (v_conv.id, v_owner,
              'Inlägget "' || v_title || '" har arkiverats av PIF:s moderering. Konversationen är avslutad.',
              true, v_other);
    END LOOP;
    UPDATE public.conversations SET closed_at = now(), closed_reason = 'moderator_archived'
     WHERE id = v_conv.id AND closed_at IS NULL;
  END LOOP;

  UPDATE public.items
     SET pif_status = 'archived', archived_at = now(), archived_reason = 'moderator'
   WHERE id = p_item_id;

  INSERT INTO public.moderation_actions (moderator_id, action, report_id, target_user_id, item_id, reason)
  VALUES (v_mod, 'archive_item', p_report_id, v_owner, p_item_id, p_reason);
  PERFORM public._mod_handle_report(p_report_id);

  PERFORM public.create_notification(
    p_user_id => v_owner,
    p_type    => 'moderation_item_archived',
    p_payload => jsonb_build_object(
      'title', 'Din ' || CASE WHEN v_item_type = 'request' THEN 'önskan' ELSE 'piff' END
               || ' "' || coalesce(v_title, '') || '" har arkiverats av PIF:s moderering.',
      'content', CASE WHEN nullif(btrim(p_reason), '') IS NOT NULL THEN 'Anledning: ' || btrim(p_reason) END,
      'item_id', p_item_id,
      'item_title', v_title,
      'reference_id', p_item_id::text,
      'reference_type', 'item',
      'action_url', '/item/' || p_item_id::text
    )
  );
  RETURN true;
END;
$$;

-- Only a message a report points at can be hidden.
CREATE OR REPLACE FUNCTION public.mod_hide_message(p_report_id bigint, p_reason text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_mod uuid := public._require_moderator();
  v_r record;
  v_m record;
  v_item bigint;
  v_title text;
BEGIN
  SELECT id, target_kind, target_id INTO v_r FROM public.reports WHERE id = p_report_id;
  IF v_r.id IS NULL OR v_r.target_kind <> 'message' OR v_r.target_id IS NULL THEN
    RAISE EXCEPTION 'report_not_about_message' USING ERRCODE = 'P0001';
  END IF;
  SELECT m.id, m.sender_id, m.conversation_id, m.deleted_at INTO v_m FROM public.messages m WHERE m.id = v_r.target_id;
  IF v_m.id IS NULL THEN RETURN false; END IF;

  IF v_m.deleted_at IS NULL THEN
    UPDATE public.messages SET content = '', deleted_at = now() WHERE id = v_m.id;
  END IF;

  SELECT c.item_id INTO v_item FROM public.conversations c WHERE c.id = v_m.conversation_id;
  SELECT title INTO v_title FROM public.items WHERE id = v_item;

  INSERT INTO public.moderation_actions (moderator_id, action, report_id, target_user_id, item_id, message_id, reason)
  VALUES (v_mod, 'hide_message', p_report_id, v_m.sender_id, v_item, v_m.id, p_reason);
  PERFORM public._mod_handle_report(p_report_id);

  PERFORM public.create_notification(
    p_user_id => v_m.sender_id,
    p_type    => 'moderation_message_removed',
    p_payload => jsonb_build_object(
      'title', 'Ett av dina meddelanden har tagits bort av PIF:s moderering.',
      'content', CASE WHEN nullif(btrim(p_reason), '') IS NOT NULL THEN 'Anledning: ' || btrim(p_reason) END,
      'item_id', v_item,
      'item_title', v_title,
      'reference_id', coalesce(v_item::text, ''),
      'reference_type', 'item',
      'action_url', '/villkor'
    )
  );
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.mod_suspend_user(p_user_id uuid, p_reason text, p_report_id bigint DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_mod uuid := public._require_moderator();
BEGIN
  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM public.moderators WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'cannot_suspend_moderator' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.user_suspensions (user_id, suspended_by, reason, report_id)
  VALUES (p_user_id, v_mod, nullif(btrim(p_reason), ''), p_report_id)
  ON CONFLICT (user_id) DO UPDATE SET reason = excluded.reason, report_id = excluded.report_id;

  INSERT INTO public.moderation_actions (moderator_id, action, report_id, target_user_id, reason)
  VALUES (v_mod, 'suspend_user', p_report_id, p_user_id, p_reason);
  PERFORM public._mod_handle_report(p_report_id);

  PERFORM public.create_notification(
    p_user_id => p_user_id,
    p_type    => 'moderation_suspended',
    p_payload => jsonb_build_object(
      'title', 'Ditt konto har stängts av av PIF:s moderering. Du kan inte längre lägga upp inlägg, kommentera, skriva meddelanden eller visa intresse.',
      'content', CASE WHEN nullif(btrim(p_reason), '') IS NOT NULL THEN 'Anledning: ' || btrim(p_reason) END,
      'action_url', '/villkor'
    )
  );
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.mod_unsuspend_user(p_user_id uuid, p_report_id bigint DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_mod uuid := public._require_moderator();
BEGIN
  DELETE FROM public.user_suspensions WHERE user_id = p_user_id;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.moderation_actions (moderator_id, action, report_id, target_user_id)
  VALUES (v_mod, 'unsuspend_user', p_report_id, p_user_id);
  PERFORM public.create_notification(
    p_user_id => p_user_id,
    p_type    => 'moderation_unsuspended',
    p_payload => jsonb_build_object(
      'title', 'Ditt konto är inte längre avstängt. Välkommen tillbaka!',
      'action_url', '/'
    )
  );
  RETURN true;
END;
$$;

-- Mark handled (with an optional note) or reopen.
CREATE OR REPLACE FUNCTION public.mod_set_report_status(p_report_id bigint, p_status text, p_note text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_mod uuid := public._require_moderator();
BEGIN
  IF p_status NOT IN ('open', 'handled') THEN
    RAISE EXCEPTION 'bad_status' USING ERRCODE = '22023';
  END IF;
  UPDATE public.reports
     SET status = p_status,
         handled_at = CASE WHEN p_status = 'handled' THEN now() END
   WHERE id = p_report_id;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.moderation_actions (moderator_id, action, report_id, note)
  VALUES (v_mod, CASE WHEN p_status = 'handled' THEN 'mark_handled' ELSE 'reopen' END,
          p_report_id, nullif(btrim(p_note), ''));
  RETURN true;
END;
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.mod_list_reports(text)',
    'public.mod_delete_comment(bigint,text,bigint)',
    'public.mod_archive_item(bigint,text,bigint)',
    'public.mod_hide_message(bigint,text)',
    'public.mod_suspend_user(uuid,text,bigint)',
    'public.mod_unsuspend_user(uuid,bigint)',
    'public.mod_set_report_status(bigint,text,text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM public, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;

-- A post archived by a moderator can't be re-published by its owner.
-- (Jobs without a signed-in user, and moderators, are let through.)
CREATE OR REPLACE FUNCTION public._guard_moderator_archive()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF old.archived_reason = 'moderator'
     AND new.pif_status IS DISTINCT FROM 'archived'
     AND (SELECT auth.uid()) IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.moderators WHERE user_id = (SELECT auth.uid())) THEN
    RAISE EXCEPTION 'moderator_archived' USING ERRCODE = 'P0001';
  END IF;
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_moderator_archive ON public.items;
CREATE TRIGGER trg_guard_moderator_archive BEFORE UPDATE OF pif_status ON public.items
  FOR EACH ROW EXECUTE FUNCTION public._guard_moderator_archive();
