import type { Effort, KidFlag, PlaceName, RouteFact, RouteRegion, RouteSegment, Water } from "@together/shared/route/index";

/**
 * Route pack p3x9: the Israel National Trail (שביל ישראל), the 56 official SPNI segments, north → south. Server-only
 * content: members of a trip that uses the route get it from trail.pack (never bundled into the apps). Facts were
 * summarised in our own words from docs/israel-trail/research.md. The line is p3x9Line.json, built by
 * docs/israel-trail/build-trail.mjs from OpenStreetMap (© OpenStreetMap contributors, ODbL).
 */

export const TITLE = { he: "שביל ישראל", en: "Israel National Trail", ar: "مسار إسرائيل الوطني", es: "Sendero Nacional de Israel" };

/** The official SPNI page (no stable per-segment URLs, so the trail's hub page). */
export const INFO_URL = "https://www.teva.org.il/israel-national-trail";

const R = (key: string, from: number, to: number, he: string, en: string, ar: string, es: string, desert?: boolean): RouteRegion => ({
  key,
  name: { he, en, ar, es },
  from,
  to,
  ...(desert ? { desert: true } : {}),
});

/** SPNI regions (keys are opaque). */
export const REGIONS: RouteRegion[] = [
  R("r1", 1, 10, "הגליל העליון והכנרת", "Upper Galilee & Kinneret", "الجليل الأعلى وبحيرة طبريا", "Alta Galilea y Kinéret"),
  R("r2", 11, 13, "הגליל התחתון", "Lower Galilee", "الجليل الأسفل", "Baja Galilea"),
  R("r3", 14, 16, "הכרמל", "Carmel", "الكرمل", "Carmelo"),
  R("r4", 17, 20, "מישור החוף", "Coastal plain", "السهل الساحلي", "Llanura costera"),
  R("r5", 21, 23, "השפלה", "Shfela", "السهل الداخلي", "Sefelá"),
  R("r6", 24, 25, "הרי ירושלים", "Jerusalem hills", "جبال القدس", "Montes de Jerusalén"),
  R("r7", 26, 30, "שפלת יהודה", "Judean Shfela", "سهل يهودا", "Sefelá de Judea"),
  R("r8", 31, 33, "מדבר יהודה", "Judean Desert", "صحراء يهودا", "Desierto de Judea", true),
  R("r9", 34, 36, "ים המלח", "Dead Sea", "البحر الميت", "Mar Muerto", true),
  R("r10", 37, 44, "הנגב הצפוני והמכתשים", "Northern Negev & craters", "النقب الشمالي والمكتشات", "Néguev norte y cráteres", true),
  R("r11", 45, 56, "הערבה והרי אילת", "Arava & Eilat mountains", "وادي عربة وجبال إيلات", "Aravá y montes de Eilat", true),
];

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
const POINTS: PlaceName[] = [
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

type Row = [km: number, effort: Effort, water: Water, flags: KidFlag[], facts: RouteFact[], months: number[]];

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
  /* 49 */ [26, "easy", "limited", ["restrictedZone"], ["longDay"], WS_DESERT],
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

const regionKey = (n: number) => REGIONS.find((region) => n >= region.from && n <= region.to)?.key ?? REGIONS[REGIONS.length - 1].key;

export const SEGMENTS: RouteSegment[] = ROWS.map(([km, effort, water, flags, facts, months], index) => {
  const n = index + 1;
  return { n, from: POINTS[index], to: POINTS[index + 1], km, region: regionKey(n), effort, water, flags, facts, months, family: FAMILY.has(n) };
});
