import type { LayoutIconName } from "./icons";
import type { BlockType, BuiltinPage, Feature } from "./types";

/**
 * What every block type is, for the validator, the renderers and the admin palette.
 * - screen: a whole existing app screen (Now, Guide…); must be the only block on its screen
 * - page: an existing pushed page (Polls, Expenses…); shown as an entry card that opens it
 * - content: a layout-native block
 * `since` = the renderer version that first knew the type (spec.ts LAYOUT_RENDERER_VERSION).
 */
export interface BlockMeta {
  since: number;
  kind: "screen" | "page" | "content";
  /** Hidden when the trip turns this feature off */
  feature?: Feature;
  /** Stores per-trip progress in tripBlockData */
  data?: "toggle" | "quiz" | "none";
  /** The existing page a `page` block opens */
  page?: BuiltinPage;
  icon: LayoutIconName;
  /** English name in the admin palette */
  name: string;
}

export const BLOCKS: Record<BlockType, BlockMeta> = {
  now: { since: 1, kind: "screen", icon: "sun", name: "Now (home)" },
  guide: { since: 1, kind: "screen", feature: "guide", icon: "sparkles", name: "AI guide" },
  schedule: { since: 1, kind: "screen", icon: "calendar", name: "Schedule" },
  places: { since: 1, kind: "screen", icon: "pin", name: "Places (list)" },
  map: { since: 1, kind: "screen", icon: "map", name: "Places (map)" },
  more: { since: 1, kind: "screen", icon: "more", name: "More menu" },
  polls: { since: 1, kind: "page", feature: "polls", page: "polls", icon: "vote", name: "Polls" },
  expenses: { since: 1, kind: "page", feature: "expenses", page: "expenses", icon: "wallet", name: "Expenses" },
  documents: { since: 1, kind: "page", feature: "documents", page: "documents", icon: "ticket", name: "Documents" },
  members: { since: 1, kind: "page", page: "members", icon: "users", name: "Members (organizers)" },
  families: { since: 1, kind: "page", feature: "families", page: "families", icon: "users", name: "Families" },
  hero: { since: 1, kind: "content", icon: "star", name: "Hero" },
  richText: { since: 1, kind: "content", icon: "book", name: "Text" },
  image: { since: 1, kind: "content", icon: "camera", name: "Image" },
  button: { since: 1, kind: "content", icon: "link", name: "Button" },
  buttonRow: { since: 1, kind: "content", icon: "grid", name: "Button row" },
  cardList: { since: 1, kind: "content", icon: "grid", name: "Card list" },
  countdown: { since: 1, kind: "content", icon: "clock", name: "Countdown" },
  checklist: { since: 1, kind: "content", data: "toggle", icon: "checklist", name: "Checklist" },
  progressMap: { since: 1, kind: "content", data: "toggle", icon: "hiking", name: "Progress map" },
  quiz: { since: 1, kind: "content", data: "quiz", icon: "puzzle", name: "Quiz" },
  bingo: { since: 1, kind: "content", data: "toggle", icon: "grid", name: "Bingo" },
  leaderboard: { since: 1, kind: "content", icon: "trophy", name: "Leaderboard" },
  embed: { since: 1, kind: "content", icon: "link", name: "Web link" },
};

export const BLOCK_TYPES = Object.keys(BLOCKS) as BlockType[];
export const isBlockType = (type: unknown): type is BlockType => typeof type === "string" && Object.prototype.hasOwnProperty.call(BLOCKS, type);

/** The fixed route of each whole-screen block when it sits on a tab (apps/mobile/src/app/t/[tripId]/(tabs)). */
export const SCREEN_ROUTES = { now: "index", guide: "guide", schedule: "schedule", places: "places", more: "more" } as const;
export type ScreenBlock = "now" | "guide" | "schedule" | "places" | "map" | "more";
