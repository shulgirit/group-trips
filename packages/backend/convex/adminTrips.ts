import { BOT_AVATARS } from "@together/shared/avatars";
import { EventInputSchema, ExpenseInputSchema, PlaceInputSchema } from "@together/shared/schemas";
import { AiInputSchema, HomeBaseSchema, StopSchema } from "@together/shared/trip-schemas";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { scheduleReminder } from "./events";
import { fail } from "./lib/authz";
import { checkAudience, checkExpense, checkPollPlaces, checkStay, pinOnly } from "./adminEdit";
import { audit, dayKey, modelPrices, runCost } from "./lib/admin";
import { adminMutation, adminQuery } from "./lib/functions";
import { tripStorageTotals } from "./lib/photos";
import { aiPreset, groupKind, homeBase, participants, placeCategory, stop } from "./lib/validators";
import { createInvite, shiftTripDates } from "./trips";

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
      /** Everything the edit forms need, in the stored shape */
      settings: {
        stops: trip.stops,
        currencies: trip.currencies ?? null,
        mainCurrency: trip.mainCurrency ?? null,
        rateOverrides: Object.entries(trip.rateOverrides ?? {}).map(([code, rate]) => ({ code, rate })),
        homeBase: trip.homeBase,
        departureAt: trip.departureAt ?? null,
        departureNote: trip.departureNote ?? "",
        aboutUs: trip.aboutUs ?? "",
        datesApproximate: Boolean(trip.datesApproximate),
        ai: {
          name: trip.ai.name,
          emoji: trip.ai.emoji,
          preset: trip.ai.preset,
          rules: trip.ai.rules,
          customRules: trip.ai.customRules,
          customPrompt: trip.ai.customPrompt ?? "",
          avatarBot: trip.ai.avatar?.kind === "bot" ? trip.ai.avatar.id : null,
          avatarUrl: trip.ai.avatar?.kind === "file" ? await ctx.storage.getUrl(trip.ai.avatar.storageId) : null,
        },
      },
      owner: owner ? { id: owner._id, name: owner.name, email: owner.email ?? null } : null,
      members,
      families: families.map((family) => ({
        id: family._id,
        name: family.name,
        color: family.color,
        order: family.order,
        members: family.members.map((member) => ({
          key: member.key,
          name: member.name,
          kid: Boolean(member.kid),
          age: member.age ?? null,
          linkedMembershipId: seats.find((seat) => seat.familyId === family._id && seat.memberKey === member.key)?._id ?? null,
        })),
      })),
      invites: invites.map((invite) => ({
        id: invite._id,
        familyId: invite.familyId,
        createdAt: invite.createdAt,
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
      audience: event.participants,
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
        bookingUrl: place.bookingUrl ?? "",
        imageUrl: place.imageUrl ?? "",
        sourceUrl: place.sourceUrl ?? "",
        openingHours: place.openingHours ?? "",
        priceNotes: place.priceNotes ?? "",
        tips: place.tips ?? "",
        reviewsSummary: place.reviewsSummary ?? "",
        popularDishes: place.popularDishes ?? "",
        recommendedDurationMin: place.recommendedDurationMin ?? null,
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
      participants:
        expense.participantFamilyIds === null
          ? "everyone"
          : expense.participantFamilyIds.map((id) => `${nameOf.get(id) ?? "?"}${expense.participantCounts?.[id] ? ` ×${expense.participantCounts[id]}` : ""}`).join(", "),
      payerFamilyId: expense.payerFamilyId,
      participantFamilyIds: expense.participantFamilyIds,
      participantCounts: expense.participantCounts ?? null,
      settledByName: expense.settledByName ?? null,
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
            options: poll.options.map((option) => {
              const mine = votes.filter((vote) => vote.optionId === option.id);
              return { id: option.id, label: option.label, placeId: option.placeId ?? null, votes: mine.length, voters: mine.map((vote) => vote.name || "?") };
            }),
          };
        })
    );
  },
});

/** Metadata only. Shared files get a link; a private file's link needs openDocument (audited). */
/** File storage one trip uses: photos (gallery + route; older photos estimated) and documents. */
export const tripStorage = adminQuery({
  args: { tripId: v.id("trips") },
  handler: async (ctx, { tripId }) => {
    const trip = await ctx.db.get(tripId);
    if (!trip) return null;
    return tripStorageTotals(ctx, tripId);
  },
});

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

const aiPatch = v.object({
  name: v.optional(v.string()),
  emoji: v.optional(v.string()),
  /** A gallery robot id, or null for none. An uploaded image stays unless this is passed. */
  avatarBot: v.optional(v.union(v.string(), v.null())),
  preset: v.optional(aiPreset),
  rules: v.optional(v.array(v.string())),
  customRules: v.optional(v.string()),
  customPrompt: v.optional(v.string()),
});

const CURRENCY = /^[A-Z]{3}$/;
const short = (value: unknown) => {
  const text = typeof value === "string" ? value : (JSON.stringify(value) ?? "none");
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
};

/** Every organizer-editable trip setting; only the passed fields change. */
export const updateTrip = adminMutation({
  args: {
    tripId: v.id("trips"),
    name: v.optional(v.string()),
    emoji: v.optional(v.string()),
    destination: v.optional(v.string()),
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    timezone: v.optional(v.string()),
    currency: v.optional(v.string()),
    /** The whole itinerary: replaces the stops; destination, dates, zone, currency and cover follow the first/last stop */
    stops: v.optional(v.array(stop)),
    /** Currencies offered for expenses; null = the default (the stops' + ILS) */
    currencies: v.optional(v.union(v.array(v.string()), v.null())),
    mainCurrency: v.optional(v.union(v.string(), v.null())),
    rateOverrides: v.optional(v.array(v.object({ code: v.string(), rate: v.number() }))),
    coverImage: v.optional(v.union(v.string(), v.null())),
    homeBase: v.optional(v.union(homeBase, v.null())),
    departureAt: v.optional(v.union(v.string(), v.null())),
    departureNote: v.optional(v.string()),
    groupKind: v.optional(groupKind),
    groupName: v.optional(v.string()),
    aboutUs: v.optional(v.string()),
    ai: v.optional(aiPatch),
    membersCanDeletePlaces: v.optional(v.boolean()),
    status: v.optional(v.union(v.literal("active"), v.literal("archived"))),
    tentative: v.optional(v.boolean()),
    datesApproximate: v.optional(v.boolean()),
  },
  handler: async (ctx, { tripId, ...changes }) => {
    const trip = await loadTrip(ctx, tripId);
    const log: string[] = [];
    if (changes.stops && [changes.startDate, changes.endDate, changes.destination, changes.timezone, changes.currency].some((x) => x !== undefined)) {
      fail("invalid", "stops_with_dates");
    }
    // Moving the start shifts the whole trip (stops, events, stays, reminders) — the app's own rule
    if (changes.startDate !== undefined && changes.startDate !== trip.startDate) {
      if (!DATE.test(changes.startDate)) fail("invalid", "startDate");
      const delta = await shiftTripDates(ctx, tripId, changes.startDate);
      log.push(`startDate ${trip.startDate} -> ${changes.startDate} (shifted ${delta}d)`);
    }
    const current = (await ctx.db.get(tripId))!;
    const patch: Partial<Doc<"trips">> = {};
    let stops = current.stops.map((s) => ({ ...s }));
    let stopsChanged = false;
    const text = (key: string, value: string | undefined, max: number, required = false) => {
      if (value === undefined) return undefined;
      const clean = value.trim();
      if (required && !clean) fail("invalid", key);
      if (clean.length > max) fail("invalid", `${key}_too_long`);
      return clean;
    };
    const set = <K extends keyof Doc<"trips">>(key: K, value: Doc<"trips">[K], shown?: string) => {
      if (JSON.stringify(value) === JSON.stringify(current[key])) return;
      patch[key] = value;
      log.push(shown ?? `${String(key)} ${short(current[key])} -> ${short(value)}`);
    };

    const name = text("name", changes.name, 80, true);
    if (name !== undefined) set("name", name);
    const emoji = text("emoji", changes.emoji, 16, true);
    if (emoji !== undefined) set("emoji", emoji);

    if (changes.stops) {
      stops = validStops(changes.stops);
      stopsChanged = JSON.stringify(stops) !== JSON.stringify(current.stops);
      if (stopsChanged) log.push(`stops: ${stops.map((s) => `${s.label} ${s.startDate}..${s.endDate}`).join(" | ")}`);
    }
    if (changes.destination !== undefined) {
      const label = text("destination", changes.destination, 80, true)!;
      if (label !== current.destination.label && stops[0]) {
        // The destination is the first stop
        stops[0].label = label;
        stopsChanged = true;
        log.push(`destination ${current.destination.label} -> ${label}`);
      }
    }
    if (changes.endDate !== undefined && changes.endDate !== current.endDate) {
      const last = stops[stops.length - 1];
      if (!DATE.test(changes.endDate) || !last || changes.endDate < last.startDate) fail("invalid", "endDate");
      last.endDate = changes.endDate;
      stopsChanged = true;
      log.push(`endDate ${current.endDate} -> ${changes.endDate}`);
    }
    if (changes.timezone !== undefined && changes.timezone !== current.timezone) {
      if (!validTimezone(changes.timezone)) fail("invalid", "timezone");
      if (stops[0]) stops[0].timezone = changes.timezone;
      stopsChanged = true;
      log.push(`timezone ${current.timezone} -> ${changes.timezone}`);
    }
    if (changes.currency !== undefined && changes.currency.trim().toUpperCase() !== current.currency) {
      const currency = changes.currency.trim().toUpperCase();
      if (!CURRENCY.test(currency)) fail("invalid", "currency");
      if (stops[0]) stops[0].currency = currency;
      stopsChanged = true;
      log.push(`currency ${current.currency} -> ${currency}`);
    }
    if (changes.coverImage !== undefined && (changes.coverImage?.trim() || null) !== current.coverImage) {
      const cover = changes.coverImage?.trim() || null;
      if (cover && (!/^https:\/\//.test(cover) || cover.length > 2000)) fail("invalid", "coverImage");
      // The first stop's photo is what the app shows (trips.setCover)
      if (stops[0]) stops[0].coverImage = cover;
      stopsChanged = true;
      log.push(`coverImage -> ${cover ?? "none"}`);
    }
    if (stopsChanged) {
      const first = stops[0];
      const last = stops[stops.length - 1];
      Object.assign(patch, {
        stops,
        destination: {
          label: first.label,
          ...(first.placeId ? { placeId: first.placeId } : {}),
          lat: first.lat,
          lng: first.lng,
          region: first.region,
          ...(first.country ? { country: first.country } : {}),
        },
        startDate: first.startDate,
        endDate: last.endDate,
        timezone: first.timezone,
        currency: first.currency,
        coverImage: first.coverImage,
      });
    }

    if (changes.currencies !== undefined) {
      if (changes.currencies === null) {
        if (current.currencies !== undefined) {
          patch.currencies = undefined;
          log.push("currencies -> default");
        }
      } else {
        const clean = [...new Set(changes.currencies.map((code) => code.trim().toUpperCase()))];
        if (clean.length < 1 || clean.length > 8 || clean.some((code) => !CURRENCY.test(code))) fail("invalid", "currencies");
        set("currencies", clean);
      }
    }
    if (changes.mainCurrency !== undefined) {
      const main = changes.mainCurrency?.trim().toUpperCase() || undefined;
      if (main && !CURRENCY.test(main)) fail("invalid", "mainCurrency");
      if (main !== current.mainCurrency) {
        patch.mainCurrency = main;
        // Rates edited against the old main currency no longer mean anything (trips.setMainCurrency)
        if (changes.rateOverrides === undefined) patch.rateOverrides = {};
        log.push(`mainCurrency ${current.mainCurrency ?? "default"} -> ${main ?? "default"}`);
      }
    }
    if (changes.rateOverrides !== undefined) {
      const rates: Record<string, number> = {};
      for (const { code, rate } of changes.rateOverrides) {
        const clean = code.trim().toUpperCase();
        if (!CURRENCY.test(clean)) fail("invalid", "rate_currency");
        if (!Number.isFinite(rate) || rate <= 0 || rate > 1e7) fail("invalid", "rate");
        rates[clean] = rate;
      }
      set("rateOverrides", rates, `rateOverrides -> ${JSON.stringify(rates)}`);
    }
    if (changes.homeBase !== undefined) {
      if (changes.homeBase) {
        const parsed = HomeBaseSchema.safeParse(changes.homeBase);
        if (!parsed.success) fail("invalid", "homeBase");
        const { name: baseName, address, lat, lng } = parsed.data;
        set("homeBase", { name: baseName, address, lat, lng }, `homeBase -> ${baseName}`);
      } else set("homeBase", null, "homeBase -> none");
    }
    if (changes.departureAt !== undefined) {
      const at = changes.departureAt?.trim() || null;
      if (at && (at.length > 40 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(at))) fail("invalid", "departureAt");
      set("departureAt", at);
    }
    const departureNote = text("departureNote", changes.departureNote, 120);
    if (departureNote !== undefined) set("departureNote", departureNote);
    if (changes.groupKind !== undefined) set("groupKind", changes.groupKind);
    const groupName = text("groupName", changes.groupName, 40);
    if (groupName !== undefined) set("groupName", groupName);
    if (changes.aboutUs !== undefined) {
      if (changes.aboutUs.length > 4000) fail("invalid", "about_too_long");
      set("aboutUs", changes.aboutUs, "aboutUs edited");
    }
    if (changes.ai) set("ai", nextAi(current.ai, changes.ai), `ai: ${Object.keys(changes.ai).join(", ")}`);
    if (changes.membersCanDeletePlaces !== undefined) set("membersCanDeletePlaces", changes.membersCanDeletePlaces);
    if (changes.datesApproximate !== undefined && changes.datesApproximate !== Boolean(current.datesApproximate)) {
      patch.datesApproximate = changes.datesApproximate;
      log.push(`datesApproximate -> ${changes.datesApproximate}`);
    }
    if (changes.status !== undefined && changes.status !== current.status) {
      if (current.status === "draft" && changes.status === "active") fail("invalid", "draft_goes_live_in_app");
      patch.status = changes.status;
      log.push(`status ${current.status} -> ${changes.status}`);
    }
    const tentativeChanged = changes.tentative !== undefined && changes.tentative !== Boolean(current.tentative);
    if (tentativeChanged) {
      patch.tentative = changes.tentative;
      log.push(changes.tentative ? "tentative -> true (private to the creator again)" : "published (tentative -> false)");
    }

    if (Object.keys(patch).length) await ctx.db.patch(tripId, { ...patch, updatedAt: Date.now() });
    const fresh = (await ctx.db.get(tripId))!;
    if (tentativeChanged && !changes.tentative) {
      // Same as trips.publish: invite links appear if the plan never had any
      const existing = await ctx.db.query("invites").withIndex("by_trip", (q) => q.eq("tripId", tripId)).first();
      if (!existing) {
        const families = await ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", tripId)).collect();
        await createInvite(ctx, tripId, fresh.ownerId, { role: "member", familyId: null, days: 60, maxUses: 60 });
        for (const family of families) {
          await createInvite(ctx, tripId, fresh.ownerId, { role: "member", familyId: family._id, days: 60, maxUses: Math.max(4, family.members.length + 2) });
        }
      }
    }
    if (fresh.timezone !== trip.timezone || tentativeChanged) {
      // Reminder times are wall-clock in the trip's zone; a tentative trip stays quiet
      const events = await ctx.db.query("events").withIndex("by_trip_day", (q) => q.eq("tripId", tripId)).take(2000);
      for (const event of events) await scheduleReminder(ctx, fresh, event._id);
    }
    if (log.length) await audit(ctx, "update_trip", tripId, log.join("; "));
    return { changed: log.length };
  },
});

/** The creator's rules (shared StopSchema): in order, 1-12 stops, ≤120 days, real time zones. */
function validStops(input: Doc<"trips">["stops"]): Doc<"trips">["stops"] {
  if (input.length < 1 || input.length > 12) fail("invalid", "stops");
  const out = input.map((raw) => {
    const parsed = StopSchema.safeParse(raw);
    if (!parsed.success) fail("invalid", `stop ${raw.label}: ${parsed.error.issues[0]?.path.join(".")} ${parsed.error.issues[0]?.message}`);
    if (!validTimezone(raw.timezone)) fail("invalid", "stop_timezone");
    const { country, placeId, ...rest } = raw;
    return {
      ...rest,
      label: raw.label.trim(),
      region: raw.region.trim(),
      ...(country?.trim() ? { country: country.trim() } : {}),
      ...(placeId ? { placeId } : {}),
    };
  });
  if (!out.every((s, i) => i === 0 || s.startDate >= out[i - 1].endDate)) fail("invalid", "stops_out_of_order");
  if ((Date.parse(out[out.length - 1].endDate) - Date.parse(out[0].startDate)) / 86_400_000 > 120) fail("invalid", "trip_too_long");
  if (new Set(out.map((s) => s.id)).size !== out.length) fail("invalid", "stop_ids");
  return out;
}

/** Merges an AI persona edit, with the creator's limits (shared AiInputSchema). */
function nextAi(current: Doc<"trips">["ai"], changes: typeof aiPatch.type): Doc<"trips">["ai"] {
  const next = { ...current };
  if (changes.name !== undefined) next.name = changes.name.trim();
  if (changes.emoji !== undefined) next.emoji = changes.emoji.trim();
  if (changes.preset !== undefined) next.preset = changes.preset;
  if (changes.rules !== undefined) next.rules = [...new Set(changes.rules.map((rule) => rule.trim()).filter(Boolean))];
  if (changes.customRules !== undefined) next.customRules = changes.customRules;
  if (changes.customPrompt !== undefined) {
    if (changes.customPrompt.length > 8000) fail("invalid", "customPrompt_too_long");
    if (changes.customPrompt.trim()) next.customPrompt = changes.customPrompt;
    else delete next.customPrompt;
  }
  if (changes.avatarBot !== undefined) {
    if (changes.avatarBot !== null && !(BOT_AVATARS as readonly string[]).includes(changes.avatarBot)) fail("invalid", "avatar");
    next.avatar = changes.avatarBot === null ? null : { kind: "bot", id: changes.avatarBot };
  }
  const parsed = AiInputSchema.safeParse({ ...next, avatar: next.avatar?.kind === "bot" ? `bot:${next.avatar.id}` : null });
  if (!parsed.success) fail("invalid", `ai ${parsed.error.issues[0]?.path.join(".")}: ${parsed.error.issues[0]?.message}`);
  return next;
}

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
    /** "" clears it */
    emoji: v.optional(v.string()),
    placeId: v.optional(v.union(v.id("places"), v.null())),
    participants: v.optional(participants),
  },
  handler: async (ctx, { eventId, ...changes }) => {
    const { row, trip } = await loadOwned(ctx, eventId);
    if (changes.title !== undefined && !changes.title.trim()) fail("invalid", "title");
    if (changes.day !== undefined && !DATE.test(changes.day)) fail("invalid", "day");
    if (changes.startTime !== undefined && !TIME.test(changes.startTime)) fail("invalid", "startTime");
    if (changes.durationMin != null && (!Number.isInteger(changes.durationMin) || changes.durationMin <= 0)) fail("invalid", "durationMin");
    // The app's rules on the merged result (events.update)
    const merged = {
      title: changes.title ?? row.title,
      emoji: changes.emoji !== undefined ? changes.emoji : row.emoji,
      placeId: changes.placeId !== undefined ? changes.placeId : row.placeId,
      day: changes.day ?? row.day,
      startTime: changes.startTime ?? row.startTime,
      durationMin: changes.durationMin !== undefined ? changes.durationMin : row.durationMin,
      participants: changes.participants ?? row.participants,
      notes: changes.notes !== undefined ? changes.notes : row.notes,
    };
    const parsed = EventInputSchema.safeParse(merged);
    if (!parsed.success) fail("invalid", parsed.error.issues[0]?.message);
    if (changes.participants) await checkAudience(ctx, trip._id, changes.participants);
    if (changes.placeId) {
      const place = await ctx.db.get(changes.placeId);
      if (!place || place.tripId !== trip._id) fail("invalid", "place");
    }
    await ctx.db.patch(eventId, {
      ...(changes.title !== undefined ? { title: changes.title.trim().slice(0, 200) } : {}),
      ...(changes.day !== undefined ? { day: changes.day } : {}),
      ...(changes.startTime !== undefined ? { startTime: changes.startTime } : {}),
      ...(changes.durationMin !== undefined ? { durationMin: changes.durationMin } : {}),
      ...(changes.notes !== undefined ? { notes: changes.notes.slice(0, 2000) } : {}),
      ...(changes.emoji !== undefined ? { emoji: changes.emoji.trim() || undefined } : {}),
      ...(changes.placeId !== undefined ? { placeId: changes.placeId } : {}),
      ...(changes.participants !== undefined ? { participants: changes.participants } : {}),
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
    bookingUrl: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    sourceUrl: v.optional(v.string()),
    openingHours: v.optional(v.string()),
    priceNotes: v.optional(v.string()),
    tips: v.optional(v.string()),
    reviewsSummary: v.optional(v.string()),
    popularDishes: v.optional(v.string()),
    recommendedDurationMin: v.optional(v.union(v.number(), v.null())),
    lat: v.optional(v.union(v.number(), v.null())),
    lng: v.optional(v.union(v.number(), v.null())),
    favorite: v.optional(v.boolean()),
    /** YYYY-MM-DD, "" clears */
    stayFrom: v.optional(v.string()),
    stayTo: v.optional(v.string()),
  },
  handler: async (ctx, { placeId, ...changes }) => {
    const { row, trip } = await loadOwned(ctx, placeId);
    if (changes.name !== undefined && !changes.name.trim()) fail("invalid", "name");
    for (const key of ["website", "bookingUrl", "imageUrl", "sourceUrl"] as const) {
      if (changes[key]?.trim() && !/^https?:\/\//.test(changes[key].trim())) fail("invalid", key);
    }
    if (changes.lat != null && (!Number.isFinite(changes.lat) || Math.abs(changes.lat) > 90)) fail("invalid", "lat");
    if (changes.lng != null && (!Number.isFinite(changes.lng) || Math.abs(changes.lng) > 180)) fail("invalid", "lng");
    const text = (value: string | undefined, max: number) => (value === undefined ? undefined : value.trim().slice(0, max) || undefined);
    const patch: Partial<Doc<"places">> = {};
    if (changes.name !== undefined) patch.name = changes.name.trim().slice(0, 200);
    if (changes.category !== undefined) patch.category = changes.category;
    const texts = [
      ["area", 120],
      ["address", 300],
      ["website", 500],
      ["summary", 2000],
      ["bookingUrl", 500],
      ["imageUrl", 2000],
      ["sourceUrl", 500],
      ["openingHours", 500],
      ["priceNotes", 500],
      ["tips", 2000],
      ["reviewsSummary", 2000],
      ["popularDishes", 1000],
    ] as const;
    for (const [key, max] of texts) {
      if (changes[key] !== undefined) patch[key] = text(changes[key], max);
    }
    for (const key of ["recommendedDurationMin", "lat", "lng"] as const) if (changes[key] !== undefined) patch[key] = changes[key];
    if (changes.favorite !== undefined) patch.favorite = changes.favorite;
    if (changes.stayFrom !== undefined) patch.stayFrom = changes.stayFrom.trim() || undefined;
    if (changes.stayTo !== undefined) patch.stayTo = changes.stayTo.trim() || undefined;
    checkStay(changes.stayFrom !== undefined ? patch.stayFrom : row.stayFrom, changes.stayTo !== undefined ? patch.stayTo : row.stayTo);
    // The app's rules on the merged result (shared PlaceInputSchema)
    const { _id, _creationTime, tripId, createdBy, createdByName, firebaseId, photoTriedAt, createdAt, source, favorite, stayFrom, stayTo, ...fields } = { ...row, ...patch };
    void [_id, _creationTime, tripId, createdBy, createdByName, firebaseId, photoTriedAt, createdAt, source, favorite, stayFrom, stayTo];
    const parsed = PlaceInputSchema.safeParse(fields);
    if (!parsed.success) fail("invalid", parsed.error.issues[0]?.message);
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
    payerFamilyId: v.optional(v.id("families")),
    /** null = every family */
    participantFamilyIds: v.optional(v.union(v.array(v.id("families")), v.null())),
    /** familyId → people; null clears (split per family) */
    participantCounts: v.optional(v.union(v.record(v.string(), v.number()), v.null())),
    kind: v.optional(v.union(v.literal("expense"), v.literal("settlement"))),
  },
  handler: async (ctx, { expenseId, ...changes }) => {
    const { row, trip } = await loadOwned(ctx, expenseId);
    if (changes.amount !== undefined && (!Number.isFinite(changes.amount) || changes.amount <= 0 || changes.amount > 1e9)) fail("invalid", "amount");
    if (changes.currency !== undefined && !/^[A-Z]{3}$/.test(changes.currency.trim().toUpperCase())) fail("invalid", "currency");
    if (changes.date !== undefined && !DATE.test(changes.date)) fail("invalid", "date");
    if (changes.description !== undefined && !changes.description.trim()) fail("invalid", "description");
    const kind = changes.kind ?? row.kind ?? "expense";
    // A new split list drops per-person counts that no longer match it (unless new counts come with it)
    const counts =
      changes.participantCounts !== undefined ? (changes.participantCounts ?? undefined) : changes.participantFamilyIds !== undefined ? undefined : row.participantCounts;
    // The app's rules on the merged result (expenses.add / updateSplit)
    await checkExpense(ctx, trip._id, {
      payerFamilyId: changes.payerFamilyId ?? row.payerFamilyId,
      description: changes.description ?? row.description,
      amount: changes.amount ?? row.amount,
      currency: (changes.currency ?? row.currency).trim().toUpperCase(),
      date: changes.date ?? row.date,
      participantFamilyIds: changes.participantFamilyIds !== undefined ? changes.participantFamilyIds : row.participantFamilyIds,
      participantCounts: counts,
      kind,
    });
    await ctx.db.patch(expenseId, {
      ...(changes.description !== undefined ? { description: changes.description.trim().slice(0, 200) } : {}),
      ...(changes.amount !== undefined ? { amount: changes.amount } : {}),
      ...(changes.currency !== undefined ? { currency: changes.currency.trim().toUpperCase() } : {}),
      ...(changes.date !== undefined ? { date: changes.date } : {}),
      ...(changes.payerFamilyId !== undefined ? { payerFamilyId: changes.payerFamilyId } : {}),
      ...(changes.participantFamilyIds !== undefined ? { participantFamilyIds: changes.participantFamilyIds } : {}),
      ...(changes.participantCounts !== undefined || changes.participantFamilyIds !== undefined ? { participantCounts: counts } : {}),
      ...(changes.kind !== undefined ? { kind: changes.kind === "settlement" ? ("settlement" as const) : undefined } : {}),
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
  args: {
    pollId: v.id("polls"),
    question: v.optional(v.string()),
    closed: v.optional(v.boolean()),
    pinned: v.optional(v.boolean()),
    /** The full option list: rows with an `id` keep it (and their votes), new rows get one, missing rows are removed with their votes */
    options: v.optional(v.array(v.object({ id: v.optional(v.string()), label: v.string(), placeId: v.optional(v.union(v.id("places"), v.null())) }))),
  },
  handler: async (ctx, { pollId, ...changes }) => {
    const { row, trip } = await loadOwned(ctx, pollId);
    if (changes.question !== undefined && !changes.question.trim()) fail("invalid", "question");
    let removed: string[] = [];
    let options: Doc<"polls">["options"] | undefined;
    if (changes.options) {
      if (changes.options.length < 1 || changes.options.length > 30 || changes.options.some((option) => !option.label.trim())) fail("invalid", "options");
      await checkPollPlaces(ctx, trip._id, changes.options);
      const known = new Set(row.options.map((option) => option.id));
      if (changes.options.some((option) => option.id && !known.has(option.id))) fail("invalid", "option");
      options = changes.options.map((option) => ({
        id: option.id ?? `opt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        label: option.label.trim().slice(0, 200),
        placeId: option.placeId !== undefined ? option.placeId : (row.options.find((old) => old.id === option.id)?.placeId ?? null),
      }));
      const kept = new Set(options.map((option) => option.id));
      removed = row.options.filter((option) => !kept.has(option.id)).map((option) => option.id);
    }
    await ctx.db.patch(pollId, {
      ...(changes.question !== undefined ? { question: changes.question.trim().slice(0, 300) } : {}),
      ...(changes.closed !== undefined ? { closed: changes.closed } : {}),
      ...(changes.pinned === false ? { pinned: false } : {}),
      ...(options ? { options } : {}),
    });
    if (changes.pinned) await pinOnly(ctx, trip._id, pollId);
    if (removed.length) {
      // Like polls.removeOption: votes for a removed option go with it
      const votes = await ctx.db.query("pollVotes").withIndex("by_poll", (q) => q.eq("pollId", pollId)).collect();
      for (const vote of votes) if (removed.includes(vote.optionId)) await ctx.db.delete(vote._id);
    }
    await audit(ctx, "update_poll", pollId, `${row.question} in ${trip._id}: ${Object.keys(changes).join(", ")}${removed.length ? ` (${removed.length} options removed)` : ""}`);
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
  args: { documentId: v.id("documents"), name: v.optional(v.string()), visibility: v.optional(v.union(v.literal("shared"), v.literal("private"))) },
  handler: async (ctx, { documentId, name, visibility }) => {
    const { row, trip } = await loadOwned(ctx, documentId);
    const patch: Partial<Doc<"documents">> = {};
    const log: string[] = [];
    if (name !== undefined) {
      const clean = name.trim().slice(0, 200);
      if (!clean) fail("invalid", "name");
      if (clean !== row.name) {
        patch.name = clean;
        log.push(`${row.name} -> ${clean}`);
      }
    }
    if (visibility !== undefined && visibility !== row.visibility) {
      // Private files belong to real accounts, not shared guest devices (documents.create)
      if (visibility === "private" && (await ctx.db.get(row.ownerId))?.guest !== false) fail("invalid", "owner_is_guest");
      patch.visibility = visibility;
      log.push(`visibility ${row.visibility} -> ${visibility} (owner ${row.ownerName})`);
    }
    if (!log.length) return;
    await ctx.db.patch(documentId, patch);
    await audit(ctx, "update_document", documentId, `${log.join("; ")} in ${trip._id}`);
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
