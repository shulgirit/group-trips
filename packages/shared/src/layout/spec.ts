import { z } from "zod";
import { LAYOUT_ICON_NAMES, type LayoutIconName } from "./icons";
import { BUILTIN_PAGES, ID_PATTERN, LAYOUT_LOCALES, LAYOUT_SCHEMA_VERSION, VISIBILITY } from "./types";

/**
 * Trip Layouts — the zod schemas a spec must satisfy (types and constants: types.ts). Stored as JSON in Convex
 * (layoutVersions.spec), validated on every save (validate.ts), rendered natively by apps/mobile
 * (src/components/blocks) and previewed by the admin editor.
 */

const Id = z.string().regex(ID_PATTERN, "id: lowercase letters, digits, - and _ (max 40)");

const text = (max: number) => z.string().max(max);
/** A short label in up to four languages; at least one must be filled. */
export const LabelSchema = z
  .object({ he: text(120).optional(), en: text(120).optional(), ar: text(120).optional(), es: text(120).optional() })
  .strict()
  .refine((label) => LAYOUT_LOCALES.some((locale) => label[locale]?.trim()), "label: fill at least one language");
/** Longer copy (rich text, motivation lines). */
export const LongTextSchema = z
  .object({ he: text(5000).optional(), en: text(5000).optional(), ar: text(5000).optional(), es: text(5000).optional() })
  .strict()
  .refine((label) => LAYOUT_LOCALES.some((locale) => label[locale]?.trim()), "text: fill at least one language");

const IconSchema = z.enum(LAYOUT_ICON_NAMES as [LayoutIconName, ...LayoutIconName[]]);
const HttpsUrl = z.string().max(2000).regex(/^https:\/\/\S+$/, "url: must start with https://");
const Phone = z.string().regex(/^\+?[0-9][0-9 -]{4,20}$/, "phone: digits, optional leading +");
const VisibilitySchema = z.enum(VISIBILITY);

export const ActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("screen"), screen: Id }).strict(),
  z.object({ kind: z.literal("page"), page: z.enum(BUILTIN_PAGES) }).strict(),
  z.object({ kind: z.literal("url"), url: HttpsUrl }).strict(),
  z.object({ kind: z.literal("call"), phone: Phone }).strict(),
  z.object({ kind: z.literal("whatsapp"), phone: Phone, text: text(500).optional() }).strict(),
]);

/** Who ticks shared progress: organizers only, any adult, or everyone incl. kids. */
const Editors = z.enum(["organizers", "adults", "everyone"]);
const Scope = z.enum(["trip", "family", "user"]);
const ScoreScope = z.enum(["user", "family"]);

const Position = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
export const GeometrySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("LineString"), coordinates: z.array(Position).min(2).max(2000) }).strict(),
  z.object({ type: z.literal("Polygon"), coordinates: z.array(z.array(Position).min(4).max(2000)).min(1).max(5) }).strict(),
  z.object({ type: z.literal("Point"), coordinates: Position }).strict(),
]);

/** Per block type: the shape of `config`. Built-in screens take no config. */
const Empty = z.object({}).strict();
export const BLOCK_CONFIGS = {
  // Built-in screens (whole existing screens; must be the only block of their screen)
  now: Empty,
  guide: Empty,
  schedule: Empty,
  places: Empty,
  map: Empty,
  more: Empty,
  // Built-in pages (an entry card that opens the existing page)
  polls: Empty,
  expenses: Empty,
  documents: Empty,
  members: Empty,
  families: Empty,
  // Content
  hero: z
    .object({ title: LabelSchema, subtitle: LabelSchema.optional(), image: HttpsUrl.optional(), useTripCover: z.boolean().optional(), height: z.number().min(120).max(480).optional() })
    .strict(),
  richText: z.object({ title: LabelSchema.optional(), body: LongTextSchema }).strict(),
  image: z.object({ url: HttpsUrl, caption: LabelSchema.optional(), aspect: z.number().min(0.4).max(3).optional() }).strict(),
  button: z.object({ label: LabelSchema, icon: IconSchema.optional(), tone: z.enum(["primary", "brass", "soft"]).optional(), action: ActionSchema }).strict(),
  buttonRow: z.object({ buttons: z.array(z.object({ label: LabelSchema, icon: IconSchema.optional(), action: ActionSchema }).strict()).min(1).max(4) }).strict(),
  cardList: z
    .object({
      title: LabelSchema.optional(),
      items: z
        .array(
          z
            .object({ id: Id, title: LabelSchema, subtitle: LabelSchema.optional(), image: HttpsUrl.optional(), icon: IconSchema.optional(), action: ActionSchema.optional() })
            .strict()
        )
        .min(1)
        .max(30),
    })
    .strict(),
  countdown: z
    .object({
      title: LabelSchema.optional(),
      /** "tripStart" or an ISO date / date-time */
      target: z.union([z.literal("tripStart"), z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/, "target: tripStart or YYYY-MM-DD[THH:MM]")]),
      doneText: LabelSchema.optional(),
    })
    .strict(),
  checklist: z
    .object({
      title: LabelSchema.optional(),
      items: z.array(z.object({ id: Id, label: LabelSchema }).strict()).min(1).max(60),
      scope: Scope,
      editors: Editors.optional(),
    })
    .strict(),
  progressMap: z
    .object({
      title: LabelSchema.optional(),
      regions: z.array(z.object({ id: Id, label: LabelSchema, geometry: GeometrySchema }).strict()).min(1).max(80),
      scope: Scope,
      editors: Editors.optional(),
      badges: z.array(z.object({ percent: z.number().int().min(1).max(100), label: LabelSchema }).strict()).max(10).optional(),
      motivation: LabelSchema.optional(),
    })
    .strict(),
  quiz: z
    .object({
      title: LabelSchema.optional(),
      questions: z
        .array(
          z
            .object({
              id: Id,
              prompt: LabelSchema,
              options: z.array(LabelSchema).min(2).max(6),
              correct: z.number().int().min(0).max(5),
              points: z.number().int().min(0).max(100).optional(),
            })
            .strict()
        )
        .min(1)
        .max(50),
      scope: ScoreScope,
    })
    .strict(),
  bingo: z
    .object({
      title: LabelSchema.optional(),
      size: z.union([z.literal(3), z.literal(4), z.literal(5)]),
      cells: z.array(z.object({ id: Id, label: LabelSchema }).strict()).min(1).max(25),
      photo: z.boolean().optional(),
      scope: ScoreScope,
      pointsPerCell: z.number().int().min(0).max(100).optional(),
    })
    .strict(),
  leaderboard: z
    .object({ title: LabelSchema.optional(), sources: z.array(Id).min(1).max(10), groupBy: ScoreScope, limit: z.number().int().min(3).max(50).optional() })
    .strict(),
  embed: z.object({ title: LabelSchema, description: LabelSchema.optional(), url: HttpsUrl, image: HttpsUrl.optional() }).strict(),
  // Route expedition: the data lives in the trip's trail tables, so the configs are only presentation
  trailMap: z.object({ title: LabelSchema.optional() }).strict(),
  trailProgress: z
    .object({
      title: LabelSchema.optional(),
      /** Bars per region */
      regions: z.boolean().optional(),
      /** Family leaderboard (km, segments) */
      leaderboard: z.boolean().optional(),
      badges: z.boolean().optional(),
      /** A button under the summary that opens another screen (e.g. the full progress page) */
      more: z.object({ label: LabelSchema, screen: Id }).strict().optional(),
    })
    .strict(),
  trailOutings: z.object({ title: LabelSchema.optional() }).strict(),
  trailNext: z.object({ title: LabelSchema.optional() }).strict(),
  trailPhotos: z.object({ title: LabelSchema.optional(), limit: z.number().int().min(3).max(30).optional() }).strict(),
  // Gallery (renderer 3): every photo of the trip by day / place; the photos live in tripPhotos (+ trail photos)
  gallery: z.object({ title: LabelSchema.optional(), uploaders: z.enum(["everyone", "organizers"]).optional() }).strict(),
} as const;

/** A block on a screen. `config` is checked against BLOCK_CONFIGS[type] (validate.ts). */
export const BlockShape = z
  .object({ id: Id, type: z.string().max(40), visibleTo: VisibilitySchema.optional(), config: z.record(z.string(), z.unknown()).optional() })
  .strict();

export const ScreenSchema = z.object({ id: Id, title: LabelSchema.optional(), blocks: z.array(BlockShape).max(40) }).strict();
/** `label` absent on a built-in tab = the app's own localized name (Now, Schedule…). */
export const TabSchema = z.object({ id: Id, label: LabelSchema.optional(), icon: IconSchema, screen: Id, visibleTo: VisibilitySchema.optional() }).strict();
export const MoreRowSchema = z
  .object({ id: Id, label: LabelSchema, description: LabelSchema.optional(), icon: IconSchema, action: ActionSchema, visibleTo: VisibilitySchema.optional() })
  .strict();
export const MoreSectionSchema = z.object({ id: Id, title: LabelSchema.optional(), rows: z.array(MoreRowSchema).max(20) }).strict();

export const LayoutSpecSchema = z
  .object({
    schemaVersion: z.literal(LAYOUT_SCHEMA_VERSION),
    /** Lowest renderer that knows every block type used (computed on save) */
    minClientVersion: z.number().int().min(1),
    theme: z
      .object({ accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "accent: #rrggbb").optional(), cover: HttpsUrl.optional() })
      .strict()
      .optional(),
    features: z.object({ guide: z.boolean(), expenses: z.boolean(), polls: z.boolean(), documents: z.boolean(), families: z.boolean(), liveLocation: z.boolean() }).partial().strict().optional(),
    tabs: z.array(TabSchema).min(2).max(5),
    screens: z.array(ScreenSchema).min(1).max(30),
    /** null / absent = the app's default More rows */
    moreMenu: z.array(MoreSectionSchema).max(8).nullable().optional(),
  })
  .strict();
