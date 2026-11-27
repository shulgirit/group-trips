import { geocodePlace } from "@together/integrations/import-place";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { tripMutation } from "./lib/functions";
import { regionOf } from "./events";

/** Misses are remembered for a week so we don't pay Google to ask again. */
const RETRY_MS = 7 * 24 * 60 * 60 * 1000;

export const tripForCover = internalQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => ctx.db.get(tripId),
});

export const setTripCover = internalMutation({
  args: { tripId: v.id("trips"), coverImage: v.union(v.string(), v.null()) },
  handler: async (ctx, { tripId, coverImage }) => {
    const trip = await ctx.db.get(tripId);
    if (!trip || trip.coverImage) return;
    await ctx.db.patch(tripId, coverImage ? { coverImage } : { coverTriedAt: Date.now() });
  },
});

/** A trip without a cover gets its first stop's Google Places photo, once. */
export const ensureTripCover = internalAction({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const trip = await ctx.runQuery(internal.photos.tripForCover, { tripId });
    if (!trip || trip.coverImage) return;
    if (trip.coverTriedAt && Date.now() - trip.coverTriedAt < RETRY_MS) return;
    const geo = await geocodePlace(trip.stops[0]?.label ?? trip.name, "");
    await ctx.runMutation(internal.photos.setTripCover, { tripId, coverImage: geo?.photoUrl ?? null });
  },
});

export const placeForPhoto = internalQuery({
  args: { placeId: v.id("places") },
  handler: async (ctx, { placeId }) => {
    const place = await ctx.db.get(placeId);
    const trip = place ? await ctx.db.get(place.tripId) : null;
    return place && trip ? { place, region: regionOf(trip) } : null;
  },
});

/** A saved place without an image gets a real photo (and coords) once. */
export const ensurePlacePhoto = internalAction({
  args: { placeId: v.id("places") },
  handler: async (ctx, { placeId }) => {
    const found = await ctx.runQuery(internal.photos.placeForPhoto, { placeId });
    if (!found || found.place.imageUrl) return;
    const { place, region } = found;
    if (place.photoTriedAt && Date.now() - place.photoTriedAt < RETRY_MS) return;
    const geo = await geocodePlace([place.name, place.area].filter(Boolean).join(" "), region);
    await ctx.runMutation(internal.places.patchInternal, {
      placeId,
      patch: {
        photoTriedAt: Date.now(),
        ...(geo?.photoUrl ? { imageUrl: geo.photoUrl } : {}),
        ...(geo && place.lat == null ? { lat: geo.lat, lng: geo.lng } : {}),
      },
    });
  },
});

/** Clients ask for backfill of older places/covers they display. */
export const request = tripMutation({
  args: { placeId: v.optional(v.id("places")) },
  handler: async (ctx, { placeId }) => {
    if (placeId) {
      const place = await ctx.db.get(placeId);
      if (place?.tripId === ctx.tripId && !place.imageUrl) {
        await ctx.scheduler.runAfter(0, internal.photos.ensurePlacePhoto, { placeId });
      }
    } else if (!ctx.trip.coverImage) {
      await ctx.scheduler.runAfter(0, internal.photos.ensureTripCover, { tripId: ctx.tripId });
    }
  },
});

// ─── Expired Google photos ───────────────────────────────────────────
// Google Places photo links (lh3.googleusercontent.com) are temporary: after a few weeks they return 403.
// Once a day, find the ones that stopped loading and look the photo up again. Each refresh costs one
// Places search + one photo request, so a run is capped well inside the daily Places quotas.

const MAX_REFRESH_PER_RUN = 60;
const isGooglePhoto = (url: string | null | undefined): url is string => Boolean(url && url.includes("googleusercontent.com"));

export const googlePhotoRows = internalQuery({
  args: {},
  handler: async (ctx) => {
    const trips = await ctx.db.query("trips").take(3_000);
    const places = await ctx.db.query("places").order("desc").take(4_000);
    return {
      trips: trips.filter((trip) => isGooglePhoto(trip.coverImage)).map((trip) => ({ id: trip._id, url: trip.coverImage as string })),
      places: places.filter((place) => isGooglePhoto(place.imageUrl)).map((place) => ({ id: place._id, url: place.imageUrl as string })),
    };
  },
});

export const replaceTripCover = internalMutation({
  args: { tripId: v.id("trips"), expected: v.string(), coverImage: v.string() },
  handler: async (ctx, { tripId, expected, coverImage }) => {
    const trip = await ctx.db.get(tripId);
    // Only if nobody changed the cover in the meantime
    if (trip && trip.coverImage === expected) await ctx.db.patch(tripId, { coverImage });
  },
});

async function expired(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { method: "GET", headers: { Range: "bytes=0-0" } });
    return response.status === 403 || response.status === 404 || response.status === 410;
  } catch {
    return false;
  }
}

async function inBatches<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(work));
}

export const refreshExpired = internalAction({
  args: {},
  handler: async (ctx): Promise<{ checked: number; expired: number; refreshed: number }> => {
    const { trips, places } = await ctx.runQuery(internal.photos.googlePhotoRows, {});
    const dead: ({ kind: "trip"; id: (typeof trips)[number]["id"]; url: string } | { kind: "place"; id: (typeof places)[number]["id"]; url: string })[] = [];
    await inBatches([...trips.map((row) => ({ kind: "trip" as const, ...row })), ...places.map((row) => ({ kind: "place" as const, ...row }))], 20, async (row) => {
      if (await expired(row.url)) dead.push(row);
    });
    let refreshed = 0;
    for (const row of dead.slice(0, MAX_REFRESH_PER_RUN)) {
      if (row.kind === "trip") {
        const trip = await ctx.runQuery(internal.photos.tripForCover, { tripId: row.id });
        if (!trip) continue;
        const geo = await geocodePlace(trip.stops[0]?.label ?? trip.destination.label ?? trip.name, "");
        if (geo?.photoUrl) {
          await ctx.runMutation(internal.photos.replaceTripCover, { tripId: row.id, expected: row.url, coverImage: geo.photoUrl });
          refreshed++;
        }
      } else {
        const found = await ctx.runQuery(internal.photos.placeForPhoto, { placeId: row.id });
        if (!found) continue;
        const { place, region } = found;
        const bias = place.lat != null && place.lng != null ? { lat: place.lat, lng: place.lng, radiusM: 3_000 } : undefined;
        const geo = await geocodePlace([place.name, place.area].filter(Boolean).join(" "), region, bias);
        if (geo?.photoUrl) {
          await ctx.runMutation(internal.places.patchInternal, { placeId: row.id, patch: { imageUrl: geo.photoUrl, photoTriedAt: Date.now() } });
          refreshed++;
        }
      }
    }
    const result = { checked: trips.length + places.length, expired: dead.length, refreshed };
    console.log("[photos] refreshExpired", JSON.stringify(result));
    return result;
  },
});
