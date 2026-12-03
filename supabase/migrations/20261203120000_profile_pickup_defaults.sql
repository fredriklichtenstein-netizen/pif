-- Trello #149: every hand-over choice a post offers can also be a default on
-- the profile. Posts allow pickup_preference 'flexible' and a separate
-- "Kan mötas upp på annan plats" (items.can_meet_elsewhere); the profile only
-- allowed 'meetup' / 'leave_at_door' and had nothing for meeting elsewhere.
--
-- Additive: the old values stay valid, get_my_profile() only gains a column
-- (installed app builds ignore it), complete_onboarding() is unchanged.
-- The new column gets no SELECT grant, like the other pickup columns; the
-- owner reads it through get_my_profile(). Idempotent.

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_pickup_preference_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_pickup_preference_check
  CHECK (pickup_preference = ANY (ARRAY['meetup'::text, 'leave_at_door'::text, 'flexible'::text]));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS pickup_can_meet_elsewhere boolean NOT NULL DEFAULT false;

-- Return type changes, so drop and recreate (same transaction), then re-grant.
DROP FUNCTION IF EXISTS public.get_my_profile();
CREATE FUNCTION public.get_my_profile()
 RETURNS TABLE(id uuid, username text, first_name text, last_name text, phone text, address text, avatar_url text, date_of_birth date, onboarding_completed boolean, created_at timestamp with time zone, notification_preferences jsonb, reliability_score numeric, completed_pifs integer, no_shows integer, pickup_preference text, pickup_address text, city text, location_json jsonb, pickup_door_code text, pickup_floor integer, pickup_instructions text, last_seen_announcement_at timestamp with time zone, pickup_can_meet_elsewhere boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT p.id, p.username, p.first_name, p.last_name, p.phone, p.address,
         p.avatar_url, p.date_of_birth, p.onboarding_completed, p.created_at,
         p.notification_preferences, p.reliability_score, p.completed_pifs,
         p.no_shows, p.pickup_preference, p.pickup_address, p.city,
         p.location_json, p.pickup_door_code, p.pickup_floor,
         p.pickup_instructions, p.last_seen_announcement_at,
         p.pickup_can_meet_elsewhere
  FROM public.profiles p WHERE p.id = v_uid;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_my_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_profile() TO authenticated, service_role;
