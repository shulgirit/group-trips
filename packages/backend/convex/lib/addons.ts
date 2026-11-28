import { type AddonsState, addonManifest, canonicalJson, compileLayout, defaultAddonsState, inferStateFromSpec, normalizeState } from "@together/shared/addons/index";
import { DEFAULT_LAYOUT, type LayoutSpec, readSpec, validateLayout } from "@together/shared/layout/index";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { packIds, routeAddonContext } from "../routePacks/index";
import { fail } from "./authz";
import { appendLayoutVersion, ensureTripLayoutRow, tripLayoutRow, versionOf } from "./layouts";

/**
 * Add-ons on the server: where a trip's add-on state lives, how a trip's live app relates to it, and publishing
 * (compile → validate → a normal layout version that remembers the state it came from).
 *
 * A trip is in one of three modes:
 * - "default": no layout attached (today's app). Its add-on state is the default one.
 * - "addons": the live layout version was compiled from add-ons (version.addons is set).
 * - "advanced": the live layout was made by hand in the Advanced layout editor (or from a template). The add-on
 *   draft is kept; publishing add-ons replaces the hand-made layout (the admin is warned), and rolling back to an
 *   add-on version re-attaches.
 */

export type AddonMode = "default" | "addons" | "advanced";

export const addonContext = () => routeAddonContext();

export async function tripAddonsRow(ctx: QueryCtx, tripId: Id<"trips">) {
  return ctx.db
    .query("tripAddons")
    .withIndex("by_trip", (q) => q.eq("tripId", tripId))
    .unique();
}

export interface TripAddonInfo {
  mode: AddonMode;
  layout: Doc<"layouts"> | null;
  /** The live version (null = default app) */
  current: Doc<"layoutVersions"> | null;
  currentSpec: LayoutSpec | null;
  /** The add-on state of the live version ("default" mode: the default state; "advanced": null) */
  published: AddonsState | null;
  draft: AddonsState;
  row: Doc<"tripAddons"> | null;
}

export async function tripAddonInfo(ctx: QueryCtx, trip: Doc<"trips">): Promise<TripAddonInfo> {
  const layout = await tripLayoutRow(ctx, trip._id);
  const attached = Boolean(layout && trip.layoutId === layout._id && layout.currentVersion !== undefined);
  const current = attached ? await versionOf(ctx, layout!._id, layout!.currentVersion!) : null;
  const currentSpec = current ? readSpec(current.spec) : null;
  const mode: AddonMode = !current || !currentSpec ? "default" : current.addons !== undefined ? "addons" : "advanced";
  const published = mode === "default" ? defaultAddonsState() : mode === "addons" ? normalizeState(current!.addons) : null;
  const row = await tripAddonsRow(ctx, trip._id);
  // No draft yet: start from what's live (an advanced layout is read as add-ons when it can be)
  const draft = row
    ? normalizeState(row.draft)
    : (published ?? (currentSpec ? inferStateFromSpec(currentSpec, trip.routePack) : null) ?? defaultAddonsState());
  return { mode, layout, current: mode === "default" ? null : current, currentSpec, published, draft, row };
}

/** Compiles and validates a state for publishing, or fails with the first problems. */
export function compileOrFail(state: AddonsState): LayoutSpec {
  const { spec, issues } = compileLayout(state, addonContext());
  if (issues.length) fail("invalid", issues.slice(0, 3).join(" "));
  const result = validateLayout(JSON.parse(JSON.stringify(spec)));
  if (!result.ok) fail("invalid", result.issues.slice(0, 5).map((issue) => `${issue.path || "layout"}: ${issue.message}`).join("; "));
  return result.spec;
}

/** True when the state compiles to today's default app (nothing to publish for a trip without a layout). */
export function isDefaultState(state: AddonsState): boolean {
  return canonicalJson(compileLayout(state, addonContext()).spec) === canonicalJson(DEFAULT_LAYOUT);
}

export async function saveTripDraft(ctx: MutationCtx, tripId: Id<"trips">, state: AddonsState, actorId: Id<"users">, base?: { setup: AddonsState }) {
  const row = await tripAddonsRow(ctx, tripId);
  const now = Date.now();
  const patch = {
    draft: normalizeState(state),
    draftUpdatedAt: now,
    updatedBy: actorId,
    ...(base ? { baseSetup: normalizeState(base.setup), baseSetupAt: now } : {}),
  };
  if (row) await ctx.db.patch(row._id, patch);
  else await ctx.db.insert("tripAddons", { tripId, ...patch });
}

/**
 * Publishes `state` on the trip: a new layout version compiled from it (live on members' phones right away). The
 * route add-on also sets the trip's route pack. Returns the new version number.
 */
export async function publishTripAddons(ctx: MutationCtx, trip: Doc<"trips">, state: AddonsState, note: string, actorId: Id<"users">): Promise<number> {
  const clean = normalizeState(state);
  // Publishing brings every add-on to the version this code has
  for (const entry of clean.addons) entry.version = addonManifest(entry.id)?.version ?? entry.version;
  for (const entry of clean.addons) {
    const pack = entry.config.routePack;
    if (entry.id === "route" && typeof pack === "string" && pack && !packIds().includes(pack)) fail("invalid", `unknown route "${pack}"`);
  }
  const spec = compileOrFail(clean);
  const layout = await ensureTripLayoutRow(ctx, trip, actorId);
  const version = await appendLayoutVersion(ctx, layout, spec, note, actorId, clean);
  const route = clean.addons.find((entry) => entry.id === "route" && entry.enabled);
  const pack = typeof route?.config.routePack === "string" ? route.config.routePack : "";
  if (pack && pack !== (trip.routePack ?? "")) await ctx.db.patch(trip._id, { routePack: pack, updatedAt: Date.now() });
  await saveTripDraft(ctx, trip._id, clean, actorId);
  return version;
}
