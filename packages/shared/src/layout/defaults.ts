import { LAYOUT_SCHEMA_VERSION, type LayoutSpec } from "./types";

/**
 * Today's app as a layout: Now · Guide · Schedule · Places · More, every feature on, the default More rows.
 * A trip without a layout keeps the app's original code path; this spec is what the admin editor starts from,
 * and test/layout.test.ts proves it resolves to exactly the same tab routes, icons and labels.
 */
export const DEFAULT_LAYOUT: LayoutSpec = {
  schemaVersion: LAYOUT_SCHEMA_VERSION,
  minClientVersion: 1,
  features: { guide: true, expenses: true, polls: true, documents: true, families: true, liveLocation: true },
  tabs: [
    { id: "now", icon: "sun", screen: "now" },
    { id: "guide", icon: "sparkles", screen: "guide" },
    { id: "schedule", icon: "calendar", screen: "schedule" },
    { id: "places", icon: "pin", screen: "places" },
    { id: "more", icon: "more", screen: "more" },
  ],
  screens: [
    { id: "now", blocks: [{ id: "now", type: "now" }] },
    { id: "guide", blocks: [{ id: "guide", type: "guide" }] },
    { id: "schedule", blocks: [{ id: "schedule", type: "schedule" }] },
    { id: "places", blocks: [{ id: "places", type: "places" }] },
    { id: "more", blocks: [{ id: "more", type: "more" }] },
  ],
  moreMenu: null,
};

/** A fresh deep copy (never hand out the shared constant to code that edits). */
export const defaultLayout = (): LayoutSpec => JSON.parse(JSON.stringify(DEFAULT_LAYOUT)) as LayoutSpec;
