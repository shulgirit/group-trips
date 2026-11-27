import { BLOCKS, isBlockType } from "./blocks";
import { computeMinClientVersion, featureOn, resolveTabs, screenBlockOf } from "./resolve";
import { BLOCK_CONFIGS, LayoutSpecSchema } from "./spec";
import { type BlockType, type LayoutAction, LAYOUT_SCHEMA_VERSION, type LayoutSpec } from "./types";

/**
 * Strict validation for saving / publishing (server) and the admin editor's inline errors.
 * Knows exactly the block types this codebase renders (BLOCKS); anything else is rejected.
 */

export interface LayoutIssue {
  /** "tabs.2.label", "screens.games.blocks.quiz1.config.questions.0.correct" */
  path: string;
  message: string;
}

export type LayoutValidation =
  | { ok: true; spec: LayoutSpec; warnings: LayoutIssue[] }
  | { ok: false; issues: LayoutIssue[]; warnings: LayoutIssue[] };

/** Keep a stored spec well under Convex's 1 MiB document limit. */
export const MAX_SPEC_BYTES = 400_000;

const joinPath = (parts: readonly PropertyKey[]) => parts.map(String).join(".");

export function validateLayout(raw: unknown): LayoutValidation {
  const issues: LayoutIssue[] = [];
  const warnings: LayoutIssue[] = [];
  if (typeof raw !== "object" || raw === null) return { ok: false, issues: [{ path: "", message: "spec must be an object" }], warnings };

  let size = 0;
  try {
    size = JSON.stringify(raw).length;
  } catch {
    return { ok: false, issues: [{ path: "", message: "spec is not JSON" }], warnings };
  }
  if (size > MAX_SPEC_BYTES) issues.push({ path: "", message: `spec is too large (${Math.round(size / 1000)} KB; max ${MAX_SPEC_BYTES / 1000} KB)` });

  // minClientVersion is derived, never trusted from input
  const input = { ...(raw as Record<string, unknown>), schemaVersion: (raw as Record<string, unknown>).schemaVersion ?? LAYOUT_SCHEMA_VERSION, minClientVersion: 1 };
  const parsed = LayoutSpecSchema.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) issues.push({ path: joinPath(issue.path), message: issue.message });
    return { ok: false, issues, warnings };
  }
  const spec = parsed.data as LayoutSpec;

  // Unique ids
  const dup = (kind: string, ids: string[], path: string) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) issues.push({ path, message: `duplicate ${kind} id "${id}"` });
      seen.add(id);
    }
  };
  dup("tab", spec.tabs.map((tab) => tab.id), "tabs");
  dup("screen", spec.screens.map((screen) => screen.id), "screens");
  // Block ids key the progress people save, so they are unique across the whole layout
  dup("block", spec.screens.flatMap((screen) => screen.blocks.map((block) => block.id)), "screens");
  dup("More section", (spec.moreMenu ?? []).map((section) => section.id), "moreMenu");
  dup("More row", (spec.moreMenu ?? []).flatMap((section) => section.rows.map((row) => row.id)), "moreMenu");

  const screenIds = new Set(spec.screens.map((screen) => screen.id));
  const blocksById = new Map(spec.screens.flatMap((screen) => screen.blocks.map((block) => [block.id, block] as const)));
  const checkAction = (action: LayoutAction | undefined, path: string) => {
    if (action?.kind === "screen" && !screenIds.has(action.screen)) issues.push({ path, message: `opens unknown screen "${action.screen}"` });
  };

  // Blocks
  const seenScreenBlocks = new Map<string, string>();
  spec.screens.forEach((screen, screenIndex) => {
    screen.blocks.forEach((block, blockIndex) => {
      const path = `screens.${screenIndex}.blocks.${blockIndex}`;
      if (!isBlockType(block.type)) {
        issues.push({ path: `${path}.type`, message: `unknown block type "${block.type}"` });
        return;
      }
      const meta = BLOCKS[block.type];
      const config = BLOCK_CONFIGS[block.type as BlockType].safeParse(block.config ?? {});
      if (!config.success) {
        for (const issue of config.error.issues) issues.push({ path: joinPath([...path.split("."), "config", ...issue.path]), message: issue.message });
        return;
      }
      if (block.config !== undefined) block.config = config.data as Record<string, unknown>;
      if (meta.fullScreen && screen.blocks.length !== 1) issues.push({ path, message: `"${meta.name}" fills its screen: it must be the only block on its screen` });
      if (meta.kind === "screen") {
        if (screen.blocks.length !== 1) issues.push({ path, message: `"${meta.name}" is a whole screen: it must be the only block on its screen` });
        const other = seenScreenBlocks.get(block.type);
        if (other) issues.push({ path, message: `"${meta.name}" already appears on screen "${other}"` });
        seenScreenBlocks.set(block.type, screen.id);
      }
      if (meta.feature && !featureOn(spec, meta.feature)) warnings.push({ path, message: `the "${meta.feature}" feature is off, so this block is hidden` });

      const c = config.data as Record<string, unknown>;
      if (block.type === "quiz") {
        (c.questions as { options: unknown[]; correct: number }[]).forEach((question, index) => {
          if (question.correct >= question.options.length) issues.push({ path: `${path}.config.questions.${index}.correct`, message: "correct answer is not one of the options" });
        });
        dup("question", (c.questions as { id: string }[]).map((question) => question.id), `${path}.config.questions`);
      }
      if (block.type === "bingo") {
        const size = c.size as number;
        if ((c.cells as unknown[]).length !== size * size) issues.push({ path: `${path}.config.cells`, message: `a ${size}×${size} bingo needs exactly ${size * size} cells` });
        dup("cell", (c.cells as { id: string }[]).map((cell) => cell.id), `${path}.config.cells`);
      }
      if (block.type === "checklist") dup("item", (c.items as { id: string }[]).map((item) => item.id), `${path}.config.items`);
      if (block.type === "progressMap") dup("region", (c.regions as { id: string }[]).map((region) => region.id), `${path}.config.regions`);
      if (block.type === "cardList") {
        (c.items as { action?: LayoutAction }[]).forEach((item, index) => checkAction(item.action, `${path}.config.items.${index}.action`));
        dup("card", (c.items as { id: string }[]).map((item) => item.id), `${path}.config.items`);
      }
      if (block.type === "trailProgress" && c.more) checkAction({ kind: "screen", screen: (c.more as { screen: string }).screen }, `${path}.config.more.screen`);
      if (block.type === "button") checkAction(c.action as LayoutAction, `${path}.config.action`);
      if (block.type === "buttonRow") (c.buttons as { action: LayoutAction }[]).forEach((button, index) => checkAction(button.action, `${path}.config.buttons.${index}.action`));
      if (block.type === "leaderboard") {
        (c.sources as string[]).forEach((source, index) => {
          const target = blocksById.get(source);
          if (!target || (target.type !== "quiz" && target.type !== "bingo")) issues.push({ path: `${path}.config.sources.${index}`, message: `"${source}" is not a quiz or bingo block in this layout` });
        });
      }
    });
  });

  // Tabs
  spec.tabs.forEach((tab, index) => {
    if (!screenIds.has(tab.screen)) issues.push({ path: `tabs.${index}.screen`, message: `unknown screen "${tab.screen}"` });
  });
  const screens = new Map(spec.screens.map((screen) => [screen.id, screen]));
  const moreTabs = spec.tabs.map((tab, index) => ({ tab, index })).filter(({ tab }) => screenBlockOf(screens.get(tab.screen)) === "more");
  if (moreTabs.length !== 1) issues.push({ path: "tabs", message: "the layout needs exactly one More tab (Settings and My trips live there)" });
  else {
    if (moreTabs[0].index === 0) issues.push({ path: "tabs.0", message: "More can't be the first tab" });
    if ((moreTabs[0].tab.visibleTo ?? "all") !== "all") issues.push({ path: `tabs.${moreTabs[0].index}.visibleTo`, message: "the More tab must be visible to everyone" });
  }
  spec.tabs.forEach((tab, index) => {
    const screen = screens.get(tab.screen);
    const builtin = screenBlockOf(screen);
    if (!builtin && !tab.label) issues.push({ path: `tabs.${index}.label`, message: "a custom tab needs a label" });
    if (screen && !builtin && screen.blocks.some((block) => isBlockType(block.type) && BLOCKS[block.type].kind === "screen"))
      issues.push({ path: `tabs.${index}`, message: "a tab's screen mixes a whole-screen block with others" });
  });
  // An organizer sees the most tabs; every one must get a route slot
  if (!issues.length) {
    for (const role of ["owner", "kid"] as const) {
      const visible = spec.tabs.filter((tab) => (role === "kid" ? tab.visibleTo !== "organizers" && tab.visibleTo !== "adults" : tab.visibleTo !== "kids"));
      if (resolveTabs(spec, role).length < Math.min(visible.length, 5)) issues.push({ path: "tabs", message: "too many custom tabs to fit the app's tab slots" });
    }
  }

  // More menu
  (spec.moreMenu ?? []).forEach((section, sectionIndex) =>
    section.rows.forEach((row, rowIndex) => checkAction(row.action, `moreMenu.${sectionIndex}.rows.${rowIndex}.action`))
  );

  if (issues.length) return { ok: false, issues, warnings };
  return { ok: true, spec: { ...spec, minClientVersion: computeMinClientVersion(spec) }, warnings };
}
