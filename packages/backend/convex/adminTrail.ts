import { addAddon, defaultAddonsState } from "@together/shared/addons/index";
import { type LayoutSpec, validateLayout } from "@together/shared/layout/index";
import { computeProgress, earnedBadges, packTotalKm } from "@together/shared/route/index";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { fail } from "./lib/authz";
import { audit } from "./lib/admin";
import { adminMutation, adminQuery } from "./lib/functions";
import { versionOf } from "./lib/layouts";
import { clearTrail, packOfTrip, routeText, toWalkRows, trailEnabled, walksOf } from "./lib/trail";
import { type ActorCtx, copyFamiliesInto, createTripFor, openEndedRange } from "./lib/tripCreate";
import { DEFAULT_PACK_ID, getPack, type ServerPack, serverPack } from "./routePacks/index";
import { writeSegmentNote } from "./trail";

/**
 * Admin panel — route expeditions: the route's layout template (created on demand, never by a migration), the
 * helper that creates an open-ended expedition trip for an owner, a trip's trail panel (progress, notes and split
 * points, reset), the route pack itself (the panel's map) and "copy families from another trip". Every change is
 * audited. Route content lives in convex/routePacks.
 */

function defaultServerPack(): ServerPack {
  const server = serverPack(DEFAULT_PACK_ID);
  if (!server) throw new Error("no default route pack");
  return server;
}

function validOrFail(spec: unknown): LayoutSpec {
  const result = validateLayout(JSON.parse(JSON.stringify(spec)));
  if (!result.ok) fail("invalid", result.issues.slice(0, 5).map((issue) => `${issue.path || "spec"}: ${issue.message}`).join("; "));
  return result.spec;
}

/** JSON with sorted keys (stored documents don't keep key order). */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : inner
  );
}

async function trailTemplateRow(ctx: QueryCtx, name: string) {
  const rows = await ctx.db.query("layouts").withIndex("by_kind", (q) => q.eq("kind", "template")).take(500);
  return rows.find((row) => row.name === name) ?? null;
}

/** Publishes `spec` as the next version of `layout` (same rules as adminLayouts.publish). */
async function publishVersion(ctx: ActorCtx, layout: Doc<"layouts">, spec: LayoutSpec, note: string) {
  const version = layout.latestVersion + 1;
  const now = Date.now();
  await ctx.db.insert("layoutVersions", { layoutId: layout._id, version, spec, note, minClientVersion: spec.minClientVersion, createdBy: ctx.admin._id, createdAt: now });
  await ctx.db.patch(layout._id, { currentVersion: version, latestVersion: version, draft: undefined, draftUpdatedAt: undefined, updatedAt: now });
  if (layout.kind === "trip" && layout.tripId) await ctx.db.patch(layout.tripId, { layoutId: layout._id });
  return version;
}

/**
 * Creates the route's layout template from the code's spec, or — when it exists and differs — publishes the code's
 * spec as its next version (older versions stay for rollback). Safe to run on production.
 */
export async function ensureTrailTemplate(ctx: ActorCtx, server: ServerPack = defaultServerPack()): Promise<{ layoutId: Id<"layouts">; name: string; version: number; changed: boolean }> {
  const { name, description } = server.template;
  const spec = validOrFail(server.template.spec);
  const existing = await trailTemplateRow(ctx, name);
  if (existing) {
    const current = existing.currentVersion !== undefined ? await versionOf(ctx, existing._id, existing.currentVersion) : null;
    if (current && canonical(current.spec) === canonical(spec)) return { layoutId: existing._id, name, version: current.version, changed: false };
    const version = await publishVersion(ctx, existing, spec, "route expedition (from code)");
    return { layoutId: existing._id, name, version, changed: true };
  }
  const now = Date.now();
  const layoutId = await ctx.db.insert("layouts", {
    kind: "template",
    name,
    description,
    latestVersion: 0,
    createdBy: ctx.admin._id,
    createdAt: now,
    updatedAt: now,
  });
  const version = await publishVersion(ctx, (await ctx.db.get(layoutId))!, spec, "created");
  return { layoutId, name, version, changed: true };
}

export const createTrailTemplate = adminMutation({
  args: {},
  handler: async (ctx) => {
    const result = await ensureTrailTemplate(ctx);
    if (result.changed) await audit(ctx, "trail.template", result.layoutId, `${result.name} v${result.version}`);
    return result;
  },
});

export { copyFamiliesInto, openEndedRange };

export const copyFamilies = adminMutation({
  args: { fromTripId: v.id("trips"), toTripId: v.id("trips") },
  handler: async (ctx, { fromTripId, toTripId }) => {
    if (fromTripId === toTripId) fail("invalid", "same_trip");
    const [from, to] = await Promise.all([ctx.db.get(fromTripId), ctx.db.get(toTripId)]);
    if (!from || !to) fail("not_found");
    const result = await copyFamiliesInto(ctx, fromTripId, toTripId);
    await audit(ctx, "trail.copyFamilies", toTripId, `from ${from.name} (${fromTripId}): copied ${result.copied.join(", ") || "none"}${result.skipped.length ? `; skipped ${result.skipped.join(", ")}` : ""}`);
    return result;
  },
});

/**
 * Creates an open-ended expedition trip on the default route, owned by an account (by email), with the Route
 * expedition add-on published on it and, optionally, the families of another trip. (The admin panel now does this from
 * a client's page — adminClients.createTrip; this stays for the dev seed and older scripts.)
 */
export const createTrailTrip = adminMutation({
  args: { ownerEmail: v.string(), name: v.optional(v.string()), copyFamiliesFrom: v.optional(v.id("trips")) },
  handler: async (ctx, { ownerEmail, name, copyFamiliesFrom }) => {
    const result = await createTrailTripFor(ctx, ownerEmail, name, copyFamiliesFrom);
    await audit(ctx, "trail.createTrip", result.tripId, `${result.name} for ${ownerEmail.trim().toLowerCase()}${result.families.copied.length ? `; families: ${result.families.copied.join(", ")}` : ""}`);
    return { tripId: result.tripId, families: result.families };
  },
});

export async function createTrailTripFor(ctx: ActorCtx, ownerEmail: string, name?: string, copyFamiliesFrom?: Id<"trips">) {
  const state = addAddon(defaultAddonsState(), "route");
  state.addons[0].config.routePack = DEFAULT_PACK_ID;
  const result = await createTripFor(ctx, { ownerEmail, name, dates: null, copyFamiliesFrom, state });
  return { tripId: result.tripId, name: result.name, families: result.families };
}

/** Turns "no dates" on / off for any trip (the trips list shows progress instead of a countdown). */
export const setOpenEnded = adminMutation({
  args: { tripId: v.id("trips"), openEnded: v.boolean() },
  handler: async (ctx, { tripId, openEnded }) => {
    const trip = await ctx.db.get(tripId);
    if (!trip) fail("not_found");
    await ctx.db.patch(tripId, { openEnded: openEnded || undefined, updatedAt: Date.now() });
    await audit(ctx, "trail.openEnded", tripId, `${trip.name}: ${openEnded ? "on" : "off"}`);
  },
});

// ─── a trip's trail panel ──────────────────────────────────────────

/** The route pack of a trip (whether or not its layout uses it), or the default pack (layout previews). */
export const pack = adminQuery({
  args: { tripId: v.optional(v.id("trips")) },
  handler: async (ctx, { tripId }) => {
    if (!tripId) return getPack(DEFAULT_PACK_ID);
    const trip = await ctx.db.get(tripId);
    return trip ? packOfTrip(trip) : null;
  },
});

export const overview = adminQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const trip = await ctx.db.get(tripId);
    if (!trip) return null;
    const enabled = await trailEnabled(ctx, trip);
    const pack = packOfTrip(trip);
    if (!pack) return null;
    const [walks, outings, notes, families, photos] = await Promise.all([
      walksOf(ctx, tripId),
      ctx.db.query("trailOutings").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(500),
      ctx.db.query("trailSegmentNotes").withIndex("by_trip_segment", (q) => q.eq("tripId", tripId)).take(100),
      ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(100),
      ctx.db.query("trailPhotos").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(2000),
    ]);
    const rows = toWalkRows(walks);
    const group = computeProgress(pack, rows);
    const familyName = new Map(families.map((family) => [family._id as string, family.name]));
    return {
      enabled,
      openEnded: Boolean(trip.openEnded),
      pack: { id: pack.id, version: pack.version },
      totalKm: packTotalKm(pack),
      segmentCount: pack.segments.length,
      group: { doneKm: group.doneKm, percent: group.percent, completeSegments: group.completeSegments, regions: group.regions, segments: group.segments, badges: earnedBadges(pack, group).map((badge) => badge.id) },
      families: families.map((family) => {
        const progress = computeProgress(pack, rows, { familyId: family._id });
        return { id: family._id, name: family.name, doneKm: progress.doneKm, percent: progress.percent, completeSegments: progress.completeSegments };
      }),
      walks: walks
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((walk) => ({ id: walk._id, segment: walk.segment, fromKm: walk.fromKm, toKm: walk.toKm, scope: walk.scope, families: walk.familyIds.map((id) => familyName.get(id) ?? "?"), day: walk.day, byName: walk.byName, outingId: walk.outingId ?? null })),
      outings: outings
        .sort((a, b) => (b.day ?? "").localeCompare(a.day ?? ""))
        .map((outing) => ({ id: outing._id, title: outing.title, route: routeText(pack, outing.parts), status: outing.status, day: outing.day ?? null, families: outing.familyIds.map((id) => familyName.get(id) ?? "?"), createdByName: outing.createdByName })),
      notes: notes.map((note) => ({ segment: note.segment, notes: note.notes, splits: note.splits })),
      photos: photos.length,
    };
  },
});

export const setSegmentNote = adminMutation({
  args: { tripId: v.id("trips"), segment: v.number(), notes: v.string(), splits: v.array(v.number()) },
  handler: async (ctx, { tripId, segment, notes, splits }) => {
    const trip = await ctx.db.get(tripId);
    if (!trip) fail("not_found");
    const pack = packOfTrip(trip);
    if (!pack) fail("not_found", "pack");
    await writeSegmentNote(ctx, pack, tripId, ctx.admin._id, segment, notes, splits);
    await audit(ctx, "trail.segmentNote", tripId, `segment ${segment}: ${splits.length ? `splits ${splits.join(",")}; ` : ""}${notes.slice(0, 200)}`);
  },
});

export const removeWalk = adminMutation({
  args: { walkId: v.id("trailWalks") },
  handler: async (ctx, { walkId }) => {
    const walk = await ctx.db.get(walkId);
    if (!walk) fail("not_found");
    await ctx.db.delete(walkId);
    await audit(ctx, "trail.removeWalk", walk.tripId, `segment ${walk.segment} km ${walk.fromKm}-${walk.toKm} (${walk.scope}, ${walk.day})`);
  },
});

/** Clears a trip's trail progress; with `outings`, its outings (and their events) too; with `photos`, the photos. */
export const resetTrail = adminMutation({
  args: { tripId: v.id("trips"), outings: v.optional(v.boolean()), photos: v.optional(v.boolean()) },
  handler: async (ctx, { tripId, outings, photos }) => {
    if (!(await ctx.db.get(tripId))) fail("not_found");
    const removed = await clearTrail(ctx, tripId, { outings, photos });
    await audit(ctx, "trail.reset", tripId, `${removed} walks${outings ? ", outings" : ""}${photos ? ", photos" : ""}`);
    return { removed };
  },
});
