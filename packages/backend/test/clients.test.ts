import { addAddon, canonicalJson, defaultAddonsState } from "@together/shared/addons/index";
import { readSpec, validateLayout } from "@together/shared/layout/index";
import { describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { EXPEDITION_TEMPLATE } from "../convex/routePacks/templates";
import { makeTest, tripInput, userClient } from "./setup";

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (error: { data?: { code?: string } }) => error.data?.code ?? String(error)
  );
const clone = <V>(value: V): V => JSON.parse(JSON.stringify(value)) as V;

async function fixture() {
  const t = makeTest();
  const admin = await userClient(t, { name: "Platform" });
  await t.run((ctx) => ctx.db.patch(admin.userId, { email: "owner@example.com" }));
  await t.mutation(internal.admin.grantAdmin, { email: "owner@example.com" });
  const owner = await userClient(t, { name: "Omer" });
  const ownerEmail = await t.run(async (ctx) => (await ctx.db.get(owner.userId))!.email!);
  const sicily = await owner.as.mutation(api.trips.create, { input: tripInput() });
  return { t, admin, owner, ownerEmail, sicily };
}

describe("clients", () => {
  it("only platform admins", async () => {
    const { owner, sicily } = await fixture();
    expect(await code(owner.as.query(api.adminClients.list, {}))).toBe("forbidden");
    expect(await code(owner.as.mutation(api.adminClients.create, { name: "X" }))).toBe("forbidden");
    expect(await code(owner.as.mutation(api.adminClients.assignTrip, { tripId: sicily, clientId: null }))).toBe("forbidden");
  });

  it("creates a client, a setup, and a trip for it (ongoing, families copied) with the setup published", async () => {
    const { t, admin, owner, ownerEmail, sicily } = await fixture();
    const clientId = await admin.as.mutation(api.adminClients.create, { name: "Sicily families", contact: "omer tal" });
    const setup = addAddon(defaultAddonsState(), "route");
    await admin.as.mutation(api.adminClients.saveSetup, { clientId, setup });
    await admin.as.mutation(api.adminClients.update, { clientId, setupName: "Families on the trail" });
    expect(await code(admin.as.mutation(api.adminClients.createTrip, { clientId, ownerEmail: "nobody@example.com", name: "Trail" }))).toBe("not_found");
    expect(await code(admin.as.mutation(api.adminClients.createTrip, { clientId, ownerEmail, name: "Trail", startDate: "2099-01-01" }))).toBe("invalid");

    const { tripId, families, version } = await admin.as.mutation(api.adminClients.createTrip, { clientId, ownerEmail, name: "Trail", copyFamiliesFrom: sicily });
    expect(version).toBe(1);
    expect(families.copied).toHaveLength(2);
    const trip = await t.run((ctx) => ctx.db.get(tripId));
    expect(trip).toMatchObject({ clientId, openEnded: true, ownerId: owner.userId, name: "Trail" });
    const live = await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 });
    const template = validateLayout(clone(EXPEDITION_TEMPLATE));
    expect(canonicalJson(live!.spec)).toBe(canonicalJson(readSpec(template.ok ? template.spec : null)));

    const page = await admin.as.query(api.adminClients.get, { clientId });
    expect(page!.trips).toMatchObject([{ id: tripId, setupStatus: "up to date", overrides: [], mode: "addons" }]);
    expect((await admin.as.query(api.adminClients.list, {}))[0]).toMatchObject({ name: "Sicily families", trips: 1, addons: ["route"] });
    // A client with trips can't be removed
    expect(await code(admin.as.mutation(api.adminClients.remove, { clientId }))).toBe("invalid");
  });

  it("a trip with dates and a plain setup stays the standard app", async () => {
    const { t, admin, owner, ownerEmail } = await fixture();
    const clientId = await admin.as.mutation(api.adminClients.create, { name: "Agency" });
    const { tripId, version } = await admin.as.mutation(api.adminClients.createTrip, { clientId, ownerEmail, name: "Rome", startDate: "2099-05-01", endDate: "2099-05-07" });
    expect(version).toBeNull();
    expect(await t.run((ctx) => ctx.db.get(tripId))).toMatchObject({ startDate: "2099-05-01", endDate: "2099-05-07" });
    expect((await t.run((ctx) => ctx.db.get(tripId)))!.openEnded).toBeUndefined();
    expect(await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 })).toBeNull();
  });

  it("apply to all: new setup reaches every trip, each trip keeps its own changes, previews first", async () => {
    const { admin, owner, ownerEmail, sicily } = await fixture();
    const clientId = await admin.as.mutation(api.adminClients.create, { name: "Agency" });
    await admin.as.mutation(api.adminClients.saveSetup, { clientId, setup: addAddon(defaultAddonsState(), "checklist") });
    const a = (await admin.as.mutation(api.adminClients.createTrip, { clientId, ownerEmail, name: "A", startDate: "2099-05-01", endDate: "2099-05-07" })).tripId;
    const b = (await admin.as.mutation(api.adminClients.createTrip, { clientId, ownerEmail, name: "B", startDate: "2099-06-01", endDate: "2099-06-07" })).tripId;
    // Trip A changes its checklist to per person (its own override) and publishes
    const draftA = clone((await admin.as.query(api.adminAddons.tripState, { tripId: a }))!.draft);
    draftA.addons[0].config.scope = "user";
    await admin.as.mutation(api.adminAddons.saveDraft, { tripId: a, state: draftA });
    await admin.as.mutation(api.adminAddons.publish, { tripId: a });
    // An existing trip joins the client (not using the setup yet)
    await admin.as.mutation(api.adminClients.assignTrip, { tripId: sicily, clientId });

    // The client's setup changes: expenses hidden, checklist ticked once per trip
    const setup = clone((await admin.as.query(api.adminClients.get, { clientId }))!.setup);
    setup.builtins.find((entry) => entry.id === "expenses")!.enabled = false;
    setup.addons[0].config.scope = "trip";
    await admin.as.mutation(api.adminClients.saveSetup, { clientId, setup });
    const statuses = (await admin.as.query(api.adminClients.get, { clientId }))!.trips;
    expect(Object.fromEntries(statuses.map((trip) => [trip.name, trip.setupStatus]))).toEqual({ A: "differs", B: "differs", "Sicily summer": "not using setup" });
    expect(statuses.find((trip) => trip.name === "A")!.overrides).toEqual(["Checklist: Ticked → Per person"]);

    const preview = await admin.as.query(api.adminClients.applyPreview, { clientId });
    const byName = Object.fromEntries(preview.map((plan) => [plan.name, plan]));
    expect(byName.A).toMatchObject({ action: "update", kept: ["Checklist: Ticked → Per person"] });
    expect(byName.A.changes).toEqual(["Expenses hidden (data kept)"]);
    expect(byName.B.changes.sort()).toEqual(["Checklist: Ticked → Once for the whole trip", "Expenses hidden (data kept)"].sort());
    expect(byName["Sicily summer"].action).toBe("update");
    // Nothing changed yet
    expect((await owner.as.query(api.layouts.forTrip, { tripId: b, renderer: 2 }))!.spec.features?.expenses).toBe(true);

    const result = await admin.as.mutation(api.adminClients.applyToAll, { clientId });
    expect(result.updated.map((row) => row.name).sort()).toEqual(["A", "B", "Sicily summer"]);
    const scopeOf = async (tripId: typeof a) => {
      const spec = (await owner.as.query(api.layouts.forTrip, { tripId, renderer: 2 }))!.spec;
      expect(spec.features?.expenses).toBe(false);
      return spec.screens.find((screen) => screen.id === "checklist")!.blocks[0].config!.scope;
    };
    expect(await scopeOf(a)).toBe("user");
    expect(await scopeOf(b)).toBe("trip");
    expect(await scopeOf(sicily)).toBe("trip");
    const after = (await admin.as.query(api.adminClients.get, { clientId }))!.trips;
    expect(after.every((trip) => trip.setupStatus === "up to date")).toBe(true);
    expect(after.find((trip) => trip.name === "A")!.version).toBe(3);

    // Applying again changes nothing
    const again = await admin.as.mutation(api.adminClients.applyToAll, { clientId });
    expect(again.updated).toEqual([]);
    expect(again.marked).toHaveLength(3);
  });

  it("skips trips on an advanced layout", async () => {
    const { admin, ownerEmail } = await fixture();
    const clientId = await admin.as.mutation(api.adminClients.create, { name: "Agency" });
    const { tripId } = await admin.as.mutation(api.adminClients.createTrip, { clientId, ownerEmail, name: "A", startDate: "2099-05-01", endDate: "2099-05-07" });
    const { layoutId } = await admin.as.mutation(api.adminLayouts.saveTripDraft, { tripId, spec: clone(EXPEDITION_TEMPLATE) });
    await admin.as.mutation(api.adminLayouts.publish, { layoutId, note: "" });
    await admin.as.mutation(api.adminClients.saveSetup, { clientId, setup: addAddon(defaultAddonsState(), "checklist") });
    const preview = await admin.as.query(api.adminClients.applyPreview, { clientId });
    expect(preview[0]).toMatchObject({ action: "skip" });
    expect((await admin.as.mutation(api.adminClients.applyToAll, { clientId })).skipped).toHaveLength(1);
  });
});
