import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { fail } from "./lib/authz";
import { audit } from "./lib/admin";
import { adminMutation, adminQuery } from "./lib/functions";
import { pushTarget } from "./lib/validators";

/**
 * Admin panel — push announcements through the app's Expo push tokens (pushSend.announce).
 * Every send and its delivery result are written to adminAudit.
 */

type Target = Infer<typeof pushTarget>;

const MAX_DEVICES = 20_000;

async function devicesFor(ctx: QueryCtx, target: Target): Promise<Doc<"appPushTokens">[]> {
  if (target.kind === "user") {
    return ctx.db.query("appPushTokens").withIndex("by_user", (q) => q.eq("userId", target.userId)).take(50);
  }
  if (target.kind === "trip") {
    const seats = await ctx.db.query("memberships").withIndex("by_trip", (q) => q.eq("tripId", target.tripId)).take(200);
    const rows = await Promise.all(
      seats.map((seat) => ctx.db.query("appPushTokens").withIndex("by_user", (q) => q.eq("userId", seat.userId)).take(50))
    );
    return rows.flat();
  }
  return ctx.db.query("appPushTokens").take(MAX_DEVICES);
}

const describe = (target: Target) => (target.kind === "everyone" ? "everyone" : target.kind === "user" ? `user ${target.userId}` : `trip ${target.tripId}`);

/** How many people / devices a send would reach (the panel shows it before the confirm). */
export const pushRecipients = adminQuery({
  args: { target: pushTarget },
  handler: async (ctx, { target }) => {
    const devices = await devicesFor(ctx, target);
    return {
      users: new Set(devices.map((device) => device.userId)).size,
      devices: devices.length,
      ios: devices.filter((device) => device.platform === "ios").length,
      android: devices.filter((device) => device.platform === "android").length,
      capped: target.kind === "everyone" && devices.length >= MAX_DEVICES,
    };
  },
});

export const sendPush = adminMutation({
  args: { target: pushTarget, title: v.string(), body: v.string() },
  handler: async (ctx, { target, title, body }) => {
    const cleanTitle = title.trim().slice(0, 100);
    const cleanBody = body.trim().slice(0, 500);
    if (!cleanTitle) fail("invalid", "title");
    if (target.kind === "trip" && !(await ctx.db.get(target.tripId))) fail("not_found");
    if (target.kind === "user" && !(await ctx.db.get(target.userId))) fail("not_found");
    const url = target.kind === "trip" ? `/t/${target.tripId}` : "/";
    await ctx.scheduler.runAfter(0, internal.pushSend.announce, { target, title: cleanTitle, body: cleanBody, url, adminId: ctx.admin._id });
    await audit(ctx, "send_push", describe(target), `${cleanTitle}${cleanBody ? ` — ${cleanBody}` : ""}`);
  },
});

/** Tokens for the announce action (internal: never reachable from a client). */
export const recipientTokens = internalQuery({
  args: { target: pushTarget },
  handler: async (ctx, { target }) =>
    (await devicesFor(ctx, target)).map(({ _id, token, locale }) => ({ _id, token, locale })),
});

export const logResult = internalMutation({
  args: { adminId: v.id("users"), target: pushTarget, sent: v.number(), devices: v.number() },
  handler: async (ctx, { adminId, target, sent, devices }) => {
    await ctx.db.insert("adminAudit", {
      adminId,
      action: "push_result",
      target: describe(target),
      detail: `delivered to ${sent} of ${devices} devices`,
      createdAt: Date.now(),
    });
  },
});
