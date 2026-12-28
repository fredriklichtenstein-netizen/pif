-- D1 + D2: AI photo checks (edge function analyze-image, Claude).
-- One row per analysis: a rate limit for the function, and the record a
-- "keep this profile photo anyway" relies on. Server-only: RLS on, no
-- policies, no client grants.

CREATE TABLE IF NOT EXISTS public.ai_image_checks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('post', 'avatar')),
  flagged boolean NOT NULL DEFAULT false,
  reason text,
  reported_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_image_checks_user_created_idx
  ON public.ai_image_checks (user_id, created_at DESC);

ALTER TABLE public.ai_image_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_image_checks FROM anon, authenticated;

-- The user keeps a profile photo the check flagged: tell the moderators
-- once, as a report about the user's own profile (the moderation page
-- opens the profile sheet). Only the caller's own latest flagged check
-- from the last hour counts, and only once.
CREATE OR REPLACE FUNCTION public.keep_flagged_profile_photo()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_check record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT id, reason INTO v_check
  FROM public.ai_image_checks
  WHERE user_id = v_uid
    AND kind = 'avatar'
    AND flagged
    AND reported_at IS NULL
    AND created_at > now() - interval '1 hour'
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.ai_image_checks SET reported_at = now() WHERE id = v_check.id;

  INSERT INTO public.reports (reporter_id, reported_user_id, target_kind, reason, reported_text, description)
  VALUES (
    v_uid,
    v_uid,
    'user',
    'Profilbilden (AI-kontroll)',
    v_check.reason,
    'Den automatiska kontrollen tyckte att profilbilden inte såg ut som ett foto av en person. Användaren valde att behålla den.'
  );

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.keep_flagged_profile_photo() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.keep_flagged_profile_photo() TO authenticated;
