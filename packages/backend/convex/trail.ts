import { translate } from "@together/i18n/translate";
import type { Locale } from "@together/i18n/config";
import { clampRange, computeProgress, earnedBadges, packBounds, packTitle, personIdOf, type RoutePack, segmentName, segmentOf } from "@together/shared/route/index";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { insertEvent, scheduleReminder } from "./events";
import { fail, isAdmin, isAdult, type TripAccess } from "./lib/authz";
import { tripMutation, tripQuery } from "./lib/functions";
import { clearTrail, defaultChecklist, deleteOutingEvent, toWalkRows, tripPack, tripToday, walksOf } from "./lib/trail";
import { acceptPhotoFiles, deletePhotoFiles, photoUrls } from "./lib/photos";
import { insertPoll } from "./polls";

/**
 * Route expedition for members (the blocks trailMap / trailProgress / trailOutings / trailNext / trailPhotos).
 * Only trips whose published layout has trail blocks accept these calls. Roles (lib/authz):
 * - adults (owner, admin, member) plan and edit outings and mark progress;
 * - kids add photos and tick checklist items;
 * - organizers (and the creator of a row) delete; organizers reset.
 */

type Ctx = QueryCtx & TripAccess & { tripId: Id<"trips"> };
type MCtx = MutationCtx & TripAccess & { tripId: Id<"trips"> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const round1 = (value: number) => Math.round(value * 10) / 10;
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** The trip's route pack; fails when the trip doesn't use the route feature. */
async function requireTrail(ctx: Ctx): Promise<RoutePack> {
  const pack = await tripPack(ctx, ctx.trip);
  if (!pack) fail("not_found", "trail");
  return pack;
}

function requireAdult(ctx: Ctx) {
  if (!isAdult(ctx.member)) fail("forbidden");
}

async function loadOuting(ctx: Ctx, outingId: Id<"trailOutings">) {
  const outing = await ctx.db.get(outingId);
  if (!outing || outing.tripId !== ctx.tripId) fail("not_found");
  return outing;
}

async function tripFamilies(ctx: QueryCtx, tripId: Id<"trips">) {
  return ctx.db.query("families").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(100);
}

function text(value: string | undefined, max: number, key: string): string | undefined {
  if (value === undefined) return undefined;
  const clean = value.trim();
  if (clean.length > max) fail("invalid", `${key}_too_long`);
  return clean;
}

// ─── input validation ──────────────────────────────────────────────

const partInput = v.object({ segment: v.number(), fromKm: v.number(), toKm: v.number() });
const carInput = v.object({ id: v.optional(v.string()), driver: v.string(), seats: v.number(), kidSeats: v.number(), fourByFour: v.boolean(), waitsAtEnd: v.boolean() });
const pointKind = v.union(v.literal("viewpoint"), v.literal("spring"), v.literal("lunch"), v.literal("parking"), v.literal("other"));
const pointInput = v.object({ id: v.optional(v.string()), kind: pointKind, name: v.string(), lat: v.number(), lng: v.number() });

export const outingInput = v.object({
  title: v.optional(v.string()),
  parts: v.array(partInput),
  day: v.optional(v.union(v.string(), v.null())),
  startTime: v.optional(v.union(v.string(), v.null())),
  /** No day yet: 2–8 candidate days become a poll for the group */
  candidateDays: v.optional(v.array(v.string())),
  familyIds: v.array(v.id("families")),
  meetingPoint: v.optional(v.string()),
  notes: v.optional(v.string()),
  cars: v.optional(v.array(carInput)),
  points: v.optional(v.array(pointInput)),
  /** The kid-sized stage it's planned from (absent on edit = keep) */
  stageId: v.optional(v.string()),
  /** Meeting point coordinates (absent = keep, null = none) */
  meetingAt: v.optional(v.union(v.object({ lat: v.number(), lng: v.number() }), v.null())),
  returnPlan: v.optional(v.union(v.literal("carAtEnd"), v.literal("pickup"), v.literal("outAndBack"))),
});
type OutingInput = typeof outingInput.type;

const STAGE_ID = /^\d{1,3}[a-z]$/;
function cleanStageId(stageId: string | undefined): string | undefined {
  if (stageId === undefined || stageId === "") return undefined;
  if (!STAGE_ID.test(stageId)) fail("invalid", "stage");
  return stageId;
}

/** A point near the route (its bounds plus about 50 km), rounded to ~1 m. */
function cleanAt(pack: RoutePack, at: { lat: number; lng: number }): { lat: number; lng: number } {
  const bounds = packBounds(pack) ?? { minLng: -180, maxLng: 180, minLat: -90, maxLat: 90 };
  const margin = 0.5;
  if (!(at.lat >= bounds.minLat - margin && at.lat <= bounds.maxLat + margin && at.lng >= bounds.minLng - margin && at.lng <= bounds.maxLng + margin)) fail("invalid", "point");
  return { lat: Math.round(at.lat * 1e5) / 1e5, lng: Math.round(at.lng * 1e5) / 1e5 };
}

/** People of the trip's families roster ("<familyId>:<memberKey>"), deduped; unknown ones fail. */
async function cleanPeople(ctx: Ctx, people: string[]): Promise<string[]> {
  if (people.length > 300) fail("invalid", "people");
  const families = await tripFamilies(ctx, ctx.tripId);
  const known = new Set(families.flatMap((family) => family.members.map((member) => personIdOf(family._id, member.key))));
  const unique = [...new Set(people)];
  if (unique.some((person) => !known.has(person))) fail("invalid", "person");
  return unique;
}

/** Everyone on the roster of these families. */
async function peopleOf(ctx: Ctx, familyIds: Id<"families">[]): Promise<string[]> {
  const families = await tripFamilies(ctx, ctx.tripId);
  return families.filter((family) => familyIds.includes(family._id)).flatMap((family) => family.members.map((member) => personIdOf(family._id, member.key)));
}

export function cleanParts(pack: RoutePack, parts: { segment: number; fromKm: number; toKm: number }[]): Doc<"trailOutings">["parts"] {
  if (parts.length < 1 || parts.length > 12) fail("invalid", "parts");
  return parts.map((part) => {
    const segment = segmentOf(pack, part.segment);
    if (!segment) fail("invalid", "segment");
    const range = clampRange(segment, round1(part.fromKm), round1(part.toKm));
    if (!range) fail("invalid", "km");
    return { segment: segment.n, fromKm: round1(range[0]), toKm: round1(range[1]) };
  });
}

async function cleanFamilies(ctx: Ctx, familyIds: Id<"families">[]) {
  const families = await tripFamilies(ctx, ctx.tripId);
  const ids = new Set(families.map((family) => family._id as string));
  const unique = [...new Set(familyIds)];
  if (unique.some((id) => !ids.has(id))) fail("invalid", "family");
  return unique;
}

function cleanCars(cars: OutingInput["cars"]): Doc<"trailOutings">["cars"] {
  if (!cars) return [];
  if (cars.length > 12) fail("invalid", "cars");
  return cars.map((car) => {
    const seats = Math.round(car.seats);
    const kidSeats = Math.round(car.kidSeats);
    if (seats < 1 || seats > 9 || kidSeats < 0 || kidSeats > seats) fail("invalid", "seats");
    return { id: car.id && car.id.length <= 40 ? car.id : uid(), driver: text(car.driver, 40, "driver") ?? "", seats, kidSeats, fourByFour: car.fourByFour, waitsAtEnd: car.waitsAtEnd };
  });
}

function cleanPoints(pack: RoutePack, points: OutingInput["points"]): Doc<"trailOutings">["points"] {
  if (!points) return [];
  if (points.length > 20) fail("invalid", "points");
  // Points must be near the route: its bounds plus about 50 km
  const bounds = packBounds(pack) ?? { minLng: -180, maxLng: 180, minLat: -90, maxLat: 90 };
  const margin = 0.5;
  return points.map((point) => {
    if (!(point.lat >= bounds.minLat - margin && point.lat <= bounds.maxLat + margin && point.lng >= bounds.minLng - margin && point.lng <= bounds.maxLng + margin)) fail("invalid", "point");
    const name = text(point.name, 60, "point") ?? "";
    return { id: point.id && point.id.length <= 40 ? point.id : uid(), kind: point.kind, name, lat: point.lat, lng: point.lng };
  });
}

function cleanDay(day: string | null | undefined): string | undefined {
  if (!day) return undefined;
  if (!DAY.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) fail("invalid", "day");
  return day;
}

function cleanTime(time: string | null | undefined): string | undefined {
  if (!time) return undefined;
  if (!TIME.test(time)) fail("invalid", "time");
  return time;
}

// ─── outing ↔ schedule event / date poll ───────────────────────────

const localeOf = (locale: string | undefined): Locale => (locale === "en" || locale === "ar" || locale === "es" ? locale : "he");

/** The outing's display name: its title, else its first segment ("A – B"). */
export function outingName(pack: RoutePack, outing: Pick<Doc<"trailOutings">, "title" | "parts">, locale: string): string {
  if (outing.title) return outing.title;
  const first = segmentOf(pack, outing.parts[0]?.segment ?? 0);
  if (!first) return "";
  return outing.parts.length > 1 ? `${segmentName(first, locale)} +${outing.parts.length - 1}` : segmentName(first, locale);
}

/** Creates / moves / removes the outing's schedule event so it matches the outing's day. Reminders follow the event. */
async function syncEvent(ctx: MCtx, pack: RoutePack, outingId: Id<"trailOutings">, locale: string) {
  const outing = (await ctx.db.get(outingId))!;
  if (!outing.day) {
    if (outing.eventId) {
      await deleteOutingEvent(ctx, outing);
      await ctx.db.patch(outingId, { eventId: undefined });
    }
    return;
  }
  const title = translate(localeOf(locale), "trail.outing.eventTitle", { route: packTitle(pack, locale), name: outingName(pack, outing, locale) }).slice(0, 120);
  const participants = outing.familyIds.length ? { type: "families" as const, familyIds: outing.familyIds } : { type: "all" as const };
  const notes = [outing.meetingPoint, outing.notes].filter(Boolean).join(" · ").slice(0, 500) || undefined;
  const existing = outing.eventId ? await ctx.db.get(outing.eventId) : null;
  if (existing) {
    await ctx.db.patch(existing._id, { title, day: outing.day, startTime: outing.startTime ?? "08:00", participants, notes: notes ?? "" });
    await scheduleReminder(ctx, ctx.trip, existing._id);
    return;
  }
  const eventId = await insertEvent(
    ctx,
    ctx.trip,
    { title, emoji: "mountain", day: outing.day, startTime: outing.startTime ?? "08:00", durationMin: null, participants, ...(notes ? { notes } : {}) },
    { userId: ctx.user._id, name: ctx.member.displayName }
  );
  await ctx.db.patch(outingId, { eventId });
}

function dayLabel(day: string, locale: string) {
  try {
    return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  } catch {
    return day;
  }
}

// ─── reads ─────────────────────────────────────────────────────────

/**
 * Everything the trail blocks need in one live subscription: walks (the map and progress are computed from them
 * with @together/shared/route and the pack from trail.pack), outings, organizer notes, families, the family leaderboard and permissions.
 * null when the trip has no trail.
 */
export const state = tripQuery({
  args: {},
  handler: async (ctx) => {
    const pack = await tripPack(ctx, ctx.trip);
    if (!pack) return null;
    const [walks, outings, notes, families] = await Promise.all([
      walksOf(ctx, ctx.tripId),
      ctx.db.query("trailOutings").withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId)).take(500),
      ctx.db.query("trailSegmentNotes").withIndex("by_trip_segment", (q) => q.eq("tripId", ctx.tripId)).take(100),
      tripFamilies(ctx, ctx.tripId),
    ]);
    const rows = toWalkRows(walks);
    const leaderboard = families
      .map((family) => {
        const progress = computeProgress(pack, rows, { familyId: family._id });
        return { familyId: family._id, name: family.name, color: family.color, km: progress.doneKm, segments: progress.completeSegments, percent: progress.percent, badges: earnedBadges(pack, progress).length };
      })
      .sort((a, b) => b.km - a.km || b.segments - a.segments || a.name.localeCompare(b.name));
    const adult = isAdult(ctx.member);
    return {
      /** The pack these rows refer to (fetch it with trail.pack) */
      pack: { id: pack.id, version: pack.version },
      today: tripToday(ctx.trip.timezone),
      myFamilyId: ctx.member.familyId,
      can: { plan: adult, mark: adult, manage: isAdmin(ctx.member), photo: true, tick: true },
      families: families.map((family) => ({
        id: family._id,
        name: family.name,
        color: family.color,
        adults: family.members.filter((member) => !member.kid).length,
        kids: family.members.filter((member) => member.kid).length,
        /** The roster: who can be credited as a walker (person id = personIdOf(family id, key)) */
        members: family.members.map((member) => ({ key: member.key, name: member.name, kid: Boolean(member.kid), age: typeof member.age === "number" ? member.age : null })),
      })),
      walks: walks.map((walk) => ({
        id: walk._id,
        segment: walk.segment,
        fromKm: walk.fromKm,
        toKm: walk.toKm,
        scope: walk.scope,
        familyIds: walk.familyIds,
        outingId: walk.outingId ?? null,
        day: walk.day,
        people: walk.people ?? [],
        byName: walk.byName,
        mine: walk.createdBy === ctx.user._id,
      })),
      outings: outings.map((outing) => ({
        id: outing._id,
        title: outing.title,
        status: outing.status,
        parts: outing.parts,
        day: outing.day ?? null,
        startTime: outing.startTime ?? null,
        familyIds: outing.familyIds,
        hasPoll: Boolean(outing.pollId),
        createdByName: outing.createdByName,
        mine: outing.createdBy === ctx.user._id,
        doneAt: outing.doneAt ?? null,
        stageId: outing.stageId ?? null,
        walkers: outing.walkers ?? null,
      })),
      notes: notes.map((note) => ({ segment: note.segment, notes: note.notes, splits: note.splits })),
      leaderboard,
    };
  },
});

/**
 * The trip's route pack (segments, names, regions, the drawn line), for members of a trip that uses the route
 * feature; null otherwise. `have` = "<id>:<version>" of a copy the device already keeps: when it is still current
 * the answer is just { id, version, unchanged: true } (the pack is ~200 KB).
 */
export const pack = tripQuery({
  args: { have: v.optional(v.string()) },
  handler: async (ctx, { have }) => {
    const pack = await tripPack(ctx, ctx.trip);
    if (!pack) return null;
    if (have === `${pack.id}:${pack.version}`) return { id: pack.id, version: pack.version, unchanged: true as const };
    return { id: pack.id, version: pack.version, unchanged: false as const, pack };
  },
});

/** One outing with its poll, checklist ticks, cars and points. */
export const outing = tripQuery({
  args: { outingId: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("trailOutings", args.outingId);
    const outing = id ? await ctx.db.get(id) : null;
    if (!outing || outing.tripId !== ctx.tripId) return null;
    const poll = outing.pollId ? await ctx.db.get(outing.pollId) : null;
    const votes = poll ? await ctx.db.query("pollVotes").withIndex("by_poll", (q) => q.eq("pollId", poll._id)).take(500) : [];
    return {
      ...outing,
      mine: outing.createdBy === ctx.user._id,
      poll: poll
        ? {
            id: poll._id,
            closed: poll.closed,
            options: poll.options.map((option, index) => ({
              id: option.id,
              label: option.label,
              day: outing.candidateDays?.[index] ?? null,
              votes: votes.filter((vote) => vote.optionId === option.id).length,
            })),
          }
        : null,
    };
  },
});

/** Trail photos, newest first (optionally one segment or outing). */
export const photos = tripQuery({
  args: { segment: v.optional(v.number()), outingId: v.optional(v.id("trailOutings")), limit: v.optional(v.number()) },
  handler: async (ctx, { segment, outingId, limit }) => {
    const take = Math.max(1, Math.min(60, Math.round(limit ?? 30)));
    let rows: Doc<"trailPhotos">[];
    if (segment !== undefined) {
      rows = await ctx.db.query("trailPhotos").withIndex("by_trip_segment", (q) => q.eq("tripId", ctx.tripId).eq("segment", segment)).order("desc").take(take);
    } else if (outingId) {
      rows = (await ctx.db.query("trailPhotos").withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId)).order("desc").take(500)).filter((row) => row.outingId === outingId).slice(0, take);
    } else {
      rows = await ctx.db.query("trailPhotos").withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId)).order("desc").take(take);
    }
    const canManage = isAdmin(ctx.member);
    return Promise.all(
      rows.map(async (row) => ({
        id: row._id,
        // url = the full photo (viewer); thumbUrl = the preview for grids (the full url for older photos)
        ...(await photoUrls(ctx, row)),
        segment: row.segment,
        km: row.km ?? null,
        lat: row.lat ?? null,
        lng: row.lng ?? null,
        outingId: row.outingId ?? null,
        caption: row.caption ?? "",
        byName: row.byName,
        createdAt: row.createdAt,
        canDelete: canManage || row.uploadedBy === ctx.user._id,
      }))
    );
  },
});

// ─── outings ───────────────────────────────────────────────────────

/** Plans an outing (adults). A day → a schedule event with its reminder; no day + candidate days → a date poll. */
export const createOuting = tripMutation({
  args: { input: outingInput, locale: v.optional(v.string()) },
  handler: async (ctx, { input, locale = "he" }) => {
    const pack = await requireTrail(ctx);
    requireAdult(ctx);
    const parts = cleanParts(pack, input.parts);
    const now = Date.now();
    const day = cleanDay(input.day);
    const candidates = day ? [] : [...new Set((input.candidateDays ?? []).map((candidate) => cleanDay(candidate)!))].sort();
    if (candidates.length > 8) fail("invalid", "candidates");
    const outingId = await ctx.db.insert("trailOutings", {
      tripId: ctx.tripId,
      title: text(input.title, 80, "title") ?? "",
      status: "planned",
      parts,
      ...(day ? { day } : {}),
      ...(cleanTime(input.startTime) ? { startTime: cleanTime(input.startTime) } : {}),
      familyIds: await cleanFamilies(ctx, input.familyIds),
      ...(text(input.meetingPoint, 200, "meeting") ? { meetingPoint: text(input.meetingPoint, 200, "meeting") } : {}),
      ...(text(input.notes, 1000, "notes") ? { notes: text(input.notes, 1000, "notes") } : {}),
      cars: cleanCars(input.cars),
      checklist: defaultChecklist(pack, parts.map((part) => part.segment)),
      ticks: [],
      points: cleanPoints(pack, input.points),
      ...(cleanStageId(input.stageId) ? { stageId: cleanStageId(input.stageId) } : {}),
      ...(input.meetingAt ? { meetingAt: cleanAt(pack, input.meetingAt) } : {}),
      ...(input.returnPlan ? { returnPlan: input.returnPlan } : {}),
      createdBy: ctx.user._id,
      createdByName: ctx.member.displayName,
      createdAt: now,
      updatedAt: now,
    });
    if (day) await syncEvent(ctx, pack, outingId, locale);
    else if (candidates.length >= 2) {
      const outing = (await ctx.db.get(outingId))!;
      const question = translate(localeOf(locale), "trail.outing.pollQuestion", { name: outingName(pack, outing, locale) }).slice(0, 200);
      const pollId = await insertPoll(ctx, ctx.tripId, question, candidates.map((candidate) => ({ label: dayLabel(candidate, locale) })), { userId: ctx.user._id });
      await ctx.db.patch(outingId, { pollId, candidateDays: candidates });
    }
    return outingId;
  },
});

/** Edits an outing (adults). Moving the day moves its event and reminder. */
export const updateOuting = tripMutation({
  args: { outingId: v.id("trailOutings"), input: outingInput, locale: v.optional(v.string()) },
  handler: async (ctx, { outingId, input, locale = "he" }) => {
    const pack = await requireTrail(ctx);
    requireAdult(ctx);
    const outing = await loadOuting(ctx, outingId);
    const parts = cleanParts(pack, input.parts);
    const day = cleanDay(input.day);
    const segments = new Set(parts.map((part) => part.segment));
    // New segments may need items (headlamps); existing items and ticks stay
    const missing = defaultChecklist(pack, [...segments]).filter((item) => !outing.checklist.some((existing) => existing.id === item.id));
    await ctx.db.patch(outingId, {
      title: text(input.title, 80, "title") ?? "",
      parts,
      day,
      startTime: cleanTime(input.startTime),
      familyIds: await cleanFamilies(ctx, input.familyIds),
      meetingPoint: text(input.meetingPoint, 200, "meeting") || undefined,
      notes: text(input.notes, 1000, "notes") || undefined,
      cars: input.cars ? cleanCars(input.cars) : outing.cars,
      points: input.points ? cleanPoints(pack, input.points) : outing.points,
      checklist: [...outing.checklist, ...missing],
      ...(input.stageId !== undefined ? { stageId: cleanStageId(input.stageId) } : {}),
      ...(input.meetingAt !== undefined ? { meetingAt: input.meetingAt ? cleanAt(pack, input.meetingAt) : undefined } : {}),
      ...(input.returnPlan !== undefined ? { returnPlan: input.returnPlan } : {}),
      updatedAt: Date.now(),
    });
    await syncEvent(ctx, pack, outingId, locale);
  },
});

/** Sets the day (e.g. the date poll's winner): creates or moves the schedule event and closes the poll. */
export const setOutingDay = tripMutation({
  args: { outingId: v.id("trailOutings"), day: v.string(), startTime: v.optional(v.string()), locale: v.optional(v.string()) },
  handler: async (ctx, { outingId, day, startTime, locale = "he" }) => {
    const pack = await requireTrail(ctx);
    requireAdult(ctx);
    const outing = await loadOuting(ctx, outingId);
    await ctx.db.patch(outingId, { day: cleanDay(day), ...(startTime ? { startTime: cleanTime(startTime) } : {}), updatedAt: Date.now() });
    if (outing.pollId) {
      const poll = await ctx.db.get(outing.pollId);
      if (poll && !poll.closed) await ctx.db.patch(poll._id, { closed: true });
    }
    await syncEvent(ctx, pack, outingId, locale);
  },
});

/** Organizers, or the adult who planned it. Its event goes; walks and photos stay (unlinked). */
export const deleteOuting = tripMutation({
  args: { outingId: v.id("trailOutings") },
  handler: async (ctx, { outingId }) => {
    await requireTrail(ctx);
    const outing = await loadOuting(ctx, outingId);
    if (!isAdmin(ctx.member) && !(isAdult(ctx.member) && outing.createdBy === ctx.user._id)) fail("forbidden");
    await deleteOutingEvent(ctx, outing);
    for (const walk of await ctx.db.query("trailWalks").withIndex("by_outing", (q) => q.eq("outingId", outingId)).take(200)) await ctx.db.patch(walk._id, { outingId: undefined });
    const photos = (await ctx.db.query("trailPhotos").withIndex("by_trip", (q) => q.eq("tripId", ctx.tripId)).take(2000)).filter((photo) => photo.outingId === outingId);
    for (const photo of photos) await ctx.db.patch(photo._id, { outingId: undefined });
    await ctx.db.delete(outingId);
  },
});

/**
 * "We walked it" (adults): every part becomes a walk. scope "group" credits the outing's families (or `familyIds`);
 * scope "family" is a make-up for the caller's own family only (an organizer may name the family). `people` = who
 * walked (default: everyone on the credited families' roster); setWalkers changes it later.
 */
export const markOutingDone = tripMutation({
  args: { outingId: v.id("trailOutings"), familyIds: v.optional(v.array(v.id("families"))), day: v.optional(v.string()), people: v.optional(v.array(v.string())) },
  handler: async (ctx, { outingId, familyIds, day, people }) => {
    await requireTrail(ctx);
    requireAdult(ctx);
    const outing = await loadOuting(ctx, outingId);
    const credited = familyIds ? await cleanFamilies(ctx, familyIds) : outing.familyIds;
    const walkers = people ? await cleanPeople(ctx, people) : (outing.walkers ?? (await peopleOf(ctx, credited)));
    const walkedOn = cleanDay(day) ?? outing.day ?? tripToday(ctx.trip.timezone);
    // Marking again replaces the outing's earlier walks (e.g. who came changed)
    for (const walk of await ctx.db.query("trailWalks").withIndex("by_outing", (q) => q.eq("outingId", outingId)).take(200)) {
      if (walk.scope === "group") await ctx.db.delete(walk._id);
    }
    const now = Date.now();
    for (const part of outing.parts) {
      await ctx.db.insert("trailWalks", {
        tripId: ctx.tripId,
        segment: part.segment,
        fromKm: part.fromKm,
        toKm: part.toKm,
        scope: "group",
        familyIds: credited,
        outingId,
        day: walkedOn,
        people: walkers,
        createdBy: ctx.user._id,
        byName: ctx.member.displayName,
        createdAt: now,
      });
    }
    await ctx.db.patch(outingId, { status: "done", doneAt: now, familyIds: credited, walkers, updatedAt: now, ...(outing.day ? {} : { day: walkedOn }) });
  },
});

/** "Who walked today?" (adults): the people credited on a done outing's walks (per-person km and badges). */
export const setWalkers = tripMutation({
  args: { outingId: v.id("trailOutings"), people: v.array(v.string()) },
  handler: async (ctx, { outingId, people }) => {
    await requireTrail(ctx);
    requireAdult(ctx);
    const outing = await loadOuting(ctx, outingId);
    const walkers = await cleanPeople(ctx, people);
    for (const walk of await ctx.db.query("trailWalks").withIndex("by_outing", (q) => q.eq("outingId", outingId)).take(200)) {
      if (walk.scope === "group") await ctx.db.patch(walk._id, { people: walkers });
    }
    await ctx.db.patch(outing._id, { walkers, updatedAt: Date.now() });
  },
});

/** Back to planned: the outing's group walks are removed (adults). */
export const undoOutingDone = tripMutation({
  args: { outingId: v.id("trailOutings") },
  handler: async (ctx, { outingId }) => {
    await requireTrail(ctx);
    requireAdult(ctx);
    const outing = await loadOuting(ctx, outingId);
    if (outing.status !== "done") return;
    for (const walk of await ctx.db.query("trailWalks").withIndex("by_outing", (q) => q.eq("outingId", outingId)).take(200)) {
      if (walk.scope === "group") await ctx.db.delete(walk._id);
    }
    await ctx.db.patch(outingId, { status: "planned", doneAt: undefined, updatedAt: Date.now() });
  },
});

// ─── manual progress ───────────────────────────────────────────────

/**
 * Marks km of a segment as walked without an outing (adults). "family": only the caller's family (organizers may
 * pick another family) — a family making up a part it missed. "group": the whole group, credited to `familyIds`
 * (default: every family).
 */
export const markWalk = tripMutation({
  args: {
    segment: v.number(),
    fromKm: v.number(),
    toKm: v.number(),
    scope: v.union(v.literal("group"), v.literal("family")),
    familyIds: v.optional(v.array(v.id("families"))),
    day: v.optional(v.string()),
    outingId: v.optional(v.id("trailOutings")),
  },
  handler: async (ctx, args) => {
    const pack = await requireTrail(ctx);
    requireAdult(ctx);
    const [part] = cleanParts(pack, [{ segment: args.segment, fromKm: args.fromKm, toKm: args.toKm }]);
    let familyIds: Id<"families">[];
    if (args.scope === "family") {
      if (args.familyIds?.length && isAdmin(ctx.member)) familyIds = await cleanFamilies(ctx, args.familyIds.slice(0, 1));
      else if (ctx.member.familyId) familyIds = [ctx.member.familyId];
      else fail("invalid", "no_family");
    } else {
      familyIds = args.familyIds ? await cleanFamilies(ctx, args.familyIds) : (await tripFamilies(ctx, ctx.tripId)).map((family) => family._id);
    }
    if (args.outingId) await loadOuting(ctx, args.outingId);
    return ctx.db.insert("trailWalks", {
      tripId: ctx.tripId,
      ...part,
      scope: args.scope,
      familyIds,
      ...(args.outingId ? { outingId: args.outingId } : {}),
      day: cleanDay(args.day) ?? tripToday(ctx.trip.timezone),
      createdBy: ctx.user._id,
      byName: ctx.member.displayName,
      createdAt: Date.now(),
    });
  },
});

/** Removes one walk: organizers, or the adult who marked it. */
export const removeWalk = tripMutation({
  args: { walkId: v.id("trailWalks") },
  handler: async (ctx, { walkId }) => {
    await requireTrail(ctx);
    const walk = await ctx.db.get(walkId);
    if (!walk || walk.tripId !== ctx.tripId) fail("not_found");
    if (!isAdmin(ctx.member) && !(isAdult(ctx.member) && walk.createdBy === ctx.user._id)) fail("forbidden");
    await ctx.db.delete(walkId);
  },
});

/** Organizers: clear all progress (outings go back to planned). */
export const resetProgress = tripMutation({
  args: {},
  handler: async (ctx) => {
    await requireTrail(ctx);
    if (!isAdmin(ctx.member)) fail("forbidden");
    return { removed: await clearTrail(ctx, ctx.tripId) };
  },
});

// ─── checklist ─────────────────────────────────────────────────────

/** "We bring it" — anyone incl. kids, for their own family. */
export const tick = tripMutation({
  args: { outingId: v.id("trailOutings"), itemId: v.string(), done: v.boolean() },
  handler: async (ctx, { outingId, itemId, done }) => {
    await requireTrail(ctx);
    const outing = await loadOuting(ctx, outingId);
    if (!outing.checklist.some((item) => item.id === itemId)) fail("invalid", "item");
    const familyId = ctx.member.familyId;
    const rest = outing.ticks.filter((tick) => !(tick.itemId === itemId && tick.familyId === familyId));
    const ticks = done ? [...rest, { itemId, familyId, byName: ctx.member.displayName }] : rest;
    await ctx.db.patch(outingId, { ticks });
  },
});

export const addChecklistItem = tripMutation({
  args: { outingId: v.id("trailOutings"), label: v.string(), perFamily: v.boolean() },
  handler: async (ctx, { outingId, label, perFamily }) => {
    await requireTrail(ctx);
    requireAdult(ctx);
    const outing = await loadOuting(ctx, outingId);
    const clean = text(label, 80, "label");
    if (!clean) fail("invalid", "label");
    if (outing.checklist.length >= 30) fail("limit", "checklist");
    const id = `c-${uid()}`;
    await ctx.db.patch(outingId, { checklist: [...outing.checklist, { id, label: clean, perFamily }] });
    return id;
  },
});

export const removeChecklistItem = tripMutation({
  args: { outingId: v.id("trailOutings"), itemId: v.string() },
  handler: async (ctx, { outingId, itemId }) => {
    await requireTrail(ctx);
    requireAdult(ctx);
    const outing = await loadOuting(ctx, outingId);
    await ctx.db.patch(outingId, { checklist: outing.checklist.filter((item) => item.id !== itemId), ticks: outing.ticks.filter((tick) => tick.itemId !== itemId) });
  },
});

// ─── photos ────────────────────────────────────────────────────────

/** A photo of a segment (anyone, kids too). Upload it (and its small preview) first with documents.generateUploadUrl. */
export const addPhoto = tripMutation({
  args: {
    storageId: v.id("_storage"),
    /** The ~400 px preview (apps before previews don't send it) */
    thumbStorageId: v.optional(v.id("_storage")),
    segment: v.number(),
    km: v.optional(v.number()),
    lat: v.optional(v.number()),
    lng: v.optional(v.number()),
    outingId: v.optional(v.id("trailOutings")),
    caption: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const pack = await requireTrail(ctx);
    const segment = segmentOf(pack, args.segment);
    if (!segment) fail("invalid", "segment");
    if (args.outingId) await loadOuting(ctx, args.outingId);
    const files = await acceptPhotoFiles(ctx, ctx.tripId, ctx.user._id, args.storageId, args.thumbStorageId);
    const hasPoint = typeof args.lat === "number" && typeof args.lng === "number" && Math.abs(args.lat) <= 90 && Math.abs(args.lng) <= 180;
    return ctx.db.insert("trailPhotos", {
      tripId: ctx.tripId,
      storageId: args.storageId,
      ...(files.thumbStorageId ? { thumbStorageId: files.thumbStorageId } : {}),
      size: files.size,
      segment: segment.n,
      ...(typeof args.km === "number" ? { km: round1(Math.max(0, Math.min(segment.km, args.km))) } : {}),
      ...(hasPoint ? { lat: args.lat, lng: args.lng } : {}),
      ...(args.outingId ? { outingId: args.outingId } : {}),
      ...(text(args.caption, 200, "caption") ? { caption: text(args.caption, 200, "caption") } : {}),
      familyId: ctx.member.familyId,
      uploadedBy: ctx.user._id,
      byName: ctx.member.displayName,
      createdAt: Date.now(),
    });
  },
});

export const removePhoto = tripMutation({
  args: { photoId: v.id("trailPhotos") },
  handler: async (ctx, { photoId }) => {
    const photo = await ctx.db.get(photoId);
    if (!photo || photo.tripId !== ctx.tripId) fail("not_found");
    if (!isAdmin(ctx.member) && photo.uploadedBy !== ctx.user._id) fail("forbidden");
    await deletePhotoFiles(ctx, photo);
    await ctx.db.delete(photoId);
  },
});

// ─── organizer notes ───────────────────────────────────────────────

/** Organizer notes and suggested split points (km) for one segment. Empty notes and no splits remove the row. */
export async function writeSegmentNote(ctx: MutationCtx, pack: RoutePack, tripId: Id<"trips">, userId: Id<"users">, segmentN: number, notes: string, splits: number[]) {
  const segment = segmentOf(pack, segmentN);
  if (!segment) fail("invalid", "segment");
  const clean = notes.trim();
  if (clean.length > 2000) fail("invalid", "notes_too_long");
  const points = [...new Set(splits.map(round1))].filter((km) => km > 0 && km < segment.km).sort((a, b) => a - b);
  if (points.length > 10) fail("invalid", "splits");
  const existing = await ctx.db.query("trailSegmentNotes").withIndex("by_trip_segment", (q) => q.eq("tripId", tripId).eq("segment", segment.n)).unique();
  if (!clean && !points.length) {
    if (existing) await ctx.db.delete(existing._id);
    return;
  }
  const row = { tripId, segment: segment.n, notes: clean, splits: points, updatedBy: userId, updatedAt: Date.now() };
  if (existing) await ctx.db.replace(existing._id, row);
  else await ctx.db.insert("trailSegmentNotes", row);
}

export const setSegmentNote = tripMutation({
  args: { segment: v.number(), notes: v.string(), splits: v.array(v.number()) },
  handler: async (ctx, { segment, notes, splits }) => {
    const pack = await requireTrail(ctx);
    if (!isAdmin(ctx.member)) fail("forbidden");
    await writeSegmentNote(ctx, pack, ctx.tripId, ctx.user._id, segment, notes, splits);
  },
});
