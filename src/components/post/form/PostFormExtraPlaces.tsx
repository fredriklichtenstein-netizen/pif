import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { usePifAddress } from "@/hooks/usePifAddress";
import { listSavedAddresses, type SavedAddress } from "@/services/profile/savedAddresses";
import type { PostFormData } from "@/types/post";

const MAX_EXTRA = 3;

type ExtraPlace = NonNullable<PostFormData["extraPlaces"]>[number];

interface Candidate {
  key: string;
  label: string;
  place: ExtraPlace;
}

const sameAddress = (a: string | undefined | null, b: string | undefined | null) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

interface Props {
  formData: PostFormData;
  setFormData: (formData: PostFormData | ((prev: PostFormData) => PostFormData)) => void;
}

/**
 * "Finns även på" (Trello #148): the post is also at some of the user's other
 * saved addresses (and the PIF address, when the main place is elsewhere).
 * Each ticked address is copied with its own pickup details. Others see only
 * an offset pin and the area for each; the distance shown is to the nearest.
 */
export function PostFormExtraPlaces({ formData, setFormData }: Props) {
  const { t } = useTranslation();
  const isRequest = formData.item_type === "request";
  const { address: pifAddress, coordinates: pifCoordinates } = usePifAddress();
  const [saved, setSaved] = useState<SavedAddress[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    listSavedAddresses()
      .then((list) => !cancelled && setSaved(list))
      .catch(() => !cancelled && setSaved([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const selected = formData.extraPlaces;

  const candidates = useMemo<Candidate[]>(() => {
    const list: Candidate[] = [];
    if (pifAddress && pifCoordinates) {
      list.push({
        key: "pif",
        label: t("post.places_pif_address"),
        place: { location: pifAddress, coordinates: pifCoordinates, label: t("post.places_pif_address") },
      });
    }
    for (const a of saved || []) {
      list.push({
        key: `saved-${a.id}`,
        label: a.label,
        place: {
          location: a.address,
          coordinates: a.coordinates,
          // A wish has no pickup; its places are search areas only.
          pickup_door_code: isRequest ? null : a.pickupDoorCode || null,
          pickup_floor: isRequest ? null : a.pickupFloor || null,
          pickup_instructions: isRequest ? null : a.pickupInstructions || null,
          label: a.label,
        },
      });
    }
    // The main place is not offered as an extra one.
    const choosable = list.filter((c) => !sameAddress(c.place.location, formData.location));
    // Places already on the post whose address is no longer saved stay
    // listed (ticked), so they can be removed.
    for (const p of selected || []) {
      if (!choosable.some((c) => sameAddress(c.place.location, p.location))) {
        choosable.push({ key: `kept-${p.location}`, label: p.label || p.location, place: p });
      }
    }
    return choosable;
  }, [pifAddress, pifCoordinates, saved, formData.location, selected, isRequest, t]);

  // Editing, and the places couldn't be loaded: don't offer a change.
  if (selected === undefined || saved === null) return null;

  const isChecked = (c: Candidate) => selected.some((p) => sameAddress(p.location, c.place.location));
  const full = selected.length >= MAX_EXTRA;

  const toggle = (c: Candidate, on: boolean) => {
    setFormData((prev) => {
      const current = prev.extraPlaces || [];
      const without = current.filter((p) => !sameAddress(p.location, c.place.location));
      if (!on) return { ...prev, extraPlaces: without };
      if (without.length >= MAX_EXTRA) return prev;
      return { ...prev, extraPlaces: [...without, c.place] };
    });
  };

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div>
        <p className="text-sm font-medium">{isRequest ? t("post.places_title_wish") : t("post.places_title")}</p>
        <p className="text-xs text-muted-foreground">
          {isRequest ? t("post.places_hint_wish") : t("post.places_hint")}
        </p>
      </div>
      {candidates.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t("post.places_none")}{" "}
          <Link to="/profile/edit" className="underline text-primary">
            {t("post.places_none_link")}
          </Link>
        </p>
      ) : (
        <ul className="space-y-2">
          {candidates.map((c) => {
            const checked = isChecked(c);
            const id = `extra-place-${c.key}`;
            return (
              <li key={c.key} className="flex items-start gap-3">
                <Checkbox
                  id={id}
                  checked={checked}
                  disabled={!checked && full}
                  onCheckedChange={(v) => toggle(c, v === true)}
                  className="mt-0.5"
                />
                <Label htmlFor={id} className="cursor-pointer space-y-0.5 font-normal">
                  <span className="block text-sm font-medium">{c.label}</span>
                  <span className="block text-xs text-muted-foreground break-words">{c.place.location}</span>
                </Label>
              </li>
            );
          })}
        </ul>
      )}
      {full && <p className="text-xs text-muted-foreground">{t("post.places_max", { count: MAX_EXTRA })}</p>}
    </div>
  );
}
