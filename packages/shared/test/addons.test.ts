import { describe, expect, it } from "vitest";
import {
  ADDONS,
  addAddon,
  canonicalJson,
  compileLayout,
  defaultAddonsState,
  flattenState,
  mergeStates,
  normalizeState,
  removeAddon,
  stateChanges,
} from "../src/addons/index";
import { DEFAULT_LAYOUT, resolveTabs, validateLayout } from "../src/layout/index";

const route = { id: "r1", title: { en: "Route" }, heroTitle: { en: "The long walk" }, heroSubtitle: { en: "One day at a time" }, segments: 10, stages: 30 };

describe("add-ons compile", () => {
  it("no add-ons and built-ins as they come = exactly today's default layout", () => {
    const { spec, issues } = compileLayout(defaultAddonsState());
    expect(issues).toEqual([]);
    expect(canonicalJson(spec)).toBe(canonicalJson(DEFAULT_LAYOUT));
  });

  it("is deterministic (same input → byte-identical output, input untouched)", () => {
    const state = addAddon(addAddon(defaultAddonsState(), "route"), "checklist");
    const before = JSON.stringify(state);
    const a = JSON.stringify(compileLayout(state, { routes: [route] }).spec);
    const b = JSON.stringify(compileLayout(JSON.parse(before), { routes: [route] }).spec);
    expect(a).toBe(b);
    expect(JSON.stringify(state)).toBe(before);
  });

  it("every add-on with its defaults compiles to a valid layout, alone and all together", () => {
    for (const manifest of ADDONS) {
      const { spec, issues } = compileLayout(addAddon(defaultAddonsState(), manifest.id), { routes: [route] });
      expect(issues, manifest.id).toEqual([]);
      const result = validateLayout(JSON.parse(JSON.stringify(spec)));
      expect(result.ok ? [] : result.issues, manifest.id).toEqual([]);
    }
    let all = defaultAddonsState();
    for (const id of ["route", "games", "checklist"]) all = addAddon(all, id);
    // route (2 tabs) + games (1 tab): adding made room by moving Guide into More
    expect(all.builtins.find((entry) => entry.id === "guide")!.where).toBe("more");
    const { spec, issues } = compileLayout(all, { routes: [route] });
    expect(spec.tabs.map((tab) => tab.id)).toEqual(["now", "trail", "outings", "games", "more"]);
    // A fourth add-on tab (the gallery) is one too many: the compiler says so until something moves into More
    const crowded = addAddon(all, "gallery");
    expect(compileLayout(crowded, { routes: [route] }).issues.join()).toMatch(/Too many tabs/);
    crowded.addons.find((entry) => entry.id === "gallery")!.placements[0].where = "more";
    expect(compileLayout(crowded, { routes: [route] }).issues).toEqual([]);
    expect(issues).toEqual([]);
    expect(validateLayout(JSON.parse(JSON.stringify(spec))).ok).toBe(true);
  });

  it("built-ins: hidden parts turn their feature off; moved tabs become More rows; renames show", () => {
    const state = defaultAddonsState();
    state.builtins.find((entry) => entry.id === "expenses")!.enabled = false;
    state.builtins.find((entry) => entry.id === "places")!.where = "more";
    state.builtins.find((entry) => entry.id === "schedule")!.label = { en: "Days", he: "ימים" };
    const { spec } = compileLayout(state);
    expect(spec.features?.expenses).toBe(false);
    expect(spec.tabs.map((tab) => tab.id)).toEqual(["now", "guide", "schedule", "more"]);
    expect(spec.tabs[2].label).toEqual({ en: "Days", he: "ימים" });
    const rows = spec.moreMenu!.flatMap((section) => section.rows.map((row) => row.id));
    expect(rows).toContain("places");
    expect(rows).not.toContain("expenses");
    expect(validateLayout(JSON.parse(JSON.stringify(spec))).ok).toBe(true);
    expect(resolveTabs(spec, "member").map((tab) => tab.route)).toEqual(["index", "guide", "schedule", "more"]);
  });

  it("placements: a surface moved to More gets a row and a pushed screen; off removes it", () => {
    const state = addAddon(defaultAddonsState(), "route");
    const entry = state.addons[0];
    entry.placements.find((p) => p.surface === "outings")!.where = "more";
    entry.placements.find((p) => p.surface === "progress")!.where = "off";
    const { spec } = compileLayout(state, { routes: [route] });
    expect(spec.tabs.map((tab) => tab.id)).toEqual(["now", "trail", "guide", "more"]);
    expect(spec.moreMenu!.flatMap((s) => s.rows.map((row) => row.id))).toContain("outings");
    expect(spec.screens.find((screen) => screen.id === "progress")).toBeUndefined();
    const progress = spec.screens.find((screen) => screen.id === "home")!.blocks.find((block) => block.id === "home-progress")!;
    expect((progress.config as { more?: unknown }).more).toBeUndefined();
    expect(validateLayout(JSON.parse(JSON.stringify(spec))).ok).toBe(true);
  });

  it("tab order follows the admin's order", () => {
    const state = addAddon(defaultAddonsState(), "route");
    state.tabOrder = ["guide", "outings", "trail"];
    expect(compileLayout(state, { routes: [route] }).spec.tabs.map((tab) => tab.id)).toEqual(["now", "guide", "outings", "trail", "more"]);
  });

  it("checklist items keep their ids when lines move", () => {
    const a = addAddon(defaultAddonsState(), "checklist");
    a.addons[0].config.items = "Water\nHats";
    const b = JSON.parse(JSON.stringify(a));
    b.addons[0].config.items = "Hats\nWater\nSnacks";
    const ids = (state: typeof a) =>
      Object.fromEntries(
        (compileLayout(state).spec.screens.find((screen) => screen.id === "checklist")!.blocks[0].config!.items as { id: string; label: { en: string } }[]).map((item) => [item.label.en, item.id])
      );
    expect(ids(b).Water).toBe(ids(a).Water);
    expect(ids(b).Hats).toBe(ids(a).Hats);
  });
});

describe("add-on state", () => {
  it("normalizes junk to a safe state and keeps settings in range", () => {
    expect(normalizeState(null)).toEqual(defaultAddonsState());
    const state = normalizeState({ addons: [{ id: "route", config: { latestPhotos: 999, badges: "yes", extra: 1 } }, { id: "route" }, { id: "BAD id" }] });
    expect(state.addons).toHaveLength(1);
    expect(state.addons[0].config.latestPhotos).toBe(30);
    expect(state.addons[0].config.badges).toBe(true);
    expect(state.addons[0].config).not.toHaveProperty("extra");
  });

  it("describes changes in plain words", () => {
    const before = defaultAddonsState();
    const after = addAddon(before, "checklist");
    after.builtins.find((entry) => entry.id === "expenses")!.enabled = false;
    const changes = stateChanges(before, after);
    expect(changes).toContain("Checklist added");
    expect(changes).toContain("Expenses hidden (data kept)");
    expect(stateChanges(after, after)).toEqual([]);
    const edited = JSON.parse(JSON.stringify(after));
    edited.addons[0].config.scope = "user";
    expect(stateChanges(after, edited)).toEqual(["Checklist: Ticked → Per person"]);
  });

  it("merge keeps what the trip changed and takes the rest from the new setup", () => {
    const base = addAddon(defaultAddonsState(), "route");
    const trip = JSON.parse(JSON.stringify(base));
    trip.addons[0].config.leaderboard = false; // the trip's own change
    const setup = addAddon(JSON.parse(JSON.stringify(base)), "checklist");
    setup.addons[0].config.badges = false; // the client's new default
    setup.addons[0].config.leaderboard = true;
    setup.builtins.find((entry: { id: string }) => entry.id === "polls")!.enabled = false;
    const merged = mergeStates(base, trip, setup);
    const route = merged.addons.find((entry) => entry.id === "route")!;
    expect(route.config.leaderboard).toBe(false);
    expect(route.config.badges).toBe(false);
    expect(merged.addons.map((entry) => entry.id)).toEqual(["route", "checklist"]);
    expect(merged.builtins.find((entry) => entry.id === "polls")!.enabled).toBe(false);
    // An add-on the trip removed stays removed; one the setup removed goes
    const tripless = removeAddon(base, "route");
    expect(mergeStates(base, tripless, setup).addons.map((entry) => entry.id)).toEqual(["checklist"]);
    expect(mergeStates(base, base, removeAddon(base, "route")).addons).toEqual([]);
    // No changes anywhere → identical
    expect(flattenState(mergeStates(base, base, base))).toEqual(flattenState(base));
  });
});
