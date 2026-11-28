import { hasTrailBlocks } from "../layout/blocks";
import { computeMinClientVersion, labelText } from "../layout/resolve";
import { type AnyBlock, FEATURES, ID_PATTERN, type Label, LAYOUT_SCHEMA_VERSION, type LayoutScreenSpec, type LayoutSpec, type LayoutTab, type MoreRow, type MoreSection } from "../layout/types";
import { BUILTIN_PARTS, BUILTIN_ROWS, builtinPart, DEFAULT_MORE_GROUP, defaultBuiltins, NOW_TAB_LABEL } from "./builtins";
import { addonManifest } from "./manifests";
import {
  type AddonContext,
  type AddonEntry,
  type AddonManifest,
  type AddonPieces,
  type AddonsState,
  type BuiltinEntry,
  type BuiltinId,
  type BuiltinRowId,
  type SettingField,
  type Where,
  WHERE_NAMES,
} from "./types";

/**
 * Add-ons → layout. Pure and deterministic: the same state and context always give the same spec (the server
 * compiles at publish; the admin compiles in the browser for the live preview). A state with no add-ons and the
 * built-ins as they come compiles to exactly DEFAULT_LAYOUT; the route add-on with its defaults compiles to exactly
 * the route expedition template (tests prove both).
 */

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const LOCALES = ["he", "en", "ar", "es"] as const;

/** JSON with sorted keys (stored documents don't keep key order). */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    isObject(inner) ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : inner
  );
}

function cleanLabel(value: unknown, max = 120): Label | undefined {
  if (!isObject(value)) return undefined;
  const out: Label = {};
  for (const locale of LOCALES) {
    const text = value[locale];
    if (typeof text === "string" && text.trim()) out[locale] = text.trim().slice(0, max);
  }
  return Object.keys(out).length ? out : undefined;
}

// ─── state ─────────────────────────────────────────────────────────

/** A setting's value as stored: valid input, else the field's default. */
function fieldValue(field: SettingField, raw: unknown): unknown {
  switch (field.kind) {
    case "boolean":
      return typeof raw === "boolean" ? raw : field.default;
    case "select":
      if (typeof raw !== "string") return field.default;
      if (field.dynamic) return raw.slice(0, 40);
      return field.options.some((option) => option.value === raw) ? raw : field.default;
    case "number":
      return typeof raw === "number" && Number.isFinite(raw) ? Math.max(field.min, Math.min(field.max, Math.round(raw))) : field.default;
    case "text":
      return typeof raw === "string" ? raw.slice(0, field.maxLength) : field.default;
    case "label":
      return cleanLabel(raw) ?? field.default;
    default:
      return undefined;
  }
}

export function configOf(manifest: AddonManifest, raw: unknown): Record<string, unknown> {
  const input = isObject(raw) ? raw : {};
  const out: Record<string, unknown> = {};
  for (const field of manifest.settings) {
    const value = fieldValue(field, input[field.key]);
    if (value !== undefined) out[field.key] = value;
  }
  return out;
}

export function newAddonEntry(manifest: AddonManifest): AddonEntry {
  return {
    id: manifest.id,
    version: manifest.version,
    enabled: true,
    config: configOf(manifest, {}),
    placements: manifest.surfaces.map((surface) => ({ surface: surface.id, where: surface.default })),
  };
}

/** The state of a trip with no add-ons and every built-in as it comes (= today's default app). */
export function defaultAddonsState(): AddonsState {
  return { addons: [], builtins: defaultBuiltins() };
}

/**
 * Lenient read of a stored / submitted state: known add-ons get valid settings and one placement per surface,
 * unknown ones are kept as they are (a newer server may know them) but never compiled.
 */
export function normalizeState(raw: unknown): AddonsState {
  const input = isObject(raw) ? raw : {};
  const seen = new Set<string>();
  const addons: AddonEntry[] = [];
  for (const item of Array.isArray(input.addons) ? input.addons : []) {
    if (!isObject(item) || typeof item.id !== "string" || !ID_PATTERN.test(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    const manifest = addonManifest(item.id);
    const placements = Array.isArray(item.placements) ? item.placements.filter(isObject) : [];
    if (!manifest) {
      addons.push({
        id: item.id,
        version: typeof item.version === "number" ? item.version : 1,
        enabled: item.enabled !== false,
        config: isObject(item.config) ? item.config : {},
        placements: placements.map((p) => ({ surface: String(p.surface ?? ""), where: (["tab", "now", "more", "off"].includes(p.where as string) ? p.where : "off") as Where })),
      });
      continue;
    }
    addons.push({
      id: manifest.id,
      version: typeof item.version === "number" && item.version >= 1 ? Math.min(item.version, manifest.version) : manifest.version,
      enabled: item.enabled !== false,
      config: configOf(manifest, item.config),
      placements: manifest.surfaces.map((surface) => {
        const where = placements.find((p) => p.surface === surface.id)?.where as Where | undefined;
        return { surface: surface.id, where: where && surface.allowed.includes(where) ? where : surface.default };
      }),
    });
  }
  const builtinInput = Array.isArray(input.builtins) ? input.builtins.filter(isObject) : [];
  const builtins: BuiltinEntry[] = BUILTIN_PARTS.map((part) => {
    const item = builtinInput.find((candidate) => candidate.id === part.id) ?? {};
    const entry: BuiltinEntry = { id: part.id, enabled: item.enabled !== false };
    if (part.tab) entry.where = item.where === "more" || item.where === "tab" ? item.where : part.tab.default;
    const label = cleanLabel(item.label, 60);
    if (label) entry.label = label;
    return entry;
  });
  const state: AddonsState = { addons, builtins };
  if (Array.isArray(input.more)) {
    state.more = input.more
      .filter(isObject)
      .filter((section) => typeof section.id === "string" && ID_PATTERN.test(section.id))
      .slice(0, 8)
      .map((section) => ({ id: section.id as string, rows: (Array.isArray(section.rows) ? section.rows : []).filter((row): row is string => typeof row === "string" && ID_PATTERN.test(row)).slice(0, 20) }));
  }
  if (Array.isArray(input.tabOrder)) state.tabOrder = input.tabOrder.filter((key): key is string => typeof key === "string" && ID_PATTERN.test(key)).slice(0, 10);
  return state;
}

/** Adds an add-on (with its defaults and its suggested adjustments), or switches it back on. */
export function addAddon(state: AddonsState, id: string): AddonsState {
  const manifest = addonManifest(id);
  const next = normalizeState(JSON.parse(JSON.stringify(state)));
  if (!manifest) return next;
  const existing = next.addons.find((entry) => entry.id === id);
  if (existing) {
    existing.enabled = true;
    return next;
  }
  next.addons.push(newAddonEntry(manifest));
  manifest.onAdd?.(next);
  return makeRoomForTabs(normalizeState(next));
}

/** Moves built-in tabs into More (Places, then Schedule, then Guide) until the tab bar fits. */
export function makeRoomForTabs(state: AddonsState): AddonsState {
  for (const id of ["places", "schedule", "guide"] as const) {
    const middle = compileLayout(state).spec.tabs.length - 2;
    if (middle <= 3) break;
    const entry = state.builtins.find((candidate) => candidate.id === id);
    if (entry?.enabled && entry.where === "tab") entry.where = "more";
  }
  return state;
}

export function removeAddon(state: AddonsState, id: string): AddonsState {
  const next = normalizeState(JSON.parse(JSON.stringify(state)));
  next.addons = next.addons.filter((entry) => entry.id !== id);
  return next;
}

// ─── compile ───────────────────────────────────────────────────────

export interface CompileResult {
  spec: LayoutSpec;
  /** Problems the admin must fix before publishing (the server's validator runs on top) */
  issues: string[];
}

const whereOf = (entry: AddonEntry) => Object.fromEntries(entry.placements.map((p) => [p.surface, p.where])) as Record<string, Where>;

/** The add-ons' pieces in state order (enabled, known add-ons only). */
export function expandAll(state: AddonsState, context: AddonContext): { entry: AddonEntry; manifest: AddonManifest; pieces: AddonPieces }[] {
  return state.addons.flatMap((entry) => {
    const manifest = entry.enabled ? addonManifest(entry.id) : null;
    return manifest ? [{ entry, manifest, pieces: manifest.expand({ config: entry.config, where: whereOf(entry), context }) }] : [];
  });
}

export function compileLayout(raw: AddonsState, context: AddonContext = {}): CompileResult {
  const state = normalizeState(raw);
  const issues: string[] = [];
  const builtin = new Map(state.builtins.map((entry) => [entry.id, entry]));
  const on = (id: BuiltinId) => builtin.get(id)?.enabled !== false;
  const expanded = expandAll(state, context);

  const features: NonNullable<LayoutSpec["features"]> = {};
  for (const feature of FEATURES) {
    const part = BUILTIN_PARTS.find((candidate) => candidate.feature === feature);
    features[feature] = part ? on(part.id) : true;
  }

  // Tabs between Now and More: add-on tabs, then built-in tabs (or the admin's order)
  type Middle = { key: string; tab: LayoutTab };
  const middle: Middle[] = [];
  for (const { pieces } of expanded) for (const item of pieces.tabs) middle.push({ key: item.key, tab: { ...item.tab, screen: item.screen.id } });
  const builtinScreens: LayoutScreenSpec[] = [];
  for (const id of ["guide", "schedule", "places"] as const) {
    const entry = builtin.get(id);
    if (!entry || !entry.enabled || entry.where !== "tab") continue;
    const part = builtinPart(id);
    middle.push({ key: id, tab: { id, icon: part.icon, screen: id, ...(entry.label ? { label: entry.label } : {}) } });
    builtinScreens.push({ id, blocks: [{ id, type: id }] });
  }
  if (state.tabOrder?.length) {
    const rank = (key: string) => {
      const index = state.tabOrder!.indexOf(key);
      return index < 0 ? Number.MAX_SAFE_INTEGER : index;
    };
    middle.sort((a, b) => rank(a.key) - rank(b.key));
  }
  if (middle.length > 3) issues.push(`Too many tabs: ${middle.length} between Now and More (the app has room for 3). Move some into the More menu.`);

  const nowCards: AnyBlock[] = expanded.flatMap(({ pieces }) => pieces.nowCards);
  const nowTab: LayoutTab = nowCards.length ? { id: "now", icon: "sun", screen: "home", label: NOW_TAB_LABEL } : { id: "now", icon: "sun", screen: "now" };
  const nowScreen: LayoutScreenSpec = nowCards.length ? { id: "home", blocks: nowCards } : { id: "now", blocks: [{ id: "now", type: "now" }] };

  const screens: LayoutScreenSpec[] = [
    nowScreen,
    ...expanded.flatMap(({ pieces }) => [...pieces.tabs.map((item) => item.screen), ...pieces.screens]),
    ...builtinScreens,
    { id: "more", blocks: [{ id: "more", type: "more" }] },
  ];

  const spec: LayoutSpec = {
    schemaVersion: LAYOUT_SCHEMA_VERSION,
    minClientVersion: 1,
    features,
    tabs: [nowTab, ...middle.map((item) => item.tab), { id: "more", icon: "more", screen: "more" }],
    screens,
    moreMenu: compileMore(state, expanded.map((item) => item.pieces), on),
  };
  const theme = expanded.find(({ pieces }) => pieces.theme)?.pieces.theme;
  if (theme) spec.theme = { ...theme };
  spec.minClientVersion = computeMinClientVersion(spec);

  const blockIds = new Set<string>();
  for (const screen of spec.screens)
    for (const block of screen.blocks) {
      if (blockIds.has(block.id)) issues.push(`Two add-ons use the block id "${block.id}".`);
      blockIds.add(block.id);
    }
  return { spec, issues };
}

/** null = the app's default More rows; otherwise sections built from the admin's arrangement. */
function compileMore(state: AddonsState, pieces: AddonPieces[], on: (id: BuiltinId) => boolean): MoreSection[] | null {
  const builtin = new Map(state.builtins.map((entry) => [entry.id, entry]));
  const descriptions: Partial<Record<BuiltinRowId, Label>> = {};
  for (const item of pieces) for (const [id, label] of Object.entries(item.rowDescriptions ?? {})) descriptions[id as BuiltinRowId] ??= label;

  const pool = new Map<string, MoreRow>();
  const addonRows: string[] = [];
  let custom = Boolean(state.more);
  const builtinRow = (id: BuiltinRowId, label?: Label) => {
    const row = BUILTIN_ROWS[id];
    pool.set(id, {
      id,
      icon: row.icon,
      label: label ?? row.label,
      ...(descriptions[id] ? { description: descriptions[id] } : {}),
      action: { kind: "page", page: row.page },
      ...(row.visibleTo ? { visibleTo: row.visibleTo } : {}),
    });
  };
  for (const id of ["schedule", "places"] as const) {
    const entry = builtin.get(id);
    if (entry?.enabled && entry.where === "more") {
      custom = true;
      builtinRow(id, entry.label);
    }
  }
  for (const id of ["polls", "expenses", "families", "documents"] as const) {
    if (!on(id)) continue;
    const label = builtin.get(id)?.label;
    if (label) custom = true;
    builtinRow(id, label);
  }
  builtinRow("invites");
  builtinRow("members");
  for (const item of pieces)
    for (const row of item.moreRows) {
      if (pool.has(row.id)) continue;
      pool.set(row.id, row);
      addonRows.push(row.id);
      custom = true;
    }
  if (!custom) return null;

  const arrangement = state.more?.length ? state.more : [{ id: "tools", rows: ["schedule", "places", ...addonRows] }, { id: "group", rows: [...DEFAULT_MORE_GROUP] }];
  const used = new Set<string>();
  const sections = arrangement.map((section) => ({
    id: section.id,
    rows: section.rows.flatMap((id) => {
      const row = pool.get(id);
      if (!row || used.has(id)) return [];
      used.add(id);
      return [row];
    }),
  }));
  // Rows the arrangement doesn't mention: add-on rows join the first section, built-in pages the last
  for (const [id, row] of pool) {
    if (used.has(id)) continue;
    (addonRows.includes(id) ? sections[0] : sections[sections.length - 1]).rows.push(row);
  }
  return sections.filter((section) => section.rows.length > 0).map((section) => ({ id: section.id, rows: section.rows.slice(0, 20) }));
}

// ─── diffs and merges ──────────────────────────────────────────────

/** state → { path: JSON } (presence, every setting, every placement and built-in switch as its own path). */
export function flattenState(raw: AddonsState): Record<string, string> {
  const state = normalizeState(raw);
  const out: Record<string, string> = {};
  for (const entry of state.addons) {
    out[`addon.${entry.id}`] = JSON.stringify({ enabled: entry.enabled });
    for (const [key, value] of Object.entries(entry.config)) out[`addon.${entry.id}.config.${key}`] = canonicalJson(value);
    for (const placement of entry.placements) out[`addon.${entry.id}.where.${placement.surface}`] = JSON.stringify(placement.where);
  }
  for (const entry of state.builtins) {
    out[`builtin.${entry.id}.on`] = JSON.stringify(entry.enabled);
    if (entry.where) out[`builtin.${entry.id}.where`] = JSON.stringify(entry.where);
    if (entry.label) out[`builtin.${entry.id}.label`] = canonicalJson(entry.label);
  }
  if (state.more) out.more = canonicalJson(state.more);
  if (state.tabOrder) out.tabOrder = JSON.stringify(state.tabOrder);
  return out;
}

function unflatten(map: Record<string, string>, order: string[]): AddonsState {
  const parse = (key: string) => (map[key] === undefined ? undefined : JSON.parse(map[key]));
  const ids = Object.keys(map)
    .filter((key) => /^addon\.[^.]+$/.test(key))
    .map((key) => key.slice("addon.".length))
    .sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia < 0 ? Number.MAX_SAFE_INTEGER : ia) - (ib < 0 ? Number.MAX_SAFE_INTEGER : ib);
    });
  const addons = ids.map((id) => {
    const config: Record<string, unknown> = {};
    const placements: { surface: string; where: Where }[] = [];
    for (const key of Object.keys(map)) {
      if (key.startsWith(`addon.${id}.config.`)) config[key.slice(`addon.${id}.config.`.length)] = parse(key);
      if (key.startsWith(`addon.${id}.where.`)) placements.push({ surface: key.slice(`addon.${id}.where.`.length), where: parse(key) as Where });
    }
    return { id, version: Number(parse(`addon.${id}.version`) ?? 1), enabled: (parse(`addon.${id}`) as { enabled?: boolean }).enabled !== false, config, placements };
  });
  const builtins = BUILTIN_PARTS.map((part) => ({
    id: part.id,
    enabled: parse(`builtin.${part.id}.on`) !== false,
    where: parse(`builtin.${part.id}.where`),
    label: parse(`builtin.${part.id}.label`),
  }));
  return normalizeState({ addons, builtins, more: parse("more"), tabOrder: parse("tabOrder") });
}

/**
 * Three-way merge for "apply the client's setup": every path the trip changed since `base` (the setup it last got)
 * keeps the trip's value; every other path takes the new setup's. Add-ons keep the setup's order; trip-only add-ons follow.
 */
export function mergeStates(base: AddonsState, ours: AddonsState, theirs: AddonsState): AddonsState {
  const [b, o, t] = [flattenState(base), flattenState(ours), flattenState(theirs)];
  const out: Record<string, string> = {};
  for (const key of new Set([...Object.keys(b), ...Object.keys(o), ...Object.keys(t)])) {
    const value = o[key] !== b[key] ? o[key] : t[key];
    if (value !== undefined) out[key] = value;
  }
  const order = [...normalizeState(theirs).addons.map((entry) => entry.id), ...normalizeState(ours).addons.map((entry) => entry.id)];
  const merged = unflatten(out, order);
  // Versions: the newest either side published with
  for (const entry of merged.addons) {
    const versions = [ours, theirs].flatMap((state) => state.addons.filter((other) => other.id === entry.id).map((other) => other.version));
    entry.version = Math.max(entry.version, ...versions);
  }
  return merged;
}

function valueText(field: SettingField | undefined, json: string | undefined): string {
  if (json === undefined) return "default";
  const value = JSON.parse(json) as unknown;
  if (typeof value === "boolean") return value ? "on" : "off";
  if (field?.kind === "select") return field.options.find((option) => option.value === value)?.label ?? String(value || "default");
  if (field?.kind === "text" && field.multiline) return "edited";
  if (isObject(value)) return `"${labelText(value as Label, "en")}"`;
  return typeof value === "string" ? `"${value}"` : String(value);
}

/** What changed from `before` to `after`, one short English line per change (draft bar, apply-to-all dialog). */
export function stateChanges(before: AddonsState, after: AddonsState): string[] {
  const [a, b] = [flattenState(before), flattenState(after)];
  const out: string[] = [];
  const nameOf = (id: string) => addonManifest(id)?.name ?? id;
  const added = new Set<string>();
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[key] === b[key]) continue;
    const parts = key.split(".");
    if (parts[0] === "addon" && parts.length === 2) {
      const id = parts[1];
      if (a[key] === undefined) {
        added.add(id);
        out.push(`${nameOf(id)} added${JSON.parse(b[key]).enabled ? "" : " (off)"}`);
      } else if (b[key] === undefined) {
        added.add(id);
        out.push(`${nameOf(id)} removed`);
      } else out.push(`${nameOf(id)} switched ${JSON.parse(b[key]).enabled ? "on" : "off"}`);
    }
  }
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (a[key] === b[key]) continue;
    const parts = key.split(".");
    if (parts[0] === "addon" && parts.length === 4 && !added.has(parts[1])) {
      const manifest = addonManifest(parts[1]);
      if (parts[2] === "config") {
        const field = manifest?.settings.find((candidate) => candidate.key === parts[3]);
        out.push(`${nameOf(parts[1])}: ${field?.label ?? parts[3]} → ${valueText(field, b[key])}`);
      } else {
        const surface = manifest?.surfaces.find((candidate) => candidate.id === parts[3]);
        const where = (b[key] ? JSON.parse(b[key]) : "off") as Where;
        out.push(`${nameOf(parts[1])}: ${surface?.name ?? parts[3]} → ${surface?.labels?.[where] ?? WHERE_NAMES[where]}`);
      }
    } else if (parts[0] === "builtin") {
      const part = BUILTIN_PARTS.find((candidate) => candidate.id === parts[1]);
      const name = part?.name ?? parts[1];
      if (parts[2] === "on") out.push(`${name} ${JSON.parse(b[key] ?? "true") ? "shown" : "hidden (data kept)"}`);
      if (parts[2] === "where") out.push(`${name} → ${JSON.parse(b[key] ?? '"tab"') === "tab" ? "tab" : "More menu"}`);
      if (parts[2] === "label") out.push(b[key] ? `${name} renamed to ${valueText(undefined, b[key])}` : `${name}: original name`);
    } else if (key === "more") out.push(b[key] ? "More menu arranged" : "More menu back to default");
    else if (key === "tabOrder") out.push(b[key] ? "Tab order changed" : "Tab order back to default");
  }
  return out;
}

// ─── reading an existing layout as add-ons (migration) ─────────────

/**
 * Best reading of a hand-made layout as add-on state (today: route expeditions). The caller compiles the result
 * and compares it with the live spec before trusting it.
 */
export function inferStateFromSpec(spec: LayoutSpec, routePack?: string): AddonsState | null {
  if (!hasTrailBlocks(spec)) return null;
  const state = addAddon(defaultAddonsState(), "route");
  const route = state.addons.find((entry) => entry.id === "route")!;
  const blocks = new Map(spec.screens.flatMap((screen) => screen.blocks.map((block) => [block.id, { block, screen: screen.id }] as const)));
  const config = (id: string) => (blocks.get(id)?.block.config ?? {}) as Record<string, unknown>;
  route.config.routePack = routePack ?? "";
  if (typeof config("home-progress").badges === "boolean") route.config.badges = config("home-progress").badges;
  if (typeof config("progress-full").leaderboard === "boolean") route.config.leaderboard = config("progress-full").leaderboard;
  if (typeof config("progress-full").regions === "boolean") route.config.regions = config("progress-full").regions;
  route.config.latestPhotos = blocks.has("home-photos") ? Number(config("home-photos").limit ?? 9) : 0;

  const tabScreens = new Set(spec.tabs.map((tab) => tab.screen));
  const rows = new Set((spec.moreMenu ?? []).flatMap((section) => section.rows.map((row) => (row.action.kind === "screen" ? row.action.screen : row.id))));
  const surfaceWhere = (screen: string): Where => (tabScreens.has(screen) ? "tab" : rows.has(screen) ? "more" : "off");
  const set = (surface: string, where: Where) => {
    const placement = route.placements.find((p) => p.surface === surface);
    if (placement) placement.where = where;
  };
  set("now", blocks.has("home-next") ? "now" : "off");
  set("map", blocks.has("trail-map") ? surfaceWhere(blocks.get("trail-map")!.screen) : "off");
  set("outings", blocks.has("outings-list") ? surfaceWhere(blocks.get("outings-list")!.screen) : "off");
  const progressLinked = Boolean((config("home-progress").more as { screen?: string } | undefined)?.screen === "progress");
  const progressWhere = blocks.has("progress-full") ? surfaceWhere("progress") : "off";
  set("progress", progressWhere === "off" && blocks.has("progress-full") && progressLinked ? "now" : progressWhere);

  for (const entry of state.builtins) {
    const part = builtinPart(entry.id);
    if (part.feature) entry.enabled = spec.features?.[part.feature] !== false;
    if (part.tab) {
      const onTab = spec.tabs.some((tab) => spec.screens.find((screen) => screen.id === tab.screen)?.blocks.some((block) => block.type === entry.id));
      const inMore = (spec.moreMenu ?? []).some((section) => section.rows.some((row) => row.action.kind === "page" && row.action.page === entry.id));
      entry.where = onTab ? "tab" : "more";
      if (!onTab && !inMore && entry.id !== "guide") entry.enabled = false;
    }
  }
  state.more = spec.moreMenu ? spec.moreMenu.map((section) => ({ id: section.id, rows: section.rows.map((row) => row.id) })) : undefined;
  if (!state.more) delete state.more;
  const middle = spec.tabs.slice(1, -1).map((tab) => tab.id);
  const natural = compileLayout(state, {}).spec.tabs.slice(1, -1).map((tab) => tab.id);
  if (middle.join() !== natural.join()) state.tabOrder = middle;
  return normalizeState(state);
}
