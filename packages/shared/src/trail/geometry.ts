import data from "./israel-trail.json";
import { segmentOf } from "./segments";

/**
 * The trail line from OpenStreetMap (© OpenStreetMap contributors, ODbL), cut into the 56 SPNI segments and simplified
 * by docs/israel-trail/build-trail.mjs. Coordinates are [lng, lat], north → south. Only the app and the admin panel
 * import this (the server works with segments.ts and never needs the line).
 */

export type LngLat = [number, number];

export interface SegmentGeometry {
  n: number;
  /** Length of the OSM line between the snapped endpoints (km) */
  km: number;
  start: LngLat;
  end: LngLat;
  coords: LngLat[];
}

export interface TrailGeometry {
  source: string;
  license: string;
  attribution: string;
  relation: number;
  generatedAt: string;
  totalKm: number;
  segments: SegmentGeometry[];
}

export const TRAIL_GEOMETRY = data as unknown as TrailGeometry;
export const OSM_ATTRIBUTION = "© OpenStreetMap contributors";

export const segmentGeometry = (n: number): SegmentGeometry | null => TRAIL_GEOMETRY.segments[n - 1] ?? null;

const RAD = Math.PI / 180;
/** Great-circle distance in km. */
export function haversineKm([lng1, lat1]: LngLat, [lng2, lat2]: LngLat): number {
  const dLat = (lat2 - lat1) * RAD;
  const dLng = (lng2 - lng1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Cumulative length (km) at each vertex. */
export function cumulative(coords: LngLat[]): number[] {
  const out = [0];
  for (let i = 1; i < coords.length; i++) out.push(out[i - 1] + haversineKm(coords[i - 1], coords[i]));
  return out;
}

const lerp = (a: LngLat, b: LngLat, t: number): LngLat => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The part of a line between two fractions (0–1) of its length. */
export function sliceLine(coords: LngLat[], fromFraction: number, toFraction: number): LngLat[] {
  if (coords.length < 2) return coords.slice();
  const lengths = cumulative(coords);
  const total = lengths[lengths.length - 1] || 1;
  const from = Math.max(0, Math.min(1, Math.min(fromFraction, toFraction))) * total;
  const to = Math.max(0, Math.min(1, Math.max(fromFraction, toFraction))) * total;
  const at = (distance: number): LngLat => {
    for (let i = 1; i < coords.length; i++) {
      if (lengths[i] >= distance) {
        const span = lengths[i] - lengths[i - 1];
        return span > 0 ? lerp(coords[i - 1], coords[i], (distance - lengths[i - 1]) / span) : coords[i];
      }
    }
    return coords[coords.length - 1];
  };
  const out: LngLat[] = [at(from)];
  for (let i = 1; i < coords.length - 1; i++) if (lengths[i] > from && lengths[i] < to) out.push(coords[i]);
  out.push(at(to));
  return out;
}

/** The line of km fromKm–toKm of a segment (official km scaled onto the drawn line). */
export function segmentPortion(n: number, fromKm: number, toKm: number): LngLat[] {
  const geometry = segmentGeometry(n);
  const segment = segmentOf(n);
  if (!geometry || !segment) return [];
  return sliceLine(geometry.coords, fromKm / segment.km, toKm / segment.km);
}

/** The point at km of a segment. */
export function pointAtKm(n: number, km: number): LngLat | null {
  const line = segmentPortion(n, km, km);
  return line[0] ?? null;
}

/** Midpoint of a segment (photo pins without a place). */
export const segmentMidpoint = (n: number) => pointAtKm(n, (segmentOf(n)?.km ?? 0) / 2);

export interface Bounds {
  minLng: number;
  maxLng: number;
  minLat: number;
  maxLat: number;
}

export function boundsOf(lines: LngLat[][]): Bounds | null {
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const line of lines)
    for (const [lng, lat] of line) {
      minLng = Math.min(minLng, lng);
      maxLng = Math.max(maxLng, lng);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
  return Number.isFinite(minLng) ? { minLng, maxLng, minLat, maxLat } : null;
}

/** Nearest place on the trail to a point: segment and km along it (official km), with the distance off the line. */
export function nearestOnTrail(point: LngLat): { n: number; km: number; offKm: number } | null {
  let best: { n: number; km: number; offKm: number } | null = null;
  for (const geometry of TRAIL_GEOMETRY.segments) {
    const lengths = cumulative(geometry.coords);
    const total = lengths[lengths.length - 1] || 1;
    const segment = segmentOf(geometry.n);
    if (!segment) continue;
    for (let i = 1; i < geometry.coords.length; i++) {
      const a = geometry.coords[i - 1];
      const b = geometry.coords[i];
      // Project in a local flat frame (fine at segment scale)
      const k = Math.cos(a[1] * RAD);
      const ax = a[0] * k;
      const bx = b[0] * k;
      const px = point[0] * k;
      const dx = bx - ax;
      const dy = b[1] - a[1];
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (point[1] - a[1]) * dy) / len2)) : 0;
      const foot = lerp(a, b, t);
      const off = haversineKm(point, foot);
      if (!best || off < best.offKm) {
        const along = lengths[i - 1] + (lengths[i] - lengths[i - 1]) * t;
        best = { n: geometry.n, km: Math.round((along / total) * segment.km * 10) / 10, offKm: off };
      }
    }
  }
  return best;
}
