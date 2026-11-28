#!/usr/bin/env node
/**
 * Builds packages/backend/convex/routePacks/p3x9Stages.json: every official segment split into kid-sized stages
 * (~3–6 km, aiming at ~4.5) whose ends are near car access, from OpenStreetMap (ODbL, "© OpenStreetMap contributors").
 *
 *   node docs/israel-trail/build-stages.mjs [--cache <dir>] [--refresh]
 *
 * Needs p3x9Line.json (build-trail.mjs) and reads the official km from p3x9.ts (Node ≥ 23 strips the types).
 *
 * Steps
 *  1. Overpass (cached in --cache / $TRAIL_CACHE / <os tmp>/israel-trail-cache, never inside the repo), all within a
 *     buffer of the trail relation's own ways:
 *     - parking (amenity=parking) within 300 m;
 *     - nodes of public roads with car access (motorway … residential / service, no private / no-motor) within 300 m;
 *     - drinking water within 300 m;
 *     - named places within 700 m (villages, springs, peaks, caves, viewpoints, sites, named parking) for labels.
 *  2. Every point is projected on the segment's drawn line → km along it (scaled to the official length) and the
 *     distance off the line; only points ≤ 300 m off count as access.
 *  3. Per segment, the cut points are chosen with dynamic programming on a 100 m grid: each stage costs
 *     (length − 4.5)² (much more outside 3–6 km) and each cut costs 0 at parking, a little at a road, and a lot where
 *     there's no access at all ("approx": a plain km split, flagged).
 *  4. Each stage gets its start/end (the parking or road point when there is one), the kind of access, an optional
 *     short name for each end (nearest named place), and whether there's drinking water along it.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RELATION = 282071;
const ENDPOINTS_OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
const USER_AGENT = "trail-data-script/1.0 (open data build)";

const here = dirname(fileURLToPath(import.meta.url));
const PACK_DIR = resolve(here, "../../packages/backend/convex/routePacks");
const LINE = join(PACK_DIR, "p3x9Line.json");
const OUT = join(PACK_DIR, "p3x9Stages.json");

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const CACHE = flag("--cache") ?? process.env.TRAIL_CACHE ?? join(tmpdir(), "israel-trail-cache");
const REFRESH = args.includes("--refresh");

/** Access within this distance of the line (km) */
const ACCESS_KM = 0.3;
/** Names within this distance of a cut (km) */
const NAME_KM = 0.7;
const TARGET = 4.5;
const MIN = 3;
const MAX = 6;
/** Grid (km) */
const STEP = 0.1;
/** Cut costs by access kind */
const CUT_COST = { parking: 0, road: 0.4, approx: 2.5 };

// ─── geometry ───────────────────────────────────────────────────────

const R = 6371.0088;
const rad = (deg) => (deg * Math.PI) / 180;
function haversine(a, b) {
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
function cumulative(coords) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + haversine(coords[i - 1], coords[i]));
  return cum;
}
/** Nearest point of a line to p: km along the drawn line and km off it. */
function project(coords, cum, p) {
  const k = Math.cos(rad(p[1]));
  let best = { off: Infinity, along: 0 };
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const ax = a[0] * k;
    const bx = b[0] * k;
    const dx = bx - ax;
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((p[0] * k - ax) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    const foot = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const off = haversine(p, foot);
    if (off < best.off) best = { off, along: cum[i - 1] + (cum[i] - cum[i - 1]) * t };
  }
  return best;
}
function pointAt(coords, cum, km) {
  if (km <= 0) return coords[0];
  for (let i = 1; i < coords.length; i++) {
    if (cum[i] >= km) {
      const span = cum[i] - cum[i - 1] || 1;
      const t = (km - cum[i - 1]) / span;
      return [coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t, coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t];
    }
  }
  return coords[coords.length - 1];
}
const round5 = ([lng, lat]) => [Math.round(lng * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5];
const round1 = (value) => Math.round(value * 10) / 10;

// ─── download ───────────────────────────────────────────────────────

async function overpass(query, file) {
  mkdirSync(CACHE, { recursive: true });
  const path = join(CACHE, file);
  if (!REFRESH && existsSync(path)) return JSON.parse(readFileSync(path, "utf8"));
  let wait = 5_000;
  for (let attempt = 0; attempt < 8; attempt++) {
    const endpoint = ENDPOINTS_OVERPASS[attempt % ENDPOINTS_OVERPASS.length];
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(600_000),
      });
      const text = await response.text();
      if (response.ok && text.trimStart().startsWith("{")) {
        writeFileSync(path, text);
        return JSON.parse(text);
      }
      console.warn(`overpass ${endpoint}: HTTP ${response.status}, retrying in ${wait / 1000}s`);
    } catch (error) {
      console.warn(`overpass ${endpoint}: ${error.message}, retrying in ${wait / 1000}s`);
    }
    await new Promise((done) => setTimeout(done, wait));
    wait = Math.min(wait * 2, 60_000);
  }
  throw new Error("Overpass unavailable");
}

/** The trail's member ways (child relations too) as the set `.t`. */
const TRAIL = `rel(${RELATION});>>;way._->.t;`;
const ROADS = "motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service";

const at = (element) => (element.type === "node" ? [element.lon, element.lat] : element.center ? [element.center.lon, element.center.lat] : null);

async function loadOsm() {
  const parking = await overpass(`[out:json][timeout:500];${TRAIL}nwr(around.t:${ACCESS_KM * 1000})[amenity=parking][access!~"^(private|no|customers)$"];out center tags;`, "stages-parking.json");
  // Negated tag filters make Overpass very slow here: fetch the roads with their tags and filter below
  const roadData = await overpass(`[out:json][timeout:500];${TRAIL}way(around.t:${ACCESS_KM * 1000})[highway~"^(${ROADS})$"]->.r;.r out body;node(w.r)(around.t:${ACCESS_KM * 1000});out skel;`, "stages-roads.json");
  const NO = /^(private|no)$/;
  const open = (tags) => !NO.test(tags.access ?? "") && !NO.test(tags.motor_vehicle ?? "") && !NO.test(tags.motorcar ?? "") && !/^(driveway|emergency_access)$/.test(tags.service ?? "");
  const openNodes = new Set(roadData.elements.filter((element) => element.type === "way" && open(element.tags ?? {})).flatMap((way) => way.nodes ?? []));
  const roads = { elements: roadData.elements.filter((element) => element.type === "node" && openNodes.has(element.id)) };
  const water = await overpass(`[out:json][timeout:500];${TRAIL}nwr(around.t:${ACCESS_KM * 1000})[amenity=drinking_water];out center tags;`, "stages-water.json");
  const named = await overpass(
    `[out:json][timeout:500];${TRAIL}(` +
      `node(around.t:${NAME_KM * 1000})[name][place~"^(city|town|village|hamlet|isolated_dwelling|locality)$"];` +
      `nwr(around.t:${NAME_KM * 1000})[name][natural~"^(spring|peak|cave_entrance|hill|saddle|cliff)$"];` +
      `nwr(around.t:${NAME_KM * 1000})[name][tourism~"^(viewpoint|attraction|picnic_site|camp_site)$"];` +
      `nwr(around.t:${NAME_KM * 1000})[name][historic];` +
      `nwr(around.t:${NAME_KM * 1000})[name][amenity=parking];` +
      `);out center tags;`,
    "stages-named.json"
  );
  const points = (data) => data.elements.map((element) => ({ at: at(element), tags: element.tags ?? {} })).filter((point) => point.at);
  return { parking: points(parking), roads: points(roads), water: points(water), named: points(named) };
}

// ─── names ──────────────────────────────────────────────────────────

const HEBREW = /[֐-׿]/;
const ARABIC = /[؀-ۿ]/;
const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\s'’-]+$/u;
const clean = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 40) : "");
/** {he?, en?, ar?} from OSM name tags; null when there's nothing usable. */
function nameOf(tags) {
  const name = clean(tags.name);
  const he = clean(tags["name:he"]) || (HEBREW.test(name) ? name : "");
  const en = clean(tags["name:en"]) || (LATIN.test(name) ? name : "");
  const ar = clean(tags["name:ar"]) || (ARABIC.test(name) ? name : "");
  if (!he && !en) return null;
  const out = {};
  if (he) out.he = he;
  if (en) out.en = en;
  if (ar) out.ar = ar;
  return out;
}
/** Prefer real landmarks over generic parking names */
const nameWeight = (tags) => (tags.natural || tags.tourism || tags.historic ? 1 : tags.place ? 1.2 : 1.5);

// ─── stages ─────────────────────────────────────────────────────────

function stageCost(km) {
  let cost = ((km - TARGET) / 1.2) ** 2;
  if (km < MIN) cost += 4 + 6 * (MIN - km) ** 2;
  if (km > MAX) cost += 4 + 4 * (km - MAX) ** 2;
  return cost;
}

/** Best cut points (in tenths of official km) for one segment. */
function chooseCuts(lengthTenths, cutCostAt) {
  const best = new Array(lengthTenths + 1).fill(Infinity);
  const from = new Array(lengthTenths + 1).fill(-1);
  best[0] = 0;
  const minStep = Math.round(2 / STEP);
  const maxStep = Math.round(8 / STEP);
  for (let p = minStep; p <= lengthTenths; p++) {
    const cut = p === lengthTenths ? 0 : cutCostAt(p);
    for (let q = Math.max(0, p - maxStep); q <= p - minStep; q++) {
      if (best[q] === Infinity) continue;
      const cost = best[q] + stageCost((p - q) * STEP) + cut;
      if (cost < best[p]) {
        best[p] = cost;
        from[p] = q;
      }
    }
  }
  if (best[lengthTenths] === Infinity) return [];
  const cuts = [];
  for (let p = from[lengthTenths]; p > 0; p = from[p]) cuts.unshift(p);
  return cuts;
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

async function main() {
  const line = JSON.parse(readFileSync(LINE, "utf8"));
  const { SEGMENTS } = await import(pathToFileURL(join(PACK_DIR, "p3x9.ts")).href);
  const osm = await loadOsm();
  console.log(`osm: ${osm.parking.length} parking, ${osm.roads.length} road nodes, ${osm.water.length} water, ${osm.named.length} named`);

  const stages = [];
  const stats = { parking: 0, road: 0, approx: 0 };
  for (const geometry of line.segments) {
    const segment = SEGMENTS[geometry.n - 1];
    const coords = geometry.coords;
    const cum = cumulative(coords);
    const drawn = cum[cum.length - 1] || 1;
    const scale = segment.km / drawn;
    const bbox = coords.reduce((b, [lng, lat]) => [Math.min(b[0], lng), Math.min(b[1], lat), Math.max(b[2], lng), Math.max(b[3], lat)], [Infinity, Infinity, -Infinity, -Infinity]);
    const near = (point, km) => point[0] >= bbox[0] - km / 90 && point[0] <= bbox[2] + km / 90 && point[1] >= bbox[1] - km / 111 && point[1] <= bbox[3] + km / 111;
    /** Points of a kind projected on this segment: official km along, km off, where */
    const projected = (list, maxOff) =>
      list
        .filter((point) => near(point.at, maxOff + 0.1))
        .map((point) => ({ ...point, ...project(coords, cum, point.at) }))
        .filter((point) => point.off <= maxOff)
        .map((point) => ({ ...point, km: point.along * scale }));
    const access = [...projected(osm.parking, ACCESS_KM).map((point) => ({ ...point, kind: "parking" })), ...projected(osm.roads, ACCESS_KM).map((point) => ({ ...point, kind: "road" }))];
    const water = projected(osm.water, ACCESS_KM);
    const named = projected(osm.named, NAME_KM)
      .map((point) => ({ ...point, name: nameOf(point.tags) }))
      .filter((point) => point.name);

    /** Best access within ±150 m (along the line) of km. */
    const accessAt = (km) => {
      let best = null;
      for (const point of access) {
        const d = Math.abs(point.km - km);
        if (d > 0.15) continue;
        const score = CUT_COST[point.kind] + d + point.off;
        if (!best || score < best.score) best = { ...point, score };
      }
      return best;
    };
    const lengthTenths = Math.round(segment.km / STEP);
    const cuts = chooseCuts(lengthTenths, (p) => CUT_COST[accessAt(p * STEP)?.kind ?? "approx"]);
    const edges = [0, ...cuts, lengthTenths].map((p) => p * STEP);
    /** Where an end of a stage is: the access point when there is one, else the trail */
    const end = (km) => {
      const hit = accessAt(km);
      const onLine = pointAt(coords, cum, km / scale);
      return { kind: hit?.kind ?? "approx", at: round5(hit ? hit.at : onLine), onLine };
    };
    const nameNear = (point) => {
      let best = null;
      for (const candidate of named) {
        const d = haversine(point, candidate.at) * nameWeight(candidate.tags);
        if (d <= NAME_KM && (!best || d < best.d)) best = { d, name: candidate.name };
      }
      return best?.name ?? null;
    };
    const count = edges.length - 1;
    for (let i = 0; i < count; i++) {
      const fromKm = round1(edges[i]);
      const toKm = round1(edges[i + 1]);
      const a = end(fromKm);
      const b = end(toKm);
      // Segment ends already have names (the pack's segment from / to); interior cuts get the nearest named place
      const startName = i === 0 ? null : nameNear(a.onLine);
      const endName = i === count - 1 ? null : nameNear(b.onLine);
      const stage = {
        id: `${segment.n}${LETTERS[i]}`,
        n: segment.n,
        i: i + 1,
        fromKm,
        toKm,
        km: round1(toKm - fromKm),
        start: a.at,
        end: b.at,
        startAccess: a.kind,
        endAccess: b.kind,
        ...(startName ? { startName } : {}),
        ...(endName ? { endName } : {}),
        ...(water.some((point) => point.km >= fromKm - 0.2 && point.km <= toKm + 0.2) ? { water: true } : {}),
      };
      stages.push(stage);
    }
  }
  // Access stats count every stage end once (shared ends between stages counted once)
  for (const stage of stages) {
    if (stage.i === 1) stats[stage.startAccess]++;
    stats[stage.endAccess]++;
  }

  const json = JSON.stringify({
    source: "OpenStreetMap",
    license: "ODbL",
    attribution: "© OpenStreetMap contributors",
    generatedAt: new Date().toISOString().slice(0, 10),
    params: { target: TARGET, min: MIN, max: MAX, accessM: ACCESS_KM * 1000 },
    stages,
  });
  writeFileSync(OUT, json);

  const lengths = stages.map((stage) => stage.km);
  const ends = stats.parking + stats.road + stats.approx;
  const pct = (value) => `${((value / ends) * 100).toFixed(0)}%`;
  console.log(`\n  n   km  stages  lengths`);
  for (const segment of SEGMENTS) {
    const mine = stages.filter((stage) => stage.n === segment.n);
    console.log(`${String(segment.n).padStart(3)} ${String(segment.km).padStart(5)}  ${String(mine.length).padStart(5)}   ${mine.map((stage) => `${stage.km}${stage.endAccess === "approx" ? "*" : ""}`).join(" ")}`);
  }
  console.log(`\n${stages.length} stages; km min ${Math.min(...lengths)} avg ${(lengths.reduce((a, b) => a + b, 0) / lengths.length).toFixed(2)} max ${Math.max(...lengths)}`);
  console.log(`stage ends (${ends}): parking ${stats.parking} (${pct(stats.parking)}), road ${stats.road} (${pct(stats.road)}), approx ${stats.approx} (${pct(stats.approx)})`);
  console.log(`named ends: ${stages.filter((stage) => stage.startName).length + stages.filter((stage) => stage.endName).length}; with water: ${stages.filter((stage) => stage.water).length}`);
  console.log(`wrote ${OUT}: ${(statSync(OUT).size / 1024).toFixed(1)} KB  (* = end without car access, a plain km split)`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
