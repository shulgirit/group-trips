import { v } from "convex/values";
import { components } from "./_generated/api";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { purgeUserData } from "./account";
import { fail } from "./lib/authz";
import { audit, DAY_MS, dayKey } from "./lib/admin";
import { adminMutation, adminQuery } from "./lib/functions";

/**
 * Admin panel — people. Reads never return tokens, provider secrets or file contents.
 */

const page = { numItems: 20, cursor: null };

/** Sign-in methods from the Better Auth component (provider ids only). Empty when unavailable. */
async function signInProviders(ctx: QueryCtx, authId: string): Promise<{ provider: string; linkedAt: number }[]> {
  try {
    const result = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: "account",
      where: [{ field: "userId", value: authId }],
      paginationOpts: page,
    })) as { page: { providerId: string; createdAt: number }[] };
    return result.page.map((row) => ({ provider: row.providerId, linkedAt: row.createdAt }));
  } catch {
    return [];
  }
}

export const userDetail = adminQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const user = await ctx.db.get(userId);
    if (!user) return null;
    const [seats, devices, days, adminRow, providers] = await Promise.all([
      ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", userId)).take(200),
      ctx.db.query("appPushTokens").withIndex("by_user", (q) => q.eq("userId", userId)).take(50),
      ctx.db
        .query("userDays")
        .withIndex("by_user_day", (q) => q.eq("userId", userId).gte("day", dayKey(Date.now() - 90 * DAY_MS)))
        .take(100),
      ctx.db.query("platformAdmins").withIndex("by_user", (q) => q.eq("userId", userId)).unique(),
      signInProviders(ctx, user.authId),
    ]);
    const trips = await Promise.all(
      seats.map(async (seat) => {
        const trip = await ctx.db.get(seat.tripId);
        return {
          membershipId: seat._id,
          tripId: seat.tripId,
          tripName: trip?.name ?? "(deleted)",
          tripStatus: trip?.status ?? null,
          tentative: Boolean(trip?.tentative),
          startDate: trip?.startDate ?? null,
          endDate: trip?.endDate ?? null,
          role: seat.role,
          displayName: seat.displayName,
          isOwner: trip?.ownerId === userId,
          joinedAt: seat.joinedAt,
          lastOpenedAt: seat.lastOpenedAt ?? null,
        };
      })
    );
    return {
      id: user._id,
      name: user.name,
      email: user.email ?? null,
      image: user.image ?? null,
      guest: user.guest,
      locale: user.locale ?? null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      lastSeenAt: user.lastSeenAt ?? null,
      platform: user.platform ?? null,
      appVersion: user.appVersion ?? null,
      country: user.country ?? null,
      migrated: Boolean(user.firebaseUid),
      isPlatformAdmin: Boolean(adminRow),
      providers,
      devices: devices.map((device) => ({
        platform: device.platform,
        locale: device.locale,
        updatedAt: device.updatedAt,
        // Enough to tell devices apart, never the whole push token
        tokenTail: device.token.slice(-7, -1),
      })),
      activeDays: days.map((day) => day.day),
      trips: trips.sort((a, b) => b.joinedAt - a.joinedAt),
    };
  },
});

/** Rename a person everywhere their old name shows (identity, profile, trip seats that used it). */
export const updateUser = adminMutation({
  args: { userId: v.id("users"), name: v.string() },
  handler: async (ctx, { userId, name }) => {
    const user = await ctx.db.get(userId);
    if (!user) fail("not_found");
    const clean = name.trim().slice(0, 60);
    if (!clean) fail("invalid", "name");
    if (clean === user.name) return;
    // Better Auth is the source of truth for the name (its onUpdate trigger copies it here), so change it there too
    try {
      await ctx.runMutation(components.betterAuth.adapter.updateOne, {
        input: { model: "user", where: [{ field: "_id", value: user.authId }], update: { name: clean, updatedAt: Date.now() } },
      });
    } catch (error) {
      console.warn("[admin] identity rename skipped", (error as Error).message);
    }
    await ctx.db.patch(userId, { name: clean, updatedAt: Date.now() });
    const seats = await ctx.db.query("memberships").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
    for (const seat of seats) if (!seat.displayName || seat.displayName === user.name) await ctx.db.patch(seat._id, { displayName: clean });
    await audit(ctx, "update_user", userId, `name: ${user.name} -> ${clean}`);
  },
});

async function deleteIdentity(ctx: MutationCtx, authId: string) {
  // Same rows Better Auth's internalAdapter.deleteUser removes: sessions, linked accounts, the user
  for (const model of ["session", "account"] as const) {
    let cursor: string | null = null;
    for (let round = 0; round < 20; round++) {
      const result: { isDone: boolean; continueCursor: string } = await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
        input: { model, where: [{ field: "userId", value: authId }] },
        paginationOpts: { numItems: 100, cursor },
      });
      if (result.isDone) break;
      cursor = result.continueCursor;
    }
  }
  await ctx.runMutation(components.betterAuth.adapter.deleteOne, { input: { model: "user", where: [{ field: "_id", value: authId }] } });
}

/**
 * Permanently delete an account, exactly like "delete my account" in the app: trips pass to the next
 * organizer (or are deleted when nobody else is in them), personal data leaves every trip, then the
 * identity (sessions, sign-in methods, user) and the profile row are removed. Not for the caller or another admin.
 */
export const deleteUser = adminMutation({
  args: { userId: v.id("users"), confirm: v.string() },
  handler: async (ctx, { userId, confirm }) => {
    const user = await ctx.db.get(userId);
    if (!user) fail("not_found");
    if (userId === ctx.admin._id) fail("forbidden", "cannot_delete_self");
    const adminRow = await ctx.db.query("platformAdmins").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
    if (adminRow) fail("forbidden", "cannot_delete_admin");
    // The panel makes the owner type the email (or the name for guests); the server checks it too
    const expected = (user.email ?? user.name).trim().toLowerCase();
    if (confirm.trim().toLowerCase() !== expected) fail("invalid", "confirmation");

    await purgeUserData(ctx, user);
    await deleteIdentity(ctx, user.authId);
    if (await ctx.db.get(userId)) await ctx.db.delete(userId);
    await audit(ctx, "delete_user", userId, `${user.name} <${user.email ?? "guest"}>`);
  },
});
