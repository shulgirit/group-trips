import { addAddon, canonicalJson, compileLayout, defaultAddonsState, inferStateFromSpec, normalizeState } from "@together/shared/addons/index";
import { DEFAULT_LAYOUT, type LayoutSpec, readSpec, validateLayout } from "@together/shared/layout/index";
import { describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { DEFAULT_PACK_ID, routeAddonContext } from "../convex/routePacks/index";
import { EXPEDITION_TEMPLATE } from "../convex/routePacks/templates";
import { makeTest, tripInput, userClient } from "./setup";

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: { data?: { code?: string } }) => error.data?.code ?? String(error)
  );
const clone = <V>(value: V): V => JSON.parse(JSON.stringify(value)) as V;
const valid = (spec: unknown) => {
  const result = validateLayout(clone(spec));
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.spec;
};

async function setup() {
  const t = makeTest();
  const admin = await userClient(t, { name: "Platform" });
  await t.run((ctx) => ctx.db.patch(admin.userId, { email: "owner@example.com" }));
  await t.mutation(internal.admin.grantAdmin, { email: "owner@example.com" });
  const owner = await userClient(t, { name: "Omer" });
  const tripId = await owner.as.mutation(api.trips.create, { input: tripInput() });
  return { t, admin, owner, tripId };
}

/** A hand-made layout published through the Advanced layout editor (how the live route trip got its layout). */
async function publishByHand(admin: Pick<Awaited<ReturnType<typeof userClient>>, "as">, tripId: Id<"trips">, spec: LayoutSpec) {
  const { layoutId } = await admin.as.mutation(api.adminLayouts.saveTripDraft, { tripId, spec: clone(spec) });
  await admin.as.mutation(api.adminLayouts.publish, { layoutId, note: "from template Israel Trail v1" });
}

describe("route expedition add-on = the route template", () => {
  it("the add-on with its defaults compiles to exactly the route template", () => {
    const state = addAddon(defaultAddonsState(), "route");
    const { spec, issues } = compileLayout(state, routeAddonContext());
    expect(issues).toEqual([]);
    expect(canonicalJson(valid(spec))).toBe(canonicalJson(valid(EXPEDITION_TEMPLATE)));
  });

  it("reading the template back as add-ons gives the same layout", () => {
    const state = inferStateFromSpec(valid(EXPEDITION_TEMPLATE), DEFAULT_PACK_ID)!;
    expect(state.addons.map((entry) => entry.id)).toEqual(["route"]);
    expect(canonicalJson(valid(compileLayout(state, routeAddonContext()).spec))).toBe(canonicalJson(valid(EXPEDITION_TEMPLATE)));
    expect(inferStateFromSpec(DEFAULT_LAYOUT)).toBeNull();
  });

  it("a new route trip (adminTrail.createTrailTrip) gets the template's layout, made from add-ons", async () => {
    const { t, admin, owner } = await setup();
    const ownerEmail = await t.run(async (ctx) => (await ctx.db.get(owner.userId))!.email!);
    const { tripId } = await admin.as.mutation(api.adminTrail.createTrailTrip, { ownerEmail });
    const live = await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 });
    // As the app reads it (forTrip returns readSpec's normalized form)
    expect(canonicalJson(live!.spec)).toBe(canonicalJson(readSpec(valid(EXPEDITION_TEMPLATE))));
    const stored = await t.run(async (ctx) => (await ctx.db.query("layoutVersions").collect()).find((row) => row.addons !== undefined)!.spec);
    expect(canonicalJson(stored)).toBe(canonicalJson(valid(EXPEDITION_TEMPLATE)));
    const state = await admin.as.query(api.adminAddons.tripState, { tripId });
    expect(state!.mode).toBe("addons");
    expect(state!.published!.addons.map((entry) => entry.id)).toEqual(["route"]);
  });
});

describe("admin add-ons on a trip", () => {
  it("only platform admins", async () => {
    const { owner, tripId } = await setup();
    expect(await code(owner.as.query(api.adminAddons.catalog, {}))).toBe("forbidden");
    expect(await code(owner.as.query(api.adminAddons.tripState, { tripId }))).toBe("forbidden");
    expect(await code(owner.as.mutation(api.adminAddons.saveDraft, { tripId, state: defaultAddonsState() }))).toBe("forbidden");
    expect(await code(owner.as.mutation(api.adminAddons.addToTrip, { tripId, addonId: "checklist" }))).toBe("forbidden");
    expect(await code(owner.as.mutation(api.adminAddons.publish, { tripId }))).toBe("forbidden");
    expect(await code(owner.as.mutation(api.adminAddons.discardDraft, { tripId }))).toBe("forbidden");
    expect(await code(owner.as.mutation(api.adminAddons.rollback, { tripId, version: 1 }))).toBe("forbidden");
    expect(await code(owner.as.mutation(api.adminAddons.addRequest, { name: "Live chat" }))).toBe("forbidden");
  });

  it("a regular trip starts as the default app with nothing to publish", async () => {
    const { admin, owner, tripId } = await setup();
    const state = await admin.as.query(api.adminAddons.tripState, { tripId });
    expect(state).toMatchObject({ mode: "default", currentVersion: null });
    expect(state!.draft).toEqual(defaultAddonsState());
    expect(await code(admin.as.mutation(api.adminAddons.publish, { tripId }))).toBe("invalid");
    expect(await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 })).toBeNull();
  });

  it("draft → publish → members see it; rollback; discard; every write audited", async () => {
    const { t, admin, owner, tripId } = await setup();
    await admin.as.mutation(api.adminAddons.addToTrip, { tripId, addonId: "checklist" });
    // Members see nothing until Publish
    expect(await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 })).toBeNull();
    const { version } = await admin.as.mutation(api.adminAddons.publish, { tripId });
    expect(version).toBe(1);
    const live = await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 });
    expect(live!.spec.moreMenu!.flatMap((section) => section.rows.map((row) => row.id))).toContain("checklist");
    expect(await code(admin.as.mutation(api.adminAddons.publish, { tripId }))).toBe("invalid");

    // Hide expenses, publish v2
    const draft = clone((await admin.as.query(api.adminAddons.tripState, { tripId }))!.draft);
    draft.builtins.find((entry) => entry.id === "expenses")!.enabled = false;
    await admin.as.mutation(api.adminAddons.saveDraft, { tripId, state: draft });
    expect((await admin.as.mutation(api.adminAddons.publish, { tripId })).version).toBe(2);
    expect((await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 }))!.spec.features?.expenses).toBe(false);

    // Roll back to v1: the draft follows
    await admin.as.mutation(api.adminAddons.rollback, { tripId, version: 1 });
    const back = await admin.as.query(api.adminAddons.tripState, { tripId });
    expect(back!.currentVersion).toBe(1);
    expect(back!.draft.builtins.find((entry) => entry.id === "expenses")!.enabled).toBe(true);
    expect(back!.versions.map((row) => row.fromAddons)).toEqual([true, true]);

    // Discard throws away unpublished edits
    await admin.as.mutation(api.adminAddons.addToTrip, { tripId, addonId: "games" });
    await admin.as.mutation(api.adminAddons.discardDraft, { tripId });
    expect((await admin.as.query(api.adminAddons.tripState, { tripId }))!.draft.addons.map((entry) => entry.id)).toEqual(["checklist"]);

    const actions = (await t.run((ctx) => ctx.db.query("adminAudit").collect())).map((row) => row.action);
    for (const action of ["addons.add", "addons.publish", "addons.draft", "addons.rollback", "addons.discard"]) expect(actions).toContain(action);
  });

  it("a hand-made (advanced) layout is reported as such; publishing add-ons replaces it", async () => {
    const { admin, tripId } = await setup();
    const spec = clone(DEFAULT_LAYOUT);
    spec.tabs[1].label = { en: "Ask" };
    await publishByHand(admin, tripId, spec);
    const state = await admin.as.query(api.adminAddons.tripState, { tripId });
    expect(state).toMatchObject({ mode: "advanced", published: null, currentVersion: 1 });
    await admin.as.mutation(api.adminAddons.addToTrip, { tripId, addonId: "checklist" });
    await admin.as.mutation(api.adminAddons.publish, { tripId });
    expect((await admin.as.query(api.adminAddons.tripState, { tripId }))!.mode).toBe("addons");
    // Rolling back to the hand-made version is advanced again
    await admin.as.mutation(api.adminAddons.rollback, { tripId, version: 1 });
    expect((await admin.as.query(api.adminAddons.tripState, { tripId }))!.mode).toBe("advanced");
  });

  it("rejects invalid input: unknown add-on, too many tabs, unknown route", async () => {
    const { admin, tripId } = await setup();
    expect(await code(admin.as.mutation(api.adminAddons.addToTrip, { tripId, addonId: "nope" }))).toBe("not_found");
    const crowded = addAddon(addAddon(defaultAddonsState(), "route"), "games");
    crowded.builtins.find((entry) => entry.id === "guide")!.where = "tab";
    await admin.as.mutation(api.adminAddons.saveDraft, { tripId, state: crowded });
    expect(await code(admin.as.mutation(api.adminAddons.publish, { tripId }))).toBe("invalid");
    const badRoute = addAddon(defaultAddonsState(), "route");
    badRoute.addons[0].config.routePack = "zzzz";
    await admin.as.mutation(api.adminAddons.saveDraft, { tripId, state: badRoute });
    expect(await code(admin.as.mutation(api.adminAddons.publish, { tripId }))).toBe("invalid");
  });

  it("catalog: add-ons with live usage, built-ins, requests", async () => {
    const { admin, tripId } = await setup();
    await admin.as.mutation(api.adminAddons.addToTrip, { tripId, addonId: "checklist" });
    await admin.as.mutation(api.adminAddons.publish, { tripId });
    const requestId = await admin.as.mutation(api.adminAddons.addRequest, { name: "Live chat", description: "Group chat with the guide" });
    const catalog = await admin.as.query(api.adminAddons.catalog, {});
    expect(catalog.addons.find((addon) => addon.id === "checklist")!.trips.map((trip) => trip.id)).toEqual([tripId]);
    expect(catalog.addons.find((addon) => addon.id === "route")!.trips).toEqual([]);
    expect(catalog.builtins).toHaveLength(8);
    expect(catalog.requests).toMatchObject([{ name: "Live chat", status: "requested" }]);
    await admin.as.mutation(api.adminAddons.updateRequest, { requestId, status: "planned" });
    await admin.as.mutation(api.adminAddons.updateRequest, { requestId, remove: true });
    expect((await admin.as.query(api.adminAddons.catalog, {})).requests).toEqual([]);
  });
});

describe("migration: hand-made route layouts → the route add-on", () => {
  /** Shaped like the live route trip: an open-ended trip whose layout was published from the "Israel Trail v1" template. */
  async function routeFixture() {
    const base = await setup();
    const { t, admin, tripId } = base;
    await t.run((ctx) => ctx.db.patch(tripId, { openEnded: true, routePack: DEFAULT_PACK_ID }));
    await publishByHand(admin, tripId, EXPEDITION_TEMPLATE);
    return base;
  }

  it("dry run reports and changes nothing; apply keeps the same app; a second run does nothing", async () => {
    const { t, admin, owner, tripId } = await routeFixture();
    const before = await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 });

    const dry = await t.mutation(internal.adminAddons.migrateRouteTrips, {});
    expect(dry.dryRun).toBe(true);
    expect(dry.trips).toMatchObject([{ tripId, identical: true, differences: [] }]);
    expect(dry.trips[0].action).toMatch(/^would convert/);
    expect((await admin.as.query(api.adminAddons.tripState, { tripId }))!.mode).toBe("advanced");
    expect(await t.run((ctx) => ctx.db.query("tripAddons").collect())).toEqual([]);

    const applied = await t.mutation(internal.adminAddons.migrateRouteTrips, { dryRun: false });
    expect(applied.trips).toMatchObject([{ tripId, identical: true, action: "convert: same layout, remembered as add-ons" }]);
    const after = await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 });
    expect(after!.version).toBe(2);
    expect(canonicalJson(after!.spec)).toBe(canonicalJson(before!.spec));
    const state = await admin.as.query(api.adminAddons.tripState, { tripId });
    expect(state!.mode).toBe("addons");
    expect(state!.published!.addons).toMatchObject([{ id: "route", enabled: true, config: { routePack: DEFAULT_PACK_ID } }]);
    // The draft equals what's live: nothing to publish
    expect(canonicalJson(state!.draft)).toBe(canonicalJson(state!.published));
    // The trail keeps working (trail data is accepted only for trips with route blocks)
    await owner.as.mutation(api.trail.markWalk, { tripId, segment: 1, fromKm: 0, toKm: 5, scope: "group" });

    const again = await t.mutation(internal.adminAddons.migrateRouteTrips, { dryRun: false });
    expect(again.trips).toMatchObject([{ tripId, action: "skipped: already on add-ons" }]);
    expect((await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 }))!.version).toBe(2);
  });

  it("an older template version (progress opened only from the Now card) converts identically too", async () => {
    const { t, admin, owner, tripId } = await setup();
    const older = clone(EXPEDITION_TEMPLATE);
    older.moreMenu = older.moreMenu!.map((section) => ({ ...section, rows: section.rows.filter((row) => row.id !== "progress") }));
    await publishByHand(admin, tripId, older);
    const before = await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 });
    const applied = await t.mutation(internal.adminAddons.migrateRouteTrips, { dryRun: false });
    expect(applied.trips[0]).toMatchObject({ identical: true, differences: [] });
    const after = await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 });
    expect(canonicalJson(after!.spec)).toBe(canonicalJson(before!.spec));
    const route = (await admin.as.query(api.adminAddons.tripState, { tripId }))!.published!.addons[0];
    expect(route.placements.find((p) => p.surface === "progress")!.where).toBe("now");
  });

  it("a layout the add-on can't reproduce keeps its advanced layout (draft only) unless forced", async () => {
    const { t, admin, owner, tripId } = await setup();
    const spec = clone(EXPEDITION_TEMPLATE);
    spec.screens.find((screen) => screen.id === "home")!.blocks.push({ id: "extra", type: "richText", config: { body: { en: "Hello" } } });
    await publishByHand(admin, tripId, spec);
    const applied = await t.mutation(internal.adminAddons.migrateRouteTrips, { dryRun: false });
    expect(applied.trips[0]).toMatchObject({ identical: false });
    expect(applied.trips[0].differences.join()).toMatch(/block removed: richText "extra"/);
    const state = await admin.as.query(api.adminAddons.tripState, { tripId });
    expect(state!.mode).toBe("advanced");
    expect(state!.draft.addons.map((entry) => entry.id)).toEqual(["route"]);
    expect((await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 }))!.version).toBe(1);

    const forced = await t.mutation(internal.adminAddons.migrateRouteTrips, { dryRun: false, force: true });
    expect(forced.trips[0].action).toMatch(/publish the add-on layout/);
    expect((await admin.as.query(api.adminAddons.tripState, { tripId }))!.mode).toBe("addons");
  });

  it("leaves trips without route blocks alone", async () => {
    const { t, admin, tripId } = await setup();
    await publishByHand(admin, tripId, DEFAULT_LAYOUT);
    expect((await t.mutation(internal.adminAddons.migrateRouteTrips, { dryRun: false })).trips).toEqual([]);
    expect(normalizeState((await admin.as.query(api.adminAddons.tripState, { tripId }))!.draft)).toEqual(defaultAddonsState());
  });
});
