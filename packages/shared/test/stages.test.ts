import { describe, expect, it } from "vitest";
import {
  allBadges,
  completedStages,
  computeProgress,
  earnedBadges,
  type KmRange,
  nextStage,
  nextWeekdays,
  personIdOf,
  type RoutePack,
  type RouteSegment,
  type RouteStage,
  segmentStages,
  shortPart,
  stageAt,
  stageCode,
  stageEnds,
  stageLetter,
  stageMinAge,
  stageMinutes,
  stagesOfParts,
  stageStatus,
  tripStages,
  type WalkRow,
} from "../src/route/index";

/** A made-up two-segment route (10 km and 9 km official), with pack stages on segment 1 only. */
const seg = (n: number, overrides: Partial<RouteSegment> = {}): RouteSegment => ({
  n,
  from: { he: `א${n}`, en: `P${n}`, ar: `ن${n}` },
  to: { he: `א${n + 1}`, en: `P${n + 1}`, ar: `ن${n + 1}` },
  km: 10,
  region: "r",
  effort: "easy",
  water: "none",
  flags: [],
  facts: [],
  months: [1, 2, 3],
  family: true,
  ...overrides,
});
const line = (n: number) => ({ n, km: 11, start: [10, 50 - (n - 1) * 0.1] as [number, number], end: [10, 50 - n * 0.1] as [number, number], coords: [0, 0.05, 0.1].map((d) => [10, 50 - (n - 1) * 0.1 - d] as [number, number]) });
const stage = (n: number, i: number, fromKm: number, toKm: number, extra: Partial<RouteStage> = {}): RouteStage => ({
  id: `${n}${"abc"[i - 1]}`,
  n,
  i,
  fromKm,
  toKm,
  km: Math.round((toKm - fromKm) * 10) / 10,
  start: [10, 50],
  end: [10, 49.9],
  startAccess: "parking",
  endAccess: "road",
  ...extra,
});
const PACK: RoutePack = {
  id: "test",
  version: "1",
  title: { he: "מסלול", en: "Route", ar: "مسار", es: "Ruta" },
  attribution: "test data",
  regions: [{ key: "r", name: { he: "א", en: "A", ar: "ا", es: "A" }, from: 1, to: 2 }],
  segments: [seg(1, { facts: ["caveLamps"] }), seg(2, { km: 9, effort: "hard", flags: ["ladders"] })],
  geometry: [line(1), line(2)],
  stages: [stage(1, 1, 0, 4.6, { endName: { he: "מעיין", en: "Spring" }, water: true }), stage(1, 2, 4.6, 10, { startName: { he: "מעיין", en: "Spring" }, endAccess: "parking" })],
};

const group = (segment: number, fromKm: number, toKm: number, people?: string[]): WalkRow => ({ segment, fromKm, toKm, scope: "group", familyIds: ["a"], people });

describe("stages", () => {
  it("uses the pack's stages, falls back to km splits, and applies a trip's split points", () => {
    expect(segmentStages(PACK, 1).map((s) => s.id)).toEqual(["1a", "1b"]);
    // Segment 2 has no pack stages: ~4.5 km pieces, flagged approx
    const two = segmentStages(PACK, 2);
    expect(two.map((s) => [s.fromKm, s.toKm])).toEqual([
      [0, 4.5],
      [4.5, 9],
    ]);
    expect(two.every((s) => s.startAccess === "approx" && s.endAccess === "approx")).toBe(true);
    // A trip split near a pack end keeps that end's access and name; others are approx
    const custom = segmentStages(PACK, 1, [4.8, 7]);
    expect(custom.map((s) => [s.fromKm, s.toKm])).toEqual([
      [0, 4.8],
      [4.8, 7],
      [7, 10],
    ]);
    expect(custom[0]).toMatchObject({ endAccess: "road", endName: { en: "Spring" }, custom: true, water: true });
    expect(custom[1].endAccess).toBe("approx");
    const all = tripStages(PACK, [{ segment: 1, splits: [4.8, 7] }]);
    expect(all.map((s) => s.id)).toEqual(["1a", "1b", "1c", "2a", "2b"]);
    expect(tripStages(PACK).map((s) => s.id)).toEqual(["1a", "1b", "2a", "2b"]);
  });

  it("names, codes, letters, time and age", () => {
    expect(stageLetter(2, "he")).toBe("ב");
    expect(stageLetter(3, "ar")).toBe("ج");
    expect(stageCode({ n: 4, i: 2 }, "en")).toBe("4b");
    const [a, b] = segmentStages(PACK, 1);
    expect(stageEnds(PACK, a, 2, "en")).toEqual({ from: "P1", to: "Spring" });
    expect(stageEnds(PACK, b, 2, "he")).toEqual({ from: "מעיין", to: "א2" });
    // ar falls back to en for map names, en has no Hebrew fallback
    expect(stageEnds(PACK, b, 2, "ar").from).toBe("Spring");
    expect(stageEnds(PACK, { ...b, startName: { he: "מעיין" } }, 2, "en").from).toBeNull();
    expect(stageMinAge(PACK.segments[0])).toBe(4);
    expect(stageMinAge(PACK.segments[1])).toBe(10);
    expect(stageMinAge({ effort: "easy", flags: ["steep"] })).toBe(7);
    expect(stageMinutes(4.4, "easy")).toBe(150);
    expect(stageMinutes(1, "easy")).toBe(30);
  });

  it("finds stages by km, the next one, a short part, and the stages an outing touches", () => {
    const stages = tripStages(PACK);
    expect(stageAt(stages, 1, 5)?.id).toBe("1b");
    expect(stageAt(stages, 1, 4.6)?.id).toBe("1b");
    expect(stageAt(stages, 1, 10)?.id).toBe("1b");
    expect(nextStage(stages, stages[1])?.id).toBe("2a");
    expect(nextStage(stages, stages[3])).toBeNull();
    expect(shortPart(stages[0])).toEqual([0, 3]);
    expect(shortPart({ fromKm: 0, toKm: 3, km: 3 })).toBeNull();
    expect(stagesOfParts(stages, [{ segment: 1, fromKm: 4, toKm: 10 }]).map((s) => s.id)).toEqual(["1a", "1b"]);
    expect(stagesOfParts(stages, [{ segment: 1, fromKm: 4.5, toKm: 10 }]).map((s) => s.id)).toEqual(["1b"]);
  });

  it("status: done when its range is walked, planned when an outing covers part of it", () => {
    const stages = tripStages(PACK);
    const progress = computeProgress(PACK, [group(1, 0, 3), group(1, 3, 4.6)]);
    const planned = new Map<number, KmRange[]>([[1, [[5, 8]]]]);
    expect(stageStatus(stages[0], progress, planned)).toBe("done");
    expect(stageStatus(stages[1], progress, planned)).toBe("planned");
    expect(stageStatus(stages[2], progress, planned)).toBe("free");
    expect(completedStages(stages, progress).map((s) => s.id)).toEqual(["1a"]);
  });

  it("per-person progress and stage stamps", () => {
    const kid = personIdOf("a", "k1");
    const rows = [group(1, 0, 4.6, [kid]), group(1, 4.6, 10, ["a:p1"])];
    const mine = computeProgress(PACK, rows, { personId: kid });
    expect(mine.doneKm).toBe(4.6);
    expect(computeProgress(PACK, rows).doneKm).toBe(10);
    const ids = earnedBadges(PACK, mine).map((badge) => badge.id);
    expect(ids).toEqual(expect.arrayContaining(["firstStage", "caveExplorer"]));
    expect(ids).not.toContain("stages5");
    expect(allBadges(PACK).map((badge) => badge.id)).toContain("stages50");
    expect(allBadges({ regions: PACK.regions }).map((badge) => badge.id)).not.toContain("firstStage");
  });

  it("next weekend days in season", () => {
    // 2026-11-28 is a Saturday: the next ones, skipping months out of season
    expect(nextWeekdays("2026-11-28", 6, 2)).toEqual(["2026-12-05", "2026-12-12"]);
    expect(nextWeekdays("2026-11-27", 6, 1)).toEqual(["2026-11-28"]);
    expect(nextWeekdays("2026-11-28", 6, 2, [1])).toEqual(["2027-01-02", "2027-01-09"]);
  });
});
