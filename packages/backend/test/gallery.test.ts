import { addAddon, defaultAddonsState } from "@together/shared/addons/index";
import { describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { makeTest, tripInput, userClient } from "./setup";

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: { data?: { code?: string; detail?: string } }) => error.data?.code ?? String(error)
  );

/** A trip with owner + member; the gallery add-on published by the platform admin with `uploaders`. */
async function setup({ gallery = true, uploaders = "everyone", route = false }: { gallery?: boolean; uploaders?: string; route?: boolean } = {}) {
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
  if (gallery) {
    let state = addAddon(defaultAddonsState(), "gallery");
    if (route) state = addAddon(state, "route");
    state.addons.find((entry) => entry.id === "gallery")!.config.uploaders = uploaders;
    await admin.as.mutation(api.adminAddons.saveDraft, { tripId, state });
    await admin.as.mutation(api.adminAddons.publish, { tripId });
  }
  return { t, admin, owner, member, outsider, tripId };
}

describe("gallery", () => {
  it("the add-on compiles to a Photos tab that needs renderer 3 (older apps keep their app)", async () => {
    const { owner, tripId } = await setup();
    const live = await owner.as.query(api.layouts.forTrip, { tripId, renderer: 3 });
    expect(live!.spec.tabs.map((tab) => tab.id)).toEqual(["now", "photos", "guide", "schedule", "more"]);
    expect(live!.spec.minClientVersion).toBe(3);
    expect(await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 })).toBeNull();
  });

  it("only trips with the gallery accept photos; only members see them", async () => {
    const { t, member, outsider, tripId } = await setup({ gallery: false });
    expect(await member.as.query(api.gallery.list, { tripId })).toBeNull();
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["jpg"])));
    expect(await code(member.as.mutation(api.gallery.add, { tripId, storageId }))).toBe("forbidden");
    expect(await code(outsider.as.query(api.gallery.list, { tripId }))).toBe("not_member");
  });

  it("who can upload: everyone or organizers; images only", async () => {
    const organizersOnly = await setup({ uploaders: "organizers" });
    const blob = await organizersOnly.t.run((ctx) => ctx.storage.store(new Blob(["jpg"])));
    expect(await code(organizersOnly.member.as.mutation(api.gallery.add, { tripId: organizersOnly.tripId, storageId: blob }))).toBe("forbidden");
    expect((await organizersOnly.member.as.query(api.gallery.list, { tripId: organizersOnly.tripId }))!.canUpload).toBe(false);
    expect((await organizersOnly.owner.as.query(api.gallery.list, { tripId: organizersOnly.tripId }))!.canUpload).toBe(true);

    const everyone = await setup();
    expect((await everyone.member.as.query(api.gallery.list, { tripId: everyone.tripId }))!.canUpload).toBe(true);
    // convex-test keeps no content type, so a stored blob reads as "not an image"
    const text = await everyone.t.run((ctx) => ctx.storage.store(new Blob(["hello"], { type: "text/plain" })));
    expect(await code(everyone.member.as.mutation(api.gallery.add, { tripId: everyone.tripId, storageId: text }))).toBe("invalid");
  });

  it("lists trip photos with their place and route photos with their segment, by day; delete rules", async () => {
    const { t, owner, member, tripId } = await setup({ route: true });
    const [storageA, storageB, storageC] = await t.run(async (ctx) => [
      await ctx.storage.store(new Blob(["a"])),
      await ctx.storage.store(new Blob(["b"])),
      await ctx.storage.store(new Blob(["c"])),
    ]);
    const placeId = await t.run((ctx) => ctx.db.insert("places", { tripId, name: "Duomo", category: "attraction", lat: 37.5, lng: 15.09, createdAt: Date.now() } as never));
    const ownPhoto = await t.run((ctx) =>
      ctx.db.insert("tripPhotos", { tripId, storageId: storageA, day: "2099-08-16", placeId, familyId: null, uploadedBy: member.userId, byName: "Yossi", createdAt: 1 })
    );
    await t.run((ctx) => ctx.db.insert("tripPhotos", { tripId, storageId: storageB, day: "2099-08-15", familyId: null, uploadedBy: owner.userId, byName: "Omer", createdAt: 2 }));
    await t.run((ctx) => ctx.db.insert("trailPhotos", { tripId, storageId: storageC, segment: 1, familyId: null, uploadedBy: owner.userId, byName: "Omer", createdAt: Date.parse("2099-08-17T10:00:00Z") }));

    const list = (await member.as.query(api.gallery.list, { tripId }))!;
    expect(list.photos.map((photo) => [photo.kind, photo.day])).toEqual([
      ["trail", "2099-08-17"],
      ["trip", "2099-08-16"],
      ["trip", "2099-08-15"],
    ]);
    expect(list.photos[1]).toMatchObject({ id: ownPhoto, place: { en: "Duomo" }, canDelete: true });
    expect(list.photos[0].place?.en).toBeTruthy();
    expect(list.photos[2]).toMatchObject({ canDelete: false, place: null });

    const others = list.photos[2].id;
    expect(await code(member.as.mutation(api.gallery.remove, { tripId, photoId: others as never }))).toBe("forbidden");
    await member.as.mutation(api.gallery.remove, { tripId, photoId: ownPhoto });
    await owner.as.mutation(api.gallery.remove, { tripId, photoId: others as never });
    expect((await member.as.query(api.gallery.list, { tripId }))!.photos).toHaveLength(1);
  });
});
