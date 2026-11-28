import { DEFAULT_LAYOUT, KIDS_TRIP_TEMPLATE, type LayoutSpec } from "@together/shared/layout/index";
import { HIKING_PROGRESS_TEMPLATE } from "../convex/routePacks/templates";
import { describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import betterAuthSchema from "../convex/betterAuth/schema";
import { makeTest, type T, tripInput, userClient } from "./setup";

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: { data?: { code?: string; detail?: string } }) => error.data?.code ?? String(error)
  );
const clone = <V>(value: V): V => JSON.parse(JSON.stringify(value)) as V;
const betterAuthModules = import.meta.glob(["../convex/betterAuth/**/*.ts", "!../convex/betterAuth/auth.ts", "!../convex/betterAuth/**/*.d.ts"]);

/** Owner (trip creator, organizer), a member, a kid; plus a platform admin and a second unrelated trip. */
async function setup() {
  const t = makeTest();
  t.registerComponent("betterAuth", betterAuthSchema, betterAuthModules);
  const admin = await userClient(t, { name: "Platform" });
  await t.run((ctx) => ctx.db.patch(admin.userId, { email: "owner@example.com" }));
  await t.mutation(internal.admin.grantAdmin, { email: "owner@example.com" });

  const owner = await userClient(t, { name: "Omer" });
  const tripId = await owner.as.mutation(api.trips.create, { input: tripInput() });
  const invite = await t.run(async (ctx) => (await ctx.db.query("invites").withIndex("by_trip", (q) => q.eq("tripId", tripId)).first())!.code);
  const member = await userClient(t, { name: "Dana" });
  await member.as.mutation(api.invites.redeem, { code: invite });
  const kid = await userClient(t, { name: "Noa" });
  await kid.as.mutation(api.invites.redeem, { code: invite });
  const seatOf = (userId: Id<"users">, trip: Id<"trips"> = tripId) =>
    t.run(async (ctx) => (await ctx.db.query("memberships").withIndex("by_trip_user", (q) => q.eq("tripId", trip).eq("userId", userId)).unique())!);
  const kidSeat = await seatOf(kid.userId);
  await t.run((ctx) => ctx.db.patch(kidSeat._id, { role: "kid" }));
  const outsider = await userClient(t, { name: "Stranger" });

  const otherOwner = await userClient(t, { name: "Other" });
  const otherTripId = await otherOwner.as.mutation(api.trips.create, { input: tripInput({ name: "Other trip" }) });
  return { t, admin, owner, member, kid, outsider, otherOwner, tripId, otherTripId, seatOf };
}

async function publishTrip(t: T, admin: { as: T }, tripId: Id<"trips">, spec: LayoutSpec, note = "") {
  const { layoutId } = await admin.as.mutation(api.adminLayouts.saveTripDraft, { tripId, spec: clone(spec) });
  const { version } = await admin.as.mutation(api.adminLayouts.publish, { layoutId, note });
  return { layoutId, version };
}

describe("authorization", () => {
  it("admin layout functions are for platform owners only", async () => {
    const { t, admin, owner, member, tripId } = await setup();
    const layoutId = await t.run((ctx) => ctx.db.insert("layouts", { kind: "template", name: "x", latestVersion: 0, createdBy: admin.userId, createdAt: 0, updatedAt: 0 }));
    const calls: [string, (c: T) => Promise<unknown>][] = [
      ["tripLayout", (c) => c.query(api.adminLayouts.tripLayout, { tripId })],
      ["listTemplates", (c) => c.query(api.adminLayouts.listTemplates, {})],
      ["saveTripDraft", (c) => c.mutation(api.adminLayouts.saveTripDraft, { tripId, spec: clone(DEFAULT_LAYOUT) })],
      ["publish", (c) => c.mutation(api.adminLayouts.publish, { layoutId, note: "" })],
      ["detach", (c) => c.mutation(api.adminLayouts.detach, { tripId })],
      ["resetBlockData", (c) => c.mutation(api.adminLayouts.resetBlockData, { tripId, blockId: "quiz" })],
      ["createTemplate", (c) => c.mutation(api.adminLayouts.createTemplate, { name: "x", spec: clone(DEFAULT_LAYOUT) })],
    ];
    for (const [name, call] of calls) {
      expect(await code(call(t)), `${name} signed out`).toBe("unauthenticated");
      // A trip organizer is not a platform admin
      expect(await code(call(owner.as as unknown as T)), `${name} trip owner`).toBe("forbidden");
      expect(await code(call(member.as as unknown as T)), `${name} member`).toBe("forbidden");
    }
  });

  it("forTrip is for members of that trip only", async () => {
    const { t, admin, owner, outsider, tripId } = await setup();
    await publishTrip(t, admin as never, tripId, KIDS_TRIP_TEMPLATE);
    expect(await code(outsider.as.query(api.layouts.forTrip, { tripId }))).toBe("not_member");
    expect(await code(t.query(api.layouts.forTrip, { tripId }))).toBe("unauthenticated");
    expect((await owner.as.query(api.layouts.forTrip, { tripId }))?.version).toBe(1);
  });
});

describe("versions", () => {
  it("default trips get null; publish makes a version members see live", async () => {
    const { t, admin, member, tripId } = await setup();
    expect(await member.as.query(api.layouts.forTrip, { tripId })).toBeNull();

    // A draft alone changes nothing for members
    await admin.as.mutation(api.adminLayouts.saveTripDraft, { tripId, spec: clone(KIDS_TRIP_TEMPLATE) });
    expect(await member.as.query(api.layouts.forTrip, { tripId })).toBeNull();

    const { layoutId } = await publishTrip(t, admin as never, tripId, KIDS_TRIP_TEMPLATE, "games");
    const seen = await member.as.query(api.layouts.forTrip, { tripId });
    expect(seen?.version).toBe(1);
    expect(seen?.spec.tabs.map((tab) => tab.id)).toEqual(["now", "schedule", "places", "games", "more"]);
    // Quiz answers never reach phones
    const quiz = seen!.spec.screens.find((screen) => screen.id === "games")!.blocks.find((block) => block.id === "quiz")!;
    expect(JSON.stringify(quiz.config)).not.toContain('"correct"');
    expect((await t.run((ctx) => ctx.db.get(tripId)))?.layoutId).toBe(layoutId);
  });

  it("versions are immutable; rollback re-points; numbers are never reused", async () => {
    const { t, admin, member, tripId } = await setup();
    const { layoutId } = await publishTrip(t, admin as never, tripId, KIDS_TRIP_TEMPLATE, "v1");
    const v1 = await t.run(async (ctx) => (await ctx.db.query("layoutVersions").withIndex("by_layout", (q) => q.eq("layoutId", layoutId)).first())!);

    await publishTrip(t, admin as never, tripId, HIKING_PROGRESS_TEMPLATE, "v2");
    expect((await member.as.query(api.layouts.forTrip, { tripId }))?.spec.tabs[1].id).toBe("trail");
    const v1Again = await t.run((ctx) => ctx.db.get(v1._id));
    expect(v1Again).toEqual(v1);

    await admin.as.mutation(api.adminLayouts.rollback, { layoutId, version: 1 });
    const rolled = await member.as.query(api.layouts.forTrip, { tripId });
    expect(rolled?.version).toBe(1);
    expect(rolled?.spec.tabs[3].id).toBe("games");

    const { version } = await publishTrip(t, admin as never, tripId, DEFAULT_LAYOUT, "v3");
    expect(version).toBe(3);
    const history = await admin.as.query(api.adminLayouts.tripLayout, { tripId });
    expect(history?.versions.map((row) => row.version)).toEqual([3, 2, 1]);
    expect(history?.versions[1].changes).toEqual(expect.arrayContaining(["tab added: Trail"]));
    expect(await code(admin.as.mutation(api.adminLayouts.rollback, { layoutId, version: 9 }))).toBe("not_found");

    const actions = await t.run(async (ctx) => (await ctx.db.query("adminAudit").collect()).map((row) => row.action));
    expect(actions.filter((action) => action.startsWith("layout."))).toEqual(["layout.publish", "layout.publish", "layout.rollback", "layout.publish"]);
  });

  it("other trips never change; template edits don't reach trips made from them", async () => {
    const { t, admin, member, otherOwner, tripId, otherTripId } = await setup();
    const templateId = await admin.as.mutation(api.adminLayouts.createTemplate, { name: "Kids", spec: clone(KIDS_TRIP_TEMPLATE) });
    await admin.as.mutation(api.adminLayouts.cloneFromTemplate, { tripId, templateId, publish: true });
    expect((await member.as.query(api.layouts.forTrip, { tripId }))?.spec.tabs[3].id).toBe("games");
    expect(await otherOwner.as.query(api.layouts.forTrip, { tripId: otherTripId })).toBeNull();

    // Edit + republish the template: the trip keeps its own copy
    await admin.as.mutation(api.adminLayouts.saveDraft, { layoutId: templateId, spec: clone(HIKING_PROGRESS_TEMPLATE) });
    await admin.as.mutation(api.adminLayouts.publish, { layoutId: templateId, note: "" });
    expect((await member.as.query(api.layouts.forTrip, { tripId }))?.spec.tabs[3].id).toBe("games");

    // Publishing trip 1 again doesn't touch trip 2
    await publishTrip(t, admin as never, tripId, HIKING_PROGRESS_TEMPLATE);
    expect(await otherOwner.as.query(api.layouts.forTrip, { tripId: otherTripId })).toBeNull();
    expect((await t.run((ctx) => ctx.db.get(otherTripId)))?.layoutId).toBeUndefined();
  });

  it("detach goes back to the default app and keeps history", async () => {
    const { t, admin, member, tripId } = await setup();
    const { layoutId } = await publishTrip(t, admin as never, tripId, KIDS_TRIP_TEMPLATE);
    await admin.as.mutation(api.adminLayouts.detach, { tripId });
    expect(await member.as.query(api.layouts.forTrip, { tripId })).toBeNull();
    const state = await admin.as.query(api.adminLayouts.tripLayout, { tripId });
    expect(state).toMatchObject({ attached: false, layoutId, versions: [{ version: 1 }] });
    await admin.as.mutation(api.adminLayouts.rollback, { layoutId, version: 1 });
    expect((await member.as.query(api.layouts.forTrip, { tripId }))?.version).toBe(1);
  });

  it("rejects invalid specs on save and on template creation", async () => {
    const { admin, tripId } = await setup();
    const bad = clone(KIDS_TRIP_TEMPLATE) as unknown as { tabs: unknown[]; screens: { blocks: { type: string }[] }[] };
    bad.screens[3].blocks[0].type = "hologram";
    expect(await code(admin.as.mutation(api.adminLayouts.saveTripDraft, { tripId, spec: bad }))).toBe("invalid");
    const noMore = clone(DEFAULT_LAYOUT);
    noMore.tabs.pop();
    expect(await code(admin.as.mutation(api.adminLayouts.saveTripDraft, { tripId, spec: noMore }))).toBe("invalid");
    expect(await code(admin.as.mutation(api.adminLayouts.createTemplate, { name: "x", spec: { tabs: 1 } }))).toBe("invalid");
    expect(await code(admin.as.mutation(api.adminLayouts.saveTripDraft, { tripId, spec: "nope" }))).toBe("invalid");
  });
});

describe("block data", () => {
  it("kids answer quizzes once; the server scores them", async () => {
    const { t, admin, kid, member, tripId } = await setup();
    await publishTrip(t, admin as never, tripId, KIDS_TRIP_TEMPLATE);
    expect(await kid.as.mutation(api.layouts.answer, { tripId, blockId: "quiz", questionId: "q1", answer: 1 })).toEqual({ correct: true, rightAnswer: 1, points: 10 });
    expect(await code(kid.as.mutation(api.layouts.answer, { tripId, blockId: "quiz", questionId: "q1", answer: 0 }))).toBe("invalid");
    expect(await member.as.mutation(api.layouts.answer, { tripId, blockId: "quiz", questionId: "q1", answer: 0 })).toMatchObject({ correct: false, points: 0 });
    expect(await code(member.as.mutation(api.layouts.answer, { tripId, blockId: "quiz", questionId: "nope", answer: 0 }))).toBe("invalid");
    expect(await code(member.as.mutation(api.layouts.answer, { tripId, blockId: "quiz", questionId: "q2", answer: 7 }))).toBe("invalid");

    const kidState = await kid.as.query(api.layouts.blockState, { tripId, blockId: "quiz" });
    expect(kidState.entries).toEqual([expect.objectContaining({ key: "q1", answer: 1, correct: true, rightAnswer: 1 })]);
    // Personal scope: the member's answer isn't in the kid's state
    expect((await member.as.query(api.layouts.blockState, { tripId, blockId: "quiz" })).entries).toHaveLength(1);
  });

  it("trip-scope progress is for organizers unless the block allows more; personal lists for everyone", async () => {
    const { t, admin, owner, member, kid, tripId } = await setup();
    const spec = clone(HIKING_PROGRESS_TEMPLATE);
    await publishTrip(t, admin as never, tripId, spec);
    expect(await code(member.as.mutation(api.layouts.toggle, { tripId, blockId: "trail-map", key: "carmel", done: true }))).toBe("forbidden");
    expect(await code(kid.as.mutation(api.layouts.toggle, { tripId, blockId: "trail-map", key: "carmel", done: true }))).toBe("forbidden");
    await owner.as.mutation(api.layouts.toggle, { tripId, blockId: "trail-map", key: "carmel", done: true });
    expect(await code(owner.as.mutation(api.layouts.toggle, { tripId, blockId: "trail-map", key: "atlantis", done: true }))).toBe("invalid");
    // Everyone sees the trip's progress
    expect((await kid.as.query(api.layouts.blockState, { tripId, blockId: "trail-map" })).entries.map((entry) => entry.key)).toEqual(["carmel"]);
    expect((await kid.as.query(api.layouts.blockState, { tripId, blockId: "trail-map" })).canEdit).toBe(false);

    // Kids tick their own (user-scope) checklist; it stays theirs
    await kid.as.mutation(api.layouts.toggle, { tripId, blockId: "trail-gear", key: "water", done: true });
    expect((await kid.as.query(api.layouts.blockState, { tripId, blockId: "trail-gear" })).entries).toHaveLength(1);
    expect((await member.as.query(api.layouts.blockState, { tripId, blockId: "trail-gear" })).entries).toHaveLength(0);
    await kid.as.mutation(api.layouts.toggle, { tripId, blockId: "trail-gear", key: "water", done: false });
    expect((await kid.as.query(api.layouts.blockState, { tripId, blockId: "trail-gear" })).entries).toHaveLength(0);

    // The layout lets members mark the trail: now they can (rules always come from the published spec)
    (spec.screens[1].blocks[1].config as { editors: string }).editors = "adults";
    await publishTrip(t, admin as never, tripId, spec);
    await member.as.mutation(api.layouts.toggle, { tripId, blockId: "trail-map", key: "sharon", done: true });
    expect(await code(kid.as.mutation(api.layouts.toggle, { tripId, blockId: "trail-map", key: "judea", done: true }))).toBe("forbidden");
  });

  it("only organizers (or the platform admin) reset; blocks hidden from a role are off limits", async () => {
    const { t, admin, owner, member, kid, tripId } = await setup();
    const spec = clone(KIDS_TRIP_TEMPLATE);
    (spec.screens[3].blocks[1] as { visibleTo?: string }).visibleTo = "kids";
    await publishTrip(t, admin as never, tripId, spec);
    expect(await code(member.as.mutation(api.layouts.answer, { tripId, blockId: "quiz", questionId: "q1", answer: 1 }))).toBe("forbidden");
    await kid.as.mutation(api.layouts.answer, { tripId, blockId: "quiz", questionId: "q1", answer: 1 });
    await kid.as.mutation(api.layouts.toggle, { tripId, blockId: "bingo", key: "c1", done: true });

    expect(await code(member.as.mutation(api.layouts.reset, { tripId, blockId: "bingo" }))).toBe("forbidden");
    expect(await code(kid.as.mutation(api.layouts.reset, { tripId, blockId: "bingo" }))).toBe("forbidden");
    expect(await owner.as.mutation(api.layouts.reset, { tripId, blockId: "bingo" })).toBe(1);
    expect(await admin.as.mutation(api.adminLayouts.resetBlockData, { tripId, blockId: "quiz" })).toEqual({ removed: 1 });
    // Unknown blocks / blocks of no layout
    expect(await code(owner.as.mutation(api.layouts.toggle, { tripId, blockId: "nope", key: "x", done: true }))).toBe("not_found");
  });

  it("leaderboard adds quiz points and bingo cells per family", async () => {
    const { t, admin, owner, kid, tripId, seatOf } = await setup();
    // Put the kid in the owner's family
    const ownerSeat = await seatOf(owner.userId);
    const kidSeat = await seatOf(kid.userId);
    await t.run((ctx) => ctx.db.patch(kidSeat._id, { familyId: ownerSeat.familyId }));
    await publishTrip(t, admin as never, tripId, KIDS_TRIP_TEMPLATE);
    await kid.as.mutation(api.layouts.answer, { tripId, blockId: "quiz", questionId: "q1", answer: 1 });
    await owner.as.mutation(api.layouts.answer, { tripId, blockId: "quiz", questionId: "q2", answer: 1 });
    for (const key of ["c1", "c2", "c3"]) await kid.as.mutation(api.layouts.toggle, { tripId, blockId: "bingo", key, done: true });
    const board = await kid.as.query(api.layouts.leaderboard, { tripId, blockId: "board" });
    // 10 + 10 quiz, 3 cells × 10 + one full row (20)
    expect(board).toEqual([expect.objectContaining({ name: "Tal family", points: 70, isMine: true })]);
  });

  it("a removed member's personal progress goes with them", async () => {
    const { t, admin, kid, tripId } = await setup();
    await publishTrip(t, admin as never, tripId, HIKING_PROGRESS_TEMPLATE);
    await kid.as.mutation(api.layouts.toggle, { tripId, blockId: "trail-gear", key: "hat", done: true });
    await t.mutation(internal.purge.userFromTrip, { tripId, userId: kid.userId });
    expect(await t.run((ctx) => ctx.db.query("tripBlockData").collect())).toHaveLength(0);
  });
});

describe("client support", () => {
  it("counts members whose app can't show layouts yet", async () => {
    const { t, admin, member, tripId } = await setup();
    await publishTrip(t, admin as never, tripId, KIDS_TRIP_TEMPLATE);
    await member.as.mutation(api.presence.heartbeat, { platform: "ios", layoutRenderer: 1 });
    const state = await admin.as.query(api.adminLayouts.tripLayout, { tripId });
    expect(state?.clients).toEqual({ members: 3, withoutLayouts: 2, older: 0 });
  });

  it("seeds the starter templates (dev)", async () => {
    const { t, admin } = await setup();
    expect(await t.mutation(internal.layoutsSeed.seedTemplates, {})).toEqual({ created: ["Kids trip", "Israel Trail", "Hiking progress (simple)"] });
    expect(await t.mutation(internal.layoutsSeed.seedTemplates, {})).toEqual({ created: [] });
    expect((await admin.as.query(api.adminLayouts.listTemplates, {})).map((row) => row.name).sort()).toEqual(["Hiking progress (simple)", "Israel Trail", "Kids trip"]);
  });
});
