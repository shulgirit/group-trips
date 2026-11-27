import { STARTER_TEMPLATES, validateLayout } from "@together/shared/layout/index";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";

/** The production deployment (CLAUDE.md); seeds refuse to run there. */
const PRODUCTION_DEPLOYMENT = "tidy-dodo-188";

/**
 * DEV ONLY: adds the starter layout templates ("Kids trip", "Israel Trail") as published templates, skipping names
 * that already exist. `cd packages/backend && npx convex run layoutsSeed:seedTemplates '{"email":"you@…"}'`
 * (the email of a platform admin: templates need a creator).
 */
export const seedTemplates = internalMutation({
  args: { email: v.optional(v.string()) },
  handler: async (ctx, { email }) => {
    if ((process.env.CONVEX_CLOUD_URL ?? "").includes(PRODUCTION_DEPLOYMENT)) throw new Error("seedTemplates is for dev deployments only");
    const admins = await ctx.db.query("platformAdmins").take(50);
    let creator: Id<"users"> | undefined = admins[0]?.userId;
    if (email) {
      const users = await ctx.db.query("users").collect();
      creator = users.find((user) => user.email?.toLowerCase() === email.toLowerCase())?._id ?? creator;
    }
    // A dev database may have no platform admin yet: any account will do as the (display-only) creator
    creator ??= (await ctx.db.query("users").take(200)).find((user) => !user.guest)?._id;
    if (!creator) throw new Error("no account to own the templates (sign in once on this deployment first)");

    const existing = await ctx.db
      .query("layouts")
      .withIndex("by_kind", (q) => q.eq("kind", "template"))
      .collect();
    const created: string[] = [];
    for (const { name, spec } of STARTER_TEMPLATES) {
      if (existing.some((row) => row.name === name)) continue;
      const result = validateLayout(JSON.parse(JSON.stringify(spec)));
      if (!result.ok) throw new Error(`${name}: ${result.issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`);
      const now = Date.now();
      const layoutId = await ctx.db.insert("layouts", { kind: "template", name, latestVersion: 1, currentVersion: 1, createdBy: creator, createdAt: now, updatedAt: now });
      await ctx.db.insert("layoutVersions", { layoutId, version: 1, spec: result.spec, note: "seeded", minClientVersion: result.spec.minClientVersion, createdBy: creator, createdAt: now });
      created.push(name);
    }
    return { created };
  },
});
