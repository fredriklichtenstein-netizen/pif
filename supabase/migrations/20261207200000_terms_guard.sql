-- Terms of use, enforced by the database (Apple 1.2; decided order 2026-11-24:
-- web first, then a native build with the terms screen, then this guard).
-- Builds 4 and 5 and the web show the screen; ensureTermsAccepted() already
-- stops these actions in the app, so this only refuses writes that skip it.
--
-- Any accepted version counts: bumping TERMS_VERSION shows the screen again
-- in the app but doesn't lock anyone out here. System messages and rows
-- without an author pass. A person without a profile row isn't checked (they
-- can't have got that far in the app). Idempotent.

CREATE OR REPLACE FUNCTION public._guard_terms_accepted()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row jsonb := to_jsonb(new);
  v_uid uuid;
  v_accepted timestamptz;
  v_has_profile boolean;
BEGIN
  IF coalesce((v_row ->> 'is_system_message')::boolean, false) THEN
    RETURN new;
  END IF;
  v_uid := coalesce(nullif(v_row ->> 'sender_id', ''), nullif(v_row ->> 'user_id', ''))::uuid;
  IF v_uid IS NULL THEN
    RETURN new;
  END IF;
  SELECT true, p.terms_accepted_at INTO v_has_profile, v_accepted
    FROM public.profiles p WHERE p.id = v_uid;
  IF coalesce(v_has_profile, false) AND v_accepted IS NULL THEN
    RAISE EXCEPTION 'terms_not_accepted' USING ERRCODE = 'P0001';
  END IF;
  RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION public._guard_terms_accepted() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_terms_accepted ON public.items;
CREATE TRIGGER trg_guard_terms_accepted BEFORE INSERT ON public.items
  FOR EACH ROW EXECUTE FUNCTION public._guard_terms_accepted();
DROP TRIGGER IF EXISTS trg_guard_terms_accepted ON public.comments;
CREATE TRIGGER trg_guard_terms_accepted BEFORE INSERT ON public.comments
  FOR EACH ROW EXECUTE FUNCTION public._guard_terms_accepted();
DROP TRIGGER IF EXISTS trg_guard_terms_accepted ON public.messages;
CREATE TRIGGER trg_guard_terms_accepted BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public._guard_terms_accepted();
DROP TRIGGER IF EXISTS trg_guard_terms_accepted ON public.interests;
CREATE TRIGGER trg_guard_terms_accepted BEFORE INSERT ON public.interests
  FOR EACH ROW EXECUTE FUNCTION public._guard_terms_accepted();
