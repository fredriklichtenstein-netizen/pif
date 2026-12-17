-- Secondary addresses and posts at several places (Trello #148, 2026-12-18).
--
-- 1. profile_addresses: up to 3 extra saved addresses per person ("Jobbet",
--    "Landstället"), each with its own pickup details. Owner-only, like the
--    profile's own address.
-- 2. item_places: up to 3 extra places for a post (pif or wish). Each gets its
--    own offset map point (coordinates_public) and area (location_public);
--    only those columns are readable by others. The exact address and pickup
--    details are never granted.
-- 3. item_drafts.extra_places: a draft's places, copied by _publish_draft.
-- 4. interests.pickup_place + select_receiver_at_place(): when a pif has extra
--    places, the giver may pick which address (with its pickup details) goes
--    into the system message to the chosen receiver; 0 = the main place,
--    1-3 = an extra place, NULL = none (they agree in the chat).
--    select_receiver(item, receiver) is unchanged for installed app builds.
-- Additive only: older builds keep working and simply see the main place.

-- 1. Saved addresses ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profile_addresses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 40),
  address text NOT NULL CHECK (char_length(btrim(address)) BETWEEN 1 AND 300),
  location_json jsonb NOT NULL,
  pickup_door_code text CHECK (pickup_door_code IS NULL OR char_length(pickup_door_code) <= 40),
  pickup_floor integer CHECK (pickup_floor IS NULL OR pickup_floor BETWEEN -10 AND 200),
  pickup_instructions text CHECK (pickup_instructions IS NULL OR char_length(pickup_instructions) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS profile_addresses_user_idx ON public.profile_addresses (user_id);

ALTER TABLE public.profile_addresses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profile_addresses FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profile_addresses TO authenticated;

DROP POLICY IF EXISTS "Own saved addresses" ON public.profile_addresses;
CREATE POLICY "Own saved addresses" ON public.profile_addresses
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public._profile_addresses_before_write()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  NEW.updated_at := now();
  IF NEW.location_json IS NULL
     OR NULLIF(NEW.location_json->>'lat', '') IS NULL
     OR NULLIF(NEW.location_json->>'lng', '') IS NULL THEN
    RAISE EXCEPTION 'address_coordinates_missing' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' AND (
    SELECT count(*) FROM public.profile_addresses WHERE user_id = NEW.user_id
  ) >= 3 THEN
    RAISE EXCEPTION 'too_many_addresses' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_profile_addresses_before_write ON public.profile_addresses;
CREATE TRIGGER trg_profile_addresses_before_write
  BEFORE INSERT OR UPDATE ON public.profile_addresses
  FOR EACH ROW EXECUTE FUNCTION public._profile_addresses_before_write();

-- 2. A post's extra places ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.item_places (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id bigint NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 3),
  location text NOT NULL,
  coordinates_json jsonb NOT NULL,
  pickup_door_code text,
  pickup_floor integer,
  pickup_instructions text,
  coordinates_public jsonb,
  location_public text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (item_id, position)
);

ALTER TABLE public.item_places ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.item_places FROM anon, authenticated;
-- Public columns only, like items: never location / coordinates_json / pickup_*.
GRANT SELECT (id, item_id, position, coordinates_public, location_public)
  ON public.item_places TO anon, authenticated;

DROP POLICY IF EXISTS "Places are public" ON public.item_places;
CREATE POLICY "Places are public" ON public.item_places
  FOR SELECT TO anon, authenticated USING (true);

-- Same server-side offset as items, seeded per place: a negative seed can
-- never coincide with a real item id.
CREATE OR REPLACE FUNCTION public._item_places_set_public()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $function$
BEGIN
  NEW.coordinates_public := public.compute_public_coordinates(-(NEW.item_id * 10 + NEW.position), NEW.coordinates_json);
  NEW.location_public    := public.compute_public_location(NEW.location);
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_item_places_set_public ON public.item_places;
CREATE TRIGGER trg_item_places_set_public
  BEFORE INSERT OR UPDATE ON public.item_places
  FOR EACH ROW EXECUTE FUNCTION public._item_places_set_public();

-- Validates and normalises a places array: [{location, coordinates:{lat,lng},
-- pickup_door_code?, pickup_floor?, pickup_instructions?}], at most 3.
CREATE OR REPLACE FUNCTION public._valid_places(p_places jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public' AS $function$
DECLARE
  v_out jsonb := '[]'::jsonb;
  v_p jsonb;
  v_lat double precision;
  v_lng double precision;
BEGIN
  IF p_places IS NULL OR jsonb_typeof(p_places) <> 'array' THEN
    RETURN '[]'::jsonb;
  END IF;
  IF jsonb_array_length(p_places) > 3 THEN
    RAISE EXCEPTION 'too_many_places' USING ERRCODE = 'P0001';
  END IF;
  FOR v_p IN SELECT value FROM jsonb_array_elements(p_places) LOOP
    v_lat := NULLIF(v_p->'coordinates'->>'lat', '')::double precision;
    v_lng := NULLIF(v_p->'coordinates'->>'lng', '')::double precision;
    IF btrim(coalesce(v_p->>'location', '')) = '' OR v_lat IS NULL OR v_lng IS NULL
       OR v_lat NOT BETWEEN -90 AND 90 OR v_lng NOT BETWEEN -180 AND 180 THEN
      RAISE EXCEPTION 'invalid_place' USING ERRCODE = 'P0001';
    END IF;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'location', left(btrim(v_p->>'location'), 300),
      'coordinates', jsonb_build_object('lat', v_lat, 'lng', v_lng),
      'pickup_door_code', NULLIF(left(btrim(coalesce(v_p->>'pickup_door_code', '')), 40), ''),
      'pickup_floor', CASE WHEN coalesce(v_p->>'pickup_floor', '') ~ '^-?\d{1,3}$'
                           THEN (v_p->>'pickup_floor')::int END,
      'pickup_instructions', NULLIF(left(btrim(coalesce(v_p->>'pickup_instructions', '')), 500), '')
    ));
  END LOOP;
  RETURN v_out;
END;
$function$;

CREATE OR REPLACE FUNCTION public._write_item_places(p_item_id bigint, p_places jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_places jsonb := public._valid_places(p_places);
  v_i int := 0;
  v_p jsonb;
BEGIN
  DELETE FROM public.item_places WHERE item_id = p_item_id;
  FOR v_p IN SELECT value FROM jsonb_array_elements(v_places) LOOP
    v_i := v_i + 1;
    INSERT INTO public.item_places
      (item_id, position, location, coordinates_json, pickup_door_code, pickup_floor, pickup_instructions)
    VALUES
      (p_item_id, v_i, v_p->>'location', v_p->'coordinates', v_p->>'pickup_door_code',
       (v_p->>'pickup_floor')::int, v_p->>'pickup_instructions');
  END LOOP;
END;
$function$;
REVOKE ALL ON FUNCTION public._write_item_places(bigint, jsonb) FROM PUBLIC, anon, authenticated;

-- Owner sets a post's extra places (replaces them all).
CREATE OR REPLACE FUNCTION public.set_item_places(p_item_id bigint, p_places jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.items WHERE id = p_item_id AND user_id = (SELECT auth.uid())
  ) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public._write_item_places(p_item_id, p_places);
END;
$function$;
REVOKE ALL ON FUNCTION public.set_item_places(bigint, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_item_places(bigint, jsonb) TO authenticated;

-- Owner reads a post's extra places in full (for editing).
CREATE OR REPLACE FUNCTION public.get_my_item_places(p_item_id bigint)
RETURNS TABLE(item_position smallint, location text, coordinates_json jsonb,
              pickup_door_code text, pickup_floor integer, pickup_instructions text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT pl.position, pl.location, pl.coordinates_json, pl.pickup_door_code,
         pl.pickup_floor, pl.pickup_instructions
    FROM public.item_places pl
    JOIN public.items i ON i.id = pl.item_id
   WHERE pl.item_id = p_item_id AND i.user_id = (SELECT auth.uid())
   ORDER BY pl.position;
$function$;
REVOKE ALL ON FUNCTION public.get_my_item_places(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_item_places(bigint) TO authenticated;

-- 3. Drafts carry their places ------------------------------------------------
ALTER TABLE public.item_drafts ADD COLUMN IF NOT EXISTS extra_places jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.item_drafts DROP CONSTRAINT IF EXISTS item_drafts_extra_places_max;
ALTER TABLE public.item_drafts ADD CONSTRAINT item_drafts_extra_places_max
  CHECK (jsonb_typeof(extra_places) = 'array' AND jsonb_array_length(extra_places) <= 3);

CREATE OR REPLACE FUNCTION public._publish_draft(p_draft_id bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  d public.item_drafts;
  v_missing text[];
  v_item_id bigint;
BEGIN
  SELECT * INTO d FROM public.item_drafts WHERE id = p_draft_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'draft_not_found' USING ERRCODE = 'P0002';
  END IF;

  v_missing := public._draft_missing_fields(d);
  IF cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION 'draft_incomplete' USING ERRCODE = 'P0001', DETAIL = array_to_string(v_missing, ',');
  END IF;

  INSERT INTO public.items (
    user_id, title, description, category, condition, item_type, pif_status,
    images, image_crops, location, coordinates_json, measurements,
    visibility_radius_km, pickup_preference, can_meet_elsewhere, pickup_address, pickup_door_code,
    pickup_instructions, pickup_floor, preferred_time_window, phone,
    created_at, stale_reminder_clock_start
  ) VALUES (
    d.user_id, btrim(d.title), d.description, d.category, d.condition, d.item_type, 'active',
    d.images, coalesce(d.image_crops, '[]'::jsonb), d.location, d.coordinates_json, d.measurements,
    d.visibility_radius_km, d.pickup_preference, d.can_meet_elsewhere, d.pickup_address, d.pickup_door_code,
    d.pickup_instructions, d.pickup_floor, d.preferred_time_window, d.phone,
    now(), now()
  )
  RETURNING id INTO v_item_id;

  -- Extra places (Trello #148). A broken entry must not lose the post.
  BEGIN
    PERFORM public._write_item_places(v_item_id, d.extra_places);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING '_publish_draft: places skipped for item %: %', v_item_id, SQLERRM;
  END;

  DELETE FROM public.item_drafts WHERE id = p_draft_id;
  RETURN v_item_id;
END;
$function$;

-- 4. Which place the chosen receiver gets --------------------------------------
ALTER TABLE public.interests ADD COLUMN IF NOT EXISTS pickup_place smallint
  CHECK (pickup_place IS NULL OR pickup_place BETWEEN 0 AND 3);

-- p_place: -1 = as before (main place, as the post shares it); for a pif with
-- extra places 0 = main place, 1-3 = that extra place, NULL = no address.
DROP FUNCTION IF EXISTS public._insert_pif_system_messages(uuid, bigint, uuid, uuid);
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

    if v_pref = 'meetup' then
      v_handover_line := case when v_addr is not null
        then 'Överlämning: Ses på PIF-adressen.'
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

    v_piffer_msg :=
      'Du har valt ' || coalesce((select nullif(trim(coalesce(first_name, '') || ' ' || coalesce(left(last_name, 1), '')), '') from public.profiles where id = p_receiver_id), 'en mottagare') || ' som mottagare för "' || v_title || '".'
      || case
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
REVOKE ALL ON FUNCTION public._insert_pif_system_messages(uuid, bigint, uuid, uuid, smallint) FROM PUBLIC, anon, authenticated;

-- The body of select_receiver, with the place. -1 = old behaviour.
CREATE OR REPLACE FUNCTION public._select_receiver(p_item_id bigint, p_receiver_id uuid, p_place smallint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid;
  v_conversation_id uuid;
  v_interest_id bigint;
  v_was_closed boolean := false;
  v_was_reselection boolean := false;
  v_existing_messages int;
  v_receiver_name text;
  v_stored_place smallint := case when p_place = -1 then 0 else p_place end;
begin
  select user_id into v_owner from public.items where id = p_item_id for update;
  if v_owner is null then
    raise exception 'Item not found' using errcode = 'P0002';
  end if;
  if v_owner <> auth.uid() then
    raise exception 'Not authorized to select a receiver for this item' using errcode = '42501';
  end if;

  if exists (select 1 from public.items where id = p_item_id
             and (coalesce(pif_status, 'active') in ('completed', 'archived') or archived_at is not null)) then
    raise exception 'Item is no longer active' using errcode = '22023';
  end if;

  if p_place between 1 and 3 and not exists (
    select 1 from public.item_places where item_id = p_item_id and position = p_place
  ) then
    raise exception 'place_not_found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.interests
    where item_id = p_item_id and status = 'selected' and user_id = p_receiver_id
  ) then
    if p_place is distinct from -1 then
      update public.interests set pickup_place = v_stored_place
       where item_id = p_item_id and user_id = p_receiver_id;
    end if;
    select c.id into v_conversation_id
      from public.conversations c
      join public.conversation_participants cp1
        on cp1.conversation_id = c.id and cp1.user_id = v_owner
      join public.conversation_participants cp2
        on cp2.conversation_id = c.id and cp2.user_id = p_receiver_id
     where c.item_id = p_item_id
     limit 1;
    if v_conversation_id is not null then
      update public.conversations
         set closed_at = NULL
       where id = v_conversation_id
         and closed_at is not null;
      perform public._insert_pif_system_messages(v_conversation_id, p_item_id, v_owner, p_receiver_id, p_place);
    end if;
    return jsonb_build_object('conversation_id', v_conversation_id, 'was_reselection', false);
  end if;

  if exists (
    select 1 from public.interests where item_id = p_item_id and status = 'selected'
  ) then
    raise exception 'A receiver has already been selected for this item' using errcode = '23505';
  end if;

  select id into v_interest_id from public.interests
   where item_id = p_item_id and user_id = p_receiver_id limit 1;
  if v_interest_id is null then
    raise exception 'Receiver has not expressed interest in this item' using errcode = 'P0002';
  end if;

  perform public.notify_item_interest_event(
    p_item_id, 'receiver_selected', p_receiver_id, false
  );

  update public.interests set status = 'not_selected'
   where item_id = p_item_id and id <> v_interest_id and status <> 'not_selected';

  update public.interests set status = 'selected', selected_at = now(), pickup_place = v_stored_place
   where id = v_interest_id;

  select c.id into v_conversation_id
    from public.conversations c
    join public.conversation_participants cp1
      on cp1.conversation_id = c.id and cp1.user_id = v_owner
    join public.conversation_participants cp2
      on cp2.conversation_id = c.id and cp2.user_id = p_receiver_id
   where c.item_id = p_item_id
   limit 1;

  if v_conversation_id is null then
    insert into public.conversations (item_id)
      values (p_item_id)
      returning id into v_conversation_id;

    insert into public.conversation_participants (conversation_id, user_id)
      values (v_conversation_id, v_owner), (v_conversation_id, p_receiver_id);
  else
    update public.conversations
       set closed_at = NULL
     where id = v_conversation_id
       and closed_at is not null;
    v_was_closed := FOUND;
  end if;

  perform public._insert_pif_system_messages(v_conversation_id, p_item_id, v_owner, p_receiver_id, p_place);

  select count(*) into v_existing_messages from public.messages
   where conversation_id = v_conversation_id;

  v_was_reselection := (v_was_closed and v_existing_messages > 0);

  if v_was_reselection then
    select coalesce(nullif(trim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), ''), 'personen')
      into v_receiver_name
      from public.profiles where id = p_receiver_id;
    insert into public.messages (conversation_id, sender_id, content, is_system_message, target_user_id)
      values
        (v_conversation_id, v_owner, 'Piffaren har valt dig på nytt att ta emot piffen.', true, p_receiver_id),
        (v_conversation_id, v_owner, 'Du har valt ' || v_receiver_name || ' på nytt som mottagare.', true, v_owner);
  end if;

  -- Tell the chosen receiver (2026-11-27): until now only the chat said so.
  perform public.create_notification(
    p_user_id => p_receiver_id,
    p_type    => 'receiver_selected',
    p_payload => jsonb_build_object(
      'title', 'Du har valts som mottagare för "' || coalesce((select title from public.items where id = p_item_id), '') || '".',
      'content', 'Öppna chatten för att bestämma hur ni ses.',
      'action_url', '/messages?conversation=' || v_conversation_id::text,
      'conversation_id', v_conversation_id,
      'reference_id', p_item_id::text, 'reference_type', 'item',
      'item_id', p_item_id,
      'item_title', (select title from public.items where id = p_item_id),
      'actor_id', v_owner));

  return jsonb_build_object('conversation_id', v_conversation_id, 'was_reselection', v_was_reselection);
end;
$function$;
REVOKE ALL ON FUNCTION public._select_receiver(bigint, uuid, smallint) FROM PUBLIC, anon, authenticated;

-- Unchanged signature for installed builds.
CREATE OR REPLACE FUNCTION public.select_receiver(p_item_id bigint, p_receiver_id uuid)
 RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT public._select_receiver(p_item_id, p_receiver_id, (-1)::smallint);
$function$;

CREATE OR REPLACE FUNCTION public.select_receiver_at_place(p_item_id bigint, p_receiver_id uuid, p_place smallint)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF p_place IS NOT NULL AND p_place NOT BETWEEN 0 AND 3 THEN
    RAISE EXCEPTION 'invalid_place' USING ERRCODE = '22023';
  END IF;
  RETURN public._select_receiver(p_item_id, p_receiver_id, p_place);
END;
$function$;
REVOKE ALL ON FUNCTION public.select_receiver_at_place(bigint, uuid, smallint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.select_receiver_at_place(bigint, uuid, smallint) TO authenticated;

-- The receiver of a multi-place pif gets only the place the giver picked.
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
