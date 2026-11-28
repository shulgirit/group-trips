import { FAMILY_COLORS, randomId } from "@together/shared/trip-doc";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { fail, isAdmin } from "./lib/authz";
import { tripMutation, tripQuery } from "./lib/functions";

/** The group's families with their roster (the trip wizard edits them in bulk; organizers also edit one family here). */
export const list = tripQuery({
  args: {},
  handler: async (ctx) =>
    ctx.db
      .query("families")
      .withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId))
      .collect(),
});

const KEY = /^[a-z0-9-]{2,40}$/;
const MAX_FAMILIES = 20;
const MAX_MEMBERS = 15;

/**
 * Organizers: add or edit one family (name and people) without going through the whole trip wizard, so it also works
 * for open-ended trips. A person removed here who had claimed that seat keeps their trip membership, unlinked from it.
 */
export const save = tripMutation({
  args: {
    familyId: v.optional(v.id("families")),
    name: v.string(),
    members: v.array(
      v.object({
        key: v.optional(v.string()),
        name: v.string(),
        kid: v.optional(v.boolean()),
        age: v.optional(v.union(v.number(), v.null())),
      })
    ),
  },
  handler: async (ctx, { familyId, name, members }) => {
    if (!isAdmin(ctx.member)) fail("forbidden");
    const cleanName = name.trim();
    if (!cleanName || cleanName.length > 40) fail("invalid", "family_name");
    const people = members
      .map((member) => ({ ...member, name: member.name.trim() }))
      .filter((member) => member.name.length > 0);
    if (people.length === 0) fail("invalid", "family_empty");
    if (people.length > MAX_MEMBERS) fail("invalid", "family_too_big");

    const existing = await ctx.db
      .query("families")
      .withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId))
      .collect();
    const current = familyId ? existing.find((family) => family._id === familyId) : undefined;
    if (familyId && !current) fail("not_found");
    if (!current && existing.length >= MAX_FAMILIES) fail("invalid", "too_many_families");

    const knownKeys = new Set(current?.members.map((member) => member.key) ?? []);
    const used = new Set<string>();
    const rows = people.map((member) => {
      if (member.name.length > 30) fail("invalid", "member_name");
      // Keep the key of a person who was already there (seats, expenses and walks point at it); new people get one
      let key = member.key && KEY.test(member.key) && knownKeys.has(member.key) && !used.has(member.key) ? member.key : "";
      while (!key || used.has(key)) key = `m-${randomId(8).toLowerCase()}`;
      used.add(key);
      const age = member.kid && typeof member.age === "number" && Number.isFinite(member.age) ? Math.min(Math.max(Math.round(member.age), 0), 17) : null;
      return { key, name: member.name, ...(member.kid ? { kid: true } : {}), ...(age !== null ? { age } : {}) };
    });

    if (current) {
      await ctx.db.patch(current._id, { name: cleanName, members: rows });
      // Seats of removed people: the member stays in the trip, just not linked to a roster person
      const removed = new Set([...knownKeys].filter((key) => !used.has(key)));
      if (removed.size) {
        const seats = await ctx.db
          .query("memberships")
          .withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId))
          .collect();
        for (const seat of seats) if (seat.familyId === current._id && seat.memberKey && removed.has(seat.memberKey)) await ctx.db.patch(seat._id, { memberKey: null });
      }
      await ctx.db.patch(ctx.tripId, { updatedAt: Date.now() });
      return current._id;
    }

    const order = existing.reduce((max, family) => Math.max(max, family.order), -1) + 1;
    const taken = new Set(existing.map((family) => family.key));
    let key = "";
    while (!key || taken.has(key)) key = `f-${randomId(8).toLowerCase()}`;
    const id = await ctx.db.insert("families", {
      tripId: ctx.tripId,
      key,
      name: cleanName,
      color: FAMILY_COLORS[existing.length % FAMILY_COLORS.length],
      order,
      members: rows,
    });
    await ctx.db.patch(ctx.tripId, { updatedAt: Date.now() });
    return id;
  },
});

/**
 * Organizers: remove a family. Refused while expenses or walked km point at it (they'd lose their payer/credit);
 * people who joined as that family stay in the trip without a family.
 */
export const remove = tripMutation({
  args: { familyId: v.id("families") },
  handler: async (ctx, { familyId }) => {
    if (!isAdmin(ctx.member)) fail("forbidden");
    const family = await ctx.db.get(familyId);
    if (!family || family.tripId !== ctx.tripId) fail("not_found");
    const id: Id<"families"> = familyId;

    const expenses = await ctx.db
      .query("expenses")
      .withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId))
      .collect();
    if (expenses.some((expense) => expense.payerFamilyId === id || expense.participantFamilyIds?.includes(id))) fail("invalid", "family_in_use");
    const walks = await ctx.db
      .query("trailWalks")
      .withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId))
      .collect();
    if (walks.some((walk) => walk.familyIds.includes(id))) fail("invalid", "family_in_use");

    const outings = await ctx.db
      .query("trailOutings")
      .withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId))
      .collect();
    for (const outing of outings) if (outing.familyIds.includes(id)) await ctx.db.patch(outing._id, { familyIds: outing.familyIds.filter((other) => other !== id) });
    const seats = await ctx.db
      .query("memberships")
      .withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId))
      .collect();
    for (const seat of seats) if (seat.familyId === id) await ctx.db.patch(seat._id, { familyId: null, memberKey: null });
    // Family invite links fall back to "choose your family"; photos stay, without the family tag
    const invites = await ctx.db
      .query("invites")
      .withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId))
      .collect();
    for (const invite of invites) if (invite.familyId === id) await ctx.db.patch(invite._id, { familyId: null });
    const photos = await ctx.db
      .query("trailPhotos")
      .withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId))
      .collect();
    for (const photo of photos) if (photo.familyId === id) await ctx.db.patch(photo._id, { familyId: null });
    await ctx.db.delete(id);
    await ctx.db.patch(ctx.tripId, { updatedAt: Date.now() });
  },
});
