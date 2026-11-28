import { describe, expect, it } from "vitest";
import {
  allBadges,
  boundsOf,
  computeProgress,
  earnedBadges,
  haversineKm,
  mergeRanges,
  nearestOnRoute,
  packTotalKm,
  partsOf,
  percentOf,
  pointAtKm,
  regionName,
  type RoutePack,
  type RouteSegment,
  segmentName,
  segmentOf,
  segmentPortion,
  sliceLine,
  suggestSegments,
  type WalkRow,
  waterPlan,
} from "../src/route/index";

/** A made-up three-segment route along a meridian (each segment ≈ 11.1 km of line, 10 km official). */
const seg = (n: number, overrides: Partial<RouteSegment> = {}): RouteSegment => ({
  n,
  from: { he: `א${n}`, en: `P${n}`, ar: `ن${n}` },
  to: { he: `א${n + 1}`, en: `P${n + 1}`, ar: `ن${n + 1}`, es: `Q${n + 1}` },
  km: 10,
  region: n === 3 ? "south" : "north",
  effort: "easy",
  water: "yes",
  flags: [],
  facts: [],
  months: [1, 2, 3, 10, 11, 12],
  family: true,
  ...overrides,
});
const line = (n: number) => ({ n, km: 11.1, start: [10, 50 - (n - 1) * 0.1] as [number, number], end: [10, 50 - n * 0.1] as [number, number], coords: [0, 0.05, 0.1].map((d) => [10, 50 - (n - 1) * 0.1 - d] as [number, number]) });
const PACK: RoutePack = {
  id: "test",
  version: "1",
  title: { he: "מסלול", en: "Route", ar: "مسار", es: "Ruta" },
  attribution: "test data",
  regions: [
    { key: "north", name: { he: "צפון", en: "North", ar: "شمال", es: "Norte" }, from: 1, to: 2 },
    { key: "south", name: { he: "דרום", en: "South", ar: "جنوب", es: "Sur" }, from: 3, to: 3, desert: true },
  ],
  segments: [seg(1), seg(2, { flags: ["ladders"], effort: "hard" }), seg(3, { months: [7] })],
  geometry: [line(1), line(2), line(3)],
};

const group = (segment: number, fromKm: number, toKm: number, familyIds: string[] = ["a", "b"]): WalkRow => ({ segment, fromKm, toKm, scope: "group", familyIds });
const family = (segment: number, fromKm: number, toKm: number, familyId: string): WalkRow => ({ segment, fromKm, toKm, scope: "family", familyIds: [familyId] });

describe("pack readers", () => {
  it("reads segments, totals, names and regions", () => {
    expect(segmentOf(PACK, 2)?.n).toBe(2);
    expect(segmentOf(PACK, 4)).toBeNull();
    expect(segmentOf(PACK, 1.5)).toBeNull();
    expect(packTotalKm(PACK)).toBe(30);
    expect(segmentName(PACK.segments[0], "he")).toBe("א1 – א2");
    expect(segmentName(PACK.segments[0], "es")).toBe("P1 – Q2");
    expect(regionName(PACK, "south", "ar")).toBe("جنوب");
  });
});

describe("progress by km", () => {
  it("merges overlapping parts and counts them once", () => {
    expect(mergeRanges([[5, 9], [0, 4], [3, 6], [12, 14]])).toEqual([[0, 9], [12, 14]]);
    const progress = computeProgress(PACK, [group(1, 0, 6), group(1, 4, 8)]);
    expect(progress.segments[0].doneKm).toBe(8);
    expect(progress.segments[0].complete).toBe(false);
    expect(progress.doneKm).toBe(8);
    expect(progress.segmentCount).toBe(3);
  });

  it("completes a segment when its parts cover its whole length; clamps out-of-range km", () => {
    const progress = computeProgress(PACK, [group(1, 0, 4), group(1, 4, 10)]);
    expect(progress.segments[0].complete).toBe(true);
    expect(progress.completeSegments).toBe(1);
    expect(computeProgress(PACK, [group(1, -5, 100)]).segments[0].doneKm).toBe(10);
  });

  it("separates group progress from each family's", () => {
    const rows = [group(1, 0, 10, ["a"]), family(1, 0, 10, "b"), group(2, 0, 5, ["a", "b"])];
    expect(computeProgress(PACK, rows).doneKm).toBe(15);
    expect(computeProgress(PACK, rows, { familyId: "b" }).doneKm).toBe(15);
    expect(computeProgress(PACK, rows, { familyId: "c" }).doneKm).toBe(0);
    expect(computeProgress(PACK, [family(1, 0, 10, "b")]).doneKm).toBe(0);
  });

  it("regions, percent and badges", () => {
    const north = computeProgress(PACK, [group(1, 0, 10), group(2, 0, 10)]);
    expect(north.regions.find((region) => region.region === "north")).toMatchObject({ complete: true, percent: 100 });
    const ids = earnedBadges(PACK, north).map((badge) => badge.id);
    expect(ids).toEqual(expect.arrayContaining(["firstSteps", "firstSegment", "km10", "ladderHero", "startPoint", "region-north"]));
    expect(ids).not.toContain("desertWalker");
    expect(ids).not.toContain("finishLine");
    expect(percentOf(0.1, 1000)).toBe(1);
    expect(percentOf(999.99, 1000)).toBe(100);
    expect(percentOf(990, 1000)).toBe(99);
    const all = computeProgress(PACK, PACK.segments.map((segment) => group(segment.n, 0, segment.km)));
    expect(all.percent).toBe(100);
    const earned = earnedBadges(PACK, all).map((badge) => badge.id);
    expect(earned).toEqual(expect.arrayContaining(["desertWalker", "finishLine", "region-south", "pct100"]));
    expect(allBadges(PACK).some((badge) => badge.region === "south")).toBe(true);
  });
});

describe("geometry", () => {
  it("slices segments by km, finds the nearest point and bounds", () => {
    const half = segmentPortion(PACK, 2, 0, 5);
    expect(half[0]).toEqual(PACK.geometry[1].start);
    expect(half[half.length - 1][1]).toBeCloseTo(49.85, 5);
    const middle = pointAtKm(PACK, 2, 5)!;
    const found = nearestOnRoute(PACK, middle)!;
    expect(found.n).toBe(2);
    expect(found.offKm).toBeLessThan(0.05);
    expect(found.km).toBeCloseTo(5, 0);
    expect(sliceLine([[0, 0], [0, 1]], 0.25, 0.75)).toEqual([[0, 0.25], [0, 0.75]]);
    expect(haversineKm([35, 31], [35, 32])).toBeCloseTo(111.2, 0);
    const bounds = boundsOf(PACK.geometry.map((g) => g.coords))!;
    expect(bounds.minLat).toBeCloseTo(49.7, 6);
    expect(bounds).toMatchObject({ minLng: 10, maxLng: 10, maxLat: 50 });
  });
});

describe("planning helpers", () => {
  it("splits long segments into family days", () => {
    expect(partsOf({ km: 10 })).toEqual([[0, 10]]);
    expect(partsOf({ km: 21 })).toEqual([[0, 10.5], [10.5, 21]]);
    expect(partsOf({ km: 21 }, [9])).toEqual([[0, 9], [9, 21]]);
    expect(partsOf({ km: 29 })).toHaveLength(3);
  });

  it("plans more water in the desert", () => {
    expect(waterPlan({ adults: 2, kids: 2, desert: false, km: 12 })).toEqual({ perAdult: 3.5, perKid: 2, total: 11 });
    expect(waterPlan({ adults: 2, kids: 0, desert: true, km: 15 }).perAdult).toBe(5.5);
    expect(waterPlan({ adults: 1, kids: 0, desert: false, km: 6 }).perAdult).toBe(3);
  });

  it("suggests in-season, kid-friendly segments that aren't done", () => {
    const done = computeProgress(PACK, [group(1, 0, 10)]);
    expect(suggestSegments(PACK, done, 1, { youngestKid: 5 }).map((s) => s.n)).toEqual([]);
    expect(suggestSegments(PACK, done, 1).map((s) => s.n)).toEqual([2]);
    expect(suggestSegments(PACK, done, 7).map((s) => s.n)).toEqual([3]);
  });
});
