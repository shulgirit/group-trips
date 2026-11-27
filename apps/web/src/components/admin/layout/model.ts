import { type AnyBlock, BLOCKS, type BlockType, type LayoutIssue, type LayoutSpec, type ScreenBlock } from "@together/shared/layout/index";

/** What the editor has selected (the inspector edits it, the preview shows its screen). */
export type Selection =
  | { kind: "settings" }
  | { kind: "tab"; index: number }
  | { kind: "screen"; screenId: string }
  | { kind: "block"; screenId: string; blockId: string }
  | { kind: "moreSection"; section: number }
  | { kind: "moreRow"; section: number; row: number };

/** JSON with sorted keys: what "changed?" compares (the server may return keys in another order). */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.keys(inner as Record<string, unknown>).sort().map((key) => [key, (inner as Record<string, unknown>)[key]]))
      : inner
  );
}

export const cloneSpec = (spec: LayoutSpec): LayoutSpec => JSON.parse(JSON.stringify(spec)) as LayoutSpec;

/** A fresh id not used anywhere in the spec ("quiz", "quiz-2"…). */
export function freshId(spec: LayoutSpec, base: string): string {
  const used = new Set<string>([
    ...spec.tabs.map((tab) => tab.id),
    ...spec.screens.map((screen) => screen.id),
    ...spec.screens.flatMap((screen) => screen.blocks.map((block) => block.id)),
    ...(spec.moreMenu ?? []).flatMap((section) => [section.id, ...section.rows.map((row) => row.id)]),
  ]);
  const clean = base.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "item";
  if (!used.has(clean)) return clean;
  for (let n = 2; ; n++) if (!used.has(`${clean}-${n}`)) return `${clean}-${n}`;
}

/** A fresh id among a block's own sub-items ("q3", "item-4"). */
export function freshIdIn(used: string[], base: string): string {
  const taken = new Set(used);
  const sep = base.length <= 2 ? "" : "-";
  for (let n = used.length + 1; ; n++) if (!taken.has(`${base}${sep}${n}`)) return `${base}${sep}${n}`;
}

export const moveItem =<T>(list: T[], from: number, to: number): T[] => {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

/** A new block with a config that already validates (so autosave keeps working while you fill it in). */
export function newBlock(spec: LayoutSpec, type: BlockType): AnyBlock {
  const id = freshId(spec, type === "richText" ? "text" : type);
  const firstSource = spec.screens.flatMap((screen) => screen.blocks).find((block) => block.type === "quiz" || block.type === "bingo")?.id;
  const configs: Partial<Record<BlockType, Record<string, unknown>>> = {
    hero: { title: { en: "Title" }, useTripCover: true },
    richText: { body: { en: "Write something…" } },
    image: { url: "https://picsum.photos/seed/together/1200/800" },
    button: { label: { en: "Open" }, action: { kind: "page", page: "schedule" } },
    buttonRow: {
      buttons: [
        { label: { en: "Schedule" }, icon: "calendar", action: { kind: "page", page: "schedule" } },
        { label: { en: "Places" }, icon: "pin", action: { kind: "page", page: "places" } },
      ],
    },
    cardList: { items: [{ id: "card-1", title: { en: "Card" }, icon: "star" }] },
    countdown: { title: { en: "Until we leave" }, target: "tripStart" },
    checklist: { scope: "user", items: [{ id: "item-1", label: { en: "First item" } }] },
    progressMap: {
      scope: "trip",
      regions: [
        { id: "part-1", label: { en: "Part 1" }, geometry: { type: "LineString", coordinates: [[34.78, 32.08], [35.0, 31.9]] } },
        { id: "part-2", label: { en: "Part 2" }, geometry: { type: "LineString", coordinates: [[35.0, 31.9], [35.21, 31.77]] } },
      ],
    },
    quiz: { scope: "user", questions: [{ id: "q1", prompt: { en: "Question?" }, options: [{ en: "Yes" }, { en: "No" }], correct: 0, points: 10 }] },
    bingo: { size: 3, scope: "user", pointsPerCell: 10, cells: Array.from({ length: 9 }, (_, index) => ({ id: `c${index + 1}`, label: { en: `Cell ${index + 1}` } })) },
    leaderboard: { sources: [firstSource ?? "quiz"], groupBy: "user" },
    embed: { title: { en: "Website" }, url: "https://togethergroup.app" },
  };
  const config = configs[type];
  return config ? { id, type, config } : { id, type };
}

/** Block types offered in a content screen's palette (whole-screen built-ins become tabs instead). */
export const PALETTE: BlockType[] = (Object.keys(BLOCKS) as BlockType[]).filter((type) => BLOCKS[type].kind !== "screen");
export const SCREEN_BUILTINS: ScreenBlock[] = ["now", "guide", "schedule", "places", "map"];

/** The issue path prefix of a selection (to show its errors next to it). */
export function pathOf(spec: LayoutSpec, selection: Selection): string | null {
  switch (selection.kind) {
    case "tab":
      return `tabs.${selection.index}`;
    case "screen": {
      const index = spec.screens.findIndex((screen) => screen.id === selection.screenId);
      return index < 0 ? null : `screens.${index}`;
    }
    case "block": {
      const screenIndex = spec.screens.findIndex((screen) => screen.id === selection.screenId);
      const blockIndex = spec.screens[screenIndex]?.blocks.findIndex((block) => block.id === selection.blockId) ?? -1;
      return screenIndex < 0 || blockIndex < 0 ? null : `screens.${screenIndex}.blocks.${blockIndex}`;
    }
    case "moreSection":
      return `moreMenu.${selection.section}`;
    case "moreRow":
      return `moreMenu.${selection.section}.rows.${selection.row}`;
    default:
      return null;
  }
}

export function issuesUnder(issues: LayoutIssue[], prefix: string | null): LayoutIssue[] {
  if (prefix === null) return [];
  return issues.filter((issue) => issue.path === prefix || issue.path.startsWith(`${prefix}.`));
}
