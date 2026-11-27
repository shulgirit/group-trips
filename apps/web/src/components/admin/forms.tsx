"use client";

import { Check as CheckIcon, X } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { Glyph } from "@/components/ui/Icon";
import { Button, errorText, inputClass, Notice } from "./ui";

/**
 * Admin form building blocks: a modal shell that owns busy / error state, and labelled inputs.
 * Text inputs use dir="auto" so Hebrew and Arabic content types right-to-left inside the English panel.
 */

export function FormDialog({
  title,
  subtitle,
  onClose,
  onSubmit,
  children,
  wide,
  submitLabel = "Save",
  footer,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  /** Throws to show an error; resolves to close (return false to stay open) */
  onSubmit: () => Promise<unknown>;
  children: ReactNode;
  wide?: boolean;
  submitLabel?: string;
  footer?: ReactNode;
}) {
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await onSubmit();
      if (result !== false) onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-modal aria-labelledby={titleId} className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-ink-900/40 px-4 py-10" onClick={() => !busy && onClose()}>
      <form
        className={`w-full ${wide ? "max-w-3xl" : "max-w-lg"} rounded-lg border border-cream-200 bg-white shadow-[var(--shadow-float)]`}
        onClick={(event) => event.stopPropagation()}
        onSubmit={submit}
      >
        <div className="flex items-start justify-between gap-3 border-b border-cream-200 px-5 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[15px] font-semibold text-ink-900">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-xs text-ink-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="mt-0.5 text-ink-500 hover:text-ink-900">
            <X size={18} />
          </button>
        </div>
        <div className="space-y-3 px-5 py-4">{children}</div>
        {error && (
          <div className="px-5 pb-3">
            <Notice tone="red">{error}</Notice>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-cream-200 px-5 py-3">
          <div className="min-w-0 text-xs text-ink-500">{footer}</div>
          <div className="flex shrink-0 gap-2">
            <Button onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" busy={busy}>
              {submitLabel}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

function Label({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="block min-w-0">
      <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium text-ink-500">
        {label}
      </label>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-ink-400">{hint}</span>}
    </div>
  );
}

export function Text({
  label,
  value,
  onChange,
  hint,
  placeholder,
  required,
  maxLength,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
  type?: "text" | "url" | "date" | "time" | "datetime-local";
}) {
  const id = useId();
  return (
    <Label label={label} hint={hint} htmlFor={id}>
      <input
        id={id}
        className={inputClass}
        type={type}
        dir={type === "text" ? "auto" : undefined}
        value={value}
        placeholder={placeholder}
        required={required}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
      />
    </Label>
  );
}

export function Area({ label, value, onChange, hint, rows = 4, maxLength }: { label: string; value: string; onChange: (value: string) => void; hint?: ReactNode; rows?: number; maxLength?: number }) {
  const id = useId();
  return (
    <Label
      label={label}
      htmlFor={id}
      hint={
        maxLength ? (
          <>
            {hint} {hint && "· "}
            {value.length}/{maxLength}
          </>
        ) : (
          hint
        )
      }
    >
      <textarea id={id} dir="auto" rows={rows} className={`${inputClass} h-auto py-1.5 leading-relaxed`} value={value} maxLength={maxLength} onChange={(event) => onChange(event.target.value)} />
    </Label>
  );
}

/** A number field kept as text while typing; empty = null. */
export function Num({ label, value, onChange, hint, step = "any", min, max }: { label: string; value: string; onChange: (value: string) => void; hint?: ReactNode; step?: string; min?: number; max?: number }) {
  const id = useId();
  return (
    <Label label={label} hint={hint} htmlFor={id}>
      <input id={id} className={inputClass} type="number" inputMode="decimal" step={step} min={min} max={max} value={value} onChange={(event) => onChange(event.target.value)} />
    </Label>
  );
}

export const numOrNull = (text: string) => (text.trim() === "" ? null : Number(text));
export const numText = (value: number | null | undefined) => (value === null || value === undefined ? "" : String(value));

export function Select<V extends string>({ label, value, onChange, options, hint }: { label: string; value: V; onChange: (value: V) => void; options: { value: V; label: string }[]; hint?: ReactNode }) {
  const id = useId();
  return (
    <Label label={label} hint={hint} htmlFor={id}>
      <select id={id} className={inputClass} value={value} onChange={(event) => onChange(event.target.value as V)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Label>
  );
}

export function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (value: boolean) => void; hint?: ReactNode }) {
  return (
    <label className="flex items-start gap-2 text-[13px] text-ink-900">
      <input type="checkbox" className="mt-0.5" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        {label}
        {hint && <span className="block text-[11px] text-ink-400">{hint}</span>}
      </span>
    </label>
  );
}

/** Toggle chips for picking several values. */
export function MultiPick<V extends string>({ label, value, onChange, options, hint }: { label: string; value: V[]; onChange: (value: V[]) => void; options: { value: V; label: ReactNode }[]; hint?: ReactNode }) {
  return (
    <Label label={label} hint={hint}>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {options.map((option) => {
          const on = value.includes(option.value);
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((item) => item !== option.value) : [...value, option.value])}
              className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px] transition ${on ? "border-sea-900 bg-sea-900 text-white" : "border-cream-300 bg-white text-ink-700 hover:bg-cream-50"}`}
            >
              {on && <CheckIcon size={12} aria-hidden />}
              {option.label}
            </button>
          );
        })}
      </div>
    </Label>
  );
}

/** Pick a stored glyph key from a few, or type any key (legacy emoji included). */
export function GlyphPick({ label, value, onChange, keys, allowNone, hint }: { label: string; value: string; onChange: (value: string) => void; keys: string[]; allowNone?: boolean; hint?: ReactNode }) {
  const id = useId();
  return (
    <Label label={label} hint={hint} htmlFor={id}>
      <div className="flex flex-wrap items-center gap-1.5">
        {allowNone && (
          <button type="button" aria-pressed={!value} onClick={() => onChange("")} className={`h-8 rounded-md border px-2 text-[12px] ${!value ? "border-sea-900 bg-sea-900 text-white" : "border-cream-300 text-ink-700"}`}>
            None
          </button>
        )}
        {keys.map((key) => (
          <button
            key={key}
            type="button"
            title={key}
            aria-label={key}
            aria-pressed={value === key}
            onClick={() => onChange(key)}
            className={`flex h-8 w-8 items-center justify-center rounded-md border ${value === key ? "border-sea-900 bg-sea-900 text-white" : "border-cream-300 text-ink-700 hover:bg-cream-50"}`}
          >
            <Glyph value={key} size={16} />
          </button>
        ))}
        <input id={id} className={`${inputClass} w-28`} dir="auto" value={value} onChange={(event) => onChange(event.target.value)} aria-label={`${label} key`} />
      </div>
    </Label>
  );
}

export function Row({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  const grid = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-4" }[cols];
  return <div className={`grid gap-3 ${grid}`}>{children}</div>;
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-md border border-cream-200 p-3">
      <legend className="px-1 text-xs font-semibold text-ink-700">{title}</legend>
      {children}
    </fieldset>
  );
}

/** Only the keys whose value differs from the initial one (deep compare via JSON). */
export function changed<T extends Record<string, unknown>>(initial: T, next: T): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(next) as (keyof T)[]) {
    if (JSON.stringify(next[key]) !== JSON.stringify(initial[key])) out[key] = next[key];
  }
  return out;
}

export const uid = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
