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

/** App languages; a device whose saved locale is anything else counts as English (the app's fallback). */
export const LANGS = ["he", "en", "ar", "es"] as const;
type Lang = (typeof LANGS)[number];
const lang = v.union(v.literal("he"), v.literal("en"), v.literal("ar"), v.literal("es"));
export function deviceLang(locale: string | undefined): Lang {
  const code = (locale ?? "").slice(0, 2).toLowerCase();
  return (LANGS as readonly string[]).includes(code) ? (code as Lang) : "en";
}

const describe = (target: Target) => (target.kind === "everyone" ? "everyone" : target.kind === "user" ? `user ${target.userId}` : `trip ${target.tripId}`);

/** How many people / devices a send would reach (the panel shows it before the confirm). */
export const pushRecipients = adminQuery({
  args: { target: pushTarget },
  handler: async (ctx, { target }) => {
    const devices = await devicesFor(ctx, target);
    const byLanguage = Object.fromEntries(
      LANGS.map((code) => {
        const mine = devices.filter((device) => deviceLang(device.locale) === code);
        return [code, { users: new Set(mine.map((device) => device.userId)).size, devices: mine.length }];
      }),
    ) as Record<Lang, { users: number; devices: number }>;
    return {
      byLanguage,
      users: new Set(devices.map((device) => device.userId)).size,
      devices: devices.length,
      ios: devices.filter((device) => device.platform === "ios").length,
      android: devices.filter((device) => device.platform === "android").length,
      capped: target.kind === "everyone" && devices.length >= MAX_DEVICES,
    };
  },
});

/**
 * One message per language: each goes only to devices whose app language matches. A language left out is
 * not sent. (Legacy single message: `title`/`body` go to every device.)
 */
export const sendPush = adminMutation({
  args: {
    target: pushTarget,
    title: v.optional(v.string()),
    body: v.optional(v.string()),
    messages: v.optional(v.array(v.object({ lang, title: v.string(), body: v.string() }))),
  },
  handler: async (ctx, { target, title, body, messages }) => {
    if (target.kind === "trip" && !(await ctx.db.get(target.tripId))) fail("not_found");
    if (target.kind === "user" && !(await ctx.db.get(target.userId))) fail("not_found");
    const url = target.kind === "trip" ? `/t/${target.tripId}` : "/";
    const list: { lang?: Lang; title: string; body: string }[] = messages
      ? messages.map((message) => ({ lang: message.lang, title: message.title.trim().slice(0, 100), body: message.body.trim().slice(0, 500) }))
      : [{ title: (title ?? "").trim().slice(0, 100), body: (body ?? "").trim().slice(0, 500) }];
    const ready = list.filter((message) => message.title);
    if (!ready.length) fail("invalid", "title");
    if (new Set(ready.map((message) => message.lang ?? "all")).size !== ready.length) fail("invalid", "duplicate language");
    for (const message of ready) {
      await ctx.scheduler.runAfter(0, internal.pushSend.announce, { target, title: message.title, body: message.body, url, adminId: ctx.admin._id, ...(message.lang ? { lang: message.lang } : {}) });
      await audit(ctx, "send_push", `${describe(target)}${message.lang ? ` · ${message.lang}` : ""}`, `${message.title}${message.body ? ` — ${message.body}` : ""}`);
    }
  },
});

/** Tokens for the announce action (internal: never reachable from a client). */
export const recipientTokens = internalQuery({
  args: { target: pushTarget, lang: v.optional(lang) },
  handler: async (ctx, { target, lang: only }) =>
    (await devicesFor(ctx, target)).filter((device) => !only || deviceLang(device.locale) === only).map(({ _id, token, locale }) => ({ _id, token, locale })),
});

export const logResult = internalMutation({
  args: { adminId: v.id("users"), target: pushTarget, sent: v.number(), devices: v.number(), lang: v.optional(lang) },
  handler: async (ctx, { adminId, target, sent, devices, lang: only }) => {
    await ctx.db.insert("adminAudit", {
      adminId,
      action: "push_result",
      target: `${describe(target)}${only ? ` · ${only}` : ""}`,
      detail: `delivered to ${sent} of ${devices} devices`,
      createdAt: Date.now(),
    });
  },
});
