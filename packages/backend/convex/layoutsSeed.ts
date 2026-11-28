import { validateLayout } from "@together/shared/layout/index";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { createTrailTripFor, ensureTrailTemplate } from "./adminTrail";
import { EXPEDITION_TEMPLATE_NAME, STARTER_TEMPLATES } from "./routePacks/templates";

/** The production deployment (CLAUDE.md); seeds refuse to run there. */
const PRODUCTION_DEPLOYMENT = "tidy-dodo-188";

function devOnly() {
  if ((process.env.CONVEX_CLOUD_URL ?? "").includes(PRODUCTION_DEPLOYMENT)) throw new Error("seeds are for dev deployments only");
}

/** A creator for seeded rows: the user with `email`, else a platform admin, else any account. */
async function seedCreator(ctx: MutationCtx, email?: string): Promise<Id<"users">> {
  const admins = await ctx.db.query("platformAdmins").take(50);
  let creator: Id<"users"> | undefined = admins[0]?.userId;
  if (email) {
    const users = await ctx.db.query("users").collect();
    creator = users.find((user) => user.email?.toLowerCase() === email.toLowerCase())?._id ?? creator;
  }
  // A dev database may have no platform admin yet: any account will do as the (display-only) creator
  creator ??= (await ctx.db.query("users").take(200)).find((user) => !user.guest)?._id;
  if (!creator) throw new Error("no account to own the templates (sign in once on this deployment first)");
  return creator;
}

/**
 * DEV ONLY: adds the starter layout templates (routePacks/templates.ts) as published templates, skipping names that
 * already exist — except the route expedition template, which gets the code's spec as a new version when it changed. `cd packages/backend && npx convex run layoutsSeed:seedTemplates '{"email":"you@…"}'`
 */
export const seedTemplates = internalMutation({
  args: { email: v.optional(v.string()) },
  handler: async (ctx, { email }) => {
    devOnly();
    const creator = await seedCreator(ctx, email);
    const existing = await ctx.db
      .query("layouts")
      .withIndex("by_kind", (q) => q.eq("kind", "template"))
      .collect();
    const created: string[] = [];
    const updated: string[] = [];
    for (const { name, spec } of STARTER_TEMPLATES) {
      if (name === EXPEDITION_TEMPLATE_NAME) {
        const had = existing.some((row) => row.name === name);
        const result = await ensureTrailTemplate({ ...ctx, admin: { _id: creator } });
        if (!had) created.push(name);
        else if (result.changed) updated.push(`${name} v${result.version}`);
        continue;
      }
      if (existing.some((row) => row.name === name)) continue;
      const result = validateLayout(JSON.parse(JSON.stringify(spec)));
      if (!result.ok) throw new Error(`${name}: ${result.issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`);
      const now = Date.now();
      const layoutId = await ctx.db.insert("layouts", { kind: "template", name, latestVersion: 1, currentVersion: 1, createdBy: creator, createdAt: now, updatedAt: now });
      await ctx.db.insert("layoutVersions", { layoutId, version: 1, spec: result.spec, note: "seeded", minClientVersion: result.spec.minClientVersion, createdBy: creator, createdAt: now });
      created.push(name);
    }
    return updated.length ? { created, updated } : { created };
  },
});

/**
 * DEV ONLY: an open-ended route-expedition trip for the account with `email` (its owner), optionally with the families of
 * another trip and a little sample progress. `npx convex run layoutsSeed:seedTrailTrip '{"email":"you@…","copyFamiliesFrom":"<tripId>","sample":true}'`
 */
export const seedTrailTrip = internalMutation({
  args: { email: v.optional(v.string()), name: v.optional(v.string()), copyFamiliesFrom: v.optional(v.id("trips")), sample: v.optional(v.boolean()) },
  handler: async (ctx, { email, name, copyFamiliesFrom, sample }) => {
    devOnly();
    const creator = await seedCreator(ctx, email);
    const actor = { ...ctx, admin: { _id: creator } };
    // Without an email: the seed's creator (a platform admin) owns the trip
    const ownerEmail = email ?? (await ctx.db.get(creator))?.email;
    if (!ownerEmail) throw new Error("pass an email: the creator account has none");
    const { tripId, families } = await createTrailTripFor(actor, ownerEmail, name, copyFamiliesFrom);
    if (sample) {
      const familyIds = (await ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect()).map((family) => family._id);
      const now = Date.now();
      const walk = (segment: number, fromKm: number, toKm: number, day: string) =>
        ctx.db.insert("trailWalks", { tripId, segment, fromKm, toKm, scope: "group", familyIds, day, createdBy: creator, byName: "seed", createdAt: now });
      await walk(1, 0, 12, "2026-10-17");
      await walk(4, 0, 15, "2026-11-07");
      await walk(14, 0, 9, "2026-11-21");
    }
    return { tripId, families };
  },
});
