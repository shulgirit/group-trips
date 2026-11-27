/**
 * Israel National Trail (שביל ישראל): the 56 official SPNI segments, north → south, as plain data (no geometry; the
 * route line lives in israel-trail.json, see geometry.ts). Facts were summarised in our own words from
 * docs/israel-trail/research.md; every segment links to the official SPNI page for full, current details.
 *
 * Everything user-visible that isn't a place name is a code translated by @together/i18n (`trail.*`).
 */

export const TRAIL_REGIONS = [
  "upperGalilee",
  "lowerGalilee",
  "carmel",
  "coastalPlain",
  "shfela",
  "jerusalemHills",
  "judeanShfela",
  "judeanDesert",
  "deadSea",
  "northernNegev",
  "aravaEilat",
] as const;
export type TrailRegion = (typeof TRAIL_REGIONS)[number];

/** Segment ranges of each region (SPNI grouping). */
export const REGION_SEGMENTS: Record<TrailRegion, [number, number]> = {
  upperGalilee: [1, 10],
  lowerGalilee: [11, 13],
  carmel: [14, 16],
  coastalPlain: [17, 20],
  shfela: [21, 23],
  jerusalemHills: [24, 25],
  judeanShfela: [26, 30],
  judeanDesert: [31, 33],
  deadSea: [34, 36],
  northernNegev: [37, 44],
  aravaEilat: [45, 56],
};

/** Desert regions (more water, winter–spring). */
export const DESERT_REGIONS: readonly TrailRegion[] = ["judeanDesert", "deadSea", "northernNegev", "aravaEilat"];

/** Things that matter when kids come along (translated: trail.flag.<code>). */
export const KID_FLAGS = ["ladders", "heights", "steep", "wetDanger", "floodClosure", "firingZone", "start4x4", "end4x4"] as const;
export type KidFlag = (typeof KID_FLAGS)[number];

/** Short practical notes (translated: trail.fact.<code>, written in our own words). */
export const TRAIL_FACTS = [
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
export type TrailFact = (typeof TRAIL_FACTS)[number];

export type Effort = "easy" | "moderate" | "hard";
export type Water = "yes" | "limited" | "none";

export interface PlaceName {
  he: string;
  en: string;
  ar: string;
}

export interface TrailSegment {
  /** 1–56, north → south */
  n: number;
  from: PlaceName;
  to: PlaceName;
  /** Official length (SPNI page, approximate) */
  km: number;
  region: TrailRegion;
  effort: Effort;
  water: Water;
  flags: KidFlag[];
  facts: TrailFact[];
  /** Good months (1–12) to walk it */
  months: number[];
  /** Flat / gentle with water or services: a good family day */
  family: boolean;
}

/** The official SPNI page. The site has no stable per-segment URLs we can rely on, so this is the trail's hub page. */
export const SPNI_TRAIL_URL = "https://www.teva.org.il/israel-national-trail";
export const segmentUrl = (_n: number) => SPNI_TRAIL_URL;

// ── seasons ──────────────────────────────────────────────────────────
const range = (from: number, to: number): number[] => (from <= to ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : [...range(from, 12), ...range(1, to)]);
/** North / centre: autumn + winter + spring */
const AWS = range(9, 5);
/** Desert: autumn + winter + spring, without the hot edges */
const AWS_DESERT = range(10, 4);
const WS_DESERT = range(12, 4);
const ALL = range(1, 12);
const LATE_WS = range(2, 5);

const P = (he: string, en: string, ar: string): PlaceName => ({ he, en, ar });

/** The 57 endpoints, north → south (segment n runs from POINTS[n-1] to POINTS[n]). */
export const TRAIL_POINTS: PlaceName[] = [
  P("חרמון", "Hermon", "حرمون"),
  P("בניאס", "Banias", "بانياس"),
  P("תל חי", "Tel Hai", "تل حاي"),
  P('מצודת כ"ח', "Metzudat Koah", "متسودات كواح"),
  P("נחל דישון", "Nahal Dishon", "وادي ديشون"),
  P("ברעם", "Baram", "برعم"),
  P("הר מירון", "Mount Meron", "جبل الجرمق"),
  P("כביש 85", "Route 85", "شارع 85"),
  P("מגדל", "Migdal", "مجدال"),
  P("חצר כנרת", "Hatzer Kinneret", "حتسير كينيرت"),
  P("כפר קיש", "Kfar Kish", "كفار كيش"),
  P("נוף הגליל", "Nof HaGalil", "نوف هجليل"),
  P("אלון הגליל", "Alon HaGalil", "ألون هجليل"),
  P("יגור", "Yagur", "ياغور"),
  P("נחל אורן", "Nahal Oren", "وادي أورن"),
  P('כרם מהר"ל', "Kerem Maharal", "كيرم مهرال"),
  P("בית חנניה", "Beit Hanania", "بيت حنانيا"),
  P("בית ינאי", "Beit Yanai", "بيت يناي"),
  P("יקום", "Yakum", "ياكوم"),
  P("תל אביב", "Tel Aviv", "تل أبيب"),
  P("תל אפק", "Tel Afek", "تل أفيك"),
  P("מצפה מודיעין", "Mitzpe Modiin", "متسبيه موديعين"),
  P("לטרון", "Latrun", "اللطرون"),
  P("צובה", "Tzuba", "تسوفا"),
  P("בר גיורא", "Bar Giora", "بار جيورا"),
  P("צומת האלה", "Ela Junction", "مفترق هإيلا"),
  P("בית גוברין", "Beit Guvrin", "بيت جبرين"),
  P("תל קשת", "Tel Keshet", "تل كيشت"),
  P("דביר", "Dvir", "دفير"),
  P("מיתר", "Meitar", "ميتار"),
  P("הר עמשא", "Mount Amasa", "جبل عماسا"),
  P("ערד", "Arad", "عراد"),
  P("בריכת צפירה", "Tzafira Pool", "بركة تسفيرا"),
  P("מצדה", "Masada", "مسادا"),
  P("עין בוקק", "Ein Bokek", "عين بوكيك"),
  P("מישור עמיעז", "Amiaz Plain", "سهل عميعاز"),
  P("נחל תמר", "Nahal Tamar", "وادي تمار"),
  P("נחל עקרבים", "Nahal Akrabim", "وادي عقرابيم"),
  P("אורון", "Oron", "أورون"),
  P("נחל עפרן", "Nahal Ofran", "وادي عفران"),
  P("חוד עקב", "Hod Akev", "حود عكيف"),
  P("נחל חווה", "Nahal Havah", "وادي حافاه"),
  P("מצפה רמון", "Mitzpe Ramon", "متسبيه رامون"),
  P("נחל גוונים", "Nahal Gvanim", "وادي جفانيم"),
  P("גב חולית", "Gev Holit", "جيف حوليت"),
  P("ספיר", "Sapir", "سبير"),
  P("צוקים", "Tzukim", "تسوكيم"),
  P("נחל ברק", "Nahal Barak", "وادي باراك"),
  P("נחל ציחור", "Nahal Tzihor", "وادي تسيحور"),
  P("צומת שיזפון", "Shizafon Junction", "مفترق شيزافون"),
  P("שחרות", "Shaharut", "شحاروت"),
  P("באר מילחן", "Be'er Milhan", "بئر ملحان"),
  P("תמנע", "Timna", "تمناع"),
  P("באר אורה", "Be'er Ora", "بئر أورا"),
  P("קניון שחורת", "Shehoret Canyon", "وادي شحوريت"),
  P("הר יהורם", "Mount Yehoram", "جبل يهورام"),
  P("אילת", "Eilat", "إيلات"),
];

type Row = [km: number, effort: Effort, water: Water, flags: KidFlag[], facts: TrailFact[], months: number[]];

/** Per segment n (index n-1). */
const ROWS: Row[] = [
  /* 1 */ [12, "moderate", "yes", [], ["roads", "gateHours"], AWS],
  /* 2 */ [26, "moderate", "yes", [], ["roads", "exposed", "longDay"], AWS],
  /* 3 */ [21.3, "hard", "none", ["wetDanger"], [], AWS],
  /* 4 */ [15, "easy", "none", [], ["caveLamps", "caveSeasonal"], ALL],
  /* 5 */ [10, "easy", "limited", [], ["exposed", "wading"], AWS],
  /* 6 */ [19, "hard", "limited", [], ["exposed", "mud"], range(10, 4)],
  /* 7 */ [14, "easy", "yes", [], ["paidEntry", "noCamping"], ALL],
  /* 8 */ [11, "easy", "yes", [], ["exposed"], LATE_WS],
  /* 9 */ [23, "hard", "none", ["steep", "wetDanger"], ["longDay"], LATE_WS],
  /* 10 */ [25, "hard", "limited", [], ["exposed", "longDay"], AWS],
  /* 11 */ [19, "moderate", "limited", ["steep", "wetDanger"], [], LATE_WS],
  /* 12 */ [14, "moderate", "limited", [], ["exposed", "urban"], LATE_WS],
  /* 13 */ [24, "moderate", "yes", [], ["exposed", "shortenHot"], LATE_WS],
  /* 14 */ [17, "moderate", "limited", [], [], ALL],
  /* 15 */ [15, "moderate", "limited", [], ["paidEntry", "caveLamps"], ALL],
  /* 16 */ [23, "easy", "limited", [], ["railBridge"], AWS],
  /* 17 */ [27, "easy", "yes", [], ["exposed", "wading", "longDay"], AWS],
  /* 18 */ [20, "easy", "yes", [], ["wading"], AWS],
  /* 19 */ [20, "easy", "yes", [], ["cliffs", "dunes"], AWS],
  /* 20 */ [28, "easy", "yes", [], ["urban", "noSwimming", "longDay"], ALL],
  /* 21 */ [25, "easy", "limited", [], ["rerouted"], AWS],
  /* 22 */ [25, "moderate", "yes", [], ["roads"], AWS],
  /* 23 */ [28, "hard", "limited", ["steep"], ["shopsAtEnds", "longDay"], range(1, 3)],
  /* 24 */ [28, "moderate", "yes", [], ["caveLamps", "longDay"], range(1, 4)],
  /* 25 */ [20, "easy", "yes", [], ["pits"], AWS],
  /* 26 */ [20, "easy", "limited", [], ["pits"], range(12, 2)],
  /* 27 */ [21, "easy", "limited", [], ["pits", "fields", "roads"], range(1, 3)],
  /* 28 */ [26, "easy", "limited", [], ["mud", "longDay"], range(12, 2)],
  /* 29 */ [16, "easy", "limited", [], ["pits"], range(12, 5)],
  /* 30 */ [21, "easy", "yes", [], ["pits", "coldWinter"], range(2, 3)],
  /* 31 */ [21, "moderate", "yes", [], ["veryHot"], range(2, 4)],
  /* 32 */ [17, "moderate", "limited", [], ["pits", "dryFalls"], AWS_DESERT],
  /* 33 */ [12, "easy", "none", ["floodClosure"], ["paidEntry"], AWS_DESERT],
  /* 34 */ [15, "moderate", "none", ["floodClosure"], ["exposed"], WS_DESERT],
  /* 35 */ [21, "hard", "limited", ["floodClosure"], [], AWS_DESERT],
  /* 36 */ [20, "easy", "limited", ["floodClosure"], [], AWS_DESERT],
  /* 37 */ [19, "hard", "limited", ["steep", "floodClosure"], [], WS_DESERT],
  /* 38 */ [19, "hard", "limited", ["ladders", "heights", "floodClosure"], [], WS_DESERT],
  /* 39 */ [18, "hard", "none", ["ladders"], ["cacheWater", "wading"], WS_DESERT],
  /* 40 */ [12.5, "easy", "none", ["end4x4"], ["cacheWater"], AWS_DESERT],
  /* 41 */ [23, "hard", "none", ["steep", "heights", "start4x4", "end4x4"], ["cacheWater"], AWS_DESERT],
  /* 42 */ [28, "moderate", "limited", ["start4x4"], ["longDay"], AWS_DESERT],
  /* 43 */ [22, "hard", "limited", ["steep"], ["exposed"], AWS_DESERT],
  /* 44 */ [20, "hard", "none", ["end4x4"], ["poorSignal", "cacheWater"], WS_DESERT],
  /* 45 */ [20, "moderate", "none", ["start4x4"], ["poorSignal", "cacheWater"], WS_DESERT],
  /* 46 */ [15, "easy", "limited", [], ["exposed"], WS_DESERT],
  /* 47 */ [17, "easy", "none", [], ["exposed", "cacheWater"], WS_DESERT],
  /* 48 */ [29, "hard", "none", ["ladders"], ["floodRisk", "bypass", "longDay", "cacheWater"], AWS_DESERT],
  /* 49 */ [26, "easy", "limited", ["firingZone"], ["longDay"], WS_DESERT],
  /* 50 */ [21, "easy", "limited", [], ["dunes"], WS_DESERT],
  /* 51 */ [17, "easy", "limited", ["end4x4"], ["brackish"], WS_DESERT],
  /* 52 */ [12, "hard", "limited", ["steep", "start4x4"], ["paidEntry"], AWS_DESERT],
  /* 53 */ [11.5, "moderate", "yes", ["steep"], ["exposed"], AWS_DESERT],
  /* 54 */ [15, "moderate", "limited", [], [], AWS_DESERT],
  /* 55 */ [11, "moderate", "limited", [], [], AWS_DESERT],
  /* 56 */ [13, "hard", "limited", ["steep", "ladders"], ["border"], AWS_DESERT],
];

/** Research: easy family candidates. */
const FAMILY = new Set([1, 4, 5, 7, 8, 12, 14, 15, 17, 18, 19, 20, 21, 22, 25, 26, 27, 28, 29, 46, 47, 50, 54]);

export function regionOf(n: number): TrailRegion {
  for (const region of TRAIL_REGIONS) {
    const [from, to] = REGION_SEGMENTS[region];
    if (n >= from && n <= to) return region;
  }
  return "aravaEilat";
}

export const TRAIL_SEGMENTS: TrailSegment[] = ROWS.map(([km, effort, water, flags, facts, months], index) => {
  const n = index + 1;
  return { n, from: TRAIL_POINTS[index], to: TRAIL_POINTS[index + 1], km, region: regionOf(n), effort, water, flags, facts, months, family: FAMILY.has(n) };
});

export const SEGMENT_COUNT = TRAIL_SEGMENTS.length;
/** Official total (sum of segment km). */
export const TRAIL_TOTAL_KM = Math.round(TRAIL_SEGMENTS.reduce((sum, segment) => sum + segment.km, 0) * 10) / 10;

export const segmentOf = (n: number): TrailSegment | null => TRAIL_SEGMENTS[n - 1] ?? null;
export const isDesert = (n: number) => DESERT_REGIONS.includes(regionOf(n));
export const regionSegments = (region: TrailRegion) => TRAIL_SEGMENTS.filter((segment) => segment.region === region);
export const regionKm = (region: TrailRegion) => regionSegments(region).reduce((sum, segment) => sum + segment.km, 0);

/** "Banias – Tel Hai" in a language (he/ar native names; en/es the Latin ones). */
export function segmentName(segment: Pick<TrailSegment, "from" | "to">, locale: string): string {
  const pick = (name: PlaceName) => (locale === "he" ? name.he : locale === "ar" ? name.ar : name.en);
  return `${pick(segment.from)} – ${pick(segment.to)}`;
}

/** Seasons covered by a list of months (for chips). */
export type Season = "winter" | "spring" | "summer" | "autumn";
const SEASON_MONTHS: Record<Season, number[]> = { winter: [12, 1, 2], spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11] };
export function seasonsOf(months: number[]): Season[] {
  return (["autumn", "winter", "spring", "summer"] as Season[]).filter((season) => SEASON_MONTHS[season].some((month) => months.includes(month)));
}

/** True when `month` (1–12) is a good month for the segment. */
export const inSeason = (segment: Pick<TrailSegment, "months">, month: number) => segment.months.includes(month);
