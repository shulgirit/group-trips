import { diffSummary, type LayoutSpec, readSpec, validateLayout } from "@together/shared/layout/index";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { clearBlockData } from "./layouts";
import { fail } from "./lib/authz";
import { audit } from "./lib/admin";
import { adminMutation, adminQuery } from "./lib/functions";
import { versionOf } from "./lib/layouts";
import { STARTER_TEMPLATES } from "./routePacks/templates";

/**
 * Admin panel — Trip Layouts: each trip's own layout (draft → publish → immutable versions → rollback) and the
 * reusable templates. Publishing touches only that trip; other trips never change. Every change is audited.
 */

type AdminCtx = MutationCtx & { admin: Doc<"users"> };

/** A spec the shared validator accepts, or a ConvexError listing the first problems. */
function validOrFail(spec: unknown): LayoutSpec {
  const result = validateLayout(spec);
  if (!result.ok) fail("invalid", result.issues.slice(0, 5).map((issue) => `${issue.path || "spec"}: ${issue.message}`).join("; "));
  return result.spec;
}

async function loadLayout(ctx: QueryCtx, layoutId: Id<"layouts">) {
  const layout = await ctx.db.get(layoutId);
  if (!layout) fail("not_found");
  return layout;
}

async function tripLayoutRow(ctx: QueryCtx, tripId: Id<"trips">) {
  return ctx.db
    .query("layouts")
    .withIndex("by_trip", (q) => q.eq("tripId", tripId))
    .first();
}

/** The trip's layout row, created on first use (named after the trip). */
async function ensureTripLayout(ctx: AdminCtx, tripId: Id<"trips">): Promise<Doc<"layouts">> {
  const trip = await ctx.db.get(tripId);
  if (!trip) fail("not_found");
  const existing = await tripLayoutRow(ctx, tripId);
  if (existing) return existing;
  const now = Date.now();
  const id = await ctx.db.insert("layouts", { kind: "trip", name: trip.name, tripId, latestVersion: 0, createdBy: ctx.admin._id, createdAt: now, updatedAt: now });
  return (await ctx.db.get(id))!;
}

async function versionsOf(ctx: QueryCtx, layoutId: Id<"layouts">) {
  const rows = await ctx.db
    .query("layoutVersions")
    .withIndex("by_layout", (q) => q.eq("layoutId", layoutId))
    .order("desc")
    .take(100);
  const names = new Map<string, string>();
  for (const row of rows) if (!names.has(row.createdBy)) names.set(row.createdBy, (await ctx.db.get(row.createdBy))?.name ?? "?");
  return rows.map((row, index) => ({
    version: row.version,
    note: row.note,
    minClientVersion: row.minClientVersion,
    createdAt: row.createdAt,
    createdByName: names.get(row.createdBy) ?? "?",
    changes: diffSummary(readSpec(rows[index + 1]?.spec), readSpec(row.spec)),
  }));
}

async function currentSpec(ctx: QueryCtx, layout: Doc<"layouts">) {
  if (layout.currentVersion === undefined) return null;
  const row = await versionOf(ctx, layout._id, layout.currentVersion);
  return row ? { version: row.version, spec: row.spec as LayoutSpec } : null;
}

/** Appends an immutable version from `spec` and makes it current (and, for a trip layout, attaches it). */
async function publishSpec(ctx: AdminCtx, layout: Doc<"layouts">, spec: LayoutSpec, note: string) {
  const version = layout.latestVersion + 1;
  const now = Date.now();
  await ctx.db.insert("layoutVersions", {
    layoutId: layout._id,
    version,
    spec,
    note: note.trim().slice(0, 300),
    minClientVersion: spec.minClientVersion,
    createdBy: ctx.admin._id,
    createdAt: now,
  });
  await ctx.db.patch(layout._id, { currentVersion: version, latestVersion: version, draft: undefined, draftUpdatedAt: undefined, updatedAt: now });
  if (layout.kind === "trip" && layout.tripId) await ctx.db.patch(layout.tripId, { layoutId: layout._id });
  return version;
}

// ─── reads ─────────────────────────────────────────────────────────

/** Everything the trip page's Layout editor needs. */
export const tripLayout = adminQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const trip = await ctx.db.get(tripId);
    if (!trip) return null;
    const layout = await tripLayoutRow(ctx, tripId);
    const current = layout ? await currentSpec(ctx, layout) : null;

    // Which members' apps can show this layout (presence heartbeat reports the renderer version)
    const seats = await ctx.db.query("memberships").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(500);
    const renderers = await Promise.all(seats.map(async (seat) => (await ctx.db.get(seat.userId))?.layoutRenderer));
    const needed = current?.spec.minClientVersion ?? 1;
    return {
      tripName: trip.name,
      tripCover: trip.coverImage,
      tripStart: trip.startDate,
      layoutId: layout?._id ?? null,
      attached: Boolean(layout && trip.layoutId === layout._id),
      draft: (layout?.draft as LayoutSpec | undefined) ?? null,
      draftUpdatedAt: layout?.draftUpdatedAt ?? null,
      current,
      fromTemplate: layout?.fromTemplate ?? null,
      versions: layout ? await versionsOf(ctx, layout._id) : [],
      clients: {
        members: seats.length,
        withoutLayouts: renderers.filter((renderer) => renderer === undefined || renderer < 1).length,
        older: renderers.filter((renderer) => renderer !== undefined && renderer >= 1 && renderer < needed).length,
      },
    };
  },
});

export const listTemplates = adminQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("layouts")
      .withIndex("by_kind", (q) => q.eq("kind", "template"))
      .order("desc")
      .take(200);
    return Promise.all(
      rows.map(async (row) => {
        const current = await currentSpec(ctx, row);
        return {
          id: row._id,
          name: row.name,
          description: row.description ?? "",
          currentVersion: row.currentVersion ?? null,
          hasDraft: row.draft !== undefined,
          tabs: (current?.spec ?? (row.draft as LayoutSpec | undefined))?.tabs.length ?? 0,
          updatedAt: row.updatedAt,
        };
      })
    );
  },
});

export const template = adminQuery({
  args: { layoutId: v.id("layouts") },
  handler: async (ctx, { layoutId }) => {
    const layout = await ctx.db.get(layoutId);
    if (!layout || layout.kind !== "template") return null;
    return {
      id: layout._id,
      name: layout.name,
      description: layout.description ?? "",
      draft: (layout.draft as LayoutSpec | undefined) ?? null,
      draftUpdatedAt: layout.draftUpdatedAt ?? null,
      current: await currentSpec(ctx, layout),
      versions: await versionsOf(ctx, layout._id),
    };
  },
});

// ─── trip layout edits ─────────────────────────────────────────────

/** Saves the editor's work in progress (validated) for a trip, creating its layout on first save. Members see nothing until Publish. */
export const saveTripDraft = adminMutation({
  args: { tripId: v.id("trips"), spec: v.any() },
  handler: async (ctx, { tripId, spec }) => {
    const valid = validOrFail(spec);
    const layout = await ensureTripLayout(ctx, tripId);
    const now = Date.now();
    await ctx.db.patch(layout._id, { draft: valid, draftUpdatedAt: now, updatedAt: now });
    return { layoutId: layout._id, savedAt: now };
  },
});

/** Draft edits on any layout (template editor); same rules. */
export const saveDraft = adminMutation({
  args: { layoutId: v.id("layouts"), spec: v.any() },
  handler: async (ctx, { layoutId, spec }) => {
    const valid = validOrFail(spec);
    await loadLayout(ctx, layoutId);
    const now = Date.now();
    await ctx.db.patch(layoutId, { draft: valid, draftUpdatedAt: now, updatedAt: now });
    return { savedAt: now };
  },
});

export const discardDraft = adminMutation({
  args: { layoutId: v.id("layouts") },
  handler: async (ctx, { layoutId }) => {
    await loadLayout(ctx, layoutId);
    await ctx.db.patch(layoutId, { draft: undefined, draftUpdatedAt: undefined, updatedAt: Date.now() });
    await audit(ctx, "layout.discardDraft", layoutId);
  },
});

/** Publishes the draft as a new immutable version (for a trip: live on members' phones right away). */
export const publish = adminMutation({
  args: { layoutId: v.id("layouts"), note: v.string() },
  handler: async (ctx, { layoutId, note }) => {
    const layout = await loadLayout(ctx, layoutId);
    if (layout.draft === undefined) fail("invalid", "nothing to publish");
    const spec = validOrFail(layout.draft);
    const version = await publishSpec(ctx, layout, spec, note);
    await audit(ctx, "layout.publish", layout.tripId ?? layoutId, `${layout.kind} "${layout.name}" v${version}${note ? `: ${note}` : ""}`);
    return { version };
  },
});

/** Points the layout back at an older version (versions are never edited or deleted). */
export const rollback = adminMutation({
  args: { layoutId: v.id("layouts"), version: v.number() },
  handler: async (ctx, { layoutId, version }) => {
    const layout = await loadLayout(ctx, layoutId);
    const row = await versionOf(ctx, layoutId, version);
    if (!row) fail("not_found", "version");
    await ctx.db.patch(layoutId, { currentVersion: version, draft: undefined, draftUpdatedAt: undefined, updatedAt: Date.now() });
    if (layout.kind === "trip" && layout.tripId) await ctx.db.patch(layout.tripId, { layoutId });
    await audit(ctx, "layout.rollback", layout.tripId ?? layoutId, `"${layout.name}" v${layout.currentVersion ?? "-"} → v${version}`);
  },
});

/** Starts the trip's draft from a template's published version (optionally publishing at once). */
export const cloneFromTemplate = adminMutation({
  args: { tripId: v.id("trips"), templateId: v.id("layouts"), publish: v.optional(v.boolean()) },
  handler: async (ctx, { tripId, templateId, publish }) => {
    const template = await loadLayout(ctx, templateId);
    if (template.kind !== "template") fail("invalid", "not a template");
    const source = (await currentSpec(ctx, template))?.spec ?? (template.draft as LayoutSpec | undefined);
    if (!source) fail("invalid", "template is empty");
    const spec = validOrFail(source);
    const layout = await ensureTripLayout(ctx, tripId);
    const label = `${template.name}${template.currentVersion ? ` v${template.currentVersion}` : ""}`;
    const now = Date.now();
    await ctx.db.patch(layout._id, { draft: spec, draftUpdatedAt: now, fromTemplate: label, updatedAt: now });
    let version: number | null = null;
    if (publish) version = await publishSpec(ctx, { ...layout, fromTemplate: label }, spec, `from template ${label}`);
    await audit(ctx, "layout.fromTemplate", tripId, `${label}${version ? ` → published v${version}` : " (draft)"}`);
    return { layoutId: layout._id, version };
  },
});

/** The trip goes back to the default app. Its layout, draft and history are kept (Publish or Rollback re-attaches). */
export const detach = adminMutation({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const trip = await ctx.db.get(tripId);
    if (!trip) fail("not_found");
    await ctx.db.patch(tripId, { layoutId: undefined });
    await audit(ctx, "layout.detach", tripId, trip.name);
  },
});

/** Clears everyone's saved progress in one block of a trip (checklist ticks, quiz answers…). */
export const resetBlockData = adminMutation({
  args: { tripId: v.id("trips"), blockId: v.string() },
  handler: async (ctx, { tripId, blockId }) => {
    const removed = await clearBlockData(ctx, tripId, blockId);
    await audit(ctx, "layout.resetBlock", tripId, `${blockId}: ${removed} rows`);
    return { removed };
  },
});

/** Progress counts per block (shown next to Reset in the editor). */
export const blockDataCounts = adminQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const rows = await ctx.db.query("tripBlockData").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(5000);
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.blockId, (counts.get(row.blockId) ?? 0) + 1);
    return [...counts.entries()].map(([blockId, count]) => ({ blockId, count }));
  },
});

// ─── templates ─────────────────────────────────────────────────────

/** A new template from a spec (e.g. "Save as template" from a trip) — published as its v1. */
export const createTemplate = adminMutation({
  args: { name: v.string(), description: v.optional(v.string()), spec: v.any() },
  handler: async (ctx, { name, description, spec }) => {
    const clean = name.trim().slice(0, 80);
    if (!clean) fail("invalid", "name");
    const valid = validOrFail(spec);
    const now = Date.now();
    const id = await ctx.db.insert("layouts", {
      kind: "template",
      name: clean,
      ...(description?.trim() ? { description: description.trim().slice(0, 300) } : {}),
      latestVersion: 0,
      createdBy: ctx.admin._id,
      createdAt: now,
      updatedAt: now,
    });
    const layout = (await ctx.db.get(id))!;
    await publishSpec(ctx, layout, valid, "created");
    await audit(ctx, "layout.createTemplate", id, clean);
    return id;
  },
});

export const updateTemplate = adminMutation({
  args: { layoutId: v.id("layouts"), name: v.optional(v.string()), description: v.optional(v.string()) },
  handler: async (ctx, { layoutId, name, description }) => {
    const layout = await loadLayout(ctx, layoutId);
    if (layout.kind !== "template") fail("invalid", "not a template");
    const patch: Partial<Doc<"layouts">> = { updatedAt: Date.now() };
    if (name !== undefined) {
      if (!name.trim()) fail("invalid", "name");
      patch.name = name.trim().slice(0, 80);
    }
    if (description !== undefined) patch.description = description.trim().slice(0, 300);
    await ctx.db.patch(layoutId, patch);
    await audit(ctx, "layout.updateTemplate", layoutId, patch.name ?? layout.name);
  },
});

/** Deletes a template and its versions. Trips that started from it keep their own copies. */
export const deleteTemplate = adminMutation({
  args: { layoutId: v.id("layouts") },
  handler: async (ctx, { layoutId }) => {
    const layout = await loadLayout(ctx, layoutId);
    if (layout.kind !== "template") fail("invalid", "not a template");
    const versions = await ctx.db.query("layoutVersions").withIndex("by_layout", (q) => q.eq("layoutId", layoutId)).take(1000);
    for (const row of versions) await ctx.db.delete(row._id);
    await ctx.db.delete(layoutId);
    await audit(ctx, "layout.deleteTemplate", layoutId, layout.name);
  },
});

/** The built-in starter templates (name + spec) the "New template" form can start from. */
export const starterTemplates = adminQuery({
  args: {},
  handler: async () => STARTER_TEMPLATES.map(({ name, spec }) => ({ name, spec })),
});
