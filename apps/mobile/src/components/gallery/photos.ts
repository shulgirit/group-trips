import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { PHOTO_LIMITS } from "@together/shared/photos";
import * as ImagePicker from "expo-image-picker";
import { convex } from "@/lib/convex";
import { asLimitError, PhotoLimitError, photosAllowed, uploadTripPhoto } from "@/lib/photoUpload";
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
 * Picks photos from the library (several at once), shrinks and uploads each (with its grid preview), and adds it to the
 * trip's gallery with the camera's day and place (when the photo has them). `onProgress` reports (done, count). Returns
 * how many were added; throws PhotoLimitError when a photo cap stops the batch (after adding what fits).
 */
export async function pickGalleryPhotos({ tripId, onProgress }: { tripId: Id<"trips">; onProgress?: (done: number, count: number) => void }): Promise<number> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: PHOTO_LIMITS.perPick, quality: 0.8, exif: true });
  if (result.canceled || !result.assets.length) return 0;
  const allowed = await photosAllowed(tripId, result.assets.length);
  const assets = result.assets.slice(0, allowed.take);
  let added = 0;
  onProgress?.(0, assets.length);
  for (const asset of assets) {
    const { storageId, thumbStorageId } = await uploadTripPhoto(tripId, asset);
    const exif = asset.exif as Record<string, unknown> | null;
    const point = gpsOf(exif);
    const day = dayOf(exif);
    await convex
      .mutation(api.gallery.add, { tripId, storageId, ...(thumbStorageId ? { thumbStorageId } : {}), ...(day ? { day } : {}), ...(point ? { lng: point[0], lat: point[1] } : {}) })
      .catch((error: unknown) => {
        throw asLimitError(error);
      });
    added++;
    onProgress?.(added, assets.length);
  }
  if (assets.length < result.assets.length) throw new PhotoLimitError(allowed.reason);
  return added;
}
