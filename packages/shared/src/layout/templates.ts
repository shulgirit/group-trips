import { LAYOUT_SCHEMA_VERSION, type Label, type LayoutSpec } from "./types";

/** Starter templates (seeded on dev by packages/backend/convex/layoutsSeed.ts; editable in the admin panel). */

const L = (en: string, he: string, ar: string, es: string): Label => ({ en, he, ar, es });

const q = (id: string, prompt: Label, options: Label[], correct: number, points = 10) => ({ id, prompt, options, correct, points });

export const KIDS_TRIP_TEMPLATE: LayoutSpec = {
  schemaVersion: LAYOUT_SCHEMA_VERSION,
  minClientVersion: 1,
  features: { guide: true, expenses: true, polls: true, documents: true, families: true, liveLocation: true },
  tabs: [
    { id: "now", icon: "sun", screen: "now" },
    { id: "schedule", icon: "calendar", screen: "schedule" },
    { id: "places", icon: "pin", screen: "places" },
    { id: "games", icon: "gamepad", screen: "games", label: L("Games", "משחקים", "ألعاب", "Juegos") },
    { id: "more", icon: "more", screen: "more" },
  ],
  screens: [
    { id: "now", blocks: [{ id: "now", type: "now" }] },
    { id: "schedule", blocks: [{ id: "schedule", type: "schedule" }] },
    { id: "places", blocks: [{ id: "places", type: "places" }] },
    {
      id: "games",
      title: L("Games", "משחקים", "ألعاب", "Juegos"),
      blocks: [
        {
          id: "games-hero",
          type: "hero",
          config: {
            title: L("Play along the way", "משחקים לאורך הדרך", "العب على طول الطريق", "Juega por el camino"),
            subtitle: L("Quiz, bingo and a family leaderboard", "חידון, בינגו וטבלת משפחות", "مسابقة وبينغو ولوحة صدارة للعائلات", "Trivia, bingo y una tabla de familias"),
            useTripCover: true,
          },
        },
        {
          id: "quiz",
          type: "quiz",
          config: {
            title: L("Trip quiz", "חידון הטיול", "مسابقة الرحلة", "Trivia del viaje"),
            scope: "user",
            questions: [
              q("q1", L("How many legs does a spider have?", "כמה רגליים יש לעכביש?", "كم رجلًا للعنكبوت؟", "¿Cuántas patas tiene una araña?"), [L("6", "6", "6", "6"), L("8", "8", "8", "8"), L("10", "10", "10", "10")], 1),
              q("q2", L("Which is the largest ocean?", "מהו האוקיינוס הגדול ביותר?", "ما هو أكبر محيط؟", "¿Cuál es el océano más grande?"), [L("Atlantic", "האטלנטי", "الأطلسي", "Atlántico"), L("Pacific", "השקט", "الهادئ", "Pacífico"), L("Indian", "ההודי", "الهندي", "Índico")], 1),
              q("q3", L("What do bees make?", "מה מייצרות דבורים?", "ماذا يصنع النحل؟", "¿Qué hacen las abejas?"), [L("Milk", "חלב", "حليب", "Leche"), L("Honey", "דבש", "عسل", "Miel"), L("Bread", "לחם", "خبز", "Pan")], 1),
              q("q4", L("How many days are in a week?", "כמה ימים יש בשבוע?", "كم يومًا في الأسبوع؟", "¿Cuántos días tiene una semana?"), [L("5", "5", "5", "5"), L("7", "7", "7", "7"), L("9", "9", "9", "9")], 1),
            ],
          },
        },
        {
          id: "bingo",
          type: "bingo",
          config: {
            title: L("Road-trip bingo", "בינגו דרכים", "بينغو الطريق", "Bingo de viaje"),
            size: 3,
            scope: "family",
            photo: true,
            pointsPerCell: 10,
            cells: [
              { id: "c1", label: L("A red car", "מכונית אדומה", "سيارة حمراء", "Un coche rojo") },
              { id: "c2", label: L("A cow", "פרה", "بقرة", "Una vaca") },
              { id: "c3", label: L("A bridge", "גשר", "جسر", "Un puente") },
              { id: "c4", label: L("Ice cream", "גלידה", "آيس كريم", "Helado") },
              { id: "c5", label: L("A flag", "דגל", "علم", "Una bandera") },
              { id: "c6", label: L("A bird", "ציפור", "طائر", "Un pájaro") },
              { id: "c7", label: L("A boat", "סירה", "قارب", "Un barco") },
              { id: "c8", label: L("A castle", "טירה", "قلعة", "Un castillo") },
              { id: "c9", label: L("A dog", "כלב", "كلب", "Un perro") },
            ],
          },
        },
        {
          id: "board",
          type: "leaderboard",
          config: { title: L("Leaderboard", "טבלת המובילים", "لوحة الصدارة", "Clasificación"), sources: ["quiz", "bingo"], groupBy: "family" },
        },
      ],
    },
    { id: "more", blocks: [{ id: "more", type: "more" }] },
  ],
  moreMenu: null,
};

const line = (...points: [number, number][]) => ({ type: "LineString" as const, coordinates: points });
const P = {
  dan: [35.652, 33.248] as [number, number],
  meron: [35.411, 32.998] as [number, number],
  arbel: [35.5, 32.82] as [number, number],
  tabor: [35.39, 32.687] as [number, number],
  zippori: [35.28, 32.752] as [number, number],
  carmel: [35.05, 32.73] as [number, number],
  zikhron: [34.95, 32.57] as [number, number],
  netanya: [34.853, 32.33] as [number, number],
  telAviv: [34.79, 32.1] as [number, number],
  latrun: [34.98, 31.84] as [number, number],
  jerusalemHills: [35.13, 31.77] as [number, number],
  beitGuvrin: [34.9, 31.61] as [number, number],
  meitar: [34.94, 31.32] as [number, number],
  arad: [35.21, 31.26] as [number, number],
  mamshit: [35.06, 31.03] as [number, number],
  mitzpeRamon: [34.8, 30.61] as [number, number],
  netafim: [34.92, 29.59] as [number, number],
  eilat: [34.95, 29.55] as [number, number],
};

/** A simple hand-ticked progress map of the trail in 8 sections (renderer 1). The full expedition is ISRAEL_TRAIL_TEMPLATE. */
export const HIKING_PROGRESS_TEMPLATE: LayoutSpec = {
  schemaVersion: LAYOUT_SCHEMA_VERSION,
  minClientVersion: 1,
  features: { guide: true, expenses: true, polls: true, documents: true, families: true, liveLocation: true },
  tabs: [
    { id: "now", icon: "sun", screen: "now" },
    { id: "trail", icon: "hiking", screen: "trail", label: L("Trail", "השביל", "المسار", "Sendero") },
    { id: "schedule", icon: "calendar", screen: "schedule" },
    { id: "places", icon: "pin", screen: "places" },
    { id: "more", icon: "more", screen: "more" },
  ],
  screens: [
    { id: "now", blocks: [{ id: "now", type: "now" }] },
    {
      id: "trail",
      title: L("Israel National Trail", "שביל ישראל", "مسار إسرائيل الوطني", "Sendero Nacional de Israel"),
      blocks: [
        {
          id: "trail-countdown",
          type: "countdown",
          config: { title: L("Until we set off", "עד היציאה לדרך", "حتى الانطلاق", "Hasta la salida"), target: "tripStart", doneText: L("On the trail!", "בשביל!", "على المسار!", "¡En el sendero!") },
        },
        {
          id: "trail-map",
          type: "progressMap",
          config: {
            title: L("Our progress", "ההתקדמות שלנו", "تقدّمنا", "Nuestro avance"),
            scope: "trip",
            editors: "organizers",
            motivation: L("Every section counts. Keep going!", "כל קטע נחשב. ממשיכים!", "كل مقطع مهم. واصلوا!", "Cada tramo cuenta. ¡Adelante!"),
            badges: [
              { percent: 25, label: L("Quarter way", "רבע מהדרך", "ربع الطريق", "Un cuarto") },
              { percent: 50, label: L("Halfway hero", "חצי שביל", "نصف الطريق", "Mitad del camino") },
              { percent: 100, label: L("Trail complete", "סיימנו את השביל", "أكملنا المسار", "¡Sendero completo!") },
            ],
            regions: [
              { id: "upper-galilee", label: L("Upper Galilee", "הגליל העליון", "الجليل الأعلى", "Alta Galilea"), geometry: line(P.dan, P.meron, P.arbel) },
              { id: "lower-galilee", label: L("Lower Galilee", "הגליל התחתון", "الجليل الأسفل", "Baja Galilea"), geometry: line(P.arbel, P.tabor, P.zippori) },
              { id: "carmel", label: L("Carmel", "הכרמל", "الكرمل", "Carmelo"), geometry: line(P.zippori, P.carmel, P.zikhron) },
              { id: "sharon", label: L("Sharon & coast", "השרון והחוף", "الشارون والساحل", "Sarón y costa"), geometry: line(P.zikhron, P.netanya, P.telAviv) },
              { id: "judea", label: L("Judean foothills", "הרי ירושלים והשפלה", "تلال يهودا", "Colinas de Judea"), geometry: line(P.telAviv, P.latrun, P.jerusalemHills, P.beitGuvrin) },
              { id: "northern-negev", label: L("Northern Negev", "הנגב הצפוני", "النقب الشمالي", "Néguev norte"), geometry: line(P.beitGuvrin, P.meitar, P.arad) },
              { id: "central-negev", label: L("Central Negev", "הנגב המרכזי", "النقب الأوسط", "Néguev central"), geometry: line(P.arad, P.mamshit, P.mitzpeRamon) },
              { id: "eilat-mountains", label: L("Eilat Mountains", "הרי אילת", "جبال إيلات", "Montes de Eilat"), geometry: line(P.mitzpeRamon, P.netafim, P.eilat) },
            ],
          },
        },
        {
          id: "trail-gear",
          type: "checklist",
          config: {
            title: L("Before each section", "לפני כל קטע", "قبل كل مقطع", "Antes de cada tramo"),
            scope: "user",
            items: [
              { id: "water", label: L("3 liters of water per person", "3 ליטר מים לאדם", "3 لترات ماء للشخص", "3 litros de agua por persona") },
              { id: "hat", label: L("Hat and sunscreen", "כובע וקרם הגנה", "قبعة وواقي شمس", "Gorra y protector solar") },
              { id: "map", label: L("Offline map downloaded", "מפה לא מקוונת הורדה", "تنزيل خريطة بلا إنترنت", "Mapa sin conexión descargado") },
              { id: "permit", label: L("Firing-zone hours checked", "בדיקת שעות שטחי אש", "التحقق من ساعات مناطق الرماية", "Horarios de zonas de tiro revisados") },
            ],
          },
        },
      ],
    },
    { id: "schedule", blocks: [{ id: "schedule", type: "schedule" }] },
    { id: "places", blocks: [{ id: "places", type: "places" }] },
    { id: "more", blocks: [{ id: "more", type: "more" }] },
  ],
  moreMenu: null,
};

/**
 * The Israel National Trail as a family expedition with no dates (renderer 2): Now (next outing, progress, photos) ·
 * Trail (the full-screen map of the 56 segments) · Outings · Guide · More, plus a pushed Progress page (regions,
 * family leaderboard, badges). The trail data itself lives in the trip's trail tables (convex/trail.ts).
 */
export const ISRAEL_TRAIL_TEMPLATE_NAME = "Israel Trail";
export const ISRAEL_TRAIL_TEMPLATE: LayoutSpec = {
  schemaVersion: LAYOUT_SCHEMA_VERSION,
  minClientVersion: 2,
  theme: { accent: "#2f6b66" },
  features: { guide: true, expenses: true, polls: true, documents: true, families: true, liveLocation: true },
  tabs: [
    { id: "now", icon: "sun", screen: "home", label: L("Now", "עכשיו", "الآن", "Ahora") },
    { id: "trail", icon: "map", screen: "trail", label: L("Trail", "השביל", "المسار", "Sendero") },
    { id: "outings", icon: "hiking", screen: "outings", label: L("Outings", "יציאות", "الطلعات", "Salidas") },
    { id: "guide", icon: "sparkles", screen: "guide" },
    { id: "more", icon: "more", screen: "more" },
  ],
  screens: [
    {
      id: "home",
      blocks: [
        {
          id: "home-hero",
          type: "hero",
          config: {
            title: L("Israel National Trail", "שביל ישראל", "مسار إسرائيل الوطني", "Sendero Nacional de Israel"),
            subtitle: L("From the Hermon to Eilat, one family day at a time", "מהחרמון לאילת, יום משפחתי אחד בכל פעם", "من حرمون إلى إيلات، يوم عائلي في كل مرة", "Del Hermón a Eilat, un día en familia a la vez"),
            useTripCover: true,
            height: 220,
          },
        },
        { id: "home-next", type: "trailNext", config: { title: L("Next outing", "היציאה הבאה", "الطلعة القادمة", "Próxima salida") } },
        {
          id: "home-progress",
          type: "trailProgress",
          config: {
            title: L("How far we've come", "כמה כבר הלכנו", "كم قطعنا", "Lo que llevamos"),
            badges: true,
            more: { label: L("Regions, families and badges", "אזורים, משפחות ותגים", "المناطق والعائلات والأوسمة", "Regiones, familias e insignias"), screen: "progress" },
          },
        },
        { id: "home-photos", type: "trailPhotos", config: { title: L("Latest photos", "תמונות אחרונות", "أحدث الصور", "Últimas fotos"), limit: 9 } },
      ],
    },
    { id: "trail", blocks: [{ id: "trail-map", type: "trailMap", config: {} }] },
    {
      id: "outings",
      title: L("Outings", "יציאות", "الطلعات", "Salidas"),
      blocks: [{ id: "outings-list", type: "trailOutings", config: {} }],
    },
    {
      id: "progress",
      title: L("Our progress", "ההתקדמות שלנו", "تقدّمنا", "Nuestro avance"),
      blocks: [
        { id: "progress-full", type: "trailProgress", config: { regions: true, leaderboard: true, badges: true } },
        { id: "progress-photos", type: "trailPhotos", config: { title: L("Trail gallery", "גלריית השביל", "معرض المسار", "Galería del sendero"), limit: 30 } },
      ],
    },
    { id: "guide", blocks: [{ id: "guide", type: "guide" }] },
    { id: "more", blocks: [{ id: "more", type: "more" }] },
  ],
  // Schedule and Places aren't tabs here, so More reaches them (outings put their days on the schedule)
  moreMenu: [
    {
      id: "trail-tools",
      rows: [
        { id: "schedule", icon: "calendar", label: L("Schedule", "לו״ז", "البرنامج", "Agenda"), description: L("Outing days and reminders", "ימי היציאות ותזכורות", "أيام الطلعات والتذكيرات", "Días de salida y recordatorios"), action: { kind: "page", page: "schedule" } },
        { id: "progress", icon: "trophy", label: L("Progress and badges", "התקדמות ותגים", "التقدّم والأوسمة", "Avance e insignias"), action: { kind: "screen", screen: "progress" } },
        { id: "polls", icon: "vote", label: L("Polls", "סקרים", "استطلاعات", "Encuestas"), description: L("Date polls for outings", "סקרי תאריכים ליציאות", "استطلاعات مواعيد الطلعات", "Encuestas de fechas"), action: { kind: "page", page: "polls" } },
        { id: "places", icon: "pin", label: L("Places", "מקומות", "الأماكن", "Lugares"), action: { kind: "page", page: "places" } },
      ],
    },
    {
      id: "group",
      rows: [
        { id: "families", icon: "users", label: L("Families", "משפחות", "العائلات", "Familias"), action: { kind: "page", page: "families" } },
        { id: "expenses", icon: "wallet", label: L("Expenses", "הוצאות", "المصاريف", "Gastos"), description: L("Fuel, entry fees, shared food", "דלק, כניסות, אוכל משותף", "وقود ورسوم دخول وطعام مشترك", "Gasolina, entradas, comida compartida"), action: { kind: "page", page: "expenses" } },
        { id: "documents", icon: "ticket", label: L("Documents", "מסמכים", "المستندات", "Documentos"), action: { kind: "page", page: "documents" } },
        { id: "invites", icon: "userPlus", label: L("Invite people", "הזמנת אנשים", "دعوة أشخاص", "Invitar"), action: { kind: "page", page: "invites" }, visibleTo: "organizers" },
        { id: "members", icon: "users", label: L("Members", "חברים", "الأعضاء", "Miembros"), action: { kind: "page", page: "members" }, visibleTo: "organizers" },
      ],
    },
  ],
};

export const STARTER_TEMPLATES: { name: string; spec: LayoutSpec }[] = [
  { name: "Kids trip", spec: KIDS_TRIP_TEMPLATE },
  { name: ISRAEL_TRAIL_TEMPLATE_NAME, spec: ISRAEL_TRAIL_TEMPLATE },
  { name: "Hiking progress (simple)", spec: HIKING_PROGRESS_TEMPLATE },
];
