import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { addDays, DAY_MS, dayKey, modelPrices, runCost } from "./lib/admin";
import { adminQuery } from "./lib/functions";
import { countPhoto, emptyTotals, type StorageTotals } from "./lib/photos";
import { dayRetention, type RetentionUser, weeklyCohorts } from "./lib/retention";

/**
 * Admin panel — dashboard and analytics. Every read is bounded (`take`): this is a dashboard for an app with
 * thousands of users, not an export. Costs are ESTIMATES from token counts × the editable model prices.
 */

const USERS_CAP = 10_000;
const TRIPS_CAP = 5_000;
const RUNS_CAP = 10_000;
const DAYS_CAP = 15_000;
const ACTIVE_NOW_MS = 30 * 60_000;

/** Every day from `from` to `to` inclusive (YYYY-MM-DD). */
function dayList(from: string, to: string): string[] {
  const out: string[] = [];
  for (let day = from; day <= to && out.length < 400; day = addDays(day, 1)) out.push(day);
  return out;
}

const clampDays = (days: number | undefined, fallback: number) => Math.max(7, Math.min(Math.round(days ?? fallback), 180));

function countBy<T>(rows: T[], key: (row: T) => string): { key: string; count: number }[] {
  const map = new Map<string, number>();
  for (const row of rows) map.set(key(row), (map.get(key(row)) ?? 0) + 1);
  return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([k, count]) => ({ key: k, count }));
}

const users = (ctx: QueryCtx) => ctx.db.query("users").order("desc").take(USERS_CAP);

const isLiveNow = (trip: Doc<"trips">, today: string) => trip.status === "active" && !trip.tentative && trip.startDate <= today && trip.endDate >= today;

export const dashboard = adminQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const today = dayKey(now);
    const [allUsers, trips, runs, prices, recentlySeen, todayRows] = await Promise.all([
      users(ctx),
      ctx.db.query("trips").order("desc").take(TRIPS_CAP),
      ctx.db.query("aiRuns").withIndex("by_created", (q) => q.gte("createdAt", now - 30 * DAY_MS)).take(RUNS_CAP),
      modelPrices(ctx),
      ctx.db.query("users").withIndex("by_lastSeen", (q) => q.gte("lastSeenAt", now - DAY_MS)).take(USERS_CAP),
      ctx.db.query("userDays").withIndex("by_day", (q) => q.eq("day", today)).take(DAYS_CAP),
    ]);
    const since = (ms: number) => allUsers.filter((user) => user.createdAt >= ms).length;
    const startOfToday = Date.parse(`${today}T00:00:00Z`);
    const ai = (window: number) => {
      const rows = runs.filter((run) => run.createdAt >= now - window);
      return {
        replies: rows.length,
        failed: rows.filter((run) => !run.ok).length,
        tokens: rows.reduce((sum, run) => sum + run.promptTokens + run.completionTokens, 0),
        costUsd: rows.reduce((sum, run) => sum + runCost(prices, run.model, run.promptTokens, run.completionTokens), 0),
      };
    };
    const activeNow = recentlySeen.filter((user) => (user.lastSeenAt ?? 0) >= now - ACTIVE_NOW_MS);
    const owners = new Map<string, string>();
    for (const trip of trips.slice(0, 10)) owners.set(trip.ownerId, (await ctx.db.get(trip.ownerId))?.name ?? "");
    return {
      capped: { users: allUsers.length >= USERS_CAP, trips: trips.length >= TRIPS_CAP },
      users: {
        total: allUsers.length,
        accounts: allUsers.filter((user) => !user.guest).length,
        guests: allUsers.filter((user) => user.guest).length,
        newToday: since(startOfToday),
        new7d: since(now - 7 * DAY_MS),
        new30d: since(now - 30 * DAY_MS),
        activeToday: todayRows.length,
        active24h: recentlySeen.length,
        activeNow: activeNow.length,
      },
      trips: {
        total: trips.length,
        active: trips.filter((trip) => trip.status === "active").length,
        draft: trips.filter((trip) => trip.status === "draft").length,
        archived: trips.filter((trip) => trip.status === "archived").length,
        tentative: trips.filter((trip) => trip.tentative && trip.status !== "archived").length,
        liveNow: trips.filter((trip) => isLiveNow(trip, today)).length,
        new7d: trips.filter((trip) => trip.createdAt >= now - 7 * DAY_MS).length,
      },
      ai: { d7: ai(7 * DAY_MS), d30: ai(30 * DAY_MS) },
      activeNowByCountry: countBy(activeNow, (user) => user.country ?? "unknown"),
      active24hByCountry: countBy(recentlySeen, (user) => user.country ?? "unknown"),
      recentSignups: allUsers.slice(0, 10).map((user) => ({
        id: user._id,
        name: user.name,
        email: user.email ?? null,
        guest: user.guest,
        platform: user.platform ?? null,
        country: user.country ?? null,
        createdAt: user.createdAt,
      })),
      recentTrips: trips.slice(0, 10).map((trip) => ({
        id: trip._id,
        name: trip.name,
        emoji: trip.emoji,
        destination: trip.destination.label,
        status: trip.status,
        tentative: Boolean(trip.tentative),
        ownerName: owners.get(trip.ownerId) ?? "",
        startDate: trip.startDate,
        createdAt: trip.createdAt,
      })),
    };
  },
});

/** Sign-ups and daily actives per day, plus platform / country splits of everyone. */
export const growth = adminQuery({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const days = clampDays(args.days, 30);
    const today = dayKey(Date.now());
    const from = addDays(today, -(days - 1));
    const [allUsers, activity] = await Promise.all([
      users(ctx),
      ctx.db.query("userDays").withIndex("by_day", (q) => q.gte("day", from)).take(DAYS_CAP),
    ]);
    const signups = new Map<string, { accounts: number; guests: number }>();
    for (const user of allUsers) {
      const day = dayKey(user.createdAt);
      if (day < from) continue;
      const entry = signups.get(day) ?? { accounts: 0, guests: 0 };
      if (user.guest) entry.guests++;
      else entry.accounts++;
      signups.set(day, entry);
    }
    const dau = new Map<string, number>();
    for (const row of activity) dau.set(row.day, (dau.get(row.day) ?? 0) + 1);
    const recent = allUsers.filter((user) => dayKey(user.createdAt) >= from);
    return {
      days: dayList(from, today).map((day) => ({ day, accounts: signups.get(day)?.accounts ?? 0, guests: signups.get(day)?.guests ?? 0, dau: dau.get(day) ?? 0 })),
      byPlatform: countBy(allUsers, (user) => user.platform ?? "unknown"),
      byCountry: countBy(allUsers, (user) => user.country ?? "unknown").slice(0, 30),
      newByPlatform: countBy(recent, (user) => user.platform ?? "unknown"),
      newByCountry: countBy(recent, (user) => user.country ?? "unknown").slice(0, 30),
      capped: allUsers.length >= USERS_CAP || activity.length >= DAYS_CAP,
    };
  },
});

/** D1/D7/D30 and weekly cohorts from userDays (see lib/retention.ts for the definitions). */
export const retention = adminQuery({
  args: {},
  handler: async (ctx) => {
    const today = dayKey(Date.now());
    const from = addDays(today, -120);
    const [allUsers, first, activity] = await Promise.all([
      ctx.db.query("users").order("desc").take(USERS_CAP),
      ctx.db.query("userDays").withIndex("by_day").first(),
      ctx.db.query("userDays").withIndex("by_day", (q) => q.gte("day", from)).take(DAYS_CAP),
    ]);
    const trackingStart = first?.day ?? null;
    const signedUp: RetentionUser[] = allUsers
      .filter((user) => dayKey(user.createdAt) >= from)
      .map((user) => ({ id: user._id, signupDay: dayKey(user.createdAt) }));
    const byUser = new Map<string, Set<string>>();
    for (const row of activity) {
      const set = byUser.get(row.userId) ?? new Set<string>();
      set.add(row.day);
      byUser.set(row.userId, set);
    }
    return {
      trackingStart,
      points: dayRetention(signedUp, byUser, today, trackingStart),
      cohorts: weeklyCohorts(signedUp, byUser, today, trackingStart),
      capped: activity.length >= DAYS_CAP,
    };
  },
});

const MEMBER_BUCKETS = [
  { label: "1", min: 1, max: 1 },
  { label: "2", min: 2, max: 2 },
  { label: "3–5", min: 3, max: 5 },
  { label: "6–10", min: 6, max: 10 },
  { label: "11–20", min: 11, max: 20 },
  { label: "21+", min: 21, max: Infinity },
];

/** Trips created per day, members-per-trip distribution, AI guide replies per day. */
export const tripActivity = adminQuery({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const days = clampDays(args.days, 30);
    const now = Date.now();
    const today = dayKey(now);
    const from = addDays(today, -(days - 1));
    const [trips, seats, runs] = await Promise.all([
      ctx.db.query("trips").order("desc").take(TRIPS_CAP),
      ctx.db.query("memberships").take(USERS_CAP),
      ctx.db.query("aiRuns").withIndex("by_created", (q) => q.gte("createdAt", Date.parse(`${from}T00:00:00Z`))).take(RUNS_CAP),
    ]);
    const created = new Map<string, number>();
    for (const trip of trips) {
      const day = dayKey(trip.createdAt);
      if (day >= from) created.set(day, (created.get(day) ?? 0) + 1);
    }
    const replies = new Map<string, number>();
    for (const run of runs) replies.set(dayKey(run.createdAt), (replies.get(dayKey(run.createdAt)) ?? 0) + 1);
    const live = new Set(trips.filter((trip) => trip.status !== "archived").map((trip) => trip._id as string));
    const perTrip = new Map<string, number>();
    for (const seat of seats) if (live.has(seat.tripId)) perTrip.set(seat.tripId, (perTrip.get(seat.tripId) ?? 0) + 1);
    const sizes = [...perTrip.values()];
    return {
      days: dayList(from, today).map((day) => ({ day, trips: created.get(day) ?? 0, aiReplies: replies.get(day) ?? 0 })),
      memberBuckets: MEMBER_BUCKETS.map((bucket) => ({ label: bucket.label, trips: sizes.filter((n) => n >= bucket.min && n <= bucket.max).length })),
      avgMembers: sizes.length ? sizes.reduce((a, b) => a + b, 0) / sizes.length : 0,
      byStatus: countBy(trips, (trip) => (trip.tentative && trip.status !== "archived" ? "tentative" : trip.status)),
      byCountry: countBy(
        trips.filter((trip) => trip.status !== "archived"),
        (trip) => trip.destination.country ?? trip.stops[0]?.country ?? "unknown"
      ).slice(0, 20),
      capped: trips.length >= TRIPS_CAP || seats.length >= USERS_CAP || runs.length >= RUNS_CAP,
    };
  },
});

/** Tokens and estimated $ per day, by model, and the most expensive trips. */
export const costs = adminQuery({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const days = clampDays(args.days, 30);
    const today = dayKey(Date.now());
    const from = addDays(today, -(days - 1));
    const [runs, prices] = await Promise.all([
      ctx.db.query("aiRuns").withIndex("by_created", (q) => q.gte("createdAt", Date.parse(`${from}T00:00:00Z`))).take(RUNS_CAP),
      modelPrices(ctx),
    ]);
    const perDay = new Map<string, { promptTokens: number; completionTokens: number; costUsd: number; replies: number }>();
    const perModel = new Map<string, { replies: number; costUsd: number; tokens: number }>();
    const perTrip = new Map<string, { replies: number; costUsd: number; tokens: number }>();
    for (const run of runs) {
      const cost = runCost(prices, run.model, run.promptTokens, run.completionTokens);
      const tokens = run.promptTokens + run.completionTokens;
      const day = perDay.get(dayKey(run.createdAt)) ?? { promptTokens: 0, completionTokens: 0, costUsd: 0, replies: 0 };
      day.promptTokens += run.promptTokens;
      day.completionTokens += run.completionTokens;
      day.costUsd += cost;
      day.replies++;
      perDay.set(dayKey(run.createdAt), day);
      for (const [map, key] of [[perModel, run.model], [perTrip, run.tripId as string]] as const) {
        const entry = map.get(key) ?? { replies: 0, costUsd: 0, tokens: 0 };
        entry.replies++;
        entry.costUsd += cost;
        entry.tokens += tokens;
        map.set(key, entry);
      }
    }
    const top = [...perTrip.entries()].sort((a, b) => b[1].costUsd - a[1].costUsd).slice(0, 15);
    const topTrips = await Promise.all(
      top.map(async ([tripId, entry]) => {
        const trip = await ctx.db.get(ctx.db.normalizeId("trips", tripId)!);
        return { tripId, name: trip?.name ?? "(deleted)", ...entry };
      })
    );
    return {
      prices: Object.entries(prices).map(([model, price]) => ({ model, ...price })),
      days: dayList(from, today).map((day) => ({ day, ...(perDay.get(day) ?? { promptTokens: 0, completionTokens: 0, costUsd: 0, replies: 0 }) })),
      byModel: [...perModel.entries()].map(([model, entry]) => ({ model, ...entry })).sort((a, b) => b.costUsd - a.costUsd),
      topTrips,
      totalUsd: runs.reduce((sum, run) => sum + runCost(prices, run.model, run.promptTokens, run.completionTokens), 0),
      capped: runs.length >= RUNS_CAP,
    };
  },
});

const STORAGE_ROWS_CAP = 10_000;

/**
 * File storage by trip (photos: gallery + route, older photos estimated at ~300 KB; documents), biggest first, plus the
 * totals. Reads the newest rows up to a cap; `capped` says the numbers are a lower bound.
 */
export const storageTop = adminQuery({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.max(1, Math.min(Math.round(args.limit ?? 10), 50));
    const [own, trail, documents] = await Promise.all([
      ctx.db.query("tripPhotos").order("desc").take(STORAGE_ROWS_CAP),
      ctx.db.query("trailPhotos").order("desc").take(STORAGE_ROWS_CAP),
      ctx.db.query("documents").order("desc").take(STORAGE_ROWS_CAP / 2),
    ]);
    const perTrip = new Map<string, StorageTotals>();
    const entry = (tripId: string) => {
      const found = perTrip.get(tripId) ?? emptyTotals();
      perTrip.set(tripId, found);
      return found;
    };
    for (const row of [...own, ...trail]) countPhoto(entry(row.tripId), row);
    for (const doc of documents) {
      const totals = entry(doc.tripId);
      totals.documents++;
      totals.documentBytes += doc.size;
    }
    const total = emptyTotals();
    for (const totals of perTrip.values()) for (const key of Object.keys(total) as (keyof StorageTotals)[]) total[key] += totals[key];
    const bytesOf = (totals: StorageTotals) => totals.photoBytes + totals.documentBytes;
    const top = [...perTrip.entries()].sort((a, b) => bytesOf(b[1]) - bytesOf(a[1])).slice(0, limit);
    return {
      total,
      trips: await Promise.all(
        top.map(async ([tripId, totals]) => {
          const trip = await ctx.db.get(ctx.db.normalizeId("trips", tripId)!);
          return { tripId, name: trip?.name ?? "(deleted)", ...totals, bytes: bytesOf(totals) };
        })
      ),
      capped: own.length >= STORAGE_ROWS_CAP || trail.length >= STORAGE_ROWS_CAP || documents.length >= STORAGE_ROWS_CAP / 2,
    };
  },
});
