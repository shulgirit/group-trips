import { describe, expect, it } from "vitest";
import {
  BLOCKS,
  BLOCK_CONFIGS,
  builtinRoutes,
  canSee,
  DEFAULT_LAYOUT,
  defaultLayout,
  diffSummary,
  earnedBadges,
  KIDS_TRIP_TEMPLATE,
  LAYOUT_ICONS,
  labelText,
  type LayoutSpec,
  percentDone,
  projectRegions,
  readSpec,
  resolveTabs,
  resolveTripPath,
  sanitizeForClient,
  scoreboard,
  bingoLines,
  validateLayout,
  visibleBlocks,
  visibleMoreMenu,
} from "../src/layout/index";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A custom layout: Now, a kids-only Games tab, an organizers-only Admin tab, Schedule, More. */
function custom(): LayoutSpec {
  const spec = defaultLayout();
  spec.tabs = [
    { id: "now", icon: "sun", screen: "now" },
    { id: "games", icon: "gamepad", screen: "games", label: { en: "Games", he: "משחקים" }, visibleTo: "kids" },
    { id: "office", icon: "settings", screen: "office", label: { en: "Office" }, visibleTo: "organizers" },
    { id: "schedule", icon: "calendar", screen: "schedule" },
    { id: "more", icon: "more", screen: "more" },
  ];
  spec.screens.push(
    { id: "games", blocks: [{ id: "hello", type: "richText", config: { body: { en: "Hi" } } }] },
    { id: "office", blocks: [{ id: "btn", type: "button", config: { label: { en: "Go" }, action: { kind: "page", page: "members" } } }] }
  );
  return spec;
}

describe("default layout = today's app", () => {
  it("resolves to the exact current tab routes, in order, for every role", () => {
    for (const role of ["owner", "admin", "member", "kid"] as const) {
      const tabs = resolveTabs(DEFAULT_LAYOUT, role);
      expect(tabs.map((tab) => tab.route)).toEqual(["index", "guide", "schedule", "places", "more"]);
      expect(tabs.map((tab) => tab.builtin)).toEqual(["now", "guide", "schedule", "places", "more"]);
      // No custom labels: every tab shows the app's own localized name
      expect(tabs.every((tab) => tab.tab.label === undefined)).toBe(true);
    }
  });

  it("uses the same system icons as the hand-written tab bar", () => {
    const icons = resolveTabs(DEFAULT_LAYOUT, "member").map((tab) => LAYOUT_ICONS[tab.tab.icon]);
    expect(icons.map((icon) => [icon.sf, icon.md])).toEqual([
      [{ default: "sun.horizon", selected: "sun.horizon.fill" }, "today"],
      ["sparkles", "auto_awesome"],
      ["calendar", "calendar_month"],
      [{ default: "mappin.and.ellipse", selected: "mappin.and.ellipse" }, "location_on"],
      ["ellipsis.circle", "more_horiz"],
    ]);
  });

  it("keeps every in-trip path unchanged and the default More rows", () => {
    const routes = builtinRoutes(resolveTabs(DEFAULT_LAYOUT, "member"));
    for (const path of ["/schedule", "/places?view=map", "/guide", "/more", "/polls", "/place/abc", ""]) expect(resolveTripPath(path, routes)).toBe(path);
    expect(resolveTripPath("/schedule", null)).toBe("/schedule");
    expect(visibleMoreMenu(DEFAULT_LAYOUT, "member")).toBeNull();
  });

  it("is a valid spec, and validation does not change it", () => {
    const result = validateLayout(clone(DEFAULT_LAYOUT));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.spec).toEqual(DEFAULT_LAYOUT);
  });
});

describe("slot mapping", () => {
  it("filters by role and gives custom tabs generic slots", () => {
    const spec = custom();
    expect(resolveTabs(spec, "kid").map((tab) => [tab.tab.id, tab.route])).toEqual([
      ["now", "index"],
      ["games", "tab1"],
      ["schedule", "schedule"],
      ["more", "more"],
    ]);
    expect(resolveTabs(spec, "admin").map((tab) => [tab.tab.id, tab.route])).toEqual([
      ["now", "index"],
      ["office", "tab1"],
      ["schedule", "schedule"],
      ["more", "more"],
    ]);
    expect(resolveTabs(spec, "member").map((tab) => tab.tab.id)).toEqual(["now", "schedule", "more"]);
  });

  it("puts the first visible tab on index and Now elsewhere on a generic slot", () => {
    const spec = custom();
    spec.tabs = [spec.tabs[3], spec.tabs[0], spec.tabs[4]]; // schedule, now, more
    const tabs = resolveTabs(spec, "member");
    expect(tabs.map((tab) => [tab.tab.id, tab.route])).toEqual([
      ["schedule", "index"],
      ["now", "tab1"],
      ["more", "more"],
    ]);
    const routes = builtinRoutes(tabs);
    expect(resolveTripPath("/schedule", routes)).toBe("");
    expect(resolveTripPath("/schedule?day=2", routes)).toBe("?day=2");
    expect(resolveTripPath("/places?view=map", routes)).toBe("/s/_places?view=map");
    expect(resolveTripPath("/guide", routes)).toBe("/s/_guide");
    expect(resolveTripPath("/polls", routes)).toBe("/polls");
  });

  it("always keeps a More tab, never first", () => {
    const spec = custom();
    spec.tabs = [spec.tabs[4], spec.tabs[3]]; // more first, then schedule
    expect(resolveTabs(spec, "member").map((tab) => [tab.tab.id, tab.route])).toEqual([
      ["schedule", "index"],
      ["more", "more"],
    ]);
    spec.tabs = [spec.tabs[1]];
    expect(resolveTabs(spec, "member").map((tab) => tab.route)).toEqual(["index", "more"]);
  });

  it("hides a built-in tab whose feature is off", () => {
    const spec = defaultLayout();
    spec.features = { guide: false };
    expect(resolveTabs(spec, "member").map((tab) => tab.route)).toEqual(["index", "schedule", "places", "more"]);
  });
});

describe("visibility", () => {
  it("maps trip roles to audiences", () => {
    expect([canSee("adults", "kid"), canSee("adults", "member"), canSee("organizers", "member"), canSee("organizers", "admin"), canSee("kids", "owner"), canSee(undefined, "kid")]).toEqual([
      false,
      true,
      false,
      true,
      false,
      true,
    ]);
  });

  it("skips unknown block types and feature-off blocks (old clients never crash)", () => {
    const screen = {
      id: "x",
      blocks: [
        { id: "a", type: "hologram", config: {} },
        { id: "b", type: "richText", config: { body: { en: "x" } } },
        { id: "c", type: "polls" },
        { id: "d", type: "richText", visibleTo: "organizers" as const, config: { body: { en: "x" } } },
      ],
    };
    expect(visibleBlocks(screen, "member", { features: { polls: false } }).map((block) => block.id)).toEqual(["b"]);
    expect(visibleBlocks(screen, "owner", null).map((block) => block.id)).toEqual(["b", "c", "d"]);
    // A renderer older than a type's `since` skips it
    expect(visibleBlocks(screen, "owner", null, 0).map((block) => block.id)).toEqual([]);
  });

  it("falls back to English, then any language", () => {
    expect(labelText({ en: "Games", he: "משחקים" }, "es")).toBe("Games");
    expect(labelText({ he: "משחקים" }, "ar")).toBe("משחקים");
    expect(labelText({ es: "Juegos", en: " " }, "he")).toBe("Juegos");
    expect(labelText(undefined, "en")).toBe("");
  });
});

describe("validation", () => {
  const issuesOf = (spec: unknown) => {
    const result = validateLayout(spec);
    return result.ok ? [] : result.issues.map((issue) => `${issue.path}: ${issue.message}`);
  };

  it("accepts the starter templates", () => {
    for (const spec of [KIDS_TRIP_TEMPLATE, custom()]) expect(issuesOf(clone(spec))).toEqual([]);
  });

  it("rejects unknown block types, bad configs and broken references", () => {
    const spec = custom();
    spec.screens[5].blocks.push({ id: "x", type: "hologram" });
    expect(issuesOf(spec).join()).toMatch(/unknown block type "hologram"/);

    const quiz = clone(KIDS_TRIP_TEMPLATE);
    (quiz.screens[3].blocks[1].config as { questions: { correct: number }[] }).questions[0].correct = 5;
    expect(issuesOf(quiz).join()).toMatch(/correct answer is not one of the options/);

    const bingo = clone(KIDS_TRIP_TEMPLATE);
    (bingo.screens[3].blocks[2].config as { cells: unknown[] }).cells.pop();
    expect(issuesOf(bingo).join()).toMatch(/needs exactly 9 cells/);

    const board = clone(KIDS_TRIP_TEMPLATE);
    (board.screens[3].blocks[3].config as { sources: string[] }).sources = ["games-hero"];
    expect(issuesOf(board).join()).toMatch(/not a quiz or bingo/);

    const missing = custom();
    missing.tabs[1].screen = "nowhere";
    expect(issuesOf(missing).join()).toMatch(/unknown screen "nowhere"/);
  });

  it("enforces the tab rules", () => {
    const one = custom();
    one.tabs = [one.tabs[0]];
    expect(issuesOf(one).join()).toMatch(/Too small|>=2|at least|too_small|expected/i);

    const six = custom();
    six.tabs.push({ id: "extra", icon: "star", screen: "games", label: { en: "x" } });
    expect(issuesOf(six).length).toBeGreaterThan(0);

    const noMore = custom();
    noMore.tabs = noMore.tabs.filter((tab) => tab.id !== "more");
    expect(issuesOf(noMore).join()).toMatch(/exactly one More tab/);

    const moreFirst = custom();
    moreFirst.tabs.unshift(moreFirst.tabs.pop()!);
    expect(issuesOf(moreFirst).join()).toMatch(/More can't be the first tab/);

    const unlabeled = custom();
    delete unlabeled.tabs[1].label;
    expect(issuesOf(unlabeled).join()).toMatch(/custom tab needs a label/);

    const mixed = custom();
    mixed.screens[0].blocks.push({ id: "t", type: "richText", config: { body: { en: "x" } } });
    expect(issuesOf(mixed).join()).toMatch(/only block on its screen/);

    const dupBlocks = custom();
    dupBlocks.screens[6].blocks[0].id = "hello";
    expect(issuesOf(dupBlocks).join()).toMatch(/duplicate block id "hello"/);
  });

  it("rejects non-https links, bad ids and garbage", () => {
    const spec = custom();
    spec.screens[6].blocks[0].config = { label: { en: "x" }, action: { kind: "url", url: "javascript:alert(1)" } };
    expect(issuesOf(spec).join()).toMatch(/https/);
    const ids = custom();
    ids.tabs[1].id = "Games Tab!";
    expect(issuesOf(ids).length).toBeGreaterThan(0);
    expect(issuesOf(null).length).toBe(1);
    expect(issuesOf({ tabs: "x" }).length).toBeGreaterThan(0);
  });

  it("computes minClientVersion from the block types (input value ignored)", () => {
    const result = validateLayout({ ...custom(), minClientVersion: 99 });
    expect(result.ok && result.spec.minClientVersion).toBe(Math.max(...Object.values(BLOCKS).map((meta) => meta.since).filter((since) => since === 1)));
  });

  it("has a config schema for every block type", () => {
    expect(Object.keys(BLOCK_CONFIGS).sort()).toEqual(Object.keys(BLOCKS).sort());
  });
});

describe("client reading", () => {
  it("never throws and keeps what it understands", () => {
    expect(readSpec(null)).toBeNull();
    expect(readSpec({ schemaVersion: 2, tabs: [], screens: [] })).toBeNull();
    const spec = readSpec({ ...custom(), tabs: [...custom().tabs, { id: 7 }], screens: [...custom().screens, { blocks: "x" }] });
    expect(spec?.tabs.length).toBe(5);
    expect(spec?.screens.length).toBe(7);
  });

  it("strips quiz answers before sending to members", () => {
    const clean = sanitizeForClient(clone(KIDS_TRIP_TEMPLATE));
    const quiz = clean.screens[3].blocks[1].config as { questions: Record<string, unknown>[] };
    expect(quiz.questions.every((question) => !("correct" in question))).toBe(true);
    expect((KIDS_TRIP_TEMPLATE.screens[3].blocks[1].config as { questions: { correct: number }[] }).questions[0].correct).toBe(1);
  });
});

describe("progress map + scores", () => {
  it("projects regions into the box and computes percent / badges", () => {
    // Eight sections of a made-up route running north → south
    const regions = Array.from({ length: 8 }, (_, i) => ({
      id: `r${i}`,
      geometry: { type: "LineString" as const, coordinates: [[10 + (i % 2) * 0.2, 50 - i * 0.5], [10.1, 50 - (i + 1) * 0.5]] as [number, number][] },
    })) as never[];
    const projected = projectRegions(regions, 200, 400);
    expect(projected).toHaveLength(8);
    for (const region of projected) {
      expect(region.d.startsWith("M")).toBe(true);
      expect(region.x).toBeGreaterThanOrEqual(0);
      expect(region.x).toBeLessThanOrEqual(200);
      expect(region.y).toBeGreaterThanOrEqual(0);
      expect(region.y).toBeLessThanOrEqual(400);
    }
    // North is above south
    expect(projected[0].y).toBeLessThan(projected[7].y);
    expect(percentDone(3, 8)).toBe(38);
    expect(percentDone(0, 0)).toBe(0);
    const badges = [
      { percent: 50, label: { en: "Half" } },
      { percent: 25, label: { en: "Quarter" } },
    ];
    expect(earnedBadges(badges, 38).map((badge) => badge.label.en)).toEqual(["Quarter"]);
  });

  it("scores quizzes and bingo (with line bonus)", () => {
    const cells = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
    expect(bingoLines(3, cells, new Set(["a", "b", "c"]))).toBe(1);
    expect(bingoLines(3, cells, new Set(["a", "e", "i", "c", "g"]))).toBe(2);
    const rows = [
      { blockId: "quiz", scope: "user" as const, ownerKey: "u1", key: "q1", value: { answer: 1, correct: true, points: 10 } },
      { blockId: "quiz", scope: "user" as const, ownerKey: "u1", key: "q2", value: { answer: 0, correct: false, points: 0 } },
      { blockId: "quiz", scope: "user" as const, ownerKey: "u2", key: "q1", value: { answer: 1, correct: true, points: 10 } },
      ...["a", "b", "c"].map((key) => ({ blockId: "bingo", scope: "user" as const, ownerKey: "u2", key, value: { done: true } })),
      { blockId: "bingo", scope: "user" as const, ownerKey: "u1", key: "d", value: { done: false } },
    ];
    const board = scoreboard(rows, [
      { blockId: "quiz", type: "quiz" },
      { blockId: "bingo", type: "bingo", size: 3, cellIds: cells, pointsPerCell: 5 },
    ]);
    expect(board.get("u1")).toBe(10);
    expect(board.get("u2")).toBe(10 + 15 + 20);
  });
});

describe("history diff", () => {
  it("summarises tab and block changes", () => {
    const after = custom();
    expect(diffSummary(DEFAULT_LAYOUT, after)).toEqual(
      expect.arrayContaining(["tab added: Games", "tab added: Office", "tab removed: guide", "tab removed: places", 'block added: richText "hello" on games'])
    );
    expect(diffSummary(after, after)).toEqual(["no changes"]);
    expect(diffSummary(null, after)).toEqual(["first version"]);
  });
});
