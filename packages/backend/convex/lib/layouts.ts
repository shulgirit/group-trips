import { type AnyBlock, type LayoutSpec, readSpec } from "@together/shared/layout/index";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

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

export function findBlock(spec: LayoutSpec, blockId: string): AnyBlock | null {
  for (const screen of spec.screens) for (const block of screen.blocks) if (block.id === blockId) return block;
  return null;
}
