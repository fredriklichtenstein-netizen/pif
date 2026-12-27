// check-public-point (Trello A1): pick a public map point that isn't in
// water, on a road, or across water from the real address (the "wrong side
// of the bridge" case).
//
// Called from Postgres via pg_net with the shared x-internal-secret
// (_enqueue_public_point_check, when a post, extra place or profile gets new
// coordinates), or with {"backfill": true} to check existing rows.
//
// The database computes every candidate (compute_public_point, try 0..9, all
// 150-500 m from the real address); this function only chooses the try
// number: the first candidate with no problem, else the least bad one. It
// reads Mapbox's street map tiles (water polygons, roads) around the address
// and tests the candidates locally, so an address costs 1-4 tile requests.
// The real coordinates never leave the server and are never logged; Mapbox
// data is used for the choice only, never stored.
//
// Not a postnummer check: central Stockholm postnummer areas are often
// smaller than the 150-500 m ring, so requiring the same postnummer failed
// most candidates and would have pulled pins towards the real address.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { VectorTile } from "npm:@mapbox/vector-tile@2.0.5";
import Pbf from "npm:pbf@4.0.2";

type Point = { lat: number; lng: number };
type Ring = [number, number][];

const Z = 14;
const ROAD_RADIUS_M = 8;
const SAMPLE_STEP_M = 10;
const SHORE_SLACK_M = 30;
const BAD_ROAD_CLASSES = new Set([
  "motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link",
  "secondary", "secondary_link", "tertiary", "tertiary_link", "street", "street_limited",
  "major_rail", "minor_rail",
]);

const tileX = (lng: number) => Math.floor(((lng + 180) / 360) * 2 ** Z);
const tileY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** Z);
};

type MapData = { water: Ring[][]; roads: Ring[] };

/** Water polygons and roads to avoid, around a point (±radiusM). */
async function loadMap(center: Point, radiusM: number, token: string, referer: string): Promise<MapData> {
  const dLat = radiusM / 111000;
  const dLng = radiusM / (111000 * Math.cos((center.lat * Math.PI) / 180));
  const x0 = tileX(center.lng - dLng), x1 = tileX(center.lng + dLng);
  const y0 = tileY(center.lat + dLat), y1 = tileY(center.lat - dLat);
  const data: MapData = { water: [], roads: [] };
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const res = await fetch(
        `https://api.mapbox.com/v4/mapbox.mapbox-streets-v8/${Z}/${x}/${y}.vector.pbf?access_token=${token}`,
        { headers: { Referer: referer } },
      );
      if (!res.ok) throw new Error(`mapbox tile ${res.status}`);
      const tile = new VectorTile(new Pbf(new Uint8Array(await res.arrayBuffer())));
      const water = tile.layers.water;
      for (let i = 0; water && i < water.length; i++) {
        const g = water.feature(i).toGeoJSON(x, y, Z).geometry as any;
        if (g.type === "Polygon") data.water.push(g.coordinates);
        else if (g.type === "MultiPolygon") data.water.push(...g.coordinates);
      }
      const road = tile.layers.road;
      for (let i = 0; road && i < road.length; i++) {
        const f = road.feature(i);
        const p = f.properties;
        if (p.structure === "tunnel") continue;
        if (!BAD_ROAD_CLASSES.has(String(p.class)) && p.structure !== "bridge") continue;
        const g = f.toGeoJSON(x, y, Z).geometry as any;
        if (g.type === "LineString") data.roads.push(g.coordinates);
        else if (g.type === "MultiLineString") data.roads.push(...g.coordinates);
      }
    }
  }
  return data;
}

function inRing(lng: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inWater(p: Point, map: MapData): boolean {
  for (const poly of map.water) {
    if (!inRing(p.lng, p.lat, poly[0])) continue;
    let hole = false;
    for (let h = 1; h < poly.length; h++) if (inRing(p.lng, p.lat, poly[h])) { hole = true; break; }
    if (!hole) return true;
  }
  return false;
}

/** Metres between two points (fine at these distances). */
function metres(a: Point, b: Point): number {
  const kx = 111000 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot((b.lng - a.lng) * kx, (b.lat - a.lat) * 111000);
}

/** Does the straight line between a and b pass over water? */
function crossesWater(a: Point, b: Point, map: MapData): boolean {
  const len = metres(a, b);
  const n = Math.max(2, Math.ceil(len / SAMPLE_STEP_M));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    // A shoreline address can sit a few metres into the water on the map.
    if (t * len < SHORE_SLACK_M) continue;
    if (inWater({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }, map)) return true;
  }
  return false;
}

function nearRoad(p: Point, map: MapData): boolean {
  const kx = 111000 * Math.cos((p.lat * Math.PI) / 180);
  const ky = 111000;
  for (const line of map.roads) {
    for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][0] - p.lng) * kx, ay = (line[i - 1][1] - p.lat) * ky;
      const bx = (line[i][0] - p.lng) * kx, by = (line[i][1] - p.lat) * ky;
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      if (Math.hypot(ax + t * dx, ay + t * dy) <= ROAD_RADIUS_M) return true;
    }
  }
  return false;
}

/** Lower is better: in water 4, across water from the real address 2, on a road 1. */
function score(real: Point, c: Point, map: MapData): number {
  if (inWater(c, map)) return 4 + (nearRoad(c, map) ? 1 : 0);
  return (crossesWater(real, c, map) ? 2 : 0) + (nearRoad(c, map) ? 1 : 0);
}

type Candidate = Point & { try: number };
type Candidates = { real: Point; key: string; candidates: Candidate[] };

const TRIES = 10;
const mapboxToken = Deno.env.get("MAPBOX_TOKEN_NATIVE") || Deno.env.get("MAPBOX_TOKEN") || "";
// A Referer lets a URL-restricted web token work too.
const referer = `${Deno.env.get("APP_URL") || "https://pif.today"}/`;

async function checkOne(admin: any, table: string, id: string) {
  const { data, error } = await admin.rpc("_public_point_candidates", { p_table: table, p_id: id, p_tries: TRIES });
  if (error) throw new Error(`candidates: ${error.message}`);
  if (!data) return { table, id, skipped: "no coordinates" };
  const c = data as Candidates;

  const map = await loadMap(c.real, 520, mapboxToken, referer);
  let best = { try: 0, score: Infinity };
  for (const cand of c.candidates) {
    const s = score(c.real, cand, map);
    if (s < best.score) best = { try: cand.try, score: s };
    if (s === 0) break;
  }

  const { data: stored, error: setErr } = await admin.rpc("_set_public_point_try", {
    p_table: table, p_id: id, p_try: best.try, p_key: c.key,
  });
  if (setErr) throw new Error(`set: ${setErr.message}`);
  return { table, id, try: best.try, score: best.score, stored };
}

serve(async (req) => {
  const internalSecret = Deno.env.get("INTERNAL_FUNCTION_SECRET");
  if (!internalSecret || req.headers.get("x-internal-secret") !== internalSecret) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!mapboxToken) return Response.json({ skipped: "no Mapbox token" });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const body = await req.json().catch(() => ({}));

  try {
    if (body.backfill) {
      const limit = Math.min(Number(body.limit) || 25, 200);
      const { data: rows, error } = await admin.rpc("_public_points_unchecked", { p_limit: limit });
      if (error) throw new Error(error.message);
      const results = [];
      for (const r of rows ?? []) {
        try {
          results.push(await checkOne(admin, r.tbl, r.id));
        } catch (e) {
          results.push({ table: r.tbl, id: r.id, error: String((e as Error).message) });
        }
      }
      return Response.json({ checked: results.length, results });
    }

    if (!["items", "item_places", "profiles"].includes(body.table) || !body.id) {
      return Response.json({ error: "table and id required" }, { status: 400 });
    }
    const result = await checkOne(admin, body.table, String(body.id));
    console.log("public point", JSON.stringify(result));
    return Response.json(result);
  } catch (e) {
    console.error("check-public-point failed:", (e as Error).message);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
});
