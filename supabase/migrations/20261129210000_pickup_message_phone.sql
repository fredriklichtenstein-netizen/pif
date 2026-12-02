-- The pickup system message now includes the phone number the giver chose to
-- share on the pif (items.phone; the form clears it when the toggle is off).
-- Before this, the number was saved but never reached the selected receiver
-- (Trello #138, 2026-11-29). Same signature: CREATE OR REPLACE replaces it.
-- Only the selected receiver (target_user_id) and the giver see these
-- messages, like the address and door code already in them.
CREATE OR REPLACE FUNCTION public._insert_pif_system_messages(p_conversation_id uuid, p_item_id bigint, p_owner_id uuid, p_receiver_id uuid)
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
         pickup_preference, pickup_address, preferred_time_window,
         pickup_door_code, pickup_floor, pickup_instructions, can_meet_elsewhere,
         phone
    into v_title, v_desc, v_item_type, v_item_pref, v_item_addr, v_time_window,
         v_door_code, v_floor, v_instructions, v_meet_elsewhere,
         v_phone
    from public.items
   where id = p_item_id;

  v_is_wish := (v_item_type = 'request');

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
