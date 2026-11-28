import { pointAtKm } from "./geometry";
import { type Effort, type PlaceName, type RoutePack, type RouteSegment, type RouteStage, type StageName, segmentOf } from "./pack";
import { COMPLETE_SLACK_KM, coveredKm, type KmRange, type RouteProgress } from "./progress";

/**
 * Kid-sized stages: each segment is split into stages of ~3–6 km whose ends are near car access (the pack's
 * `stages`, built offline from map data). A trip's organizers may move the split points of a segment (the trip's
 * segment notes `splits`): that segment's stages are then rebuilt from those points, keeping the pack's access info
 * where a point is close to one of the pack's ends. Pure functions over a pack.
 */

type Pack = Pick<RoutePack, "segments" | "geometry"> & { stages?: RoutePack["stages"] };

/** Target length of a stage (km) when a pack has no stages of its own. */
export const STAGE_TARGET_KM = 4.5;
/** A split point within this distance (km) of a pack stage end keeps that end's access and name. */
const SNAP_KM = 0.3;

const round1 = (value: number) => Math.round(value * 10) / 10;

const LETTERS: Record<string, string> = {
  he: "אבגדהוזחטיכלמנסעפצקרשת",
  ar: "أبجدهوزحطيكلمنسعفصقرشت",
  latin: "abcdefghijklmnopqrstuvwxyz",
};

/** The letter of the i-th stage (1-based) in a language: a/b/c, א/ב/ג, أ/ب/ج. */
export function stageLetter(i: number, locale: string): string {
  const letters = Array.from(LETTERS[locale] ?? LETTERS.latin);
  return letters[i - 1] ?? String(i);
}

/** "4b" / "4ב" */
export const stageCode = (stage: Pick<RouteStage, "n" | "i">, locale: string) => `${stage.n}${stageLetter(stage.i, locale)}`;

const pickStageName = (name: StageName | undefined, locale: string): string | null => {
  if (!name) return null;
  if (locale === "he") return name.he ?? name.en ?? null;
  if (locale === "ar") return name.ar ?? name.en ?? null;
  return name.en ?? null;
};
const pickPlace = (name: PlaceName, locale: string) => (locale === "he" ? name.he : locale === "ar" ? name.ar : locale === "es" ? (name.es ?? name.en) : name.en);

/** The names of a stage's two ends in a language: segment ends use the segment's names; others may be null. */
export function stageEnds(pack: Pick<RoutePack, "segments">, stage: RouteStage, count: number, locale: string): { from: string | null; to: string | null } {
  const segment = segmentOf(pack, stage.n);
  const from = stage.i === 1 && segment ? pickPlace(segment.from, locale) : pickStageName(stage.startName, locale);
  const to = stage.i === count && segment ? pickPlace(segment.to, locale) : pickStageName(stage.endName, locale);
  return { from, to };
}

/** The youngest age a stage suits, from its segment's effort and kid flags. */
export function stageMinAge(segment: Pick<RouteSegment, "effort" | "flags">): number {
  let age = segment.effort === "easy" ? 4 : segment.effort === "moderate" ? 7 : 10;
  if (segment.flags.includes("ladders") || segment.flags.includes("heights")) age = Math.max(age, 10);
  if (segment.flags.includes("steep") || segment.flags.includes("wetDanger")) age = Math.max(age, 7);
  return age;
}

const KID_KMH: Record<Effort, number> = { easy: 2.2, moderate: 2, hard: 1.6 };
/** Walking time with kids (minutes, 15-minute steps): ~2 km/h plus a quarter for breaks. */
export function stageMinutes(km: number, effort: Effort): number {
  const minutes = (km / KID_KMH[effort]) * 60 * 1.25;
  return Math.max(30, Math.round(minutes / 15) * 15);
}

/** Pure km split of a segment into ~STAGE_TARGET_KM pieces (packs without stages). */
function kmStages(pack: Pack, segment: RouteSegment): RouteStage[] {
  const count = Math.max(1, Math.round(segment.km / STAGE_TARGET_KM));
  const edges = Array.from({ length: count + 1 }, (_, index) => round1((segment.km * index) / count));
  return fromEdges(pack, segment, edges, [], false);
}

/** Stages of a segment between the given edges (0 … km), keeping a pack stage end's access where one is close. */
function fromEdges(pack: Pack, segment: RouteSegment, edges: number[], packStages: RouteStage[], custom: boolean): RouteStage[] {
  const ends = packStages.flatMap((stage) => [
    { km: stage.fromKm, at: stage.start, access: stage.startAccess, name: stage.startName },
    { km: stage.toKm, at: stage.end, access: stage.endAccess, name: stage.endName },
  ]);
  const endAt = (km: number) => {
    const known = ends.filter((end) => Math.abs(end.km - km) <= SNAP_KM).sort((a, b) => Math.abs(a.km - km) - Math.abs(b.km - km))[0];
    if (known) return known;
    return { km, at: pointAtKm(pack, segment.n, km) ?? [0, 0], access: "approx" as const, name: undefined };
  };
  const out: RouteStage[] = [];
  for (let index = 0; index < edges.length - 1; index++) {
    const fromKm = edges[index];
    const toKm = edges[index + 1];
    if (toKm - fromKm < 0.05) continue;
    const start = endAt(fromKm);
    const end = endAt(toKm);
    const i = out.length + 1;
    const water = packStages.some((stage) => stage.water && stage.fromKm < toKm && stage.toKm > fromKm);
    out.push({
      id: `${segment.n}${stageLetter(i, "latin")}`,
      n: segment.n,
      i,
      fromKm,
      toKm,
      km: round1(toKm - fromKm),
      start: start.at,
      end: end.at,
      startAccess: start.access,
      endAccess: end.access,
      ...(start.name ? { startName: start.name } : {}),
      ...(end.name ? { endName: end.name } : {}),
      ...(water ? { water: true } : {}),
      ...(custom ? { custom: true } : {}),
    });
  }
  return out;
}

/** The stages of one segment: the trip's own split points when it has some, else the pack's stages. */
export function segmentStages(pack: Pack, n: number, splits?: number[] | null): RouteStage[] {
  const segment = segmentOf(pack, n);
  if (!segment) return [];
  const own = (pack.stages ?? []).filter((stage) => stage.n === n);
  const points = [...new Set((splits ?? []).map(round1))].filter((km) => km > 0.2 && km < segment.km - 0.2).sort((a, b) => a - b);
  if (points.length) return fromEdges(pack, segment, [0, ...points, segment.km], own, true);
  return own.length ? own : kmStages(pack, segment);
}

/** Every stage of the route in walking order, with the trip's split points applied (notes: per-segment splits). */
export function tripStages(pack: Pack, notes: { segment: number; splits: number[] }[] = []): RouteStage[] {
  const splits = new Map(notes.filter((note) => note.splits.length).map((note) => [note.segment, note.splits]));
  if (!splits.size && pack.stages?.length) {
    // Fast path: every segment uses the pack's stages (fill segments the pack doesn't cover)
    const covered = new Set(pack.stages.map((stage) => stage.n));
    if (pack.segments.every((segment) => covered.has(segment.n))) return pack.stages;
  }
  return pack.segments.flatMap((segment) => segmentStages(pack, segment.n, splits.get(segment.n)));
}

/** Stages of the same segment as `stage` (for "part i of count"). */
export const stageCount = (stages: RouteStage[], n: number) => stages.reduce((count, stage) => count + (stage.n === n ? 1 : 0), 0);

export const findStage = (stages: RouteStage[], id: string | null | undefined) => (id ? (stages.find((stage) => stage.id === id) ?? null) : null);

/** The stage that holds km of segment n (the later one on a shared end). */
export function stageAt(stages: RouteStage[], n: number, km: number): RouteStage | null {
  const mine = stages.filter((stage) => stage.n === n);
  return mine.find((stage) => km >= stage.fromKm && km < stage.toKm) ?? mine[mine.length - 1] ?? null;
}

/** The stage after `stage` along the route (next segment's first one at the end of a segment). */
export function nextStage(stages: RouteStage[], stage: RouteStage): RouteStage | null {
  const index = stages.findIndex((candidate) => candidate.id === stage.id);
  return index >= 0 ? (stages[index + 1] ?? null) : null;
}

/** The km point in the middle of a stage (photos without a place). */
export const stageMidKm = (stage: Pick<RouteStage, "fromKm" | "toKm">) => round1((stage.fromKm + stage.toKm) / 2);

/** A short day on a stage: from its start, about 60% of it (≥ 1.5 km); null when the stage is already short. */
export function shortPart(stage: Pick<RouteStage, "fromKm" | "toKm" | "km">): KmRange | null {
  if (stage.km < 3.2) return null;
  const km = Math.max(1.5, Math.min(3, Math.round(stage.km * 0.6 * 2) / 2));
  return [stage.fromKm, round1(stage.fromKm + km)];
}

export type StageStatus = "done" | "planned" | "free";

/** Done when its range is walked (progress), planned when a planned outing covers part of it, else free. */
export function stageStatus(stage: RouteStage, progress: Pick<RouteProgress, "segments">, planned: Map<number, KmRange[]>): StageStatus {
  const segment = progress.segments[stage.n - 1];
  if (segment && (segment.complete || coveredKm(segment.ranges, stage.fromKm, stage.toKm) >= stage.km - COMPLETE_SLACK_KM)) return "done";
  if (coveredKm(planned.get(stage.n) ?? [], stage.fromKm, stage.toKm) > 0.2) return "planned";
  return "free";
}

/** Stages an outing's parts touch (> 200 m of overlap). */
export function stagesOfParts(stages: RouteStage[], parts: { segment: number; fromKm: number; toKm: number }[]): RouteStage[] {
  return stages.filter((stage) => parts.some((part) => part.segment === stage.n && coveredKm([[part.fromKm, part.toKm]], stage.fromKm, stage.toKm) > 0.2));
}

/** ISO day (YYYY-MM-DD) + days. */
export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * The next `count` days on a weekday (0 = Sunday … 6 = Saturday) after today whose month is in `months` (all months
 * when empty), looking up to a year ahead.
 */
export function nextWeekdays(today: string, weekday: number, count: number, months: number[] = []): string[] {
  const out: string[] = [];
  const start = new Date(`${today}T12:00:00Z`).getUTCDay();
  let day = addDays(today, ((weekday - start + 7) % 7) || 7);
  for (let guard = 0; guard < 53 && out.length < count; guard++, day = addDays(day, 7)) {
    if (!months.length || months.includes(Number(day.slice(5, 7)))) out.push(day);
  }
  return out;
}
