import { describe, expect, it } from "vitest";
import { fullScreenBlockOf, hasTrailBlocks, ISRAEL_TRAIL_TEMPLATE, resolveTabs, validateLayout, visibleBlocks } from "../src/layout/index";
import { haversineKm, nearestOnTrail, pointAtKm, segmentPortion, sliceLine, TRAIL_GEOMETRY } from "../src/trail/geometry";
import {
  ALL_BADGES,
  computeProgress,
  earnedTrailBadges,
  KID_FLAGS,
  mergeRanges,
  partsOf,
  percentOf,
  REGION_SEGMENTS,
  regionOf,
  SEGMENT_COUNT,
  segmentOf,
  suggestSegments,
  TRAIL_FACTS,
  TRAIL_POINTS,
  TRAIL_REGIONS,
  TRAIL_SEGMENTS,
  TRAIL_TOTAL_KM,
  type WalkRow,
  waterPlan,
} from "../src/trail/index";

const group = (segment: number, fromKm: number, toKm: number, familyIds: string[] = ["a", "b"]): WalkRow => ({ segment, fromKm, toKm, scope: "group", familyIds });
const family = (segment: number, fromKm: number, toKm: number, familyId: string): WalkRow => ({ segment, fromKm, toKm, scope: "family", familyIds: [familyId] });

describe("segment data", () => {
  it("has the 56 SPNI segments, numbered and contiguous north → south", () => {
    expect(SEGMENT_COUNT).toBe(56);
    expect(TRAIL_POINTS).toHaveLength(57);
    TRAIL_SEGMENTS.forEach((segment, index) => {
      expect(segment.n).toBe(index + 1);
      if (index > 0) expect(segment.from).toBe(TRAIL_SEGMENTS[index - 1].to);
    });
    expect(TRAIL_SEGMENTS[0].from.en).toBe("Hermon");
    expect(TRAIL_SEGMENTS[55].to.en).toBe("Eilat");
  });

  it("every segment has a sane length, a region, flags, facts, months and three names", () => {
    for (const segment of TRAIL_SEGMENTS) {
      expect(segment.km, `segment ${segment.n}`).toBeGreaterThanOrEqual(10);
      expect(segment.km, `segment ${segment.n}`).toBeLessThanOrEqual(30);
      expect(TRAIL_REGIONS).toContain(segment.region);
      expect(Array.isArray(segment.flags)).toBe(true);
      for (const flag of segment.flags) expect(KID_FLAGS).toContain(flag);
      for (const fact of segment.facts) expect(TRAIL_FACTS).toContain(fact);
      expect(segment.months.length).toBeGreaterThan(0);
      for (const month of segment.months) expect(month >= 1 && month <= 12).toBe(true);
      for (const name of [segment.from, segment.to]) expect(name.he && name.en && name.ar).toBeTruthy();
    }
    expect(TRAIL_TOTAL_KM).toBeGreaterThan(1000);
    expect(TRAIL_TOTAL_KM).toBeLessThan(1150);
  });

  it("regions cover 1–56 in order without gaps", () => {
    let next = 1;
    for (const region of TRAIL_REGIONS) {
      const [from, to] = REGION_SEGMENTS[region];
      expect(from).toBe(next);
      next = to + 1;
    }
    expect(next).toBe(57);
    expect(regionOf(33)).toBe("judeanDesert");
    expect(regionOf(45)).toBe("aravaEilat");
  });

  it("kid flags follow the research", () => {
    const withFlag = (flag: string) => TRAIL_SEGMENTS.filter((segment) => segment.flags.includes(flag as never)).map((segment) => segment.n);
    expect(withFlag("ladders")).toEqual([38, 39, 48, 56]);
    expect(withFlag("heights")).toEqual([38, 41]);
    expect(withFlag("floodClosure")).toEqual([33, 34, 35, 36, 37, 38]);
    expect(withFlag("firingZone")).toEqual([49]);
    expect(withFlag("wetDanger")).toEqual([3, 9, 11]);
  });
});

describe("route geometry (OpenStreetMap)", () => {
  it("is 56 contiguous segments with sane lengths, small enough to ship", () => {
    expect(TRAIL_GEOMETRY.segments).toHaveLength(56);
    expect(TRAIL_GEOMETRY.attribution).toContain("OpenStreetMap");
    expect(JSON.stringify(TRAIL_GEOMETRY).length).toBeLessThan(300_000);
    TRAIL_GEOMETRY.segments.forEach((geometry, index) => {
      expect(geometry.n).toBe(index + 1);
      expect(geometry.coords.length).toBeGreaterThan(5);
      expect(geometry.coords[0]).toEqual(geometry.start);
      expect(geometry.coords[geometry.coords.length - 1]).toEqual(geometry.end);
      if (index > 0) expect(geometry.start).toEqual(TRAIL_GEOMETRY.segments[index - 1].end);
      // Computed length within 25% of the official one
      const official = segmentOf(geometry.n)!.km;
      expect(Math.abs(geometry.km - official) / official, `segment ${geometry.n}`).toBeLessThan(0.25);
    });
    // North → south
    expect(TRAIL_GEOMETRY.segments[0].start[1]).toBeGreaterThan(33);
    expect(TRAIL_GEOMETRY.segments[55].end[1]).toBeLessThan(29.6);
    expect(TRAIL_GEOMETRY.totalKm).toBeGreaterThan(1000);
  });

  it("slices a segment by km and finds the nearest point on the trail", () => {
    const whole = segmentPortion(12, 0, segmentOf(12)!.km);
    expect(whole[0]).toEqual(TRAIL_GEOMETRY.segments[11].start);
    const half = segmentPortion(12, 0, segmentOf(12)!.km / 2);
    expect(half.length).toBeGreaterThan(1);
    const middle = pointAtKm(12, segmentOf(12)!.km / 2)!;
    const found = nearestOnTrail(middle)!;
    expect(found.n).toBe(12);
    expect(found.offKm).toBeLessThan(0.05);
    expect(Math.abs(found.km - segmentOf(12)!.km / 2)).toBeLessThan(0.5);
    expect(sliceLine([[0, 0], [0, 1]], 0.25, 0.75)).toEqual([[0, 0.25], [0, 0.75]]);
    expect(haversineKm([35, 31], [35, 32])).toBeCloseTo(111.2, 0);
  });
});

describe("progress by km", () => {
  it("merges overlapping parts and counts them once", () => {
    expect(mergeRanges([[5, 9], [0, 4], [3, 6], [12, 14]])).toEqual([[0, 9], [12, 14]]);
    const progress = computeProgress([group(13, 0, 9), group(13, 7, 12)]);
    expect(progress.segments[12].doneKm).toBe(12);
    expect(progress.segments[12].complete).toBe(false);
    expect(progress.doneKm).toBe(12);
  });

  it("completes a segment when its parts cover its whole length (family days)", () => {
    const km = segmentOf(13)!.km; // 24
    const progress = computeProgress([group(13, 0, 9), group(13, 9, km)]);
    expect(progress.segments[12].complete).toBe(true);
    expect(progress.completeSegments).toBe(1);
    // Out-of-range km are clamped to the segment
    expect(computeProgress([group(13, -5, 100)]).segments[12].doneKm).toBe(km);
  });

  it("separates group progress from each family's (make-up walks count only for that family)", () => {
    const rows = [group(1, 0, 12, ["a"]), family(1, 0, 12, "b"), group(2, 0, 10, ["a", "b"])];
    expect(computeProgress(rows).doneKm).toBe(22);
    expect(computeProgress(rows, { familyId: "a" }).doneKm).toBe(22);
    expect(computeProgress(rows, { familyId: "b" }).doneKm).toBe(22);
    expect(computeProgress(rows, { familyId: "c" }).doneKm).toBe(0);
    // b only made up segment 1 for themselves: the group's segment 1 doesn't depend on it
    expect(computeProgress([family(1, 0, 12, "b")]).doneKm).toBe(0);
  });

  it("regions, percent and badges", () => {
    const upper = TRAIL_SEGMENTS.filter((segment) => segment.region === "upperGalilee");
    const progress = computeProgress(upper.map((segment) => group(segment.n, 0, segment.km)));
    expect(progress.regions.find((region) => region.region === "upperGalilee")).toMatchObject({ complete: true, percent: 100 });
    expect(progress.completeSegments).toBe(10);
    const badges = earnedTrailBadges(progress).map((badge) => badge.id);
    expect(badges).toEqual(expect.arrayContaining(["firstSteps", "firstSegment", "km10", "km100", "segments10", "northStar", "region-upperGalilee"]));
    expect(badges).not.toContain("desertWalker");
    expect(percentOf(0.1, 1000)).toBe(1);
    expect(percentOf(999.99, 1000)).toBe(100);
    expect(percentOf(990, 1000)).toBe(99);
    const all = computeProgress(TRAIL_SEGMENTS.map((segment) => group(segment.n, 0, segment.km)));
    expect(all.percent).toBe(100);
    expect(earnedTrailBadges(all)).toHaveLength(ALL_BADGES.length);
  });
});

describe("Israel Trail layout template", () => {
  it("validates, needs renderer 2 and resolves to Now · Trail · Outings · Guide · More", () => {
    const result = validateLayout(JSON.parse(JSON.stringify(ISRAEL_TRAIL_TEMPLATE)));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.minClientVersion).toBe(2);
    expect(hasTrailBlocks(result.spec)).toBe(true);
    expect(resolveTabs(result.spec, "kid").map((tab) => tab.route)).toEqual(["index", "tab1", "tab2", "guide", "more"]);
    // An older renderer skips the trail blocks
    expect(visibleBlocks(result.spec.screens[0], "member", result.spec, 1).map((block) => block.type)).toEqual(["hero"]);
    expect(fullScreenBlockOf(result.spec.screens.find((screen) => screen.id === "trail"))?.type).toBe("trailMap");
  });

  it("a full-screen block must be alone on its screen", () => {
    const spec = JSON.parse(JSON.stringify(ISRAEL_TRAIL_TEMPLATE));
    spec.screens.find((screen: { id: string }) => screen.id === "trail").blocks.push({ id: "x", type: "richText", config: { body: { en: "hi" } } });
    const result = validateLayout(spec);
    expect(result.ok).toBe(false);
    const broken = JSON.parse(JSON.stringify(ISRAEL_TRAIL_TEMPLATE));
    broken.screens[0].blocks[2].config.more.screen = "nowhere";
    expect(validateLayout(broken).ok).toBe(false);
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
    const done = computeProgress([group(1, 0, 12)]);
    const july = suggestSegments(done, 7, { youngestKid: 6 });
    for (const suggestion of july) {
      expect(segmentOf(suggestion.n)!.months).toContain(7);
      expect(segmentOf(suggestion.n)!.effort).not.toBe("hard");
      expect(suggestion.n).not.toBe(1);
    }
    expect(suggestSegments(done, 1).length).toBe(5);
  });
});
