import { geocodePlace } from "@together/integrations/import-place";
import { ExpenseInputSchema } from "@together/shared/schemas";
import { FAMILY_COLORS, randomId } from "@together/shared/trip-doc";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { eventInput, insertEvent, regionOf } from "./events";
import { fail, requirePlatformAdmin } from "./lib/authz";
import { audit } from "./lib/admin";
import { adminMutation } from "./lib/functions";
import { biasOf, nearTrip } from "./lib/geo";
import { inviteRole, participants } from "./lib/validators";
import { insertPlace, placeInput } from "./places";
import { insertPoll } from "./polls";
import { createInvite } from "./trips";

/**
 * Admin panel — creating and restructuring trip content: families and their roster, member seats, invite links,
 * and new events / places / expenses / polls. Same rules and side effects as the app's own mutations; every change
 * is audited. (Field edits of existing rows live in adminTrips.)
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FAMILY_NAME_MAX = 40;
const ROSTER_NAME_MAX = 30;
const ROSTER_MAX = 15;

async function loadTrip(ctx: QueryCtx, tripId: Id<"trips">) {
  const trip = await ctx.db.get(tripId);
  if (!trip) fail("not_found");
  return trip;
}

async function loadFamily(ctx: QueryCtx, familyId: Id<"families">) {
  const family = await ctx.db.get(familyId);
  if (!family) fail("not_found");
  return family;
}

const tripFamilies = (ctx: QueryCtx, tripId: Id<"trips">) => ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect();
const tripSeats = (ctx: QueryCtx, tripId: Id<"trips">) => ctx.db.query("memberships").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect();

function cleanName(value: string, max: number, key = "name") {
  const clean = value.trim();
  if (!clean) fail("invalid", key);
  if (clean.length > max) fail("invalid", `${key}_too_long`);
  return clean;
}

function cleanAge(age: number | null | undefined) {
  if (age === undefined || age === null) return age;
  if (!Number.isInteger(age) || age < 0 || age > 120) fail("invalid", "age");
  return age;
}

/** A roster key unused anywhere in the trip (keys are what seats and per-person events point to). */
function freshKey(families: Doc<"families">[]) {
  const used = new Set(families.flatMap((family) => family.members.map((member) => member.key)));
  let key = `m-${randomId(8)}`;
  while (used.has(key)) key = `m-${randomId(8)}`;
  return key;
}

/**
 * A person's name lives in two places: the roster (families.members[].name) and the app seat linked to it
 * (memberships.displayName, which also names their poll votes). Keep them the same.
 */
async function syncSeatName(ctx: MutationCtx, seat: Doc<"memberships">, name: string) {
  if (seat.displayName !== name) await ctx.db.patch(seat._id, { displayName: name });
  const votes = await ctx.db.query("pollVotes").withIndex("by_trip_user", (q) => q.eq("tripId", seat.tripId).eq("userId", seat.userId)).collect();
  for (const vote of votes) if (vote.name !== name) await ctx.db.patch(vote._id, { name });
}

/** Renames a roster person and the app seat linked to them. */
export async function renameRosterMember(ctx: MutationCtx, family: Doc<"families">, key: string, name: string) {
  const clean = cleanName(name, ROSTER_NAME_MAX);
  if (!family.members.some((member) => member.key === key)) fail("not_found", "member");
  await ctx.db.patch(family._id, { members: family.members.map((member) => (member.key === key ? { ...member, name: clean } : member)) });
  const seats = await tripSeats(ctx, family.tripId);
  for (const seat of seats) if (seat.familyId === family._id && seat.memberKey === key) await syncSeatName(ctx, seat, clean);
  return clean;
}

/** Event audiences that point at removed families / roster keys fall back to everyone (an empty audience is invalid). */
async function pruneAudiences(ctx: MutationCtx, tripId: Id<"trips">, { familyId, memberKeys = [] }: { familyId?: Id<"families">; memberKeys?: string[] }) {
  const events = await ctx.db.query("events").withIndex("by_trip_day", (q) => q.eq("tripId", tripId)).collect();
  for (const event of events) {
    const audience = event.participants;
    if (audience.type === "families" && familyId && audience.familyIds.includes(familyId)) {
      const rest = audience.familyIds.filter((id) => id !== familyId);
      await ctx.db.patch(event._id, { participants: rest.length ? { type: "families", familyIds: rest } : { type: "all" } });
    }
    if (audience.type === "members" && audience.memberIds.some((key) => memberKeys.includes(key))) {
      const rest = audience.memberIds.filter((key) => !memberKeys.includes(key));
      await ctx.db.patch(event._id, { participants: rest.length ? { type: "members", memberIds: rest } : { type: "all" } });
    }
  }
}

// ─── families ──────────────────────────────────────────────────────

const familyColor = v.union(...FAMILY_COLORS.map((color) => v.literal(color)));

export const createFamily = adminMutation({
  args: {
    tripId: v.id("trips"),
    name: v.string(),
    color: v.optional(familyColor),
    members: v.optional(v.array(v.object({ name: v.string(), kid: v.optional(v.boolean()), age: v.optional(v.union(v.number(), v.null())) }))),
  },
  handler: async (ctx, { tripId, name, color, members = [] }) => {
    const trip = await loadTrip(ctx, tripId);
    const families = await tripFamilies(ctx, tripId);
    if (families.length >= 20) fail("limit", "families");
    if (members.length > ROSTER_MAX) fail("limit", "roster");
    const clean = cleanName(name, FAMILY_NAME_MAX);
    const roster: Doc<"families">["members"] = [];
    for (const member of members) {
      const key = freshKey([...families, { members: roster } as Doc<"families">]);
      const age = cleanAge(member.age);
      roster.push({ key, name: cleanName(member.name, ROSTER_NAME_MAX), ...(member.kid ? { kid: true } : {}), ...(age != null ? { age } : {}) });
    }
    let key = `f-${randomId(8)}`;
    while (families.some((family) => family.key === key)) key = `f-${randomId(8)}`;
    const order = families.reduce((max, family) => Math.max(max, family.order + 1), 0);
    const familyId = await ctx.db.insert("families", {
      tripId,
      key,
      name: clean,
      color: color ?? FAMILY_COLORS[families.length % FAMILY_COLORS.length],
      order,
      members: roster,
    });
    await audit(ctx, "create_family", familyId, `${clean} (${roster.length} people) in ${trip._id}`);
    return familyId;
  },
});

export const updateFamily = adminMutation({
  args: { familyId: v.id("families"), name: v.optional(v.string()), color: v.optional(familyColor) },
  handler: async (ctx, { familyId, name, color }) => {
    const family = await loadFamily(ctx, familyId);
    const patch: Partial<Doc<"families">> = {};
    if (name !== undefined) {
      const clean = cleanName(name, FAMILY_NAME_MAX);
      if (clean !== family.name) patch.name = clean;
    }
    if (color !== undefined && color !== family.color) patch.color = color;
    if (!Object.keys(patch).length) return;
    await ctx.db.patch(familyId, patch);
    const log = [patch.name && `name ${family.name} -> ${patch.name}`, patch.color && `color ${family.color} -> ${patch.color}`].filter(Boolean);
    await audit(ctx, "update_family", familyId, `${family.name} in ${family.tripId}: ${log.join("; ")}`);
  },
});

/** The order families are listed in (all of the trip's families, first to last). */
export const reorderFamilies = adminMutation({
  args: { tripId: v.id("trips"), familyIds: v.array(v.id("families")) },
  handler: async (ctx, { tripId, familyIds }) => {
    await loadTrip(ctx, tripId);
    const families = await tripFamilies(ctx, tripId);
    const ids = new Set(families.map((family) => family._id as string));
    if (familyIds.length !== families.length || new Set(familyIds).size !== familyIds.length || familyIds.some((id) => !ids.has(id))) fail("invalid", "families");
    for (const [order, id] of familyIds.entries()) {
      const family = families.find((row) => row._id === id)!;
      if (family.order !== order) await ctx.db.patch(id, { order });
    }
    await audit(ctx, "reorder_families", tripId, familyIds.map((id) => families.find((row) => row._id === id)!.name).join(" > "));
  },
});

/**
 * Deletes a family. A family with people, seats or expenses needs `moveTo`: its roster people, app seats, invite
 * links, expenses (payer, split and per-person counts) and event audiences all move to that family. An empty
 * family just goes, and anything pointing at it is cleared.
 */
export const deleteFamily = adminMutation({
  args: { familyId: v.id("families"), moveTo: v.optional(v.id("families")) },
  handler: async (ctx, { familyId, moveTo }) => {
    const family = await loadFamily(ctx, familyId);
    const tripId = family.tripId;
    const [families, seats, invites, expenses, locations] = await Promise.all([
      tripFamilies(ctx, tripId),
      tripSeats(ctx, tripId),
      ctx.db.query("invites").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect(),
      ctx.db.query("expenses").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect(),
      ctx.db.query("locations").withIndex("by_trip_user", (q) => q.eq("tripId", tripId)).collect(),
    ]);
    const mySeats = seats.filter((seat) => seat.familyId === familyId);
    const myExpenses = expenses.filter((expense) => expense.payerFamilyId === familyId || expense.participantFamilyIds?.includes(familyId));
    const target = moveTo ? families.find((row) => row._id === moveTo) : undefined;
    if (moveTo && (!target || moveTo === familyId)) fail("invalid", "moveTo");
    if (!target && (family.members.length || mySeats.length)) fail("invalid", "family_not_empty");
    if (!target && myExpenses.length) fail("invalid", "family_has_expenses");

    if (target) {
      if (target.members.length + family.members.length > ROSTER_MAX) fail("limit", "roster");
      // Roster people join the target family; a key already used there (possible in migrated data) gets a fresh one
      const taken = new Set(target.members.map((member) => member.key));
      const rekey = new Map<string, string>();
      const moved = family.members.map((member) => {
        if (!taken.has(member.key)) return member;
        const key = freshKey(families);
        rekey.set(member.key, key);
        return { ...member, key };
      });
      await ctx.db.patch(target._id, { members: [...target.members, ...moved] });
      for (const seat of mySeats) await ctx.db.patch(seat._id, { familyId: target._id, memberKey: seat.memberKey ? (rekey.get(seat.memberKey) ?? seat.memberKey) : null });
      for (const invite of invites) if (invite.familyId === familyId) await ctx.db.patch(invite._id, { familyId: target._id });
      for (const row of locations) if (row.familyId === familyId) await ctx.db.patch(row._id, { familyId: target._id });
      for (const expense of myExpenses) await ctx.db.patch(expense._id, remapExpense(expense, familyId, target._id));
      const events = await ctx.db.query("events").withIndex("by_trip_day", (q) => q.eq("tripId", tripId)).collect();
      for (const event of events) {
        const audience = event.participants;
        if (audience.type === "families" && audience.familyIds.includes(familyId)) {
          const next = [...new Set(audience.familyIds.map((id) => (id === familyId ? target._id : id)))];
          await ctx.db.patch(event._id, { participants: { type: "families", familyIds: next } });
        }
      }
    } else {
      for (const invite of invites) if (invite.familyId === familyId) await ctx.db.patch(invite._id, { familyId: null });
      for (const row of locations) if (row.familyId === familyId) await ctx.db.patch(row._id, { familyId: null });
      await pruneAudiences(ctx, tripId, { familyId });
    }
    await ctx.db.delete(familyId);
    await audit(
      ctx,
      "delete_family",
      familyId,
      `${family.name} in ${tripId}` + (target ? `; ${family.members.length} people, ${mySeats.length} seats, ${myExpenses.length} expenses moved to ${target.name}` : "")
    );
  },
});

/** An expense with one family replaced by another: payer, split list (deduplicated) and per-person counts (summed). */
function remapExpense(expense: Doc<"expenses">, from: Id<"families">, to: Id<"families">): Partial<Doc<"expenses">> {
  const patch: Partial<Doc<"expenses">> = {};
  if (expense.payerFamilyId === from) patch.payerFamilyId = to;
  if (expense.participantFamilyIds) {
    patch.participantFamilyIds = [...new Set(expense.participantFamilyIds.map((id) => (id === from ? to : id)))];
    if (expense.participantCounts) {
      const counts: Record<string, number> = {};
      for (const [id, count] of Object.entries(expense.participantCounts)) {
        const key = id === from ? to : id;
        counts[key] = (counts[key] ?? 0) + count;
      }
      patch.participantCounts = counts;
    }
  }
  // (A repayment that becomes "family to itself" stays: it nets to zero in every balance.)
  return patch;
}

// ─── roster people ─────────────────────────────────────────────────

export const addFamilyMember = adminMutation({
  args: { familyId: v.id("families"), name: v.string(), kid: v.optional(v.boolean()), age: v.optional(v.union(v.number(), v.null())) },
  handler: async (ctx, { familyId, name, kid, age }) => {
    const family = await loadFamily(ctx, familyId);
    if (family.members.length >= ROSTER_MAX) fail("limit", "roster");
    const clean = cleanName(name, ROSTER_NAME_MAX);
    const cleanedAge = cleanAge(age);
    const key = freshKey(await tripFamilies(ctx, family.tripId));
    await ctx.db.patch(familyId, { members: [...family.members, { key, name: clean, ...(kid ? { kid: true } : {}), ...(cleanedAge != null ? { age: cleanedAge } : {}) }] });
    await audit(ctx, "add_family_member", familyId, `${clean} to ${family.name} in ${family.tripId}`);
    return key;
  },
});

/** Name / kid / age of one roster person. A new name also renames the app seat linked to them. */
export const updateFamilyMember = adminMutation({
  args: {
    familyId: v.id("families"),
    key: v.string(),
    name: v.optional(v.string()),
    kid: v.optional(v.boolean()),
    age: v.optional(v.union(v.number(), v.null())),
  },
  handler: async (ctx, { familyId, key, name, kid, age }) => {
    let family = await loadFamily(ctx, familyId);
    const member = family.members.find((row) => row.key === key);
    if (!member) fail("not_found", "member");
    const log: string[] = [];
    if (name !== undefined && name.trim() !== member.name) {
      const clean = await renameRosterMember(ctx, family, key, name);
      log.push(`name ${member.name} -> ${clean}`);
      family = (await ctx.db.get(familyId))!;
    }
    if (kid !== undefined || age !== undefined) {
      const cleanedAge = cleanAge(age);
      const members = family.members.map((row) => {
        if (row.key !== key) return row;
        const { kid: oldKid, age: oldAge, ...rest } = row;
        const nextKid = kid ?? oldKid;
        const nextAge = age === undefined ? oldAge : cleanedAge;
        return { ...rest, ...(nextKid ? { kid: true } : {}), ...(nextAge != null ? { age: nextAge } : {}) };
      });
      if (JSON.stringify(members) !== JSON.stringify(family.members)) {
        await ctx.db.patch(familyId, { members });
        log.push(`kid ${Boolean(member.kid)} -> ${Boolean(kid ?? member.kid)}, age ${member.age ?? "-"} -> ${age === undefined ? (member.age ?? "-") : (cleanedAge ?? "-")}`);
      }
    }
    if (log.length) await audit(ctx, "update_family_member", familyId, `${member.name} in ${family.name} (${family.tripId}): ${log.join("; ")}`);
  },
});

/** Takes a person off the roster. A seat linked to them stays in the trip, just no longer "is" that person. */
export const removeFamilyMember = adminMutation({
  args: { familyId: v.id("families"), key: v.string() },
  handler: async (ctx, { familyId, key }) => {
    const family = await loadFamily(ctx, familyId);
    const member = family.members.find((row) => row.key === key);
    if (!member) fail("not_found", "member");
    await ctx.db.patch(familyId, { members: family.members.filter((row) => row.key !== key) });
    for (const seat of await tripSeats(ctx, family.tripId)) {
      if (seat.familyId === familyId && seat.memberKey === key) await ctx.db.patch(seat._id, { memberKey: null });
    }
    await pruneAudiences(ctx, family.tripId, { memberKeys: [key] });
    await audit(ctx, "remove_family_member", familyId, `${member.name} from ${family.name} in ${family.tripId}`);
  },
});

/** Moves a roster person to another family; their linked app seat moves with them. */
export const moveFamilyMember = adminMutation({
  args: { familyId: v.id("families"), key: v.string(), toFamilyId: v.id("families") },
  handler: async (ctx, { familyId, key, toFamilyId }) => {
    if (familyId === toFamilyId) return;
    const [family, target] = await Promise.all([loadFamily(ctx, familyId), loadFamily(ctx, toFamilyId)]);
    if (target.tripId !== family.tripId) fail("invalid", "family");
    const member = family.members.find((row) => row.key === key);
    if (!member) fail("not_found", "member");
    if (target.members.length >= ROSTER_MAX) fail("limit", "roster");
    // A key already used in the target family (possible in migrated data) gets a fresh one
    const nextKey = target.members.some((row) => row.key === key) ? freshKey(await tripFamilies(ctx, family.tripId)) : key;
    await ctx.db.patch(familyId, { members: family.members.filter((row) => row.key !== key) });
    await ctx.db.patch(toFamilyId, { members: [...target.members, { ...member, key: nextKey }] });
    for (const seat of await tripSeats(ctx, family.tripId)) {
      if (seat.familyId === familyId && seat.memberKey === key) await ctx.db.patch(seat._id, { familyId: toFamilyId, memberKey: nextKey });
    }
    await audit(ctx, "move_family_member", familyId, `${member.name}: ${family.name} -> ${target.name} in ${family.tripId}`);
  },
});

// ─── member seats ──────────────────────────────────────────────────

/**
 * The app seat's name, role and roster link. Linking a seat to a roster person takes that person's name (like
 * "that's me" in the app); renaming a linked seat renames the roster person too, so both always match.
 */
export const updateMember = adminMutation({
  args: {
    membershipId: v.id("memberships"),
    displayName: v.optional(v.string()),
    role: v.optional(v.union(v.literal("admin"), v.literal("member"), v.literal("kid"))),
    familyId: v.optional(v.union(v.id("families"), v.null())),
    memberKey: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, { membershipId, displayName, role, familyId, memberKey }) => {
    const seat = await ctx.db.get(membershipId);
    if (!seat) fail("not_found");
    const log: string[] = [];
    if (role !== undefined && role !== seat.role) {
      // The owner seat changes only through transferOwner
      if (seat.role === "owner") fail("forbidden", "owner_role");
      await ctx.db.patch(membershipId, { role });
      log.push(`role ${seat.role} -> ${role}`);
    }

    let nextFamily = seat.familyId;
    let nextKey = seat.memberKey;
    if (familyId !== undefined || memberKey !== undefined) {
      nextFamily = familyId !== undefined ? familyId : seat.familyId;
      nextKey = memberKey !== undefined ? memberKey : nextFamily === seat.familyId ? seat.memberKey : null;
      if (nextKey && !nextFamily) fail("invalid", "seat");
      let rosterName: string | null = null;
      if (nextFamily) {
        const family = await ctx.db.get(nextFamily);
        if (!family || family.tripId !== seat.tripId) fail("invalid", "family");
        if (nextKey) {
          const person = family.members.find((row) => row.key === nextKey);
          if (!person) fail("invalid", "seat");
          const taken = (await tripSeats(ctx, seat.tripId)).find((other) => other._id !== seat._id && other.familyId === nextFamily && other.memberKey === nextKey);
          if (taken) fail("invalid", "seat_taken");
          rosterName = person.name;
        }
      }
      if (nextFamily !== seat.familyId || nextKey !== seat.memberKey) {
        await ctx.db.patch(membershipId, { familyId: nextFamily, memberKey: nextKey });
        log.push(`seat -> ${nextFamily ?? "no family"}${nextKey ? `/${nextKey}` : ""}`);
        if (rosterName && displayName === undefined && rosterName !== seat.displayName) {
          await syncSeatName(ctx, { ...seat, familyId: nextFamily, memberKey: nextKey }, rosterName);
          log.push(`name ${seat.displayName} -> ${rosterName}`);
        }
      }
    }

    if (displayName !== undefined) {
      const clean = cleanName(displayName, nextKey ? ROSTER_NAME_MAX : 60);
      const fresh = (await ctx.db.get(membershipId))!;
      if (clean !== fresh.displayName) {
        if (nextFamily && nextKey) {
          // Linked to a roster person: rename both (renameRosterMember updates this seat too)
          await renameRosterMember(ctx, (await ctx.db.get(nextFamily))!, nextKey, clean);
        } else {
          await syncSeatName(ctx, fresh, clean);
        }
        log.push(`name ${fresh.displayName} -> ${clean}`);
      }
    }
    if (log.length) await audit(ctx, "update_member", membershipId, `${seat.displayName} in ${seat.tripId}: ${log.join("; ")}`);
  },
});

// ─── invites ───────────────────────────────────────────────────────

const INVITE_MAX_DAYS = 90;

function inviteLimits(role: Doc<"invites">["role"], maxUses: number | undefined, fallback: number) {
  // Kid-device links are for one family's kids (invites.create)
  if (role === "kid") return 3;
  return Math.min(100, Math.max(1, Math.round(maxUses ?? fallback)));
}

async function checkInviteFamily(ctx: QueryCtx, tripId: Id<"trips">, familyId: Id<"families"> | null | undefined) {
  if (!familyId) return;
  const family = await ctx.db.get(familyId);
  if (!family || family.tripId !== tripId) fail("invalid", "family");
}

export const createTripInvite = adminMutation({
  args: {
    tripId: v.id("trips"),
    role: inviteRole,
    familyId: v.union(v.id("families"), v.null()),
    days: v.number(),
    maxUses: v.optional(v.number()),
  },
  handler: async (ctx, { tripId, role, familyId, days, maxUses }) => {
    const trip = await loadTrip(ctx, tripId);
    await checkInviteFamily(ctx, tripId, familyId);
    const cleanDays = Math.min(INVITE_MAX_DAYS, Math.max(1, Math.round(days)));
    // Created in the owner's name, like the trip's own default links
    const code = await createInvite(ctx, tripId, trip.ownerId, { role, familyId, days: cleanDays, maxUses: inviteLimits(role, maxUses, 40) });
    await audit(ctx, "create_invite", tripId, `${code}: ${role}, ${cleanDays}d${familyId ? `, family ${familyId}` : ""}`);
    return code;
  },
});

export const updateInvite = adminMutation({
  args: {
    inviteId: v.id("invites"),
    role: v.optional(inviteRole),
    familyId: v.optional(v.union(v.id("families"), v.null())),
    /** ms; at most 90 days from now */
    expiresAt: v.optional(v.number()),
    maxUses: v.optional(v.number()),
    revoked: v.optional(v.boolean()),
  },
  handler: async (ctx, { inviteId, ...changes }) => {
    const invite = await ctx.db.get(inviteId);
    if (!invite) fail("not_found");
    const patch: Partial<Doc<"invites">> = {};
    const role = changes.role ?? invite.role;
    if (changes.role !== undefined && changes.role !== invite.role) patch.role = changes.role;
    if (changes.familyId !== undefined && changes.familyId !== invite.familyId) {
      await checkInviteFamily(ctx, invite.tripId, changes.familyId);
      patch.familyId = changes.familyId;
    }
    if (changes.expiresAt !== undefined && changes.expiresAt !== invite.expiresAt) {
      if (!Number.isFinite(changes.expiresAt) || changes.expiresAt > Date.now() + INVITE_MAX_DAYS * 86_400_000 + 3_600_000) fail("invalid", "expiresAt");
      patch.expiresAt = changes.expiresAt;
    }
    if (changes.maxUses !== undefined || patch.role) {
      const uses = inviteLimits(role, changes.maxUses, invite.maxUses);
      if (uses !== invite.maxUses) patch.maxUses = uses;
    }
    if (changes.revoked !== undefined && changes.revoked !== invite.revoked) patch.revoked = changes.revoked;
    if (!Object.keys(patch).length) return;
    await ctx.db.patch(inviteId, patch);
    await audit(ctx, "update_invite", inviteId, `${invite.code} in ${invite.tripId}: ${Object.entries(patch).map(([key, value]) => `${key}=${String(value)}`).join(", ")}`);
  },
});

// ─── new content ───────────────────────────────────────────────────

/** Checks an event audience against the trip's families and roster. */
export async function checkAudience(ctx: QueryCtx, tripId: Id<"trips">, audience: typeof participants.type) {
  if (audience.type === "all") return;
  const families = await tripFamilies(ctx, tripId);
  if (audience.type === "families") {
    const ids = new Set(families.map((family) => family._id as string));
    if (!audience.familyIds.length || audience.familyIds.some((id) => !ids.has(id))) fail("invalid", "participants");
  } else {
    const keys = new Set(families.flatMap((family) => family.members.map((member) => member.key)));
    if (!audience.memberIds.length || audience.memberIds.some((key) => !keys.has(key))) fail("invalid", "participants");
  }
}

/** Adds an event exactly like the app (validation, reminder); the group is pinged only when `notify` is set. */
export const createEvent = adminMutation({
  args: { tripId: v.id("trips"), input: eventInput, notify: v.optional(v.boolean()) },
  handler: async (ctx, { tripId, input, notify }) => {
    const trip = await loadTrip(ctx, tripId);
    await checkAudience(ctx, tripId, input.participants);
    const eventId = await insertEvent(ctx, trip, input, {}, { notify: Boolean(notify) });
    await ctx.db.patch(eventId, { source: "manual" });
    await audit(ctx, "create_event", eventId, `${input.title} (${input.day} ${input.startTime}) in ${tripId}${notify ? ", group notified" : ""}`);
    return eventId;
  },
});

const placeExtras = {
  favorite: v.optional(v.boolean()),
  stayFrom: v.optional(v.string()),
  stayTo: v.optional(v.string()),
};

export function checkStay(stayFrom: string | undefined, stayTo: string | undefined) {
  if (stayFrom && !DATE.test(stayFrom)) fail("invalid", "stayFrom");
  if (stayTo && !DATE.test(stayTo)) fail("invalid", "stayTo");
  if (stayFrom && stayTo && stayTo < stayFrom) fail("invalid", "stay_dates");
}

/** Adds a place like the app does (same validation, no duplicate names, photo lookup); returns the existing one by name. */
export const createPlace = adminMutation({
  args: { tripId: v.id("trips"), input: placeInput, ...placeExtras },
  handler: async (ctx, { tripId, input, favorite, stayFrom, stayTo }) => {
    await loadTrip(ctx, tripId);
    checkStay(stayFrom || undefined, stayTo || undefined);
    const result = await insertPlace(ctx, tripId, input, {});
    if (result.existed) return result;
    await ctx.db.patch(result.id, {
      source: "manual",
      ...(favorite ? { favorite: true } : {}),
      ...(stayFrom ? { stayFrom } : {}),
      ...(stayTo ? { stayTo } : {}),
    });
    await audit(ctx, "create_place", result.id, `${input.name} (${input.category}) in ${tripId}`);
    return result;
  },
});

export const expenseFields = {
  payerFamilyId: v.id("families"),
  description: v.string(),
  amount: v.number(),
  currency: v.string(),
  date: v.string(),
  participantFamilyIds: v.union(v.array(v.id("families")), v.null()),
  participantCounts: v.optional(v.record(v.string(), v.number())),
  kind: v.optional(v.union(v.literal("expense"), v.literal("settlement"))),
};

/** The app's expense rules (shared ExpenseInputSchema), plus a repayment's shape (from one family to another). */
export async function checkExpense(
  ctx: QueryCtx,
  tripId: Id<"trips">,
  value: { payerFamilyId: Id<"families">; description: string; amount: number; currency: string; date: string; participantFamilyIds: Id<"families">[] | null; participantCounts?: Record<string, number>; kind?: "expense" | "settlement" }
) {
  const parsed = ExpenseInputSchema.safeParse(value);
  if (!parsed.success) fail("invalid", parsed.error.issues[0]?.message);
  if (value.amount > 1e9) fail("invalid", "amount");
  const families = new Set((await tripFamilies(ctx, tripId)).map((family) => family._id as string));
  for (const id of [value.payerFamilyId, ...(value.participantFamilyIds ?? [])]) if (!families.has(id)) fail("invalid", "family");
  if (value.kind === "settlement") {
    const to = value.participantFamilyIds;
    if (!to || to.length !== 1 || to[0] === value.payerFamilyId || value.participantCounts) fail("invalid", "settlement");
  }
  return parsed.data.description;
}

export const createExpense = adminMutation({
  args: { tripId: v.id("trips"), ...expenseFields },
  handler: async (ctx, { tripId, kind, ...value }) => {
    await loadTrip(ctx, tripId);
    const currency = value.currency.trim().toUpperCase();
    const description = await checkExpense(ctx, tripId, { ...value, currency, kind });
    const expenseId = await ctx.db.insert("expenses", {
      tripId,
      payerFamilyId: value.payerFamilyId,
      description: description.slice(0, 200),
      amount: kind === "settlement" ? Math.round(value.amount * 100) / 100 : value.amount,
      currency,
      date: value.date,
      participantFamilyIds: value.participantFamilyIds,
      ...(value.participantCounts ? { participantCounts: value.participantCounts } : {}),
      ...(kind === "settlement" ? { kind: "settlement" as const } : {}),
      createdAt: Date.now(),
    });
    await audit(ctx, "create_expense", expenseId, `${description} ${value.amount} ${currency} in ${tripId}`);
    return expenseId;
  },
});

/** A poll like the app's (the group is pinged only when `notify` is set). Pinning makes it the group's ideas poll. */
export const createPoll = adminMutation({
  args: {
    tripId: v.id("trips"),
    question: v.string(),
    options: v.array(v.object({ label: v.string(), placeId: v.optional(v.union(v.id("places"), v.null())) })),
    pinned: v.optional(v.boolean()),
    closed: v.optional(v.boolean()),
    notify: v.optional(v.boolean()),
  },
  handler: async (ctx, { tripId, question, options, pinned, closed, notify }) => {
    await loadTrip(ctx, tripId);
    if (options.length < 1 || options.length > 30 || options.some((option) => !option.label.trim())) fail("invalid", "options");
    await checkPollPlaces(ctx, tripId, options);
    const pollId = await insertPoll(ctx, tripId, question.slice(0, 300), options, {}, { notify: Boolean(notify) });
    if (pinned) await pinOnly(ctx, tripId, pollId);
    if (closed) await ctx.db.patch(pollId, { closed: true });
    await audit(ctx, "create_poll", pollId, `${question.trim()} (${options.length} options) in ${tripId}`);
    return pollId;
  },
});

export async function checkPollPlaces(ctx: QueryCtx, tripId: Id<"trips">, options: { placeId?: Id<"places"> | null }[]) {
  for (const option of options) {
    if (!option.placeId) continue;
    const place = await ctx.db.get(option.placeId);
    if (!place || place.tripId !== tripId) fail("invalid", "place");
  }
}

/** The app keeps one pinned poll (the group's ideas list): pinning one unpins the rest. */
export async function pinOnly(ctx: MutationCtx, tripId: Id<"trips">, pollId: Id<"polls">) {
  const polls = await ctx.db.query("polls").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect();
  for (const poll of polls) {
    if (poll._id === pollId && !poll.pinned) await ctx.db.patch(poll._id, { pinned: true });
    if (poll._id !== pollId && poll.pinned) await ctx.db.patch(poll._id, { pinned: false });
  }
}

// ─── place pin lookup ──────────────────────────────────────────────

export const pinLookup = internalQuery({
  args: { placeId: v.id("places") },
  handler: async (ctx, { placeId }) => {
    await requirePlatformAdmin(ctx);
    const place = await ctx.db.get(placeId);
    if (!place) fail("not_found");
    const trip = (await ctx.db.get(place.tripId))!;
    return { name: place.name, address: place.address ?? "", region: regionOf(trip), bias: biasOf(trip), trip };
  },
});

export const setPin = internalMutation({
  args: { placeId: v.id("places"), lat: v.number(), lng: v.number(), address: v.optional(v.string()) },
  handler: async (ctx, { placeId, lat, lng, address }) => {
    const admin = await requirePlatformAdmin(ctx);
    const place = await ctx.db.get(placeId);
    if (!place) return;
    await ctx.db.patch(placeId, { lat, lng, ...(address ? { address } : {}) });
    await audit({ ...ctx, admin }, "locate_place", placeId, `${place.name} in ${place.tripId}: ${lat.toFixed(5)},${lng.toFixed(5)}`);
  },
});

/**
 * Moves a place's map pin from its name / address on Google Maps, like the app does after a place edit
 * (placesGeo.relocate). The address is filled only when the place has none. Returns whether a match was found.
 */
export const locatePlace = action({
  args: { placeId: v.id("places") },
  handler: async (ctx, { placeId }): Promise<{ found: boolean }> => {
    const place = await ctx.runQuery(internal.adminEdit.pinLookup, { placeId });
    const texts = [`${place.name} ${place.address}`.trim(), place.address, place.name].map((text) => text.trim().slice(0, 200)).filter((text, i, all) => text && all.indexOf(text) === i);
    for (const text of texts) {
      const geo = await geocodePlace(text, place.region, place.bias).catch(() => null);
      // A hit on another continent is a wrong guess, not the place
      if (geo && nearTrip(place.trip, geo)) {
        await ctx.runMutation(internal.adminEdit.setPin, { placeId, lat: geo.lat, lng: geo.lng, ...(!place.address && geo.address ? { address: geo.address } : {}) });
        return { found: true };
      }
    }
    return { found: false };
  },
});
