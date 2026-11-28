import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import type { TKey, TVars } from "@together/i18n/translate";
import { PHOTO_LIMITS, type PhotoLimitReason } from "@together/shared/photos";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { convex } from "./convex";
import { errorReason } from "./convert";
import { uploadToTrip } from "./upload";

/**
 * Trip photos (gallery and route): each is uploaded twice, a ~1600 px JPEG for the full-screen viewer and a ~400 px
 * preview (~30-40 KB) for grids, so browsing an album downloads a fraction of the bytes. The server caps photos per
 * trip and per person per day (PHOTO_LIMITS); the app checks the allowance before uploading a batch.
 */

/** A batch stopped at a photo cap (some photos may have been added before it). */
export class PhotoLimitError extends Error {
  constructor(public reason: PhotoLimitReason) {
    super(`limit:${reason}`);
  }
}

/** The friendly message for a photo-cap error, or null for any other error. */
export function photoLimitText(t: (key: TKey, vars?: TVars) => string, error: unknown): string | null {
  const reason = error instanceof PhotoLimitError ? error.reason : errorReason(error);
  if (reason === "photos_daily") return t("gallery.limitDaily", { max: PHOTO_LIMITS.perUserPerDay });
  if (reason === "photos_trip") return t("gallery.limitTrip", { max: PHOTO_LIMITS.perTrip });
  return null;
}

/** How many of `count` picked photos may go up now; throws PhotoLimitError when none may. */
export async function photosAllowed(tripId: Id<"trips">, count: number): Promise<{ take: number; reason: PhotoLimitReason }> {
  let allowance: { left: number; reason: PhotoLimitReason };
  try {
    allowance = await convex.query(api.gallery.allowance, { tripId });
  } catch {
    // An older backend without the check: the server still refuses past the cap
    return { take: count, reason: "photos_daily" };
  }
  if (allowance.left <= 0) throw new PhotoLimitError(allowance.reason);
  return { take: Math.min(count, allowance.left), reason: allowance.reason };
}

/** Shrinks a picked photo and uploads it with its preview. A failed preview just leaves the photo without one. */
export async function uploadTripPhoto(tripId: Id<"trips">, asset: { uri: string; width?: number }): Promise<{ storageId: Id<"_storage">; thumbStorageId?: Id<"_storage"> }> {
  const full = await manipulateAsync(asset.uri, [{ resize: { width: Math.min(1600, asset.width || 1600) } }], { compress: 0.7, format: SaveFormat.JPEG });
  const storageId = await uploadToTrip(tripId, full.uri, "image/jpeg");
  try {
    const thumb = await manipulateAsync(full.uri, [{ resize: { width: Math.min(400, full.width || 400) } }], { compress: 0.6, format: SaveFormat.JPEG });
    const thumbStorageId = await uploadToTrip(tripId, thumb.uri, "image/jpeg");
    return { storageId, thumbStorageId };
  } catch {
    return { storageId };
  }
}

/** Wraps a server refusal at a cap as PhotoLimitError (other errors pass through). */
export function asLimitError(error: unknown): unknown {
  const reason = errorReason(error);
  return reason === "photos_daily" || reason === "photos_trip" ? new PhotoLimitError(reason) : error;
}
