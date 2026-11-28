import { isDesert, packTotalKm, type RoutePack, type RouteSegment, type RouteStage, segmentOf } from "./pack";

/**
 * Route progress, pure (the server computes it, the app and tests read the same numbers). Every function takes the
 * route pack it works on.
 *
 * A walk row says "km fromKm–toKm of segment n were walked" (km measured along the segment from its start, official
 * length). Group progress = every row of the whole group ("group" scope). A family's progress = every row that
 * credits that family: the group outings they joined, plus parts they made up on their own ("family" scope).
 * Overlaps count once; a segment is complete when its whole length is covered.
 */

type Pack = Pick<RoutePack, "segments" | "regions">;

export type KmRange = [number, number];

export interface WalkRow {
  segment: number;
  fromKm: number;
  toKm: number;
  /** "group": walked by the group (counts for the group and the families that came); "family": a family's make-up */
  scope: "group" | "family";
  /** Families credited with this walk */
  familyIds: string[];
  /** People who walked it ("<familyId>:<memberKey>", personIdOf), when recorded */
  people?: string[];
}

/** Rounding slack: a segment is complete within 50 m of its full length. */
export const COMPLETE_SLACK_KM = 0.05;

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Sorted, non-overlapping ranges (touching ranges are joined). */
export function mergeRanges(ranges: KmRange[]): KmRange[] {
  const sorted = ranges
    .filter(([from, to]) => Number.isFinite(from) && Number.isFinite(to) && to > from)
    .map(([from, to]) => [from, to] as KmRange)
    .sort((a, b) => a[0] - b[0]);
  const out: KmRange[] = [];
  for (const [from, to] of sorted) {
    const last = out[out.length - 1];
    if (last && from <= last[1] + 1e-9) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

export const rangesKm = (ranges: KmRange[]) => mergeRanges(ranges).reduce((sum, [from, to]) => sum + (to - from), 0);

/** A range clamped to the segment's length; null when nothing is left. */
export function clampRange(segment: Pick<RouteSegment, "km">, fromKm: number, toKm: number): KmRange | null {
  const from = Math.max(0, Math.min(fromKm, toKm));
  const to = Math.min(segment.km, Math.max(fromKm, toKm));
  return to - from > 1e-6 ? [from, to] : null;
}

export interface SegmentProgress {
  n: number;
  km: number;
  doneKm: number;
  ranges: KmRange[];
  complete: boolean;
}

export interface RegionProgress {
  region: string;
  doneKm: number;
  totalKm: number;
  percent: number;
  complete: boolean;
}

export interface RouteProgress {
  segments: SegmentProgress[];
  doneKm: number;
  totalKm: number;
  /** Whole-number percent of the official total */
  percent: number;
  completeSegments: number;
  segmentCount: number;
  regions: RegionProgress[];
}

/** Rows that count for the group (familyId absent), one family, or one person (personId). */
export function rowsFor(rows: WalkRow[], familyId?: string | null, personId?: string | null): WalkRow[] {
  if (personId) return rows.filter((row) => row.people?.includes(personId));
  if (!familyId) return rows.filter((row) => row.scope === "group");
  return rows.filter((row) => row.familyIds.includes(familyId));
}

/** A person's id in walk rows: their family and their key in it. */
export const personIdOf = (familyId: string, memberKey: string) => `${familyId}:${memberKey}`;

export function computeProgress(pack: Pack, rows: WalkRow[], options: { familyId?: string | null; personId?: string | null } = {}): RouteProgress {
  const mine = rowsFor(rows, options.familyId, options.personId);
  const bySegment = new Map<number, KmRange[]>();
  for (const row of mine) {
    const segment = segmentOf(pack, row.segment);
    if (!segment) continue;
    const range = clampRange(segment, row.fromKm, row.toKm);
    if (!range) continue;
    if (!bySegment.has(segment.n)) bySegment.set(segment.n, []);
    bySegment.get(segment.n)!.push(range);
  }
  const segments: SegmentProgress[] = pack.segments.map((segment) => {
    const ranges = mergeRanges(bySegment.get(segment.n) ?? []);
    const doneKm = Math.min(segment.km, rangesKm(ranges));
    return { n: segment.n, km: segment.km, doneKm: round1(doneKm), ranges, complete: doneKm >= segment.km - COMPLETE_SLACK_KM };
  });
  const doneKm = segments.reduce((sum, segment) => sum + (segment.complete ? segment.km : segment.doneKm), 0);
  const regions: RegionProgress[] = pack.regions.map((region) => {
    const inRegion = segments.filter((segment) => segment.n >= region.from && segment.n <= region.to);
    const total = inRegion.reduce((sum, segment) => sum + segment.km, 0);
    const done = inRegion.reduce((sum, segment) => sum + (segment.complete ? segment.km : segment.doneKm), 0);
    return { region: region.key, doneKm: round1(done), totalKm: round1(total), percent: percentOf(done, total), complete: inRegion.length > 0 && inRegion.every((segment) => segment.complete) };
  });
  const totalKm = packTotalKm(pack);
  return {
    segments,
    doneKm: round1(doneKm),
    totalKm,
    percent: percentOf(doneKm, totalKm),
    completeSegments: segments.filter((segment) => segment.complete).length,
    segmentCount: segments.length,
    regions,
  };
}

/** Whole-number percent; shows 1% as soon as anything is done and 100% only when everything is. */
export function percentOf(done: number, total: number): number {
  if (total <= 0 || done <= 0) return 0;
  if (done >= total - COMPLETE_SLACK_KM) return 100;
  return Math.min(99, Math.max(1, Math.round((done / total) * 100)));
}

// ── badges ───────────────────────────────────────────────────────────

export type BadgeIcon = "footprints" | "boot" | "mountain" | "medal" | "trophy" | "cactus" | "ladder" | "flag" | "map" | "star" | "stamp" | "cave";
export interface RouteBadge {
  /** Translated as trail.badge.<id>; region badges: trail.badge.regionDone with the region's name from the pack */
  id: string;
  icon: BadgeIcon;
  region?: string;
}

const KM_BADGES: [number, string, BadgeIcon][] = [
  [10, "km10", "boot"],
  [50, "km50", "boot"],
  [100, "km100", "medal"],
  [250, "km250", "medal"],
  [500, "km500", "trophy"],
];
const PERCENT_BADGES: [number, string, BadgeIcon][] = [
  [25, "pct25", "star"],
  [50, "pct50", "star"],
  [75, "pct75", "star"],
  [100, "pct100", "trophy"],
];

const STAGE_BADGES: [number, string, BadgeIcon][] = [
  [1, "firstStage", "stamp"],
  [5, "stages5", "stamp"],
  [10, "stages10", "stamp"],
  [25, "stages25", "medal"],
  [50, "stages50", "trophy"],
];

/** Every badge of a pack, in display order (earned ones are a subset). Stage stamps when the pack has stages. */
export function allBadges(pack: Pick<RoutePack, "regions"> & { stages?: RoutePack["stages"] }): RouteBadge[] {
  const stages: RouteBadge[] = pack.stages?.length ? [...STAGE_BADGES.map(([, id, icon]) => ({ id, icon })), { id: "caveExplorer", icon: "cave" }] : [];
  return [
    { id: "firstSteps", icon: "footprints" },
    ...stages,
    { id: "firstSegment", icon: "flag" },
    ...KM_BADGES.map(([, id, icon]) => ({ id, icon })),
    { id: "segments10", icon: "map" },
    ...PERCENT_BADGES.map(([, id, icon]) => ({ id, icon })),
    ...(pack.regions.some((region) => region.desert) ? [{ id: "desertWalker", icon: "cactus" as BadgeIcon }] : []),
    { id: "ladderHero", icon: "ladder" },
    { id: "startPoint", icon: "mountain" },
    { id: "finishLine", icon: "flag" },
    ...pack.regions.map((region) => ({ id: `region-${region.key}`, icon: "mountain" as BadgeIcon, region: region.key })),
  ];
}

/** Km of [fromKm, toKm] covered by merged ranges. */
export function coveredKm(ranges: KmRange[], fromKm: number, toKm: number): number {
  let sum = 0;
  for (const [from, to] of ranges) sum += Math.max(0, Math.min(to, toKm) - Math.max(from, fromKm));
  return sum;
}

/** Stages whose whole range is covered by the progress' walked ranges. */
export function completedStages<T extends Pick<RouteStage, "n" | "fromKm" | "toKm" | "km">>(stages: T[], progress: Pick<RouteProgress, "segments">): T[] {
  return stages.filter((stage) => {
    const segment = progress.segments[stage.n - 1];
    if (!segment) return false;
    return segment.complete || coveredKm(segment.ranges, stage.fromKm, stage.toKm) >= stage.km - COMPLETE_SLACK_KM;
  });
}

/** Badges earned; stage stamps count `stages` (default: the pack's own). */
export function earnedBadges(pack: Pack & { stages?: RoutePack["stages"] }, progress: RouteProgress, stages: RouteStage[] | undefined = pack.stages): RouteBadge[] {
  const earned = new Set<string>();
  if (stages?.length) {
    const doneStages = completedStages(stages, progress);
    for (const [count, id] of STAGE_BADGES) if (doneStages.length >= count) earned.add(id);
    if (doneStages.some((stage) => segmentOf(pack, stage.n)?.facts.includes("caveLamps"))) earned.add("caveExplorer");
  }
  if (progress.doneKm > 0) earned.add("firstSteps");
  if (progress.completeSegments >= 1) earned.add("firstSegment");
  for (const [km, id] of KM_BADGES) if (progress.doneKm >= km) earned.add(id);
  if (progress.completeSegments >= 10) earned.add("segments10");
  for (const [percent, id] of PERCENT_BADGES) if (progress.percent >= percent) earned.add(id);
  const complete = progress.segments.filter((segment) => segment.complete);
  if (complete.some((segment) => isDesert(pack, segment.n))) earned.add("desertWalker");
  if (complete.some((segment) => segmentOf(pack, segment.n)?.flags.includes("ladders"))) earned.add("ladderHero");
  if (complete.some((segment) => segment.n === 1)) earned.add("startPoint");
  if (complete.some((segment) => segment.n === pack.segments.length)) earned.add("finishLine");
  for (const region of progress.regions) if (region.complete) earned.add(`region-${region.region}`);
  return allBadges({ regions: pack.regions, stages }).filter((badge) => earned.has(badge.id));
}

// ── planning helpers ─────────────────────────────────────────────────

/** Suggested family-day parts of a segment: explicit split points, else pieces of at most ~12 km. */
export function partsOf(segment: Pick<RouteSegment, "km">, splits?: number[] | null): KmRange[] {
  const points = (splits ?? []).filter((km) => km > 0.2 && km < segment.km - 0.2).sort((a, b) => a - b);
  if (!points.length) {
    const pieces = Math.max(1, Math.ceil(segment.km / 12));
    for (let i = 1; i < pieces; i++) points.push(Math.round(((segment.km * i) / pieces) * 2) / 2);
  }
  const edges = [0, ...points, segment.km];
  const out: KmRange[] = [];
  for (let i = 0; i < edges.length - 1; i++) if (edges[i + 1] > edges[i]) out.push([edges[i], edges[i + 1]]);
  return out;
}

/** Water to carry (litres) for one day: 3–4 L per adult, 5–6 L in the desert; kids less. */
export function waterPlan({ adults, kids, desert, km }: { adults: number; kids: number; desert: boolean; km: number }) {
  const short = km > 0 && km < 10 ? 0.75 : 1;
  const half = (litres: number) => Math.ceil(litres * short * 2) / 2;
  const perAdult = half(desert ? 5.5 : 3.5);
  const perKid = half(desert ? 3 : 2);
  return { perAdult, perKid, total: Math.round((perAdult * Math.max(0, adults) + perKid * Math.max(0, kids)) * 10) / 10 };
}

/** Desert segments need more water; any of the parts in the desert counts. */
export const anyDesert = (pack: Pick<RoutePack, "regions">, segments: number[]) => segments.some((n) => isDesert(pack, n));

export interface Suggestion {
  n: number;
  score: number;
  reasons: ("season" | "family" | "easy" | "short" | "started" | "next")[];
}

/**
 * Next segments to walk: not complete, in season this month, kid-friendly first (easy, family, few hazards), with a
 * nudge for segments already started and for the ones next to finished ones. youngestKid < 8 avoids hard segments.
 */
export function suggestSegments(pack: Pack, progress: RouteProgress, month: number, options: { youngestKid?: number | null; limit?: number } = {}): Suggestion[] {
  const done = new Set(progress.segments.filter((segment) => segment.complete).map((segment) => segment.n));
  const started = new Set(progress.segments.filter((segment) => !segment.complete && segment.doneKm > 0).map((segment) => segment.n));
  const young = options.youngestKid != null && options.youngestKid < 8;
  const out: Suggestion[] = [];
  for (const segment of pack.segments) {
    if (done.has(segment.n)) continue;
    if (!segment.months.includes(month)) continue;
    if (young && segment.effort === "hard") continue;
    const reasons: Suggestion["reasons"] = ["season"];
    let score = 10;
    if (segment.family) {
      score += 6;
      reasons.push("family");
    }
    if (segment.effort === "easy") {
      score += 4;
      reasons.push("easy");
    } else if (segment.effort === "hard") score -= 4;
    if (segment.km <= 15) {
      score += 2;
      reasons.push("short");
    }
    score -= segment.flags.length * 2;
    if (started.has(segment.n)) {
      score += 5;
      reasons.push("started");
    }
    if (done.has(segment.n - 1) || done.has(segment.n + 1)) {
      score += 2;
      reasons.push("next");
    }
    out.push({ n: segment.n, score, reasons });
  }
  return out.sort((a, b) => b.score - a.score || a.n - b.n).slice(0, options.limit ?? 5);
}
