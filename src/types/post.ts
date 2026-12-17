import type { PostPlace, ExtraPlaceInput } from "@/services/items/places";
/**
 * Square preview-frame region chosen for a given image, as fractions
 * (0-1) of that image's own dimensions. Display-only metadata — never
 * alters the stored image file. A `null` entry (or a missing index) means
 * no preference was set; feed thumbnails fall back to a plain centered
 * `object-fit: cover` crop.
 */
export interface ImageCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CreatePostInput {
  title: string;
  description: string;
  category: string;
  condition: string;
  item_type: 'offer' | 'request';
  pif_status?: 'active' | 'completed' | 'cancelled' | 'archived';
  coordinates: {
    lat: number;
    lng: number;
  } | null;
  location: string;
  images: string[];
  imageCrops?: (ImageCrop | null)[];
  measurements?: Record<string, string>;
  /** Max distance (km) from this item's location at which it's visible to other users. null/undefined = unlimited. */
  visibilityRadiusKm?: number | null;
}

export interface PostFormData {
  title: string;
  description: string;
  category: string;
  condition: string;
  item_type: 'offer' | 'request';
  coordinates: {
    lat: number;
    lng: number;
  } | null;
  location: string;
  images: string[];
  imageCrops?: (ImageCrop | null)[];
  measurements: Record<string, string>;
  /** Max distance (km) from this item's location at which it's visible to other users. null = unlimited. */
  visibilityRadiusKm?: number | null;
  pickup_preference?: 'meetup' | 'leave_at_door' | 'flexible' | '';
  /** Willing to hand over somewhere other than the pif's address -- independent of pickup_preference. */
  can_meet_elsewhere?: boolean;
  pickup_door_code?: string;
  pickup_floor?: string;
  pickup_instructions?: string;
  preferred_time_window?: string;
  pickup_address?: string;
  /** Share the pif's location with the selected receiver as its pickup address. */
  share_pickup_address?: boolean;
  phone?: string;
  /**
   * Extra places (Trello #148), max 3, each a copy of a saved address with its
   * pickup details. undefined = not loaded (editing): leave the stored ones be.
   */
  extraPlaces?: (ExtraPlaceInput & { label?: string })[];
}

export interface PickupProfileDefaults {
  /** The profile has a saved address, so "use my defaults" turns sharing on. */
  has_address: boolean;
  pickup_door_code: string;
  pickup_floor: string;
  pickup_instructions: string;
  phone: string;
  pickup_preference?: string;
  /** Profile default for a new post's can_meet_elsewhere (Trello #149). */
  can_meet_elsewhere?: boolean;
}

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface Post {
  id: string;
  user_id?: string | number;
  user_name?: string;
  user_avatar?: string;
  title: string;
  description: string;
  category: string;
  condition: string;
  item_type?: 'offer' | 'request';
  pif_status?: 'active' | 'completed' | 'cancelled' | 'archived';
  measurements: Record<string, string>;
  images: string[];
  imageCrops?: (ImageCrop | null)[];
  location: string;
  coordinates: { lat: number; lng: number } | null;
  /** Extra places (Trello #148): offset points + areas only. See utils/postPoints. */
  places?: PostPlace[];
  /** Max distance (km) from this item's location at which it's visible to other users. null/undefined = unlimited. */
  visibilityRadiusKm?: number | null;
  postedBy: {
    id: string;
    name: string;
    avatar: string;
  };
  createdAt: string;
  status: string;
  archived_at?: string | null;
  archived_reason?: string | null;
  completed_at?: string | null;
  /** Stale-post reminders sent so far; > 0 shows "Behåll aktiv". */
  stale_reminder_stage?: number;
  /** Shows the "Kan mötas upp" badge on the card. */
  can_meet_elsewhere?: boolean;
  likesCount: number;
  interestsCount: number;
  commentsCount: number;
}

export interface Rating {
  id: string;
  rater_id: string;
  ratee_id: string;
  item_id: number;
  rating: number;
  private_note?: string;
  created_at: string;
}

export interface Report {
  id: string;
  reporter_id: string;
  reported_item_id?: number;
  reported_user_id?: string;
  reason: string;
  description?: string;
  status: 'pending' | 'reviewed' | 'resolved' | 'dismissed';
  created_at: string;
}

/**
 * Parse coordinates from PostGIS database format to lat/lng object
 */
export function parseCoordinatesFromDB(coordinates: string): { lat: number; lng: number } | null {
  if (!coordinates) return null;
  
  try {
    // Match both standard PostGIS format "(lng,lat)" and variations like "POINT(lng lat)"
    const simpleMatches = coordinates.match(/\(([-\d.]+),([-\d.]+)\)/);
    const pointMatches = coordinates.match(/POINT\(([-\d.]+) ([-\d.]+)\)/i);
    
    if (simpleMatches && simpleMatches.length >= 3) {
      return {
        lat: parseFloat(simpleMatches[2]),  // lat is the second value
        lng: parseFloat(simpleMatches[1]),  // lng is the first value
      };
    }
    
    if (pointMatches && pointMatches.length >= 3) {
      return {
        lng: parseFloat(pointMatches[1]),  // lng is the first value
        lat: parseFloat(pointMatches[2]),  // lat is the second value
      };
    }
    
    return null;
  } catch (err) {
    console.error("Error parsing coordinates:", err, coordinates);
    return null;
  }
}
