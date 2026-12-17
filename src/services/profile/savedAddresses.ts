import { supabase } from "@/integrations/supabase/client";
import { extractCoordinates } from "@/utils/coordinates/coordinateExtractor";

/**
 * Extra saved addresses ("Jobbet", "Landstället"; Trello #148), up to 3 per
 * person besides the PIF address. Owner-only: RLS lets nobody else read the
 * table, and the label is never shown to others. Each carries its own pickup
 * details, which a post at that address copies.
 */
export interface SavedAddress {
  id: number;
  label: string;
  address: string;
  coordinates: { lat: number; lng: number };
  pickupDoorCode: string;
  pickupFloor: string;
  pickupInstructions: string;
}

export type SavedAddressInput = Omit<SavedAddress, "id">;

export const MAX_SAVED_ADDRESSES = 3;

const COLUMNS = "id, label, address, location_json, pickup_door_code, pickup_floor, pickup_instructions";

function fromRow(row: any): SavedAddress | null {
  const coordinates = extractCoordinates(row.location_json);
  if (!coordinates) return null;
  return {
    id: Number(row.id),
    label: row.label || "",
    address: row.address || "",
    coordinates,
    pickupDoorCode: row.pickup_door_code || "",
    pickupFloor: row.pickup_floor != null ? String(row.pickup_floor) : "",
    pickupInstructions: row.pickup_instructions || "",
  };
}

function toRow(input: SavedAddressInput) {
  const floor = input.pickupFloor.trim();
  return {
    label: input.label.trim(),
    address: input.address.trim(),
    location_json: { lat: input.coordinates.lat, lng: input.coordinates.lng },
    pickup_door_code: input.pickupDoorCode.trim() || null,
    pickup_floor: /^-?\d{1,3}$/.test(floor) ? Number(floor) : null,
    pickup_instructions: input.pickupInstructions.trim() || null,
  };
}

export async function listSavedAddresses(): Promise<SavedAddress[]> {
  const { data, error } = await (supabase.from("profile_addresses") as any)
    .select(COLUMNS)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return ((data as any[]) || []).map(fromRow).filter((a): a is SavedAddress => !!a);
}

export async function createSavedAddress(input: SavedAddressInput): Promise<void> {
  const { error } = await (supabase.from("profile_addresses") as any).insert(toRow(input));
  if (error) throw error;
}

export async function updateSavedAddress(id: number, input: SavedAddressInput): Promise<void> {
  const { error } = await (supabase.from("profile_addresses") as any).update(toRow(input)).eq("id", id);
  if (error) throw error;
}

export async function deleteSavedAddress(id: number): Promise<void> {
  const { error } = await (supabase.from("profile_addresses") as any).delete().eq("id", id);
  if (error) throw error;
}
