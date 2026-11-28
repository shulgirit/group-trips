"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { type AddonsState, canonicalJson, compileLayout, normalizeState, stateChanges } from "@together/shared/addons/index";
import { hasTrailBlocks, type LayoutSpec, type TripRoleName, validateLayout } from "@together/shared/layout/index";
import { useMutation, useQuery } from "convex/react";
import { AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PhonePreview } from "../layout/PhonePreview";
import { TrailPanel } from "../trail/TrailPanel";
import { Badge, Button, Card, DataTable, errorText, fmtAgo, fmtDateTime, inputClass, Loading, Notice } from "../ui";
import { StateEditor } from "./StateEditor";

/**
 * Trip page → Add-ons (edit the draft, live preview, publish as a new version) and → Versions (history, rollback).
 * The draft autosaves; members see nothing until Publish.
 */

type TripState = NonNullable<ReturnType<typeof useTripState>>;
const useTripState = (tripId: Id<"trips">) => useQuery(api.adminAddons.tripState, { tripId });

export function TripAddonsTab({ tripId, onOpenAdvanced }: { tripId: Id<"trips">; onOpenAdvanced: () => void }) {
  const data = useTripState(tripId);
  if (data === undefined) return <Loading />;
  if (data === null) return <Notice tone="red">Trip not found.</Notice>;
  return <AddonsEditor tripId={tripId} data={data} onOpenAdvanced={onOpenAdvanced} />;
}

function AddonsEditor({ tripId, data, onOpenAdvanced }: { tripId: Id<"trips">; data: TripState; onOpenAdvanced: () => void }) {
  const serverDraft = data.draft as AddonsState;
  const serverCanon = canonicalJson(serverDraft);
  const [working, setWorking] = useState<AddonsState>(() => normalizeState(serverDraft));
  const [savedCanon, setSavedCanon] = useState(serverCanon);
  const [seenServer, setSeenServer] = useState(serverCanon);
  const workingCanon = canonicalJson(working);
  const dirty = workingCanon !== savedCanon;
  // The server moved (publish, rollback, discard, another tab): follow it unless there are unsaved edits here
  if (serverCanon !== seenServer) {
    setSeenServer(serverCanon);
    if (!dirty) {
      setWorking(normalizeState(serverDraft));
      setSavedCanon(serverCanon);
    }
  }

  const saveDraft = useMutation(api.adminAddons.saveDraft);
  const publish = useMutation(api.adminAddons.publish);
  const discard = useMutation(api.adminAddons.discardDraft);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState<null | "publish" | "discard">(null);

  const save = useCallback(
    async (state: AddonsState) => {
      try {
        await saveDraft({ tripId, state });
        setSavedCanon(canonicalJson(state));
        setError("");
        return true;
      } catch (err) {
        setError(errorText(err));
        return false;
      }
    },
    [saveDraft, tripId]
  );
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => void save(working), 700);
    return () => clearTimeout(timer);
  }, [dirty, working, save]);

  const compiled = useMemo(() => compileLayout(working, data.context), [working, data.context]);
  const validation = useMemo(() => validateLayout(JSON.parse(JSON.stringify(compiled.spec))), [compiled]);
  const problems = [...compiled.issues, ...(validation.ok ? [] : validation.issues.slice(0, 5).map((issue) => `${issue.path || "layout"}: ${issue.message}`))];

  const published = data.published as AddonsState | null;
  const changes = published ? stateChanges(published, working) : null;
  const live = data.currentVersion;
  const nextVersion = (data.versions[0]?.version ?? 0) + 1;
  const canPublish = problems.length === 0 && (data.mode === "advanced" || (changes?.length ?? 0) > 0);
  const overrides = data.baseSetup ? stateChanges(data.baseSetup as AddonsState, working) : null;
  const showTrail = working.addons.some((entry) => entry.id === "route") || hasTrailBlocks(data.currentSpec as LayoutSpec | null);

  async function doPublish() {
    setError("");
    if (dirty && !(await save(working))) return;
    try {
      const { version } = await publish({ tripId });
      setNotice(`Published version ${version}. Members' apps update now.`);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="space-y-3">
      {data.mode === "advanced" && (
        <Notice tone="amber">
          <div className="flex items-start gap-2">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <div>
              This trip runs an <b>advanced layout</b> (version {live}), edited by hand in{" "}
              <button type="button" className="underline" onClick={onOpenAdvanced}>
                Advanced layout
              </button>
              . The add-ons below are a draft read from it. <b>Publishing add-ons replaces the advanced layout</b> (it stays in Versions, one click to roll back).
            </div>
          </div>
        </Notice>
      )}
      <DraftBar
        mode={data.mode}
        live={live}
        changes={changes}
        dirty={dirty}
        nextVersion={nextVersion}
        canPublish={canPublish}
        problems={problems}
        onDiscard={() => setConfirm("discard")}
        onPublish={() => setConfirm("publish")}
      />
      {error && <Notice tone="red">{error}</Notice>}
      {notice && <Notice>{notice}</Notice>}
      {data.client && (
        <p className="text-[12px] text-ink-500">
          Client:{" "}
          <Link className="text-sea-600 underline" href={`/admin/clients/${data.client.id}`}>
            {data.client.name}
          </Link>
          {overrides === null
            ? " · not using the client's starting setup"
            : overrides.length
              ? ` · differs from the client setup: ${overrides.join("; ")} (kept when the setup is applied again)`
              : " · matches the client setup"}
        </p>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <StateEditor
          title="This trip's add-ons"
          state={working}
          onChange={setWorking}
          context={data.context}
          baseline={published}
          extra={(entry) => (entry.id === "route" && showTrail ? <RouteData tripId={tripId} /> : null)}
        />
        <div className="xl:sticky xl:top-16">
          <Preview spec={compiled.spec} trip={{ name: data.trip.name, cover: data.trip.cover }} label="Preview (draft)" />
        </div>
      </div>

      <ConfirmDialog
        open={confirm === "publish"}
        title={`Publish version ${nextVersion}?`}
        description={
          data.mode === "advanced"
            ? "This replaces the advanced layout on members' phones right away. The advanced layout stays in Versions to roll back."
            : "Members' apps update right away. You can roll back from Versions."
        }
        items={changes ?? undefined}
        confirmLabel={`Publish version ${nextVersion}`}
        onConfirm={async () => {
          await doPublish();
          setConfirm(null);
        }}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "discard"}
        title="Discard the draft?"
        description="The add-ons go back to what members see now."
        items={changes ?? undefined}
        confirmLabel="Discard"
        onConfirm={async () => {
          try {
            await discard({ tripId });
            setNotice("Draft discarded.");
          } catch (err) {
            setError(errorText(err));
          }
          setConfirm(null);
        }}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}

function DraftBar({
  mode,
  live,
  changes,
  dirty,
  nextVersion,
  canPublish,
  problems,
  onDiscard,
  onPublish,
}: {
  mode: "default" | "addons" | "advanced";
  live: number | null;
  changes: string[] | null;
  dirty: boolean;
  nextVersion: number;
  canPublish: boolean;
  problems: string[];
  onDiscard: () => void;
  onPublish: () => void;
}) {
  const [open, setOpen] = useState(false);
  const count = changes?.length ?? 0;
  const sees = live ? `Users see version ${live}` : "Users see the standard app";
  const text =
    mode === "advanced" ? `Draft add-ons (not live). ${sees} (advanced layout).` : count ? `Draft: ${count} change${count === 1 ? "" : "s"} not published yet. ${sees}.` : `No unpublished changes. ${sees}.`;
  return (
    <div className={`rounded-lg border px-3 py-2.5 ${count || mode === "advanced" ? "border-brass-300 bg-brass-100/60" : "border-cream-200 bg-white"}`}>
      <div className="flex flex-wrap items-center gap-2">
        {count > 0 ? (
          <button type="button" className="flex items-center gap-1 text-[13px] font-medium" onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {text}
          </button>
        ) : (
          <span className="text-[13px] font-medium">{text}</span>
        )}
        <span className="text-[12px] text-ink-500">{dirty ? "Saving…" : "Draft saved"}</span>
        <span className="flex-1" />
        {(count > 0 || mode === "advanced") && (
          <Button variant="ghost" onClick={onDiscard}>
            Discard
          </Button>
        )}
        <Button variant="primary" disabled={!canPublish} onClick={onPublish} title={problems.length ? problems.join(" ") : !canPublish ? "No changes to publish" : undefined}>
          Publish version {nextVersion}
        </Button>
      </div>
      {open && count > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-6 text-[12px] text-ink-700">
          {changes!.map((change) => (
            <li key={change}>{change}</li>
          ))}
        </ul>
      )}
      {problems.length > 0 && <p className="mt-1 text-[12px] text-terra-600">Can&apos;t publish yet: {problems.join(" ")}</p>}
    </div>
  );
}

function RouteData({ tripId }: { tripId: Id<"trips"> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-cream-200 bg-white">
      <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] font-medium" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Route data: progress, outings, notes and split points
      </button>
      {open && (
        <div className="border-t border-cream-200 p-3">
          <TrailPanel tripId={tripId} />
        </div>
      )}
    </div>
  );
}

/** The phone preview with role and language pickers (taps on tabs and More rows navigate). */
export function Preview({ spec, trip, label }: { spec: LayoutSpec; trip: { name: string; cover: string | null }; label: string }) {
  const [role, setRole] = useState<TripRoleName>("member");
  const [locale, setLocale] = useState<"he" | "en" | "ar" | "es">("he");
  const [screenId, setScreenId] = useState<string | null>(null);
  const screen = screenId && spec.screens.some((candidate) => candidate.id === screenId) ? screenId : null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-center gap-2 text-[12px]">
        <span className="font-medium text-ink-700">{label}</span>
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
      <PhonePreview spec={spec} role={role} locale={locale} screenId={screen} selectedBlockId={null} onOpenScreen={setScreenId} onSelectBlock={() => undefined} trip={trip} />
    </div>
  );
}

// ─── versions ──────────────────────────────────────────────────────

export function TripVersionsTab({ tripId }: { tripId: Id<"trips"> }) {
  const data = useTripState(tripId);
  const rollback = useMutation(api.adminAddons.rollback);
  const [target, setTarget] = useState<number | null>(null);
  const [error, setError] = useState("");
  if (data === undefined) return <Loading />;
  if (data === null) return <Notice tone="red">Trip not found.</Notice>;
  return (
    <Card title="Versions" pad={false}>
      <p className="border-b border-cream-200 px-4 py-2 text-[12px] text-ink-500">
        Every publish is a version members&apos; apps can be pointed back to. &quot;Add-ons&quot; versions were made on the Add-ons tab; &quot;advanced&quot; ones in Advanced layout or from a template.
      </p>
      {error && <Notice tone="red">{error}</Notice>}
      {data.versions.length === 0 ? (
        <p className="p-4 text-[13px] text-ink-500">Never published: members see the standard app.</p>
      ) : (
        <DataTable
          rows={data.versions}
          rowKey={(row) => String(row.version)}
          columns={[
            {
              key: "version",
              label: "Version",
              render: (row) => (
                <span className="flex items-center gap-1.5">
                  v{row.version}
                  {row.version === data.currentVersion && <Badge tone="green">live</Badge>}
                </span>
              ),
            },
            { key: "source", label: "Made with", render: (row) => (row.fromAddons ? <Badge tone="blue">add-ons</Badge> : <Badge>advanced</Badge>) },
            { key: "when", label: "When", render: (row) => <span title={fmtDateTime(row.createdAt)}>{fmtAgo(row.createdAt)}</span> },
            { key: "by", label: "By", render: (row) => row.createdByName },
            {
              key: "changes",
              label: "What changed",
              render: (row) => (
                <span className="text-[12px]">
                  {row.note && <span className="block font-medium">{row.note}</span>}
                  <span className="text-ink-500">{row.changes.join(" · ")}</span>
                </span>
              ),
            },
            {
              key: "actions",
              label: "",
              render: (row) =>
                row.version !== data.currentVersion ? (
                  <Button onClick={() => setTarget(row.version)}>Roll back to v{row.version}</Button>
                ) : null,
            },
          ]}
        />
      )}
      <ConfirmDialog
        open={target !== null}
        title={`Roll back to version ${target}?`}
        description="Members' apps switch to that version right away. Nothing is deleted: every version stays here. An add-ons version also becomes the Add-ons draft again."
        confirmLabel={`Roll back to v${target}`}
        onConfirm={async () => {
          try {
            await rollback({ tripId, version: target! });
            setError("");
          } catch (err) {
            setError(errorText(err));
          }
          setTarget(null);
        }}
        onClose={() => setTarget(null)}
      />
    </Card>
  );
}
