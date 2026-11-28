import { type AnyBlock, type LayoutSpec, readSpec } from "@together/shared/layout/index";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** The published layout of a trip (what members see), or null for the default app. */
export async function publishedLayout(
  ctx: QueryCtx,
  trip: Doc<"trips">
): Promise<{ layout: Doc<"layouts">; version: Doc<"layoutVersions">; spec: LayoutSpec } | null> {
  if (!trip.layoutId) return null;
  const layout = await ctx.db.get(trip.layoutId);
  if (!layout || layout.currentVersion === undefined) return null;
  const version = await versionOf(ctx, layout._id, layout.currentVersion);
  const spec = version ? readSpec(version.spec) : null;
  return version && spec ? { layout, version, spec } : null;
}

export async function versionOf(ctx: QueryCtx, layoutId: Id<"layouts">, version: number) {
  return ctx.db
    .query("layoutVersions")
    .withIndex("by_layout", (q) => q.eq("layoutId", layoutId).eq("version", version))
    .unique();
}

/** The trip's own layout row (kind "trip"), if it has one. */
export async function tripLayoutRow(ctx: QueryCtx, tripId: Id<"trips">) {
  return ctx.db
    .query("layouts")
    .withIndex("by_trip", (q) => q.eq("tripId", tripId))
    .first();
}

/** The trip's layout row, created on first use (named after the trip). */
export async function ensureTripLayoutRow(ctx: MutationCtx, trip: Doc<"trips">, actorId: Id<"users">): Promise<Doc<"layouts">> {
  const existing = await tripLayoutRow(ctx, trip._id);
  if (existing) return existing;
  const now = Date.now();
  const id = await ctx.db.insert("layouts", { kind: "trip", name: trip.name, tripId: trip._id, latestVersion: 0, createdBy: actorId, createdAt: now, updatedAt: now });
  return (await ctx.db.get(id))!;
}

/**
 * Appends an immutable version from `spec` and makes it current (for a trip layout: attaches it, live on members'
 * phones). `addons` = the add-on state the spec was compiled from (absent for hand-made layouts).
 */
export async function appendLayoutVersion(ctx: MutationCtx, layout: Doc<"layouts">, spec: LayoutSpec, note: string, actorId: Id<"users">, addons?: unknown) {
  const version = layout.latestVersion + 1;
  const now = Date.now();
  await ctx.db.insert("layoutVersions", {
    layoutId: layout._id,
    version,
    spec,
    note: note.trim().slice(0, 300),
    minClientVersion: spec.minClientVersion,
    ...(addons !== undefined ? { addons } : {}),
    createdBy: actorId,
    createdAt: now,
  });
  await ctx.db.patch(layout._id, { currentVersion: version, latestVersion: version, draft: undefined, draftUpdatedAt: undefined, updatedAt: now });
  if (layout.kind === "trip" && layout.tripId) await ctx.db.patch(layout.tripId, { layoutId: layout._id });
  return version;
}

export function findBlock(spec: LayoutSpec, blockId: string): AnyBlock | null {
  for (const screen of spec.screens) for (const block of screen.blocks) if (block.id === blockId) return block;
  return null;
}
