import { fullScreenBlockOf, hasTrailBlocks, resolveTabs, validateLayout, visibleBlocks } from "@together/shared/layout/index";
import { computeProgress, earnedBadges, allBadges, KID_FLAGS, nearestOnRoute, packTotalKm, pointAtKm, ROUTE_FACTS, segmentOf, segmentPortion, suggestSegments, type WalkRow } from "@together/shared/route/index";
import { describe, expect, it } from "vitest";
import { DEFAULT_PACK_ID, getPack, serverPack } from "../convex/routePacks/index";
import { EXPEDITION_TEMPLATE, HIKING_PROGRESS_TEMPLATE, STARTER_TEMPLATES } from "../convex/routePacks/templates";

/** The server-side route content (convex/routePacks): data checks against the research, plus the math on it. */

const pack = getPack(DEFAULT_PACK_ID)!;
const group = (segment: number, fromKm: number, toKm: number, familyIds: string[] = ["a", "b"]): WalkRow => ({ segment, fromKm, toKm, scope: "group", familyIds });

describe("default route pack: segments", () => {
  it("has 56 segments, numbered and contiguous", () => {
    expect(pack.id).not.toMatch(/israel/i);
    expect(pack.version).toBeTruthy();
    expect(pack.segments).toHaveLength(56);
    pack.segments.forEach((segment, index) => {
      expect(segment.n).toBe(index + 1);
      if (index > 0) expect(segment.from).toBe(pack.segments[index - 1].to);
    });
    expect(pack.segments[0].from.en).toBe("Hermon");
    expect(pack.segments[55].to.en).toBe("Eilat");
  });

  it("every segment has a sane length, a region, flags, facts, months and three names", () => {
    const regionKeys = pack.regions.map((region) => region.key);
    for (const segment of pack.segments) {
      expect(segment.km, `segment ${segment.n}`).toBeGreaterThanOrEqual(10);
      expect(segment.km, `segment ${segment.n}`).toBeLessThanOrEqual(30);
      expect(regionKeys).toContain(segment.region);
      for (const flag of segment.flags) expect(KID_FLAGS).toContain(flag);
      for (const fact of segment.facts) expect(ROUTE_FACTS).toContain(fact);
      expect(segment.months.length).toBeGreaterThan(0);
      for (const month of segment.months) expect(month >= 1 && month <= 12).toBe(true);
      for (const name of [segment.from, segment.to]) expect(name.he && name.en && name.ar).toBeTruthy();
    }
    expect(packTotalKm(pack)).toBeGreaterThan(1000);
    expect(packTotalKm(pack)).toBeLessThan(1150);
  });

  it("regions cover 1–56 in order without gaps, with names in four languages", () => {
    let next = 1;
    for (const region of pack.regions) {
      expect(region.from).toBe(next);
      next = region.to + 1;
      expect(region.name.he && region.name.en && region.name.ar && region.name.es).toBeTruthy();
    }
    expect(next).toBe(57);
    expect(pack.regions.filter((region) => region.desert).map((region) => region.from)).toEqual([31, 34, 37, 45]);
  });

  it("kid flags follow the research", () => {
    const withFlag = (flag: string) => pack.segments.filter((segment) => segment.flags.includes(flag as never)).map((segment) => segment.n);
    expect(withFlag("ladders")).toEqual([38, 39, 48, 56]);
    expect(withFlag("heights")).toEqual([38, 41]);
    expect(withFlag("floodClosure")).toEqual([33, 34, 35, 36, 37, 38]);
    expect(withFlag("restrictedZone")).toEqual([49]);
    expect(withFlag("wetDanger")).toEqual([3, 9, 11]);
  });

  it("carries guide notes, trip defaults and its template", () => {
    const server = serverPack(DEFAULT_PACK_ID)!;
    expect(server.guide.length).toBeGreaterThan(0);
    expect(server.trip.timezone).toBeTruthy();
    expect(server.template.spec).toBe(EXPEDITION_TEMPLATE);
  });
});

describe("default route pack: geometry (OpenStreetMap)", () => {
  it("is 56 contiguous segments with sane lengths, small enough to send", () => {
    expect(pack.geometry).toHaveLength(56);
    expect(pack.attribution).toContain("OpenStreetMap");
    expect(JSON.stringify(pack).length).toBeLessThan(320_000);
    pack.geometry.forEach((geometry, index) => {
      expect(geometry.n).toBe(index + 1);
      expect(geometry.coords.length).toBeGreaterThan(5);
      expect(geometry.coords[0]).toEqual(geometry.start);
      expect(geometry.coords[geometry.coords.length - 1]).toEqual(geometry.end);
      if (index > 0) expect(geometry.start).toEqual(pack.geometry[index - 1].end);
      const official = segmentOf(pack, geometry.n)!.km;
      expect(Math.abs(geometry.km - official) / official, `segment ${geometry.n}`).toBeLessThan(0.25);
    });
    expect(pack.geometry[0].start[1]).toBeGreaterThan(33);
    expect(pack.geometry[55].end[1]).toBeLessThan(29.6);
  });

  it("slices a segment by km and finds the nearest point on the route", () => {
    const whole = segmentPortion(pack, 12, 0, segmentOf(pack, 12)!.km);
    expect(whole[0]).toEqual(pack.geometry[11].start);
    const middle = pointAtKm(pack, 12, segmentOf(pack, 12)!.km / 2)!;
    const found = nearestOnRoute(pack, middle)!;
    expect(found.n).toBe(12);
    expect(found.offKm).toBeLessThan(0.05);
    expect(Math.abs(found.km - segmentOf(pack, 12)!.km / 2)).toBeLessThan(0.5);
  });
});

describe("progress on the default pack", () => {
  it("regions, percent and badges", () => {
    const first = pack.regions[0];
    const upper = pack.segments.filter((segment) => segment.region === first.key);
    const progress = computeProgress(pack, upper.map((segment) => group(segment.n, 0, segment.km)));
    expect(progress.regions[0]).toMatchObject({ complete: true, percent: 100 });
    expect(progress.completeSegments).toBe(10);
    const badges = earnedBadges(pack, progress).map((badge) => badge.id);
    expect(badges).toEqual(expect.arrayContaining(["firstSteps", "firstSegment", "km10", "km100", "segments10", "startPoint", `region-${first.key}`]));
    expect(badges).not.toContain("desertWalker");
    const all = computeProgress(pack, pack.segments.map((segment) => group(segment.n, 0, segment.km)));
    expect(all.percent).toBe(100);
    expect(earnedBadges(pack, all)).toHaveLength(allBadges(pack).length);
  });

  it("suggests in-season, kid-friendly segments that aren't done", () => {
    const done = computeProgress(pack, [group(1, 0, 12)]);
    for (const suggestion of suggestSegments(pack, done, 7, { youngestKid: 6 })) {
      expect(segmentOf(pack, suggestion.n)!.months).toContain(7);
      expect(segmentOf(pack, suggestion.n)!.effort).not.toBe("hard");
      expect(suggestion.n).not.toBe(1);
    }
    expect(suggestSegments(pack, done, 1).length).toBe(5);
  });
});

describe("route templates", () => {
  it("every starter template validates", () => {
    for (const { name, spec } of STARTER_TEMPLATES) expect(validateLayout(JSON.parse(JSON.stringify(spec))).ok, name).toBe(true);
    expect(validateLayout(JSON.parse(JSON.stringify(HIKING_PROGRESS_TEMPLATE))).ok).toBe(true);
  });

  it("the expedition template needs renderer 2 and resolves to Now · Trail · Outings · Guide · More", () => {
    const result = validateLayout(JSON.parse(JSON.stringify(EXPEDITION_TEMPLATE)));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.minClientVersion).toBe(2);
    expect(hasTrailBlocks(result.spec)).toBe(true);
    expect(resolveTabs(result.spec, "kid").map((tab) => tab.route)).toEqual(["index", "tab1", "tab2", "guide", "more"]);
    expect(visibleBlocks(result.spec.screens[0], "member", result.spec, 1).map((block) => block.type)).toEqual(["hero"]);
    expect(fullScreenBlockOf(result.spec.screens.find((screen) => screen.id === "trail"))?.type).toBe("trailMap");
  });

  it("a full-screen block must be alone on its screen", () => {
    const spec = JSON.parse(JSON.stringify(EXPEDITION_TEMPLATE));
    spec.screens.find((screen: { id: string }) => screen.id === "trail").blocks.push({ id: "x", type: "richText", config: { body: { en: "hi" } } });
    expect(validateLayout(spec).ok).toBe(false);
    const broken = JSON.parse(JSON.stringify(EXPEDITION_TEMPLATE));
    broken.screens[0].blocks[2].config.more.screen = "nowhere";
    expect(validateLayout(broken).ok).toBe(false);
  });
});
