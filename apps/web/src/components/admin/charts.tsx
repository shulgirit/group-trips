"use client";

import { useState } from "react";
import { SERIES } from "./ui";

/**
 * Hand-rolled SVG charts for the admin panel (no chart dependency). One y-axis, thin marks, a recessive grid,
 * hover tooltips, and a legend whenever there is more than one series.
 */

export interface Series {
  key: string;
  label: string;
  color: string;
}

const H = 180;
const PAD = { top: 8, right: 8, bottom: 22, left: 40 };

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * exp >= value / 1) ?? 10;
  return step * exp;
}

const shortDay = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`);
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
};

function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-3 text-xs text-ink-700">
      {series.map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
          {s.label}
        </span>
      ))}
    </div>
  );
}

type Row = { day: string } & Record<string, number | string>;

/**
 * Daily bars (stacked when several series). `format` formats values in the axis and tooltip.
 */
export function DailyBars({
  rows,
  series,
  format = (n) => n.toLocaleString("en-US"),
  ariaLabel,
}: {
  rows: Row[];
  series: Series[];
  format?: (n: number) => string;
  ariaLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 720;
  const innerW = width - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const totals = rows.map((row) => series.reduce((sum, s) => sum + Number(row[s.key] ?? 0), 0));
  const max = niceMax(Math.max(0, ...totals));
  const slot = innerW / Math.max(1, rows.length);
  const barW = Math.max(2, Math.min(28, slot - 2));
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const ticks = [0, max / 2, max];
  const labelEvery = Math.ceil(rows.length / 8);

  return (
    <div className="relative">
      <Legend series={series} />
      <svg viewBox={`0 0 ${width} ${H}`} className="h-auto w-full" role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="#e7eae4" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="#6b6a66">
              {format(tick)}
            </text>
          </g>
        ))}
        {rows.map((row, index) => {
          const x = PAD.left + index * slot + (slot - barW) / 2;
          let base = 0;
          return (
            <g key={row.day}>
              {series.map((s, si) => {
                const value = Number(row[s.key] ?? 0);
                if (value <= 0) return null;
                const top = y(base + value);
                const bottom = y(base);
                base += value;
                // 2px surface gap between stacked segments
                const gap = si > 0 ? 1 : 0;
                const h = Math.max(1, bottom - top - gap);
                return <rect key={s.key} x={x} y={top} width={barW} height={h} rx={Math.min(2, barW / 2)} fill={s.color} opacity={hover === null || hover === index ? 1 : 0.55} />;
              })}
              {index % labelEvery === 0 && (
                <text x={x + barW / 2} y={H - 6} textAnchor="middle" fontSize={10} fill="#6b6a66">
                  {shortDay(row.day)}
                </text>
              )}
              {/* Hit target: the whole column */}
              <rect x={PAD.left + index * slot} y={PAD.top} width={slot} height={innerH} fill="transparent" onMouseEnter={() => setHover(index)} />
            </g>
          );
        })}
      </svg>
      {hover !== null && rows[hover] && (
        <div
          className="pointer-events-none absolute top-6 z-10 rounded-md border border-cream-200 bg-white px-2.5 py-1.5 text-xs shadow-[var(--shadow-float)]"
          style={{ left: `${Math.min(80, ((PAD.left + hover * slot) / width) * 100)}%` }}
        >
          <p className="font-medium text-ink-900">{shortDay(rows[hover].day)}</p>
          {series.map((s) => (
            <p key={s.key} className="flex items-center gap-1.5 text-ink-700">
              <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} aria-hidden />
              {s.label}: <span className="tabular-nums">{format(Number(rows[hover][s.key] ?? 0))}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/** Daily line (single series) with a crosshair tooltip. */
export function DailyLine({ rows, valueKey, label, format = (n) => n.toLocaleString("en-US") }: { rows: Row[]; valueKey: string; label: string; format?: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 720;
  const innerW = width - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const values = rows.map((row) => Number(row[valueKey] ?? 0));
  const max = niceMax(Math.max(0, ...values));
  const x = (i: number) => PAD.left + (rows.length <= 1 ? innerW / 2 : (i / (rows.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const path = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const labelEvery = Math.ceil(rows.length / 8);
  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-label={label}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const px = ((event.clientX - box.left) / box.width) * width;
          const index = Math.round(((px - PAD.left) / innerW) * (rows.length - 1));
          setHover(Math.max(0, Math.min(rows.length - 1, index)));
        }}
      >
        {[0, max / 2, max].map((tick) => (
          <g key={tick}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="#e7eae4" />
            <text x={PAD.left - 6} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="#6b6a66">
              {format(tick)}
            </text>
          </g>
        ))}
        {rows.map((row, i) =>
          i % labelEvery === 0 ? (
            <text key={row.day} x={x(i)} y={H - 6} textAnchor="middle" fontSize={10} fill="#6b6a66">
              {shortDay(row.day)}
            </text>
          ) : null
        )}
        <path d={path} fill="none" stroke={SERIES.primary} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} stroke="#a9a59c" strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(values[hover])} r={4} fill={SERIES.primary} stroke="#fff" strokeWidth={2} />
          </>
        )}
      </svg>
      {hover !== null && rows[hover] && (
        <div
          className="pointer-events-none absolute top-2 z-10 rounded-md border border-cream-200 bg-white px-2.5 py-1.5 text-xs shadow-[var(--shadow-float)]"
          style={{ left: `${Math.min(80, (x(hover) / width) * 100)}%` }}
        >
          <p className="font-medium text-ink-900">{shortDay(rows[hover].day)}</p>
          <p className="text-ink-700">
            {label}: <span className="tabular-nums">{format(values[hover])}</span>
          </p>
        </div>
      )}
    </div>
  );
}

/** Ranked horizontal bars with the value printed (a label list, not an axis chart). */
export function BarList({ rows, format = (n) => n.toLocaleString("en-US"), max: limit = 12 }: { rows: { label: string; value: number }[]; format?: (n: number) => string; max?: number }) {
  if (!rows.length) return <p className="py-4 text-center text-sm text-ink-500">No data yet.</p>;
  const shown = rows.slice(0, limit);
  const top = Math.max(...shown.map((row) => row.value), 1);
  return (
    <ul className="space-y-1.5">
      {shown.map((row) => (
        <li key={row.label} className="grid grid-cols-[minmax(70px,140px)_1fr_auto] items-center gap-2 text-[13px]" title={`${row.label}: ${format(row.value)}`}>
          <span className="truncate text-ink-700">{row.label}</span>
          <span className="h-2.5 overflow-hidden rounded-sm bg-cream-100">
            <span className="block h-full rounded-sm" style={{ width: `${(row.value / top) * 100}%`, background: SERIES.primary }} />
          </span>
          <span className="tabular-nums text-ink-900">{format(row.value)}</span>
        </li>
      ))}
      {rows.length > limit && <li className="text-xs text-ink-400">+{rows.length - limit} more</li>}
    </ul>
  );
}

/** Cohort heat table: one sequential hue, light → dark. */
export function CohortTable({ cohorts }: { cohorts: { week: string; size: number; weeks: (number | null)[] }[] }) {
  if (!cohorts.length) return <p className="py-4 text-center text-sm text-ink-500">No activity tracked yet.</p>;
  const n = Math.max(...cohorts.map((c) => c.weeks.length));
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0.5 text-xs">
        <thead>
          <tr className="text-ink-500">
            <th className="px-2 py-1 text-left font-medium">Sign-up week</th>
            <th className="px-2 py-1 text-right font-medium">Users</th>
            {Array.from({ length: n }, (_, k) => (
              <th key={k} className="px-2 py-1 text-center font-medium">
                W{k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cohorts.map((cohort) => (
            <tr key={cohort.week}>
              <td className="whitespace-nowrap px-2 py-1 text-ink-700">{shortDay(cohort.week)}</td>
              <td className="px-2 py-1 text-right tabular-nums text-ink-900">{cohort.size}</td>
              {cohort.weeks.map((rate, k) => (
                <td
                  key={k}
                  className="rounded-sm px-2 py-1 text-center tabular-nums"
                  style={
                    rate === null || !cohort.size
                      ? { color: "#a9a59c" }
                      : { background: `rgba(59, 111, 182, ${0.08 + rate * 0.85})`, color: rate > 0.5 ? "#fff" : "#0f1b2d" }
                  }
                  title={rate === null ? "not yet" : `${Math.round(rate * 100)}% active in week ${k}`}
                >
                  {rate === null || !cohort.size ? "·" : `${Math.round(rate * 100)}%`}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
