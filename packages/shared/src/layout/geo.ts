import type { Geometry, Label } from "./types";

/**
 * Progress-map drawing, shared by the app (react-native-svg) and the admin preview (DOM SVG): regions given as
 * GeoJSON-ish geometry in [lng, lat] are fitted into a box with a simple equirectangular projection
 * (longitude scaled by cos(latitude), good enough for a trail or a country).
 */

export interface MapRegion {
  id: string;
  geometry: Geometry;
}

export interface ProjectedRegion {
  id: string;
  kind: "area" | "line" | "point";
  /** SVG path data (area / line) */
  d: string;
  /** Centre / point position */
  x: number;
  y: number;
}

function positions(geometry: Geometry): [number, number][] {
  if (geometry.type === "Point") return [geometry.coordinates];
  if (geometry.type === "LineString") return geometry.coordinates;
  return geometry.coordinates.flat();
}

export function projectRegions(regions: MapRegion[], width: number, height: number, padding = 12): ProjectedRegion[] {
  const all = regions.flatMap((region) => positions(region.geometry));
  if (!all.length) return [];
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of all) {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180) || 1;
  const spanX = Math.max((maxLng - minLng) * k, 1e-6);
  const spanY = Math.max(maxLat - minLat, 1e-6);
  const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
  // Centre the drawing in the box
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  const project = ([lng, lat]: [number, number]): [number, number] => [
    Math.round((offsetX + (lng - minLng) * k * scale) * 10) / 10,
    Math.round((offsetY + (maxLat - lat) * scale) * 10) / 10,
  ];
  const pathOf = (ring: [number, number][], close: boolean) =>
    ring.map((position, index) => `${index ? "L" : "M"}${project(position).join(" ")}`).join(" ") + (close ? " Z" : "");

  return regions.map((region) => {
    const points = positions(region.geometry).map(project);
    const x = points.reduce((sum, point) => sum + point[0], 0) / points.length;
    const y = points.reduce((sum, point) => sum + point[1], 0) / points.length;
    const geometry = region.geometry;
    if (geometry.type === "Point") return { id: region.id, kind: "point", d: "", x, y };
    if (geometry.type === "LineString") return { id: region.id, kind: "line", d: pathOf(geometry.coordinates, false), x, y };
    return { id: region.id, kind: "area", d: geometry.coordinates.map((ring) => pathOf(ring, true)).join(" "), x, y };
  });
}

/** Whole-number percent done (0 when there is nothing to do). */
export const percentDone = (done: number, total: number) => (total > 0 ? Math.round((Math.min(done, total) / total) * 100) : 0);

/** Badges earned at the current percent, lowest threshold first. */
export function earnedBadges<T extends { percent: number; label: Label }>(badges: T[] | undefined, percent: number): T[] {
  return (badges ?? []).filter((badge) => percent >= badge.percent).sort((a, b) => a.percent - b.percent);
}
