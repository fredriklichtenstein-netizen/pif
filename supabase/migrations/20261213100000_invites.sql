-- Invite friends (Trello D4, 2026-12-13). Every person gets a random invite code;
-- their link is <app>/?ref=inv-<code>. The link rides on campaign attribution
-- (20261122010000_campaign_attribution): the app keeps the tag on the device and
-- calls record_campaign_touch() once signed in, so a sign-up after the click
-- counts as 'signup' for campaign inv-<code>, and first post / interest / save
-- follow as for newsletter links.
--
-- The code carries no user id or name, and nobody can read who owns a code:
-- invite_codes has RLS on with no policies and no grants. The inviter sees only
-- their own count (get_my_invite). Additive and idempotent.

CREATE TABLE IF NOT EXISTS public.invite_codes (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9]{6,20}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.invite_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invite_codes FROM anon, authenticated;

-- One row each time someone opens the share sheet / copies their link (counts
-- for the weekly report only).
CREATE TABLE IF NOT EXISTS public.invite_shares (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invite_shares_time ON public.invite_shares (created_at);
ALTER TABLE public.invite_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invite_shares FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.invite_shares_id_seq FROM anon, authenticated;

-- Touches may now carry inv- tags too.
ALTER TABLE public.campaign_touches DROP CONSTRAINT IF EXISTS campaign_touches_campaign_check;
ALTER TABLE public.campaign_touches ADD CONSTRAINT campaign_touches_campaign_check
  CHECK (campaign ~ '^(nl|fa|inv)-[a-z0-9-]{1,60}$');

-- The caller's invite code (created on first call) and how many people have
-- signed up through it. Counts only.
DROP FUNCTION IF EXISTS public.get_my_invite();
CREATE FUNCTION public.get_my_invite()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_code text;
  v_joined int;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid) THEN
    RETURN NULL;
  END IF;
  SELECT code INTO v_code FROM public.invite_codes WHERE user_id = v_uid;
  WHILE v_code IS NULL LOOP
    INSERT INTO public.invite_codes (user_id, code)
    VALUES (v_uid, substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
    ON CONFLICT DO NOTHING;
    SELECT code INTO v_code FROM public.invite_codes WHERE user_id = v_uid;
  END LOOP;
  SELECT count(*) INTO v_joined FROM public.campaign_events
   WHERE campaign = 'inv-' || v_code AND event = 'signup';
  RETURN jsonb_build_object('code', v_code, 'joined', v_joined);
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_invite() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_invite() TO authenticated;

DROP FUNCTION IF EXISTS public.record_invite_share();
CREATE FUNCTION public.record_invite_share()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid) THEN
    RETURN;
  END IF;
  INSERT INTO public.invite_shares (user_id) VALUES (v_uid);
END;
$$;
REVOKE ALL ON FUNCTION public.record_invite_share() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_invite_share() TO authenticated;

-- Same as before, plus inv- tags. An invite tag is recorded only for a code
-- that exists and isn't the caller's own; otherwise it is dropped (returns true
-- so the app forgets it).
CREATE OR REPLACE FUNCTION public.record_campaign_touch(p_campaign text, p_touched_at timestamptz)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_at timestamptz;
  v_created timestamptz;
  v_owner uuid;
BEGIN
  IF v_uid IS NULL OR p_campaign IS NULL OR p_campaign !~ '^(nl|fa|inv)-[a-z0-9-]{1,60}$' THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid) THEN
    RETURN false;
  END IF;
  IF p_campaign LIKE 'inv-%' THEN
    SELECT user_id INTO v_owner FROM public.invite_codes WHERE code = substr(p_campaign, 5);
    IF v_owner IS NULL OR v_owner = v_uid THEN
      RETURN true;
    END IF;
  END IF;
  v_at := GREATEST(LEAST(COALESCE(p_touched_at, now()), now()), now() - interval '30 days');
  -- The same tag sent twice within a minute (two calls in flight, or an app
  -- build without the client-side guard) is one touch. The lock serialises
  -- parallel calls for the same person + tag, so the check sees the other's row.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_campaign, 0));
  IF NOT EXISTS (
    SELECT 1 FROM public.campaign_touches
    WHERE user_id = v_uid AND campaign = p_campaign AND created_at > now() - interval '1 minute'
  ) THEN
    INSERT INTO public.campaign_touches (user_id, campaign, touched_at) VALUES (v_uid, p_campaign, v_at);
  END IF;
  SELECT created_at INTO v_created FROM auth.users WHERE id = v_uid;
  -- A few minutes of slack: the device clock and the server clock can disagree.
  IF v_created IS NOT NULL AND v_created >= v_at - interval '5 minutes' THEN
    INSERT INTO public.campaign_events (user_id, campaign, event)
    VALUES (v_uid, p_campaign, 'signup')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.record_campaign_touch(text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_campaign_touch(text, timestamptz) TO authenticated;

-- Weekly key figures: add invite counts (rest unchanged from live).
CREATE OR REPLACE FUNCTION public._weekly_report_stats(p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    -- People
    'users_total',        (SELECT count(*) FROM profiles WHERE created_at < p_to),
    'users_new',          (SELECT count(*) FROM profiles WHERE created_at >= p_from AND created_at < p_to),
    'users_signed_in',    (SELECT count(*) FROM auth.users WHERE last_sign_in_at >= p_from AND last_sign_in_at < p_to),
    'users_active',       (SELECT count(DISTINCT u) FROM (
                             SELECT user_id u FROM items     WHERE created_at >= p_from AND created_at < p_to
                             UNION ALL SELECT user_id FROM interests WHERE created_at >= p_from AND created_at < p_to
                             UNION ALL SELECT user_id FROM comments  WHERE created_at >= p_from AND created_at < p_to
                             UNION ALL SELECT user_id FROM likes     WHERE created_at >= p_from AND created_at < p_to
                             UNION ALL SELECT sender_id FROM messages WHERE created_at >= p_from AND created_at < p_to AND NOT coalesce(is_system_message, false)
                           ) a),
    'push_devices_total', (SELECT count(DISTINCT user_id) FROM push_devices WHERE created_at < p_to),
    -- Posts
    'pifs_new',           (SELECT count(*) FROM items WHERE coalesce(item_type, 'offer') = 'offer'  AND created_at >= p_from AND created_at < p_to),
    'wishes_new',         (SELECT count(*) FROM items WHERE item_type = 'request' AND created_at >= p_from AND created_at < p_to),
    'pifs_active',        (SELECT count(*) FROM items WHERE coalesce(item_type, 'offer') = 'offer'  AND coalesce(pif_status, 'active') = 'active' AND archived_at IS NULL AND created_at < p_to),
    'wishes_active',      (SELECT count(*) FROM items WHERE item_type = 'request' AND coalesce(pif_status, 'active') = 'active' AND archived_at IS NULL AND created_at < p_to),
    'pifs_completed',     (SELECT count(*) FROM items WHERE coalesce(item_type, 'offer') = 'offer'  AND pif_status = 'completed' AND completed_at >= p_from AND completed_at < p_to AND NOT coalesce(completed_outside_app, false)),
    'wishes_completed',   (SELECT count(*) FROM items WHERE item_type = 'request' AND pif_status = 'completed' AND completed_at >= p_from AND completed_at < p_to AND NOT coalesce(completed_outside_app, false)),
    'completed_outside',  (SELECT count(*) FROM items WHERE pif_status = 'completed' AND completed_at >= p_from AND completed_at < p_to AND coalesce(completed_outside_app, false)),
    'archived',           (SELECT count(*) FROM items WHERE archived_at >= p_from AND archived_at < p_to),
    -- Activity
    'interests_new',      (SELECT count(*) FROM interests WHERE created_at >= p_from AND created_at < p_to),
    'chosen',             (SELECT count(*) FROM interests WHERE selected_at >= p_from AND selected_at < p_to),
    'conversations_new',  (SELECT count(*) FROM conversations WHERE created_at >= p_from AND created_at < p_to),
    'messages_sent',      (SELECT count(*) FROM messages WHERE created_at >= p_from AND created_at < p_to AND NOT coalesce(is_system_message, false)),
    'comments_new',       (SELECT count(*) FROM comments WHERE created_at >= p_from AND created_at < p_to),
    'saves_new',          (SELECT count(*) FROM likes WHERE created_at >= p_from AND created_at < p_to),
    'follows_new',        (SELECT count(*) FROM follows WHERE created_at >= p_from AND created_at < p_to),
    -- Safety
    'reports_new',        (SELECT count(*) FROM reports WHERE created_at >= p_from AND created_at < p_to),
    'blocks_new',         (SELECT count(*) FROM user_blocks WHERE created_at >= p_from AND created_at < p_to),
    -- Newsletter (nl-) and feature-update email (fa-) campaigns: people who came into
    -- the app from the email (signed in), and what they did after (counts per event)
    'campaign_events',    (SELECT coalesce(jsonb_object_agg(event, n), '{}'::jsonb) FROM (
                             SELECT event, count(*) n FROM campaign_events
                              WHERE created_at >= p_from AND created_at < p_to AND campaign LIKE 'nl-%' GROUP BY event) c),
    'newsletter_clicks',  (SELECT count(DISTINCT user_id) FROM campaign_touches
                            WHERE touched_at >= p_from AND touched_at < p_to AND campaign LIKE 'nl-%'),
    'feature_events',     (SELECT coalesce(jsonb_object_agg(event, n), '{}'::jsonb) FROM (
                             SELECT event, count(*) n FROM campaign_events
                              WHERE created_at >= p_from AND created_at < p_to AND campaign LIKE 'fa-%' GROUP BY event) c),
    'feature_clicks',     (SELECT count(DISTINCT user_id) FROM campaign_touches
                            WHERE touched_at >= p_from AND touched_at < p_to AND campaign LIKE 'fa-%'),
    -- Feature updates in the app: the latest batch (as of the end of the period) and how
    -- many have seen its popup (last_seen_announcement_at at or after it)
    'announcement_latest', (SELECT to_char(max(published_at) AT TIME ZONE 'Europe/Stockholm', 'YYYY-MM-DD')
                              FROM feature_announcements WHERE published_at < p_to),
    'announcement_seen_total', (SELECT count(*) FROM profiles
                                  WHERE last_seen_announcement_at >= (SELECT max(published_at) FROM feature_announcements WHERE published_at < p_to)),
    'announcement_seen_new',   (SELECT count(*) FROM profiles
                                  WHERE last_seen_announcement_at >= (SELECT max(published_at) FROM feature_announcements WHERE published_at < p_to)
                                    AND last_seen_announcement_at >= p_from AND last_seen_announcement_at < p_to),
    -- Invite links (inv-, Trello D4): people who shared their link, people who came
    -- in through someone's link (signed in), and what they did after
    'invite_sharers',     (SELECT count(DISTINCT user_id) FROM invite_shares WHERE created_at >= p_from AND created_at < p_to),
    'invite_clicks',      (SELECT count(DISTINCT user_id) FROM campaign_touches
                            WHERE touched_at >= p_from AND touched_at < p_to AND campaign LIKE 'inv-%'),
    'invite_events',      (SELECT coalesce(jsonb_object_agg(event, n), '{}'::jsonb) FROM (
                             SELECT event, count(*) n FROM campaign_events
                              WHERE created_at >= p_from AND created_at < p_to AND campaign LIKE 'inv-%' GROUP BY event) c)
  );
$function$;
