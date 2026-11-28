import { galleryBlockOf, type Label } from "@together/shared/layout/index";
import { segmentName, segmentOf } from "@together/shared/route/index";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { fail, isAdmin, type TripAccess } from "./lib/authz";
import { tripMutation, tripQuery } from "./lib/functions";
import { distanceKm } from "./lib/geo";
import { publishedLayout } from "./lib/layouts";
import { acceptPhotoFiles, deletePhotoFiles, photoAllowance, photoUrls } from "./lib/photos";
import { tripPack, tripToday } from "./lib/trail";

/**
 * Gallery add-on for members: the trip's shared album (tripPhotos) plus the route's photos (trailPhotos) when the trip
 * walks a route. Only trips whose published layout has a gallery block accept photos; the block's config says who may
 * upload ("everyone" incl. kids, or organizers). Upload the file (and its small preview) first with
 * documents.generateUploadUrl. Limits and previews: lib/photos.ts.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A photo within this distance of a saved place is filed under it */
const NEAR_PLACE_KM = 0.3;

async function galleryConfig(ctx: QueryCtx, trip: Doc<"trips">): Promise<{ uploaders: "everyone" | "organizers" } | null> {
  const published = await publishedLayout(ctx, trip);
  const block = galleryBlockOf(published?.spec);
  if (!block) return null;
  const config = (block.config ?? {}) as { uploaders?: string };
  return { uploaders: config.uploaders === "organizers" ? "organizers" : "everyone" };
}

const mayUpload = (config: { uploaders: string }, access: TripAccess) => config.uploaders === "everyone" || isAdmin(access.member);

/** Every photo of the trip, newest first, with its day and (when known) place. */
export const list = tripQuery({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { limit }) => {
    const config = await galleryConfig(ctx, ctx.trip);
    if (!config) return null;
    const take = Math.max(1, Math.min(600, Math.round(limit ?? 300)));
    const [own, pack] = await Promise.all([ctx.db.query("tripPhotos").withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId)).order("desc").take(take), tripPack(ctx, ctx.trip)]);
    const trail = pack ? await ctx.db.query("trailPhotos").withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId)).order("desc").take(take) : [];
    const placeIds = [...new Set(own.flatMap((photo) => (photo.placeId ? [photo.placeId] : [])))];
    const places = new Map<string, string>();
    for (const id of placeIds) {
      const place = await ctx.db.get(id);
      if (place) places.set(id, place.name);
    }
    const canManage = isAdmin(ctx.member);
    const timezone = ctx.trip.timezone;
    const rows = [
      ...own.map((photo) => ({
        id: photo._id as string,
        kind: "trip" as const,
        row: photo as Doc<"tripPhotos"> | Doc<"trailPhotos">,
        day: photo.day,
        place: photo.placeId && places.has(photo.placeId) ? ({ en: places.get(photo.placeId)! } as Label) : null,
        byName: photo.byName,
        createdAt: photo.createdAt,
        canDelete: canManage || photo.uploadedBy === ctx.user._id,
      })),
      ...trail.map((photo) => {
        const segment = segmentOf(pack!, photo.segment);
        return {
          id: photo._id as string,
          kind: "trail" as const,
          row: photo as Doc<"tripPhotos"> | Doc<"trailPhotos">,
          day: tripToday(timezone, new Date(photo.createdAt)),
          place: segment ? ({ he: segmentName(segment, "he"), en: segmentName(segment, "en"), ar: segmentName(segment, "ar"), es: segmentName(segment, "es") } as Label) : null,
          byName: photo.byName,
          createdAt: photo.createdAt,
          canDelete: canManage || photo.uploadedBy === ctx.user._id,
        };
      }),
    ]
      .sort((a, b) => b.day.localeCompare(a.day) || b.createdAt - a.createdAt)
      .slice(0, take);
    return {
      canUpload: mayUpload(config, ctx),
      uploaders: config.uploaders,
      // url = the full photo (viewer, share); thumbUrl = the preview for grids (the full url for older photos)
      photos: await Promise.all(rows.map(async ({ row: photo, ...row }) => ({ ...row, ...(await photoUrls(ctx, photo)) }))),
    };
  },
});

/**
 * How many photos I may still add to this trip now (route or gallery) and which cap binds: "photos_daily" (my 24-hour
 * cap) or "photos_trip" (the trip's cap). The app asks before uploading a batch.
 */
export const allowance = tripQuery({
  args: {},
  handler: async (ctx) => photoAllowance(ctx, ctx.tripId, ctx.user._id),
});

/** Adds one photo (already uploaded) to the album. */
export const add = tripMutation({
  args: {
    storageId: v.id("_storage"),
    /** The ~400 px preview (apps before previews don't send it) */
    thumbStorageId: v.optional(v.id("_storage")),
    /** The camera's date (YYYY-MM-DD) when the photo has one */
    day: v.optional(v.string()),
    lat: v.optional(v.number()),
    lng: v.optional(v.number()),
    caption: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const config = await galleryConfig(ctx, ctx.trip);
    if (!config) fail("forbidden", "gallery_off");
    if (!mayUpload(config, ctx)) fail("forbidden");
    const caption = (args.caption ?? "").trim();
    if (caption.length > 200) fail("invalid", "caption");
    const files = await acceptPhotoFiles(ctx, ctx.tripId, ctx.user._id, args.storageId, args.thumbStorageId);
    const day = args.day && DAY.test(args.day) ? args.day : tripToday(ctx.trip.timezone);
    const hasPoint = typeof args.lat === "number" && typeof args.lng === "number" && Math.abs(args.lat) <= 90 && Math.abs(args.lng) <= 180 && !(args.lat === 0 && args.lng === 0);
    let placeId: Id<"places"> | undefined;
    if (hasPoint) {
      const places = await ctx.db.query("places").withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId)).take(500);
      let best = NEAR_PLACE_KM;
      for (const place of places) {
        if (typeof place.lat !== "number" || typeof place.lng !== "number") continue;
        const km = distanceKm({ lat: place.lat, lng: place.lng }, { lat: args.lat!, lng: args.lng! });
        if (km <= best) {
          best = km;
          placeId = place._id;
        }
      }
    }
    return ctx.db.insert("tripPhotos", {
      tripId: ctx.tripId,
      storageId: args.storageId,
      ...(files.thumbStorageId ? { thumbStorageId: files.thumbStorageId } : {}),
      size: files.size,
      day,
      ...(placeId ? { placeId } : {}),
      ...(hasPoint ? { lat: args.lat, lng: args.lng } : {}),
      ...(caption ? { caption } : {}),
      familyId: ctx.member.familyId,
      uploadedBy: ctx.user._id,
      byName: ctx.member.displayName,
      createdAt: Date.now(),
    });
  },
});

/** Removes a photo (its uploader or an organizer). Route photos are removed with trail.removePhoto. */
export const remove = tripMutation({
  args: { photoId: v.id("tripPhotos") },
  handler: async (ctx, { photoId }) => {
    const photo = await ctx.db.get(photoId);
    if (!photo || photo.tripId !== ctx.tripId) fail("not_found");
    if (!isAdmin(ctx.member) && photo.uploadedBy !== ctx.user._id) fail("forbidden");
    await deletePhotoFiles(ctx, photo);
    await ctx.db.delete(photoId);
  },
});
