/**
 * Route packs: a multi-day route walked in numbered segments (an "expedition"). The pack itself — place names,
 * regions, segment facts and the drawn line — is content served by the server to the members of a trip that uses
 * it; this module only describes its shape and reads it. Nothing here holds route data.
 *
 * User-visible codes (effort, water, flags, facts, seasons) are translated by @together/i18n (`trail.*`); names come
 * from the pack in the reader's language.
 */

export type LngLat = [number, number];

export interface LocalText {
  he: string;
  en: string;
  ar: string;
  es: string;
}

/** A place name; `es` falls back to `en`. */
export interface PlaceName {
  he: string;
  en: string;
  ar: string;
  es?: string;
}

/** Things that matter when kids come along (translated: trail.flag.<code>). */
export const KID_FLAGS = ["ladders", "heights", "steep", "wetDanger", "floodClosure", "restrictedZone", "start4x4", "end4x4"] as const;
export type KidFlag = (typeof KID_FLAGS)[number];

/** Short practical notes (translated: trail.fact.<code>). */
export const ROUTE_FACTS = [
  "roads",
  "gateHours",
  "exposed",
  "caveLamps",
  "caveSeasonal",
  "wading",
  "mud",
  "paidEntry",
  "noCamping",
  "urban",
  "shortenHot",
  "railBridge",
  "cliffs",
  "noSwimming",
  "rerouted",
  "pits",
  "fields",
  "coldWinter",
  "veryHot",
  "dryFalls",
  "cacheWater",
  "poorSignal",
  "dunes",
  "brackish",
  "border",
  "bypass",
  "floodRisk",
  "longDay",
  "shopsAtEnds",
] as const;
export type RouteFact = (typeof ROUTE_FACTS)[number];

export type Effort = "easy" | "moderate" | "hard";
export type Water = "yes" | "limited" | "none";

export interface RouteRegion {
  key: string;
  name: LocalText;
  /** First and last segment number of the region */
  from: number;
  to: number;
  /** Desert: more water, cooler months */
  desert?: boolean;
}

export interface RouteSegment {
  /** 1…count, in walking order */
  n: number;
  from: PlaceName;
  to: PlaceName;
  /** Official length (km) */
  km: number;
  region: string;
  effort: Effort;
  water: Water;
  flags: KidFlag[];
  facts: RouteFact[];
  /** Good months (1–12) */
  months: number[];
  /** Gentle, with water or services: a good family day */
  family: boolean;
}

export interface SegmentGeometry {
  n: number;
  /** Length of the drawn line (km) */
  km: number;
  start: LngLat;
  end: LngLat;
  coords: LngLat[];
}

/** How a car reaches a stage end: a car park, a public road, or neither (a plain km split). */
export type StageAccess = "parking" | "road" | "approx";

/** A short place name at a stage end (from map data; any language may be missing). */
export interface StageName {
  he?: string;
  en?: string;
  ar?: string;
}

/**
 * A kid-sized stage (~3–6 km) of a segment, with car access at its ends where possible. Km are measured along the
 * segment from its start, on the official length (like walks). `id` = segment number + letter ("4a").
 */
export interface RouteStage {
  id: string;
  n: number;
  /** 1-based index inside the segment */
  i: number;
  fromKm: number;
  toKm: number;
  km: number;
  /** Where you park / get dropped at each end (the access point, else the trail) */
  start: LngLat;
  end: LngLat;
  startAccess: StageAccess;
  endAccess: StageAccess;
  startName?: StageName;
  endName?: StageName;
  /** Drinking water on the way */
  water?: boolean;
  /** Made from the trip's own split points (organizers moved an end) */
  custom?: boolean;
}

export interface RoutePack {
  /** Opaque id */
  id: string;
  /** Changes whenever the content changes (device caches key on id + version) */
  version: string;
  title: LocalText;
  /** The route's official page */
  infoUrl?: string;
  /** Map data credit, shown under the map */
  attribution: string;
  regions: RouteRegion[];
  segments: RouteSegment[];
  geometry: SegmentGeometry[];
  /** Kid-sized stages of every segment, in walking order (absent in older packs: computed from km) */
  stages?: RouteStage[];
}

type Locale = string;

const pickText = (text: LocalText, locale: Locale) => (locale === "he" || locale === "ar" || locale === "es" ? text[locale] : text.en) || text.en;
const pickPlace = (name: PlaceName, locale: Locale) => (locale === "he" ? name.he : locale === "ar" ? name.ar : locale === "es" ? (name.es ?? name.en) : name.en);

export const packTitle = (pack: Pick<RoutePack, "title">, locale: Locale) => pickText(pack.title, locale);

export const segmentOf = (pack: Pick<RoutePack, "segments">, n: number): RouteSegment | null => (Number.isInteger(n) ? (pack.segments[n - 1] ?? null) : null);
export const segmentCount = (pack: Pick<RoutePack, "segments">) => pack.segments.length;

const totals = new WeakMap<object, number>();
/** Official total (sum of segment km, one decimal). */
export function packTotalKm(pack: Pick<RoutePack, "segments">): number {
  const cached = totals.get(pack);
  if (cached !== undefined) return cached;
  const total = Math.round(pack.segments.reduce((sum, segment) => sum + segment.km, 0) * 10) / 10;
  totals.set(pack, total);
  return total;
}

export function regionOf(pack: Pick<RoutePack, "regions">, n: number): RouteRegion | null {
  return pack.regions.find((region) => n >= region.from && n <= region.to) ?? null;
}

export const regionName = (pack: Pick<RoutePack, "regions">, key: string, locale: Locale): string => {
  const region = pack.regions.find((row) => row.key === key);
  return region ? pickText(region.name, locale) : key;
};

export const isDesert = (pack: Pick<RoutePack, "regions">, n: number) => Boolean(regionOf(pack, n)?.desert);

/** "A – B" in a language. */
export function segmentName(segment: Pick<RouteSegment, "from" | "to">, locale: Locale): string {
  return `${pickPlace(segment.from, locale)} – ${pickPlace(segment.to, locale)}`;
}

/** Seasons covered by a list of months (for chips). */
export type Season = "winter" | "spring" | "summer" | "autumn";
const SEASON_MONTHS: Record<Season, number[]> = { winter: [12, 1, 2], spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11] };
export function seasonsOf(months: number[]): Season[] {
  return (["autumn", "winter", "spring", "summer"] as Season[]).filter((season) => SEASON_MONTHS[season].some((month) => months.includes(month)));
}

/** True when `month` (1–12) is a good month for the segment. */
export const inSeason = (segment: Pick<RouteSegment, "months">, month: number) => segment.months.includes(month);
