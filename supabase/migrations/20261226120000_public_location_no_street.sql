-- The public area of a post or extra place (items.location_public,
-- item_places.location_public) must never contain a street address.
--
-- The old compute_public_location() took the second-to-last comma part as the
-- town. That is right for Mapbox addresses ("Storgatan 5, 123 45 Stockholm,
-- Sverige" -> "Stockholm, Sverige"), but an address without a country at the
-- end ("Storgatan 5, Stockholm") made the street the "town", and a single
-- part ("Storgatan 5") was returned almost whole.
--
-- Now: postcodes are stripped from every part, the first part of a
-- multi-part address (street or place name) is never used for 3+ parts, and
-- any remaining part that still holds a digit (a house number) is dropped.
-- Results for normal Mapbox addresses are unchanged.

CREATE OR REPLACE FUNCTION public.compute_public_location(p_location text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  raw text[]; parts text[] := '{}'; p text; n int;
  town text; country text; i int; first_candidate int;
BEGIN
  IF p_location IS NULL OR btrim(p_location) = '' THEN RETURN NULL; END IF;

  raw := string_to_array(p_location, ',');
  FOREACH p IN ARRAY raw LOOP
    p := btrim(p);
    p := btrim(regexp_replace(p, '^\d{3}\s?\d{2}\s+', ''));      -- "123 45 Stockholm"
    p := btrim(regexp_replace(p, '^\d{4,6}\s+', ''));             -- "1234 Oslo"
    p := btrim(regexp_replace(p, '\s+\d{4,6}(-\d{4})?$', ''));    -- "Utah 84624"
    IF p <> '' THEN parts := parts || p; END IF;
  END LOOP;

  n := coalesce(array_length(parts, 1), 0);
  IF n = 0 THEN RETURN NULL; END IF;

  IF n = 1 THEN
    -- A lone part with a digit left in it is a street address: show nothing.
    IF parts[1] ~ '\d' THEN RETURN NULL; END IF;
    RETURN parts[1];
  END IF;

  country := parts[n];
  IF country ~ '\d' THEN country := NULL; END IF;

  -- For 3+ parts the first is the street or place name; never use it.
  first_candidate := CASE WHEN n >= 3 THEN 2 ELSE 1 END;
  FOR i IN REVERSE (n - 1)..first_candidate LOOP
    IF parts[i] !~ '\d' THEN town := parts[i]; EXIT; END IF;
  END LOOP;

  IF town IS NULL THEN RETURN country; END IF;
  IF country IS NULL OR country = town THEN RETURN town; END IF;
  RETURN town || ', ' || country;
END; $function$;

-- Recompute stored values that change. Setting location_public directly fires
-- no other trigger on these tables.
UPDATE public.items
   SET location_public = public.compute_public_location(location)
 WHERE location_public IS DISTINCT FROM public.compute_public_location(location);

UPDATE public.item_places
   SET location_public = public.compute_public_location(location)
 WHERE location_public IS DISTINCT FROM public.compute_public_location(location);
