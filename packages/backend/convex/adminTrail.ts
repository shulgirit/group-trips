import { type LayoutSpec, validateLayout } from "@together/shared/layout/index";
import { computeProgress, earnedBadges, packTotalKm } from "@together/shared/route/index";
import { randomId } from "@together/shared/trip-doc";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { fail } from "./lib/authz";
import { audit } from "./lib/admin";
import { adminMutation, adminQuery } from "./lib/functions";
import { versionOf } from "./lib/layouts";
import { clearTrail, packOfTrip, routeText, toWalkRows, trailEnabled, tripToday, walksOf } from "./lib/trail";
import { DEFAULT_PACK_ID, getPack, type ServerPack, serverPack } from "./routePacks/index";
import { writeSegmentNote } from "./trail";
import { createInvite } from "./trips";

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

/** Who acts: an admin in the panel, or the dev seed (a user id that only names the creator). */
type ActorCtx = MutationCtx & { admin: Pick<Doc<"users">, "_id"> };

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

/** Placeholder range of an open-ended trip: never shown, wide enough for years of outings. */
export function openEndedRange(today: string) {
  const year = Number(today.slice(0, 4));
  return { startDate: today, endDate: `${year + 5}-12-31` };
}

/**
 * Copies families and their people from one trip to another (not memberships: people join the new trip with its
 * invite links). A family whose name already exists in the target is skipped; colliding keys get fresh ones.
 */
export async function copyFamiliesInto(ctx: MutationCtx, fromTripId: Id<"trips">, toTripId: Id<"trips">) {
  const [source, target] = await Promise.all([
    ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", fromTripId)).collect(),
    ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", toTripId)).collect(),
  ]);
  const usedFamilyKeys = new Set(target.map((family) => family.key));
  const usedMemberKeys = new Set(target.flatMap((family) => family.members.map((member) => member.key)));
  const names = new Set(target.map((family) => family.name.trim().toLowerCase()));
  let order = target.reduce((max, family) => Math.max(max, family.order + 1), 0);
  const copied: string[] = [];
  const skipped: string[] = [];
  for (const family of source) {
    if (names.has(family.name.trim().toLowerCase())) {
      skipped.push(family.name);
      continue;
    }
    if (target.length + copied.length >= 20) fail("limit", "families");
    let key = family.key;
    while (usedFamilyKeys.has(key)) key = `f-${randomId(8)}`;
    usedFamilyKeys.add(key);
    const members = family.members.map((member) => {
      let memberKey = member.key;
      while (usedMemberKeys.has(memberKey)) memberKey = `m-${randomId(8)}`;
      usedMemberKeys.add(memberKey);
      return { ...member, key: memberKey };
    });
    await ctx.db.insert("families", { tripId: toTripId, key, name: family.name, color: family.color, order: order++, members });
    copied.push(family.name);
  }
  return { copied, skipped };
}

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
 * Creates an open-ended expedition trip on the default route, owned by an account (by email), with the route's
 * layout published on it (the template is created if missing) and, optionally, the families of another trip.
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
  const email = ownerEmail.trim().toLowerCase();
  const users = await ctx.db.query("users").take(5000);
  const owner = users.find((user) => user.email?.toLowerCase() === email && !user.guest);
  if (!owner) fail("not_found", "owner");
  const server = defaultServerPack();
  const defaults = server.trip;
  const tripName = (name ?? "").trim().slice(0, 80) || defaults.name;
  const today = tripToday(defaults.timezone);
  const { startDate, endDate } = openEndedRange(today);
  const now = Date.now();
  const place = defaults.place;
  const tripId = await ctx.db.insert("trips", {
    name: tripName,
    emoji: "mountain",
    destination: place,
    stops: [{ id: "trail", ...place, timezone: defaults.timezone, currency: defaults.currency, coverImage: null, startDate, endDate }],
    startDate,
    endDate,
    timezone: defaults.timezone,
    currency: defaults.currency,
    coverImage: null,
    homeBase: null,
    groupKind: "families",
    groupName: tripName,
    ai: { name: defaults.aiName, emoji: "guide", avatar: { kind: "bot", id: "explorer" }, preset: "guide", rules: [], customRules: "" },
    aboutUs: "",
    membersCanDeletePlaces: true,
    status: "active",
    ownerId: owner._id,
    plan: "free",
    openEnded: true,
    routePack: server.pack.id,
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.insert("memberships", { tripId, userId: owner._id, role: "owner", displayName: owner.name, image: owner.image, familyId: null, memberKey: null, guest: false, joinedAt: now });
  let families: { copied: string[]; skipped: string[] } = { copied: [], skipped: [] };
  if (copyFamiliesFrom) families = await copyFamiliesInto(ctx, copyFamiliesFrom, tripId);
  await createInvite(ctx, tripId, owner._id, { role: "member", familyId: null, days: 60, maxUses: 60 });

  // The layout: the template's current version (created from code when missing)
  const template = await ensureTrailTemplate(ctx, server);
  const templateRow = (await ctx.db.get(template.layoutId))!;
  const source = (await versionOf(ctx, template.layoutId, templateRow.currentVersion ?? template.version))?.spec ?? server.template.spec;
  const spec = validOrFail(source);
  const label = `${template.name} v${templateRow.currentVersion ?? template.version}`;
  const layoutId = await ctx.db.insert("layouts", { kind: "trip", name: tripName, tripId, latestVersion: 0, fromTemplate: label, createdBy: ctx.admin._id, createdAt: now, updatedAt: now });
  await publishVersion(ctx, (await ctx.db.get(layoutId))!, spec, `from template ${label}`);
  await ctx.scheduler.runAfter(0, internal.photos.ensureTripCover, { tripId });
  return { tripId, name: tripName, families };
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
