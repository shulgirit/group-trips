import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { scheduleReminder } from "./events";
import { fail } from "./lib/authz";
import { audit, dayKey, modelPrices, runCost } from "./lib/admin";
import { adminMutation, adminQuery } from "./lib/functions";
import { placeCategory } from "./lib/validators";
import { shiftTripDates } from "./trips";

/**
 * Admin panel — one trip: details, its sub-lists, edits and deletions (each audited), and "view as".
 * AI chat contents are private to their owner and are never returned here.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

async function loadTrip(ctx: QueryCtx, tripId: Id<"trips">) {
  const trip = await ctx.db.get(tripId);
  if (!trip) fail("not_found");
  return trip;
}

/** A row that must belong to a trip (returns it with its trip). */
async function loadOwned<T extends "events" | "places" | "expenses" | "polls" | "documents">(ctx: QueryCtx, id: Id<T>) {
  const row = (await ctx.db.get(id)) as Doc<T> | null;
  if (!row) fail("not_found");
  const trip = await loadTrip(ctx, (row as unknown as { tripId: Id<"trips"> }).tripId);
  return { row, trip };
}

const familyNames = async (ctx: QueryCtx, tripId: Id<"trips">) => {
  const families = await ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(100);
  return { families, nameOf: new Map(families.map((family) => [family._id as string, family.name])) };
};

// ─── reads ─────────────────────────────────────────────────────────

export const tripDetail = adminQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const trip = await ctx.db.get(tripId);
    if (!trip) return null;
    const [owner, seats, { families }, invites, counts] = await Promise.all([
      ctx.db.get(trip.ownerId),
      ctx.db.query("memberships").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(200),
      familyNames(ctx, tripId),
      ctx.db.query("invites").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(100),
      Promise.all([
        ctx.db.query("events").withIndex("by_trip_day", (q) => q.eq("tripId", tripId)).take(2000),
        ctx.db.query("places").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(2000),
        ctx.db.query("expenses").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(2000),
        ctx.db.query("polls").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(500),
        ctx.db.query("documents").withIndex("by_trip_visibility", (q) => q.eq("tripId", tripId)).take(500),
        ctx.db.query("chatSessions").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(1000),
      ]),
    ]);
    const [events, places, expenses, polls, documents, chats] = counts;
    const members = await Promise.all(
      seats
        .sort((a, b) => a.joinedAt - b.joinedAt)
        .map(async (seat) => {
          const user = await ctx.db.get(seat.userId);
          return {
            membershipId: seat._id,
            userId: seat.userId,
            displayName: seat.displayName,
            role: seat.role,
            guest: seat.guest,
            familyId: seat.familyId,
            memberKey: seat.memberKey,
            joinedAt: seat.joinedAt,
            lastOpenedAt: seat.lastOpenedAt ?? null,
            email: user?.email ?? null,
            accountName: user?.name ?? null,
            lastSeenAt: user?.lastSeenAt ?? null,
          };
        })
    );
    return {
      trip: {
        id: trip._id,
        name: trip.name,
        emoji: trip.emoji,
        destination: trip.destination.label,
        stops: trip.stops.map((stop) => ({ label: stop.label, country: stop.country ?? null, startDate: stop.startDate, endDate: stop.endDate })),
        startDate: trip.startDate,
        endDate: trip.endDate,
        timezone: trip.timezone,
        currency: trip.currency,
        status: trip.status,
        tentative: Boolean(trip.tentative),
        plannedFrom: trip.plannedFrom ?? null,
        groupKind: trip.groupKind,
        groupName: trip.groupName,
        coverImage: trip.coverImage,
        aiName: trip.ai.name,
        aiPreset: trip.ai.preset,
        membersCanDeletePlaces: trip.membersCanDeletePlaces,
        legacyKey: trip.legacyKey ?? null,
        createdAt: trip.createdAt,
        updatedAt: trip.updatedAt,
      },
      owner: owner ? { id: owner._id, name: owner.name, email: owner.email ?? null } : null,
      members,
      families: families.map((family) => ({
        id: family._id,
        name: family.name,
        color: family.color,
        members: family.members.map((member) => ({
          key: member.key,
          name: member.name,
          kid: Boolean(member.kid),
          age: member.age ?? null,
          linkedMembershipId: seats.find((seat) => seat.familyId === family._id && seat.memberKey === member.key)?._id ?? null,
        })),
      })),
      invites: invites.map((invite) => ({
        code: invite.code,
        role: invite.role,
        uses: invite.uses,
        maxUses: invite.maxUses,
        expiresAt: invite.expiresAt,
        revoked: invite.revoked,
      })),
      counts: {
        events: events.length,
        places: places.length,
        expenses: expenses.length,
        polls: polls.length,
        documents: documents.length,
        chats: chats.length,
      },
    };
  },
});

export const tripEvents = adminQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const events = await ctx.db.query("events").withIndex("by_trip_day", (q) => q.eq("tripId", tripId)).take(2000);
    return events.map((event) => ({
      id: event._id,
      title: event.title,
      emoji: event.emoji ?? null,
      day: event.day,
      startTime: event.startTime,
      durationMin: event.durationMin,
      notes: event.notes ?? "",
      participants: event.participants.type,
      placeId: event.placeId,
      source: event.source ?? null,
      createdByName: event.createdByName ?? null,
      reminderScheduled: Boolean(event.reminderJobId),
      createdAt: event.createdAt,
    }));
  },
});

export const tripPlaces = adminQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const places = await ctx.db.query("places").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(2000);
    return places
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((place) => ({
        id: place._id,
        name: place.name,
        category: place.category,
        area: place.area ?? "",
        address: place.address ?? "",
        lat: place.lat ?? null,
        lng: place.lng ?? null,
        website: place.website ?? "",
        summary: place.summary ?? "",
        source: place.source ?? null,
        favorite: Boolean(place.favorite),
        stayFrom: place.stayFrom ?? null,
        stayTo: place.stayTo ?? null,
        createdByName: place.createdByName ?? null,
        createdAt: place.createdAt,
      }));
  },
});

export const tripExpenses = adminQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const [expenses, { nameOf }] = await Promise.all([
      ctx.db.query("expenses").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(2000),
      familyNames(ctx, tripId),
    ]);
    return expenses.map((expense) => ({
      id: expense._id,
      description: expense.description,
      amount: expense.amount,
      currency: expense.currency,
      date: expense.date,
      kind: expense.kind ?? "expense",
      payer: nameOf.get(expense.payerFamilyId) ?? "?",
      participants: expense.participantFamilyIds === null ? "everyone" : expense.participantFamilyIds.map((id) => nameOf.get(id) ?? "?").join(", "),
      createdAt: expense.createdAt,
    }));
  },
});

export const tripPolls = adminQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const polls = await ctx.db.query("polls").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(500);
    return Promise.all(
      polls
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(async (poll) => {
          const votes = await ctx.db.query("pollVotes").withIndex("by_poll", (q) => q.eq("pollId", poll._id)).take(500);
          return {
            id: poll._id,
            question: poll.question,
            closed: poll.closed,
            pinned: poll.pinned,
            createdAt: poll.createdAt,
            votes: votes.length,
            options: poll.options.map((option) => ({ id: option.id, label: option.label, votes: votes.filter((vote) => vote.optionId === option.id).length })),
          };
        })
    );
  },
});

/** Metadata only. Shared files get a link; a private file's link needs openDocument (audited). */
export const tripDocuments = adminQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const docs = await ctx.db.query("documents").withIndex("by_trip_visibility", (q) => q.eq("tripId", tripId)).take(500);
    return Promise.all(
      docs
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(async (doc) => ({
          id: doc._id,
          name: doc.name,
          ownerName: doc.ownerName,
          ownerId: doc.ownerId,
          visibility: doc.visibility,
          contentType: doc.contentType,
          size: doc.size,
          createdAt: doc.createdAt,
          url: doc.visibility === "shared" ? await ctx.storage.getUrl(doc.storageId) : null,
        }))
    );
  },
});

/** A private document's download link — deliberately a mutation so every look is in the audit log. */
export const openDocument = adminMutation({
  args: { documentId: v.id("documents") },
  handler: async (ctx, { documentId }) => {
    const { row } = await loadOwned(ctx, documentId);
    const url = await ctx.storage.getUrl(row.storageId);
    if (!url) fail("not_found");
    if (row.visibility === "private") await audit(ctx, "open_private_document", documentId, `${row.name} (owner ${row.ownerName})`);
    return url;
  },
});

/** AI guide usage of one trip: replies, tokens, estimated cost, monthly quota rows. No message text. */
export const tripAi = adminQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const [runs, usage, sessions, prices] = await Promise.all([
      ctx.db.query("aiRuns").withIndex("by_trip", (q) => q.eq("tripId", tripId)).order("desc").take(2000),
      ctx.db.query("usage").withIndex("by_trip_month", (q) => q.eq("tripId", tripId)).take(24),
      ctx.db.query("chatSessions").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(1000),
      modelPrices(ctx),
    ]);
    const byDay = new Map<string, { replies: number; cost: number }>();
    let cost = 0;
    for (const run of runs) {
      const c = runCost(prices, run.model, run.promptTokens, run.completionTokens);
      cost += c;
      const day = dayKey(run.createdAt);
      const entry = byDay.get(day) ?? { replies: 0, cost: 0 };
      entry.replies++;
      entry.cost += c;
      byDay.set(day, entry);
    }
    return {
      replies: runs.length,
      failed: runs.filter((run) => !run.ok).length,
      promptTokens: runs.reduce((sum, run) => sum + run.promptTokens, 0),
      completionTokens: runs.reduce((sum, run) => sum + run.completionTokens, 0),
      estimatedCostUsd: cost,
      chatSessions: sessions.length,
      chatOwners: new Set(sessions.map((session) => session.ownerId)).size,
      usage: usage.map((row) => ({ month: row.month, aiCalls: row.aiCalls, bookingImports: row.bookingImports })),
      days: [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, entry]) => ({ day, ...entry })),
      recent: runs.slice(0, 30).map((run) => ({
        at: run.createdAt,
        ok: run.ok,
        model: run.model,
        totalMs: run.totalMs,
        tools: run.tools,
        promptTokens: run.promptTokens,
        completionTokens: run.completionTokens,
      })),
    };
  },
});

// ─── trip edits ────────────────────────────────────────────────────

function validTimezone(timezone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export const updateTrip = adminMutation({
  args: {
    tripId: v.id("trips"),
    name: v.optional(v.string()),
    destination: v.optional(v.string()),
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    timezone: v.optional(v.string()),
    currency: v.optional(v.string()),
    status: v.optional(v.union(v.literal("active"), v.literal("archived"))),
  },
  handler: async (ctx, { tripId, ...changes }) => {
    const trip = await loadTrip(ctx, tripId);
    const log: string[] = [];
    // Moving the start shifts the whole trip (stops, events, stays, reminders) — the app's own rule
    if (changes.startDate !== undefined && changes.startDate !== trip.startDate) {
      if (!DATE.test(changes.startDate)) fail("invalid", "startDate");
      const delta = await shiftTripDates(ctx, tripId, changes.startDate);
      log.push(`startDate ${trip.startDate} -> ${changes.startDate} (shifted ${delta}d)`);
    }
    const current = (await ctx.db.get(tripId))!;
    const patch: Partial<Doc<"trips">> = {};
    const stops = current.stops.map((stop) => ({ ...stop }));
    if (changes.name !== undefined) {
      const name = changes.name.trim().slice(0, 80);
      if (!name) fail("invalid", "name");
      if (name !== current.name) {
        patch.name = name;
        log.push(`name ${current.name} -> ${name}`);
      }
    }
    if (changes.destination !== undefined) {
      const label = changes.destination.trim().slice(0, 80);
      if (!label) fail("invalid", "destination");
      if (label !== current.destination.label) {
        // The destination is the first stop (the organizer's next edit rebuilds it from there)
        patch.destination = { ...current.destination, label };
        if (stops[0]) stops[0].label = label;
        log.push(`destination ${current.destination.label} -> ${label}`);
      }
    }
    if (changes.endDate !== undefined && changes.endDate !== current.endDate) {
      const last = stops[stops.length - 1];
      if (!DATE.test(changes.endDate) || !last || changes.endDate < last.startDate) fail("invalid", "endDate");
      last.endDate = changes.endDate;
      patch.endDate = changes.endDate;
      log.push(`endDate ${current.endDate} -> ${changes.endDate}`);
    }
    if (changes.timezone !== undefined && changes.timezone !== current.timezone) {
      if (!validTimezone(changes.timezone)) fail("invalid", "timezone");
      patch.timezone = changes.timezone;
      if (stops[0]) stops[0].timezone = changes.timezone;
      log.push(`timezone ${current.timezone} -> ${changes.timezone}`);
    }
    if (changes.currency !== undefined && changes.currency.toUpperCase() !== current.currency) {
      const currency = changes.currency.toUpperCase();
      if (!/^[A-Z]{3}$/.test(currency)) fail("invalid", "currency");
      patch.currency = currency;
      if (stops[0]) stops[0].currency = currency;
      log.push(`currency ${current.currency} -> ${currency}`);
    }
    if (changes.status !== undefined && changes.status !== current.status) {
      if (current.status === "draft" && changes.status === "active") fail("invalid", "draft_goes_live_in_app");
      patch.status = changes.status;
      log.push(`status ${current.status} -> ${changes.status}`);
    }
    if (Object.keys(patch).length) await ctx.db.patch(tripId, { ...patch, stops, updatedAt: Date.now() });
    if (patch.timezone) {
      // Reminder times are wall-clock in the trip's zone
      const fresh = (await ctx.db.get(tripId))!;
      const events = await ctx.db.query("events").withIndex("by_trip_day", (q) => q.eq("tripId", tripId)).take(2000);
      for (const event of events) await scheduleReminder(ctx, fresh, event._id);
    }
    if (log.length) await audit(ctx, "update_trip", tripId, log.join("; "));
    return { changed: log.length };
  },
});

export const transferOwner = adminMutation({
  args: { tripId: v.id("trips"), membershipId: v.id("memberships") },
  handler: async (ctx, { tripId, membershipId }) => {
    const trip = await loadTrip(ctx, tripId);
    const next = await ctx.db.get(membershipId);
    if (!next || next.tripId !== tripId) fail("not_found");
    if (next.userId === trip.ownerId) return;
    if (next.guest) fail("invalid", "guest_cannot_own");
    const previous = await ctx.db
      .query("memberships")
      .withIndex("by_trip_user", (q) => q.eq("tripId", tripId).eq("userId", trip.ownerId))
      .unique();
    if (previous) await ctx.db.patch(previous._id, { role: "admin" });
    await ctx.db.patch(next._id, { role: "owner" });
    await ctx.db.patch(tripId, { ownerId: next.userId, updatedAt: Date.now() });
    await audit(ctx, "transfer_owner", tripId, `owner -> ${next.displayName} (${next.userId}); previous owner is now admin`);
  },
});

async function loadSeat(ctx: MutationCtx, membershipId: Id<"memberships">) {
  const seat = await ctx.db.get(membershipId);
  if (!seat) fail("not_found");
  return seat;
}

export const updateMembership = adminMutation({
  args: { membershipId: v.id("memberships"), role: v.union(v.literal("admin"), v.literal("member"), v.literal("kid")) },
  handler: async (ctx, { membershipId, role }) => {
    const seat = await loadSeat(ctx, membershipId);
    // The owner seat changes only through transferOwner
    if (seat.role === "owner") fail("forbidden", "owner_role");
    if (seat.role === role) return;
    await ctx.db.patch(membershipId, { role });
    await audit(ctx, "update_membership", membershipId, `${seat.displayName} in ${seat.tripId}: ${seat.role} -> ${role}`);
  },
});

/** Same as an organizer removing someone: the seat goes, and their personal data in the trip with it. */
export const removeMember = adminMutation({
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, { membershipId }) => {
    const seat = await loadSeat(ctx, membershipId);
    if (seat.role === "owner") fail("forbidden", "owner_cannot_leave");
    await ctx.db.delete(membershipId);
    await ctx.scheduler.runAfter(0, internal.purge.userFromTrip, { tripId: seat.tripId, userId: seat.userId });
    await audit(ctx, "remove_member", membershipId, `${seat.displayName} (${seat.userId}) from ${seat.tripId}`);
  },
});

// ─── trip content: edit / delete ───────────────────────────────────

export const updateEvent = adminMutation({
  args: {
    eventId: v.id("events"),
    title: v.optional(v.string()),
    day: v.optional(v.string()),
    startTime: v.optional(v.string()),
    durationMin: v.optional(v.union(v.number(), v.null())),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, { eventId, ...changes }) => {
    const { row, trip } = await loadOwned(ctx, eventId);
    if (changes.title !== undefined && !changes.title.trim()) fail("invalid", "title");
    if (changes.day !== undefined && !DATE.test(changes.day)) fail("invalid", "day");
    if (changes.startTime !== undefined && !TIME.test(changes.startTime)) fail("invalid", "startTime");
    if (changes.durationMin != null && (!Number.isInteger(changes.durationMin) || changes.durationMin <= 0)) fail("invalid", "durationMin");
    await ctx.db.patch(eventId, {
      ...(changes.title !== undefined ? { title: changes.title.trim().slice(0, 200) } : {}),
      ...(changes.day !== undefined ? { day: changes.day } : {}),
      ...(changes.startTime !== undefined ? { startTime: changes.startTime } : {}),
      ...(changes.durationMin !== undefined ? { durationMin: changes.durationMin } : {}),
      ...(changes.notes !== undefined ? { notes: changes.notes.slice(0, 2000) } : {}),
    });
    await scheduleReminder(ctx, trip, eventId);
    await audit(ctx, "update_event", eventId, `${row.title} in ${trip._id}: ${Object.keys(changes).join(", ")}`);
  },
});

export const deleteEvent = adminMutation({
  args: { eventId: v.id("events") },
  handler: async (ctx, { eventId }) => {
    const { row, trip } = await loadOwned(ctx, eventId);
    if (row.reminderJobId) await ctx.scheduler.cancel(row.reminderJobId);
    await ctx.db.delete(eventId);
    await audit(ctx, "delete_event", eventId, `${row.title} (${row.day} ${row.startTime}) in ${trip._id}`);
  },
});

export const updatePlace = adminMutation({
  args: {
    placeId: v.id("places"),
    name: v.optional(v.string()),
    category: v.optional(placeCategory),
    area: v.optional(v.string()),
    address: v.optional(v.string()),
    website: v.optional(v.string()),
    summary: v.optional(v.string()),
  },
  handler: async (ctx, { placeId, ...changes }) => {
    const { row, trip } = await loadOwned(ctx, placeId);
    if (changes.name !== undefined && !changes.name.trim()) fail("invalid", "name");
    if (changes.website && !/^https?:\/\//.test(changes.website.trim())) fail("invalid", "website");
    const text = (value: string | undefined, max: number) => (value === undefined ? undefined : value.trim().slice(0, max) || undefined);
    const patch: Partial<Doc<"places">> = {};
    if (changes.name !== undefined) patch.name = changes.name.trim().slice(0, 200);
    if (changes.category !== undefined) patch.category = changes.category;
    for (const [key, max] of [["area", 120], ["address", 300], ["website", 500], ["summary", 2000]] as const) {
      if (changes[key] !== undefined) patch[key] = text(changes[key], max);
    }
    await ctx.db.patch(placeId, patch);
    await audit(ctx, "update_place", placeId, `${row.name} in ${trip._id}: ${Object.keys(changes).join(", ")}`);
  },
});

/** Like places.remove: events keep their slot and just lose the link. */
export const deletePlace = adminMutation({
  args: { placeId: v.id("places") },
  handler: async (ctx, { placeId }) => {
    const { row, trip } = await loadOwned(ctx, placeId);
    const linked = await ctx.db.query("events").withIndex("by_place", (q) => q.eq("placeId", placeId)).collect();
    for (const event of linked) await ctx.db.patch(event._id, { placeId: null });
    await ctx.db.delete(placeId);
    await audit(ctx, "delete_place", placeId, `${row.name} in ${trip._id}`);
  },
});

export const updateExpense = adminMutation({
  args: {
    expenseId: v.id("expenses"),
    description: v.optional(v.string()),
    amount: v.optional(v.number()),
    currency: v.optional(v.string()),
    date: v.optional(v.string()),
  },
  handler: async (ctx, { expenseId, ...changes }) => {
    const { row, trip } = await loadOwned(ctx, expenseId);
    if (changes.amount !== undefined && (!Number.isFinite(changes.amount) || changes.amount <= 0 || changes.amount > 1e9)) fail("invalid", "amount");
    if (changes.currency !== undefined && !/^[A-Z]{3}$/.test(changes.currency.toUpperCase())) fail("invalid", "currency");
    if (changes.date !== undefined && !DATE.test(changes.date)) fail("invalid", "date");
    if (changes.description !== undefined && !changes.description.trim()) fail("invalid", "description");
    await ctx.db.patch(expenseId, {
      ...(changes.description !== undefined ? { description: changes.description.trim().slice(0, 200) } : {}),
      ...(changes.amount !== undefined ? { amount: changes.amount } : {}),
      ...(changes.currency !== undefined ? { currency: changes.currency.toUpperCase() } : {}),
      ...(changes.date !== undefined ? { date: changes.date } : {}),
    });
    await audit(ctx, "update_expense", expenseId, `${row.description} ${row.amount} ${row.currency} in ${trip._id}: ${Object.keys(changes).join(", ")}`);
  },
});

export const deleteExpense = adminMutation({
  args: { expenseId: v.id("expenses") },
  handler: async (ctx, { expenseId }) => {
    const { row, trip } = await loadOwned(ctx, expenseId);
    await ctx.db.delete(expenseId);
    await audit(ctx, "delete_expense", expenseId, `${row.description} ${row.amount} ${row.currency} in ${trip._id}`);
  },
});

export const updatePoll = adminMutation({
  args: { pollId: v.id("polls"), question: v.optional(v.string()), closed: v.optional(v.boolean()), pinned: v.optional(v.boolean()) },
  handler: async (ctx, { pollId, ...changes }) => {
    const { row, trip } = await loadOwned(ctx, pollId);
    if (changes.question !== undefined && !changes.question.trim()) fail("invalid", "question");
    await ctx.db.patch(pollId, {
      ...(changes.question !== undefined ? { question: changes.question.trim().slice(0, 300) } : {}),
      ...(changes.closed !== undefined ? { closed: changes.closed } : {}),
      ...(changes.pinned !== undefined ? { pinned: changes.pinned } : {}),
    });
    await audit(ctx, "update_poll", pollId, `${row.question} in ${trip._id}: ${Object.keys(changes).join(", ")}`);
  },
});

/** Like polls.remove: the votes go with it. */
export const deletePoll = adminMutation({
  args: { pollId: v.id("polls") },
  handler: async (ctx, { pollId }) => {
    const { row, trip } = await loadOwned(ctx, pollId);
    const votes = await ctx.db.query("pollVotes").withIndex("by_poll", (q) => q.eq("pollId", pollId)).collect();
    for (const vote of votes) await ctx.db.delete(vote._id);
    await ctx.db.delete(pollId);
    await audit(ctx, "delete_poll", pollId, `${row.question} (${votes.length} votes) in ${trip._id}`);
  },
});

export const updateDocument = adminMutation({
  args: { documentId: v.id("documents"), name: v.optional(v.string()) },
  handler: async (ctx, { documentId, name }) => {
    const { row, trip } = await loadOwned(ctx, documentId);
    if (name === undefined) return;
    const clean = name.trim().slice(0, 200);
    if (!clean) fail("invalid", "name");
    await ctx.db.patch(documentId, { name: clean });
    await audit(ctx, "update_document", documentId, `${row.name} -> ${clean} in ${trip._id}`);
  },
});

/** Like documents.remove: the stored file goes too. */
export const deleteDocument = adminMutation({
  args: { documentId: v.id("documents") },
  handler: async (ctx, { documentId }) => {
    const { row, trip } = await loadOwned(ctx, documentId);
    await ctx.storage.delete(row.storageId);
    await ctx.db.delete(documentId);
    await audit(ctx, "delete_document", documentId, `${row.name} (${row.visibility}, owner ${row.ownerName}) in ${trip._id}`);
  },
});

// ─── view as ───────────────────────────────────────────────────────

/**
 * What one member sees in the app, read-only: the same server rules as the trip queries (shared documents
 * plus only their own private ones). Their AI chats are private and are not included — only a count.
 */
export const viewAs = adminQuery({
  args: { tripId: v.id("trips"), membershipId: v.id("memberships") },
  handler: async (ctx, { tripId, membershipId }) => {
    const trip = await loadTrip(ctx, tripId);
    const seat = await ctx.db.get(membershipId);
    if (!seat || seat.tripId !== tripId) fail("not_found");
    const userId = seat.userId;
    const [seats, { families, nameOf }, events, places, expenses, polls, shared, mine, chats] = await Promise.all([
      ctx.db.query("memberships").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(200),
      familyNames(ctx, tripId),
      ctx.db.query("events").withIndex("by_trip_day", (q) => q.eq("tripId", tripId)).take(2000),
      ctx.db.query("places").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(2000),
      ctx.db.query("expenses").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(2000),
      ctx.db.query("polls").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(500),
      ctx.db.query("documents").withIndex("by_trip_visibility", (q) => q.eq("tripId", tripId).eq("visibility", "shared")).take(500),
      ctx.db.query("documents").withIndex("by_trip_owner", (q) => q.eq("tripId", tripId).eq("ownerId", userId)).take(500),
      ctx.db.query("chatSessions").withIndex("by_trip_owner", (q) => q.eq("tripId", tripId).eq("ownerId", userId)).take(500),
    ]);
    const organizer = seat.role === "owner" || seat.role === "admin";
    const adult = seat.role !== "kid";
    const pollRows = await Promise.all(
      polls
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt)
        .map(async (poll) => {
          const votes = await ctx.db.query("pollVotes").withIndex("by_poll", (q) => q.eq("pollId", poll._id)).take(500);
          return {
            id: poll._id,
            question: poll.question,
            closed: poll.closed,
            pinned: poll.pinned,
            myVote: poll.options.find((option) => option.id === votes.find((vote) => vote.userId === userId)?.optionId)?.label ?? null,
            options: poll.options.map((option) => ({ label: option.label, votes: votes.filter((vote) => vote.optionId === option.id).length })),
          };
        })
    );
    const family = seat.familyId ? families.find((row) => row._id === seat.familyId) : undefined;
    const participates = (event: Doc<"events">) =>
      event.participants.type === "all" ||
      (event.participants.type === "families" && seat.familyId !== null && event.participants.familyIds.includes(seat.familyId)) ||
      (event.participants.type === "members" && seat.memberKey !== null && event.participants.memberIds.includes(seat.memberKey));
    return {
      as: { displayName: seat.displayName, role: seat.role, guest: seat.guest, family: family?.name ?? null },
      // A tentative (AI-planned) trip is only visible to its creator
      visible: !trip.tentative || trip.ownerId === userId,
      can: {
        editTrip: organizer,
        manageMembers: organizer,
        deletePlaces: organizer || (adult && trip.membersCanDeletePlaces),
        importBookings: adult,
        aiChangesSchedule: adult,
      },
      trip: {
        name: trip.name,
        emoji: trip.emoji,
        destination: trip.destination.label,
        startDate: trip.startDate,
        endDate: trip.endDate,
        status: trip.status,
        aiName: trip.ai.name,
      },
      members: seats.sort((a, b) => a.joinedAt - b.joinedAt).map((row) => ({ displayName: row.displayName, role: row.role, isMe: row._id === seat._id })),
      families: families.map((row) => ({ name: row.name, members: row.members.map((member) => member.name) })),
      events: events.map((event) => ({
        id: event._id,
        title: event.title,
        emoji: event.emoji ?? null,
        day: event.day,
        startTime: event.startTime,
        durationMin: event.durationMin,
        mine: participates(event),
      })),
      places: places.map((place) => ({ id: place._id, name: place.name, category: place.category, area: place.area ?? "" })),
      expenses: expenses.map((expense) => ({
        id: expense._id,
        description: expense.description,
        amount: expense.amount,
        currency: expense.currency,
        date: expense.date,
        payer: nameOf.get(expense.payerFamilyId) ?? "?",
      })),
      polls: pollRows,
      documents: [...shared, ...mine.filter((doc) => doc.visibility === "private")]
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((doc) => ({ id: doc._id, name: doc.name, visibility: doc.visibility, ownerName: doc.ownerName, mine: doc.ownerId === userId, size: doc.size })),
      // Private to the member: never the contents
      chatSessionCount: chats.length,
    };
  },
});
