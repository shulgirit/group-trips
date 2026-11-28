import type { RoutePack, RouteStage, SegmentGeometry } from "@together/shared/route/index";
import type { AddonContext } from "@together/shared/addons/index";
import type { Label, LayoutSpec } from "@together/shared/layout/index";
import * as p3x9 from "./p3x9";
import p3x9Line from "./p3x9Line.json";
import p3x9Stages from "./p3x9Stages.json";
import { EXPEDITION_TEMPLATE, EXPEDITION_TEMPLATE_NAME } from "./templates";

/**
 * Route packs (server-only content): the segments, names, regions and drawn line of each route a trip can walk as
 * an expedition. The apps hold no route data: members fetch their trip's pack with trail.pack, the admin panel with
 * adminTrail.pack. Pack ids are opaque.
 */

export interface ServerPack {
  pack: RoutePack;
  /** Extra lines for the AI guide's context (route-specific knowledge) */
  guide: string[];
  /** Defaults of a new expedition trip on this route (adminTrail.createTrailTrip) */
  trip: {
    name: string;
    place: { label: string; lat: number; lng: number; region: string; country: string };
    timezone: string;
    currency: string;
    aiName: string;
  };
  /** The layout template such a trip gets */
  template: { name: string; description: string; spec: LayoutSpec };
}

/** FNV-1a (32-bit) of the pack's JSON: a version that changes whenever the content does. */
function versionOf(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

function build(id: string, content: Omit<RoutePack, "id" | "version">, rest: Omit<ServerPack, "pack">): ServerPack {
  return { pack: { id, version: versionOf(content), ...content }, ...rest };
}

const line = p3x9Line as unknown as { attribution: string; segments: SegmentGeometry[] };
/** Kid-sized stages (docs/israel-trail/build-stages.mjs, from OpenStreetMap) */
const stages = p3x9Stages as unknown as { stages: RouteStage[] };

const PACKS: Record<string, ServerPack> = {
  p3x9: build(
    "p3x9",
    { title: p3x9.TITLE, infoUrl: p3x9.INFO_URL, attribution: line.attribution, regions: p3x9.REGIONS, segments: p3x9.SEGMENTS, geometry: line.segments, stages: stages.stages },
    {
      guide: [
        `## ${p3x9.TITLE.he} (${p3x9.TITLE.en}) — this trip is a family expedition walking it in parts, with no fixed end date.`,
        `Use the official SPNI numbering (${p3x9.SEGMENTS.length} segments, north→south). Facts are approximate; for details link to ${p3x9.INFO_URL}.`,
      ],
      trip: {
        name: p3x9.TITLE.he,
        place: { label: p3x9.TITLE.he, lat: 31.5, lng: 34.9, region: "Israel", country: "IL" },
        timezone: "Asia/Jerusalem",
        currency: "ILS",
        aiName: "מדריך השביל",
      },
      template: {
        name: EXPEDITION_TEMPLATE_NAME,
        description: "Israel National Trail as an open-ended family expedition: trail map, outings, progress and badges.",
        spec: EXPEDITION_TEMPLATE,
      },
    }
  ),
};

/** The pack a trip uses when it names none (trips made before packs had ids). */
export const DEFAULT_PACK_ID = "p3x9";

export const packIds = () => Object.keys(PACKS);
export const serverPack = (id: string | undefined | null): ServerPack | null => PACKS[id ?? DEFAULT_PACK_ID] ?? null;
export const getPack = (id: string | undefined | null): RoutePack | null => serverPack(id)?.pack ?? null;

/**
 * What the route-expedition add-on needs from the server (its manifest is generic code): per pack, the title and the
 * Now screen's hero texts (taken from the pack's template, so the add-on's output equals the template).
 */
export function routeAddonContext(): AddonContext {
  return {
    routes: Object.values(PACKS).map((server) => {
      const hero = server.template.spec.screens.flatMap((screen) => screen.blocks).find((block) => block.id === "home-hero");
      const config = (hero?.config ?? {}) as { title?: Label; subtitle?: Label };
      const title = server.pack.title as Label;
      return {
        id: server.pack.id,
        title,
        heroTitle: config.title ?? title,
        heroSubtitle: config.subtitle ?? title,
        segments: server.pack.segments.length,
        stages: server.pack.stages?.length ?? 0,
      };
    }),
  };
}
