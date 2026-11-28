/**
 * "Sunlit Journal" design tokens (docs/design/direction.md): warm sand ground, white cards, real photos, for the native
 * app. The web keeps the same values as Tailwind tokens in globals.css.
 */
export const colors = {
  night950: "#070c16",
  night900: "#0b1322",
  night800: "#121d31",
  night700: "#1c2a43",
  /** Warm sand: the ground (50), soft fills (100), hairlines (200), strong lines (300) */
  chart50: "#f6f1e8",
  chart100: "#ede6d9",
  chart200: "#e3dbcc",
  chart300: "#cfc6b4",
  paper: "#ffffff",
  ink900: "#0f1b2d",
  ink700: "#2e3a4b",
  ink500: "#5e5c57",
  ink400: "#8c8a84",
  ink300: "#a9a59c",
  /** Brass — only where things converge (primary CTA, "next", the guide) */
  /** Brass-coloured text (5.6:1 on white) */
  brass700: "#7a5a2e",
  brass600: "#957243",
  brass500: "#b08a55",
  brass300: "#d8bf95",
  brass100: "#f3ebde",
  /** Route / sea glass — live, map, now */
  route700: "#24544f",
  route500: "#2f6b66",
  route300: "#8fb7b1",
  route100: "#e2eeec",
  /** Clay — destructive and errors only */
  terra600: "#8a4c37",
  terra500: "#9c5a43",
  terra100: "#f3e8e2",
} as const;

export const radius = { card: 22, sheet: 28, field: 14, button: 16, photo: 28, chip: 999 } as const;
/** Text on the dark onboarding ground and over photos (the old chart paper). */
export const onDark = "#f1f3ef";

/** Frosted panel over a photo (no native blur in this build: translucent white). */
export const glass = { bg: "rgba(255,255,255,0.86)", border: "rgba(255,255,255,0.75)" } as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Type scale (px) — nothing in-app below 12. */
export const type = {
  displayLg: 40,
  display: 32,
  title: 24,
  headline: 19,
  body: 16,
  small: 14,
  caption: 12,
} as const;

/**
 * Route expeditions (family trail screens): bright, friendly colours for kids. The route still ahead is orange on a
 * white casing, walked = green, planned = dashed blue; `sun` = earned stamps.
 */
export const trailColors = {
  ahead: "#f26b1d",
  ahead700: "#a8430b",
  ahead100: "#fff1e8",
  walked: "#1f9d6b",
  walked700: "#12704b",
  walked100: "#e6f5ee",
  planned: "#2f6fde",
  planned700: "#1d4fb0",
  planned100: "#e8effc",
  sun: "#ffc845",
  ink: "#1d2b2a",
  muted: "#4b5a58",
  cream: "#fbf7f0",
  sand: "#efe9dc",
  line: "#e0d8c8",
  casing: "#ffffff",
} as const;

/** Family accent colors, keyed by the color token stored on each family. */
export const familyColors: Record<string, string> = {
  sea: "#2f6b66",
  terra: "#9c5a43",
  lemon: "#b08a55",
  olive: "#6f7d4f",
};
