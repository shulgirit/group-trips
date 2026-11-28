import { LAYOUT_SCHEMA_VERSION, type Label, type LayoutSpec } from "./types";

/** Generic starter templates (route templates are server-side, packages/backend/convex/routePacks/templates.ts). */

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
