-- The receiver chooses the pickup address (Trello #148, 2026-12-26).
--
-- Besides picking the address themselves, a pif's giver can let the chosen
-- receiver pick among some of the post's places. The giver reviews the pickup
-- details for each offered place up front; they are stored privately on the
-- receiver's interest (interests.pickup_options, no client grant). Until the
-- receiver picks, they see only each place's area and offset point
-- (get_my_pickup_choices) and no address. choose_pickup_place() — by the
-- receiver, or by the giver on their behalf — turns the chosen option into
-- pickup_details, sends it in the chat and tells the other person.
-- Additive and idempotent; installed builds keep using the older RPCs.

ALTER TABLE public.interests ADD COLUMN IF NOT EXISTS pickup_options jsonb;

CREATE OR REPLACE FUNCTION public._insert_pif_system_messages(p_conversation_id uuid, p_item_id bigint, p_owner_id uuid, p_receiver_id uuid, p_place smallint DEFAULT -1)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_title text;
  v_desc text;
  v_item_type text;
  v_item_pref text;
  v_meet_elsewhere boolean;
  v_meet_line text;
  v_item_addr text;
  v_item_location text;
  v_time_window text;
  v_door_code text;
  v_floor int;
  v_instructions text;
  v_phone text;
  v_profile_pref text;
  v_profile_addr text;
  v_pref text;
  v_addr text;
  v_handover_line text;
  v_addr_line text;
  v_floor_line text;
  v_door_line text;
  v_instr_line text;
  v_phone_line text;
  v_time_line text;
  v_details_block text;
  v_receiver_msg text;
  v_piffer_msg text;
  v_is_wish boolean;
  v_existing int;
  v_helper_name text;
  v_details jsonb;
  v_options int := 0;
  v_receiver_name text;
begin
  select count(*) into v_existing
    from public.messages
   where conversation_id = p_conversation_id
     and is_system_message = true;
  if v_existing > 0 then
    return;
  end if;

  select coalesce(title, ''), coalesce(description, ''), item_type,
         pickup_preference, pickup_address, location, preferred_time_window,
         pickup_door_code, pickup_floor, pickup_instructions, can_meet_elsewhere,
         phone
    into v_title, v_desc, v_item_type, v_item_pref, v_item_addr, v_item_location, v_time_window,
         v_door_code, v_floor, v_instructions, v_meet_elsewhere,
         v_phone
    from public.items
   where id = p_item_id;

  v_is_wish := (v_item_type = 'request');

  -- A pif at several places (Trello #148): the giver picked which address and
  -- pickup details the receiver gets, or none.
  if not v_is_wish and p_place is distinct from -1
     and exists (select 1 from public.item_places where item_id = p_item_id) then
    if p_place = 0 then
      v_item_addr := coalesce(nullif(btrim(v_item_addr), ''), v_item_location);
    elsif p_place between 1 and 3 then
      select location, pickup_door_code, pickup_floor, pickup_instructions
        into v_item_addr, v_door_code, v_floor, v_instructions
        from public.item_places where item_id = p_item_id and position = p_place;
    else
      v_item_addr := null; v_door_code := null; v_floor := null; v_instructions := null;
    end if;
  end if;

  -- Pickup details the giver reviewed when choosing the receiver (2026-12-20):
  -- exactly what they left switched on, nothing else.
  if not v_is_wish then
    select n.pickup_details, coalesce(jsonb_array_length(n.pickup_options), 0)
      into v_details, v_options
      from public.interests n
     where n.item_id = p_item_id and n.user_id = p_receiver_id
     limit 1;
    if v_details is not null then
      v_item_addr    := v_details->>'address';
      v_door_code    := v_details->>'door_code';
      v_floor        := (v_details->>'floor')::int;
      v_instructions := v_details->>'instructions';
      v_phone        := v_details->>'phone';
    elsif v_options > 0 then
      -- The receiver picks the address (2026-12-26): nothing is sent until
      -- they do; choose_pickup_place() then sends the chosen one.
      v_item_addr := null; v_door_code := null; v_floor := null;
      v_instructions := null; v_phone := null;
    end if;
  end if;

  if v_is_wish then
    select coalesce(nullif(trim(coalesce(first_name, '') || ' ' || coalesce(left(last_name, 1), '')), ''), 'personen')
      into v_helper_name
      from public.profiles where id = p_receiver_id;

    v_receiver_msg :=
      'Önskaren vill gärna att du uppfyller önskan "' || v_title || '".'
      || case when btrim(coalesce(v_desc,'')) <> ''
              then E'\n\nBeskrivning: ' || v_desc
              else '' end
      || E'\n\nSkriv här till önskaren för att bekräfta detaljer.';

    v_piffer_msg :=
      'Du har valt ' || v_helper_name || ' till att uppfylla önskan "' || v_title || '".'
      || case when btrim(coalesce(v_desc,'')) <> ''
              then E'\n\nBeskrivning: ' || v_desc
              else '' end
      || E'\n\nSkriv här för att bekräfta tid och plats.';

  else
    select pickup_preference
      into v_profile_pref
      from public.profiles
     where id = p_owner_id;

    v_pref := coalesce(nullif(btrim(v_item_pref), ''), nullif(btrim(v_profile_pref), ''));
    -- Only an address the owner chose to share on this pif; no profile fallback.
    v_addr := nullif(btrim(v_item_addr), '');

    if v_options > 0 then
      v_handover_line := 'Överlämning: Du väljer själv var du hämtar – välj en av piffarens adresser här i chatten, så får du adressen och hämtinfon direkt.';
    elsif v_pref = 'meetup' then
      v_handover_line := case when v_addr is not null
        then 'Överlämning: Ses på adressen nedan.'
        else 'Överlämning: Ses på piffarens adress – piffaren skickar den här i chatten.' end;
    elsif v_pref = 'leave_at_door' then
      v_handover_line := case when v_addr is not null
        then 'Överlämning: Piffaren lämnar föremålet vid dörren.'
        else 'Överlämning: Piffaren lämnar föremålet vid dörren och skickar adressen här i chatten.' end;
    else
      v_handover_line := null;
    end if;

    if v_addr is not null then
      v_addr_line := 'Adress: ' || v_addr;
    end if;

    if v_floor is not null then
      v_floor_line := 'Våning: ' || v_floor::text;
    end if;

    if v_door_code is not null and btrim(v_door_code) <> '' then
      v_door_line := 'Portkod: ' || btrim(v_door_code);
    end if;

    if v_instructions is not null and btrim(v_instructions) <> '' then
      v_instr_line := 'Upphämtningsinstruktioner: ' || btrim(v_instructions);
    end if;

    -- Only a number the owner chose to share on this pif; no profile fallback.
    if v_phone is not null and btrim(v_phone) <> '' then
      v_phone_line := 'Telefon: ' || btrim(v_phone);
    end if;

    if coalesce(v_meet_elsewhere, false) then
      v_meet_line := 'Piffaren kan också mötas upp på annan plats – kom överens om var här i chatten.';
    end if;

    if v_time_window is not null and btrim(v_time_window) <> '' then
      v_time_line := 'Önskad tid: ' || btrim(v_time_window);
    end if;

    v_details_block :=
         case when v_handover_line is not null then E'\n' || v_handover_line else '' end
      || case when v_addr_line     is not null then E'\n' || v_addr_line     else '' end
      || case when v_floor_line    is not null then E'\n' || v_floor_line    else '' end
      || case when v_door_line     is not null then E'\n' || v_door_line     else '' end
      || case when v_instr_line    is not null then E'\n' || v_instr_line    else '' end
      || case when v_phone_line    is not null then E'\n' || v_phone_line    else '' end
      || case when v_time_line     is not null then E'\n' || v_time_line     else '' end
      || case when v_meet_line     is not null then E'\n' || v_meet_line     else '' end;

    v_receiver_msg :=
      'Du har valts som mottagare för "' || v_title || '".'
      || case when btrim(coalesce(v_desc,'')) <> ''
              then E'\n\nBeskrivning: ' || v_desc
              else '' end
      || case when v_details_block <> ''
              then E'\n' || v_details_block
              else '' end
      || E'\n\nSkriv här till piffaren för att bekräfta detaljer.';

    v_receiver_name := coalesce((select nullif(trim(coalesce(first_name, '') || ' ' || coalesce(left(last_name, 1), '')), '') from public.profiles where id = p_receiver_id), 'mottagaren');

    v_piffer_msg :=
      'Du har valt ' || coalesce((select nullif(trim(coalesce(first_name, '') || ' ' || coalesce(left(last_name, 1), '')), '') from public.profiles where id = p_receiver_id), 'en mottagare') || ' som mottagare för "' || v_title || '".'
      || case
           when v_options > 0
             then E'\n\n' || v_receiver_name || ' väljer hämtadress bland ' || v_options::text
                  || ' adresser och får då den adressen med hämtinfon du angav. Du får en avisering när valet är gjort.'
           when v_details_block <> ''
             then E'\n\nFöljande information har skickats till mottagaren:' || v_details_block
           else E'\n\nIngen upphämtningsinformation var ifylld – komplettera direkt i chatten.'
         end
      || E'\n\nSkriv här till mottagaren för att bekräfta tid och plats.';
  end if;

  insert into public.messages
    (conversation_id, sender_id, content, is_system_message, target_user_id)
  values
    (p_conversation_id, p_owner_id, v_receiver_msg, true, p_receiver_id),
    (p_conversation_id, p_owner_id, v_piffer_msg,   true, p_owner_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_item_private_location(p_item_id bigint)
 RETURNS TABLE(coordinates_json jsonb, location text, pickup_address text, pickup_door_code text, pickup_floor integer, pickup_instructions text, phone text, is_owner boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid   uuid := (SELECT auth.uid());
  v_owner uuid;
  v_place smallint;
  v_details jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT i.user_id INTO v_owner FROM public.items i WHERE i.id = p_item_id;

  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'item not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_owner <> v_uid AND NOT EXISTS (
    SELECT 1 FROM public.interests n
    WHERE n.item_id = p_item_id AND n.user_id = v_uid AND n.status = 'selected'
  ) THEN
    RAISE EXCEPTION 'not authorised for this item location' USING ERRCODE = '42501';
  END IF;

  -- The details the giver chose for this receiver when selecting them. While
  -- the receiver still has to pick an address, nothing is shown.
  IF v_owner <> v_uid AND EXISTS (
    SELECT 1 FROM public.interests n WHERE n.item_id = p_item_id AND n.user_id = v_uid
       AND n.status = 'selected' AND n.pickup_details IS NULL AND n.pickup_options IS NOT NULL
  ) THEN
    RETURN QUERY SELECT NULL::jsonb, NULL::text, NULL::text, NULL::text, NULL::integer,
                        NULL::text, NULL::text, false;
    RETURN;
  END IF;

  IF v_owner <> v_uid THEN
    SELECT n.pickup_details INTO v_details FROM public.interests n
     WHERE n.item_id = p_item_id AND n.user_id = v_uid AND n.status = 'selected' LIMIT 1;
    IF v_details IS NOT NULL THEN
      RETURN QUERY SELECT v_details->'coordinates', v_details->>'address', v_details->>'address',
                          v_details->>'door_code', (v_details->>'floor')::integer,
                          v_details->>'instructions', v_details->>'phone', false;
      RETURN;
    END IF;
  END IF;

  IF v_owner <> v_uid AND EXISTS (SELECT 1 FROM public.item_places pl WHERE pl.item_id = p_item_id) THEN
    SELECT n.pickup_place INTO v_place FROM public.interests n
     WHERE n.item_id = p_item_id AND n.user_id = v_uid AND n.status = 'selected' LIMIT 1;
    IF v_place IS NULL THEN
      RETURN QUERY SELECT NULL::jsonb, NULL::text, NULL::text, NULL::text, NULL::integer,
                          NULL::text, i.phone, false FROM public.items i WHERE i.id = p_item_id;
      RETURN;
    ELSIF v_place BETWEEN 1 AND 3 THEN
      RETURN QUERY SELECT pl.coordinates_json, pl.location, pl.location, pl.pickup_door_code,
                          pl.pickup_floor, pl.pickup_instructions, i.phone, false
                     FROM public.item_places pl JOIN public.items i ON i.id = pl.item_id
                    WHERE pl.item_id = p_item_id AND pl.position = v_place;
      RETURN;
    END IF;
  END IF;

  RETURN QUERY
  SELECT i.coordinates_json, i.location, i.pickup_address, i.pickup_door_code,
         i.pickup_floor, i.pickup_instructions, i.phone, (i.user_id = v_uid)
  FROM public.items i
  WHERE i.id = p_item_id;
END;
$function$;

-- p_place: 0 = the post's main place, 1-3 = an extra place, NULL = none.
-- p_pickup: {share_address bool, door_code text, floor int, instructions text, phone text}.
CREATE OR REPLACE FUNCTION public.select_receiver_with_pickup(p_item_id bigint, p_receiver_id uuid, p_place smallint, p_pickup jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_item record;
  v_addr text;
  v_coords jsonb;
  v_floor_txt text := nullif(btrim(coalesce(p_pickup->>'floor', '')), '');
  v_floor int;
  v_door text := nullif(btrim(coalesce(p_pickup->>'door_code', '')), '');
  v_instr text := nullif(btrim(coalesce(p_pickup->>'instructions', '')), '');
  v_phone text := nullif(btrim(coalesce(p_pickup->>'phone', '')), '');
BEGIN
  SELECT id, user_id, item_type, location, pickup_address, coordinates_json
    INTO v_item FROM public.items WHERE id = p_item_id;
  IF v_item.id IS NULL THEN
    RAISE EXCEPTION 'Item not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_item.user_id IS DISTINCT FROM (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized to select a receiver for this item' USING ERRCODE = '42501';
  END IF;
  IF v_item.item_type = 'request' THEN
    RAISE EXCEPTION 'not_a_pif' USING ERRCODE = '22023';
  END IF;
  IF p_place IS NOT NULL AND p_place NOT BETWEEN 0 AND 3 THEN
    RAISE EXCEPTION 'invalid_place' USING ERRCODE = '22023';
  END IF;
  IF length(coalesce(v_door, '')) > 40 OR length(coalesce(v_instr, '')) > 500 OR length(coalesce(v_phone, '')) > 40 THEN
    RAISE EXCEPTION 'pickup_too_long' USING ERRCODE = '22023';
  END IF;
  IF v_floor_txt IS NOT NULL THEN
    IF v_floor_txt !~ '^-?[0-9]{1,3}$' THEN
      RAISE EXCEPTION 'invalid_floor' USING ERRCODE = '22023';
    END IF;
    v_floor := v_floor_txt::int;
  END IF;

  IF coalesce((p_pickup->>'share_address')::boolean, false) AND p_place IS NOT NULL THEN
    IF p_place = 0 THEN
      v_addr := coalesce(nullif(btrim(v_item.pickup_address), ''), nullif(btrim(v_item.location), ''));
      v_coords := v_item.coordinates_json;
    ELSE
      SELECT nullif(btrim(pl.location), ''), pl.coordinates_json INTO v_addr, v_coords
        FROM public.item_places pl WHERE pl.item_id = p_item_id AND pl.position = p_place;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'place_not_found' USING ERRCODE = 'P0002';
      END IF;
    END IF;
  END IF;

  UPDATE public.interests
     SET pickup_options = NULL,
         pickup_details = jsonb_strip_nulls(jsonb_build_object(
           'address', v_addr,
           'coordinates', CASE WHEN v_addr IS NOT NULL THEN v_coords END,
           'door_code', v_door, 'floor', v_floor,
           'instructions', v_instr, 'phone', v_phone))
   WHERE item_id = p_item_id AND user_id = p_receiver_id;

  RETURN public._select_receiver(p_item_id, p_receiver_id, p_place);
END;
$function$;
REVOKE ALL ON FUNCTION public.select_receiver_with_pickup(bigint, uuid, smallint, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.select_receiver_with_pickup(bigint, uuid, smallint, jsonb) TO authenticated;

-- The older entry points don't pass details: drop any left from an earlier
-- selection so the post's own details apply, as before.
CREATE OR REPLACE FUNCTION public.select_receiver(p_item_id bigint, p_receiver_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  UPDATE public.interests n SET pickup_details = NULL, pickup_options = NULL
   WHERE n.item_id = p_item_id AND n.user_id = p_receiver_id
     AND (n.pickup_details IS NOT NULL OR n.pickup_options IS NOT NULL)
     AND EXISTS (SELECT 1 FROM public.items i WHERE i.id = p_item_id AND i.user_id = (SELECT auth.uid()));
  RETURN public._select_receiver(p_item_id, p_receiver_id, (-1)::smallint);
END;
$function$;

CREATE OR REPLACE FUNCTION public.select_receiver_at_place(p_item_id bigint, p_receiver_id uuid, p_place smallint)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF p_place IS NOT NULL AND p_place NOT BETWEEN 0 AND 3 THEN
    RAISE EXCEPTION 'invalid_place' USING ERRCODE = '22023';
  END IF;
  UPDATE public.interests n SET pickup_details = NULL, pickup_options = NULL
   WHERE n.item_id = p_item_id AND n.user_id = p_receiver_id
     AND (n.pickup_details IS NOT NULL OR n.pickup_options IS NOT NULL)
     AND EXISTS (SELECT 1 FROM public.items i WHERE i.id = p_item_id AND i.user_id = (SELECT auth.uid()));
  RETURN public._select_receiver(p_item_id, p_receiver_id, p_place);
END;
$function$;

-- p_options: [{place: 0-3, pickup: {door_code, floor, instructions, phone}}, ...],
-- 2 to 4 distinct places. The address of each is always offered.
CREATE OR REPLACE FUNCTION public.select_receiver_let_choose(p_item_id bigint, p_receiver_id uuid, p_options jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_item record;
  v_opt jsonb;
  v_place smallint;
  v_addr text;
  v_coords jsonb;
  v_floor_txt text;
  v_door text;
  v_instr text;
  v_phone text;
  v_out jsonb := '[]'::jsonb;
  v_seen smallint[] := '{}';
BEGIN
  SELECT id, user_id, item_type, location, pickup_address, coordinates_json
    INTO v_item FROM public.items WHERE id = p_item_id;
  IF v_item.id IS NULL THEN
    RAISE EXCEPTION 'Item not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_item.user_id IS DISTINCT FROM (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized to select a receiver for this item' USING ERRCODE = '42501';
  END IF;
  IF v_item.item_type = 'request' THEN
    RAISE EXCEPTION 'not_a_pif' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_options) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_options) NOT BETWEEN 2 AND 4 THEN
    RAISE EXCEPTION 'invalid_options' USING ERRCODE = '22023';
  END IF;

  FOR v_opt IN SELECT * FROM jsonb_array_elements(p_options) LOOP
    IF coalesce(v_opt->>'place', '') !~ '^[0-3]$' THEN
      RAISE EXCEPTION 'invalid_place' USING ERRCODE = '22023';
    END IF;
    v_place := (v_opt->>'place')::smallint;
    IF v_place = ANY (v_seen) THEN
      RAISE EXCEPTION 'invalid_options' USING ERRCODE = '22023';
    END IF;
    v_seen := v_seen || v_place;

    IF v_place = 0 THEN
      v_addr := coalesce(nullif(btrim(v_item.pickup_address), ''), nullif(btrim(v_item.location), ''));
      v_coords := v_item.coordinates_json;
    ELSE
      SELECT nullif(btrim(pl.location), ''), pl.coordinates_json INTO v_addr, v_coords
        FROM public.item_places pl WHERE pl.item_id = p_item_id AND pl.position = v_place;
    END IF;
    IF v_addr IS NULL THEN
      RAISE EXCEPTION 'place_not_found' USING ERRCODE = 'P0002';
    END IF;

    v_door := nullif(btrim(coalesce(v_opt->'pickup'->>'door_code', '')), '');
    v_instr := nullif(btrim(coalesce(v_opt->'pickup'->>'instructions', '')), '');
    v_phone := nullif(btrim(coalesce(v_opt->'pickup'->>'phone', '')), '');
    v_floor_txt := nullif(btrim(coalesce(v_opt->'pickup'->>'floor', '')), '');
    IF length(coalesce(v_door, '')) > 40 OR length(coalesce(v_instr, '')) > 500 OR length(coalesce(v_phone, '')) > 40 THEN
      RAISE EXCEPTION 'pickup_too_long' USING ERRCODE = '22023';
    END IF;
    IF v_floor_txt IS NOT NULL AND v_floor_txt !~ '^-?[0-9]{1,3}$' THEN
      RAISE EXCEPTION 'invalid_floor' USING ERRCODE = '22023';
    END IF;

    v_out := v_out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'position', v_place, 'address', v_addr, 'coordinates', v_coords,
      'door_code', v_door, 'floor', v_floor_txt::int,
      'instructions', v_instr, 'phone', v_phone)));
  END LOOP;

  UPDATE public.interests SET pickup_details = NULL, pickup_options = v_out
   WHERE item_id = p_item_id AND user_id = p_receiver_id;

  RETURN public._select_receiver(p_item_id, p_receiver_id, NULL::smallint);
END;
$function$;
REVOKE ALL ON FUNCTION public.select_receiver_let_choose(bigint, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.select_receiver_let_choose(bigint, uuid, jsonb) TO authenticated;

-- The places offered to the chosen receiver who still has to pick one.
-- The receiver gets only each place's area and offset point; the giver also
-- gets the address. No rows = nothing to pick (any more).
CREATE OR REPLACE FUNCTION public.get_my_pickup_choices(p_item_id bigint)
 RETURNS TABLE(place smallint, area text, coordinates jsonb, address text)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_owner uuid;
  v_options jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT i.user_id INTO v_owner FROM public.items i WHERE i.id = p_item_id;
  SELECT n.pickup_options INTO v_options FROM public.interests n
   WHERE n.item_id = p_item_id AND n.status = 'selected' AND n.pickup_details IS NULL
     AND (n.user_id = v_uid OR v_owner = v_uid)
   LIMIT 1;
  IF v_options IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT (o->>'position')::smallint,
         CASE WHEN (o->>'position') = '0' THEN i.location_public ELSE pl.location_public END,
         CASE WHEN (o->>'position') = '0' THEN i.coordinates_public ELSE pl.coordinates_public END,
         CASE WHEN v_owner = v_uid THEN o->>'address' END
    FROM jsonb_array_elements(v_options) o
    JOIN public.items i ON i.id = p_item_id
    LEFT JOIN public.item_places pl ON pl.item_id = p_item_id AND pl.position = (o->>'position')::smallint
   ORDER BY (o->>'position')::smallint;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_my_pickup_choices(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_pickup_choices(bigint) TO authenticated;

-- The receiver picks one of the offered places, or the giver picks it for
-- them. The chosen place's address and details go to the receiver in the
-- chat; the other person is notified.
CREATE OR REPLACE FUNCTION public.choose_pickup_place(p_item_id bigint, p_place smallint)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_owner uuid;
  v_title text;
  v_interest record;
  v_opt jsonb;
  v_by_owner boolean;
  v_conversation_id uuid;
  v_receiver_name text;
  v_block text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT i.user_id, coalesce(i.title, '') INTO v_owner, v_title FROM public.items i WHERE i.id = p_item_id;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'Item not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT n.id, n.user_id, n.pickup_options INTO v_interest
    FROM public.interests n
   WHERE n.item_id = p_item_id AND n.status = 'selected'
     AND (n.user_id = v_uid OR v_owner = v_uid)
   LIMIT 1
   FOR UPDATE;
  IF v_interest.id IS NULL THEN
    RAISE EXCEPTION 'Not authorized for this item' USING ERRCODE = '42501';
  END IF;
  IF v_interest.pickup_options IS NULL THEN
    RAISE EXCEPTION 'no_pickup_choice' USING ERRCODE = '22023';
  END IF;
  v_by_owner := (v_owner = v_uid);

  SELECT o INTO v_opt FROM jsonb_array_elements(v_interest.pickup_options) o
   WHERE (o->>'position')::smallint = p_place;
  IF v_opt IS NULL THEN
    RAISE EXCEPTION 'place_not_found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.interests
     SET pickup_details = v_opt - 'position', pickup_place = p_place, pickup_options = NULL
   WHERE id = v_interest.id;

  v_receiver_name := coalesce((SELECT nullif(trim(coalesce(first_name, '') || ' ' || coalesce(left(last_name, 1), '')), '')
                                 FROM public.profiles WHERE id = v_interest.user_id), 'Mottagaren');
  v_block := 'Adress: ' || (v_opt->>'address')
    || CASE WHEN v_opt ? 'floor' THEN E'\nVåning: ' || (v_opt->>'floor') ELSE '' END
    || CASE WHEN v_opt ? 'door_code' THEN E'\nPortkod: ' || (v_opt->>'door_code') ELSE '' END
    || CASE WHEN v_opt ? 'instructions' THEN E'\nUpphämtningsinstruktioner: ' || (v_opt->>'instructions') ELSE '' END
    || CASE WHEN v_opt ? 'phone' THEN E'\nTelefon: ' || (v_opt->>'phone') ELSE '' END;

  SELECT c.id INTO v_conversation_id
    FROM public.conversations c
    JOIN public.conversation_participants cp1 ON cp1.conversation_id = c.id AND cp1.user_id = v_owner
    JOIN public.conversation_participants cp2 ON cp2.conversation_id = c.id AND cp2.user_id = v_interest.user_id
   WHERE c.item_id = p_item_id
   LIMIT 1;

  IF v_conversation_id IS NOT NULL THEN
    INSERT INTO public.messages (conversation_id, sender_id, content, is_system_message, target_user_id)
    VALUES
      (v_conversation_id, v_owner,
       CASE WHEN v_by_owner THEN 'Piffaren har valt hämtadress åt dig för "' ELSE 'Du valde hämtadress för "' END
         || v_title || E'".\n\n' || v_block, true, v_interest.user_id),
      (v_conversation_id, v_owner,
       CASE WHEN v_by_owner THEN 'Du valde hämtadress åt ' || v_receiver_name || ': '
            ELSE v_receiver_name || ' valde hämtadress: ' END
         || (v_opt->>'address') || E'.\n\nAdressen och hämtinfon du angav för den har skickats till mottagaren.',
       true, v_owner);
  END IF;

  PERFORM public.create_notification(
    p_user_id => CASE WHEN v_by_owner THEN v_interest.user_id ELSE v_owner END,
    p_type    => 'pickup_place_chosen',
    p_payload => jsonb_build_object(
      'title', CASE WHEN v_by_owner THEN 'Piffaren har valt hämtadress för "' || v_title || '".'
                    ELSE v_receiver_name || ' har valt hämtadress för "' || v_title || '".' END,
      'content', 'Öppna chatten för att se adressen.',
      'action_url', CASE WHEN v_conversation_id IS NOT NULL THEN '/messages?conversation=' || v_conversation_id::text END,
      'conversation_id', v_conversation_id,
      'reference_id', p_item_id::text, 'reference_type', 'item',
      'item_id', p_item_id, 'item_title', v_title,
      'actor_id', v_uid));

  RETURN jsonb_build_object('conversation_id', v_conversation_id, 'place', p_place);
END;
$function$;
REVOKE ALL ON FUNCTION public.choose_pickup_place(bigint, smallint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.choose_pickup_place(bigint, smallint) TO authenticated;
