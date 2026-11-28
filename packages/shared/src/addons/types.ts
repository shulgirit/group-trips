import type { LayoutIconName } from "../layout/icons";
import type { AnyBlock, Feature, Label, LayoutScreenSpec, LayoutTab, MoreRow } from "../layout/types";

/**
 * Add-ons: the admin's friendly way to shape a trip's app. A trip (or a client's starting setup) holds an
 * AddonsState — which add-ons it uses, their settings and where they appear, plus switches for the built-in parts.
 * Publishing compiles that state into an ordinary layout spec (compile.ts) and stores it as a normal layout version,
 * so the app renders it with the existing Trip Layouts renderer. Every key is plain ASCII (Convex field rule).
 */

/** Where one surface of an add-on shows: a tab, cards on the Now screen, a row in the More menu, or nowhere. */
export type Where = "tab" | "now" | "more" | "off";
export const WHERE_NAMES: Record<Where, string> = { tab: "Tab", now: "Card on Now", more: "More menu row", off: "Hidden" };

/** One thing an add-on puts in the app (e.g. the route map, the outings list) and where it may go. */
export interface AddonSurface {
  id: string;
  name: string;
  allowed: Where[];
  default: Where;
  /** What a placement means for this surface when the generic name doesn't fit */
  labels?: Partial<Record<Where, string>>;
}

/** A setting of an add-on, rendered as a form field by the admin. Values live in AddonEntry.config[key]. */
export type SettingField =
  | { key: string; kind: "boolean"; label: string; help?: string; default: boolean }
  | { key: string; kind: "select"; label: string; help?: string; default: string; options: { value: string; label: string }[]; dynamic?: "routes" }
  | { key: string; kind: "number"; label: string; help?: string; default: number; min: number; max: number }
  | { key: string; kind: "text"; label: string; help?: string; default: string; maxLength: number; multiline?: boolean; placeholder?: string }
  | { key: string; kind: "label"; label: string; help?: string; default?: Label }
  /** Shown disabled: planned, not wired to the app yet */
  | { key: string; kind: "soon"; label: string; help?: string };

export type AddonStatus = "ready" | "beta";

/** Data only the server has (route content), passed to compile and to the admin preview. */
export interface AddonContext {
  routes?: { id: string; title: Label; heroTitle: Label; heroSubtitle: Label; segments: number; stages: number }[];
}

export interface ExpandInput {
  config: Record<string, unknown>;
  where: Record<string, Where>;
  context: AddonContext;
}

/** What an add-on contributes to the compiled layout. Ids must not collide with other add-ons (each uses its own prefix). */
export interface AddonPieces {
  /** Tabs (in order) with the screen behind each */
  tabs: { key: string; tab: Omit<LayoutTab, "screen">; screen: LayoutScreenSpec }[];
  /** Cards on the Now screen (in order) */
  nowCards: AnyBlock[];
  /** More menu rows; the screen a row opens is in `screens` */
  moreRows: MoreRow[];
  /** Screens opened from buttons or More rows (not tabs) */
  screens: LayoutScreenSpec[];
  theme?: { accent?: string };
  /** Descriptions this add-on gives built-in More rows (e.g. "Outing days and reminders" under Schedule) */
  rowDescriptions?: Partial<Record<BuiltinRowId, Label>>;
}

export interface AddonManifest {
  id: string;
  name: string;
  icon: LayoutIconName;
  status: AddonStatus;
  /** Bumped when the add-on's output or settings change; trips show the version they were published with */
  version: number;
  description: string;
  /** One line for the catalog: "2 tabs · Now card" */
  adds: string;
  settings: SettingField[];
  surfaces: AddonSurface[];
  /** The app renderer the add-on's blocks need (types.ts LAYOUT_RENDERER_VERSION) */
  renderer: number;
  /** Adjusts the rest of the state when the add-on is added (e.g. moves Schedule to More to make room for tabs) */
  onAdd?: (state: AddonsState) => void;
  expand(input: ExpandInput): AddonPieces;
}

/** One add-on on a trip / in a setup. */
export interface AddonEntry {
  id: string;
  /** The manifest version this entry was last published with */
  version: number;
  enabled: boolean;
  config: Record<string, unknown>;
  placements: { surface: string; where: Where }[];
}

export const BUILTIN_IDS = ["guide", "schedule", "places", "polls", "expenses", "documents", "families", "liveLocation"] as const;
export type BuiltinId = (typeof BUILTIN_IDS)[number];
/** Rows the compiled More menu can hold for built-in pages */
export const BUILTIN_ROW_IDS = ["schedule", "places", "polls", "expenses", "families", "documents", "invites", "members"] as const;
export type BuiltinRowId = (typeof BUILTIN_ROW_IDS)[number];

/** A built-in part's switches on one trip. `where` only for parts that can be a tab; `label` renames it. */
export interface BuiltinEntry {
  id: BuiltinId;
  enabled: boolean;
  where?: "tab" | "more";
  label?: Label;
}

export interface AddonsState {
  addons: AddonEntry[];
  builtins: BuiltinEntry[];
  /** More menu sections by row id; absent = the default arrangement */
  more?: { id: string; rows: string[] }[];
  /** Order of the tabs between Now and More (tab keys); absent = add-on tabs, then built-in tabs */
  tabOrder?: string[];
}

export interface BuiltinPart {
  id: BuiltinId;
  name: string;
  icon: LayoutIconName;
  description: string;
  feature?: Feature;
  /** Can be a tab (or moved into More) */
  tab?: { default: "tab" | "more" };
  /** The row it gets in a custom More menu */
  row?: BuiltinRowId;
}
