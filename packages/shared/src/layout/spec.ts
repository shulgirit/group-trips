import { z } from "zod";
import { LAYOUT_ICON_NAMES, type LayoutIconName } from "./icons";

/**
 * Trip Layouts — the server-driven description of one trip's app: its tabs, the screens behind them (lists of
 * blocks), the More menu, theme and feature switches. Stored as JSON in Convex (layoutVersions.spec), validated here
 * on every save, rendered natively by apps/mobile (src/components/blocks) and previewed by the admin editor.
 *
 * Every key is plain ASCII and every free-text keyed thing is an array of {id,…} (Convex field-name rule).
 * Labels are per-language objects {he,en,ar,es}; a missing language falls back to English.
 */

/** Bump when the shape of a spec changes incompatibly (old renderers then ignore the layout). */
export const LAYOUT_SCHEMA_VERSION = 1;

/**
 * What this JS bundle can render. A block type has a `since` (blocks.ts); a spec's minClientVersion is the highest
 * `since` it uses. Raised by an OTA that adds block types; never needs a store build (renderers are pure JS).
 */
export const LAYOUT_RENDERER_VERSION = 1;

export const LAYOUT_LOCALES = ["he", "en", "ar", "es"] as const;
export type LayoutLocale = (typeof LAYOUT_LOCALES)[number];

export const VISIBILITY = ["all", "adults", "organizers", "kids"] as const;
export type Visibility = (typeof VISIBILITY)[number];

export const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/;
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
export type Label = { he?: string; en?: string; ar?: string; es?: string };

const IconSchema = z.enum(LAYOUT_ICON_NAMES as [LayoutIconName, ...LayoutIconName[]]);
const HttpsUrl = z.string().max(2000).regex(/^https:\/\/\S+$/, "url: must start with https://");
const Phone = z.string().regex(/^\+?[0-9][0-9 -]{4,20}$/, "phone: digits, optional leading +");
const VisibilitySchema = z.enum(VISIBILITY);

/** Existing app pages a button or More row can open (pushed over the tabs). */
export const BUILTIN_PAGES = ["guide", "schedule", "places", "polls", "expenses", "documents", "families", "invites", "members", "settings", "myTrips", "account"] as const;
export type BuiltinPage = (typeof BUILTIN_PAGES)[number];

export const ActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("screen"), screen: Id }).strict(),
  z.object({ kind: z.literal("page"), page: z.enum(BUILTIN_PAGES) }).strict(),
  z.object({ kind: z.literal("url"), url: HttpsUrl }).strict(),
  z.object({ kind: z.literal("call"), phone: Phone }).strict(),
  z.object({ kind: z.literal("whatsapp"), phone: Phone, text: text(500).optional() }).strict(),
]);
export type LayoutAction = z.infer<typeof ActionSchema>;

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
export type Geometry = z.infer<typeof GeometrySchema>;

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
} as const;

export type BlockType = keyof typeof BLOCK_CONFIGS;
export type BlockConfig<T extends BlockType> = z.infer<(typeof BLOCK_CONFIGS)[T]>;

/** A block on a screen. `config` is checked against BLOCK_CONFIGS[type] (validate.ts). */
export const BlockShape = z
  .object({ id: Id, type: z.string().max(40), visibleTo: VisibilitySchema.optional(), config: z.record(z.string(), z.unknown()).optional() })
  .strict();
export type LayoutBlock<T extends BlockType = BlockType> = { id: string; type: T; visibleTo?: Visibility; config?: BlockConfig<T> };
/** What a client reads: any type string (an older client may meet a type it doesn't know and skips it). */
export type AnyBlock = { id: string; type: string; visibleTo?: Visibility; config?: Record<string, unknown> };

export const ScreenSchema = z.object({ id: Id, title: LabelSchema.optional(), blocks: z.array(BlockShape).max(40) }).strict();
/** `label` absent on a built-in tab = the app's own localized name (Now, Schedule…). */
export const TabSchema = z.object({ id: Id, label: LabelSchema.optional(), icon: IconSchema, screen: Id, visibleTo: VisibilitySchema.optional() }).strict();
export const MoreRowSchema = z
  .object({ id: Id, label: LabelSchema, description: LabelSchema.optional(), icon: IconSchema, action: ActionSchema, visibleTo: VisibilitySchema.optional() })
  .strict();
export const MoreSectionSchema = z.object({ id: Id, title: LabelSchema.optional(), rows: z.array(MoreRowSchema).max(20) }).strict();

export const FEATURES = ["guide", "expenses", "polls", "documents", "families", "liveLocation"] as const;
export type Feature = (typeof FEATURES)[number];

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

export type LayoutTab = z.infer<typeof TabSchema>;
export type LayoutScreenSpec = { id: string; title?: Label; blocks: AnyBlock[] };
export type MoreRow = z.infer<typeof MoreRowSchema>;
export type MoreSection = { id: string; title?: Label; rows: MoreRow[] };
export interface LayoutSpec {
  schemaVersion: number;
  minClientVersion: number;
  theme?: { accent?: string; cover?: string };
  features?: Partial<Record<Feature, boolean>>;
  tabs: LayoutTab[];
  screens: LayoutScreenSpec[];
  moreMenu?: MoreSection[] | null;
}
