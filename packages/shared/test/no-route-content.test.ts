import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard: the code that ships to devices and browsers (the app, the web/admin site and the packages they bundle) must
 * hold no route content. Route packs (place names, regions, lines, templates) live on the server
 * (packages/backend/convex/routePacks) and are sent only to members of a trip that uses them.
 */

const ROOT = resolve(__dirname, "../../..");
const SCANNED = ["apps/mobile/src", "apps/web/src", "packages/shared/src", "packages/i18n"];
const EXTENSIONS = /\.(ts|tsx|js|jsx|mjs|cjs|json|md|html|css)$/;
const SKIP_DIRS = new Set(["node_modules", ".next", "dist", "build", ".turbo"]);

const BLOCKLIST = [
  "israel",
  "ישראל",
  "israeli",
  "spni",
  "teva.org",
  "galilee",
  "גליל",
  "negev",
  "נגב",
  "kinneret",
  "כנרת",
  "eilat",
  "אילת",
  "hermon",
  "חרמון",
  "jerusalem",
  "ירושלים",
  "dead sea",
  "ים המלח",
  "masada",
  "מצדה",
  "arava",
  "ערבה",
  "carmel",
  "כרמל",
  "judean",
  "יהודה",
  "shfela",
  "שפלה",
  "tiuli",
  "avshalom",
];

/**
 * Pre-existing files (on main before route packs) whose hits are unrelated to routes. Exact paths only.
 * - legal/*: the operator's place of business, governing law and the local privacy authority (public legal pages).
 * - legacy-personas.ts: an old trip's AI persona text; imported by nothing, so never bundled.
 */
const ALLOWED = new Set([
  "apps/web/src/legal/operator.ts",
  "apps/web/src/legal/privacy.en.ts",
  "apps/web/src/legal/privacy.he.ts",
  "apps/web/src/legal/terms.en.ts",
  "apps/web/src/legal/terms.he.ts",
  "packages/shared/src/legacy-personas.ts",
]);

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (EXTENSIONS.test(name)) out.push(path);
  }
  return out;
}

describe("client code holds no route content", () => {
  it("finds no blocked words in shipped source (paths or contents)", () => {
    const hits: string[] = [];
    let scanned = 0;
    for (const dir of SCANNED) {
      for (const path of files(join(ROOT, dir))) {
        const rel = relative(ROOT, path).split("\\").join("/");
        if (ALLOWED.has(rel)) continue;
        scanned++;
        const text = `${rel}\n${readFileSync(path, "utf8")}`.toLowerCase();
        for (const word of BLOCKLIST) if (text.includes(word)) hits.push(`${rel}: "${word}"`);
      }
    }
    expect(scanned).toBeGreaterThan(100);
    expect(hits).toEqual([]);
  });

  it("the allowlist names only files that exist", () => {
    for (const rel of ALLOWED) expect(statSync(join(ROOT, rel)).isFile(), rel).toBe(true);
  });
});
