import {
  ADDONS,
  type AddonsState,
  addAddon,
  BUILTIN_PARTS,
  canonicalJson,
  compileLayout,
  defaultAddonsState,
  inferStateFromSpec,
  normalizeState,
  stateChanges,
} from "@together/shared/addons/index";
import { diffSummary, hasTrailBlocks, type LayoutSpec, readSpec, validateLayout } from "@together/shared/layout/index";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type QueryCtx } from "./_generated/server";
import { versionsOf } from "./adminLayouts";
import { addonContext, compileOrFail, isDefaultState, publishTripAddons, saveTripDraft, tripAddonInfo } from "./lib/addons";
import { fail } from "./lib/authz";
import { audit } from "./lib/admin";
import { adminMutation, adminQuery } from "./lib/functions";
import { appendLayoutVersion, tripLayoutRow, versionOf } from "./lib/layouts";

/**
 * Admin panel — Add-ons: the catalog, a trip's add-on draft (edit → publish as a layout version → roll back), the
 * "requested" add-ons list, and the one-off migration of hand-made route-expedition layouts into add-on state.
 * Every write is audited. The compiler and manifests live in @together/shared/addons.
 */

async function loadTrip(ctx: QueryCtx, tripId: Id<"trips">) {
  const trip = await ctx.db.get(tripId);
  if (!trip) fail("not_found");
  return trip;
}

/** How many trips use each add-on live (published), and which. */
async function usage(ctx: QueryCtx) {
  const layouts = await ctx.db.query("layouts").withIndex("by_kind", (q) => q.eq("kind", "trip")).take(2000);
  const counts = new Map<string, { id: Id<"trips">; name: string }[]>();
  for (const layout of layouts) {
    if (!layout.tripId || layout.currentVersion === undefined) continue;
    const trip = await ctx.db.get(layout.tripId);
    if (!trip || trip.layoutId !== layout._id) continue;
    const version = await versionOf(ctx, layout._id, layout.currentVersion);
    if (version?.addons === undefined) continue;
    for (const entry of normalizeState(version.addons).addons) {
      if (!entry.enabled) continue;
      counts.set(entry.id, [...(counts.get(entry.id) ?? []), { id: trip._id, name: trip.name }]);
    }
  }
  return counts;
}

// ─── reads ─────────────────────────────────────────────────────────

/** The catalog page: every add-on (from code) with its live usage, the built-in parts and the requested ones. */
export const catalog = adminQuery({
  args: {},
  handler: async (ctx) => {
    const used = await usage(ctx);
    const requests = await ctx.db.query("addonRequests").withIndex("by_created").order("desc").take(200);
    const clientNames = new Map<string, string>();
    for (const request of requests) if (request.clientId && !clientNames.has(request.clientId)) clientNames.set(request.clientId, (await ctx.db.get(request.clientId))?.name ?? "?");
    return {
      addons: ADDONS.map((manifest) => ({
        id: manifest.id,
        name: manifest.name,
        icon: manifest.icon,
        status: manifest.status,
        version: manifest.version,
        description: manifest.description,
        adds: manifest.adds,
        renderer: manifest.renderer,
        settings: manifest.settings.filter((field) => field.kind !== "soon").map((field) => field.label),
        soon: manifest.settings.filter((field) => field.kind === "soon").map((field) => field.label),
        trips: used.get(manifest.id) ?? [],
      })),
      builtins: BUILTIN_PARTS.map((part) => ({ id: part.id, name: part.name, icon: part.icon, description: part.description, canBeTab: Boolean(part.tab) })),
      requests: requests.map((request) => ({
        id: request._id,
        name: request.name,
        description: request.description ?? "",
        status: request.status,
        clientId: request.clientId ?? null,
        clientName: request.clientId ? (clientNames.get(request.clientId) ?? "?") : null,
        createdAt: request.createdAt,
      })),
    };
  },
});

/** Everything the trip page's Add-ons and Versions tabs need. */
export const tripState = adminQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const trip = await ctx.db.get(tripId);
    if (!trip) return null;
    const info = await tripAddonInfo(ctx, trip);
    const client = trip.clientId ? await ctx.db.get(trip.clientId) : null;
    return {
      trip: { id: trip._id, name: trip.name, cover: trip.coverImage, status: trip.status, openEnded: Boolean(trip.openEnded) },
      client: client ? { id: client._id, name: client.name, setupName: client.setupName ?? "" } : null,
      mode: info.mode,
      currentVersion: info.current?.version ?? null,
      draft: info.draft,
      draftUpdatedAt: info.row?.draftUpdatedAt ?? null,
      published: info.published,
      /** The live spec (for "advanced": what publishing add-ons would replace) */
      currentSpec: info.currentSpec,
      baseSetup: info.row?.baseSetup ? normalizeState(info.row.baseSetup) : null,
      context: addonContext(),
      versions: info.layout ? await versionsOf(ctx, info.layout._id) : [],
    };
  },
});

// ─── trip edits ────────────────────────────────────────────────────

/** Saves the trip's add-on draft (members see nothing until Publish). */
export const saveDraft = adminMutation({
  args: { tripId: v.id("trips"), state: v.any() },
  handler: async (ctx, { tripId, state }) => {
    const trip = await loadTrip(ctx, tripId);
    const before = (await tripAddonInfo(ctx, trip)).draft;
    const next = normalizeState(state);
    const changes = stateChanges(before, next);
    await saveTripDraft(ctx, tripId, next, ctx.admin._id);
    if (changes.length) await audit(ctx, "addons.draft", tripId, `${trip.name}: ${changes.join("; ")}`);
    return { savedAt: Date.now() };
  },
});

/** Adds an add-on to the trip's draft (catalog "Add to trip…"); publish from the trip's Add-ons tab. */
export const addToTrip = adminMutation({
  args: { tripId: v.id("trips"), addonId: v.string() },
  handler: async (ctx, { tripId, addonId }) => {
    if (!ADDONS.some((manifest) => manifest.id === addonId)) fail("not_found", "addon");
    const trip = await loadTrip(ctx, tripId);
    const info = await tripAddonInfo(ctx, trip);
    const next = addAddon(info.draft, addonId);
    await saveTripDraft(ctx, tripId, next, ctx.admin._id);
    await audit(ctx, "addons.add", tripId, `${trip.name}: ${stateChanges(info.draft, next).join("; ") || "already there"}`);
    return { changes: stateChanges(info.published ?? defaultAddonsState(), next) };
  },
});

/** Back to what's live. */
export const discardDraft = adminMutation({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const trip = await loadTrip(ctx, tripId);
    const info = await tripAddonInfo(ctx, trip);
    const live = info.published ?? (info.currentSpec ? inferStateFromSpec(info.currentSpec, trip.routePack) : null) ?? defaultAddonsState();
    await saveTripDraft(ctx, tripId, live, ctx.admin._id);
    await audit(ctx, "addons.discard", tripId, trip.name);
  },
});

/** Compiles the draft into a new layout version, live on members' phones right away. */
export const publish = adminMutation({
  args: { tripId: v.id("trips"), note: v.optional(v.string()) },
  handler: async (ctx, { tripId, note }) => {
    const trip = await loadTrip(ctx, tripId);
    const info = await tripAddonInfo(ctx, trip);
    if (info.mode === "default" && isDefaultState(info.draft)) fail("invalid", "nothing to publish: this is the default app");
    if (info.mode === "addons" && info.published && canonicalJson(info.published) === canonicalJson(info.draft)) fail("invalid", "nothing to publish");
    const changes = info.published ? stateChanges(info.published, info.draft) : ["replaces the advanced layout"];
    const version = await publishTripAddons(ctx, trip, info.draft, note?.trim() || `add-ons: ${changes.join("; ")}`.slice(0, 300), ctx.admin._id);
    await audit(ctx, "addons.publish", tripId, `${trip.name} v${version}: ${changes.join("; ")}`);
    return { version };
  },
});

/** Points the trip back at an older version; an add-on version also becomes the draft again. */
export const rollback = adminMutation({
  args: { tripId: v.id("trips"), version: v.number() },
  handler: async (ctx, { tripId, version }) => {
    const trip = await loadTrip(ctx, tripId);
    const layout = await tripLayoutRow(ctx, tripId);
    if (!layout) fail("not_found", "layout");
    const row = await versionOf(ctx, layout._id, version);
    if (!row) fail("not_found", "version");
    await ctx.db.patch(layout._id, { currentVersion: version, draft: undefined, draftUpdatedAt: undefined, updatedAt: Date.now() });
    await ctx.db.patch(tripId, { layoutId: layout._id });
    if (row.addons !== undefined) await saveTripDraft(ctx, tripId, normalizeState(row.addons), ctx.admin._id);
    await audit(ctx, "addons.rollback", tripId, `${trip.name}: v${layout.currentVersion ?? "-"} → v${version}${row.addons !== undefined ? " (add-ons)" : " (advanced)"}`);
  },
});

// ─── requested add-ons ─────────────────────────────────────────────

export const addRequest = adminMutation({
  args: { name: v.string(), description: v.optional(v.string()), clientId: v.optional(v.id("clients")) },
  handler: async (ctx, { name, description, clientId }) => {
    const clean = name.trim().slice(0, 80);
    if (!clean) fail("invalid", "name");
    if (clientId && !(await ctx.db.get(clientId))) fail("not_found", "client");
    const now = Date.now();
    const id = await ctx.db.insert("addonRequests", {
      name: clean,
      ...(description?.trim() ? { description: description.trim().slice(0, 500) } : {}),
      ...(clientId ? { clientId } : {}),
      status: "requested",
      createdBy: ctx.admin._id,
      createdAt: now,
      updatedAt: now,
    });
    await audit(ctx, "addons.request", id, clean);
    return id;
  },
});

export const updateRequest = adminMutation({
  args: { requestId: v.id("addonRequests"), status: v.optional(v.union(v.literal("requested"), v.literal("planned"), v.literal("declined"))), remove: v.optional(v.boolean()) },
  handler: async (ctx, { requestId, status, remove }) => {
    const request = await ctx.db.get(requestId);
    if (!request) fail("not_found");
    if (remove) {
      await ctx.db.delete(requestId);
      await audit(ctx, "addons.requestRemove", requestId, request.name);
      return;
    }
    if (status) await ctx.db.patch(requestId, { status, updatedAt: Date.now() });
    await audit(ctx, "addons.requestUpdate", requestId, `${request.name}: ${status ?? request.status}`);
  },
});

// ─── migration ─────────────────────────────────────────────────────

/**
 * One-off, idempotent: trips whose live layout was hand-made and uses route blocks become "a trip with the Route
 * expedition add-on". When the add-on compiles to exactly the live layout, a new version with the same layout is
 * published that remembers its add-on state (members see no change). When it differs, only the draft is set (the
 * trip stays on its advanced layout) unless `force`. Trips already on add-ons are skipped.
 *
 * Dry run (default): `npx convex run adminAddons:migrateRouteTrips '{}'` — apply: `'{"dryRun":false}'` (add `--prod` on production).
 */
export const migrateRouteTrips = internalMutation({
  args: { dryRun: v.optional(v.boolean()), force: v.optional(v.boolean()) },
  handler: async (ctx, { dryRun = true, force = false }) => {
    const layouts = await ctx.db.query("layouts").withIndex("by_kind", (q) => q.eq("kind", "trip")).take(2000);
    const report: { tripId: Id<"trips">; name: string; version: number; identical: boolean; differences: string[]; action: string }[] = [];
    for (const layout of layouts) {
      if (!layout.tripId || layout.currentVersion === undefined) continue;
      const trip = await ctx.db.get(layout.tripId);
      if (!trip || trip.layoutId !== layout._id) continue;
      const current = await versionOf(ctx, layout._id, layout.currentVersion);
      const spec = current ? readSpec(current.spec) : null;
      if (!current || !spec || !hasTrailBlocks(spec)) continue;
      if (current.addons !== undefined) {
        report.push({ tripId: trip._id, name: trip.name, version: current.version, identical: true, differences: [], action: "skipped: already on add-ons" });
        continue;
      }
      const state = inferStateFromSpec(spec, trip.routePack) as AddonsState;
      const compiled = compileLayout(state, addonContext());
      const valid = validateLayout(JSON.parse(JSON.stringify(compiled.spec)));
      // Compared as the app reads them (readSpec), with keys sorted (stored documents don't keep key order)
      const asRead = (value: unknown) => JSON.parse(canonicalJson(readSpec(JSON.parse(JSON.stringify(value))))) as LayoutSpec;
      const identical = compiled.issues.length === 0 && valid.ok && canonicalJson(asRead(valid.spec)) === canonicalJson(asRead(current.spec));
      const differences = identical ? [] : [...compiled.issues, ...(valid.ok ? diffSummary(asRead(current.spec), asRead(valid.spec)) : valid.issues.map((issue) => `${issue.path}: ${issue.message}`))];
      let action = identical ? "convert: same layout, remembered as add-ons" : force ? "convert: publish the add-on layout (differs)" : "draft only: the add-on layout differs (trip keeps its advanced layout)";
      if (!dryRun) {
        const actor = current.createdBy;
        if (identical) {
          // The live spec itself (not the recompiled copy) so members' apps get byte-for-byte what they had
          await appendLayoutVersion(ctx, layout, current.spec, "converted to add-ons (same app)", actor, state);
          await saveTripDraft(ctx, trip._id, state, actor);
        } else if (force) {
          compileOrFail(state);
          await publishTripAddons(ctx, trip, state, "converted to add-ons", actor);
        } else await saveTripDraft(ctx, trip._id, state, actor);
        await ctx.db.insert("adminAudit", { adminId: actor, action: "addons.migrate", target: trip._id, detail: `${trip.name}: ${action}`.slice(0, 500), createdAt: Date.now() });
      } else action = `would ${action}`;
      report.push({ tripId: trip._id, name: trip.name, version: current.version, identical, differences, action });
    }
    return { dryRun, trips: report };
  },
});
