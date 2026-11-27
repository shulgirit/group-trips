"use client";

import { type LngLat, segmentPortion, TRAIL_GEOMETRY } from "@together/shared/trail/geometry";
import { colors } from "@together/shared/tokens";
import { useMemo } from "react";

/**
 * The Israel Trail line as SVG (admin preview and trail panel): sand grey, with walked km ranges in route green.
 * West is left in every language (a map doesn't mirror). Route © OpenStreetMap contributors.
 */
export function TrailLinePreview({
  width,
  height,
  done = [],
  selected,
  onSelect,
}: {
  width: number;
  height: number;
  done?: { n: number; ranges: [number, number][] }[];
  selected?: number | null;
  onSelect?: (n: number) => void;
}) {
  const project = useMemo(() => {
    const all = TRAIL_GEOMETRY.segments.flatMap((segment) => segment.coords);
    const lngs = all.map((point) => point[0]);
    const lats = all.map((point) => point[1]);
    const [minLng, maxLng, minLat, maxLat] = [Math.min(...lngs), Math.max(...lngs), Math.min(...lats), Math.max(...lats)];
    const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const pad = 12;
    const scale = Math.min((width - pad * 2) / ((maxLng - minLng) * k), (height - pad * 2) / (maxLat - minLat));
    const offsetX = (width - (maxLng - minLng) * k * scale) / 2;
    const offsetY = (height - (maxLat - minLat) * scale) / 2;
    return (line: LngLat[]) => line.map(([lng, lat], index) => `${index ? "L" : "M"}${(offsetX + (lng - minLng) * k * scale).toFixed(1)} ${(offsetY + (maxLat - lat) * scale).toFixed(1)}`).join(" ");
  }, [width, height]);
  const base = useMemo(() => TRAIL_GEOMETRY.segments.map((segment) => ({ n: segment.n, d: project(segment.coords) })), [project]);
  const walked = useMemo(() => done.flatMap(({ n, ranges }) => ranges.map(([from, to], index) => ({ key: `${n}-${index}`, d: project(segmentPortion(n, from, to)) }))), [done, project]);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Israel National Trail">
      {base.map((line) => (
        <path
          key={line.n}
          d={line.d}
          fill="none"
          stroke={selected === line.n ? colors.ink900 : "#b9b2a3"}
          strokeWidth={selected === line.n ? 5 : 3.5}
          strokeLinecap="round"
          style={onSelect ? { cursor: "pointer" } : undefined}
          onClick={onSelect ? () => onSelect(line.n) : undefined}
        >
          <title>{`Segment ${line.n}`}</title>
        </path>
      ))}
      {walked.map((line) => (
        <path key={line.key} d={line.d} fill="none" stroke={colors.route500} strokeWidth={4.5} strokeLinecap="round" pointerEvents="none" />
      ))}
    </svg>
  );
}
