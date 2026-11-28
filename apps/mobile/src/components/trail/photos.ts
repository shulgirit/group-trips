import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { nearestOnRoute, type RoutePack } from "@together/shared/route/index";
import * as ImagePicker from "expo-image-picker";
import { convex } from "@/lib/convex";
import { asLimitError, PhotoLimitError, photosAllowed, uploadTripPhoto } from "@/lib/photoUpload";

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
 * stage's middle) or the segment itself. Each goes up with its grid preview. `onProgress` reports (done, count) while
 * uploading. Returns how many were added; throws PhotoLimitError when a photo cap stops the batch (after adding what fits).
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
  const allowed = await photosAllowed(tripId, result.assets.length);
  const assets = result.assets.slice(0, allowed.take);
  let added = 0;
  onProgress?.(0, assets.length);
  for (const asset of assets) {
    const { storageId, thumbStorageId } = await uploadTripPhoto(tripId, asset);
    const point = gpsOf(asset.exif as Record<string, unknown> | null);
    const near = point ? nearestOnRoute(pack, point) : null;
    const onTrail = near && near.offKm <= 3;
    await convex
      .mutation(api.trail.addPhoto, {
        tripId,
        storageId,
        ...(thumbStorageId ? { thumbStorageId } : {}),
        segment: onTrail ? near.n : segment,
        ...(onTrail ? { km: near.km, lng: point![0], lat: point![1] } : km !== undefined ? { km } : {}),
        ...(outingId ? { outingId } : {}),
      })
      .catch((error: unknown) => {
        throw asLimitError(error);
      });
    added++;
    onProgress?.(added, assets.length);
  }
  if (assets.length < result.assets.length) throw new PhotoLimitError(allowed.reason);
  return added;
}
