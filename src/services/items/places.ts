import { supabase } from "@/integrations/supabase/client";
import { extractCoordinates } from "@/utils/coordinates/coordinateExtractor";

/**
 * A post's extra places (Trello #148): a pif or wish can be at up to 3 more
 * places than its main one. Others only ever see each place's offset point
 * (`coordinates_public`, 150–500 m from the real spot) and area
 * (`location_public`), like the main place; the exact address and pickup
 * details are readable by the owner only (get_my_item_places), and reach a
 * receiver only through the system message when the giver picks that place.
 */
export interface PostPlace {
  /** 1–3; the main place (on the item itself) is 0. */
  position: number;
  coordinates: { lat: number; lng: number };
  area: string;
}

/** What the owner writes: a full address with its own pickup details. */
export interface ExtraPlaceInput {
  location: string;
  coordinates: { lat: number; lng: number };
  pickup_door_code?: string | null;
  pickup_floor?: string | number | null;
  pickup_instructions?: string | null;
}

/**
 * Public places of the given posts, keyed by item id. With no ids, every
 * place (the map loads all posts at once; the table holds only multi-place
 * posts, so it stays small). Failures return an empty map: a post then just
 * shows its main place, as before.
 */
export async function fetchPublicPlaces(itemIds?: Array<number | string>): Promise<Map<string, PostPlace[]>> {
  const out = new Map<string, PostPlace[]>();
  try {
    let query = (supabase.from("item_places") as any)
      .select("item_id, position, coordinates_public, location_public")
      .order("position", { ascending: true })
      .range(0, 4999);
    if (itemIds) {
      const ids = itemIds.map(Number).filter(Number.isFinite);
      if (ids.length === 0) return out;
      query = query.in("item_id", ids);
    }
    const { data, error } = await query;
    if (error) {
      console.warn("[places] fetch failed (non-fatal):", error);
      return out;
    }
    for (const row of (data as any[]) || []) {
      const coords = extractCoordinates(row.coordinates_public);
      if (!coords) continue;
      const key = String(row.item_id);
      const list = out.get(key) || [];
      list.push({ position: Number(row.position), coordinates: coords, area: row.location_public || "" });
      out.set(key, list);
    }
  } catch (e) {
    console.warn("[places] fetch failed (non-fatal):", e);
  }
  return out;
}

function placesPayload(places: ExtraPlaceInput[]) {
  return places.slice(0, 3).map((p) => ({
    location: p.location,
    coordinates: { lat: p.coordinates.lat, lng: p.coordinates.lng },
    pickup_door_code: p.pickup_door_code || null,
    pickup_floor: p.pickup_floor === "" || p.pickup_floor == null ? null : String(p.pickup_floor),
    pickup_instructions: p.pickup_instructions || null,
  }));
}

/** Replace a post's extra places (owner only). */
export async function saveItemPlaces(itemId: number | string, places: ExtraPlaceInput[]): Promise<void> {
  const { error } = await (supabase.rpc as any)("set_item_places", {
    p_item_id: Number(itemId),
    p_places: placesPayload(places),
  });
  if (error) throw error;
}

/** The draft column takes the same shape as set_item_places. */
export function draftPlacesPayload(places: ExtraPlaceInput[] | undefined) {
  return placesPayload(places || []);
}

/** A post's extra places in full, for its owner (editing). */
export async function fetchMyItemPlaces(itemId: number | string): Promise<ExtraPlaceInput[]> {
  const { data, error } = await (supabase.rpc as any)("get_my_item_places", { p_item_id: Number(itemId) });
  if (error) throw error;
  return ((data as any[]) || []).flatMap((row) => {
    const coords = extractCoordinates(row.coordinates_json);
    if (!coords) return [];
    return [{
      location: row.location,
      coordinates: coords,
      pickup_door_code: row.pickup_door_code ?? null,
      pickup_floor: row.pickup_floor != null ? String(row.pickup_floor) : null,
      pickup_instructions: row.pickup_instructions ?? null,
    }];
  });
}

/** Normalise a draft's stored extra_places (same shape as the payload). */
export function placesFromDraft(raw: unknown): ExtraPlaceInput[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((p: any) => {
    const coords = extractCoordinates(p?.coordinates);
    if (!coords || !p?.location) return [];
    return [{
      location: String(p.location),
      coordinates: coords,
      pickup_door_code: p.pickup_door_code ?? null,
      pickup_floor: p.pickup_floor != null ? String(p.pickup_floor) : null,
      pickup_instructions: p.pickup_instructions ?? null,
    }];
  });
}
