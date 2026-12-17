
import { useState, useEffect } from "react";
import { placesFromDraft } from "@/services/items/places";
import { useSearchParams } from "react-router-dom";
import type { PostFormData, PickupProfileDefaults } from "@/types/post";
import { fetchMyProfile } from '@/services/profile/myProfile';
import { supabase } from "@/integrations/supabase/client";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { parseCoordinates } from "@/utils/post/parseCoordinates";

const EMPTY_DEFAULTS: PickupProfileDefaults = {
  has_address: false,
  pickup_door_code: "",
  pickup_floor: "",
  pickup_instructions: "",
  phone: "",
  pickup_preference: "",
};

export function usePostFormState(initialData?: any) {
  const [searchParams] = useSearchParams();
  // Allow Feed buttons / deep links to preselect the post type via ?type=offer | ?type=request.
  const queryType = searchParams.get("type");
  const initialItemType: "offer" | "request" =
    initialData?.item_type ??
    (queryType === "request" || queryType === "offer" ? queryType : "offer");

  // Note: title/description/category/condition/images and other non-PII fields
  // continue to hydrate from `initialData` (edit-mode pre-fill). Pickup PII
  // fields (pickup_address, pickup_door_code, pickup_floor, pickup_instructions,
  // phone) also still hydrate from `initialData` here — that's necessary so
  // editing an existing pif preserves what was previously saved on the item.
  // What we DO NOT do (any more) is auto-populate these PII fields from the
  // user's PROFILE on new posts — that behavior is removed below, replaced by
  // the opt-in per-field toggle UI in PostFormLocation.
  const [formData, setFormData] = useState<PostFormData>({
    title: initialData?.title || "",
    description: initialData?.description || "",
    category: initialData?.category || "",
    condition: initialData?.condition || "",
    item_type: initialItemType,
    coordinates: initialData?.coordinates ? {
      lat: typeof initialData.coordinates === 'object' && initialData.coordinates !== null ?
           (initialData.coordinates as any).y : null,
      lng: typeof initialData.coordinates === 'object' && initialData.coordinates !== null ?
           (initialData.coordinates as any).x : null
    } : null,
    location: initialData?.location || "",
    images: initialData?.images || [],
    imageCrops: initialData?.image_crops || [],
    measurements: initialData?.measurements || {},
    visibilityRadiusKm: initialData?.visibility_radius_km ?? null,
    pickup_preference: initialData?.pickup_preference || "",
    can_meet_elsewhere: !!initialData?.can_meet_elsewhere,
    pickup_door_code: initialData?.pickup_door_code || "",
    pickup_floor: initialData?.pickup_floor != null ? String(initialData.pickup_floor) : "",
    pickup_instructions: initialData?.pickup_instructions || "",
    preferred_time_window: initialData?.preferred_time_window || "",
    pickup_address: initialData?.pickup_address || "",
    share_pickup_address: !!initialData?.pickup_address,
    phone: initialData?.phone || "",
    // null = the edit page couldn't load them: don't overwrite on save.
    extraPlaces: initialData?.extra_places === null ? undefined : placesFromDraft(initialData?.extra_places ?? []),
  });

  const [profileDefaults, setProfileDefaults] = useState<PickupProfileDefaults>(EMPTY_DEFAULTS);

  const { user: authUser } = useGlobalAuth();
  useEffect(() => {
    if (!authUser?.id) return;
    let cancelled = false;
    (async () => {
      try {
        // Own profile via RPC — these pickup/address columns are no longer
        // readable through a table select by any role. See fetchMyProfile().
        const { data } = await fetchMyProfile();
        if (cancelled || !data) return;
        const d = data as any;
        const defaults: PickupProfileDefaults = {
          has_address: !!(d?.pickup_address || d?.address),
          pickup_door_code: d?.pickup_door_code || "",
          pickup_floor: d?.pickup_floor != null ? String(d.pickup_floor) : "",
          pickup_instructions: d?.pickup_instructions || "",
          phone: d?.phone || "",
          pickup_preference: d?.pickup_preference || "",
          can_meet_elsewhere: !!d?.pickup_can_meet_elsewhere,
        };
        setProfileDefaults(defaults);

        // A new post starts at the user's own address (the "PIF-adress"), so
        // most people never have to pick it. Edits and drafts keep theirs,
        // and nothing is overwritten once the user has chosen a location.
        if (initialData?.id || initialData?.draftId) return;

        // The profile's hand-over defaults (Trello #149) also start a new
        // post: how to hand over and "Kan mötas upp". Neither is private
        // (both show on the card), unlike door code, floor, etc., which stay
        // behind "Använd mina standardinställningar". Only fills what the
        // user hasn't touched yet.
        setFormData((prev) => ({
          ...prev,
          pickup_preference: prev.pickup_preference || defaults.pickup_preference as PostFormData['pickup_preference'],
          can_meet_elsewhere: prev.can_meet_elsewhere || !!defaults.can_meet_elsewhere,
        }));
        const coords = parseCoordinates(d?.location_json);
        if (!d?.address || !coords) return;
        setFormData((prev) => {
          if (prev.location || prev.coordinates) return prev;
          return { ...prev, location: d.address, coordinates: coords };
        });
      } catch {
        // ignore
      }
    })();
    return () => { cancelled = true; };
  }, [initialData?.id, authUser?.id]);


  const handleImagesChange = (images: string[]) => {
    setFormData((prevFormData) => ({
      ...prevFormData,
      images: images,
    }));
  };

  const handleImageCropsChange = (imageCrops: PostFormData['imageCrops']) => {
    setFormData((prevFormData) => ({
      ...prevFormData,
      imageCrops,
    }));
  };

  const handleMeasurementChange = (name: string, value: string) => {
    setFormData((prevFormData) => ({
      ...prevFormData,
      measurements: {
        ...prevFormData.measurements,
        [name]: value,
      },
    }));
  };

  return {
    formData,
    setFormData,
    profileDefaults,
    handleImagesChange,
    handleImageCropsChange,
    handleMeasurementChange,
  };
}
