import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { convex } from "@/lib/convex";
import { uploadToTrip } from "@/lib/upload";
import { gpsOf } from "@/components/trail/photos";

/** EXIF "2026:08:15 10:04:00" (iOS keeps it under {Exif}) → "2026-08-15", the camera's local day. */
function dayOf(exif: Record<string, unknown> | null | undefined): string | undefined {
  if (!exif) return undefined;
  const nested = exif["{Exif}"] as Record<string, unknown> | undefined;
  const raw = String(nested?.DateTimeOriginal ?? exif.DateTimeOriginal ?? exif.DateTime ?? "");
  const match = /^(\d{4})[:-](\d{2})[:-](\d{2})/.exec(raw);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : undefined;
}

/**
 * Picks photos from the library (several at once), shrinks and uploads each, and adds it to the trip's gallery with the
 * camera's day and place (when the photo has them). `onProgress` reports (done, count). Returns how many were added.
 */
export async function pickGalleryPhotos({ tripId, onProgress }: { tripId: Id<"trips">; onProgress?: (done: number, count: number) => void }): Promise<number> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: 30, quality: 0.8, exif: true });
  if (result.canceled || !result.assets.length) return 0;
  let added = 0;
  onProgress?.(0, result.assets.length);
  for (const asset of result.assets) {
    const small = await manipulateAsync(asset.uri, [{ resize: { width: Math.min(1600, asset.width || 1600) } }], { compress: 0.7, format: SaveFormat.JPEG });
    const storageId = await uploadToTrip(tripId, small.uri, "image/jpeg");
    const exif = asset.exif as Record<string, unknown> | null;
    const point = gpsOf(exif);
    const day = dayOf(exif);
    await convex.mutation(api.gallery.add, { tripId, storageId, ...(day ? { day } : {}), ...(point ? { lng: point[0], lat: point[1] } : {}) });
    added++;
    onProgress?.(added, result.assets.length);
  }
  return added;
}
