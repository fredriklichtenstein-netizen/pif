import { describe, it, expect } from "vitest";
import { nearestPoint, nearestDistance, postPoints } from "./postPoints";

const stockholm = { lat: 59.3293, lng: 18.0686 };
const uppsala = { lat: 59.8586, lng: 17.6389 };
const post = {
  coordinates: stockholm,
  places: [{ position: 1, coordinates: uppsala, area: "Uppsala" }],
};

describe("postPoints", () => {
  it("lists the main place first, then extra places", () => {
    expect(postPoints(post).map((p) => p.position)).toEqual([0, 1]);
  });

  it("skips a missing main place", () => {
    expect(postPoints({ coordinates: null, places: post.places }).map((p) => p.position)).toEqual([1]);
  });
});

describe("nearestPoint", () => {
  it("picks the place closest to the viewer", () => {
    const near = nearestPoint(post, [17.64, 59.86]);
    expect(near?.point.position).toBe(1);
    expect(near?.distance).toBeLessThan(1);
  });

  it("uses the main place without a viewer location", () => {
    expect(nearestPoint(post, null)).toEqual({ point: { position: 0, coordinates: stockholm }, distance: null });
  });

  it("is the plain distance for a post with one place", () => {
    const d = nearestDistance({ coordinates: stockholm }, [17.64, 59.86]);
    expect(d).toBeGreaterThan(50);
  });
});
