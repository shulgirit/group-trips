import { labelText } from "./resolve";
import type { LayoutSpec } from "./types";

/** A short human list of what changed between two specs (admin History). */
export function diffSummary(before: LayoutSpec | null, after: LayoutSpec | null): string[] {
  if (!before && !after) return [];
  if (!before) return ["first version"];
  if (!after) return ["back to the default app"];
  const out: string[] = [];
  const name = (tab: LayoutSpec["tabs"][number]) => labelText(tab.label, "en") || tab.id;

  const beforeTabs = new Map(before.tabs.map((tab) => [tab.id, tab]));
  const afterTabs = new Map(after.tabs.map((tab) => [tab.id, tab]));
  for (const tab of after.tabs) if (!beforeTabs.has(tab.id)) out.push(`tab added: ${name(tab)}`);
  for (const tab of before.tabs) if (!afterTabs.has(tab.id)) out.push(`tab removed: ${name(tab)}`);
  for (const tab of after.tabs) {
    const old = beforeTabs.get(tab.id);
    if (old && JSON.stringify(old) !== JSON.stringify(tab)) out.push(`tab changed: ${name(tab)}`);
  }
  const order = (spec: LayoutSpec) => spec.tabs.map((tab) => tab.id).filter((id) => beforeTabs.has(id) && afterTabs.has(id)).join();
  if (order(before) !== order(after)) out.push("tabs reordered");

  const blocks = (spec: LayoutSpec) => new Map(spec.screens.flatMap((screen) => screen.blocks.map((block) => [block.id, { screen: screen.id, block }] as const)));
  const beforeBlocks = blocks(before);
  const afterBlocks = blocks(after);
  for (const [id, { screen, block }] of afterBlocks) {
    const old = beforeBlocks.get(id);
    if (!old) out.push(`block added: ${block.type} "${id}" on ${screen}`);
    else if (JSON.stringify(old.block) !== JSON.stringify(block)) out.push(`block edited: ${block.type} "${id}"`);
    else if (old.screen !== screen) out.push(`block moved: "${id}" to ${screen}`);
  }
  for (const [id, { block }] of beforeBlocks) if (!afterBlocks.has(id)) out.push(`block removed: ${block.type} "${id}"`);
  for (const screen of after.screens) {
    const old = before.screens.find((candidate) => candidate.id === screen.id);
    if (old && old.blocks.map((block) => block.id).join() !== screen.blocks.map((block) => block.id).join() && old.blocks.length === screen.blocks.length)
      out.push(`blocks reordered on ${screen.id}`);
  }

  if (JSON.stringify(before.moreMenu ?? null) !== JSON.stringify(after.moreMenu ?? null)) out.push(after.moreMenu ? "More menu changed" : "More menu back to default");
  for (const key of new Set([...Object.keys(before.features ?? {}), ...Object.keys(after.features ?? {})])) {
    const was = (before.features as Record<string, boolean> | undefined)?.[key] !== false;
    const now = (after.features as Record<string, boolean> | undefined)?.[key] !== false;
    if (was !== now) out.push(`feature ${key} ${now ? "on" : "off"}`);
  }
  if (JSON.stringify(before.theme ?? {}) !== JSON.stringify(after.theme ?? {})) out.push("theme changed");
  return out.length ? out : ["no changes"];
}
