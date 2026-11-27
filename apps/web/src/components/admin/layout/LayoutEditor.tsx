"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import {
  BLOCKS,
  type BlockType,
  defaultLayout,
  FEATURES,
  type Feature,
  type LayoutIssue,
  type LayoutSpec,
  labelText,
  screenBlockOf,
  type TripRoleName,
  validateLayout,
} from "@together/shared/layout/index";
import { useMutation, useQuery } from "convex/react";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Badge, Button, Card, errorText, fmtAgo, fmtDateTime, inputClass, Loading, Notice } from "../ui";
import { BlockConfigForm } from "./blockForms";
import { ActionEditor, FieldRow, IconPicker, LabelInput, SortableList, VisibilitySelect } from "./fields";
import { LayoutIcon } from "./icons";
import { canonical, cloneSpec, freshId, issuesUnder, moveItem, newBlock, PALETTE, pathOf, SCREEN_BUILTINS, type Selection } from "./model";
import { builtinTabLabel, PhonePreview } from "./PhonePreview";

/**
 * The Trip Layouts editor (admin): structure tree · live phone preview · inspector. Edits are validated in the
 * browser with the same validator the server uses; valid drafts autosave; Publish makes an immutable version that
 * reaches members' phones live. Used for one trip (its own layout) and for templates.
 */

export type EditorSource = { kind: "trip"; tripId: Id<"trips"> } | { kind: "template"; layoutId: Id<"layouts"> };

interface Loaded {
  layoutId: Id<"layouts"> | null;
  draft: LayoutSpec | null;
  draftUpdatedAt: number | null;
  current: { version: number; spec: LayoutSpec } | null;
  versions: { version: number; note: string; minClientVersion: number; createdAt: number; createdByName: string; changes: string[] }[];
  trip?: { name: string; cover: string | null; attached: boolean; fromTemplate: string | null; clients: { members: number; withoutLayouts: number; older: number } };
  templateName?: string;
}

function useLoaded(source: EditorSource): Loaded | null | undefined {
  const tripData = useQuery(api.adminLayouts.tripLayout, source.kind === "trip" ? { tripId: source.tripId } : "skip");
  const templateData = useQuery(api.adminLayouts.template, source.kind === "template" ? { layoutId: source.layoutId } : "skip");
  {
    if (source.kind === "trip") {
      if (tripData === undefined) return undefined;
      if (tripData === null) return null;
      return {
        layoutId: tripData.layoutId,
        draft: tripData.draft,
        draftUpdatedAt: tripData.draftUpdatedAt,
        current: tripData.current,
        versions: tripData.versions,
        trip: { name: tripData.tripName, cover: tripData.tripCover, attached: tripData.attached, fromTemplate: tripData.fromTemplate, clients: tripData.clients },
      };
    }
    if (templateData === undefined) return undefined;
    if (templateData === null) return null;
    return {
      layoutId: templateData.id,
      draft: templateData.draft,
      draftUpdatedAt: templateData.draftUpdatedAt,
      current: templateData.current,
      versions: templateData.versions,
      templateName: templateData.name,
    };
  }
}

export function LayoutEditor({ source }: { source: EditorSource }) {
  const loaded = useLoaded(source);
  if (loaded === undefined) return <Loading />;
  if (loaded === null) return <Notice tone="red">Not found.</Notice>;
  return <Editor source={source} loaded={loaded} />;
}

function Editor({ source, loaded }: { source: EditorSource; loaded: Loaded }) {
  const serverSpec = loaded.draft ?? loaded.current?.spec ?? null;
  const serverCanon = canonical(serverSpec ?? defaultLayout());
  const [working, setWorking] = useState<LayoutSpec>(() => cloneSpec(serverSpec ?? defaultLayout()));
  const [savedCanon, setSavedCanon] = useState(serverCanon);
  const [seenServer, setSeenServer] = useState(serverCanon);
  const workingCanon = canonical(working);
  const dirty = workingCanon !== savedCanon;
  // The server moved (publish, rollback, another tab): follow it unless there are unsaved edits here
  if (serverCanon !== seenServer) {
    setSeenServer(serverCanon);
    if (!dirty) {
      setWorking(cloneSpec(serverSpec ?? defaultLayout()));
      setSavedCanon(serverCanon);
    }
  }

  const validation = useMemo(() => validateLayout(JSON.parse(JSON.stringify(working))), [working]);
  const issues: LayoutIssue[] = validation.ok ? [] : validation.issues;
  const [selection, setSelection] = useState<Selection>({ kind: "tab", index: 0 });
  const [role, setRole] = useState<TripRoleName>("member");
  const [locale, setLocale] = useState<"he" | "en" | "ar" | "es">("he");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const saveTripDraft = useMutation(api.adminLayouts.saveTripDraft);
  const saveDraft = useMutation(api.adminLayouts.saveDraft);
  const publish = useMutation(api.adminLayouts.publish);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(loaded.draftUpdatedAt);
  // The trip's layout row exists after its first save
  const [createdLayoutId, setCreatedLayoutId] = useState<Id<"layouts"> | null>(null);
  const layoutId = loaded.layoutId ?? createdLayoutId;

  const save = useCallback(
    async (spec: LayoutSpec): Promise<{ layoutId: Id<"layouts"> } | null> => {
      const canon = canonical(spec);
      setSaving(true);
      try {
        if (source.kind === "trip") {
          const result = await saveTripDraft({ tripId: source.tripId, spec });
          setCreatedLayoutId(result.layoutId);
          setSavedAt(result.savedAt);
          setSavedCanon(canon);
          setError("");
          return { layoutId: result.layoutId };
        }
        const result = await saveDraft({ layoutId: source.layoutId, spec });
        setSavedAt(result.savedAt);
        setSavedCanon(canon);
        setError("");
        return { layoutId: source.layoutId };
      } catch (err) {
        setError(errorText(err));
        return null;
      } finally {
        setSaving(false);
      }
    },
    [source, saveTripDraft, saveDraft]
  );

  // Autosave valid edits after a short pause
  useEffect(() => {
    if (!dirty || !validation.ok) return;
    const timer = setTimeout(() => void save(validation.spec), 1200);
    return () => clearTimeout(timer);
  }, [dirty, validation, save]);

  // Leaving with unsaved (invalid) edits asks first
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (fn: (draft: LayoutSpec) => void) =>
    setWorking((previous) => {
      const next = cloneSpec(previous);
      fn(next);
      return next;
    });

  const hasDraft = loaded.draft !== null || dirty;
  const [note, setNote] = useState("");
  const [publishing, setPublishing] = useState(false);
  async function doPublish() {
    if (!validation.ok) return;
    setPublishing(true);
    setNotice("");
    try {
      let target = layoutId;
      if (dirty) {
        const saved = await save(validation.spec);
        if (!saved) return;
        target = saved.layoutId;
      }
      if (!target) throw new Error("Nothing saved yet");
      const { version } = await publish({ layoutId: target, note });
      setNote("");
      setNotice(source.kind === "trip" ? `Published v${version}. Members' apps update now.` : `Template published as v${version}.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPublishing(false);
    }
  }

  const previewScreenId = useMemo(() => {
    if (selection.kind === "screen" || selection.kind === "block") return selection.screenId;
    if (selection.kind === "tab") return working.tabs[selection.index]?.screen ?? null;
    if (selection.kind === "moreSection" || selection.kind === "moreRow") return working.tabs.find((tab) => screenBlockOf(working.screens.find((screen) => screen.id === tab.screen)) === "more")?.screen ?? null;
    return null;
  }, [selection, working]);

  return (
    <div className="space-y-3">
      <TopBar
        source={source}
        loaded={loaded}
        working={working}
        valid={validation.ok}
        dirty={dirty}
        saving={saving}
        savedAt={savedAt}
        hasDraft={hasDraft}
        note={note}
        setNote={setNote}
        publishing={publishing}
        onPublish={doPublish}
        onReplace={(spec) => setWorking(cloneSpec(spec))}
        setError={setError}
        setNotice={setNotice}
      />
      {error && <Notice tone="red">{error}</Notice>}
      {notice && <Notice>{notice}</Notice>}
      {!validation.ok && (
        <Notice tone="amber">
          <div className="flex items-start gap-2">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <div>
              <div className="font-medium">
                {issues.length} problem{issues.length === 1 ? "" : "s"}: not saved, can&apos;t publish until fixed.
              </div>
              <ul className="mt-1 space-y-0.5 text-[12px]">
                {issues.slice(0, 8).map((issue, index) => (
                  <li key={index}>
                    <code className="text-[11px]">{issue.path || "layout"}</code> — {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Notice>
      )}
      {validation.warnings.length > 0 && (
        <Notice>
          {validation.warnings.map((warning, index) => (
            <div key={index} className="text-[12px]">
              <code className="text-[11px]">{warning.path}</code> — {warning.message}
            </div>
          ))}
        </Notice>
      )}

      <div className="grid gap-3 xl:grid-cols-[260px_360px_minmax(0,1fr)]">
        <Card title="Structure" pad={false}>
          <Tree spec={working} issues={issues} selection={selection} onSelect={setSelection} update={update} />
        </Card>
        <div className="space-y-2">
          <div className="flex items-center justify-center gap-2 text-[12px]">
            <select className={`${inputClass} w-auto`} value={role} onChange={(event) => setRole(event.target.value as TripRoleName)} aria-label="Preview as">
              <option value="owner">Organizer</option>
              <option value="member">Member</option>
              <option value="kid">Kid</option>
            </select>
            <select className={`${inputClass} w-auto`} value={locale} onChange={(event) => setLocale(event.target.value as typeof locale)} aria-label="Preview language">
              <option value="he">עברית</option>
              <option value="en">English</option>
              <option value="ar">العربية</option>
              <option value="es">Español</option>
            </select>
          </div>
          <PhonePreview
            spec={working}
            role={role}
            locale={locale}
            screenId={previewScreenId}
            selectedBlockId={selection.kind === "block" ? selection.blockId : null}
            onOpenScreen={(screenId) => {
              const index = working.tabs.findIndex((tab) => tab.screen === screenId);
              setSelection(index >= 0 ? { kind: "tab", index } : { kind: "screen", screenId });
            }}
            onSelectBlock={(screenId, blockId) => setSelection({ kind: "block", screenId, blockId })}
            trip={{ name: loaded.trip?.name ?? loaded.templateName ?? "Trip", cover: loaded.trip?.cover ?? null }}
          />
        </div>
        <div className="space-y-3">
          <Card title="Inspector">
            <Inspector spec={working} selection={selection} setSelection={setSelection} update={update} issues={issues} source={source} />
          </Card>
          <History source={source} loaded={loaded} />
        </div>
      </div>
    </div>
  );
}

// ─── top bar ───────────────────────────────────────────────────────

function TopBar({
  source,
  loaded,
  working,
  valid,
  dirty,
  saving,
  savedAt,
  hasDraft,
  note,
  setNote,
  publishing,
  onPublish,
  onReplace,
  setError,
  setNotice,
}: {
  source: EditorSource;
  loaded: Loaded;
  working: LayoutSpec;
  valid: boolean;
  dirty: boolean;
  saving: boolean;
  savedAt: number | null;
  hasDraft: boolean;
  note: string;
  setNote: (note: string) => void;
  publishing: boolean;
  onPublish: () => void;
  onReplace: (spec: LayoutSpec) => void;
  setError: (error: string) => void;
  setNotice: (notice: string) => void;
}) {
  const templates = useQuery(api.adminLayouts.listTemplates, source.kind === "trip" ? {} : "skip");
  const clone = useMutation(api.adminLayouts.cloneFromTemplate);
  const createTemplate = useMutation(api.adminLayouts.createTemplate);
  const detach = useMutation(api.adminLayouts.detach);
  const discard = useMutation(api.adminLayouts.discardDraft);
  const [templateId, setTemplateId] = useState("");
  const [confirm, setConfirm] = useState<null | "detach" | "discard" | "template">(null);
  const [templateName, setTemplateName] = useState("");
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setError("");
    try {
      await fn();
      setNotice(done);
    } catch (err) {
      setError(errorText(err));
    }
  };
  const status = saving ? "Saving…" : !valid ? "Not saved (fix the problems)" : dirty ? "Unsaved changes…" : savedAt && loaded.draft ? `Draft saved ${fmtAgo(savedAt)}` : "No draft changes";
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        {source.kind === "trip" ? (
          loaded.trip?.attached && loaded.current ? (
            <Badge tone="green">Live: v{loaded.current.version}</Badge>
          ) : (
            <Badge>{loaded.current ? `Detached (default app) · last v${loaded.current.version}` : "Default app (no layout)"}</Badge>
          )
        ) : (
          <Badge tone="blue">{loaded.current ? `Template v${loaded.current.version}` : "Template (unpublished)"}</Badge>
        )}
        {loaded.trip?.fromTemplate && <Badge tone="amber">from {loaded.trip.fromTemplate}</Badge>}
        <span className="text-[12px] text-ink-500">{status}</span>
        <span className="flex-1" />
        {source.kind === "trip" && (
          <>
            <select className={`${inputClass} w-44`} value={templateId} onChange={(event) => setTemplateId(event.target.value)} aria-label="Template">
              <option value="">Start from template…</option>
              {(templates ?? []).map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                  {template.currentVersion ? ` (v${template.currentVersion})` : ""}
                </option>
              ))}
            </select>
            <Button
              disabled={!templateId}
              onClick={() => void run(() => clone({ tripId: source.tripId, templateId: templateId as Id<"layouts"> }), "Template copied into this trip's draft. Review it, then Publish.")}
            >
              Use
            </Button>
          </>
        )}
        <Button onClick={() => setConfirm("template")} disabled={!valid}>
          Save as template
        </Button>
        {loaded.draft && (
          <Button variant="ghost" onClick={() => setConfirm("discard")}>
            Discard draft
          </Button>
        )}
        {source.kind === "trip" && loaded.trip?.attached && (
          <Button variant="danger" onClick={() => setConfirm("detach")}>
            Detach to default
          </Button>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-cream-200 pt-2">
        <input className={`${inputClass} max-w-md flex-1`} placeholder="What changed? (shown in History)" value={note} onChange={(event) => setNote(event.target.value)} />
        <Button variant="primary" busy={publishing} disabled={!valid || !hasDraft || saving} onClick={onPublish} title={!valid ? "Fix the problems first" : !hasDraft ? "No changes to publish" : undefined}>
          {source.kind === "trip" ? "Publish to this trip" : "Publish template"}
        </Button>
        {source.kind === "trip" && loaded.trip && (loaded.trip.clients.withoutLayouts > 0 || loaded.trip.clients.older > 0) && (
          <span className="flex items-center gap-1 text-[12px] text-brass-600">
            <AlertTriangle size={13} />
            {loaded.trip.clients.withoutLayouts > 0 && `${loaded.trip.clients.withoutLayouts} of ${loaded.trip.clients.members} members haven't opened an app that shows layouts yet (they see the default app until they update). `}
            {loaded.trip.clients.older > 0 && `${loaded.trip.clients.older} have an older app: blocks newer than it are skipped.`}
          </span>
        )}
        {working.minClientVersion > 1 && <Badge tone="amber">needs renderer v{working.minClientVersion}</Badge>}
      </div>

      <ConfirmDialog
        open={confirm === "detach"}
        title="Detach this trip from its layout?"
        description="Members' apps go back to the default tabs right away. The layout, draft and history are kept: Publish or Rollback attaches it again."
        confirmLabel="Detach"
        onConfirm={async () => {
          if (source.kind === "trip") await run(() => detach({ tripId: source.tripId }), "Detached: the trip shows the default app.");
          setConfirm(null);
        }}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "discard"}
        title="Discard the draft?"
        description="Unpublished changes are deleted; the editor goes back to the published version (or the default)."
        confirmLabel="Discard"
        onConfirm={async () => {
          if (loaded.layoutId) await run(() => discard({ layoutId: loaded.layoutId! }), "Draft discarded.");
          onReplace(loaded.current?.spec ?? defaultLayout());
          setConfirm(null);
        }}
        onClose={() => setConfirm(null)}
      />
      {confirm === "template" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" role="dialog" aria-modal>
          <div className="w-full max-w-sm space-y-3 rounded-lg bg-white p-4">
            <h2 className="text-[15px] font-semibold">Save as template</h2>
            <input className={inputClass} autoFocus placeholder="Template name" value={templateName} onChange={(event) => setTemplateName(event.target.value)} />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirm(null)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={!templateName.trim()}
                onClick={async () => {
                  await run(() => createTemplate({ name: templateName.trim(), spec: JSON.parse(JSON.stringify(working)) }), `Saved as template “${templateName.trim()}”.`);
                  setTemplateName("");
                  setConfirm(null);
                }}
              >
                Save
              </Button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

// ─── history ───────────────────────────────────────────────────────

function History({ source, loaded }: { source: EditorSource; loaded: Loaded }) {
  const rollback = useMutation(api.adminLayouts.rollback);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState("");
  return (
    <Card title={`History · ${loaded.versions.length}`}>
      {error && <Notice tone="red">{error}</Notice>}
      {!loaded.versions.length ? (
        <p className="text-[13px] text-ink-500">Nothing published yet.</p>
      ) : (
        <ol className="space-y-2">
          {loaded.versions.map((row) => {
            const current = loaded.current?.version === row.version;
            return (
              <li key={row.version} className="rounded-md border border-cream-200 p-2.5 text-[13px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">v{row.version}</span>
                  {current && <Badge tone={source.kind === "trip" && !loaded.trip?.attached ? "gray" : "green"}>current</Badge>}
                  <span className="text-ink-500">
                    {fmtDateTime(row.createdAt)} · {row.createdByName}
                  </span>
                  {row.minClientVersion > 1 && <Badge tone="amber">renderer ≥ {row.minClientVersion}</Badge>}
                  <span className="flex-1" />
                  {(!current || (source.kind === "trip" && !loaded.trip?.attached)) && loaded.layoutId && (
                    <Button
                      busy={busy === row.version}
                      onClick={async () => {
                        setBusy(row.version);
                        setError("");
                        try {
                          await rollback({ layoutId: loaded.layoutId!, version: row.version });
                        } catch (err) {
                          setError(errorText(err));
                        } finally {
                          setBusy(null);
                        }
                      }}
                    >
                      {current ? "Re-attach" : "Roll back to this"}
                    </Button>
                  )}
                </div>
                {row.note && <div className="mt-1 text-ink-700">“{row.note}”</div>}
                <ul className="mt-1 list-disc ps-4 text-[12px] text-ink-500">
                  {row.changes.slice(0, 8).map((change, index) => (
                    <li key={index}>{change}</li>
                  ))}
                  {row.changes.length > 8 && <li>+{row.changes.length - 8} more</li>}
                </ul>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

// ─── structure tree ────────────────────────────────────────────────

function Dot({ show }: { show: boolean }) {
  return show ? <span className="ms-1 inline-block h-1.5 w-1.5 rounded-full bg-terra-500 align-middle" aria-label="has problems" /> : null;
}

function tabName(spec: LayoutSpec, index: number) {
  const tab = spec.tabs[index];
  const builtin = screenBlockOf(spec.screens.find((screen) => screen.id === tab.screen));
  return labelText(tab.label, "en") || (builtin ? builtinTabLabel(builtin, "en") : tab.id);
}

function Tree({ spec, issues, selection, onSelect, update }: { spec: LayoutSpec; issues: LayoutIssue[]; selection: Selection; onSelect: (selection: Selection) => void; update: (fn: (draft: LayoutSpec) => void) => void }) {
  const has = (prefix: string) => issuesUnder(issues, prefix).length > 0;
  const usedBuiltins = new Set(spec.tabs.map((tab) => screenBlockOf(spec.screens.find((screen) => screen.id === tab.screen))).filter(Boolean));
  const [adding, setAdding] = useState("");

  function addTab(kind: string) {
    if (!kind) return;
    update((draft) => {
      let screenId: string;
      if (kind === "custom") {
        screenId = freshId(draft, "screen");
        draft.screens.push({ id: screenId, title: { en: "New tab" }, blocks: [newBlock(draft, "hero")] });
      } else {
        const existing = draft.screens.find((screen) => screenBlockOf(screen) === kind);
        screenId = existing?.id ?? freshId(draft, kind);
        if (!existing) draft.screens.push({ id: screenId, blocks: [{ id: freshId(draft, kind), type: kind }] });
      }
      const tab = { id: freshId(draft, kind === "custom" ? "tab" : kind), icon: kind === "custom" ? ("star" as const) : (BLOCKS[kind as BlockType].icon), screen: screenId, ...(kind === "custom" ? { label: { en: "New tab" } } : {}) };
      // New tabs go before More
      const moreIndex = draft.tabs.findIndex((candidate) => screenBlockOf(draft.screens.find((screen) => screen.id === candidate.screen)) === "more");
      draft.tabs.splice(moreIndex >= 0 ? moreIndex : draft.tabs.length, 0, tab);
    });
    setAdding("");
  }

  const sel = (kind: Selection["kind"], key: string) =>
    (selection.kind === "tab" && kind === "tab" && String(selection.index) === key) ||
    (selection.kind === "screen" && kind === "screen" && selection.screenId === key) ||
    (selection.kind === "block" && kind === "block" && selection.blockId === key);

  return (
    <div className="space-y-4 p-2 text-[13px]">
      <button type="button" onClick={() => onSelect({ kind: "settings" })} className={`w-full rounded-md px-2 py-1 text-left font-medium ${selection.kind === "settings" ? "bg-sea-100" : "hover:bg-cream-100"}`}>
        Features & theme
      </button>

      <section>
        <h3 className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wide text-ink-400">Tabs · {spec.tabs.length}/5</h3>
        <SortableList
          items={spec.tabs.map((tab, index) => ({ tab, index }))}
          keyOf={(item) => item.tab.id}
          selectedKey={selection.kind === "tab" ? spec.tabs[selection.index]?.id : null}
          onSelect={(item) => onSelect({ kind: "tab", index: item.index })}
          onMove={(from, to) =>
            update((draft) => {
              draft.tabs = moveItem(draft.tabs, from, to);
            })
          }
          onRemove={(index) =>
            update((draft) => {
              draft.tabs.splice(index, 1);
            })
          }
          render={(item) => (
            <span className="flex items-center gap-1.5">
              <LayoutIcon name={item.tab.icon} size={14} />
              {tabName(spec, item.index)}
              {item.tab.visibleTo && <span className="text-[10px] text-ink-400">({item.tab.visibleTo})</span>}
              <Dot show={has(`tabs.${item.index}`)} />
            </span>
          )}
        />
        {spec.tabs.length < 5 && (
          <select className={`${inputClass} mt-1`} value={adding} onChange={(event) => addTab(event.target.value)} aria-label="Add tab">
            <option value="">+ Add tab…</option>
            <option value="custom">Custom screen (blocks)</option>
            {SCREEN_BUILTINS.filter((builtin) => !usedBuiltins.has(builtin)).map((builtin) => (
              <option key={builtin} value={builtin}>
                App screen: {BLOCKS[builtin].name}
              </option>
            ))}
          </select>
        )}
      </section>

      <section>
        <h3 className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wide text-ink-400">Screens & blocks</h3>
        <div className="space-y-2">
          {spec.screens.map((screen, screenIndex) => {
            const builtin = screenBlockOf(screen);
            const onTab = spec.tabs.some((tab) => tab.screen === screen.id);
            return (
              <div key={screen.id}>
                <button
                  type="button"
                  onClick={() => onSelect({ kind: "screen", screenId: screen.id })}
                  className={`w-full truncate rounded-md px-2 py-1 text-left font-medium ${sel("screen", screen.id) ? "bg-sea-100" : "hover:bg-cream-100"}`}
                >
                  {labelText(screen.title, "en") || screen.id}
                  <span className="ms-1 text-[10px] font-normal text-ink-400">{builtin ? "app screen" : onTab ? "tab" : "page"}</span>
                  <Dot show={has(`screens.${screenIndex}`)} />
                </button>
                {!builtin && (
                  <div className="ms-3 border-s border-cream-200 ps-1">
                    <SortableList
                      items={screen.blocks}
                      keyOf={(block) => block.id}
                      selectedKey={selection.kind === "block" && selection.screenId === screen.id ? selection.blockId : null}
                      onSelect={(block) => onSelect({ kind: "block", screenId: screen.id, blockId: block.id })}
                      onMove={(from, to) =>
                        update((draft) => {
                          const target = draft.screens.find((candidate) => candidate.id === screen.id)!;
                          target.blocks = moveItem(target.blocks, from, to);
                        })
                      }
                      onRemove={(index) =>
                        update((draft) => {
                          draft.screens.find((candidate) => candidate.id === screen.id)!.blocks.splice(index, 1);
                        })
                      }
                      render={(block, index) => (
                        <span className="flex items-center gap-1.5">
                          <LayoutIcon name={BLOCKS[block.type as BlockType]?.icon ?? "star"} size={13} />
                          <span className="truncate">{BLOCKS[block.type as BlockType]?.name ?? block.type}</span>
                          <span className="truncate text-[10px] text-ink-400">{block.id}</span>
                          {block.visibleTo && <span className="text-[10px] text-ink-400">({block.visibleTo})</span>}
                          <Dot show={has(`screens.${screenIndex}.blocks.${index}`)} />
                        </span>
                      )}
                    />
                  </div>
                )}
              </div>
            );
          })}
          <Button
            variant="ghost"
            onClick={() =>
              update((draft) => {
                const id = freshId(draft, "page");
                draft.screens.push({ id, title: { en: "New page" }, blocks: [newBlock(draft, "richText")] });
                onSelect({ kind: "screen", screenId: id });
              })
            }
          >
            <Plus size={13} /> Page (opened by buttons / More rows)
          </Button>
        </div>
      </section>

      <section>
        <h3 className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wide text-ink-400">More menu</h3>
        <label className="flex items-center gap-2 px-1 text-[12px]">
          <input
            type="checkbox"
            checked={Boolean(spec.moreMenu)}
            onChange={(event) =>
              update((draft) => {
                draft.moreMenu = event.target.checked
                  ? [{ id: freshId(draft, "tools"), title: { en: "Trip", he: "הטיול" }, rows: [{ id: freshId(draft, "polls-row"), label: { en: "Polls", he: "סקרים" }, icon: "vote", action: { kind: "page", page: "polls" } }] }]
                  : null;
              })
            }
          />
          Custom rows (else the app&apos;s default rows)
        </label>
        {spec.moreMenu?.map((section, sectionIndex) => (
          <div key={section.id} className="mt-1">
            <button
              type="button"
              onClick={() => onSelect({ kind: "moreSection", section: sectionIndex })}
              className={`w-full truncate rounded-md px-2 py-1 text-left font-medium ${selection.kind === "moreSection" && selection.section === sectionIndex ? "bg-sea-100" : "hover:bg-cream-100"}`}
            >
              {labelText(section.title, "en") || section.id}
              <Dot show={has(`moreMenu.${sectionIndex}`)} />
            </button>
            <div className="ms-3 border-s border-cream-200 ps-1">
              <SortableList
                items={section.rows}
                keyOf={(row) => row.id}
                selectedKey={selection.kind === "moreRow" && selection.section === sectionIndex ? section.rows[selection.row]?.id : null}
                onSelect={(_row, rowIndex) => onSelect({ kind: "moreRow", section: sectionIndex, row: rowIndex })}
                onMove={(from, to) =>
                  update((draft) => {
                    draft.moreMenu![sectionIndex].rows = moveItem(draft.moreMenu![sectionIndex].rows, from, to);
                  })
                }
                onRemove={(rowIndex) =>
                  update((draft) => {
                    draft.moreMenu![sectionIndex].rows.splice(rowIndex, 1);
                  })
                }
                render={(row, rowIndex) => (
                  <span className="flex items-center gap-1.5">
                    <LayoutIcon name={row.icon} size={13} />
                    {labelText(row.label, "en") || row.id}
                    <Dot show={has(`moreMenu.${sectionIndex}.rows.${rowIndex}`)} />
                  </span>
                )}
              />
              <Button
                variant="ghost"
                onClick={() =>
                  update((draft) => {
                    const rows = draft.moreMenu![sectionIndex].rows;
                    rows.push({ id: freshId(draft, "row"), label: { en: "New row" }, icon: "star", action: { kind: "page", page: "schedule" } });
                    onSelect({ kind: "moreRow", section: sectionIndex, row: rows.length - 1 });
                  })
                }
              >
                <Plus size={13} /> Row
              </Button>
            </div>
          </div>
        ))}
        {spec.moreMenu && (
          <Button
            variant="ghost"
            onClick={() =>
              update((draft) => {
                draft.moreMenu!.push({ id: freshId(draft, "section"), title: { en: "Section" }, rows: [] });
              })
            }
          >
            <Plus size={13} /> Section
          </Button>
        )}
      </section>
    </div>
  );
}

// ─── inspector ─────────────────────────────────────────────────────

function Problems({ issues }: { issues: LayoutIssue[] }) {
  if (!issues.length) return null;
  return (
    <div className="rounded-md border border-terra-200 bg-terra-100 px-2.5 py-1.5 text-[12px] text-terra-600">
      {issues.map((issue, index) => (
        <div key={index}>
          <code className="text-[11px]">{issue.path}</code> — {issue.message}
        </div>
      ))}
    </div>
  );
}

const FEATURE_LABEL: Record<Feature, string> = {
  guide: "AI guide (tab, More card)",
  expenses: "Expenses",
  polls: "Polls",
  documents: "Documents",
  families: "Families page",
  liveLocation: "Live location sharing (map)",
};

function Inspector({
  spec,
  selection,
  setSelection,
  update,
  issues,
  source,
}: {
  spec: LayoutSpec;
  selection: Selection;
  setSelection: (selection: Selection) => void;
  update: (fn: (draft: LayoutSpec) => void) => void;
  issues: LayoutIssue[];
  source: EditorSource;
}) {
  const mine = issuesUnder(issues, pathOf(spec, selection));

  if (selection.kind === "settings") {
    return (
      <div className="space-y-4">
        <FieldRow label="Features" hint="Off hides the tab, the More row and the blocks of that feature for this trip.">
          <div className="grid grid-cols-2 gap-1">
            {FEATURES.map((feature) => (
              <label key={feature} className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={spec.features?.[feature] !== false}
                  onChange={(event) =>
                    update((draft) => {
                      draft.features = { ...(draft.features ?? {}), [feature]: event.target.checked };
                    })
                  }
                />
                {FEATURE_LABEL[feature]}
              </label>
            ))}
          </div>
        </FieldRow>
        <FieldRow label="Accent (tab bar selection)" hint="Empty = the app's ink color.">
          <div className="flex gap-2">
            <input
              type="color"
              value={spec.theme?.accent ?? "#0f1b2d"}
              onChange={(event) =>
                update((draft) => {
                  draft.theme = { ...(draft.theme ?? {}), accent: event.target.value };
                })
              }
            />
            {spec.theme?.accent && (
              <Button
                variant="ghost"
                onClick={() =>
                  update((draft) => {
                    if (draft.theme) delete draft.theme.accent;
                  })
                }
              >
                Reset
              </Button>
            )}
          </div>
        </FieldRow>
        <FieldRow label="Cover image URL (hero blocks using the trip cover)">
          <input
            className={inputClass}
            value={spec.theme?.cover ?? ""}
            onChange={(event) =>
              update((draft) => {
                draft.theme = { ...(draft.theme ?? {}), cover: event.target.value.trim() || undefined };
                if (!draft.theme.cover) delete draft.theme.cover;
              })
            }
          />
        </FieldRow>
        <div className="border-t border-cream-200 pt-3">
          <Button
            variant="danger"
            onClick={() => {
              update((draft) => {
                delete draft.theme;
                Object.assign(draft, defaultLayout());
              });
              setSelection({ kind: "tab", index: 0 });
            }}
          >
            Reset editor to the default app layout
          </Button>
        </div>
      </div>
    );
  }

  if (selection.kind === "tab") {
    const tab = spec.tabs[selection.index];
    if (!tab) return <p className="text-[13px] text-ink-500">Select something in the structure.</p>;
    const screen = spec.screens.find((candidate) => candidate.id === tab.screen);
    const builtin = screenBlockOf(screen);
    const set = (patch: Partial<typeof tab>) =>
      update((draft) => {
        const target = draft.tabs[selection.index];
        Object.assign(target, patch);
        for (const key of Object.keys(target) as (keyof typeof target)[]) if (target[key] === undefined) delete target[key];
      });
    return (
      <div className="space-y-3">
        <Problems issues={mine} />
        <div className="text-[12px] text-ink-500">
          Tab <code>{tab.id}</code> · {builtin ? `app screen: ${BLOCKS[builtin].name}` : `custom screen “${tab.screen}”`}
        </div>
        <FieldRow label="Label" hint={builtin ? "Empty = the app's own name, in every language." : undefined}>
          <LabelInput value={tab.label} optional onChange={(label) => set({ label })} />
        </FieldRow>
        <FieldRow label="Icon" hint="Tab bars use the system symbol of this icon (SF Symbols / Material).">
          <IconPicker value={tab.icon} onChange={(icon) => icon && set({ icon })} />
        </FieldRow>
        <FieldRow label="Screen">
          <select className={inputClass} value={tab.screen} onChange={(event) => set({ screen: event.target.value })}>
            {spec.screens.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.id}
                {screenBlockOf(candidate) ? ` (app: ${BLOCKS[screenBlockOf(candidate)!].name})` : ""}
              </option>
            ))}
          </select>
        </FieldRow>
        <FieldRow label="Visible to">
          <VisibilitySelect value={tab.visibleTo} locked={builtin === "more"} onChange={(visibleTo) => set({ visibleTo })} />
        </FieldRow>
        {!builtin && screen && (
          <Button onClick={() => setSelection({ kind: "screen", screenId: screen.id })}>Edit its blocks</Button>
        )}
      </div>
    );
  }

  if (selection.kind === "screen") {
    const screen = spec.screens.find((candidate) => candidate.id === selection.screenId);
    if (!screen) return <p className="text-[13px] text-ink-500">This screen was removed.</p>;
    const builtin = screenBlockOf(screen);
    const usedBy = spec.tabs.filter((tab) => tab.screen === screen.id).map((tab) => tab.id);
    return (
      <div className="space-y-3">
        <Problems issues={mine} />
        <div className="text-[12px] text-ink-500">
          Screen <code>{screen.id}</code> · {usedBy.length ? `on tab ${usedBy.join(", ")}` : "a page (opened by buttons, cards or More rows)"}
        </div>
        {builtin ? (
          <p className="text-[13px] text-ink-700">This is the app&apos;s own {BLOCKS[builtin].name} screen. It renders exactly as in every other trip.</p>
        ) : (
          <>
            <FieldRow label="Title">
              <LabelInput
                value={screen.title}
                optional
                onChange={(title) =>
                  update((draft) => {
                    const target = draft.screens.find((candidate) => candidate.id === screen.id)!;
                    if (title) target.title = title;
                    else delete target.title;
                  })
                }
              />
            </FieldRow>
            <FieldRow label="Add a block">
              <div className="grid grid-cols-2 gap-1">
                {PALETTE.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() =>
                      update((draft) => {
                        const block = newBlock(draft, type);
                        draft.screens.find((candidate) => candidate.id === screen.id)!.blocks.push(block);
                        setSelection({ kind: "block", screenId: screen.id, blockId: block.id });
                      })
                    }
                    className="flex items-center gap-1.5 rounded-md border border-cream-200 px-2 py-1.5 text-left text-[12px] hover:bg-cream-50"
                  >
                    <LayoutIcon name={BLOCKS[type].icon} size={13} />
                    {BLOCKS[type].name}
                  </button>
                ))}
              </div>
            </FieldRow>
          </>
        )}
        <Button
          variant="danger"
          disabled={usedBy.length > 0}
          title={usedBy.length ? "Remove its tab first" : undefined}
          onClick={() => {
            update((draft) => {
              draft.screens = draft.screens.filter((candidate) => candidate.id !== screen.id);
            });
            setSelection({ kind: "settings" });
          }}
        >
          <Trash2 size={13} /> Delete screen
        </Button>
      </div>
    );
  }

  if (selection.kind === "block") {
    const screen = spec.screens.find((candidate) => candidate.id === selection.screenId);
    const block = screen?.blocks.find((candidate) => candidate.id === selection.blockId);
    if (!screen || !block) return <p className="text-[13px] text-ink-500">This block was removed.</p>;
    const meta = BLOCKS[block.type as BlockType];
    const setBlock = (fn: (target: NonNullable<typeof block>) => void) =>
      update((draft) => {
        const target = draft.screens.find((candidate) => candidate.id === screen.id)!.blocks.find((candidate) => candidate.id === block.id)!;
        fn(target);
      });
    return (
      <div className="space-y-3">
        <Problems issues={mine} />
        <div className="flex items-center gap-2 text-[12px] text-ink-500">
          <LayoutIcon name={meta?.icon ?? "star"} />
          <span className="font-medium text-ink-900">{meta?.name ?? block.type}</span>
          <code>{block.id}</code> on <code>{screen.id}</code>
          {meta?.feature && <Badge>feature: {meta.feature}</Badge>}
        </div>
        <FieldRow label="Visible to">
          <VisibilitySelect
            value={block.visibleTo}
            onChange={(visibleTo) =>
              setBlock((target) => {
                if (visibleTo) target.visibleTo = visibleTo;
                else delete target.visibleTo;
              })
            }
          />
        </FieldRow>
        <BlockConfigForm
          block={block}
          spec={spec}
          onChange={(config) =>
            setBlock((target) => {
              target.config = config;
            })
          }
        />
        {source.kind === "trip" && meta?.data && meta.data !== "none" && <BlockDataReset tripId={source.tripId} blockId={block.id} />}
      </div>
    );
  }

  if (selection.kind === "moreSection") {
    const section = spec.moreMenu?.[selection.section];
    if (!section) return <p className="text-[13px] text-ink-500">Select something in the structure.</p>;
    return (
      <div className="space-y-3">
        <Problems issues={mine} />
        <FieldRow label="Section title (optional)">
          <LabelInput
            value={section.title}
            optional
            onChange={(title) =>
              update((draft) => {
                const target = draft.moreMenu![selection.section];
                if (title) target.title = title;
                else delete target.title;
              })
            }
          />
        </FieldRow>
        <Button
          variant="danger"
          onClick={() => {
            update((draft) => {
              draft.moreMenu!.splice(selection.section, 1);
            });
            setSelection({ kind: "settings" });
          }}
        >
          <Trash2 size={13} /> Delete section
        </Button>
      </div>
    );
  }

  if (selection.kind === "moreRow") {
    const row = spec.moreMenu?.[selection.section]?.rows[selection.row];
    if (!row) return <p className="text-[13px] text-ink-500">Select something in the structure.</p>;
    const setRow = (fn: (target: NonNullable<typeof row>) => void) =>
      update((draft) => {
        fn(draft.moreMenu![selection.section].rows[selection.row]);
      });
    return (
      <div className="space-y-3">
        <Problems issues={mine} />
        <FieldRow label="Label">
          <LabelInput value={row.label} onChange={(label) => setRow((target) => void (target.label = label ?? {}))} />
        </FieldRow>
        <FieldRow label="Description (optional)">
          <LabelInput
            value={row.description}
            optional
            onChange={(description) =>
              setRow((target) => {
                if (description) target.description = description;
                else delete target.description;
              })
            }
          />
        </FieldRow>
        <FieldRow label="Icon">
          <IconPicker value={row.icon} onChange={(icon) => icon && setRow((target) => void (target.icon = icon))} />
        </FieldRow>
        <FieldRow label="When tapped">
          <ActionEditor value={row.action} spec={spec} onChange={(action) => action && setRow((target) => void (target.action = action))} />
        </FieldRow>
        <FieldRow label="Visible to">
          <VisibilitySelect
            value={row.visibleTo}
            onChange={(visibleTo) =>
              setRow((target) => {
                if (visibleTo) target.visibleTo = visibleTo;
                else delete target.visibleTo;
              })
            }
          />
        </FieldRow>
      </div>
    );
  }
  return null;
}

function BlockDataReset({ tripId, blockId }: { tripId: Id<"trips">; blockId: string }) {
  const counts = useQuery(api.adminLayouts.blockDataCounts, { tripId });
  const reset = useMutation(api.adminLayouts.resetBlockData);
  const [open, setOpen] = useState(false);
  const count = counts?.find((row) => row.blockId === blockId)?.count ?? 0;
  return (
    <div className="flex items-center justify-between rounded-md border border-cream-200 px-2.5 py-2 text-[12px]">
      <span className="text-ink-500">Saved progress on this trip: {count} entr{count === 1 ? "y" : "ies"}</span>
      <Button variant="danger" disabled={!count} onClick={() => setOpen(true)}>
        Reset progress
      </Button>
      <ConfirmDialog
        open={open}
        title="Reset everyone's progress in this block?"
        description="Every tick, answer and photo saved in this block on this trip is deleted."
        confirmLabel="Reset"
        onConfirm={async () => {
          await reset({ tripId, blockId });
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

