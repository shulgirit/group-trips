import type { LayoutSpec } from "@together/shared/layout/index";
import { segmentOf } from "@together/shared/route/index";
import { describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import betterAuthSchema from "../convex/betterAuth/schema";
import { DEFAULT_PACK_ID, getPack } from "../convex/routePacks/index";
import { EXPEDITION_TEMPLATE, EXPEDITION_TEMPLATE_NAME, HIKING_PROGRESS_TEMPLATE } from "../convex/routePacks/templates";
import { makeTest, type T, tripInput, userClient } from "./setup";

const PACK = getPack(DEFAULT_PACK_ID)!;

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: { data?: { code?: string; detail?: string } }) => error.data?.code ?? String(error)
  );
const clone = <V>(value: V): V => JSON.parse(JSON.stringify(value)) as V;
const betterAuthModules = import.meta.glob(["../convex/betterAuth/**/*.ts", "!../convex/betterAuth/auth.ts", "!../convex/betterAuth/**/*.d.ts"]);

/** A trip with the route-expedition layout: owner (Tal family), member (Levi family), kid (Tal family), outsider, admin. */
async function setup({ trail = true }: { trail?: boolean } = {}) {
  const t = makeTest();
  t.registerComponent("betterAuth", betterAuthSchema, betterAuthModules);
  const admin = await userClient(t, { name: "Platform" });
  await t.run((ctx) => ctx.db.patch(admin.userId, { email: "owner@example.com" }));
  await t.mutation(internal.admin.grantAdmin, { email: "owner@example.com" });

  const owner = await userClient(t, { name: "Omer" });
  const tripId = await owner.as.mutation(api.trips.create, { input: tripInput() });
  const invite = await t.run(async (ctx) => (await ctx.db.query("invites").withIndex("by_trip", (q) => q.eq("tripId", tripId)).first())!.code);
  const member = await userClient(t, { name: "Yossi" });
  await member.as.mutation(api.invites.redeem, { code: invite });
  const kid = await userClient(t, { name: "Noa" });
  await kid.as.mutation(api.invites.redeem, { code: invite });
  const outsider = await userClient(t, { name: "Stranger" });
  const families = await t.run((ctx) => ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect());
  const tal = families.find((family) => family.key === "f-tal")!._id;
  const levi = families.find((family) => family.key === "f-levi")!._id;
  const seat = (userId: Id<"users">) => t.run(async (ctx) => (await ctx.db.query("memberships").withIndex("by_trip_user", (q) => q.eq("tripId", tripId).eq("userId", userId)).unique())!);
  const memberSeat = await seat(member.userId);
  const kidSeat = await seat(kid.userId);
  await t.run(async (ctx) => {
    await ctx.db.patch(memberSeat._id, { familyId: levi });
    await ctx.db.patch(kidSeat._id, { familyId: tal, role: "kid" });
  });
  if (trail) await publish(t, admin as never, tripId, EXPEDITION_TEMPLATE);
  return { t, admin, owner, member, kid, outsider, tripId, tal, levi };
}

async function publish(t: T, admin: { as: T }, tripId: Id<"trips">, spec: LayoutSpec) {
  const { layoutId } = await admin.as.mutation(api.adminLayouts.saveTripDraft, { tripId, spec: clone(spec) });
  await admin.as.mutation(api.adminLayouts.publish, { layoutId, note: "" });
}

const outing = (over: Record<string, unknown> = {}) => ({ title: "", parts: [{ segment: 13, fromKm: 0, toKm: 9 }], familyIds: [] as Id<"families">[], ...over });

describe("trail permissions", () => {
  it("only trips with trail blocks accept trail data", async () => {
    const { t, admin, owner, tripId } = await setup({ trail: false });
    expect(await owner.as.query(api.trail.state, { tripId })).toBeNull();
    expect(await code(owner.as.mutation(api.trail.createOuting, { tripId, input: outing() }))).toBe("not_found");
    await publish(t, admin as never, tripId, HIKING_PROGRESS_TEMPLATE);
    expect(await code(owner.as.mutation(api.trail.markWalk, { tripId, segment: 1, fromKm: 0, toKm: 5, scope: "group" }))).toBe("not_found");
    await publish(t, admin as never, tripId, EXPEDITION_TEMPLATE);
    expect(await code(owner.as.mutation(api.trail.markWalk, { tripId, segment: 1, fromKm: 0, toKm: 5, scope: "group" }))).toBe("ok");
  });

  it("adults plan and mark; kids tick and add photos; organizers reset; outsiders nothing", async () => {
    const { t, owner, member, kid, outsider, tripId, tal } = await setup();
    expect(await code(kid.as.mutation(api.trail.createOuting, { tripId, input: outing() }))).toBe("forbidden");
    expect(await code(kid.as.mutation(api.trail.markWalk, { tripId, segment: 1, fromKm: 0, toKm: 5, scope: "family" }))).toBe("forbidden");
    expect(await code(outsider.as.mutation(api.trail.createOuting, { tripId, input: outing() }))).toBe("not_member");
    expect(await code(outsider.as.query(api.trail.state, { tripId }))).toBe("not_member");

    const outingId = await member.as.mutation(api.trail.createOuting, { tripId, input: outing({ familyIds: [tal] }) });
    expect((await kid.as.query(api.trail.state, { tripId }))!.can).toEqual({ plan: false, mark: false, manage: false, photo: true, tick: true });
    // Kids tick for their family
    await kid.as.mutation(api.trail.tick, { tripId, outingId, itemId: "water", done: true });
    const detail = await owner.as.query(api.trail.outing, { tripId, outingId });
    expect(detail!.ticks).toEqual([{ itemId: "water", familyId: tal, byName: "Noa" }]);
    expect(await code(kid.as.mutation(api.trail.tick, { tripId, outingId, itemId: "nope", done: true }))).toBe("invalid");
    expect(await code(kid.as.mutation(api.trail.addChecklistItem, { tripId, outingId, label: "Kite", perFamily: false }))).toBe("forbidden");

    // Photos must be images (convex-test keeps no content type, so a stored blob reads as "not an image" here)
    const textFile = await t.run((ctx) => ctx.storage.store(new Blob(["hello"], { type: "text/plain" })));
    expect(await code(kid.as.mutation(api.trail.addPhoto, { tripId, storageId: textFile, segment: 13 }))).toBe("invalid");
    expect(await code(outsider.as.mutation(api.trail.addPhoto, { tripId, storageId: textFile, segment: 13 }))).toBe("not_member");
    // A kid's photo: delete by the uploader or organizers only
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["png"])));
    const photoId = await t.run((ctx) =>
      ctx.db.insert("trailPhotos", { tripId, storageId, segment: 13, km: 4, outingId, familyId: tal, uploadedBy: kid.userId, byName: "Noa", createdAt: Date.now() })
    );
    expect((await member.as.query(api.trail.photos, { tripId, segment: 13 }))[0]).toMatchObject({ id: photoId, segment: 13, km: 4, byName: "Noa", canDelete: false });
    expect((await kid.as.query(api.trail.photos, { tripId, outingId }))[0]).toMatchObject({ id: photoId, canDelete: true });
    expect(await code(member.as.mutation(api.trail.removePhoto, { tripId, photoId }))).toBe("forbidden");

    // Members mark progress; only organizers (or the creator) delete; only organizers reset
    await member.as.mutation(api.trail.markOutingDone, { tripId, outingId });
    expect(await code(member.as.mutation(api.trail.resetProgress, { tripId }))).toBe("forbidden");
    expect(await code(kid.as.mutation(api.trail.deleteOuting, { tripId, outingId }))).toBe("forbidden");
    const other = await owner.as.mutation(api.trail.createOuting, { tripId, input: outing() });
    expect(await code(member.as.mutation(api.trail.deleteOuting, { tripId, outingId: other }))).toBe("forbidden");
    expect((await owner.as.mutation(api.trail.resetProgress, { tripId })).removed).toBe(1);
    expect((await owner.as.query(api.trail.outing, { tripId, outingId }))!.status).toBe("planned");
    await kid.as.mutation(api.trail.removePhoto, { tripId, photoId });
    expect(await owner.as.query(api.trail.photos, { tripId })).toHaveLength(0);
  });
});

describe("trail progress", () => {
  it("fills a segment by km across family days and completes it", async () => {
    const { owner, member, tripId, tal, levi } = await setup();
    const km = segmentOf(PACK, 13)!.km;
    const first = await owner.as.mutation(api.trail.createOuting, { tripId, input: outing({ familyIds: [tal, levi] }) });
    await owner.as.mutation(api.trail.markOutingDone, { tripId, outingId: first });
    const second = await member.as.mutation(api.trail.createOuting, { tripId, input: outing({ parts: [{ segment: 13, fromKm: 9, toKm: km }], familyIds: [tal] }) });
    await member.as.mutation(api.trail.markOutingDone, { tripId, outingId: second });

    const state = (await owner.as.query(api.trail.state, { tripId }))!;
    expect(state.walks).toHaveLength(2);
    const board = new Map(state.leaderboard.map((row) => [row.familyId, row]));
    // Tal walked both parts: the whole segment; Levi missed the second part
    expect(board.get(tal)).toMatchObject({ km, segments: 1 });
    expect(board.get(levi)).toMatchObject({ km: 9, segments: 0 });
    expect(state.leaderboard[0].familyId).toBe(tal);

    // Levi makes up the missed part on their own: their family completes it; the group total doesn't change
    await member.as.mutation(api.trail.markWalk, { tripId, segment: 13, fromKm: 9, toKm: km, scope: "family" });
    const after = (await owner.as.query(api.trail.state, { tripId }))!;
    expect(after.leaderboard.find((row) => row.familyId === levi)).toMatchObject({ km, segments: 1 });
    // A member can't credit another family's make-up (only their own)
    const makeup = after.walks.find((walk) => walk.scope === "family")!;
    expect(makeup.familyIds).toEqual([levi]);

    // Undo removes the outing's group walks
    await owner.as.mutation(api.trail.undoOutingDone, { tripId, outingId: second });
    const undone = (await owner.as.query(api.trail.state, { tripId }))!;
    expect(undone.leaderboard.find((row) => row.familyId === tal)).toMatchObject({ km: 9, segments: 0 });
  });

  it("rejects bad routes and clamps km to the segment", async () => {
    const { owner, tripId } = await setup();
    expect(await code(owner.as.mutation(api.trail.createOuting, { tripId, input: outing({ parts: [{ segment: 57, fromKm: 0, toKm: 5 }] }) }))).toBe("invalid");
    expect(await code(owner.as.mutation(api.trail.createOuting, { tripId, input: outing({ parts: [] }) }))).toBe("invalid");
    expect(await code(owner.as.mutation(api.trail.createOuting, { tripId, input: outing({ parts: [{ segment: 5, fromKm: 20, toKm: 30 }] }) }))).toBe("invalid");
    const outingId = await owner.as.mutation(api.trail.createOuting, { tripId, input: outing({ parts: [{ segment: 5, fromKm: -3, toKm: 99 }] }) });
    expect((await owner.as.query(api.trail.outing, { tripId, outingId }))!.parts).toEqual([{ segment: 5, fromKm: 0, toKm: 10 }]);
  });
});

describe("outings and the schedule", () => {
  it("a dated outing creates a schedule event that follows it and goes with it", async () => {
    const { t, owner, tripId, tal } = await setup();
    const outingId = await owner.as.mutation(api.trail.createOuting, {
      tripId,
      input: outing({ title: "Galilee day", day: "2099-03-14", startTime: "07:30", familyIds: [tal], meetingPoint: "Alon HaGalil gas station" }),
      locale: "en",
    });
    const detail = (await owner.as.query(api.trail.outing, { tripId, outingId }))!;
    const event = await t.run((ctx) => ctx.db.get(detail.eventId!));
    expect(event).toMatchObject({ title: "Israel National Trail: Galilee day", day: "2099-03-14", startTime: "07:30", emoji: "mountain", participants: { type: "families", familyIds: [tal] } });
    expect(event!.notes).toContain("Alon HaGalil");
    expect(event!.reminderJobId).toBeDefined();

    await owner.as.mutation(api.trail.updateOuting, { tripId, outingId, input: outing({ title: "Galilee day", day: "2099-03-21", startTime: "08:00", familyIds: [tal] }), locale: "en" });
    expect(await t.run((ctx) => ctx.db.get(detail.eventId!))).toMatchObject({ day: "2099-03-21", startTime: "08:00" });

    // Clearing the day removes the event; deleting the outing too
    await owner.as.mutation(api.trail.updateOuting, { tripId, outingId, input: outing({ title: "Galilee day", day: null, familyIds: [tal] }) });
    expect(await t.run((ctx) => ctx.db.get(detail.eventId!))).toBeNull();
    await owner.as.mutation(api.trail.setOutingDay, { tripId, outingId, day: "2099-04-01" });
    const eventId = (await owner.as.query(api.trail.outing, { tripId, outingId }))!.eventId!;
    await owner.as.mutation(api.trail.deleteOuting, { tripId, outingId });
    expect(await t.run((ctx) => ctx.db.get(eventId))).toBeNull();
  });

  it("no date: candidate days become a date poll; setting the day closes it and adds the event", async () => {
    const { t, owner, member, tripId } = await setup();
    const outingId = await owner.as.mutation(api.trail.createOuting, { tripId, input: outing({ candidateDays: ["2099-05-02", "2099-04-25", "2099-04-25"] }), locale: "en" });
    const detail = (await member.as.query(api.trail.outing, { tripId, outingId }))!;
    expect(detail.eventId).toBeUndefined();
    expect(detail.candidateDays).toEqual(["2099-04-25", "2099-05-02"]);
    expect(detail.poll!.options.map((option) => option.day)).toEqual(["2099-04-25", "2099-05-02"]);
    const polls = await member.as.query(api.polls.list, { tripId });
    expect(polls[0].question).toContain("When do we walk");
    await member.as.mutation(api.polls.vote, { tripId, pollId: detail.poll!.id, optionId: detail.poll!.options[1].id });
    expect((await member.as.query(api.trail.outing, { tripId, outingId }))!.poll!.options[1].votes).toBe(1);

    await member.as.mutation(api.trail.setOutingDay, { tripId, outingId, day: "2099-05-02" });
    const done = (await member.as.query(api.trail.outing, { tripId, outingId }))!;
    expect(done.poll!.closed).toBe(true);
    expect(await t.run((ctx) => ctx.db.get(done.eventId!))).toMatchObject({ day: "2099-05-02", startTime: "08:00" });
  });
});

describe("kid stages, the wizard's fields and who walked", () => {
  it("the pack has kid-sized stages covering every segment, with access at their ends", () => {
    const stages = PACK.stages ?? [];
    expect(stages.length).toBeGreaterThan(PACK.segments.length * 2);
    for (const segment of PACK.segments) {
      const mine = stages.filter((stage) => stage.n === segment.n);
      expect(mine.length, `segment ${segment.n}`).toBeGreaterThan(0);
      expect(mine[0].fromKm).toBe(0);
      expect(mine[mine.length - 1].toKm).toBeCloseTo(segment.km, 5);
      for (let i = 1; i < mine.length; i++) expect(mine[i].fromKm).toBe(mine[i - 1].toKm);
      for (const stage of mine) {
        expect(stage.id).toMatch(/^\d{1,3}[a-z]$/);
        expect(stage.km).toBeGreaterThan(1.5);
        expect(stage.km).toBeLessThan(9);
        expect(["parking", "road", "approx"]).toContain(stage.startAccess);
      }
    }
  });

  it("an outing keeps its stage, meeting point and return plan; bad ones fail", async () => {
    const { owner, tripId, tal } = await setup();
    const input = outing({ parts: [{ segment: 4, fromKm: 0, toKm: 4.5 }], familyIds: [tal], stageId: "4a", meetingAt: { lat: 33.1, lng: 35.55 }, returnPlan: "outAndBack" as const });
    const outingId = await owner.as.mutation(api.trail.createOuting, { tripId, input });
    expect(await owner.as.query(api.trail.outing, { tripId, outingId })).toMatchObject({ stageId: "4a", meetingAt: { lat: 33.1, lng: 35.55 }, returnPlan: "outAndBack", cars: [], points: [] });
    expect(await code(owner.as.mutation(api.trail.createOuting, { tripId, input: { ...input, stageId: "4 a" } }))).toBe("invalid");
    expect(await code(owner.as.mutation(api.trail.createOuting, { tripId, input: { ...input, meetingAt: { lat: 0, lng: 0 } } }))).toBe("invalid");
    // Editing without the wizard's fields keeps them
    await owner.as.mutation(api.trail.updateOuting, { tripId, outingId, input: outing({ parts: [{ segment: 4, fromKm: 0, toKm: 4.5 }], familyIds: [tal], title: "Cave day" }) });
    expect(await owner.as.query(api.trail.outing, { tripId, outingId })).toMatchObject({ title: "Cave day", stageId: "4a", returnPlan: "outAndBack" });
  });

  it("marking done credits the families' people; who walked can change; per-person km follows", async () => {
    const { owner, member, kid, tripId, tal, levi } = await setup();
    const outingId = await owner.as.mutation(api.trail.createOuting, { tripId, input: outing({ parts: [{ segment: 4, fromKm: 0, toKm: 4.5 }], familyIds: [tal, levi] }) });
    await owner.as.mutation(api.trail.markOutingDone, { tripId, outingId });
    const noa = `${tal}:m-noa`;
    const omer = `${tal}:m-omer`;
    const yossi = `${levi}:m-yossi`;
    let state = (await owner.as.query(api.trail.state, { tripId }))!;
    expect(state.walks[0].people.sort()).toEqual([noa, omer, yossi].sort());
    expect(state.families.find((family) => family.id === tal)!.members).toEqual([
      { key: "m-omer", name: "Omer", kid: false, age: null },
      { key: "m-noa", name: "Noa", kid: true, age: 9 },
    ]);
    expect(state.outings[0].walkers?.length).toBe(3);

    await member.as.mutation(api.trail.setWalkers, { tripId, outingId, people: [noa, noa, yossi] });
    state = (await owner.as.query(api.trail.state, { tripId }))!;
    expect(state.walks[0].people.sort()).toEqual([noa, yossi].sort());
    expect(await code(kid.as.mutation(api.trail.setWalkers, { tripId, outingId, people: [noa] }))).toBe("forbidden");
    expect(await code(owner.as.mutation(api.trail.setWalkers, { tripId, outingId, people: [`${tal}:m-nobody`] }))).toBe("invalid");
    // Marking again keeps who walked
    await owner.as.mutation(api.trail.markOutingDone, { tripId, outingId });
    state = (await owner.as.query(api.trail.state, { tripId }))!;
    expect(state.walks[0].people.sort()).toEqual([noa, yossi].sort());
  });
});

describe("admin: template, trail trip, copy families", () => {
  it("creates the expedition template once and a new version only when the code changes it", async () => {
    const { admin, owner } = await setup({ trail: false });
    expect(await code(owner.as.mutation(api.adminTrail.createTrailTemplate, {}))).toBe("forbidden");
    const first = await admin.as.mutation(api.adminTrail.createTrailTemplate, {});
    expect(first).toMatchObject({ version: 1, changed: true });
    expect(await admin.as.mutation(api.adminTrail.createTrailTemplate, {})).toMatchObject({ version: 1, changed: false });
    const templates = await admin.as.query(api.adminLayouts.listTemplates, {});
    expect(templates.filter((row) => row.name === EXPEDITION_TEMPLATE_NAME)).toHaveLength(1);
  });

  it("creates an open-ended trail trip with the template and the families of another trip", async () => {
    const { t, admin, owner, tripId: sicily } = await setup({ trail: false });
    const ownerEmail = await t.run(async (ctx) => (await ctx.db.get(owner.userId))!.email!);
    expect(await code(owner.as.mutation(api.adminTrail.createTrailTrip, { ownerEmail }))).toBe("forbidden");
    const { tripId, families } = await admin.as.mutation(api.adminTrail.createTrailTrip, { ownerEmail, copyFamiliesFrom: sicily });
    expect(families.copied).toEqual(["Tal family", "Levi family"]);

    const trip = await t.run((ctx) => ctx.db.get(tripId));
    expect(trip).toMatchObject({ openEnded: true, status: "active", ownerId: owner.userId, routePack: DEFAULT_PACK_ID });
    const layout = await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 });
    expect(layout!.spec.tabs.map((tab) => tab.id)).toEqual(["now", "trail", "outings", "guide", "more"]);
    // An app without the trail renderer keeps the default app
    expect(await owner.as.query(api.layouts.forTrip, { tripId, renderer: 1 })).toBeNull();

    // My trips: an ongoing card with progress
    await owner.as.mutation(api.trail.markWalk, { tripId, segment: 1, fromKm: 0, toKm: 12, scope: "group" });
    const mine = await owner.as.query(api.trips.mine, {});
    expect(mine.find((row) => row.id === tripId)).toMatchObject({ openEnded: true, progress: 1 });
    expect(mine.find((row) => row.id === sicily)).not.toHaveProperty("openEnded");

    // The AI guide knows the trail
    const context = await t.run(async (ctx) => {
      const { trailContextText } = await import("../convex/lib/trail");
      const familyRows = await ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect();
      return trailContextText(ctx, (await ctx.db.get(tripId))!, familyRows);
    });
    expect(context).toContain("שביל ישראל");
    expect(context).toContain("[DONE]");
    expect(context).toContain("38. ");
    expect(context).toContain("ladders");
  });

  it("copies families (not memberships), skips names already there, re-keys collisions, audits", async () => {
    const { t, admin, owner, member, tripId } = await setup({ trail: false });
    const target = await owner.as.mutation(api.trips.create, { input: tripInput({ name: "Trail", families: [{ id: "f-tal", name: "Tal family", members: [{ id: "m-omer", name: "Omer" }] }] }) });
    expect(await code(member.as.mutation(api.adminTrail.copyFamilies, { fromTripId: tripId, toTripId: target }))).toBe("forbidden");
    const result = await admin.as.mutation(api.adminTrail.copyFamilies, { fromTripId: tripId, toTripId: target });
    expect(result).toEqual({ copied: ["Levi family"], skipped: ["Tal family"] });
    const families = await t.run((ctx) => ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", target)).collect());
    expect(families.map((family) => family.name)).toEqual(["Tal family", "Levi family"]);
    const levi = families.find((family) => family.name === "Levi family")!;
    expect(levi.members.map((m) => m.name)).toEqual(["Yossi"]);
    // Every roster key unique in the target trip
    const keys = families.flatMap((family) => family.members.map((m) => m.key));
    expect(new Set(keys).size).toBe(keys.length);
    // Memberships are not copied
    const seats = await t.run((ctx) => ctx.db.query("memberships").withIndex("by_trip", (q) => q.eq("tripId", target)).collect());
    expect(seats).toHaveLength(1);
    const auditRows = await t.run((ctx) => ctx.db.query("adminAudit").collect());
    expect(auditRows.some((row) => row.action === "trail.copyFamilies" && row.target === target)).toBe(true);
    expect(await code(admin.as.mutation(api.adminTrail.copyFamilies, { fromTripId: tripId, toTripId: tripId }))).toBe("invalid");
  });

  it("admin trail panel: notes and split points, reset", async () => {
    const { admin, owner, member, tripId } = await setup();
    await admin.as.mutation(api.adminTrail.setSegmentNote, { tripId, segment: 13, notes: "Park at the gas station", splits: [9, 30, 9] });
    expect(await code(member.as.mutation(api.trail.setSegmentNote, { tripId, segment: 13, notes: "x", splits: [] }))).toBe("forbidden");
    expect((await member.as.query(api.trail.state, { tripId }))!.notes).toEqual([{ segment: 13, notes: "Park at the gas station", splits: [9] }]);
    await owner.as.mutation(api.trail.markWalk, { tripId, segment: 13, fromKm: 0, toKm: 9, scope: "group" });
    const overview = (await admin.as.query(api.adminTrail.overview, { tripId }))!;
    expect(overview).toMatchObject({ enabled: true, group: { doneKm: 9 } });
    expect(overview.walks).toHaveLength(1);
    expect((await admin.as.mutation(api.adminTrail.resetTrail, { tripId })).removed).toBe(1);
    expect((await admin.as.query(api.adminTrail.overview, { tripId }))!.group.doneKm).toBe(0);
  });
});

describe("route pack query", () => {
  it("serves the pack only to members of a trip that uses the route, and only when the device copy is stale", async () => {
    const { t, admin, owner, kid, outsider, tripId } = await setup({ trail: false });
    expect(await owner.as.query(api.trail.pack, { tripId })).toBeNull();
    await publish(t, admin as never, tripId, EXPEDITION_TEMPLATE);
    expect(await code(outsider.as.query(api.trail.pack, { tripId }))).toBe("not_member");
    const full = (await kid.as.query(api.trail.pack, { tripId }))!;
    expect(full).toMatchObject({ id: PACK.id, version: PACK.version, unchanged: false });
    expect(full.unchanged === false && full.pack.segments).toHaveLength(56);
    expect(await kid.as.query(api.trail.pack, { tripId, have: `${PACK.id}:${PACK.version}` })).toEqual({ id: PACK.id, version: PACK.version, unchanged: true });
    expect((await owner.as.query(api.trail.state, { tripId }))!.pack).toEqual({ id: PACK.id, version: PACK.version });
    // Admin panel
    expect(await code(owner.as.query(api.adminTrail.pack, {}))).toBe("forbidden");
    expect((await admin.as.query(api.adminTrail.pack, { tripId }))!.id).toBe(PACK.id);
    expect((await admin.as.query(api.adminLayouts.starterTemplates, {})).map((row) => row.name)).toContain(EXPEDITION_TEMPLATE_NAME);
  });
});

describe("open-ended trips", () => {
  it("organizers toggle no-dates", async () => {
    const { t, owner, member, tripId } = await setup();
    expect(await code(member.as.mutation(api.trips.setOpenEnded, { tripId, openEnded: true }))).toBe("forbidden");
    await owner.as.mutation(api.trips.setOpenEnded, { tripId, openEnded: true });
    expect((await t.run((ctx) => ctx.db.get(tripId)))!.openEnded).toBe(true);
    await owner.as.mutation(api.trips.setOpenEnded, { tripId, openEnded: false });
    expect((await t.run((ctx) => ctx.db.get(tripId)))!.openEnded).toBeUndefined();
  });
});
