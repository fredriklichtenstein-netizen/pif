import { supabase } from "@/integrations/supabase/client";
import { extractCoordinates } from "@/utils/coordinates/coordinateExtractor";
import { fetchItemPrivateLocation } from "@/services/items/privateLocation";
import { fetchMyItemPlaces } from "@/services/items/places";
import { listSavedAddresses, type SavedAddress } from "@/services/profile/savedAddresses";
import { fetchMyProfile } from "@/services/profile/myProfile";

/**
 * Pickup details chosen when a pif's giver chooses the receiver (Trello #148,
 * 2026-12-20). The post form no longer asks for them: the giver picks the
 * address, then reviews door code, floor, instructions and phone, prefilled
 * from what's already known, and switches each on or off. Only what's on is
 * stored (privately, on the receiver's interest) and sent in the chat.
 */

export type PickupField = "address" | "doorCode" | "floor" | "instructions" | "phone";

export interface PickupDraft {
  doorCode: string;
  floor: string;
  instructions: string;
  phone: string;
  on: Record<PickupField, boolean>;
}

export interface PickupPlaceOption {
  /** 0 = the post's main place, 1-3 = an extra place. */
  position: number;
  address: string;
}

interface Details {
  doorCode: string;
  floor: string;
  instructions: string;
}

export interface PickupContext {
  places: PickupPlaceOption[];
  /** Details already stored per place (older posts, extra places). */
  placeDetails: Record<number, Details>;
  itemPhone: string;
  saved: Array<Pick<SavedAddress, "address" | "pickupDoorCode" | "pickupFloor" | "pickupInstructions">>;
  profile: { addresses: string[]; doorCode: string; floor: string; instructions: string; phone: string };
}

const str = (v: unknown) => (v == null ? "" : String(v).trim());
const sameAddress = (a: string, b: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const hasAny = (d: Details) => !!(d.doorCode || d.floor || d.instructions);

/**
 * What the step starts with for a place. Details come from the first source
 * that has any: what the post itself stored for that place, a saved address
 * with the same address, then the profile's own (for the PIF address). Each
 * field starts switched on when it has a value; the address always does. The
 * phone number is filled in but starts off unless the post itself carried it:
 * it reaches the person directly, so it's an explicit choice.
 */
export function buildPickupPrefill(ctx: PickupContext, position: number): PickupDraft {
  const address = ctx.places.find((p) => p.position === position)?.address ?? "";
  const empty: Details = { doorCode: "", floor: "", instructions: "" };
  let details = ctx.placeDetails[position] ?? empty;
  if (!hasAny(details) && address) {
    const match = ctx.saved.find((s) => sameAddress(s.address, address));
    if (match) {
      details = { doorCode: str(match.pickupDoorCode), floor: str(match.pickupFloor), instructions: str(match.pickupInstructions) };
    } else if (ctx.profile.addresses.some((a) => sameAddress(a, address))) {
      details = { doorCode: ctx.profile.doorCode, floor: ctx.profile.floor, instructions: ctx.profile.instructions };
    }
  }
  const phone = ctx.itemPhone || ctx.profile.phone;
  return {
    ...details,
    phone,
    on: {
      address: !!address,
      doorCode: !!details.doorCode,
      floor: !!details.floor,
      instructions: !!details.instructions,
      phone: !!ctx.itemPhone,
    },
  };
}

/** Everything the step needs, for the post's owner. Null if the post can't be read. */
export async function loadPickupContext(itemId: number): Promise<PickupContext | null> {
  const [main, extra, saved, profile] = await Promise.all([
    fetchItemPrivateLocation(itemId),
    fetchMyItemPlaces(itemId).catch(() => []),
    listSavedAddresses().catch(() => []),
    fetchMyProfile().then((r) => r.data).catch(() => null),
  ]);
  if (!main) return null;
  const mainAddress = str(main.pickupAddress) || str(main.location);
  const places: PickupPlaceOption[] = [];
  const placeDetails: Record<number, Details> = {};
  if (mainAddress) {
    places.push({ position: 0, address: mainAddress });
    placeDetails[0] = { doorCode: str(main.pickupDoorCode), floor: str(main.pickupFloor), instructions: str(main.pickupInstructions) };
  }
  extra.forEach((p, i) => {
    places.push({ position: i + 1, address: p.location });
    placeDetails[i + 1] = { doorCode: str(p.pickup_door_code), floor: str(p.pickup_floor), instructions: str(p.pickup_instructions) };
  });
  return {
    places,
    placeDetails,
    itemPhone: str(main.phone),
    saved,
    profile: {
      addresses: [str(profile?.address), str(profile?.pickup_address)].filter(Boolean),
      doorCode: str(profile?.pickup_door_code),
      floor: str(profile?.pickup_floor),
      instructions: str(profile?.pickup_instructions),
      phone: str(profile?.phone),
    },
  };
}

function pickupPayload(draft: PickupDraft) {
  return {
    door_code: draft.on.doorCode ? draft.doorCode.trim() || null : null,
    floor: draft.on.floor ? draft.floor.trim() || null : null,
    instructions: draft.on.instructions ? draft.instructions.trim() || null : null,
    phone: draft.on.phone ? draft.phone.trim() || null : null,
  };
}

/** Choose the receiver with the reviewed details. place null = no address. */
export async function selectReceiverWithPickup(
  itemId: number,
  receiverId: string,
  place: number | null,
  draft: PickupDraft,
) {
  return (supabase.rpc as any)("select_receiver_with_pickup", {
    p_item_id: itemId,
    p_receiver_id: receiverId,
    p_place: place,
    p_pickup: { share_address: place !== null && draft.on.address, ...pickupPayload(draft) },
  });
}

/**
 * Choose the receiver and let them pick the pickup address among the offered
 * places (2026-12-26). Each place's details are reviewed now; the receiver
 * sees only the areas until they pick, then gets that address and its details.
 */
export async function selectReceiverLetChoose(
  itemId: number,
  receiverId: string,
  offered: Array<{ place: number; draft: PickupDraft }>,
) {
  return (supabase.rpc as any)("select_receiver_let_choose", {
    p_item_id: itemId,
    p_receiver_id: receiverId,
    p_options: offered.map(({ place, draft }) => ({ place, pickup: pickupPayload(draft) })),
  });
}

export interface PickupChoice {
  place: number;
  /** The place's area, e.g. "Kista, Sweden". */
  area: string;
  /** Offset point (150-500 m from the real spot), for the distance. */
  coordinates: { lat: number; lng: number } | null;
  /** Only for the post's owner. */
  address: string | null;
}

/** Places the chosen receiver can still pick from. Empty = nothing to pick. */
export async function fetchPickupChoices(itemId: number): Promise<PickupChoice[]> {
  const { data, error } = await (supabase.rpc as any)("get_my_pickup_choices", { p_item_id: itemId });
  if (error) throw error;
  return ((data as any[]) || []).map((r) => ({
    place: Number(r.place),
    area: r.area || "",
    coordinates: extractCoordinates(r.coordinates),
    address: r.address ?? null,
  }));
}

/** The receiver picks a place, or the owner picks it for them. */
export async function choosePickupPlace(itemId: number, place: number) {
  return (supabase.rpc as any)("choose_pickup_place", { p_item_id: itemId, p_place: place });
}
