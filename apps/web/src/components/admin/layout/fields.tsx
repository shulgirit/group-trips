"use client";

import { BUILTIN_PAGES, type Label, LAYOUT_ICON_NAMES, type LayoutAction, type LayoutIconName, type LayoutSpec, VISIBILITY, type Visibility } from "@together/shared/layout/index";
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { inputClass } from "../ui";
import { LayoutIcon } from "./icons";

/** Small form pieces of the layout editor. */

export function FieldRow({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium text-ink-500">{label}</div>
      {children}
      {hint ? <div className="text-[11px] text-ink-400">{hint}</div> : null}
    </div>
  );
}

const RTL = new Set(["he", "ar"]);

/** A label in the four app languages (English is the fallback for empty ones). */
export function LabelInput({ value, onChange, multiline = false, optional = false }: { value: Label | undefined; onChange: (next: Label | undefined) => void; multiline?: boolean; optional?: boolean }) {
  const set = (locale: string, text: string) => {
    const next: Record<string, string> = { ...(value ?? {}) };
    if (text) next[locale] = text;
    else delete next[locale];
    onChange(optional && !Object.keys(next).length ? undefined : (next as Label));
  };
  return (
    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
      {(["en", "he", "ar", "es"] as const).map((locale) => (
        <label key={locale} className="flex items-start gap-1.5">
          <span className="mt-1.5 w-5 shrink-0 text-[10px] font-semibold uppercase text-ink-400">{locale}</span>
          {multiline ? (
            <textarea
              dir={RTL.has(locale) ? "rtl" : "ltr"}
              className={`${inputClass} h-24 py-1.5`}
              value={value?.[locale] ?? ""}
              onChange={(event) => set(locale, event.target.value)}
            />
          ) : (
            <input dir={RTL.has(locale) ? "rtl" : "ltr"} className={inputClass} value={value?.[locale] ?? ""} onChange={(event) => set(locale, event.target.value)} />
          )}
        </label>
      ))}
    </div>
  );
}

export function IconPicker({ value, onChange, allowNone = false }: { value: LayoutIconName | undefined; onChange: (next: LayoutIconName | undefined) => void; allowNone?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(!open)} className={`${inputClass} flex items-center gap-2 text-left`}>
        <LayoutIcon name={value} />
        <span>{value ?? "none"}</span>
      </button>
      {open && (
        <div className="mt-1 grid grid-cols-8 gap-1 rounded-md border border-cream-200 bg-white p-1.5">
          {allowNone && (
            <button type="button" title="none" onClick={() => {
                onChange(undefined);
                setOpen(false);
              }} className="flex h-8 items-center justify-center rounded text-[10px] text-ink-500 hover:bg-cream-100">
              —
            </button>
          )}
          {LAYOUT_ICON_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              title={name}
              onClick={() => {
                onChange(name);
                setOpen(false);
              }}
              className={`flex h-8 items-center justify-center rounded hover:bg-cream-100 ${value === name ? "bg-sea-100 text-sea-900" : "text-ink-700"}`}
            >
              <LayoutIcon name={name} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const VISIBILITY_LABEL: Record<Visibility, string> = { all: "Everyone", adults: "Adults (not kids)", organizers: "Organizers only", kids: "Kids only" };

export function VisibilitySelect({ value, onChange, locked = false }: { value: Visibility | undefined; onChange: (next: Visibility | undefined) => void; locked?: boolean }) {
  return (
    <select className={inputClass} value={value ?? "all"} disabled={locked} onChange={(event) => onChange(event.target.value === "all" ? undefined : (event.target.value as Visibility))}>
      {VISIBILITY.map((option) => (
        <option key={option} value={option}>
          {VISIBILITY_LABEL[option]}
        </option>
      ))}
    </select>
  );
}

const PAGE_LABEL: Record<(typeof BUILTIN_PAGES)[number], string> = {
  guide: "AI guide",
  schedule: "Schedule",
  places: "Places",
  polls: "Polls",
  expenses: "Expenses",
  documents: "Documents",
  families: "Families",
  invites: "Invite people (organizers)",
  members: "Members (organizers)",
  settings: "Trip settings",
  myTrips: "My trips",
  account: "Account",
};

/** What a button / card / More row does. */
export function ActionEditor({ value, onChange, spec, optional = false }: { value: LayoutAction | undefined; onChange: (next: LayoutAction | undefined) => void; spec: LayoutSpec; optional?: boolean }) {
  const kind = value?.kind ?? "none";
  const change = (next: string) => {
    if (next === "none") return onChange(undefined);
    if (next === "screen") return onChange({ kind: "screen", screen: spec.screens[0]?.id ?? "" });
    if (next === "page") return onChange({ kind: "page", page: "schedule" });
    if (next === "url") return onChange({ kind: "url", url: "https://" });
    if (next === "call") return onChange({ kind: "call", phone: "+972" });
    onChange({ kind: "whatsapp", phone: "+972" });
  };
  return (
    <div className="space-y-1.5">
      <select className={inputClass} value={kind} onChange={(event) => change(event.target.value)}>
        {optional && <option value="none">Nothing (not tappable)</option>}
        <option value="page">Open an app page</option>
        <option value="screen">Open a layout screen</option>
        <option value="url">Open a website (in-app browser)</option>
        <option value="call">Phone call</option>
        <option value="whatsapp">WhatsApp</option>
      </select>
      {value?.kind === "page" && (
        <select className={inputClass} value={value.page} onChange={(event) => onChange({ kind: "page", page: event.target.value as (typeof BUILTIN_PAGES)[number] })}>
          {BUILTIN_PAGES.map((page) => (
            <option key={page} value={page}>
              {PAGE_LABEL[page]}
            </option>
          ))}
        </select>
      )}
      {value?.kind === "screen" && (
        <select className={inputClass} value={value.screen} onChange={(event) => onChange({ kind: "screen", screen: event.target.value })}>
          {spec.screens.map((screen) => (
            <option key={screen.id} value={screen.id}>
              {screen.id}
            </option>
          ))}
        </select>
      )}
      {value?.kind === "url" && <input className={inputClass} value={value.url} placeholder="https://…" onChange={(event) => onChange({ kind: "url", url: event.target.value.trim() })} />}
      {(value?.kind === "call" || value?.kind === "whatsapp") && (
        <input className={inputClass} value={value.phone} placeholder="+972 50 123 4567" onChange={(event) => onChange({ ...value, phone: event.target.value })} />
      )}
      {value?.kind === "whatsapp" && (
        <input className={inputClass} value={value.text ?? ""} placeholder="Prefilled message (optional)" onChange={(event) => onChange({ ...value, text: event.target.value || undefined })} />
      )}
    </div>
  );
}

/** A JSON value edited as text; applies only when it parses. */
export function JsonArea<T>({ value, onChange, rows = 10 }: { value: T; onChange: (next: T) => void; rows?: number }) {
  const serialized = JSON.stringify(value, null, 2);
  const [text, setText] = useState(serialized);
  const [error, setError] = useState("");
  const [synced, setSynced] = useState(serialized);
  // Outside changes (another field, a reload) replace the text
  if (serialized !== synced) {
    setSynced(serialized);
    setText(serialized);
    setError("");
  }
  return (
    <div>
      <textarea
        className={`${inputClass} h-auto py-1.5 font-mono text-[11px] leading-snug`}
        rows={rows}
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          try {
            const parsed = JSON.parse(event.target.value) as T;
            setError("");
            const next = JSON.stringify(parsed, null, 2);
            setSynced(next);
            onChange(parsed);
          } catch (err) {
            setError(err instanceof Error ? err.message : "Invalid JSON");
          }
        }}
      />
      {error ? <div className="mt-1 text-[11px] text-terra-600">JSON: {error}</div> : null}
    </div>
  );
}

/**
 * A reorderable list: drag the grip (HTML5 drag and drop) or use the arrows; optional remove.
 * Keys are the caller's ids.
 */
export function SortableList<T>({
  items,
  keyOf,
  render,
  onMove,
  onRemove,
  selectedKey,
  onSelect,
}: {
  items: T[];
  keyOf: (item: T) => string;
  render: (item: T, index: number) => ReactNode;
  onMove: (from: number, to: number) => void;
  onRemove?: (index: number) => void;
  selectedKey?: string | null;
  onSelect?: (item: T, index: number) => void;
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  return (
    <ul className="space-y-0.5">
      {items.map((item, index) => {
        const key = keyOf(item);
        return (
          <li
            key={key}
            draggable
            onDragStart={(event) => {
              setDragging(index);
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", String(index));
            }}
            onDragOver={(event) => {
              if (dragging === null) return;
              event.preventDefault();
              setOver(index);
            }}
            onDragLeave={() => setOver((current) => (current === index ? null : current))}
            onDrop={(event) => {
              event.preventDefault();
              if (dragging !== null) onMove(dragging, index);
              setDragging(null);
              setOver(null);
            }}
            onDragEnd={() => {
              setDragging(null);
              setOver(null);
            }}
            className={`group flex items-center gap-1 rounded-md px-1 py-0.5 text-[13px] ${selectedKey === key ? "bg-sea-100 text-sea-900" : "hover:bg-cream-100"} ${
              over === index && dragging !== index ? "ring-1 ring-sea-500" : ""
            } ${dragging === index ? "opacity-40" : ""}`}
          >
            <GripVertical size={13} className="shrink-0 cursor-grab text-ink-300" aria-hidden />
            <button type="button" className="min-w-0 flex-1 truncate py-0.5 text-left" onClick={() => onSelect?.(item, index)}>
              {render(item, index)}
            </button>
            <span className="flex shrink-0 items-center opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
              <IconButton label="Move up" disabled={index === 0} onClick={() => onMove(index, index - 1)}>
                <ArrowUp size={12} />
              </IconButton>
              <IconButton label="Move down" disabled={index === items.length - 1} onClick={() => onMove(index, index + 1)}>
                <ArrowDown size={12} />
              </IconButton>
              {onRemove && (
                <IconButton label="Remove" onClick={() => onRemove(index)}>
                  <Trash2 size={12} />
                </IconButton>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="rounded p-1 text-ink-500 hover:bg-white hover:text-ink-900 disabled:opacity-30">
      {children}
    </button>
  );
}
