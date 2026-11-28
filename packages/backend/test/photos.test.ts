import { addAddon, defaultAddonsState } from "@together/shared/addons/index";
import { describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { MAX_TRIP_PHOTOS, MAX_USER_PHOTOS_PER_DAY } from "../convex/lib/photos";
import { makeTest, type T, tripInput, userClient } from "./setup";

const reason = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: { data?: { code?: string; detail?: string } }) => (error.data ? `${error.data.code}${error.data.detail ? `/${error.data.detail}` : ""}` : String(error))
  );

/** A stored image file. convex-test keeps no content type, so it is set on the system row. */
async function image(t: T, bytes = 1000, contentType = "image/jpeg"): Promise<Id<"_storage">> {
  return t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob([new Uint8Array(bytes)]));
    await (ctx.db as unknown as { patch: (id: string, value: object) => Promise<void> }).patch(id, { contentType });
    return id;
  });
}
const exists = (t: T, id: Id<"_storage">) => t.run(async (ctx) => Boolean(await ctx.db.system.get(id)));

/** A trip with the gallery + route add-ons published: owner, member, outsider and the platform admin. */
async function setup() {
  const t = makeTest();
  const admin = await userClient(t, { name: "Platform" });
  await t.run((ctx) => ctx.db.patch(admin.userId, { email: "owner@example.com" }));
  await t.mutation(internal.admin.grantAdmin, { email: "owner@example.com" });
  const owner = await userClient(t, { name: "Omer" });
  const tripId = await owner.as.mutation(api.trips.create, { input: tripInput() });
  const invite = await t.run(async (ctx) => (await ctx.db.query("invites").withIndex("by_trip", (q) => q.eq("tripId", tripId)).first())!.code);
  const member = await userClient(t, { name: "Yossi" });
  await member.as.mutation(api.invites.redeem, { code: invite });
  const outsider = await userClient(t, { name: "Stranger" });
  const state = addAddon(addAddon(defaultAddonsState(), "gallery"), "route");
  await admin.as.mutation(api.adminAddons.saveDraft, { tripId, state });
  await admin.as.mutation(api.adminAddons.publish, { tripId });
  return { t, admin, owner, member, outsider, tripId };
}

/** Inserts `count` photo rows directly (fast) for limit tests. */
async function fill(t: T, tripId: Id<"trips">, userId: Id<"users">, count: number, createdAt: number) {
  await t.run(async (ctx) => {
    const storageId = await ctx.storage.store(new Blob(["x"]));
    for (let i = 0; i < count; i++) await ctx.db.insert("tripPhotos", { tripId, storageId, day: "2099-08-15", familyId: null, uploadedBy: userId, byName: "x", createdAt });
  });
}

describe("photo previews", () => {
  it("gallery: saves the preview and size, lists thumbUrl, falls back to the full url for older photos", async () => {
    const { t, member, tripId } = await setup();
    const full = await image(t, 3000);
    const thumb = await image(t, 400);
    const photoId = await member.as.mutation(api.gallery.add, { tripId, storageId: full, thumbStorageId: thumb });
    const row = await t.run((ctx) => ctx.db.get(photoId));
    expect(row).toMatchObject({ thumbStorageId: thumb, size: 3400 });
    // An app from before previews
    const old = await image(t, 2000);
    const oldId = await member.as.mutation(api.gallery.add, { tripId, storageId: old });
    expect(await t.run((ctx) => ctx.db.get(oldId))).toMatchObject({ size: 2000 });
    expect((await t.run((ctx) => ctx.db.get(oldId)))!.thumbStorageId).toBeUndefined();

    const list = (await member.as.query(api.gallery.list, { tripId }))!;
    const withThumb = list.photos.find((photo) => photo.id === photoId)!;
    const without = list.photos.find((photo) => photo.id === oldId)!;
    expect(withThumb.thumbUrl).toBeTruthy();
    expect(withThumb.thumbUrl).not.toBe(withThumb.url);
    expect(withThumb).toMatchObject({ key: full, thumbKey: thumb });
    expect(without.thumbUrl).toBe(without.url);
    expect(without).toMatchObject({ key: old, thumbKey: old });
  });

  it("an oversized or non-image preview is ignored (not deleted); the photo still goes in", async () => {
    const { t, member, tripId } = await setup();
    const full = await image(t, 1000);
    const bad = await image(t, 100, "text/plain");
    const big = await image(t, 600 * 1024);
    const photoId = await member.as.mutation(api.gallery.add, { tripId, storageId: full, thumbStorageId: bad });
    expect(await t.run((ctx) => ctx.db.get(photoId))).toMatchObject({ size: 1000 });
    expect((await t.run((ctx) => ctx.db.get(photoId)))!.thumbStorageId).toBeUndefined();
    expect(await exists(t, bad)).toBe(true);
    const second = await member.as.mutation(api.gallery.add, { tripId, storageId: await image(t), thumbStorageId: big });
    expect((await t.run((ctx) => ctx.db.get(second)))!.thumbStorageId).toBeUndefined();
  });

  it("only fresh uploads: an old file (someone else's) can't become a photo or a preview", async () => {
    const { t, member, tripId } = await setup();
    const old = await image(t);
    const oldThumb = await image(t, 100);
    const later = Date.now() + 2 * 60 * 60 * 1000;
    const spy = vi.spyOn(Date, "now").mockReturnValue(later);
    try {
      expect(await reason(member.as.mutation(api.gallery.add, { tripId, storageId: old }))).toBe("invalid/image");
      const photoId = await member.as.mutation(api.gallery.add, { tripId, storageId: await image(t), thumbStorageId: oldThumb });
      expect((await t.run((ctx) => ctx.db.get(photoId)))!.thumbStorageId).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  it("deleting a photo deletes both files; non-images are refused", async () => {
    const { t, member, tripId } = await setup();
    const full = await image(t);
    const thumb = await image(t, 100);
    const photoId = await member.as.mutation(api.gallery.add, { tripId, storageId: full, thumbStorageId: thumb });
    await member.as.mutation(api.gallery.remove, { tripId, photoId });
    expect(await exists(t, full)).toBe(false);
    expect(await exists(t, thumb)).toBe(false);

    const text = await image(t, 100, "text/plain");
    expect(await reason(member.as.mutation(api.gallery.add, { tripId, storageId: text, thumbStorageId: await image(t, 100) }))).toBe("invalid/image");
  });

  it("route photos: preview saved, returned, deleted with the photo", async () => {
    const { t, member, tripId } = await setup();
    const full = await image(t, 1000);
    const thumb = await image(t, 100);
    const photoId = await member.as.mutation(api.trail.addPhoto, { tripId, storageId: full, thumbStorageId: thumb, segment: 1 });
    expect(await t.run((ctx) => ctx.db.get(photoId))).toMatchObject({ thumbStorageId: thumb, size: 1100 });
    const [listed] = await member.as.query(api.trail.photos, { tripId });
    expect(listed).toMatchObject({ key: full, thumbKey: thumb });
    expect(listed.thumbUrl).not.toBe(listed.url);
    await member.as.mutation(api.trail.removePhoto, { tripId, photoId });
    expect(await exists(t, full)).toBe(false);
    expect(await exists(t, thumb)).toBe(false);
  });

  it("purging the trip deletes photos and previews", async () => {
    const { t, owner, member, tripId } = await setup();
    const files = [await image(t), await image(t, 100), await image(t), await image(t, 100)];
    await member.as.mutation(api.gallery.add, { tripId, storageId: files[0], thumbStorageId: files[1] });
    await member.as.mutation(api.trail.addPhoto, { tripId, storageId: files[2], thumbStorageId: files[3], segment: 1 });
    await owner.as.mutation(api.trips.remove, { tripId });
    await t.finishAllScheduledFunctions(() => undefined);
    for (const id of files) expect(await exists(t, id)).toBe(false);
  });

  it("a member leaving takes their photos and previews", async () => {
    const { t, member, tripId } = await setup();
    const files = [await image(t), await image(t, 100)];
    await member.as.mutation(api.gallery.add, { tripId, storageId: files[0], thumbStorageId: files[1] });
    await t.mutation(internal.purge.userFromTrip, { tripId, userId: member.userId });
    for (const id of files) expect(await exists(t, id)).toBe(false);
  });
});

describe("photo limits", () => {
  it("per person per day (rolling 24 h), across gallery and route", async () => {
    const { t, member, owner, tripId } = await setup();
    await fill(t, tripId, member.userId, MAX_USER_PHOTOS_PER_DAY - 1, Date.now() - 60_000);
    // Older than a day: not counted
    await fill(t, tripId, member.userId, 5, Date.now() - 25 * 60 * 60 * 1000);
    expect(await member.as.query(api.gallery.allowance, { tripId })).toEqual({ left: 1, reason: "photos_daily" });
    await member.as.mutation(api.trail.addPhoto, { tripId, storageId: await image(t), segment: 1 });
    expect(await member.as.query(api.gallery.allowance, { tripId })).toEqual({ left: 0, reason: "photos_daily" });
    expect(await reason(member.as.mutation(api.gallery.add, { tripId, storageId: await image(t), thumbStorageId: await image(t, 100) }))).toBe("limit/photos_daily");
    expect(await reason(member.as.mutation(api.trail.addPhoto, { tripId, storageId: await image(t), segment: 1 }))).toBe("limit/photos_daily");
    // Someone else still can
    expect(await reason(owner.as.mutation(api.gallery.add, { tripId, storageId: await image(t) }))).toBe("ok");
  });

  it("per trip, gallery and route photos together", async () => {
    const { t, member, owner, tripId } = await setup();
    // Old rows (not today) so only the trip cap applies
    await fill(t, tripId, owner.userId, MAX_TRIP_PHOTOS - 1, 1);
    expect(await member.as.query(api.gallery.allowance, { tripId })).toEqual({ left: 1, reason: "photos_trip" });
    await member.as.mutation(api.trail.addPhoto, { tripId, storageId: await image(t), segment: 1 });
    expect(await reason(member.as.mutation(api.gallery.add, { tripId, storageId: await image(t) }))).toBe("limit/photos_trip");
    expect(await reason(member.as.mutation(api.trail.addPhoto, { tripId, storageId: await image(t), segment: 1 }))).toBe("limit/photos_trip");
  });
});

describe("admin storage", () => {
  it("per-trip photo count and bytes (older photos estimated) plus documents; admins only", async () => {
    const { t, admin, owner, member, outsider, tripId } = await setup();
    await member.as.mutation(api.gallery.add, { tripId, storageId: await image(t, 3000), thumbStorageId: await image(t, 500) });
    await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob(["x"]));
      await ctx.db.insert("trailPhotos", { tripId, storageId, segment: 1, familyId: null, uploadedBy: owner.userId, byName: "Omer", createdAt: 1 });
      await ctx.db.insert("documents", { tripId, ownerId: owner.userId, ownerName: "Omer", visibility: "shared", name: "a.pdf", storageId, contentType: "application/pdf", size: 5000, createdAt: 1 });
    });
    const storage = (await admin.as.query(api.adminTrips.tripStorage, { tripId }))!;
    expect(storage).toMatchObject({ photos: 2, photoBytes: 3500 + 300 * 1024, estimatedPhotos: 1, documents: 1, documentBytes: 5000, capped: false });

    const top = await admin.as.query(api.adminAnalytics.storageTop, {});
    expect(top.trips[0]).toMatchObject({ tripId, photos: 2, estimatedPhotos: 1, bytes: 3500 + 300 * 1024 + 5000 });
    expect(top.total.photos).toBe(2);

    for (const user of [owner, member, outsider]) {
      expect(await reason(user.as.query(api.adminTrips.tripStorage, { tripId }))).toMatch(/^forbidden|not_admin|^Error/);
      expect(await reason(user.as.query(api.adminAnalytics.storageTop, {}))).not.toBe("ok");
    }
  });
});
