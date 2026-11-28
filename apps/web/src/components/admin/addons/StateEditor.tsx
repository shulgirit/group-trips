"use client";

import {
  type AddonContext,
  type AddonEntry,
  type AddonManifest,
  ADDONS,
  type AddonsState,
  addAddon,
  addonManifest,
  BUILTIN_PARTS,
  type BuiltinEntry,
  compileLayout,
  normalizeState,
  removeAddon,
  type SettingField,
  type Where,
  WHERE_NAMES,
} from "@together/shared/addons/index";
import { type Label, labelText } from "@together/shared/layout/index";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Badge, Button, inputClass } from "../ui";
import { LabelInput } from "../layout/fields";
import { LayoutIcon } from "../layout/icons";

/**
 * Edits an add-on state: a card per add-on (on/off, settings, where it appears), the built-in parts (hide, rename,
 * tab or More) and the tab order. Used for a trip's draft (trip page → Add-ons) and a client's starting setup.
 * `baseline` marks what changed since then ("added in draft", "changed").
 */

const clone = (state: AddonsState): AddonsState => normalizeState(JSON.parse(JSON.stringify(state)));

export function StateEditor({
  state,
  onChange,
  context,
  baseline,
  title = "Add-ons",
  hint,
  extra,
}: {
  state: AddonsState;
  onChange: (next: AddonsState) => void;
  context: AddonContext;
  baseline?: AddonsState | null;
  title?: string;
  hint?: ReactNode;
  /** Rendered under an add-on's card (e.g. the route's data panel) */
  extra?: (entry: AddonEntry) => ReactNode;
}) {
  const update = (fn: (draft: AddonsState) => void) => {
    const next = clone(state);
    fn(next);
    onChange(normalizeState(next));
  };
  const available = ADDONS.filter((manifest) => !state.addons.some((entry) => entry.id === manifest.id));
  const [adding, setAdding] = useState(false);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        <div className="relative">
          <Button onClick={() => setAdding(!adding)} disabled={!available.length}>
            <Plus size={13} /> Add add-on
          </Button>
          {adding && (
            <div className="absolute right-0 top-9 z-20 w-72 rounded-md border border-cream-200 bg-white py-1 shadow-[var(--shadow-float)]">
              {available.map((manifest) => (
                <button
                  key={manifest.id}
                  type="button"
                  className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-cream-50"
                  onClick={() => {
                    setAdding(false);
                    onChange(addAddon(state, manifest.id));
                  }}
                >
                  <LayoutIcon name={manifest.icon} />
                  <span>
                    <span className="block text-[13px] font-medium">
                      {manifest.name} {manifest.status === "beta" && <Badge tone="amber">beta</Badge>}
                    </span>
                    <span className="block text-[11px] text-ink-500">{manifest.description}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {hint}
      {state.addons.length === 0 && <p className="rounded-lg border border-dashed border-cream-300 p-4 text-[13px] text-ink-500">No add-ons: the standard app. Add one to give this trip more.</p>}
      {state.addons.map((entry, index) => {
        const manifest = addonManifest(entry.id);
        const before = baseline?.addons.find((other) => other.id === entry.id);
        return (
          <div key={entry.id} className="space-y-2">
            {manifest ? (
              <AddonCard
                entry={entry}
                manifest={manifest}
                context={context}
                status={!baseline ? null : !before ? "added in draft" : JSON.stringify(before) !== JSON.stringify(entry) ? "changed" : null}
                onChange={(next) => update((draft) => (draft.addons[index] = next))}
                onRemove={() => onChange(removeAddon(state, entry.id))}
              />
            ) : (
              <div className="rounded-lg border border-cream-200 bg-white p-3 text-[13px] text-ink-500">
                Unknown add-on &quot;{entry.id}&quot; (made by a newer version of the panel). It is kept but not shown.
              </div>
            )}
            {extra?.(entry)}
          </div>
        );
      })}

      <BuiltinsCard state={state} baseline={baseline ?? null} update={update} />
      <TabOrderCard state={state} context={context} update={update} />
    </div>
  );
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full px-0.5 transition ${on ? "bg-sea-600" : "bg-cream-300"}`}
    >
      <span className={`h-5 w-5 rounded-full bg-white shadow transition ${on ? "translate-x-5" : ""}`} />
    </button>
  );
}

/** "tab "Map" · tab "Outings" · card on Now" */
export function showsAs(entry: AddonEntry, manifest: AddonManifest): string {
  const parts = entry.placements
    .filter((placement) => placement.where !== "off")
    .map((placement) => {
      const surface = manifest.surfaces.find((candidate) => candidate.id === placement.surface);
      const name = surface?.name ?? placement.surface;
      return placement.where === "tab" ? `tab "${name}"` : placement.where === "now" ? "cards on Now" : `More row "${name}"`;
    });
  return parts.length ? parts.join(" · ") : "nowhere (every part is hidden)";
}

function AddonCard({
  entry,
  manifest,
  context,
  status,
  onChange,
  onRemove,
}: {
  entry: AddonEntry;
  manifest: AddonManifest;
  context: AddonContext;
  status: string | null;
  onChange: (next: AddonEntry) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(true);
  const set = (key: string, value: unknown) => onChange({ ...entry, config: { ...entry.config, [key]: value } });
  const setWhere = (surface: string, where: Where) => onChange({ ...entry, placements: entry.placements.map((p) => (p.surface === surface ? { ...p, where } : p)) });
  return (
    <section className={`rounded-lg border bg-white ${entry.enabled ? "border-cream-200" : "border-dashed border-cream-300 opacity-80"}`}>
      <header className="flex flex-wrap items-center gap-3 p-3">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sea-100 text-sea-600">
            <LayoutIcon name={manifest.icon} size={18} />
          </span>
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-1.5 text-[14px] font-semibold">
              {manifest.name}
              <span className="text-[12px] font-normal text-ink-400">v{entry.version}</span>
              {entry.version < manifest.version && <Badge tone="blue">v{manifest.version} on publish</Badge>}
              {manifest.status === "beta" && <Badge tone="amber">beta</Badge>}
              {status && <Badge tone={status === "changed" ? "blue" : "green"}>{status}</Badge>}
            </span>
            <span className="block truncate text-[12px] text-ink-500">Shows as: {showsAs(entry, manifest)}</span>
          </span>
          {open ? <ChevronDown size={15} className="shrink-0 text-ink-400" /> : <ChevronRight size={15} className="shrink-0 text-ink-400" />}
        </button>
        <span className="flex items-center gap-2 text-[12px] text-ink-500">
          {entry.enabled ? "On" : "Off"}
          <Toggle on={entry.enabled} onChange={(on) => onChange({ ...entry, enabled: on })} label={`${manifest.name} on`} />
        </span>
      </header>
      {open && (
        <div className="grid gap-4 border-t border-cream-200 p-3 md:grid-cols-2">
          <div className="space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">Settings</div>
            {manifest.settings.map((field) => (
              <SettingInput key={field.key} field={field} value={entry.config[field.key]} context={context} onChange={(value) => set(field.key, value)} />
            ))}
          </div>
          <div className="space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">Where it appears</div>
            {manifest.surfaces.map((surface) => {
              const where = entry.placements.find((p) => p.surface === surface.id)?.where ?? surface.default;
              return (
                <label key={surface.id} className="flex items-center justify-between gap-2 text-[13px]">
                  <span>{surface.name}</span>
                  <select className={`${inputClass} w-44`} value={where} onChange={(event) => setWhere(surface.id, event.target.value as Where)}>
                    {surface.allowed.map((option) => (
                      <option key={option} value={option}>
                        {surface.labels?.[option] ?? WHERE_NAMES[option]}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
            <p className="text-[11px] text-ink-400">Turning an add-on off hides it; its data stays. Needs app renderer v{manifest.renderer}.</p>
            <div className="pt-2">
              <Button variant="ghost" onClick={onRemove}>
                <Trash2 size={13} /> Remove {manifest.name}
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function SettingInput({ field, value, context, onChange }: { field: SettingField; value: unknown; context: AddonContext; onChange: (value: unknown) => void }) {
  const hint = field.help ? <span className="block text-[11px] text-ink-400">{field.help}</span> : null;
  switch (field.kind) {
    case "boolean":
      return (
        <div className="flex items-start justify-between gap-3">
          <span className="text-[13px]">
            {field.label}
            {hint}
          </span>
          <Toggle on={value === true} onChange={onChange} label={field.label} />
        </div>
      );
    case "select": {
      const options =
        field.dynamic === "routes"
          ? [{ value: "", label: "Default route" }, ...(context.routes ?? []).map((route) => ({ value: route.id, label: `${labelText(route.title, "en")} · ${route.segments} segments · ${route.stages} stages` }))]
          : field.options;
      return (
        <label className="block text-[13px]">
          {field.label}
          <select className={`${inputClass} mt-1`} value={String(value ?? field.default)} onChange={(event) => onChange(event.target.value)}>
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {hint}
        </label>
      );
    }
    case "number":
      return (
        <label className="block text-[13px]">
          {field.label}
          <input
            type="number"
            className={`${inputClass} mt-1 w-32`}
            min={field.min}
            max={field.max}
            value={typeof value === "number" ? value : field.default}
            onChange={(event) => event.target.value !== "" && onChange(Number(event.target.value))}
          />
          {hint}
        </label>
      );
    case "text":
      return (
        <label className="block text-[13px]">
          {field.label}
          {field.multiline ? (
            <textarea dir="auto" className={`${inputClass} mt-1 h-28 py-1.5`} maxLength={field.maxLength} value={String(value ?? "")} onChange={(event) => onChange(event.target.value)} />
          ) : (
            <input dir="auto" className={`${inputClass} mt-1`} maxLength={field.maxLength} value={String(value ?? "")} onChange={(event) => onChange(event.target.value)} />
          )}
          {hint}
        </label>
      );
    case "label":
      return (
        <div className="text-[13px]">
          {field.label}
          <div className="mt-1">
            <LabelInput value={value as Label | undefined} onChange={(next) => onChange(next ?? field.default)} />
          </div>
          {hint}
        </div>
      );
    default:
      return (
        <div className="flex items-start justify-between gap-3 opacity-60" title="Coming soon">
          <span className="text-[13px]">
            {field.label} <Badge>coming soon</Badge>
            {hint}
          </span>
          <span className="inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-cream-200 px-0.5" aria-hidden>
            <span className="h-5 w-5 rounded-full bg-white" />
          </span>
        </div>
      );
  }
}

function BuiltinsCard({ state, baseline, update }: { state: AddonsState; baseline: AddonsState | null; update: (fn: (draft: AddonsState) => void) => void }) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const set = (id: string, fn: (entry: BuiltinEntry) => void) =>
    update((draft) => {
      const entry = draft.builtins.find((candidate) => candidate.id === id);
      if (entry) fn(entry);
    });
  return (
    <section className="rounded-lg border border-cream-200 bg-white">
      <header className="border-b border-cream-200 px-3 py-2.5">
        <h3 className="text-[13px] font-semibold">Built-in parts</h3>
        <p className="text-[12px] text-ink-500">Every trip has these. Switch one off to hide it (its data stays), rename it, or move a tab into the More menu.</p>
      </header>
      <ul className="divide-y divide-cream-200">
        {BUILTIN_PARTS.map((part) => {
          const entry = state.builtins.find((candidate) => candidate.id === part.id)!;
          const before = baseline?.builtins.find((candidate) => candidate.id === part.id);
          const changed = before && JSON.stringify(before) !== JSON.stringify(entry);
          return (
            <li key={part.id} className="px-3 py-2">
              <div className="flex flex-wrap items-center gap-3">
                <LayoutIcon name={part.icon} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[13px] font-medium">
                    {entry.label ? `${labelText(entry.label, "en")} (${part.name})` : part.name}
                    <Badge>built-in</Badge>
                    {changed && <Badge tone="blue">changed</Badge>}
                  </span>
                  <span className="block text-[11px] text-ink-500">{entry.enabled ? part.description : "Hidden for this trip (data kept)"}</span>
                </span>
                {part.tab && entry.enabled && (
                  <select className={`${inputClass} w-36`} value={entry.where} onChange={(event) => set(part.id, (draft) => (draft.where = event.target.value as "tab" | "more"))} aria-label={`${part.name} position`}>
                    <option value="tab">Tab</option>
                    <option value="more">{part.id === "guide" ? "On the More screen" : "More menu row"}</option>
                  </select>
                )}
                {(part.tab || part.row) && part.id !== "liveLocation" && (
                  <Button variant="ghost" onClick={() => setRenaming(renaming === part.id ? null : part.id)}>
                    Rename
                  </Button>
                )}
                <span className="flex w-20 items-center justify-end gap-2 text-[12px] text-ink-500">
                  {entry.enabled ? "On" : "Off"}
                  <Toggle on={entry.enabled} onChange={(on) => set(part.id, (draft) => (draft.enabled = on))} label={`${part.name} on`} />
                </span>
              </div>
              {renaming === part.id && (
                <div className="mt-2 space-y-1 rounded-md bg-cream-50 p-2">
                  <div className="text-[11px] text-ink-500">Shown name in the app (empty = the app&apos;s own name in each language)</div>
                  <LabelInput value={entry.label} optional onChange={(label) => set(part.id, (draft) => (label ? (draft.label = label) : delete draft.label))} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The tabs between Now and More, reorderable; a note when there are too many. */
function TabOrderCard({ state, context, update }: { state: AddonsState; context: AddonContext; update: (fn: (draft: AddonsState) => void) => void }) {
  const { spec, issues } = compileLayout(state, context);
  const middle = spec.tabs.slice(1, -1);
  const move = (index: number, delta: number) =>
    update((draft) => {
      const keys = middle.map((tab) => tab.id);
      const [item] = keys.splice(index, 1);
      keys.splice(index + delta, 0, item);
      draft.tabOrder = keys;
    });
  const name = (tab: (typeof middle)[number]) => labelText(tab.label, "en") || BUILTIN_PARTS.find((part) => part.id === tab.id)?.name || tab.id;
  return (
    <section className="rounded-lg border border-cream-200 bg-white">
      <header className="flex items-center justify-between border-b border-cream-200 px-3 py-2.5">
        <div>
          <h3 className="text-[13px] font-semibold">Tab bar</h3>
          <p className="text-[12px] text-ink-500">Now · up to 3 tabs · More. Everything else is in the More menu.</p>
        </div>
        {(state.tabOrder || state.more) && (
          <Button
            variant="ghost"
            onClick={() =>
              update((draft) => {
                delete draft.tabOrder;
                delete draft.more;
              })
            }
          >
            Reset order and More menu
          </Button>
        )}
      </header>
      <ol className="space-y-1 p-3 text-[13px]">
        <li className="text-ink-500">1 · Now{spec.tabs[0].screen === "home" ? " (with add-on cards)" : ""}</li>
        {middle.map((tab, index) => (
          <li key={tab.id} className="flex items-center gap-2">
            <span className="flex-1">
              {index + 2} · <LayoutIcon name={tab.icon} size={13} className="inline" /> {name(tab)}
            </span>
            <button type="button" className="rounded p-1 text-ink-400 hover:bg-cream-100 disabled:opacity-30" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Move ${name(tab)} left`}>
              <ArrowUp size={13} />
            </button>
            <button
              type="button"
              className="rounded p-1 text-ink-400 hover:bg-cream-100 disabled:opacity-30"
              disabled={index === middle.length - 1}
              onClick={() => move(index, 1)}
              aria-label={`Move ${name(tab)} right`}
            >
              <ArrowDown size={13} />
            </button>
          </li>
        ))}
        <li className="text-ink-500">{middle.length + 2} · More</li>
      </ol>
      {issues.length > 0 && <p className="border-t border-cream-200 px-3 py-2 text-[12px] text-terra-600">{issues.join(" ")}</p>}
    </section>
  );
}
