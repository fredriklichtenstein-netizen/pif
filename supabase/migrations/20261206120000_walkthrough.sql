-- App walkthrough (Trello #88, decided by Fredrik 2026-12-06).
-- The account remembers that the person has finished or skipped the
-- walkthrough, so it starts by itself once (right after "Skapa profil") and
-- never again on another device. Replaying it from the home page or Settings
-- doesn't need this.
--
-- Existing onboarded accounts are marked as seen: they aren't interrupted and
-- can replay it from the links. Accounts still in onboarding get it when they
-- finish.
--
-- Owner-only like terms acceptance: no select grant on the column; read and
-- written through the two functions below. Additive and idempotent.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS walkthrough_seen_at timestamptz;

DO $$
BEGIN
  -- Backfill only once: the column is new when nobody has a value yet.
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE walkthrough_seen_at IS NOT NULL) THEN
    UPDATE public.profiles
       SET walkthrough_seen_at = now()
     WHERE onboarding_completed IS TRUE;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.get_my_walkthrough_seen()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.walkthrough_seen_at IS NOT NULL
  FROM public.profiles p
  WHERE p.id = (SELECT auth.uid());
$$;
REVOKE ALL ON FUNCTION public.get_my_walkthrough_seen() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_walkthrough_seen() TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_walkthrough_seen()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.profiles
     SET walkthrough_seen_at = COALESCE(walkthrough_seen_at, now())
   WHERE id = v_uid;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_walkthrough_seen() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_walkthrough_seen() TO authenticated;
