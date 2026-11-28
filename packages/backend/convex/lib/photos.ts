import { PHOTO_LIMITS, type PhotoLimitReason } from "@together/shared/photos";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { fail } from "./authz";

/**
 * Shared rules for trip photos (gallery: tripPhotos) and route photos (trailPhotos): limits, the small preview
 * ("thumb") the phone uploads next to the full photo, URLs and deleting both files.
 */

/** Photos one trip may hold, gallery and route photos together */
export const MAX_TRIP_PHOTOS = PHOTO_LIMITS.perTrip;
/** Photos one person may add in 24 hours (all trips) */
export const MAX_USER_PHOTOS_PER_DAY = PHOTO_LIMITS.perUserPerDay;
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
/** The phone sends ~400 px previews (~40 KB); anything much bigger isn't a preview */
export const MAX_THUMB_BYTES = 512 * 1024;
/** Old rows have no stored size: phones upload ~1600 px JPEGs at ~300 KB */
export const ESTIMATED_PHOTO_BYTES = 300 * 1024;

const DAY_MS = 24 * 60 * 60 * 1000;
/** A photo's files are added right after their upload */
const FRESH_UPLOAD_MS = 60 * 60 * 1000;

type PhotoRow = Doc<"tripPhotos"> | Doc<"trailPhotos">;

/**
 * How many more photos this person may add to this trip now, and which cap binds first ("photos_daily": the person's
 * 24-hour cap, "photos_trip": the trip's cap).
 */
export async function photoAllowance(ctx: QueryCtx, tripId: Id<"trips">, userId: Id<"users">): Promise<{ left: number; reason: PhotoLimitReason }> {
  const since = Date.now() - DAY_MS;
  const [ownToday, trailToday] = await Promise.all([
    ctx.db.query("tripPhotos").withIndex("by_uploader", (q) => q.eq("uploadedBy", userId).gt("createdAt", since)).take(MAX_USER_PHOTOS_PER_DAY),
    ctx.db.query("trailPhotos").withIndex("by_uploader", (q) => q.eq("uploadedBy", userId).gt("createdAt", since)).take(MAX_USER_PHOTOS_PER_DAY),
  ]);
  const dailyLeft = Math.max(0, MAX_USER_PHOTOS_PER_DAY - ownToday.length - trailToday.length);
  if (dailyLeft === 0) return { left: 0, reason: "photos_daily" };
  const own = await ctx.db.query("tripPhotos").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(MAX_TRIP_PHOTOS);
  const trail = own.length >= MAX_TRIP_PHOTOS ? [] : await ctx.db.query("trailPhotos").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(MAX_TRIP_PHOTOS - own.length);
  const tripLeft = Math.max(0, MAX_TRIP_PHOTOS - own.length - trail.length);
  return tripLeft < dailyLeft ? { left: tripLeft, reason: "photos_trip" } : { left: dailyLeft, reason: "photos_daily" };
}

/**
 * Validates the uploaded files of a new photo: an image within the size cap, and the trip / person under their photo
 * caps (fails with limit/photos_trip or limit/photos_daily). Files must be fresh uploads (the last hour), so a photo
 * can't point at, and later delete, a file someone else stored long ago. Returns the preview to keep (a bad preview is
 * ignored, never deleted, and the photo still goes in) and the bytes stored.
 *
 * A refused photo's upload can't be deleted here: a failing mutation rolls back its writes, file deletions included.
 * The app asks `gallery.allowance` before uploading so refusals are rare.
 */
export async function acceptPhotoFiles(ctx: MutationCtx, tripId: Id<"trips">, userId: Id<"users">, storageId: Id<"_storage">, thumbStorageId: Id<"_storage"> | undefined) {
  const meta = await ctx.db.system.get(storageId);
  if (!meta) fail("not_found");
  const fresh = (created: number) => Date.now() - created <= FRESH_UPLOAD_MS;
  if (!meta.contentType?.startsWith("image/") || meta.size > MAX_PHOTO_BYTES || !fresh(meta._creationTime)) fail("invalid", "image");
  const allowance = await photoAllowance(ctx, tripId, userId);
  if (allowance.left <= 0) fail("limit", allowance.reason);
  const thumbMeta = thumbStorageId && thumbStorageId !== storageId ? await ctx.db.system.get(thumbStorageId) : null;
  const thumbOk = thumbMeta && thumbMeta.contentType?.startsWith("image/") && thumbMeta.size <= MAX_THUMB_BYTES && fresh(thumbMeta._creationTime);
  return thumbOk ? { thumbStorageId: thumbMeta._id, size: meta.size + thumbMeta.size } : { thumbStorageId: undefined, size: meta.size };
}

/** Full and preview URLs plus stable cache keys (Convex file URLs may change; storage ids don't). */
export async function photoUrls(ctx: QueryCtx, row: PhotoRow) {
  const url = await ctx.storage.getUrl(row.storageId);
  const thumbUrl = row.thumbStorageId ? ((await ctx.storage.getUrl(row.thumbStorageId)) ?? url) : url;
  return { url, thumbUrl, key: row.storageId as string, thumbKey: (row.thumbStorageId ?? row.storageId) as string };
}

/** Deletes a photo's files (full and preview); the caller deletes the row. */
export async function deletePhotoFiles(ctx: MutationCtx, row: PhotoRow) {
  await ctx.storage.delete(row.storageId);
  if (row.thumbStorageId) await ctx.storage.delete(row.thumbStorageId);
}

/** Bytes a photo row takes in storage (old rows: an estimate). */
export const photoBytes = (row: PhotoRow) => ({ bytes: row.size ?? ESTIMATED_PHOTO_BYTES, estimated: row.size === undefined });

export interface StorageTotals {
  photos: number;
  photoBytes: number;
  /** Photos without a stored size (counted at ESTIMATED_PHOTO_BYTES) */
  estimatedPhotos: number;
  documents: number;
  documentBytes: number;
}

export const emptyTotals = (): StorageTotals => ({ photos: 0, photoBytes: 0, estimatedPhotos: 0, documents: 0, documentBytes: 0 });

export function countPhoto(totals: StorageTotals, row: PhotoRow) {
  const { bytes, estimated } = photoBytes(row);
  totals.photos++;
  totals.photoBytes += bytes;
  if (estimated) totals.estimatedPhotos++;
}

const PER_TABLE_CAP = MAX_TRIP_PHOTOS + 500;
const DOCUMENTS_CAP = 2000;

/** Photos (gallery + route) and documents one trip keeps in file storage. */
export async function tripStorageTotals(ctx: QueryCtx, tripId: Id<"trips">): Promise<StorageTotals & { capped: boolean }> {
  const [own, trail, documents] = await Promise.all([
    ctx.db.query("tripPhotos").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(PER_TABLE_CAP),
    ctx.db.query("trailPhotos").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(PER_TABLE_CAP),
    ctx.db.query("documents").withIndex("by_trip_visibility", (q) => q.eq("tripId", tripId)).take(DOCUMENTS_CAP),
  ]);
  const totals = emptyTotals();
  for (const row of [...own, ...trail]) countPhoto(totals, row);
  totals.documents = documents.length;
  totals.documentBytes = documents.reduce((sum, doc) => sum + doc.size, 0);
  return { ...totals, capped: own.length >= PER_TABLE_CAP || trail.length >= PER_TABLE_CAP || documents.length >= DOCUMENTS_CAP };
}
