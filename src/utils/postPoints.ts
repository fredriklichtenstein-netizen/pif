import { calculateDistance } from "@/utils/distance";
import type { PostPlace } from "@/services/items/places";

/**
 * Every public map point of a post: its main place (position 0) and its extra
 * places (Trello #148). All are server-offset points; never an exact address.
 */
export interface PostPoint {
  position: number;
  coordinates: { lat: number; lng: number };
}

interface WithPoints {
  coordinates?: { lat: number; lng: number } | null;
  places?: PostPlace[];
}

const valid = (c?: { lat: number; lng: number } | null): c is { lat: number; lng: number } =>
  !!c && typeof c.lat === "number" && typeof c.lng === "number" && !isNaN(c.lat) && !isNaN(c.lng);

export function postPoints(post: WithPoints): PostPoint[] {
  const points: PostPoint[] = [];
  if (valid(post.coordinates)) points.push({ position: 0, coordinates: post.coordinates });
  for (const p of post.places || []) {
    if (valid(p.coordinates)) points.push({ position: p.position, coordinates: p.coordinates });
  }
  return points;
}

/**
 * The post's point nearest to `userLocation` ([lng, lat]) and its distance in
 * km. Without a location, the main point and a null distance.
 */
export function nearestPoint(
  post: WithPoints,
  userLocation: [number, number] | null | undefined,
): { point: PostPoint; distance: number | null } | null {
  const points = postPoints(post);
  if (points.length === 0) return null;
  if (!userLocation) return { point: points[0], distance: null };
  const [userLng, userLat] = userLocation;
  let best: { point: PostPoint; distance: number | null } = { point: points[0], distance: null };
  for (const point of points) {
    const d = calculateDistance(userLng, userLat, point.coordinates.lng, point.coordinates.lat);
    if (isNaN(d)) continue;
    if (best.distance === null || d < best.distance) best = { point, distance: d };
  }
  return best;
}

/** Distance (km) to the nearest point, or null when unknown. */
export function nearestDistance(post: WithPoints, userLocation: [number, number] | null | undefined): number | null {
  return nearestPoint(post, userLocation)?.distance ?? null;
}
