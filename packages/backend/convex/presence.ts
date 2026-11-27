import { v } from "convex/values";
import { userMutation } from "./lib/functions";

/** A heartbeat within this window only touches the day row (if new), never the user row. */
export const HEARTBEAT_THROTTLE_MS = 5 * 60_000;

export const platformArg = v.union(v.literal("ios"), v.literal("android"), v.literal("web"));

export const utcDay = (at: number) => new Date(at).toISOString().slice(0, 10);

/**
 * The app calls this on launch and when it returns to the foreground (apps/mobile/src/lib/presence.ts).
 * Feeds the admin panel's "last seen", DAU and retention. `country` is the device region setting
 * (expo-localization), not a location — the panel labels it "device region".
 */
export const heartbeat = userMutation({
  args: {
    platform: platformArg,
    appVersion: v.optional(v.string()),
    country: v.optional(v.string()),
    /** Trip Layouts renderer version of the app's JS bundle (absent on apps from before layouts) */
    layoutRenderer: v.optional(v.number()),
  },
  handler: async (ctx, { platform, appVersion, country, layoutRenderer }) => {
    const now = Date.now();
    const user = ctx.user;
    const region = country && /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : undefined;
    const version = appVersion?.trim().slice(0, 32) || undefined;

    const day = utcDay(now);
    const today = await ctx.db
      .query("userDays")
      .withIndex("by_user_day", (q) => q.eq("userId", user._id).eq("day", day))
      .unique();
    if (!today) await ctx.db.insert("userDays", { userId: user._id, day, platform });

    const fresh = user.lastSeenAt !== undefined && now - user.lastSeenAt < HEARTBEAT_THROTTLE_MS;
    const renderer = layoutRenderer !== undefined && Number.isInteger(layoutRenderer) && layoutRenderer >= 0 && layoutRenderer < 1000 ? layoutRenderer : undefined;
    const changed =
      user.platform !== platform ||
      (version && user.appVersion !== version) ||
      (region && user.country !== region) ||
      (renderer !== undefined && user.layoutRenderer !== renderer);
    if (fresh && !changed) return { written: false };
    await ctx.db.patch(user._id, {
      lastSeenAt: now,
      platform,
      ...(version ? { appVersion: version } : {}),
      ...(region ? { country: region } : {}),
      ...(renderer !== undefined ? { layoutRenderer: renderer } : {}),
    });
    return { written: true };
  },
});
