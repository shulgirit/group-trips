#!/usr/bin/env node
/**
 * Builds packages/backend/convex/routePacks/p3x9Line.json: the Israel National Trail line from OpenStreetMap
 * (ODbL, "© OpenStreetMap contributors"), ordered north → south, cut into the 56 official SPNI segments
 * (docs/israel-trail/research.md) and simplified with Douglas–Peucker.
 *
 *   node docs/israel-trail/build-trail.mjs [--cache <dir>] [--refresh] [--tolerance <metres>]
 *
 * Steps
 *  1. Download relation 282071 (route=hiking, "שביל ישראל") with `out geom` from Overpass (child relations too),
 *     cached in --cache / $TRAIL_CACHE / <os tmp>/israel-trail-cache (never inside the repo).
 *  2. Stitch the member ways into a graph (shared end points), bridge small gaps between dangling ends, and take
 *     the shortest path from the northernmost to the southernmost end: one continuous line, side branches and
 *     alternatives dropped.
 *  3. Snap the 57 approximate endpoint coordinates (table below) onto the line, then refine each endpoint within
 *     ±REFINE_KM along the line (dynamic programming) so segment lengths match the official km as closely as
 *     possible while staying near the named place. Order along the line is enforced.
 *  4. Simplify each segment, round to 5 decimals, write compact JSON; print a comparison table.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RELATION = 282071;
const ENDPOINTS_OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const USER_AGENT = "trail-data-script/1.0 (open data build)";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, "../../packages/backend/convex/routePacks/p3x9Line.json");

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const CACHE = flag("--cache") ?? process.env.TRAIL_CACHE ?? join(tmpdir(), "israel-trail-cache");
const REFRESH = args.includes("--refresh");
const FIXED_TOLERANCE = flag("--tolerance") ? Number(flag("--tolerance")) : null;
const TARGET_BYTES = 220_000;

/**
 * Segment endpoints: endpoint 0 is the northern start, endpoint n ends segment n. [lat, lng] approximate, placed by
 * hand from general map knowledge ("manual") — the snap + refine step below does the rest. `km` = official SPNI
 * length of the segment ENDING here (research.md).
 */
const POINTS = [
  { name: "חרמון", en: "Hermon", at: [33.29, 35.75] },
  { name: "בניאס", en: "Banias", at: [33.248, 35.694], km: 12 },
  { name: "תל חי", en: "Tel Hai", at: [33.236, 35.578], km: 26 },
  { name: 'מצודת כ"ח', en: "Metzudat Koach", at: [33.103, 35.558], km: 21.3 },
  { name: "נחל דישון", en: "Nahal Dishon", at: [33.05, 35.5], km: 15 },
  { name: "ברעם", en: "Bar'am", at: [33.06, 35.43], km: 10 },
  { name: "הר מירון", en: "Mount Meron", at: [32.998, 35.411], km: 19 },
  { name: "כביש 85", en: "Route 85", at: [32.91, 35.49], km: 14 },
  { name: "מגדל", en: "Migdal", at: [32.838, 35.508], km: 11 },
  { name: "חצר כנרת", en: "Hatzer Kinneret", at: [32.718, 35.561], km: 23 },
  { name: "כפר קיש", en: "Kfar Kish", at: [32.665, 35.405], km: 25 },
  { name: "נוף הגליל", en: "Nof HaGalil", at: [32.7, 35.32], km: 19 },
  { name: "אלון הגליל", en: "Alon HaGalil", at: [32.755, 35.21], km: 14 },
  { name: "יגור", en: "Yagur", at: [32.744, 35.075], km: 24 },
  { name: "נחל אורן", en: "Nahal Oren", at: [32.715, 34.985], km: 17 },
  { name: 'כרם מהר"ל', en: "Kerem Maharal", at: [32.645, 34.995], km: 15 },
  { name: "בית חנניה", en: "Beit Hanania", at: [32.54, 34.93], km: 23 },
  { name: "בית ינאי", en: "Beit Yanai", at: [32.385, 34.865], km: 27 },
  { name: "יקום", en: "Yakum", at: [32.25, 34.84], km: 20 },
  { name: "תל אביב", en: "Tel Aviv", at: [32.1, 34.79], km: 20 },
  { name: "תל אפק", en: "Tel Afek", at: [32.106, 34.93], km: 28 },
  { name: "מצפה מודיעין", en: "Mitzpe Modiin", at: [31.93, 34.98], km: 25 },
  { name: "לטרון", en: "Latrun", at: [31.84, 34.98], km: 25 },
  { name: "צובה", en: "Tzuba", at: [31.785, 35.125], km: 28 },
  { name: "בר גיורא", en: "Bar Giora", at: [31.73, 35.08], km: 28 },
  { name: "צומת האלה", en: "HaEla Junction", at: [31.69, 34.97], km: 20 },
  { name: "בית גוברין", en: "Beit Guvrin", at: [31.61, 34.895], km: 20 },
  { name: "תל קשת", en: "Tel Keshet", at: [31.5, 34.87], km: 21 },
  { name: "דביר", en: "Dvir", at: [31.42, 34.82], km: 26 },
  { name: "מיתר", en: "Meitar", at: [31.33, 34.94], km: 16 },
  { name: "הר עמשא", en: "Mount Amasa", at: [31.34, 35.1], km: 21 },
  { name: "ערד", en: "Arad", at: [31.26, 35.21], km: 21 },
  { name: "בריכת צפירה", en: "Tzafira Pool", at: [31.3, 35.3], km: 17 },
  { name: "מצדה", en: "Masada", at: [31.313, 35.35], km: 12 },
  { name: "עין בוקק", en: "Ein Bokek", at: [31.2, 35.36], km: 15 },
  { name: "מישור עמיעז", en: "Amiaz Plain", at: [31.11, 35.29], km: 21 },
  { name: "נחל תמר", en: "Nahal Tamar", at: [31.02, 35.26], km: 20 },
  { name: "נחל עקרבים", en: "Nahal Akrabim", at: [30.9, 35.15], km: 19 },
  { name: "אורון", en: "Oron", at: [30.91, 35.02], km: 19 },
  { name: "נחל עפרן", en: "Nahal Ofran", at: [30.83, 34.92], km: 18 },
  { name: "חוד עקב", en: "Hod Akev", at: [30.86, 34.81], km: 12.5 },
  { name: "נחל חווה", en: "Nahal Hava", at: [30.78, 34.84], km: 23 },
  { name: "מצפה רמון", en: "Mitzpe Ramon", at: [30.61, 34.8], km: 28 },
  { name: "נחל גוונים", en: "Nahal Gvanim", at: [30.57, 34.93], km: 22 },
  { name: "גב חולית", en: "Gev Holit", at: [30.58, 35.08], km: 20 },
  { name: "ספיר", en: "Sapir", at: [30.62, 35.19], km: 20 },
  { name: "צוקים", en: "Tzukim", at: [30.53, 35.17], km: 15 },
  { name: "נחל ברק", en: "Nahal Barak", at: [30.41, 35.12], km: 17 },
  { name: "נחל ציחור", en: "Nahal Tzihor", at: [30.25, 35.02], km: 29 },
  { name: "צומת שיזפון", en: "Shizafon Junction", at: [30.11, 34.98], km: 26 },
  { name: "שחרות", en: "Shaharut", at: [29.92, 34.97], km: 21 },
  { name: "באר מילחן", en: "Be'er Milhan", at: [29.85, 34.98], km: 17 },
  { name: "תמנע", en: "Timna", at: [29.78, 34.97], km: 12 },
  { name: "באר אורה", en: "Be'er Ora", at: [29.7, 34.98], km: 11.5 },
  { name: "קניון שחורת", en: "Shehoret Canyon", at: [29.62, 34.96], km: 15 },
  { name: "הר יהורם", en: "Mount Yehoram", at: [29.57, 34.93], km: 11 },
  { name: "אילת", en: "Eilat", at: [29.5, 34.91], km: 13 },
].map((point) => ({ ...point, manual: true }));

/** How far (km along the line) an endpoint may move from its snapped place to fit the official lengths. */
const REFINE_KM = 12;
const STEP_KM = 0.1;
/** Weight of staying near the snapped place vs matching the official km (per km² of movement). */
const PULL = 0.003;

// ─── geometry helpers ───────────────────────────────────────────────

const R = 6371.0088;
const rad = (deg) => (deg * Math.PI) / 180;
/** km between [lng, lat] points */
function haversine(a, b) {
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
const lineKm = (coords) => coords.reduce((sum, point, index) => (index ? sum + haversine(coords[index - 1], point) : 0), 0);
const key = ([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`;

/** Local metres (equirectangular around lat0) — good enough for snapping and simplifying a few km at a time. */
const toXY = (lat0) => {
  const k = Math.cos(rad(lat0));
  return ([lng, lat]) => [rad(lng) * R * 1000 * k, rad(lat) * R * 1000];
};

function douglasPeucker(points, tolerance) {
  if (points.length <= 2) return points;
  const project = toXY(points[0][1]);
  const xy = points.map(project);
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    const [ax, ay] = xy[first];
    const [bx, by] = xy[last];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const [px, py] = xy[i];
      let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > worst) {
        worst = d;
        index = i;
      }
    }
    if (worst > tolerance) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// ─── 1. download ────────────────────────────────────────────────────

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
        signal: AbortSignal.timeout(240_000),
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

/** Every way (with geometry) of the relation, descending into child relations. */
async function loadWays() {
  const data = await overpass(`[out:json][timeout:200];rel(${RELATION});out geom;`, `relation-${RELATION}.json`);
  const root = data.elements.find((element) => element.type === "relation" && element.id === RELATION);
  if (!root) throw new Error("relation not found");
  const ways = [];
  const children = [];
  for (const member of root.members) {
    if (member.type === "way" && member.geometry?.length > 1) ways.push({ id: member.ref, role: member.role, coords: member.geometry.map((p) => [p.lon, p.lat]) });
    if (member.type === "relation") children.push(member.ref);
  }
  for (const child of children) {
    const sub = await overpass(`[out:json][timeout:200];rel(${child});out geom;`, `relation-${child}.json`);
    const rel = sub.elements.find((element) => element.type === "relation" && element.id === child);
    for (const member of rel?.members ?? []) {
      if (member.type === "way" && member.geometry?.length > 1) ways.push({ id: member.ref, role: member.role, coords: member.geometry.map((p) => [p.lon, p.lat]) });
    }
  }
  return { ways, children: children.length };
}

// ─── 2. stitch ──────────────────────────────────────────────────────

function stitch(ways) {
  // Graph: vertices = way end points (by coordinate), edges = ways
  const vertices = new Map(); // key → { at, edges: [{ to, way, reversed, km }] }
  const vertex = (point) => {
    const id = key(point);
    if (!vertices.has(id)) vertices.set(id, { id, at: point, edges: [] });
    return vertices.get(id);
  };
  // Split ways at interior points shared with another way's end, so junctions in the middle of a way connect
  const ends = new Set(ways.flatMap((way) => [key(way.coords[0]), key(way.coords[way.coords.length - 1])]));
  const pieces = [];
  for (const way of ways) {
    let start = 0;
    for (let i = 1; i < way.coords.length; i++) {
      if (i === way.coords.length - 1 || ends.has(key(way.coords[i]))) {
        pieces.push({ id: way.id, coords: way.coords.slice(start, i + 1) });
        start = i;
      }
    }
  }
  for (const piece of pieces) {
    const a = vertex(piece.coords[0]);
    const b = vertex(piece.coords[piece.coords.length - 1]);
    if (a === b) continue;
    const km = lineKm(piece.coords);
    a.edges.push({ to: b.id, coords: piece.coords, km, weight: km });
    b.edges.push({ to: a.id, coords: [...piece.coords].reverse(), km, weight: km });
  }

  // Bridge gaps: dangling ends get a straight (penalised) link to the nearest vertex of another component part
  const all = [...vertices.values()];
  let bridges = 0;
  let bridgedKm = 0;
  const GAP_KM = 3;
  for (const v of all) {
    if (v.edges.length !== 1) continue;
    let best = null;
    for (const other of all) {
      if (other === v || v.edges.some((edge) => edge.to === other.id)) continue;
      const d = haversine(v.at, other.at);
      if (d < GAP_KM && (!best || d < best.d)) best = { other, d };
    }
    if (best && best.d > 0.0005) {
      v.edges.push({ to: best.other.id, coords: [v.at, best.other.at], km: best.d, weight: best.d * 4, bridge: true });
      best.other.edges.push({ to: v.id, coords: [best.other.at, v.at], km: best.d, weight: best.d * 4, bridge: true });
      bridges++;
    } else if (best) {
      v.edges.push({ to: best.other.id, coords: [v.at, best.other.at], km: best.d, weight: best.d });
      best.other.edges.push({ to: v.id, coords: [best.other.at, v.at], km: best.d, weight: best.d });
    }
  }

  const north = all.reduce((a, b) => (b.at[1] > a.at[1] ? b : a));
  const south = all.reduce((a, b) => (b.at[1] < a.at[1] ? b : a));

  // Dijkstra (binary heap) north → south
  const dist = new Map([[north.id, 0]]);
  const prev = new Map();
  const heap = [[0, north.id]];
  const push = (item) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, id] = pop();
    if (d > (dist.get(id) ?? Infinity)) continue;
    if (id === south.id) break;
    for (const edge of vertices.get(id).edges) {
      const nd = d + edge.weight;
      if (nd < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, nd);
        prev.set(edge.to, { from: id, edge });
        push([nd, edge.to]);
      }
    }
  }
  if (!prev.has(south.id)) throw new Error("north and south ends are not connected (gap larger than bridge limit)");
  const chain = [];
  for (let id = south.id; id !== north.id; id = prev.get(id).from) chain.push(prev.get(id).edge);
  chain.reverse();
  const coords = [chain[0].coords[0]];
  let usedBridges = 0;
  let usedBridgeKm = 0;
  for (const edge of chain) {
    if (edge.bridge) {
      usedBridges++;
      usedBridgeKm += edge.km;
    }
    for (let i = 1; i < edge.coords.length; i++) coords.push(edge.coords[i]);
  }
  bridgedKm = usedBridgeKm;
  const allKm = pieces.reduce((sum, piece) => sum + lineKm(piece.coords), 0);
  return { coords, stats: { pieces: pieces.length, vertices: all.length, bridgesAdded: bridges, bridgesUsed: usedBridges, bridgedKm, memberKm: allKm } };
}

// ─── 3. cut ─────────────────────────────────────────────────────────

function cumulative(coords) {
  const cum = new Float64Array(coords.length);
  for (let i = 1; i < coords.length; i++) cum[i] = cum[i - 1] + haversine(coords[i - 1], coords[i]);
  return cum;
}

/** Along-line km of the nearest point on the line to `at` ([lat, lng]). */
function snap(coords, cum, [lat, lng]) {
  const project = toXY(lat);
  const p = project([lng, lat]);
  let best = { d: Infinity, km: 0 };
  for (let i = 1; i < coords.length; i++) {
    const a = project(coords[i - 1]);
    const b = project(coords[i]);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
    if (d < best.d) best = { d, km: cum[i - 1] + t * (cum[i] - cum[i - 1]) };
  }
  return { km: best.km, offKm: best.d / 1000 };
}

/** The point at `km` along the line, and the index of the vertex after it. */
function pointAt(coords, cum, km) {
  if (km <= 0) return { at: coords[0], index: 1 };
  const total = cum[cum.length - 1];
  if (km >= total) return { at: coords[coords.length - 1], index: coords.length };
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= km) lo = mid;
    else hi = mid;
  }
  const t = (km - cum[lo]) / (cum[hi] - cum[lo] || 1);
  const a = coords[lo];
  const b = coords[hi];
  return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], index: hi };
}

/**
 * Endpoint positions along the line: each within ±REFINE_KM of its snapped place, strictly increasing, minimising the
 * relative error of every segment's length against the official km (plus a small pull towards the snapped place).
 */
function refine(anchors, total) {
  const candidates = anchors.map((anchor, i) => {
    if (i === 0) return [0];
    if (i === anchors.length - 1) return [total];
    const list = [];
    for (let d = -REFINE_KM; d <= REFINE_KM + 1e-9; d += STEP_KM) {
      const km = anchor + d;
      if (km > 0 && km < total) list.push(km);
    }
    return list.length ? list : [Math.min(Math.max(anchor, 0.1), total - 0.1)];
  });
  const cost = candidates.map((list) => list.map(() => Infinity));
  const from = candidates.map((list) => list.map(() => -1));
  cost[0][0] = 0;
  for (let i = 1; i < candidates.length; i++) {
    const official = POINTS[i].km;
    for (let j = 0; j < candidates[i].length; j++) {
      const here = candidates[i][j];
      const pull = PULL * (here - anchors[i]) ** 2;
      for (let k = 0; k < candidates[i - 1].length; k++) {
        const length = here - candidates[i - 1][k];
        if (length < 1 || cost[i - 1][k] === Infinity) continue;
        const c = cost[i - 1][k] + ((length - official) / official) ** 2 + pull;
        if (c < cost[i][j]) {
          cost[i][j] = c;
          from[i][j] = k;
        }
      }
    }
  }
  const last = candidates.length - 1;
  let j = cost[last].indexOf(Math.min(...cost[last]));
  if (cost[last][j] === Infinity) throw new Error("no monotonic endpoint placement");
  const out = new Array(candidates.length);
  for (let i = last; i >= 0; i--) {
    out[i] = candidates[i][j];
    j = from[i][j];
  }
  return out;
}

// ─── main ───────────────────────────────────────────────────────────

const round5 = ([lng, lat]) => [Math.round(lng * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5];

async function main() {
  const { ways, children } = await loadWays();
  const { coords, stats } = stitch(ways);
  const cum = cumulative(coords);
  const total = cum[cum.length - 1];
  const officialTotal = POINTS.slice(1).reduce((sum, point) => sum + point.km, 0);
  console.log(`relation ${RELATION}: ${ways.length} ways (${children} child relations), ${stats.pieces} pieces, ${stats.vertices} vertices`);
  console.log(`member ways total ${stats.memberKm.toFixed(1)} km; main line ${total.toFixed(1)} km; official sum ${officialTotal.toFixed(1)} km`);
  console.log(`gaps: ${stats.bridgesAdded} bridge links considered, ${stats.bridgesUsed} used on the main line (${stats.bridgedKm.toFixed(2)} km straight)`);
  console.log(`line start ${coords[0].map((x) => x.toFixed(4)).join(",")} → end ${coords[coords.length - 1].map((x) => x.toFixed(4)).join(",")}`);

  const snapped = POINTS.map((point) => snap(coords, cum, point.at));
  // Monotonic anchors (a snap that falls behind its predecessor is pushed just after it)
  const anchors = [];
  snapped.forEach((s, i) => anchors.push(i === 0 ? 0 : i === POINTS.length - 1 ? total : Math.max(s.km, anchors[i - 1] + 1)));
  const positions = refine(anchors, total);

  const endpoints = positions.map((km) => round5(pointAt(coords, cum, km).at));
  const cut = (k) => {
    const a = pointAt(coords, cum, positions[k - 1]);
    const b = pointAt(coords, cum, positions[k]);
    const inner = coords.slice(a.index, b.index);
    return [endpoints[k - 1], ...inner, endpoints[k]];
  };

  const build = (tolerance) => {
    const segments = [];
    for (let n = 1; n < POINTS.length; n++) {
      const raw = cut(n);
      const simple = douglasPeucker(raw, tolerance).map(round5);
      simple[0] = endpoints[n - 1];
      simple[simple.length - 1] = endpoints[n];
      // Drop consecutive duplicates created by rounding
      const clean = simple.filter((point, i) => i === 0 || i === simple.length - 1 || point[0] !== simple[i - 1][0] || point[1] !== simple[i - 1][1]);
      segments.push({ n, km: Math.round((positions[n] - positions[n - 1]) * 10) / 10, start: endpoints[n - 1], end: endpoints[n], coords: clean });
    }
    return JSON.stringify({
      source: "OpenStreetMap",
      license: "ODbL",
      attribution: "© OpenStreetMap contributors",
      relation: RELATION,
      generatedAt: new Date().toISOString().slice(0, 10),
      totalKm: Math.round(total * 10) / 10,
      segments,
    });
  };

  let tolerance = FIXED_TOLERANCE ?? 8;
  let json = build(tolerance);
  if (FIXED_TOLERANCE === null) {
    // Tune the tolerance so the file lands near TARGET_BYTES (never above 300 KB)
    let lo = 1;
    let hi = 200;
    for (let i = 0; i < 20; i++) {
      tolerance = (lo + hi) / 2;
      json = build(tolerance);
      if (json.length > TARGET_BYTES) lo = tolerance;
      else hi = tolerance;
    }
    tolerance = hi;
    json = build(tolerance);
  }
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, json);

  console.log("\n  n  segment                              official  computed   diff   snap-off  manual");
  for (let n = 1; n < POINTS.length; n++) {
    const official = POINTS[n].km;
    const computed = positions[n] - positions[n - 1];
    const diff = ((computed - official) / official) * 100;
    const moved = positions[n] - snapped[n].km;
    const name = `${POINTS[n - 1].en} – ${POINTS[n].en}`.padEnd(36);
    console.log(
      `${String(n).padStart(3)}  ${name} ${official.toFixed(1).padStart(7)} ${computed.toFixed(1).padStart(9)} ${`${diff >= 0 ? "+" : ""}${diff.toFixed(0)}%`.padStart(6)}  ${`${snapped[n].offKm.toFixed(1)}km/${moved >= 0 ? "+" : ""}${moved.toFixed(1)}`.padStart(12)}  ${POINTS[n].manual ? "yes" : "no"}`
    );
  }
  const points = JSON.parse(json).segments.reduce((sum, segment) => sum + segment.coords.length, 0);
  console.log(`\nwrote ${OUT}: ${(statSync(OUT).size / 1024).toFixed(1)} KB, ${points} points, tolerance ${tolerance.toFixed(1)} m`);
  console.log("snap-off = distance from the hand-placed coordinate to the line / how far refinement moved it along the line");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
