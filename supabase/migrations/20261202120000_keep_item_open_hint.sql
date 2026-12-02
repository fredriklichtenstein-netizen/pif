-- Trello #147: "no way to keep a post past 30 days". "Behåll aktiv"
-- (keep_item_open) already existed in the post's ⋯ menu, but nothing pointed
-- to it. Now the reminders that warn about auto-archiving say how to keep the
-- post, and keep_item_open tells the caller whether it actually extended it
-- (false = the post is no longer active), so the app can say so instead of
-- claiming success. Same signature and return type, so installed app builds
-- keep working. Idempotent (CREATE OR REPLACE).

CREATE OR REPLACE FUNCTION public.keep_item_open(p_item_id bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_owner uuid;
BEGIN
  SELECT user_id INTO v_owner FROM public.items WHERE id = p_item_id FOR UPDATE;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'Item not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_owner <> auth.uid() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  UPDATE public.items
    SET stale_reminder_stage = 0,
        stale_reminder_clock_start = now()
    WHERE id = p_item_id AND pif_status = 'active';

  RETURN FOUND;
END;
$function$;

-- Live body of 2026-12-02 (migration 20261122140000 + later), unchanged except
-- the owner texts for the three cases that can still be auto-archived
-- (select_receiver, select_fulfiller, no_interest), which now end with how to
-- keep the post. The same text goes to the in-app notification and push.
CREATE OR REPLACE FUNCTION public._process_stale_items()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_item record;
  v_days_open integer;
  v_next_stage integer;
  v_milestone_days integer;
  v_has_selected boolean;
  v_has_pending boolean;
  v_cta text;
  v_receiver record;
  v_receiver_cta text;
  v_noun text;
  v_title text;
  v_owner_title text;
  v_is_final boolean;
  v_batch jsonb := '[]'::jsonb;
  v_url text;
  v_secret text;
BEGIN
  FOR v_item IN
    SELECT * FROM public.items WHERE pif_status = 'active'
  LOOP
    v_noun := CASE WHEN v_item.item_type = 'offer' THEN 'piff' ELSE 'önskan' END;
    v_title := coalesce(v_item.title, '');
    v_days_open := floor(extract(epoch FROM (now() - v_item.stale_reminder_clock_start)) / 86400)::int;

    SELECT
      coalesce(bool_or(status = 'selected'), false),
      coalesce(bool_or(status = 'pending'), false)
      INTO v_has_selected, v_has_pending
      FROM public.interests WHERE item_id = v_item.id;

    IF v_days_open >= 30 THEN
      IF v_item.item_type = 'offer' AND v_has_selected AND v_item.piffer_confirmed_handoff THEN
        -- Handed over; only the receiver's confirmation is missing.
        UPDATE public.items
          SET pif_status = 'completed', completed_at = now()
          WHERE id = v_item.id;
        CONTINUE;
      END IF;

      IF NOT v_has_selected THEN
        UPDATE public.items
          SET pif_status = 'archived',
              archived_at = now(),
              archived_reason = 'Automatiskt arkiverad efter 30 dagar'
          WHERE id = v_item.id;

        PERFORM public.create_notification(
          p_user_id => v_item.user_id,
          p_type    => 'item_force_archived',
          p_payload => jsonb_build_object(
            'title', 'Din ' || v_noun || ' "' || v_title || '" har arkiverats automatiskt efter 30 dagar.',
            'item_id', v_item.id,
            'item_title', v_item.title,
            'reference_id', v_item.id::text,
            'reference_type', 'item',
            'action_url', '/item/' || v_item.id::text
          )
        );

        v_batch := v_batch || jsonb_build_object(
          'userId', v_item.user_id,
          'type', 'item_force_archived',
          'itemId', v_item.id,
          'itemTitle', v_item.title,
          'itemType', v_item.item_type
        );

        CONTINUE;
      END IF;
      -- Chosen but not confirmed: keep going, the reminders below ask to confirm.
    END IF;

    v_next_stage := v_item.stale_reminder_stage + 1;
    -- 7/14/21/28 days for everyone; posts with a chosen receiver/helper keep
    -- getting a weekly reminder up to 8 weeks (they are never archived).
    v_milestone_days := CASE
      WHEN v_next_stage <= 4 THEN v_next_stage * 7
      WHEN v_has_selected AND v_next_stage <= 8 THEN v_next_stage * 7
      ELSE NULL
    END;

    IF v_milestone_days IS NULL OR v_days_open < v_milestone_days THEN
      CONTINUE;
    END IF;

    v_is_final := (v_next_stage = 4 AND NOT v_has_selected);

    IF v_item.item_type = 'offer' THEN
      IF v_has_selected THEN
        v_cta := CASE WHEN NOT v_item.piffer_confirmed_handoff THEN 'confirm_handoff' ELSE 'awaiting_receiver' END;
      ELSIF v_has_pending THEN
        v_cta := 'select_receiver';
      ELSE
        v_cta := 'no_interest';
      END IF;
    ELSE
      IF v_has_selected THEN
        v_cta := 'mark_granted';
      ELSIF v_has_pending THEN
        v_cta := 'select_fulfiller';
      ELSE
        v_cta := 'no_interest';
      END IF;
    END IF;

    -- Same situations as the email (send-notification-email STALE_CTA_COPY).
    v_owner_title := CASE v_cta
      WHEN 'confirm_handoff' THEN
        'Har du lämnat över "' || v_title || '"? Bekräfta överlämningen så slutförs piffen.'
      WHEN 'awaiting_receiver' THEN
        'Du har bekräftat att "' || v_title || '" är överlämnad. Vi väntar på att mottagaren bekräftar.'
      WHEN 'mark_granted' THEN
        'Har din önskan "' || v_title || '" uppfyllts? Markera den som uppfylld när den är klar.'
      WHEN 'select_receiver' THEN
        'Grannar är intresserade av "' || v_title || '". Välj en mottagare. Piffar som inte avslutas arkiveras automatiskt efter 30 dagar. Vill du ha kvar den längre? Välj Behåll aktiv.'
      WHEN 'select_fulfiller' THEN
        'Grannar vill uppfylla din önskan "' || v_title || '". Välj vem som ska hjälpa dig. Önskningar som inte avslutas arkiveras automatiskt efter 30 dagar. Vill du ha kvar den längre? Välj Behåll aktiv.'
      ELSE
        'Din ' || v_noun || ' "' || v_title || '" har varit öppen i ' || v_days_open || ' dagar. Piffar och önskningar som inte avslutas arkiveras automatiskt efter 30 dagar. Vill du ha kvar den längre? Välj Behåll aktiv.'
    END;

    PERFORM public.create_notification(
      p_user_id => v_item.user_id,
      p_type    => 'stale_item_owner',
      p_payload => jsonb_build_object(
        'title', v_owner_title,
        'item_id', v_item.id,
        'item_title', v_item.title,
        'cta', v_cta,
        'reference_id', v_item.id::text,
        'reference_type', 'item',
        'action_url', '/item/' || v_item.id::text
      )
    );

    v_batch := v_batch || jsonb_build_object(
      'userId', v_item.user_id,
      'type', 'stale_item_reminder',
      'itemId', v_item.id,
      'itemTitle', v_item.title,
      'itemType', v_item.item_type,
      'daysOpen', v_days_open,
      'ctaKind', v_cta,
      'isFinalReminder', v_is_final
    );

    IF v_has_selected THEN
      FOR v_receiver IN
        SELECT user_id FROM public.interests WHERE item_id = v_item.id AND status = 'selected'
      LOOP
        IF v_item.item_type = 'offer' THEN
          v_receiver_cta := CASE WHEN NOT v_item.receiver_confirmed_receipt THEN 'confirm_receipt' ELSE 'awaiting_owner' END;
        ELSE
          v_receiver_cta := 'check_in';
        END IF;

        PERFORM public.create_notification(
          p_user_id => v_receiver.user_id,
          p_type    => 'stale_item_receiver',
          p_payload => jsonb_build_object(
            'title', 'Det har gått ' || v_days_open || ' dagar sedan du blev vald för "' || v_title || '".',
            'item_id', v_item.id,
            'item_title', v_item.title,
            'cta', v_receiver_cta,
            'reference_id', v_item.id::text,
            'reference_type', 'item',
            'action_url', '/item/' || v_item.id::text
          )
        );

        v_batch := v_batch || jsonb_build_object(
          'userId', v_receiver.user_id,
          'type', 'stale_item_reminder',
          'itemId', v_item.id,
          'itemTitle', v_item.title,
          'itemType', v_item.item_type,
          'daysOpen', v_days_open,
          'ctaKind', v_receiver_cta,
          'isFinalReminder', v_is_final
        );
      END LOOP;
    END IF;

    UPDATE public.items SET stale_reminder_stage = v_next_stage WHERE id = v_item.id;
  END LOOP;

  IF jsonb_array_length(v_batch) > 0 THEN
    SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'notification_email_function_url';
    SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'internal_function_secret';
    IF v_url IS NOT NULL AND v_secret IS NOT NULL THEN
      PERFORM net.http_post(
        url => v_url,
        headers => jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', v_secret),
        body => jsonb_build_object('type', 'stale_item_reminders_batch', 'items', v_batch)
      );
    END IF;
  END IF;
END;
$function$;
