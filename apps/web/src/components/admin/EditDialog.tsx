"use client";

import { X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button, errorText, Field, inputClass, Notice } from "./ui";

export interface EditField {
  key: string;
  label: string;
  type?: "text" | "number" | "date" | "time" | "textarea" | "select" | "checkbox";
  options?: string[];
  hint?: string;
}

type Values = Record<string, string | number | boolean | null>;

/**
 * A small form in a modal. Only changed fields are passed to onSave; numbers are parsed, empty number → null.
 */
export function EditDialog({
  open,
  title,
  fields,
  initial,
  onSave,
  onClose,
}: {
  open: boolean;
  title: string;
  fields: EditField[];
  initial: Values;
  onSave: (changes: Values) => Promise<unknown>;
  onClose: () => void;
}) {
  return open ? <Body title={title} fields={fields} initial={initial} onSave={onSave} onClose={onClose} /> : null;
}

function Body({ title, fields, initial, onSave, onClose }: Omit<Parameters<typeof EditDialog>[0], "open">) {
  const titleId = useId();
  const [values, setValues] = useState<Values>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const changes: Values = {};
    for (const field of fields) {
      let value = values[field.key];
      if (field.type === "number") value = value === "" || value === null ? null : Number(value);
      if (value !== initial[field.key]) changes[field.key] = value;
    }
    if (!Object.keys(changes).length) return onClose();
    setBusy(true);
    setError("");
    try {
      await onSave(changes);
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-modal aria-labelledby={titleId} className="fixed inset-0 z-[60] flex items-center justify-center bg-ink-900/40 px-4" onClick={() => !busy && onClose()}>
      <form className="w-full max-w-md rounded-lg border border-cream-200 bg-white p-5 shadow-[var(--shadow-float)]" onClick={(event) => event.stopPropagation()} onSubmit={save}>
        <div className="mb-4 flex items-center justify-between">
          <h2 id={titleId} className="text-[15px] font-semibold text-ink-900">
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-ink-500 hover:text-ink-900">
            <X size={18} />
          </button>
        </div>
        <div className="space-y-3">
          {fields.map((field) => {
            const value = values[field.key];
            const set = (next: string | boolean) => setValues((current) => ({ ...current, [field.key]: next }));
            if (field.type === "checkbox")
              return (
                <label key={field.key} className="flex items-center gap-2 text-[13px] text-ink-900">
                  <input type="checkbox" checked={Boolean(value)} onChange={(event) => set(event.target.checked)} />
                  {field.label}
                </label>
              );
            return (
              <Field key={field.key} label={field.label} hint={field.hint}>
                {field.type === "textarea" ? (
                  <textarea className={`${inputClass} h-24 py-1.5`} value={String(value ?? "")} onChange={(event) => set(event.target.value)} />
                ) : field.type === "select" ? (
                  <select className={inputClass} value={String(value ?? "")} onChange={(event) => set(event.target.value)}>
                    {field.options?.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className={inputClass}
                    type={field.type ?? "text"}
                    step={field.type === "number" ? "any" : undefined}
                    value={value === null || value === undefined ? "" : String(value)}
                    onChange={(event) => set(event.target.value)}
                  />
                )}
              </Field>
            );
          })}
        </div>
        {error && (
          <div className="mt-3">
            <Notice tone="red">{error}</Notice>
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" busy={busy}>
            Save
          </Button>
        </div>
      </form>
    </div>
  );
}
