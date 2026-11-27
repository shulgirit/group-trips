"use client";

import { type AnyBlock, type BlockConfig, type Geometry, type Label, type LayoutSpec, labelText, projectRegions } from "@together/shared/layout/index";
import { Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { Button, inputClass } from "../ui";
import { ActionEditor, FieldRow, IconButton, IconPicker, JsonArea, LabelInput } from "./fields";
import { freshIdIn, moveItem } from "./model";

/** The config form of one block type. Every edit hands a whole new config up (validated by the editor). */
export function BlockConfigForm({ block, spec, onChange }: { block: AnyBlock; spec: LayoutSpec; onChange: (config: Record<string, unknown>) => void }) {
  const config = (block.config ?? {}) as Record<string, unknown>;
  const set = (patch: Record<string, unknown>) => {
    const next: Record<string, unknown> = { ...config, ...patch };
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    onChange(next);
  };
  switch (block.type) {
    case "hero":
      return <HeroForm config={config as BlockConfig<"hero">} set={set} />;
    case "richText": {
      const c = config as BlockConfig<"richText">;
      return (
        <>
          <FieldRow label="Title (optional)">
            <LabelInput value={c.title} optional onChange={(title) => set({ title })} />
          </FieldRow>
          <FieldRow label="Text" hint="Paragraphs, “- ” bullets, “# ” headings and **bold**.">
            <LabelInput value={c.body} multiline onChange={(body) => set({ body: body ?? {} })} />
          </FieldRow>
        </>
      );
    }
    case "image": {
      const c = config as BlockConfig<"image">;
      return (
        <>
          <FieldRow label="Image URL (https)">
            <input className={inputClass} value={c.url} onChange={(event) => set({ url: event.target.value.trim() })} />
          </FieldRow>
          <FieldRow label="Caption (optional)">
            <LabelInput value={c.caption} optional onChange={(caption) => set({ caption })} />
          </FieldRow>
          <FieldRow label="Aspect ratio (width / height)">
            <input className={inputClass} type="number" step="0.1" min={0.4} max={3} value={c.aspect ?? 1.5} onChange={(event) => set({ aspect: Number(event.target.value) || undefined })} />
          </FieldRow>
        </>
      );
    }
    case "button": {
      const c = config as BlockConfig<"button">;
      return (
        <>
          <FieldRow label="Label">
            <LabelInput value={c.label} onChange={(label) => set({ label: label ?? {} })} />
          </FieldRow>
          <FieldRow label="Icon">
            <IconPicker value={c.icon} allowNone onChange={(icon) => set({ icon })} />
          </FieldRow>
          <FieldRow label="Style">
            <select className={inputClass} value={c.tone ?? "primary"} onChange={(event) => set({ tone: event.target.value })}>
              <option value="primary">Dark (primary)</option>
              <option value="brass">Brass (the one highlight)</option>
              <option value="soft">Soft</option>
            </select>
          </FieldRow>
          <FieldRow label="When tapped">
            <ActionEditor value={c.action} spec={spec} onChange={(action) => set({ action })} />
          </FieldRow>
        </>
      );
    }
    case "buttonRow": {
      const c = config as BlockConfig<"buttonRow">;
      return (
        <ListEditor
          title="Buttons (up to 4)"
          items={c.buttons}
          max={4}
          onChange={(buttons) => set({ buttons })}
          make={() => ({ label: { en: "New" }, icon: "star" as const, action: { kind: "page" as const, page: "schedule" as const } })}
          render={(button, update) => (
            <>
              <LabelInput value={button.label} onChange={(label) => update({ ...button, label: label ?? {} })} />
              <IconPicker value={button.icon} onChange={(icon) => update({ ...button, icon })} />
              <ActionEditor value={button.action} spec={spec} onChange={(action) => action && update({ ...button, action })} />
            </>
          )}
        />
      );
    }
    case "cardList": {
      const c = config as BlockConfig<"cardList">;
      return (
        <>
          <FieldRow label="Title (optional)">
            <LabelInput value={c.title} optional onChange={(title) => set({ title })} />
          </FieldRow>
          <ListEditor
            title="Cards"
            items={c.items}
            max={30}
            onChange={(items) => set({ items })}
            make={() => ({ id: freshIdIn(c.items.map((item) => item.id), "card"), title: { en: "Card" }, icon: "star" as const })}
            render={(item, update) => (
              <>
                <LabelInput value={item.title} onChange={(title) => update({ ...item, title: title ?? {} })} />
                <FieldRow label="Subtitle">
                  <LabelInput value={item.subtitle} optional onChange={(subtitle) => update({ ...item, subtitle })} />
                </FieldRow>
                <FieldRow label="Image URL (optional, else the icon)">
                  <input className={inputClass} value={item.image ?? ""} onChange={(event) => update({ ...item, image: event.target.value.trim() || undefined })} />
                </FieldRow>
                <IconPicker value={item.icon} allowNone onChange={(icon) => update({ ...item, icon })} />
                <FieldRow label="When tapped">
                  <ActionEditor value={item.action} optional spec={spec} onChange={(action) => update({ ...item, action })} />
                </FieldRow>
              </>
            )}
          />
        </>
      );
    }
    case "countdown": {
      const c = config as BlockConfig<"countdown">;
      return (
        <>
          <FieldRow label="Title">
            <LabelInput value={c.title} optional onChange={(title) => set({ title })} />
          </FieldRow>
          <FieldRow label="Count down to">
            <div className="flex gap-2">
              <select className={inputClass} value={c.target === "tripStart" ? "tripStart" : "date"} onChange={(event) => set({ target: event.target.value === "tripStart" ? "tripStart" : new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10) })}>
                <option value="tripStart">The trip&apos;s departure</option>
                <option value="date">A date</option>
              </select>
              {c.target !== "tripStart" && <input className={inputClass} type="date" value={c.target.slice(0, 10)} onChange={(event) => set({ target: event.target.value })} />}
            </div>
          </FieldRow>
          <FieldRow label="Text when it's time (optional)">
            <LabelInput value={c.doneText} optional onChange={(doneText) => set({ doneText })} />
          </FieldRow>
        </>
      );
    }
    case "checklist": {
      const c = config as BlockConfig<"checklist">;
      return (
        <>
          <FieldRow label="Title (optional)">
            <LabelInput value={c.title} optional onChange={(title) => set({ title })} />
          </FieldRow>
          <ScopeFields scope={c.scope} editors={c.editors} onChange={set} />
          <ListEditor
            title="Items"
            items={c.items}
            max={60}
            onChange={(items) => set({ items })}
            make={() => ({ id: freshIdIn(c.items.map((item) => item.id), "item"), label: { en: "New item" } })}
            render={(item, update) => <LabelInput value={item.label} onChange={(label) => update({ ...item, label: label ?? {} })} />}
          />
        </>
      );
    }
    case "progressMap":
      return <ProgressMapForm config={config as BlockConfig<"progressMap">} set={set} />;
    case "quiz":
      return <QuizForm config={config as BlockConfig<"quiz">} set={set} />;
    case "bingo":
      return <BingoForm config={config as BlockConfig<"bingo">} set={set} />;
    case "leaderboard": {
      const c = config as BlockConfig<"leaderboard">;
      const games = spec.screens.flatMap((screen) => screen.blocks).filter((candidate) => candidate.type === "quiz" || candidate.type === "bingo");
      return (
        <>
          <FieldRow label="Title (optional)">
            <LabelInput value={c.title} optional onChange={(title) => set({ title })} />
          </FieldRow>
          <FieldRow label="Counts points from" hint={games.length ? undefined : "Add a quiz or bingo block first."}>
            <div className="space-y-1">
              {games.map((game) => (
                <label key={game.id} className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={c.sources.includes(game.id)}
                    onChange={(event) => set({ sources: event.target.checked ? [...c.sources, game.id] : c.sources.filter((source) => source !== game.id) })}
                  />
                  {game.type} “{game.id}”
                </label>
              ))}
            </div>
          </FieldRow>
          <FieldRow label="Rank">
            <select className={inputClass} value={c.groupBy} onChange={(event) => set({ groupBy: event.target.value })}>
              <option value="user">People</option>
              <option value="family">Families</option>
            </select>
          </FieldRow>
        </>
      );
    }
    case "embed": {
      const c = config as BlockConfig<"embed">;
      return (
        <>
          <FieldRow label="Title">
            <LabelInput value={c.title} onChange={(title) => set({ title: title ?? {} })} />
          </FieldRow>
          <FieldRow label="Description (optional)">
            <LabelInput value={c.description} optional onChange={(description) => set({ description })} />
          </FieldRow>
          <FieldRow label="URL (https; opens in the in-app browser)">
            <input className={inputClass} value={c.url} onChange={(event) => set({ url: event.target.value.trim() })} />
          </FieldRow>
          <FieldRow label="Image URL (optional)">
            <input className={inputClass} value={c.image ?? ""} onChange={(event) => set({ image: event.target.value.trim() || undefined })} />
          </FieldRow>
        </>
      );
    }
    // Israel Trail expedition: the trail itself (segments, outings, progress) is the trip's data (Trail tab)
    case "trailMap":
    case "trailOutings":
    case "trailNext": {
      const c = config as BlockConfig<"trailMap">;
      return (
        <>
          <FieldRow label="Title (optional)">
            <LabelInput value={c.title} optional onChange={(title) => set({ title })} />
          </FieldRow>
          <p className="text-[12px] text-ink-500">
            {block.type === "trailMap"
              ? "The full trail map (56 SPNI segments, OpenStreetMap). It fills its screen: keep it the only block there."
              : block.type === "trailOutings"
                ? "Every outing: plan, date polls, cars, checklist, “we walked it”."
                : "The next planned outing (or a plan button)."}{" "}
            Trail data is edited in the trip&apos;s Trail tab.
          </p>
        </>
      );
    }
    case "trailProgress": {
      const c = config as BlockConfig<"trailProgress">;
      const screens = spec.screens.filter((screen) => !screen.blocks.some((candidate) => candidate.id === block.id));
      return (
        <>
          <FieldRow label="Title (optional)">
            <LabelInput value={c.title} optional onChange={(title) => set({ title })} />
          </FieldRow>
          <FieldRow label="Show">
            <div className="space-y-1">
              {(["regions", "leaderboard", "badges"] as const).map((key) => (
                <label key={key} className="flex items-center gap-2 text-[13px]">
                  <input type="checkbox" checked={Boolean(c[key])} onChange={(event) => set({ [key]: event.target.checked || undefined })} />
                  {key === "regions" ? "Region bars (11 regions)" : key === "leaderboard" ? "Family leaderboard" : "Badges"}
                </label>
              ))}
            </div>
          </FieldRow>
          <FieldRow label="Button to another screen (optional)">
            <select
              className={inputClass}
              value={c.more?.screen ?? ""}
              onChange={(event) => set({ more: event.target.value ? { label: c.more?.label ?? { en: "More" }, screen: event.target.value } : undefined })}
            >
              <option value="">None</option>
              {screens.map((screen) => (
                <option key={screen.id} value={screen.id}>
                  {labelText(screen.title, "en") || screen.id}
                </option>
              ))}
            </select>
          </FieldRow>
          {c.more && (
            <FieldRow label="Button label">
              <LabelInput value={c.more.label} onChange={(label) => set({ more: { ...c.more!, label: label ?? { en: "More" } } })} />
            </FieldRow>
          )}
        </>
      );
    }
    case "trailPhotos": {
      const c = config as BlockConfig<"trailPhotos">;
      return (
        <>
          <FieldRow label="Title (optional)">
            <LabelInput value={c.title} optional onChange={(title) => set({ title })} />
          </FieldRow>
          <FieldRow label="How many photos">
            <input
              type="number"
              min={3}
              max={30}
              className={inputClass}
              value={c.limit ?? 9}
              onChange={(event) => set({ limit: Math.max(3, Math.min(30, Math.round(Number(event.target.value) || 9))) })}
            />
          </FieldRow>
        </>
      );
    }
    default:
      return <p className="text-[13px] text-ink-500">This is one of the app&apos;s own screens or pages: nothing to configure. Its visibility is set above.</p>;
  }
}

type SetPatch = (patch: Record<string, unknown>) => void;

function HeroForm({ config, set }: { config: BlockConfig<"hero">; set: SetPatch }) {
  return (
    <>
      <FieldRow label="Title">
        <LabelInput value={config.title} onChange={(title) => set({ title: title ?? {} })} />
      </FieldRow>
      <FieldRow label="Subtitle (optional)">
        <LabelInput value={config.subtitle} optional onChange={(subtitle) => set({ subtitle })} />
      </FieldRow>
      <FieldRow label="Image URL (optional)">
        <input className={inputClass} value={config.image ?? ""} onChange={(event) => set({ image: event.target.value.trim() || undefined })} />
      </FieldRow>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={Boolean(config.useTripCover)} onChange={(event) => set({ useTripCover: event.target.checked || undefined })} />
        Use the trip&apos;s cover photo when there is no image
      </label>
      <FieldRow label="Height (px)">
        <input className={inputClass} type="number" min={120} max={480} value={config.height ?? 220} onChange={(event) => set({ height: Number(event.target.value) || undefined })} />
      </FieldRow>
    </>
  );
}

function ScopeFields({ scope, editors, onChange, scopes = ["user", "family", "trip"] }: { scope: string; editors?: string; onChange: SetPatch; scopes?: string[] }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <FieldRow label="Whose progress">
        <select className={inputClass} value={scope} onChange={(event) => onChange({ scope: event.target.value })}>
          {scopes.includes("user") && <option value="user">Each person</option>}
          {scopes.includes("family") && <option value="family">Each family</option>}
          {scopes.includes("trip") && <option value="trip">The whole trip</option>}
        </select>
      </FieldRow>
      <FieldRow label="Who can tick">
        <select className={inputClass} value={editors ?? "default"} onChange={(event) => onChange({ editors: event.target.value === "default" ? undefined : event.target.value })}>
          <option value="default">Default (person: everyone · family: adults · trip: organizers)</option>
          <option value="organizers">Organizers</option>
          <option value="adults">Adults</option>
          <option value="everyone">Everyone incl. kids</option>
        </select>
      </FieldRow>
    </div>
  );
}

function ProgressMapForm({ config, set }: { config: BlockConfig<"progressMap">; set: SetPatch }) {
  return (
    <>
      <FieldRow label="Title (optional)">
        <LabelInput value={config.title} optional onChange={(title) => set({ title })} />
      </FieldRow>
      <ScopeFields scope={config.scope} editors={config.editors} onChange={set} />
      <FieldRow label="Motivation line (optional)">
        <LabelInput value={config.motivation} optional onChange={(motivation) => set({ motivation })} />
      </FieldRow>
      <FieldRow label="Map preview">
        <RegionsPreview regions={config.regions} />
      </FieldRow>
      <FieldRow
        label="Sections (JSON)"
        hint={
          <>
            [{"{"}&quot;id&quot;, &quot;label&quot;: {"{"}en, he…{"}"}, &quot;geometry&quot;: {"{"}&quot;type&quot;: &quot;LineString&quot; | &quot;Polygon&quot; | &quot;Point&quot;,
            &quot;coordinates&quot;: [[lng, lat], …]{"}"}{"}"}] — GeoJSON order (longitude first). Paste from geojson.io.
          </>
        }
      >
        <JsonArea value={config.regions} rows={14} onChange={(regions) => set({ regions })} />
      </FieldRow>
      <FieldRow label="Badges (JSON)" hint='[{"percent": 50, "label": {"en": "Halfway"}}]'>
        <JsonArea value={config.badges ?? []} rows={5} onChange={(badges) => set({ badges: Array.isArray(badges) && badges.length ? badges : undefined })} />
      </FieldRow>
    </>
  );
}

/** The sections drawn the way the app draws them (same projection). */
export function RegionsPreview({ regions, done = new Set<string>(), width = 260, height = 220 }: { regions: { id: string; label?: Label; geometry: Geometry }[]; done?: Set<string>; width?: number; height?: number }) {
  let projected: ReturnType<typeof projectRegions> = [];
  try {
    projected = Array.isArray(regions) ? projectRegions(regions.filter((region) => region?.geometry), width, height, 14) : [];
  } catch {
    projected = [];
  }
  return (
    <svg width={width} height={height} className="rounded-md border border-cream-200 bg-[#f6f1e8]" role="img" aria-label="Progress map preview">
      {projected.map((region, index) =>
        region.kind === "point" ? (
          <circle key={region.id + index} cx={region.x} cy={region.y} r={6} fill={done.has(region.id) ? "#2f6b66" : "#fff"} stroke="#cfc6b4" strokeWidth={2} />
        ) : region.kind === "line" ? (
          <path key={region.id + index} d={region.d} fill="none" stroke={done.has(region.id) ? "#2f6b66" : index % 2 ? "#b08a55" : "#8c8a84"} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
            <title>{labelText(regions[index]?.label, "en") || region.id}</title>
          </path>
        ) : (
          <path key={region.id + index} d={region.d} fill={done.has(region.id) ? "#8fb7b1" : "#ede6d9"} stroke="#cfc6b4" strokeWidth={1.5}>
            <title>{labelText(regions[index]?.label, "en") || region.id}</title>
          </path>
        )
      )}
    </svg>
  );
}

function QuizForm({ config, set }: { config: BlockConfig<"quiz">; set: SetPatch }) {
  return (
    <>
      <FieldRow label="Title (optional)">
        <LabelInput value={config.title} optional onChange={(title) => set({ title })} />
      </FieldRow>
      <FieldRow label="Scores per">
        <select className={inputClass} value={config.scope} onChange={(event) => set({ scope: event.target.value })}>
          <option value="user">Person (everyone answers for themselves)</option>
          <option value="family">Family (one answer per family)</option>
        </select>
      </FieldRow>
      <ListEditor
        title="Questions"
        items={config.questions}
        max={50}
        onChange={(questions) => set({ questions })}
        make={() => ({ id: freshIdIn(config.questions.map((question) => question.id), "q"), prompt: { en: "Question?" }, options: [{ en: "Yes" }, { en: "No" }], correct: 0, points: 10 })}
        render={(question, update) => (
          <>
            <LabelInput value={question.prompt} onChange={(prompt) => update({ ...question, prompt: prompt ?? {} })} />
            <div className="space-y-1.5 border-l-2 border-cream-200 pl-2">
              {question.options.map((option, index) => (
                <div key={index} className="flex items-start gap-2">
                  <label className="mt-1.5 flex shrink-0 items-center gap-1 text-[11px] text-ink-500" title="Correct answer">
                    <input type="radio" name={`correct-${question.id}`} checked={question.correct === index} onChange={() => update({ ...question, correct: index })} />
                    ✓
                  </label>
                  <div className="min-w-0 flex-1">
                    <LabelInput value={option} onChange={(label) => update({ ...question, options: question.options.map((other, at) => (at === index ? (label ?? {}) : other)) })} />
                  </div>
                  <IconButton
                    label="Remove answer"
                    disabled={question.options.length <= 2}
                    onClick={() =>
                      update({ ...question, options: question.options.filter((_, at) => at !== index), correct: question.correct > index ? question.correct - 1 : question.correct === index ? 0 : question.correct })
                    }
                  >
                    <Trash2 size={12} />
                  </IconButton>
                </div>
              ))}
              {question.options.length < 6 && (
                <Button variant="ghost" onClick={() => update({ ...question, options: [...question.options, { en: "Answer" }] })}>
                  <Plus size={13} /> Answer
                </Button>
              )}
            </div>
            <FieldRow label="Points for a right answer">
              <input className={inputClass} type="number" min={0} max={100} value={question.points ?? 10} onChange={(event) => update({ ...question, points: Math.max(0, Math.min(100, Math.round(Number(event.target.value) || 0))) })} />
            </FieldRow>
          </>
        )}
      />
    </>
  );
}

function BingoForm({ config, set }: { config: BlockConfig<"bingo">; set: SetPatch }) {
  const resize = (size: number) => {
    const count = size * size;
    const cells = config.cells.slice(0, count);
    while (cells.length < count) cells.push({ id: freshIdIn(cells.map((cell) => cell.id), "c"), label: { en: `Cell ${cells.length + 1}` } });
    set({ size, cells });
  };
  return (
    <>
      <FieldRow label="Title (optional)">
        <LabelInput value={config.title} optional onChange={(title) => set({ title })} />
      </FieldRow>
      <div className="grid grid-cols-2 gap-2">
        <FieldRow label="Grid">
          <select className={inputClass} value={config.size} onChange={(event) => resize(Number(event.target.value))}>
            <option value={3}>3 × 3</option>
            <option value={4}>4 × 4</option>
            <option value={5}>5 × 5</option>
          </select>
        </FieldRow>
        <FieldRow label="Scores per">
          <select className={inputClass} value={config.scope} onChange={(event) => set({ scope: event.target.value })}>
            <option value="user">Person</option>
            <option value="family">Family</option>
          </select>
        </FieldRow>
        <FieldRow label="Points per cell">
          <input className={inputClass} type="number" min={0} max={100} value={config.pointsPerCell ?? 10} onChange={(event) => set({ pointsPerCell: Math.max(0, Math.min(100, Math.round(Number(event.target.value) || 0))) })} />
        </FieldRow>
        <label className="mt-5 flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={Boolean(config.photo)} onChange={(event) => set({ photo: event.target.checked || undefined })} />
          Offer a photo when ticking
        </label>
      </div>
      <FieldRow label="Cells (row by row)">
        <div className="space-y-1.5">
          {config.cells.map((cell, index) => (
            <div key={cell.id} className="flex items-start gap-2">
              <span className="mt-1.5 w-6 shrink-0 text-[11px] text-ink-400">{index + 1}</span>
              <div className="min-w-0 flex-1">
                <LabelInput value={cell.label} onChange={(label) => set({ cells: config.cells.map((other) => (other.id === cell.id ? { ...other, label: label ?? {} } : other)) })} />
              </div>
            </div>
          ))}
        </div>
      </FieldRow>
    </>
  );
}

/** A list of sub-items (questions, cards, items) with add / remove / reorder. */
function ListEditor<T>({ title, items, onChange, make, render, max }: { title: string; items: T[]; onChange: (next: T[]) => void; make: () => T; render: (item: T, update: (next: T) => void) => ReactNode; max: number }) {
  return (
    <FieldRow label={`${title} · ${items.length}`}>
      <div className="space-y-2">
        {items.map((item, index) => (
          <div key={index} className="space-y-1.5 rounded-md border border-cream-200 bg-cream-50 p-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-ink-400">#{index + 1}</span>
              <span className="flex">
                <IconButton label="Move up" disabled={index === 0} onClick={() => onChange(moveItem(items, index, index - 1))}>
                  ↑
                </IconButton>
                <IconButton label="Move down" disabled={index === items.length - 1} onClick={() => onChange(moveItem(items, index, index + 1))}>
                  ↓
                </IconButton>
                <IconButton label="Remove" onClick={() => onChange(items.filter((_, at) => at !== index))}>
                  <Trash2 size={12} />
                </IconButton>
              </span>
            </div>
            {render(item, (next) => onChange(items.map((other, at) => (at === index ? next : other))))}
          </div>
        ))}
        {items.length < max && (
          <Button onClick={() => onChange([...items, make()])}>
            <Plus size={13} /> Add
          </Button>
        )}
      </div>
    </FieldRow>
  );
}
