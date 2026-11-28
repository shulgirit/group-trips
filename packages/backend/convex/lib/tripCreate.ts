import { type AddonsState, normalizeState } from "@together/shared/addons/index";
import { randomId } from "@together/shared/trip-doc";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { serverPack } from "../routePacks/index";
import { createInvite } from "../trips";
import { isDefaultState, publishTripAddons, saveTripDraft } from "./addons";
import { fail } from "./authz";
import { tripToday } from "./trail";

/** Who acts: an admin in the panel, or the dev seed (a user id that only names the creator). */
export type ActorCtx = MutationCtx & { admin: Pick<Doc<"users">, "_id"> };

/** Placeholder range of an open-ended trip: never shown, wide enough for years of outings. */
export function openEndedRange(today: string) {
  const year = Number(today.slice(0, 4));
  return { startDate: today, endDate: `${year + 5}-12-31` };
}

/**
 * Copies families and their people from one trip to another (not memberships: people join the new trip with its
 * invite links). A family whose name already exists in the target is skipped; colliding keys get fresh ones.
 */
export async function copyFamiliesInto(ctx: MutationCtx, fromTripId: Id<"trips">, toTripId: Id<"trips">) {
  const [source, target] = await Promise.all([
    ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", fromTripId)).collect(),
    ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", toTripId)).collect(),
  ]);
  const usedFamilyKeys = new Set(target.map((family) => family.key));
  const usedMemberKeys = new Set(target.flatMap((family) => family.members.map((member) => member.key)));
  const names = new Set(target.map((family) => family.name.trim().toLowerCase()));
  let order = target.reduce((max, family) => Math.max(max, family.order + 1), 0);
  const copied: string[] = [];
  const skipped: string[] = [];
  for (const family of source) {
    if (names.has(family.name.trim().toLowerCase())) {
      skipped.push(family.name);
      continue;
    }
    if (target.length + copied.length >= 20) fail("limit", "families");
    let key = family.key;
    while (usedFamilyKeys.has(key)) key = `f-${randomId(8)}`;
    usedFamilyKeys.add(key);
    const members = family.members.map((member) => {
      let memberKey = member.key;
      while (usedMemberKeys.has(memberKey)) memberKey = `m-${randomId(8)}`;
      usedMemberKeys.add(memberKey);
      return { ...member, key: memberKey };
    });
    await ctx.db.insert("families", { tripId: toTripId, key, name: family.name, color: family.color, order: order++, members });
    copied.push(family.name);
  }
  return { copied, skipped };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface CreateTripOptions {
  ownerEmail: string;
  name?: string;
  /** Fixed dates; absent = ongoing (no dates) */
  dates?: { startDate: string; endDate: string } | null;
  copyFamiliesFrom?: Id<"trips">;
  /** The add-on state the trip starts with (published right away unless it's the default app) */
  state: AddonsState;
  clientId?: Id<"clients">;
  /** Recorded as the client setup this trip got (apply-to-all keeps the trip's own changes against it) */
  baseSetup?: AddonsState;
}

/**
 * Creates a trip for an owner (by email) with an add-on setup. A trip with the route add-on takes its place, time zone,
 * currency and guide from the route; others copy them from `copyFamiliesFrom` (else a neutral place the owner edits).
 */
export async function createTripFor(ctx: ActorCtx, options: CreateTripOptions) {
  const email = options.ownerEmail.trim().toLowerCase();
  if (!email) fail("invalid", "owner");
  const users = await ctx.db.query("users").take(5000);
  const owner = users.find((user) => user.email?.toLowerCase() === email && !user.guest);
  if (!owner) fail("not_found", "owner");
  const state = normalizeState(options.state);
  const route = state.addons.find((entry) => entry.id === "route" && entry.enabled);
  const server = route ? serverPack(typeof route.config.routePack === "string" && route.config.routePack ? route.config.routePack : undefined) : null;
  if (route && !server) fail("invalid", "route");
  const source = options.copyFamiliesFrom ? await ctx.db.get(options.copyFamiliesFrom) : null;
  if (options.copyFamiliesFrom && !source) fail("not_found", "copyFamiliesFrom");

  const defaults = server?.trip;
  const tripName = (options.name ?? "").trim().slice(0, 80) || defaults?.name || "";
  if (!tripName) fail("invalid", "name");
  const timezone = defaults?.timezone ?? source?.timezone ?? "UTC";
  const currency = defaults?.currency ?? source?.currency ?? "EUR";
  const destination = defaults?.place ?? source?.destination ?? { label: tripName, lat: 0, lng: 0, region: "", country: "" };
  let range: { startDate: string; endDate: string };
  if (options.dates) {
    const { startDate, endDate } = options.dates;
    if (!DATE.test(startDate) || !DATE.test(endDate) || endDate < startDate) fail("invalid", "dates");
    range = { startDate, endDate };
  } else range = openEndedRange(tripToday(timezone));

  const now = Date.now();
  const tripId = await ctx.db.insert("trips", {
    name: tripName,
    emoji: server ? "mountain" : (source?.emoji ?? "sun"),
    destination,
    stops: [{ id: server ? "trail" : "main", ...destination, timezone, currency, coverImage: null, ...range }],
    ...range,
    timezone,
    currency,
    coverImage: null,
    homeBase: null,
    groupKind: source?.groupKind ?? "families",
    groupName: tripName,
    ai: defaults
      ? { name: defaults.aiName, emoji: "guide", avatar: { kind: "bot", id: "explorer" }, preset: "guide", rules: [], customRules: "" }
      : (source?.ai ?? { name: "Guide", emoji: "guide", avatar: { kind: "bot", id: "explorer" }, preset: "guide", rules: [], customRules: "" }),
    aboutUs: "",
    membersCanDeletePlaces: true,
    status: "active",
    ownerId: owner._id,
    plan: "free",
    ...(options.dates ? {} : { openEnded: true }),
    ...(server ? { routePack: server.pack.id } : {}),
    ...(options.clientId ? { clientId: options.clientId } : {}),
    createdAt: now,
    updatedAt: now,
  });
  await ctx.db.insert("memberships", { tripId, userId: owner._id, role: "owner", displayName: owner.name, image: owner.image, familyId: null, memberKey: null, guest: false, joinedAt: now });
  let families: { copied: string[]; skipped: string[] } = { copied: [], skipped: [] };
  if (options.copyFamiliesFrom) families = await copyFamiliesInto(ctx, options.copyFamiliesFrom, tripId);
  await createInvite(ctx, tripId, owner._id, { role: "member", familyId: null, days: 60, maxUses: 60 });

  const trip = (await ctx.db.get(tripId))!;
  let version: number | null = null;
  if (!isDefaultState(state)) version = await publishTripAddons(ctx, trip, state, options.clientId ? "starting setup" : "created with add-ons", ctx.admin._id);
  if (options.baseSetup || version === null) await saveTripDraft(ctx, tripId, state, ctx.admin._id, options.baseSetup ? { setup: options.baseSetup } : undefined);
  await ctx.scheduler.runAfter(0, internal.photos.ensureTripCover, { tripId });
  return { tripId, name: tripName, families, version };
}
