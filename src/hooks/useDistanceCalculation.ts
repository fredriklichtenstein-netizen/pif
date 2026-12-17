
import { useEffect, useMemo } from 'react';
import { calculateDistance, formatDistance } from '@/utils/distance';
import { nearestPoint } from '@/utils/postPoints';
import type { PostPlace } from '@/services/items/places';
import { useLocationStorage } from '@/components/map/location/useLocationStorage';
import { useLiveLocationStore } from '@/stores/liveLocationStore';

interface Coordinates {
  lat: number;
  lng: number;
}

export const useDistanceCalculation = (coordinates: Coordinates | null): string => {
  const storage = useLocationStorage();
  const liveLocation = useLiveLocationStore((s) => s.location);
  const ensureFreshLocation = useLiveLocationStore((s) => s.ensureFreshLocation);

  // Self-deduplicating (see liveLocationStore) -- safe to call from every
  // card mounting this hook, only the first actually triggers a fetch.
  useEffect(() => {
    ensureFreshLocation();
  }, [ensureFreshLocation]);

  return useMemo(() => {
    // Prefer the live, permission-gated fetch (see liveLocationStore for
    // why: the stored value has no timestamp and never refreshes, so it
    // can silently go stale -- reported live as a wrong distance on one
    // device while another showed the correct one for the same post).
    const userLocation = liveLocation ?? storage.getStoredLocation();
    if (!userLocation || !coordinates) {
      return '';
    }

    const { lat, lng } = coordinates;
    
    // Validate coordinates
    if (typeof lat !== 'number' || typeof lng !== 'number' || 
        isNaN(lat) || isNaN(lng) || 
        lat === 0 || lng === 0) {
      return '';
    }

    try {
      const distance = calculateDistance(userLocation[0], userLocation[1], lng, lat);
      if (isNaN(distance) || distance < 0) {
        return '';
      }
      
      return formatDistance(distance);
    } catch (error) {
      console.error('Error calculating distance:', error);
      return '';
    }
  }, [coordinates, storage, liveLocation]);
};

/**
 * The post's point nearest to the viewer (Trello #148): its main place or one
 * of its extra places. Same location source as useDistanceCalculation.
 * `position` is 0 for the main place.
 */
export const useNearestPlace = (
  coordinates: Coordinates | null | undefined,
  places: PostPlace[] | undefined,
): { coordinates: Coordinates | null; position: number } => {
  const storage = useLocationStorage();
  const liveLocation = useLiveLocationStore((s) => s.location);

  return useMemo(() => {
    if (!places || places.length === 0) return { coordinates: coordinates ?? null, position: 0 };
    const userLocation = liveLocation ?? storage.getStoredLocation();
    const nearest = nearestPoint({ coordinates: coordinates ?? null, places }, userLocation ?? null);
    if (!nearest) return { coordinates: coordinates ?? null, position: 0 };
    return { coordinates: nearest.point.coordinates, position: nearest.point.position };
  }, [coordinates, places, liveLocation, storage]);
};
