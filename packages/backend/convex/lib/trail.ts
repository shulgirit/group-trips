import { hasTrailBlocks } from "@together/shared/layout/index";
import {
  computeProgress,
  earnedTrailBadges,
  isDesert,
  segmentName,
  segmentOf,
  suggestSegments,
  TRAIL_SEGMENTS,
  TRAIL_TOTAL_KM,
  type WalkRow,
} from "@together/shared/trail/index";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { publishedLayout } from "./layouts";

/** Israel Trail helpers shared by convex/trail.ts, the admin panel, the guide's context and My trips. */

/** True when the trip's published layout has trail blocks (only such trips keep trail data). */
export async function trailEnabled(ctx: QueryCtx, trip: Doc<"trips">): Promise<boolean> {
  const published = await publishedLayout(ctx, trip);
  return hasTrailBlocks(published?.spec);
}

export async function walksOf(ctx: QueryCtx, tripId: Id<"trips">) {
  return ctx.db
    .query("trailWalks")
    .withIndex("by_trip", (q) => q.eq("tripId", tripId))
    .take(5000);
}

export const toWalkRows = (walks: Doc<"trailWalks">[]): WalkRow[] =>
  walks.map((walk) => ({ segment: walk.segment, fromKm: walk.fromKm, toKm: walk.toKm, scope: walk.scope, familyIds: walk.familyIds as string[] }));

/** The group's whole-number percent (My trips card). */
export async function groupPercent(ctx: QueryCtx, tripId: Id<"trips">): Promise<number> {
  return computeProgress(toWalkRows(await walksOf(ctx, tripId))).percent;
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
export function defaultChecklist(segments: number[]): Doc<"trailOutings">["checklist"] {
  const cave = segments.some((n) => segmentOf(n)?.facts.includes("caveLamps"));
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

/** "Segment 12 km 0–9 + Segment 13" — a plain English route line for logs, the guide and event fallbacks. */
export function routeText(parts: Doc<"trailOutings">["parts"], locale = "en"): string {
  return parts
    .map((part) => {
      const segment = segmentOf(part.segment);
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
      await ctx.storage.delete(photo.storageId);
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
 * What the AI guide knows about the trail (appended to its context for trips with trail blocks): the segments with
 * kid flags and seasons, the group's and each family's progress, the outings, and seasonal suggestions. Compact:
 * one line per segment.
 */
export async function trailContextText(ctx: QueryCtx, trip: Doc<"trips">, families: Doc<"families">[]): Promise<string | null> {
  if (!(await trailEnabled(ctx, trip))) return null;
  const rows = toWalkRows(await walksOf(ctx, trip._id));
  const group = computeProgress(rows);
  const today = tripToday(trip.timezone);
  const month = Number(today.slice(5, 7));
  const kidAges = families.flatMap((family) => family.members.filter((member) => member.kid && typeof member.age === "number").map((member) => member.age as number));
  const youngest = kidAges.length ? Math.min(...kidAges) : null;
  const outings = await ctx.db.query("trailOutings").withIndex("by_trip", (q) => q.eq("tripId", trip._id)).take(200);
  const familyName = new Map(families.map((family) => [family._id as string, family.name]));

  const segmentLines = TRAIL_SEGMENTS.map((segment) => {
    const done = group.segments[segment.n - 1];
    const status = done.complete ? "DONE" : done.doneKm > 0 ? `${done.doneKm}/${segment.km}km done` : "todo";
    const flags = [...segment.flags, ...(segment.family ? ["family-friendly"] : [])].join(",");
    return `${segment.n}. ${segment.from.he}–${segment.to.he} (${segment.from.en}–${segment.to.en}) ${segment.km}km, ${segment.region}, ${segment.effort}, water:${segment.water}, months:${segment.months.join("/")}${flags ? `, ${flags}` : ""} [${status}]`;
  });
  const familyLines = families.map((family) => {
    const progress = computeProgress(rows, { familyId: family._id });
    return `- ${family.name}: ${progress.doneKm} km, ${progress.completeSegments} segments complete`;
  });
  const outingLines = outings
    .sort((a, b) => (a.day ?? "9999").localeCompare(b.day ?? "9999"))
    .slice(-30)
    .map((outing) => `- ${outing.day ?? "date TBD"} [${outing.status}] ${outing.title || routeText(outing.parts)}: ${routeText(outing.parts)}; families: ${outing.familyIds.map((id) => familyName.get(id) ?? "?").join(", ") || "-"}`);
  const suggestions = suggestSegments(group, month, { youngestKid: youngest, limit: 6 })
    .map((s) => `${s.n} (${s.reasons.join(",")}${isDesert(s.n) ? ",desert: more water" : ""})`)
    .join("; ");

  return [
    `## שביל ישראל (Israel National Trail) — this trip is a family expedition walking it in parts, with no fixed end date.`,
    ...(trip.openEnded ? [`The trip has no fixed dates: the "trip dates" above are only a technical range, never mention them.`] : []),
    `Use the official SPNI numbering (56 segments, north→south). Facts are approximate; for details link to https://www.teva.org.il/israel-national-trail.`,
    `Kids' ages: ${kidAges.length ? kidAges.join(", ") : "unknown"}. Water: ~3–4 L per adult per day, 5–6 L in the desert; kids less. Avoid flood warnings; desert in winter–spring.`,
    `Group progress: ${group.doneKm}/${TRAIL_TOTAL_KM} km (${group.percent}%), ${group.completeSegments}/56 segments complete. Badges: ${earnedTrailBadges(group).map((badge) => badge.id).join(", ") || "none yet"}.`,
    `Per family:`,
    ...familyLines,
    `Outings:`,
    ...(outingLines.length ? outingLines : ["(none yet)"]),
    `Suggested next segments for month ${month}: ${suggestions || "none in season"}.`,
    `Segments:`,
    ...segmentLines,
    `To plan an outing, tell the group to use the Outings tab (plan an outing → segments/parts, date or date poll, cars, checklist).`,
  ].join("\n");
}
