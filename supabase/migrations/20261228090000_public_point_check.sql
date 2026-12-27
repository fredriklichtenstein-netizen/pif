-- A1: better-placed public map points (Trello A1, 2026-12-28).
--
-- The public point (coordinates_public) stays 150–500 m from the real
-- address, but it could land in water, on a road or across a bridge. Each
-- post, extra place and profile now has a small sequence of candidate
-- points (try 0 = the point it always had). The edge function
-- check-public-point looks up each candidate on Mapbox (water, roads,
-- postnummer) and stores the first good try number. The point itself is still
-- computed here, deterministically from the id, the real coordinates and the
-- try, so saving the same address again always gives the same point.
--
-- New columns are server-only (no client grant). Clients can't choose a try:
-- the trigger ignores a change from anon/authenticated.
-- Idempotent: safe to re-run.

-- 1. The point for a given try. Try 0 is byte-for-byte the old
--    compute_public_coordinates / _uuid, so existing points don't move.
CREATE OR REPLACE FUNCTION public.compute_public_point(p_seed text, p_coords jsonb, p_try integer DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  lat double precision; lng double precision;
  suffix text;
  seed_angle bigint; seed_dist bigint;
  angle double precision; u double precision; dist double precision;
  min_radius_m constant double precision := 150;
  max_radius_m constant double precision := 500;
  dlat double precision; dlng double precision;
BEGIN
  IF p_coords IS NULL OR p_seed IS NULL THEN RETURN NULL; END IF;
  lat := NULLIF(p_coords->>'lat','')::double precision;
  lng := NULLIF(p_coords->>'lng','')::double precision;
  IF lat IS NULL OR lng IS NULL OR lat < -90 OR lat > 90 OR lng < -180 OR lng > 180 THEN
    RETURN NULL;
  END IF;
  suffix := CASE WHEN coalesce(p_try, 0) = 0 THEN '' ELSE ':' || p_try END;
  seed_angle := abs(('x' || substr(md5(p_seed || ':angle' || suffix), 1, 8))::bit(32)::bigint);
  seed_dist  := abs(('x' || substr(md5(p_seed || ':dist'  || suffix), 1, 8))::bit(32)::bigint);
  angle := (seed_angle % 1000000) / 1000000.0 * 2 * pi();
  u     := (seed_dist % 1000000) / 1000000.0;
  dist  := sqrt(min_radius_m^2 + u * (max_radius_m^2 - min_radius_m^2));
  dlat := dist / 111000.0;
  dlng := dist / (111000.0 * cos(radians(lat)));
  RETURN jsonb_build_object(
    'lat', round((lat + dlat * sin(angle))::numeric, 5),
    'lng', round((lng + dlng * cos(angle))::numeric, 5)
  );
END; $function$;

-- 2. Server-only columns.
ALTER TABLE public.items       ADD COLUMN IF NOT EXISTS public_point_try smallint NOT NULL DEFAULT 0;
ALTER TABLE public.items       ADD COLUMN IF NOT EXISTS public_point_checked_at timestamptz;
ALTER TABLE public.item_places ADD COLUMN IF NOT EXISTS public_point_try smallint NOT NULL DEFAULT 0;
ALTER TABLE public.item_places ADD COLUMN IF NOT EXISTS public_point_checked_at timestamptz;
ALTER TABLE public.profiles    ADD COLUMN IF NOT EXISTS public_point_try smallint NOT NULL DEFAULT 0;
ALTER TABLE public.profiles    ADD COLUMN IF NOT EXISTS public_point_checked_at timestamptz;

-- 3. Ask the edge function to check one row. Never fails the write.
CREATE OR REPLACE FUNCTION public._enqueue_public_point_check(p_table text, p_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_url text; v_secret text;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'notification_email_function_url';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'internal_function_secret';
  IF v_url IS NULL OR v_secret IS NULL THEN RETURN; END IF;
  PERFORM net.http_post(
    url => replace(v_url, 'send-notification-email', 'check-public-point'),
    headers => jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', v_secret),
    body => jsonb_build_object('table', p_table, 'id', p_id),
    timeout_milliseconds => 30000
  );
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'public point check not queued: %', SQLERRM;
END; $function$;

-- 4. BEFORE triggers: new real coordinates start again at try 0; a client
--    can't change the try; the point always follows the stored try.
CREATE OR REPLACE FUNCTION public.items_set_public_location_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.coordinates_json IS DISTINCT FROM OLD.coordinates_json THEN
    NEW.public_point_try := 0;
    NEW.public_point_checked_at := NULL;
  ELSIF current_user IN ('anon', 'authenticated') THEN
    NEW.public_point_try := OLD.public_point_try;
    NEW.public_point_checked_at := OLD.public_point_checked_at;
  END IF;
  NEW.coordinates_public := public.compute_public_point(NEW.id::text, NEW.coordinates_json, NEW.public_point_try);
  NEW.location_public    := public.compute_public_location(NEW.location);
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS trg_items_set_public_location_fields ON public.items;
CREATE TRIGGER trg_items_set_public_location_fields
  BEFORE INSERT OR UPDATE OF coordinates_json, location, public_point_try ON public.items
  FOR EACH ROW EXECUTE FUNCTION public.items_set_public_location_fields();

CREATE OR REPLACE FUNCTION public._item_places_set_public()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.coordinates_json IS DISTINCT FROM OLD.coordinates_json THEN
    NEW.public_point_try := 0;
    NEW.public_point_checked_at := NULL;
  ELSIF current_user IN ('anon', 'authenticated') THEN
    NEW.public_point_try := OLD.public_point_try;
    NEW.public_point_checked_at := OLD.public_point_checked_at;
  END IF;
  NEW.coordinates_public := public.compute_public_point((-(NEW.item_id * 10 + NEW.position))::text, NEW.coordinates_json, NEW.public_point_try);
  NEW.location_public    := public.compute_public_location(NEW.location);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.profiles_set_coordinates_public()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.location_json IS DISTINCT FROM OLD.location_json THEN
    NEW.public_point_try := 0;
    NEW.public_point_checked_at := NULL;
  ELSIF current_user IN ('anon', 'authenticated') THEN
    NEW.public_point_try := OLD.public_point_try;
    NEW.public_point_checked_at := OLD.public_point_checked_at;
  END IF;
  NEW.coordinates_public := public.compute_public_point(NEW.id::text, NEW.location_json, NEW.public_point_try);
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS trg_profiles_set_coordinates_public ON public.profiles;
CREATE TRIGGER trg_profiles_set_coordinates_public
  BEFORE INSERT OR UPDATE OF location_json, public_point_try ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_set_coordinates_public();

-- 5. AFTER triggers: queue a check when the real coordinates change.
CREATE OR REPLACE FUNCTION public._trg_queue_public_point_check()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END;
  v_col text := TG_ARGV[0];
BEGIN
  IF v_new->v_col IS NULL OR jsonb_typeof(v_new->v_col) = 'null' THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND (v_new->v_col) IS NOT DISTINCT FROM (v_old->v_col) THEN RETURN NULL; END IF;
  PERFORM public._enqueue_public_point_check(TG_TABLE_NAME, v_new->>'id');
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'public point check trigger: %', SQLERRM;
  RETURN NULL;
END; $function$;

DROP TRIGGER IF EXISTS trg_items_queue_public_point_check ON public.items;
CREATE TRIGGER trg_items_queue_public_point_check
  AFTER INSERT OR UPDATE OF coordinates_json ON public.items
  FOR EACH ROW EXECUTE FUNCTION public._trg_queue_public_point_check('coordinates_json');

DROP TRIGGER IF EXISTS trg_item_places_queue_public_point_check ON public.item_places;
CREATE TRIGGER trg_item_places_queue_public_point_check
  AFTER INSERT OR UPDATE OF coordinates_json ON public.item_places
  FOR EACH ROW EXECUTE FUNCTION public._trg_queue_public_point_check('coordinates_json');

DROP TRIGGER IF EXISTS trg_profiles_queue_public_point_check ON public.profiles;
CREATE TRIGGER trg_profiles_queue_public_point_check
  AFTER INSERT OR UPDATE OF location_json ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public._trg_queue_public_point_check('location_json');

-- 6. For the edge function (service role only): the real point and the
--    candidates, and storing the chosen try. p_key guards against a race
--    with a newer address: the try is stored only if the coordinates the
--    candidates came from are still the row's coordinates.
CREATE OR REPLACE FUNCTION public._public_point_candidates(p_table text, p_id text, p_tries integer DEFAULT 10)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_coords jsonb; v_seed text; v_list jsonb := '[]'::jsonb; k int;
BEGIN
  IF p_table = 'items' THEN
    SELECT coordinates_json, id::text INTO v_coords, v_seed FROM public.items WHERE id = p_id::bigint;
  ELSIF p_table = 'item_places' THEN
    SELECT coordinates_json, (-(item_id * 10 + position))::text INTO v_coords, v_seed FROM public.item_places WHERE id = p_id::bigint;
  ELSIF p_table = 'profiles' THEN
    SELECT location_json, id::text INTO v_coords, v_seed FROM public.profiles WHERE id = p_id::uuid;
  ELSE
    RAISE EXCEPTION 'unknown table %', p_table;
  END IF;
  IF v_coords IS NULL OR public.compute_public_point(v_seed, v_coords, 0) IS NULL THEN RETURN NULL; END IF;
  FOR k IN 0..greatest(least(p_tries, 20), 1) - 1 LOOP
    v_list := v_list || jsonb_build_array(public.compute_public_point(v_seed, v_coords, k) || jsonb_build_object('try', k));
  END LOOP;
  RETURN jsonb_build_object(
    'real', jsonb_build_object('lat', (v_coords->>'lat')::double precision, 'lng', (v_coords->>'lng')::double precision),
    'key', md5(v_coords::text),
    'candidates', v_list
  );
END; $function$;

CREATE OR REPLACE FUNCTION public._set_public_point_try(p_table text, p_id text, p_try integer, p_key text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_n int;
BEGIN
  IF p_try < 0 OR p_try > 19 THEN RAISE EXCEPTION 'bad try %', p_try; END IF;
  IF p_table = 'items' THEN
    UPDATE public.items SET public_point_try = p_try, public_point_checked_at = now()
     WHERE id = p_id::bigint AND md5(coordinates_json::text) = p_key;
  ELSIF p_table = 'item_places' THEN
    UPDATE public.item_places SET public_point_try = p_try, public_point_checked_at = now()
     WHERE id = p_id::bigint AND md5(coordinates_json::text) = p_key;
  ELSIF p_table = 'profiles' THEN
    UPDATE public.profiles SET public_point_try = p_try, public_point_checked_at = now()
     WHERE id = p_id::uuid AND md5(location_json::text) = p_key;
  ELSE
    RAISE EXCEPTION 'unknown table %', p_table;
  END IF;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n > 0;
END; $function$;

-- Rows with an address that haven't been checked yet (for the one-off
-- re-check of existing points).
CREATE OR REPLACE FUNCTION public._public_points_unchecked(p_limit integer DEFAULT 50)
RETURNS TABLE(tbl text, id text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  (SELECT 'items', i.id::text FROM public.items i
    WHERE i.coordinates_json IS NOT NULL AND i.public_point_checked_at IS NULL
      AND i.coordinates_public IS NOT NULL)
  UNION ALL
  (SELECT 'item_places', p.id::text FROM public.item_places p
    WHERE p.coordinates_json IS NOT NULL AND p.public_point_checked_at IS NULL
      AND p.coordinates_public IS NOT NULL)
  UNION ALL
  (SELECT 'profiles', pr.id::text FROM public.profiles pr
    WHERE pr.location_json IS NOT NULL AND pr.public_point_checked_at IS NULL
      AND pr.coordinates_public IS NOT NULL)
  LIMIT p_limit;
$function$;

REVOKE ALL ON FUNCTION public._enqueue_public_point_check(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._public_point_candidates(text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._set_public_point_try(text, text, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._public_points_unchecked(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._trg_queue_public_point_check() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._public_point_candidates(text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public._set_public_point_try(text, text, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public._public_points_unchecked(integer) TO service_role;
