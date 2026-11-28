import type { z } from "zod";
import type { ActionSchema, BLOCK_CONFIGS, GeometrySchema, MoreRowSchema, TabSchema } from "./spec";

/**
 * Trip Layouts — constants and types with no runtime dependency (the app bundle imports these without zod; the
 * zod schemas that validate a spec live in spec.ts and run on the server and in the admin editor).
 *
 * A layout is the server-driven description of one trip's app: its tabs, the screens behind them (lists of blocks),
 * the More menu, theme and feature switches. Every key is plain ASCII and every free-text keyed thing is an array of
 * {id,…} (Convex field-name rule). Labels are per-language objects {he,en,ar,es}; a missing language falls back to
 * English.
 */

/** Bump when the shape of a spec changes incompatibly (old renderers then ignore the layout). */
export const LAYOUT_SCHEMA_VERSION = 1;

/**
 * What this JS bundle can render. A block type has a `since` (blocks.ts); a spec's minClientVersion is the highest
 * `since` it uses. Raised by an OTA that adds block types; never needs a store build (renderers are pure JS).
 */
export const LAYOUT_RENDERER_VERSION = 3;

export const LAYOUT_LOCALES = ["he", "en", "ar", "es"] as const;
export type LayoutLocale = (typeof LAYOUT_LOCALES)[number];

export const VISIBILITY = ["all", "adults", "organizers", "kids"] as const;
export type Visibility = (typeof VISIBILITY)[number];

export const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/;

export type Label = { he?: string; en?: string; ar?: string; es?: string };

/** Existing app pages a button or More row can open (pushed over the tabs). */
export const BUILTIN_PAGES = ["guide", "schedule", "places", "polls", "expenses", "documents", "families", "invites", "members", "settings", "myTrips", "account"] as const;
export type BuiltinPage = (typeof BUILTIN_PAGES)[number];

export const FEATURES = ["guide", "expenses", "polls", "documents", "families", "liveLocation"] as const;
export type Feature = (typeof FEATURES)[number];

export type LayoutAction = z.infer<typeof ActionSchema>;
export type Geometry = z.infer<typeof GeometrySchema>;
export type BlockType = keyof typeof BLOCK_CONFIGS;
export type BlockConfig<T extends BlockType> = z.infer<(typeof BLOCK_CONFIGS)[T]>;
export type LayoutBlock<T extends BlockType = BlockType> = { id: string; type: T; visibleTo?: Visibility; config?: BlockConfig<T> };
/** What a client reads: any type string (an older client may meet a type it doesn't know and skips it). */
export type AnyBlock = { id: string; type: string; visibleTo?: Visibility; config?: Record<string, unknown> };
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
