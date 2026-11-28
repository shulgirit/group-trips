import { KIDS_TRIP_TEMPLATE } from "../layout/templates";
import type { AnyBlock, Label, LayoutScreenSpec, MoreRow } from "../layout/types";
import type { AddonManifest, AddonPieces, BuiltinEntry, ExpandInput } from "./types";

/**
 * The add-on catalog (generic code only: route content — names, lines, hero texts — comes from the server through
 * AddonContext). Each manifest's expand() turns its settings and placements into layout pieces; compile.ts puts the
 * pieces of every add-on of a trip together. Keep block / screen / row ids stable: people's progress is keyed by them.
 */

const L = (en: string, he: string, ar: string, es: string): Label => ({ en, he, ar, es });
const empty = (): AddonPieces => ({ tabs: [], nowCards: [], moreRows: [], screens: [] });
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
const num = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const str = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);
const isLabel = (value: unknown): value is Label =>
  typeof value === "object" && value !== null && ["he", "en", "ar", "es"].some((key) => typeof (value as Record<string, unknown>)[key] === "string" && (value as Record<string, string>)[key].trim() !== "");

/** FNV-1a → short base36: a stable id for a line of text (checklist items keep their ticks when lines move). */
function textId(prefix: string, text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${prefix}${hash.toString(36)}`;
}

/** Places one add-on surface: as a tab, as a More row opening a pushed screen, or as Now cards. */
function place(
  pieces: AddonPieces,
  where: string,
  surface: { key: string; icon: MoreRow["icon"]; label: Label; screen: LayoutScreenSpec; rowLabel?: Label; description?: Label },
  nowCards?: AnyBlock[]
) {
  if (where === "tab") pieces.tabs.push({ key: surface.key, tab: { id: surface.key, icon: surface.icon, label: surface.label }, screen: surface.screen });
  else if (where === "more") {
    pieces.moreRows.push({
      id: surface.key,
      icon: surface.icon,
      label: surface.rowLabel ?? surface.label,
      ...(surface.description ? { description: surface.description } : {}),
      action: { kind: "screen", screen: surface.screen.id },
    });
    pieces.screens.push({ ...surface.screen, title: surface.screen.title ?? surface.label });
  } else if (where === "now" && nowCards) pieces.nowCards.push(...nowCards);
}

// ─── route expedition ──────────────────────────────────────────────

const ROUTE_TEXT = {
  trail: L("Trail", "השביל", "المسار", "Sendero"),
  routeMap: L("Route map", "מפת המסלול", "خريطة المسار", "Mapa de la ruta"),
  outings: L("Outings", "יציאות", "الطلعات", "Salidas"),
  progress: L("Our progress", "ההתקדמות שלנו", "تقدّمنا", "Nuestro avance"),
  progressRow: L("Progress and badges", "התקדמות ותגים", "التقدّم والأوسمة", "Avance e insignias"),
  progressTab: L("Progress", "התקדמות", "التقدّم", "Avance"),
  next: L("Next outing", "היציאה הבאה", "الطلعة القادمة", "Próxima salida"),
  howFar: L("How far we've come", "כמה כבר הלכנו", "كم قطعنا", "Lo que llevamos"),
  moreLink: L("Regions, families and badges", "אזורים, משפחות ותגים", "المناطق والعائلات والأوسمة", "Regiones, familias e insignias"),
  latestPhotos: L("Latest photos", "תמונות אחרונות", "أحدث الصور", "Últimas fotos"),
  gallery: L("Trail gallery", "גלריית השביל", "معرض المسار", "Galería del sendero"),
  scheduleRow: L("Outing days and reminders", "ימי היציאות ותזכורות", "أيام الطلعات والتذكيرات", "Días de salida y recordatorios"),
  pollsRow: L("Date polls for outings", "סקרי תאריכים ליציאות", "استطلاعات مواعيد الطلعات", "Encuestas de fechas"),
  expensesRow: L("Fuel, entry fees, shared food", "דלק, כניסות, אוכל משותף", "وقود ورسوم دخول وطعام مشترك", "Gasolina, entradas, comida compartida"),
};

export const ROUTE_ADDON: AddonManifest = {
  id: "route",
  name: "Route expedition",
  icon: "hiking",
  status: "ready",
  version: 1,
  description: "A long route walked in kid-sized stages over many outings: map, outings, km progress, badges and photos.",
  adds: "2 tabs · Now cards · More row",
  renderer: 2,
  settings: [
    { key: "routePack", kind: "select", label: "Route", default: "", options: [], dynamic: "routes", help: "The route the group walks (its segments, stages and map)." },
    { key: "badges", kind: "boolean", label: "Badges", default: true, help: "Milestone badges on the progress cards." },
    { key: "leaderboard", kind: "boolean", label: "Family leaderboard", default: true, help: "Families ranked by km on the progress page (kids love it)." },
    { key: "regions", kind: "boolean", label: "Progress by region", default: true, help: "A bar per region on the progress page." },
    { key: "latestPhotos", kind: "number", label: "Photos on Now", default: 9, min: 0, max: 30, help: "How many recent photos the Now screen shows (0 = none)." },
    { key: "stageLength", kind: "soon", label: "Stage length for kids", help: "3–6 km, with car access (from the route data)." },
    { key: "aiGuide", kind: "soon", label: "AI trail guide", help: "Already on: the AI guide knows the route whenever the Guide is on." },
    { key: "perFamily", kind: "soon", label: "Per-family progress view", help: "Each family's own map and km." },
  ],
  surfaces: [
    { id: "now", name: "Next outing, progress and photos on Now", allowed: ["now", "off"], default: "now" },
    { id: "map", name: "Route map", allowed: ["tab", "more", "off"], default: "tab" },
    { id: "outings", name: "Outings", allowed: ["tab", "more", "off"], default: "tab" },
    // "now": only the link on the Now progress card opens it (no tab, no More row)
    { id: "progress", name: "Progress, families and badges", allowed: ["more", "now", "tab", "off"], default: "more", labels: { now: "Only the Now card's link" } },
  ],
  onAdd(state) {
    // Two route tabs + Guide fill the tab bar: Schedule and Places move into More
    for (const entry of state.builtins as BuiltinEntry[]) if (entry.id === "schedule" || entry.id === "places") entry.where = "more";
    state.more = [
      { id: "trail-tools", rows: ["schedule", "progress", "polls", "places"] },
      { id: "group", rows: ["families", "expenses", "documents", "invites", "members"] },
    ];
  },
  expand({ config, where, context }: ExpandInput) {
    const pieces = empty();
    const badges = bool(config.badges, true);
    const progressOn = where.progress !== "off" && where.progress !== undefined;
    const routes = context.routes ?? [];
    const route = routes.find((candidate) => candidate.id === str(config.routePack, "")) ?? routes[0];

    const photos = Math.round(num(config.latestPhotos, 9));
    const nowCards: AnyBlock[] = [];
    if (route) nowCards.push({ id: "home-hero", type: "hero", config: { title: route.heroTitle, subtitle: route.heroSubtitle, useTripCover: true, height: 220 } });
    nowCards.push({ id: "home-next", type: "trailNext", config: { title: ROUTE_TEXT.next } });
    nowCards.push({
      id: "home-progress",
      type: "trailProgress",
      config: { title: ROUTE_TEXT.howFar, badges, ...(progressOn ? { more: { label: ROUTE_TEXT.moreLink, screen: "progress" } } : {}) },
    });
    if (photos > 0) nowCards.push({ id: "home-photos", type: "trailPhotos", config: { title: ROUTE_TEXT.latestPhotos, limit: Math.max(3, Math.min(30, photos)) } });
    if ((where.now ?? "now") === "now") pieces.nowCards.push(...nowCards);

    place(pieces, where.map ?? "tab", { key: "trail", icon: "map", label: ROUTE_TEXT.trail, rowLabel: ROUTE_TEXT.routeMap, screen: { id: "trail", blocks: [{ id: "trail-map", type: "trailMap", config: {} }] } });
    place(pieces, where.outings ?? "tab", {
      key: "outings",
      icon: "hiking",
      label: ROUTE_TEXT.outings,
      screen: { id: "outings", title: ROUTE_TEXT.outings, blocks: [{ id: "outings-list", type: "trailOutings", config: {} }] },
    });
    if (progressOn) {
      const screen: LayoutScreenSpec = {
        id: "progress",
        title: ROUTE_TEXT.progress,
        blocks: [
          { id: "progress-full", type: "trailProgress", config: { regions: bool(config.regions, true), leaderboard: bool(config.leaderboard, true), badges } },
          { id: "progress-photos", type: "trailPhotos", config: { title: ROUTE_TEXT.gallery, limit: 30 } },
        ],
      };
      if (where.progress === "now") pieces.screens.push(screen);
      else place(pieces, where.progress, { key: "progress", icon: "trophy", label: where.progress === "tab" ? ROUTE_TEXT.progressTab : ROUTE_TEXT.progressRow, screen });
    }
    pieces.theme = { accent: "#2f6b66" };
    pieces.rowDescriptions = { schedule: ROUTE_TEXT.scheduleRow, polls: ROUTE_TEXT.pollsRow, expenses: ROUTE_TEXT.expensesRow };
    return pieces;
  },
};

// ─── checklist ─────────────────────────────────────────────────────

const CHECKLIST_TITLE = L("Checklist", "רשימת ציוד", "قائمة التحقق", "Lista");

export const CHECKLIST_ADDON: AddonManifest = {
  id: "checklist",
  name: "Checklist",
  icon: "checklist",
  status: "ready",
  version: 1,
  description: "A packing or to-do list the group ticks together: for the whole trip, per family or per person.",
  adds: "More row, Now card or tab",
  renderer: 1,
  settings: [
    { key: "title", kind: "label", label: "Title", default: CHECKLIST_TITLE },
    { key: "items", kind: "text", label: "Items (one per line)", default: "Passports\nChargers\nWater bottles\nSunscreen", maxLength: 3000, multiline: true },
    {
      key: "scope",
      kind: "select",
      label: "Ticked",
      default: "family",
      options: [
        { value: "trip", label: "Once for the whole trip" },
        { value: "family", label: "Per family" },
        { value: "user", label: "Per person" },
      ],
    },
    {
      key: "editors",
      kind: "select",
      label: "Who can tick",
      default: "adults",
      options: [
        { value: "everyone", label: "Everyone (kids too)" },
        { value: "adults", label: "Adults" },
        { value: "organizers", label: "Organizers" },
      ],
    },
  ],
  surfaces: [{ id: "list", name: "The list", allowed: ["more", "now", "tab", "off"], default: "more" }],
  expand({ config, where }) {
    const pieces = empty();
    const title = isLabel(config.title) ? config.title : CHECKLIST_TITLE;
    const lines = [...new Set(str(config.items, "").split("\n").map((line) => line.trim().slice(0, 120)).filter(Boolean))].slice(0, 60);
    if (!lines.length) return pieces;
    const block: AnyBlock = {
      id: "checklist-list",
      type: "checklist",
      config: {
        title,
        items: lines.map((line) => ({ id: textId("i", line), label: { en: line } })),
        scope: ["trip", "family", "user"].includes(str(config.scope, "")) ? config.scope : "family",
        editors: ["everyone", "adults", "organizers"].includes(str(config.editors, "")) ? config.editors : "adults",
      },
    };
    place(pieces, where.list ?? "more", { key: "checklist", icon: "checklist", label: title, screen: { id: "checklist", blocks: [block] } }, [block]);
    return pieces;
  },
};

// ─── kids games ────────────────────────────────────────────────────

const GAMES_SCREEN = KIDS_TRIP_TEMPLATE.screens.find((screen) => screen.id === "games")!;
const GAMES_LABEL = L("Games", "משחקים", "ألعاب", "Juegos");

export const GAMES_ADDON: AddonManifest = {
  id: "games",
  name: "Kids games",
  icon: "gamepad",
  status: "beta",
  version: 1,
  description: "A quiz and a bingo for the car or the trail, with a family leaderboard.",
  adds: "1 tab · settings: games, leaderboard",
  renderer: 1,
  settings: [
    { key: "quiz", kind: "boolean", label: "Quiz", default: true },
    { key: "bingo", kind: "boolean", label: "Road-trip bingo", default: true },
    {
      key: "groupBy",
      kind: "select",
      label: "Leaderboard",
      default: "family",
      options: [
        { value: "family", label: "By family" },
        { value: "user", label: "By person" },
      ],
    },
    { key: "questions", kind: "soon", label: "Your own questions", help: "For now, edit questions in Advanced layout." },
  ],
  surfaces: [{ id: "games", name: "Games", allowed: ["tab", "more", "off"], default: "tab" }],
  expand({ config, where }) {
    const pieces = empty();
    const keep = new Set(["games-hero", ...(bool(config.quiz, true) ? ["quiz"] : []), ...(bool(config.bingo, true) ? ["bingo"] : [])]);
    const blocks: AnyBlock[] = JSON.parse(JSON.stringify(GAMES_SCREEN.blocks.filter((block) => keep.has(block.id))));
    const sources = blocks.filter((block) => block.type === "quiz" || block.type === "bingo").map((block) => block.id);
    if (!sources.length) return pieces;
    const board = GAMES_SCREEN.blocks.find((block) => block.id === "board")!;
    blocks.push({ ...board, config: { ...board.config, sources, groupBy: str(config.groupBy, "family") === "user" ? "user" : "family" } });
    place(pieces, where.games ?? "tab", { key: "games", icon: "gamepad", label: GAMES_LABEL, screen: { id: "games", title: GAMES_LABEL, blocks } });
    return pieces;
  },
};

// ─── gallery ───────────────────────────────────────────────────────

const PHOTOS_LABEL = L("Photos", "תמונות", "الصور", "Fotos");

export const GALLERY_ADDON: AddonManifest = {
  id: "gallery",
  name: "Gallery",
  icon: "camera",
  status: "beta",
  version: 1,
  description: "The trip's shared album by day and place: everyone adds photos (route photos too), full-screen viewer, share or save any photo.",
  adds: "1 tab · settings: who can upload",
  renderer: 3,
  settings: [
    {
      key: "uploaders",
      kind: "select",
      label: "Who can upload",
      default: "everyone",
      options: [
        { value: "everyone", label: "Everyone (kids too)" },
        { value: "organizers", label: "Organizers only" },
      ],
    },
    { key: "downloadAll", kind: "soon", label: "Download all at the end", help: "One zip of every photo when the trip ends." },
  ],
  surfaces: [{ id: "photos", name: "Photos", allowed: ["tab", "more", "off"], default: "tab" }],
  expand({ config, where }) {
    const pieces = empty();
    const uploaders = str(config.uploaders, "everyone") === "organizers" ? "organizers" : "everyone";
    place(pieces, where.photos ?? "tab", {
      key: "photos",
      icon: "camera",
      label: PHOTOS_LABEL,
      screen: { id: "photos", title: PHOTOS_LABEL, blocks: [{ id: "gallery", type: "gallery", config: { uploaders } }] },
    });
    return pieces;
  },
};

/** Every add-on this code knows, in catalog order. */
export const ADDONS: AddonManifest[] = [ROUTE_ADDON, GALLERY_ADDON, CHECKLIST_ADDON, GAMES_ADDON];
export const addonManifest = (id: string): AddonManifest | null => ADDONS.find((addon) => addon.id === id) ?? null;
