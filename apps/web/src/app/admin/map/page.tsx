"use client";

import { api } from "@together/backend/api";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import "maplibre-gl/dist/maplibre-gl.css";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Card, Loading, Notice, PageHeader } from "@/components/admin/ui";

type Point = FunctionReturnType<typeof api.adminMap.tripPoints>["points"][number];
type Phase = Point["phase"];

/** One colour per phase; live trips also pulse. */
const PHASES: { key: Phase; label: string; color: string }[] = [
  { key: "live", label: "Happening now", color: "#1f8a70" },
  { key: "upcoming", label: "Upcoming", color: "#c8862e" },
  { key: "draft", label: "Draft / planning", color: "#7a6cc2" },
  { key: "past", label: "Past", color: "#8a8f98" },
  { key: "archived", label: "Archived", color: "#c3c6cc" },
];
const COLOR = Object.fromEntries(PHASES.map((phase) => [phase.key, phase.color])) as Record<Phase, string>;

// Free vector tiles, no key (OpenFreeMap)
const STYLE = "https://tiles.openfreemap.org/styles/positron";

export default function MapPage() {
  const data = useQuery(api.adminMap.tripPoints, {});
  const [hidden, setHidden] = useState<Set<Phase>>(new Set(["archived"]));
  const [selected, setSelected] = useState<Point | null>(null);

  const points = useMemo(() => (data?.points ?? []).filter((point) => !hidden.has(point.phase)), [data, hidden]);
  const counts = useMemo(() => {
    const result = {} as Record<Phase, number>;
    for (const point of data?.points ?? []) result[point.phase] = (result[point.phase] ?? 0) + 1;
    return result;
  }, [data]);
  const countries = useMemo(() => new Set((data?.points ?? []).map((point) => point.country).filter(Boolean)).size, [data]);

  const toggle = (phase: Phase) =>
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(phase)) next.delete(phase);
      else next.add(phase);
      return next;
    });

  return (
    <>
      <PageHeader title="Trips map" subtitle={data ? `${data.points.length} trips in ${countries} countries · click a dot to open the trip` : "Every trip at its destination"} />
      {data?.capped && <Notice tone="amber">Showing the newest 3,000 trips.</Notice>}
      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <div className="relative h-[70vh] min-h-[420px] overflow-hidden rounded-lg border border-cream-200 bg-[#e9eef2]">
          {data === undefined ? <div className="absolute inset-0 grid place-items-center"><Loading /></div> : <TripsMap points={points} onSelect={setSelected} />}
          {selected && <Popup point={selected} onClose={() => setSelected(null)} />}
        </div>
        <div className="space-y-4">
          <Card title="Show">
            <ul className="space-y-1">
              {PHASES.map((phase) => (
                <li key={phase.key}>
                  <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[13px] hover:bg-cream-100">
                    <input type="checkbox" checked={!hidden.has(phase.key)} onChange={() => toggle(phase.key)} />
                    <span className="inline-block h-3 w-3 rounded-full" style={{ background: phase.color }} />
                    <span className="flex-1">{phase.label}</span>
                    <span className="text-xs text-ink-500">{counts[phase.key] ?? 0}</span>
                  </label>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Happening now" pad={false}>
            <TripList points={(data?.points ?? []).filter((point) => point.phase === "live")} onSelect={setSelected} />
          </Card>
          <Card title="Newest trips" pad={false}>
            <TripList points={[...(data?.points ?? [])].sort((a, b) => b.createdAt - a.createdAt).slice(0, 8)} onSelect={setSelected} />
          </Card>
        </div>
      </div>
    </>
  );
}

function TripList({ points, onSelect }: { points: Point[]; onSelect: (point: Point) => void }) {
  if (!points.length) return <p className="px-4 py-3 text-[13px] text-ink-500">None.</p>;
  return (
    <ul className="divide-y divide-cream-200">
      {points.map((point) => (
        <li key={point.id}>
          <button type="button" onClick={() => onSelect(point)} className="flex w-full items-center gap-2 px-4 py-2 text-start text-[13px] hover:bg-cream-100">
            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLOR[point.phase] }} />
            <span className="min-w-0 flex-1 truncate">{point.name}</span>
            <span className="shrink-0 text-xs text-ink-500">{point.destination.split(",")[0]}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Popup({ point, onClose }: { point: Point; onClose: () => void }) {
  const router = useRouter();
  return (
    <div className="absolute bottom-4 start-4 z-10 w-72 rounded-lg border border-cream-200 bg-white p-4 shadow-lg">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">{point.name}</p>
          <p className="truncate text-[13px] text-ink-500">{point.destination}</p>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="text-ink-500 hover:text-ink-900">
          ×
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px]">
        <Badge tone={point.phase === "live" ? "green" : point.phase === "upcoming" ? "amber" : "gray"}>{PHASES.find((phase) => phase.key === point.phase)?.label}</Badge>
        {point.tentative && <Badge tone="amber">tentative</Badge>}
        <span className="text-ink-500">
          {point.startDate} → {point.endDate} · {point.members} {point.members === 1 ? "person" : "people"}
        </span>
      </div>
      <button type="button" onClick={() => router.push(`/admin/trips/${point.id}`)} className="mt-3 w-full rounded-md bg-ink-900 px-3 py-2 text-[13px] font-medium text-white hover:opacity-90">
        Open trip
      </button>
    </div>
  );
}

/** MapLibre map with one GeoJSON source; dots grow with the group size, live trips get a soft halo. */
function TripsMap({ points, onSelect }: { points: Point[]; onSelect: (point: Point) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const pointsRef = useRef(points);
  const selectRef = useRef(onSelect);
  useEffect(() => {
    pointsRef.current = points;
    selectRef.current = onSelect;
  }, [points, onSelect]);

  const geojson = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: points.map((point) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [point.lng, point.lat] },
        properties: { id: point.id, color: COLOR[point.phase], live: point.phase === "live" ? 1 : 0, members: point.members },
      })),
    }),
    [points],
  );

  useEffect(() => {
    let cancelled = false;
    let map: import("maplibre-gl").Map | undefined;
    import("maplibre-gl").then((module) => {
      const maplibre = ((module as unknown as { default?: typeof module }).default ?? module) as typeof module;
      if (cancelled || !container.current) return;
      map = new maplibre.Map({ container: container.current, style: STYLE, center: [20, 30], zoom: 1.4, attributionControl: { compact: true } });
      map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
      mapRef.current = map;
      // Keep the canvas sized to its box (the side panel or window can change size)
      const observer = new ResizeObserver(() => map?.resize());
      observer.observe(container.current);
      map.once("remove", () => observer.disconnect());
      map.on("load", () => {
        if (!map) return;
        map.addSource("trips", { type: "geojson", data: geojson });
        map.addLayer({
          id: "trips-halo",
          type: "circle",
          source: "trips",
          filter: ["==", ["get", "live"], 1],
          paint: { "circle-color": ["get", "color"], "circle-opacity": 0.22, "circle-radius": ["+", 14, ["*", 1.5, ["min", ["get", "members"], 20]]] },
        });
        map.addLayer({
          id: "trips-dot",
          type: "circle",
          source: "trips",
          paint: {
            "circle-color": ["get", "color"],
            "circle-radius": ["+", 5, ["*", 0.6, ["min", ["get", "members"], 20]]],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2,
            "circle-opacity": 0.95,
          },
        });
        map.on("click", "trips-dot", (event) => {
          const id = event.features?.[0]?.properties?.id;
          const point = pointsRef.current.find((candidate) => candidate.id === id);
          if (point) selectRef.current(point);
        });
        map.on("mouseenter", "trips-dot", () => map && (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", "trips-dot", () => map && (map.getCanvas().style.cursor = ""));
        fit(maplibre, map, pointsRef.current);
      });
    });
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
    };
    // The map is created once; data changes go through setData below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const source = map?.getSource("trips") as import("maplibre-gl").GeoJSONSource | undefined;
    source?.setData(geojson);
  }, [geojson]);

  // Inline size: MapLibre's own .maplibregl-map class sets position: relative, which would collapse a class-sized box to 0 height
  return <div ref={container} style={{ position: "absolute", inset: 0 }} />;
}

function fit(maplibre: typeof import("maplibre-gl"), map: import("maplibre-gl").Map, points: Point[]) {
  if (!points.length) return;
  const bounds = new maplibre.LngLatBounds();
  for (const point of points) bounds.extend([point.lng, point.lat]);
  map.fitBounds(bounds, { padding: 60, maxZoom: 6, duration: 0 });
}
