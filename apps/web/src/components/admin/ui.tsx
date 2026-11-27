"use client";

import { ConvexError } from "convex/values";
import { ArrowDown, ArrowUp, Loader2 } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useMemo, useState } from "react";

/** Admin panel primitives: dense, quiet, English-only. */

export const SERIES = { primary: "#3b6fb6", secondary: "#c8862e" } as const;

// ─── formatting ────────────────────────────────────────────────────

export const fmtNum = (n: number) => n.toLocaleString("en-US");
export const fmtUsd = (n: number) => (n < 1 && n > 0 ? `$${n.toFixed(3)}` : `$${n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`);
export const fmtPct = (n: number | null) => (n === null ? "—" : `${(n * 100).toFixed(n > 0 && n < 0.1 ? 1 : 0)}%`);
export const fmtDate = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—";
export const fmtDateTime = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

export function fmtAgo(ms: number | null | undefined): string {
  if (!ms) return "never";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(ms);
}

/** The server's error code (ConvexError {code, detail}) as a short message. */
export function errorText(error: unknown): string {
  if (error instanceof ConvexError) {
    const data = error.data as { code?: string; detail?: string } | string;
    if (typeof data === "string") return data;
    return [data.code, data.detail].filter(Boolean).join(": ");
  }
  return error instanceof Error ? error.message.replace(/^\[CONVEX[^\]]*\]\s*/, "").split("\n")[0] : String(error);
}

// ─── layout pieces ─────────────────────────────────────────────────

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="truncate text-xl font-semibold tracking-tight text-ink-900">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-ink-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = "", pad = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`rounded-lg border border-cream-200 bg-white ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2 border-b border-cream-200 px-4 py-2.5">
          <h2 className="text-[13px] font-semibold text-ink-900">{title}</h2>
          {actions}
        </header>
      )}
      <div className={pad ? "p-4" : ""}>{children}</div>
    </section>
  );
}

export function Kpi({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-lg border border-cream-200 bg-white px-4 py-3">
      <p className="text-xs font-medium text-ink-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-ink-900">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-ink-500">{hint}</p>}
    </div>
  );
}

const TONES = {
  gray: "bg-cream-100 text-ink-700",
  green: "bg-route-100 text-route-700",
  amber: "bg-brass-100 text-brass-600",
  red: "bg-terra-100 text-terra-600",
  blue: "bg-sea-100 text-sea-600",
} as const;

export function Badge({ children, tone = "gray" }: { children: ReactNode; tone?: keyof typeof TONES }) {
  return <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium ${TONES[tone]}`}>{children}</span>;
}

export const statusTone = (status: string): keyof typeof TONES =>
  status === "active" ? "green" : status === "draft" || status === "tentative" ? "amber" : status === "archived" ? "gray" : status === "open" ? "red" : "blue";

export function Button({
  children,
  onClick,
  variant = "default",
  disabled,
  type = "button",
  busy,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "default" | "primary" | "danger" | "ghost";
  disabled?: boolean;
  type?: "button" | "submit";
  busy?: boolean;
  title?: string;
}) {
  const styles = {
    default: "border border-cream-300 bg-white text-ink-900 hover:bg-cream-50",
    primary: "border border-sea-900 bg-sea-900 text-white hover:bg-sea-700",
    danger: "border border-terra-200 bg-white text-terra-600 hover:bg-terra-100",
    ghost: "border border-transparent text-ink-700 hover:bg-cream-100",
  }[variant];
  return (
    <button
      type={type}
      title={title}
      onClick={onClick}
      disabled={disabled || busy}
      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${styles}`}
    >
      {busy && <Loader2 size={14} className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export const inputClass =
  "h-8 w-full rounded-md border border-cream-300 bg-white px-2.5 text-[13px] text-ink-900 outline-none placeholder:text-ink-400 focus:border-sea-500";

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-ink-500">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-ink-400">{hint}</span>}
    </label>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-sm text-ink-500" aria-busy>
      <Loader2 size={16} className="animate-spin" aria-hidden /> {label}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-ink-500">{children}</p>;
}

export function Notice({ children, tone = "gray" }: { children: ReactNode; tone?: "gray" | "red" | "amber" }) {
  const style = tone === "red" ? "border-terra-200 bg-terra-100 text-terra-600" : tone === "amber" ? "border-brass-300 bg-brass-100 text-brass-600" : "border-cream-200 bg-cream-50 text-ink-700";
  return <div className={`rounded-md border px-3 py-2 text-[13px] ${style}`}>{children}</div>;
}

export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: { key: K; label: string; disabled?: boolean; count?: number }[]; value: K; onChange: (key: K) => void }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-cream-200">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          role="tab"
          type="button"
          aria-selected={value === tab.key}
          disabled={tab.disabled}
          onClick={() => onChange(tab.key)}
          className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[13px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
            value === tab.key ? "border-sea-900 text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900"
          }`}
        >
          {tab.label}
          {tab.count !== undefined && <span className="ml-1.5 text-ink-400 tabular-nums">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function KeyValues({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(110px,auto)_1fr] gap-x-4 gap-y-1.5 text-[13px]">
      {rows.map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="text-ink-500">{key}</dt>
          <dd className="min-w-0 break-words text-ink-900">{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export const linkClass = "text-sea-600 underline-offset-2 hover:underline";

export function A({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={linkClass}>
      {children}
    </Link>
  );
}

// ─── data table ────────────────────────────────────────────────────

export interface Column<T> {
  key: string;
  label: string;
  render: (row: T) => ReactNode;
  /** Sort value; columns without one aren't sortable */
  sort?: (row: T) => string | number | null;
  align?: "right";
  className?: string;
}

/** A sortable, client-side table (the server already bounded the rows). */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  initialSort,
  empty = "Nothing here.",
  onRowClick,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  initialSort?: { key: string; dir: "asc" | "desc" };
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
}) {
  const [sort, setSort] = useState(initialSort ?? null);
  const sorted = useMemo(() => {
    const column = sort && columns.find((c) => c.key === sort.key);
    if (!column?.sort) return rows;
    const get = column.sort;
    return [...rows].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      if (x === y) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return (x < y ? -1 : 1) * (sort!.dir === "asc" ? 1 : -1);
    });
  }, [rows, columns, sort]);

  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-cream-200 text-left text-xs text-ink-500">
            {columns.map((column) => {
              const active = sort?.key === column.key;
              return (
                <th key={column.key} className={`whitespace-nowrap px-3 py-2 font-medium ${column.align === "right" ? "text-right" : ""}`}>
                  {column.sort ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 hover:text-ink-900"
                      onClick={() => setSort({ key: column.key, dir: active && sort.dir === "desc" ? "asc" : "desc" })}
                    >
                      {column.label}
                      {active && (sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                    </button>
                  ) : (
                    column.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={`border-b border-cream-100 last:border-0 ${onRowClick ? "cursor-pointer hover:bg-cream-50" : ""}`}
            >
              {columns.map((column) => (
                <td key={column.key} className={`px-3 py-2 align-top ${column.align === "right" ? "text-right tabular-nums" : ""} ${column.className ?? ""}`}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
