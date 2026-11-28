import { type AddonsState, canonicalJson, compileLayout, defaultAddonsState, mergeStates, normalizeState, stateChanges } from "@together/shared/addons/index";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { addonContext, publishTripAddons, saveTripDraft, tripAddonInfo } from "./lib/addons";
import { fail } from "./lib/authz";
import { audit } from "./lib/admin";
import { adminMutation, adminQuery } from "./lib/functions";
import { createTripFor } from "./lib/tripCreate";

/**
 * Admin panel — Clients: the agencies / groups the app is sold to. Each has a starting setup (an add-on state) that
 * new trips start from; "apply to all" brings the client's trips to the current setup while keeping what was changed
 * on a single trip (a three-way merge against the setup the trip last got), publishing a new version per trip.
 */

const text = (value: string | undefined, max: number) => (value ?? "").trim().slice(0, max);

async function loadClient(ctx: QueryCtx, clientId: Id<"clients">) {
  const client = await ctx.db.get(clientId);
  if (!client) fail("not_found");
  return client;
}

async function tripsOf(ctx: QueryCtx, clientId: Id<"clients">) {
  return ctx.db
    .query("trips")
    .withIndex("by_client", (q) => q.eq("clientId", clientId))
    .take(500);
}

type Plan = {
  tripId: Id<"trips">;
  name: string;
  /** update: publish a new version · mark: same app, just record the setup · skip: left alone */
  action: "update" | "mark" | "skip";
  reason: string;
  /** What members will see change (vs. the live version) */
  changes: string[];
  /** The trip's own changes that are kept */
  kept: string[];
  merged: AddonsState | null;
};

/** What "apply to all" does to one trip (pure read; the mutation repeats it). */
async function planFor(ctx: QueryCtx, trip: Doc<"trips">, setup: AddonsState): Promise<Plan> {
  const info = await tripAddonInfo(ctx, trip);
  const base = info.row?.baseSetup ? normalizeState(info.row.baseSetup) : defaultAddonsState();
  const plan = { tripId: trip._id, name: trip.name };
  if (trip.status === "archived") return { ...plan, action: "skip", reason: "archived", changes: [], kept: [], merged: null };
  if (info.mode === "advanced")
    return { ...plan, action: "skip", reason: "runs an advanced layout: publish its add-ons on the trip first", changes: [], kept: [], merged: null };
  const merged = mergeStates(base, info.draft, setup);
  const kept = stateChanges(base, info.draft);
  const issues = compileLayout(merged, addonContext()).issues;
  if (issues.length) return { ...plan, action: "skip", reason: issues.join(" "), changes: [], kept, merged: null };
  const changes = stateChanges(info.published ?? defaultAddonsState(), merged);
  const differs = !info.published || canonicalJson(info.published) !== canonicalJson(merged);
  if (!changes.length || !differs) return { ...plan, action: "mark", reason: "already matches", changes: [], kept, merged };
  return { ...plan, action: "update", reason: "", changes, kept, merged };
}

// ─── reads ─────────────────────────────────────────────────────────

export const list = adminQuery({
  args: {},
  handler: async (ctx) => {
    const clients = await ctx.db.query("clients").withIndex("by_name").take(500);
    return Promise.all(
      clients.map(async (client) => ({
        id: client._id,
        name: client.name,
        contact: client.contact ?? "",
        setupName: client.setupName ?? "",
        addons: normalizeState(client.setup).addons.filter((entry) => entry.enabled).map((entry) => entry.id),
        trips: (await tripsOf(ctx, client._id)).length,
        updatedAt: client.updatedAt,
      }))
    );
  },
});

/** The client page: details, starting setup and each trip's relation to it. */
export const get = adminQuery({
  args: { clientId: v.id("clients") },
  handler: async (ctx, { clientId }) => {
    const client = await ctx.db.get(clientId);
    if (!client) return null;
    const setup = normalizeState(client.setup);
    const trips = await Promise.all(
      (await tripsOf(ctx, clientId)).map(async (trip) => {
        const info = await tripAddonInfo(ctx, trip);
        const base = info.row?.baseSetup ? normalizeState(info.row.baseSetup) : null;
        const status = !base ? "not using setup" : canonicalJson(base) === canonicalJson(setup) ? "up to date" : "differs";
        return {
          id: trip._id,
          name: trip.name,
          status: trip.status,
          openEnded: Boolean(trip.openEnded),
          startDate: trip.startDate,
          endDate: trip.endDate,
          mode: info.mode,
          version: info.current?.version ?? null,
          addons: info.published?.addons.filter((entry) => entry.enabled).map((entry) => entry.id) ?? [],
          setupStatus: status as "not using setup" | "up to date" | "differs",
          /** The trip's own changes against the setup it got */
          overrides: base ? stateChanges(base, info.draft) : [],
        };
      })
    );
    return {
      id: client._id,
      name: client.name,
      contact: client.contact ?? "",
      notes: client.notes ?? "",
      setupName: client.setupName ?? "",
      setup,
      setupUpdatedAt: client.setupUpdatedAt,
      context: addonContext(),
      trips,
    };
  },
});

/** The dialog before "apply to all": per trip, what changes and what is kept. */
export const applyPreview = adminQuery({
  args: { clientId: v.id("clients") },
  handler: async (ctx, { clientId }) => {
    const client = await loadClient(ctx, clientId);
    const setup = normalizeState(client.setup);
    const plans = await Promise.all((await tripsOf(ctx, clientId)).map((trip) => planFor(ctx, trip, setup)));
    return plans.map(({ merged: _merged, ...plan }) => plan);
  },
});

// ─── writes ────────────────────────────────────────────────────────

export const create = adminMutation({
  args: { name: v.string(), contact: v.optional(v.string()), notes: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const name = text(args.name, 80);
    if (!name) fail("invalid", "name");
    const now = Date.now();
    const id = await ctx.db.insert("clients", {
      name,
      ...(text(args.contact, 200) ? { contact: text(args.contact, 200) } : {}),
      ...(text(args.notes, 2000) ? { notes: text(args.notes, 2000) } : {}),
      setup: defaultAddonsState(),
      setupUpdatedAt: now,
      createdBy: ctx.admin._id,
      createdAt: now,
      updatedAt: now,
    });
    await audit(ctx, "client.create", id, name);
    return id;
  },
});

export const update = adminMutation({
  args: { clientId: v.id("clients"), name: v.optional(v.string()), contact: v.optional(v.string()), notes: v.optional(v.string()), setupName: v.optional(v.string()) },
  handler: async (ctx, { clientId, ...args }) => {
    const client = await loadClient(ctx, clientId);
    const patch: Partial<Doc<"clients">> = { updatedAt: Date.now() };
    if (args.name !== undefined) {
      if (!text(args.name, 80)) fail("invalid", "name");
      patch.name = text(args.name, 80);
    }
    if (args.contact !== undefined) patch.contact = text(args.contact, 200);
    if (args.notes !== undefined) patch.notes = text(args.notes, 2000);
    if (args.setupName !== undefined) patch.setupName = text(args.setupName, 80);
    await ctx.db.patch(clientId, patch);
    await audit(ctx, "client.update", clientId, `${patch.name ?? client.name}: ${Object.keys(args).join(", ")}`);
  },
});

/** Saves the starting setup (trips change only with "apply to all" or when created). */
export const saveSetup = adminMutation({
  args: { clientId: v.id("clients"), setup: v.any() },
  handler: async (ctx, { clientId, setup }) => {
    const client = await loadClient(ctx, clientId);
    const next = normalizeState(setup);
    const issues = compileLayout(next, addonContext()).issues;
    if (issues.length) fail("invalid", issues.join(" "));
    const changes = stateChanges(normalizeState(client.setup), next);
    const now = Date.now();
    await ctx.db.patch(clientId, { setup: next, setupUpdatedAt: now, updatedAt: now });
    await audit(ctx, "client.setup", clientId, `${client.name}: ${changes.join("; ") || "no changes"}`);
    return { savedAt: now };
  },
});

export const remove = adminMutation({
  args: { clientId: v.id("clients") },
  handler: async (ctx, { clientId }) => {
    const client = await loadClient(ctx, clientId);
    if ((await tripsOf(ctx, clientId)).length) fail("invalid", "the client still has trips: move them first");
    await ctx.db.delete(clientId);
    await audit(ctx, "client.remove", clientId, client.name);
  },
});

/** Links an existing trip to a client (or unlinks it). The trip's app doesn't change. */
export const assignTrip = adminMutation({
  args: { tripId: v.id("trips"), clientId: v.union(v.id("clients"), v.null()) },
  handler: async (ctx, { tripId, clientId }) => {
    const trip = await ctx.db.get(tripId);
    if (!trip) fail("not_found");
    const client = clientId ? await loadClient(ctx, clientId) : null;
    await ctx.db.patch(tripId, { clientId: clientId ?? undefined });
    await audit(ctx, "client.assignTrip", tripId, `${trip.name} → ${client?.name ?? "no client"}`);
  },
});

/**
 * Brings every trip of the client to its current setup, keeping each trip's own changes, and publishes a new version
 * where the app changes. Trips on an advanced layout, archived trips and merges that don't fit are skipped.
 */
export const applyToAll = adminMutation({
  args: { clientId: v.id("clients") },
  handler: async (ctx, { clientId }) => {
    const client = await loadClient(ctx, clientId);
    const setup = normalizeState(client.setup);
    const updated: { tripId: Id<"trips">; name: string; version: number }[] = [];
    const marked: string[] = [];
    const skipped: { name: string; reason: string }[] = [];
    for (const trip of await tripsOf(ctx, clientId)) {
      const plan = await planFor(ctx, trip, setup);
      if (plan.action === "skip" || !plan.merged) {
        skipped.push({ name: trip.name, reason: plan.reason });
        continue;
      }
      await saveTripDraft(ctx, trip._id, plan.merged, ctx.admin._id, { setup });
      if (plan.action === "mark") {
        marked.push(trip.name);
        continue;
      }
      const version = await publishTripAddons(ctx, trip, plan.merged, `client setup "${client.setupName || client.name}"`, ctx.admin._id);
      updated.push({ tripId: trip._id, name: trip.name, version });
      await audit(ctx, "client.applyTrip", trip._id, `${trip.name} v${version}: ${plan.changes.join("; ")}${plan.kept.length ? ` (kept: ${plan.kept.join("; ")})` : ""}`);
    }
    await audit(ctx, "client.applyAll", clientId, `${client.name}: ${updated.length} published, ${marked.length} already matched, ${skipped.length} skipped`);
    return { updated, marked, skipped };
  },
});

/** A new trip for the client, owned by an account (by email), starting from the client's setup. */
export const createTrip = adminMutation({
  args: {
    clientId: v.id("clients"),
    ownerEmail: v.string(),
    name: v.string(),
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    copyFamiliesFrom: v.optional(v.id("trips")),
  },
  handler: async (ctx, { clientId, ownerEmail, name, startDate, endDate, copyFamiliesFrom }) => {
    const client = await loadClient(ctx, clientId);
    if (Boolean(startDate) !== Boolean(endDate)) fail("invalid", "dates");
    const setup = normalizeState(client.setup);
    const result = await createTripFor(ctx, {
      ownerEmail,
      name,
      dates: startDate && endDate ? { startDate, endDate } : null,
      copyFamiliesFrom,
      state: setup,
      clientId,
      baseSetup: setup,
    });
    await audit(
      ctx,
      "client.createTrip",
      result.tripId,
      `${result.name} for ${client.name} (owner ${ownerEmail.trim().toLowerCase()})${result.families.copied.length ? `; families: ${result.families.copied.join(", ")}` : ""}`
    );
    return { tripId: result.tripId, families: result.families, version: result.version };
  },
});
