import { hasTrailBlocks } from "@together/shared/layout/index";
import {
  computeProgress,
  earnedBadges,
  isDesert,
  packTotalKm,
  regionName,
  type RoutePack,
  segmentName,
  segmentOf,
  suggestSegments,
  type WalkRow,
} from "@together/shared/route/index";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getPack, type ServerPack, serverPack } from "../routePacks/index";
import { publishedLayout } from "./layouts";
import { deletePhotoFiles } from "./photos";

/** Route-expedition helpers shared by convex/trail.ts, the admin panel, the guide's context and My trips. */

/** True when the trip's published layout has trail blocks (only such trips keep trail data). */
export async function trailEnabled(ctx: QueryCtx, trip: Doc<"trips">): Promise<boolean> {
  const published = await publishedLayout(ctx, trip);
  return hasTrailBlocks(published?.spec);
}

/** The route pack a trip walks (its own, else the default one), whether or not the feature is on. */
export const packOfTrip = (trip: Pick<Doc<"trips">, "routePack">): RoutePack | null => getPack(trip.routePack);

/** The trip's route pack when the trip uses the route feature, else null. */
export async function tripPack(ctx: QueryCtx, trip: Doc<"trips">): Promise<RoutePack | null> {
  return (await trailEnabled(ctx, trip)) ? packOfTrip(trip) : null;
}

async function tripServerPack(ctx: QueryCtx, trip: Doc<"trips">): Promise<ServerPack | null> {
  return (await trailEnabled(ctx, trip)) ? serverPack(trip.routePack) : null;
}

export async function walksOf(ctx: QueryCtx, tripId: Id<"trips">) {
  return ctx.db
    .query("trailWalks")
    .withIndex("by_trip", (q) => q.eq("tripId", tripId))
    .take(5000);
}

export const toWalkRows = (walks: Doc<"trailWalks">[]): WalkRow[] =>
  walks.map((walk) => ({ segment: walk.segment, fromKm: walk.fromKm, toKm: walk.toKm, scope: walk.scope, familyIds: walk.familyIds as string[], people: walk.people ?? [] }));

/** The group's whole-number percent (My trips card). */
export async function groupPercent(ctx: QueryCtx, pack: RoutePack, tripId: Id<"trips">): Promise<number> {
  return computeProgress(pack, toWalkRows(await walksOf(ctx, tripId))).percent;
}

/** YYYY-MM-DD in the trip's time zone. */
export function tripToday(timezone: string, now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** The built-in checklist of a new outing: water and food per family, shared items once, headlamps for caves. */
export function defaultChecklist(pack: RoutePack, segments: number[]): Doc<"trailOutings">["checklist"] {
  const cave = segments.some((n) => segmentOf(pack, n)?.facts.includes("caveLamps"));
  const items: Doc<"trailOutings">["checklist"] = [
    { id: "water", code: "water", perFamily: true },
    { id: "snacks", code: "snacks", perFamily: true },
    { id: "hats", code: "hats", perFamily: true },
    { id: "shoes", code: "shoes", perFamily: true },
    { id: "firstAid", code: "firstAid", perFamily: false },
    { id: "tellHome", code: "tellHome", perFamily: false },
  ];
  if (cave) items.push({ id: "headlamps", code: "headlamps", perFamily: true });
  return items;
}

/** "Segment 12 km 0–9 + Segment 13" — a plain route line for logs, the guide and event fallbacks. */
export function routeText(pack: RoutePack | null, parts: Doc<"trailOutings">["parts"], locale = "en"): string {
  return parts
    .map((part) => {
      const segment = pack ? segmentOf(pack, part.segment) : null;
      if (!segment) return `#${part.segment}`;
      const whole = part.fromKm <= 0.05 && part.toKm >= segment.km - 0.05;
      return `${part.segment} ${segmentName(segment, locale)}${whole ? "" : ` (km ${part.fromKm}–${part.toKm})`}`;
    })
    .join(" + ");
}

/** Deletes trail progress (and, with `outings`, every outing) of a trip. Photos stay unless `photos`. */
export async function clearTrail(ctx: MutationCtx, tripId: Id<"trips">, options: { outings?: boolean; photos?: boolean } = {}) {
  let removed = 0;
  for (const walk of await walksOf(ctx, tripId)) {
    await ctx.db.delete(walk._id);
    removed++;
  }
  const outings = await ctx.db.query("trailOutings").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(2000);
  for (const outing of outings) {
    if (options.outings) {
      await deleteOutingEvent(ctx, outing);
      await ctx.db.delete(outing._id);
    } else if (outing.status === "done") await ctx.db.patch(outing._id, { status: "planned", doneAt: undefined });
  }
  if (options.photos) {
    for (const photo of await ctx.db.query("trailPhotos").withIndex("by_trip", (q) => q.eq("tripId", tripId)).take(2000)) {
      await deletePhotoFiles(ctx, photo);
      await ctx.db.delete(photo._id);
    }
  }
  return removed;
}

export async function deleteOutingEvent(ctx: MutationCtx, outing: Doc<"trailOutings">) {
  if (!outing.eventId) return;
  const event = await ctx.db.get(outing.eventId);
  if (event) {
    if (event.reminderJobId) await ctx.scheduler.cancel(event.reminderJobId);
    await ctx.db.delete(event._id);
  }
}

/**
 * What the AI guide knows about the route (appended to its context for trips with trail blocks): the pack's own
 * notes, the segments with kid flags and seasons, the group's and each family's progress, the outings, and seasonal
 * suggestions. Compact: one line per segment.
 */
export async function trailContextText(ctx: QueryCtx, trip: Doc<"trips">, families: Doc<"families">[]): Promise<string | null> {
  const server = await tripServerPack(ctx, trip);
  if (!server) return null;
  const { pack, guide } = server;
  const rows = toWalkRows(await walksOf(ctx, trip._id));
  const group = computeProgress(pack, rows);
  const today = tripToday(trip.timezone);
  const month = Number(today.slice(5, 7));
  const kidAges = families.flatMap((family) => family.members.filter((member) => member.kid && typeof member.age === "number").map((member) => member.age as number));
  const youngest = kidAges.length ? Math.min(...kidAges) : null;
  const outings = await ctx.db.query("trailOutings").withIndex("by_trip", (q) => q.eq("tripId", trip._id)).take(200);
  const familyName = new Map(families.map((family) => [family._id as string, family.name]));

  const segmentLines = pack.segments.map((segment) => {
    const done = group.segments[segment.n - 1];
    const status = done.complete ? "DONE" : done.doneKm > 0 ? `${done.doneKm}/${segment.km}km done` : "todo";
    const flags = [...segment.flags, ...(segment.family ? ["family-friendly"] : [])].join(",");
    return `${segment.n}. ${segment.from.he}–${segment.to.he} (${segment.from.en}–${segment.to.en}) ${segment.km}km, ${regionName(pack, segment.region, "en")}, ${segment.effort}, water:${segment.water}, months:${segment.months.join("/")}${flags ? `, ${flags}` : ""} [${status}]`;
  });
  const familyLines = families.map((family) => {
    const progress = computeProgress(pack, rows, { familyId: family._id });
    return `- ${family.name}: ${progress.doneKm} km, ${progress.completeSegments} segments complete`;
  });
  const outingLines = outings
    .sort((a, b) => (a.day ?? "9999").localeCompare(b.day ?? "9999"))
    .slice(-30)
    .map((outing) => `- ${outing.day ?? "date TBD"} [${outing.status}] ${outing.title || routeText(pack, outing.parts)}: ${routeText(pack, outing.parts)}; families: ${outing.familyIds.map((id) => familyName.get(id) ?? "?").join(", ") || "-"}`);
  const suggestions = suggestSegments(pack, group, month, { youngestKid: youngest, limit: 6 })
    .map((s) => `${s.n} (${s.reasons.join(",")}${isDesert(pack, s.n) ? ",desert: more water" : ""})`)
    .join("; ");

  return [
    ...guide,
    ...(trip.openEnded ? [`The trip has no fixed dates: the "trip dates" above are only a technical range, never mention them.`] : []),
    `Kids' ages: ${kidAges.length ? kidAges.join(", ") : "unknown"}. Water: ~3–4 L per adult per day, 5–6 L in the desert; kids less. Avoid flood warnings; desert in winter–spring.`,
    `Group progress: ${group.doneKm}/${packTotalKm(pack)} km (${group.percent}%), ${group.completeSegments}/${pack.segments.length} segments complete. Badges: ${earnedBadges(pack, group).map((badge) => badge.id).join(", ") || "none yet"}.`,
    `Per family:`,
    ...familyLines,
    `Outings:`,
    ...(outingLines.length ? outingLines : ["(none yet)"]),
    `Suggested next segments for month ${month}: ${suggestions || "none in season"}.`,
    `Segments:`,
    ...segmentLines,
    `Kid-sized stages: every segment is split into stages of ~3–6 km with car access at their ends where possible, named by segment and letter (4a, 4b…). Families walk one stage a day.`,
    `To plan an outing, tell the group to tap "new outing" on the map (pick a stage → when and who → ready; the app makes the checklist and water amounts).`,
  ].join("\n");
}
