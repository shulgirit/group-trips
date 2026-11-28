import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { nearestOnRoute, type RoutePack } from "@together/shared/route/index";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { convex } from "@/lib/convex";
import { uploadToTrip } from "@/lib/upload";

/** EXIF GPS → decimal degrees (iOS and Android report it a little differently). */
export function gpsOf(exif: Record<string, unknown> | null | undefined): [number, number] | null {
  if (!exif) return null;
  const gps = (exif["{GPS}"] as Record<string, unknown> | undefined) ?? exif;
  const lat = Number(gps.GPSLatitude ?? gps.Latitude);
  const lng = Number(gps.GPSLongitude ?? gps.Longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  const south = String(gps.GPSLatitudeRef ?? gps.LatitudeRef ?? "N").toUpperCase().startsWith("S");
  const west = String(gps.GPSLongitudeRef ?? gps.LongitudeRef ?? "E").toUpperCase().startsWith("W");
  return [west ? -Math.abs(lng) : lng, south ? -Math.abs(lat) : lat];
}

/**
 * Picks photos from the library (several at once) and adds them to the route at a segment. A photo with GPS on the
 * route (within 3 km) keeps its place (pin) and the km where it was taken; others pin to `km` of the segment (e.g. the
 * stage's middle) or the segment itself. `onProgress` reports (done, count) while uploading. Returns how many were added.
 */
export async function pickTrailPhotos({
  tripId,
  pack,
  segment,
  km,
  outingId,
  onProgress,
}: {
  tripId: Id<"trips">;
  pack: RoutePack;
  segment: number;
  km?: number;
  outingId?: Id<"trailOutings"> | null;
  onProgress?: (done: number, count: number) => void;
}): Promise<number> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: 20, quality: 0.8, exif: true });
  if (result.canceled || !result.assets.length) return 0;
  let added = 0;
  onProgress?.(0, result.assets.length);
  for (const asset of result.assets) {
    const small = await manipulateAsync(asset.uri, [{ resize: { width: Math.min(1600, asset.width || 1600) } }], { compress: 0.7, format: SaveFormat.JPEG });
    const storageId = await uploadToTrip(tripId, small.uri, "image/jpeg");
    const point = gpsOf(asset.exif as Record<string, unknown> | null);
    const near = point ? nearestOnRoute(pack, point) : null;
    const onTrail = near && near.offKm <= 3;
    await convex.mutation(api.trail.addPhoto, {
      tripId,
      storageId,
      segment: onTrail ? near.n : segment,
      ...(onTrail ? { km: near.km, lng: point![0], lat: point![1] } : km !== undefined ? { km } : {}),
      ...(outingId ? { outingId } : {}),
    });
    added++;
    onProgress?.(added, result.assets.length);
  }
  return added;
}
