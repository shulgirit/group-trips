import { BLOCKS, isBlockType, SCREEN_ROUTES, type ScreenBlock } from "./blocks";
import { isLayoutIcon } from "./icons";
import {
  type AnyBlock,
  type Feature,
  type Label,
  LAYOUT_RENDERER_VERSION,
  LAYOUT_SCHEMA_VERSION,
  type LayoutLocale,
  type LayoutScreenSpec,
  type LayoutSpec,
  type LayoutTab,
  type MoreSection,
  VISIBILITY,
  type Visibility,
} from "./types";

/**
 * Pure helpers both the app and the admin preview use to turn a spec into what one person sees.
 * Nothing here throws on odd input: a client must never crash on a layout (unknown types are skipped).
 */

export type TripRoleName = "owner" | "admin" | "member" | "kid";

/** A label in the reader's language: their locale → English → Hebrew → whatever is filled. */
export function labelText(label: Label | undefined | null, locale: LayoutLocale | string): string {
  if (!label || typeof label !== "object") return "";
  const pick = (key: string) => {
    const value = (label as Record<string, unknown>)[key];
    return typeof value === "string" && value.trim() ? value : "";
  };
  return pick(locale) || pick("en") || pick("he") || pick("ar") || pick("es");
}

export function canSee(visibleTo: Visibility | undefined, role: TripRoleName): boolean {
  switch (visibleTo ?? "all") {
    case "all":
      return true;
    case "adults":
      return role !== "kid";
    case "organizers":
      return role === "owner" || role === "admin";
    case "kids":
      return role === "kid";
    default:
      return true;
  }
}

export const featureOn = (spec: Pick<LayoutSpec, "features"> | null | undefined, feature: Feature) => spec?.features?.[feature] !== false;

/** The whole-screen built-in a screen is, when it consists of exactly one such block. */
export function screenBlockOf(screen: LayoutScreenSpec | undefined): ScreenBlock | null {
  if (!screen || screen.blocks.length !== 1) return null;
  const type = screen.blocks[0].type;
  return isBlockType(type) && BLOCKS[type].kind === "screen" ? (type as ScreenBlock) : null;
}

/**
 * Route slots in apps/mobile/src/app/t/[tripId]/(tabs). NativeTabs needs a static file per tab, so:
 * - the first visible tab is always `index` (so /t/<id> opens it),
 * - a whole-screen built-in keeps its own route (guide, schedule, places, more) so deep links stay valid,
 * - anything else takes the next generic slot (tab1…tab3; at most 3 are ever needed with ≤5 tabs and More fixed).
 */
export const GENERIC_ROUTES = ["tab1", "tab2", "tab3"] as const;
export type TabRoute = "index" | "guide" | "schedule" | "places" | "more" | (typeof GENERIC_ROUTES)[number];
export const TAB_ROUTES: readonly TabRoute[] = ["index", "guide", "schedule", "places", "more", ...GENERIC_ROUTES];

export interface ResolvedTab {
  tab: LayoutTab;
  route: TabRoute;
  screen: LayoutScreenSpec;
  /** Set when the tab is one whole existing screen */
  builtin: ScreenBlock | null;
}

/** The More tab every layout ends with when a spec forgot it (so Settings / My trips stay reachable). */
const FALLBACK_MORE: { tab: LayoutTab; screen: LayoutScreenSpec } = {
  tab: { id: "more", icon: "more", screen: "more" },
  screen: { id: "more", blocks: [{ id: "more", type: "more" }] },
};

/** The tabs one person sees, in order, each with its route slot. */
export function resolveTabs(spec: LayoutSpec, role: TripRoleName, renderer: number = LAYOUT_RENDERER_VERSION): ResolvedTab[] {
  const screens = new Map(spec.screens.map((screen) => [screen.id, screen]));
  const candidates: { tab: LayoutTab; screen: LayoutScreenSpec; builtin: ScreenBlock | null }[] = [];
  for (const tab of spec.tabs) {
    const screen = screens.get(tab.screen);
    if (!screen || !canSee(tab.visibleTo, role)) continue;
    const builtin = screenBlockOf(screen);
    if (builtin && BLOCKS[builtin].since > renderer) continue;
    if (builtin && BLOCKS[builtin].feature && !featureOn(spec, BLOCKS[builtin].feature!)) continue;
    // A whole-screen built-in appears once (two Guide tabs would fight over one route)
    if (builtin && candidates.some((candidate) => candidate.builtin === builtin)) continue;
    candidates.push({ tab, screen, builtin });
  }
  if (!candidates.some((candidate) => candidate.builtin === "more")) candidates.push({ ...FALLBACK_MORE, builtin: "more" });
  // More is never the first tab (index must be a real page)
  if (candidates[0]?.builtin === "more" && candidates.length > 1) candidates.push(candidates.shift()!);

  const generic = [...GENERIC_ROUTES];
  const out: ResolvedTab[] = [];
  candidates.forEach((candidate, index) => {
    let route: TabRoute | undefined;
    if (index === 0 && candidate.builtin !== "more") route = "index";
    else if (candidate.builtin && candidate.builtin !== "now" && candidate.builtin !== "map") route = SCREEN_ROUTES[candidate.builtin];
    else route = generic.shift();
    if (route) out.push({ ...candidate, route });
  });
  return out.slice(0, 5);
}

/** Where each whole-screen built-in lives for this person (absent = not on a tab). */
export type BuiltinRoutes = Partial<Record<ScreenBlock, TabRoute>>;
export function builtinRoutes(tabs: ResolvedTab[]): BuiltinRoutes {
  const out: BuiltinRoutes = {};
  for (const tab of tabs) if (tab.builtin) out[tab.builtin] = tab.route;
  return out;
}

/**
 * A path inside a trip ("/schedule", "/places?view=map", "/polls") rewritten for this layout: a tab route that
 * moved points at its slot; a built-in that isn't on any tab opens as a pushed page (/s/_<name>).
 * With the default layout every path comes back unchanged.
 */
export function resolveTripPath(path: string, routes: BuiltinRoutes | null): string {
  if (!routes) return path;
  const match = /^\/([^/?#]*)(.*)$/.exec(path);
  if (!match) return path;
  const [, head, rest] = match;
  // The trip's own path always opens its first tab
  if (head === "") return path;
  const builtin = head as ScreenBlock;
  if (!["guide", "schedule", "places", "more"].includes(builtin)) return path;
  let route = routes[builtin];
  if (!route && builtin === "places" && routes.map) route = routes.map;
  if (!route) {
    const query = rest.startsWith("?") ? rest : "";
    return `/s/_${builtin}${query}`;
  }
  // `index` is the trip's own path (/t/<id>), so only the query/rest remains
  return route === "index" ? rest : `/${route}${rest}`;
}

/** The blocks of a screen one person sees: known to this renderer, visible to their role, feature on. */
export function visibleBlocks(screen: LayoutScreenSpec, role: TripRoleName, spec: Pick<LayoutSpec, "features"> | null, renderer: number = LAYOUT_RENDERER_VERSION): AnyBlock[] {
  return screen.blocks.filter((block) => {
    if (!isBlockType(block.type)) return false;
    const meta = BLOCKS[block.type];
    if (meta.since > renderer) return false;
    if (meta.feature && !featureOn(spec, meta.feature)) return false;
    return canSee(block.visibleTo, role);
  });
}

export function visibleMoreMenu(spec: LayoutSpec, role: TripRoleName): MoreSection[] | null {
  if (!spec.moreMenu) return null;
  return spec.moreMenu
    .map((section) => ({ ...section, rows: section.rows.filter((row) => canSee(row.visibleTo, role)) }))
    .filter((section) => section.rows.length > 0);
}

/** Highest renderer version any used block type needs. */
export function computeMinClientVersion(spec: Pick<LayoutSpec, "screens">): number {
  let min = 1;
  for (const screen of spec.screens) for (const block of screen.blocks) if (isBlockType(block.type)) min = Math.max(min, BLOCKS[block.type].since);
  return min;
}

/** The spec as members receive it: quiz answers stay on the server. */
export function sanitizeForClient(spec: LayoutSpec): LayoutSpec {
  return {
    ...spec,
    screens: spec.screens.map((screen) => ({
      ...screen,
      blocks: screen.blocks.map((block) => {
        if (block.type !== "quiz" || !block.config) return block;
        const config = block.config as { questions?: { correct?: number }[] };
        return {
          ...block,
          config: { ...block.config, questions: (config.questions ?? []).map(({ correct: _correct, ...question }) => question) },
        };
      }),
    })),
  };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 40;

/**
 * Lenient reading on the client: keeps what it understands, drops what it doesn't, never throws.
 * A spec of another schema version (or garbage) reads as null = the default app.
 */
export function readSpec(raw: unknown): LayoutSpec | null {
  if (!isObject(raw) || raw.schemaVersion !== LAYOUT_SCHEMA_VERSION) return null;
  const screens: LayoutScreenSpec[] = (Array.isArray(raw.screens) ? raw.screens : []).filter(isObject).flatMap((screen) =>
    isId(screen.id)
      ? [
          {
            id: screen.id,
            title: isObject(screen.title) ? (screen.title as Label) : undefined,
            blocks: (Array.isArray(screen.blocks) ? screen.blocks : [])
              .filter(isObject)
              .filter((block) => isId(block.id) && typeof block.type === "string")
              .map((block) => ({
                id: block.id as string,
                type: block.type as string,
                visibleTo: (VISIBILITY as readonly unknown[]).includes(block.visibleTo) ? (block.visibleTo as Visibility) : undefined,
                config: isObject(block.config) ? block.config : {},
              })),
          },
        ]
      : []
  );
  const tabs: LayoutTab[] = (Array.isArray(raw.tabs) ? raw.tabs : []).filter(isObject).flatMap((tab) =>
    isId(tab.id) && isId(tab.screen)
      ? [
          {
            id: tab.id,
            screen: tab.screen,
            icon: isLayoutIcon(tab.icon) ? tab.icon : "star",
            label: isObject(tab.label) ? (tab.label as Label) : undefined,
            visibleTo: (VISIBILITY as readonly unknown[]).includes(tab.visibleTo) ? (tab.visibleTo as Visibility) : undefined,
          },
        ]
      : []
  );
  if (!tabs.length || !screens.length) return null;
  const moreMenu = Array.isArray(raw.moreMenu)
    ? raw.moreMenu.filter(isObject).map((section) => ({
        id: String(section.id ?? ""),
        title: isObject(section.title) ? (section.title as Label) : undefined,
        rows: (Array.isArray(section.rows) ? section.rows : [])
          .filter(isObject)
          .filter((row) => isId(row.id) && isObject(row.action) && isObject(row.label))
          .map((row) => ({
            id: row.id as string,
            label: row.label as Label,
            description: isObject(row.description) ? (row.description as Label) : undefined,
            icon: isLayoutIcon(row.icon) ? row.icon : "star",
            action: row.action as MoreSection["rows"][number]["action"],
            visibleTo: (VISIBILITY as readonly unknown[]).includes(row.visibleTo) ? (row.visibleTo as Visibility) : undefined,
          })),
      }))
    : null;
  return {
    schemaVersion: LAYOUT_SCHEMA_VERSION,
    minClientVersion: typeof raw.minClientVersion === "number" ? raw.minClientVersion : 1,
    theme: isObject(raw.theme) ? (raw.theme as LayoutSpec["theme"]) : undefined,
    features: isObject(raw.features) ? (raw.features as LayoutSpec["features"]) : undefined,
    tabs,
    screens,
    moreMenu,
  };
}
