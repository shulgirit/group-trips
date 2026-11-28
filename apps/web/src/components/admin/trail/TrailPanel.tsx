"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { completedStages, regionName, type RoutePack, segmentName, segmentOf, segmentStages, stageMinAge, stageMinutes, tripStages } from "@together/shared/route/index";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { A, Badge, Button, Card, DataTable, Empty, Field, inputClass, Kpi, Loading, Notice } from "../ui";
import { useRun } from "../useRun";
import { TrailLinePreview } from "./TrailLine";

/**
 * A trip's route expedition: progress (group, families, regions), walks (remove one), outings, organizer notes and
 * split points per segment, the no-dates switch and resets. Route data exists only while the trip's published
 * layout has trail blocks (Layout tab → the expedition template). The route pack comes from adminTrail.pack.
 */
export function TrailPanel({ tripId }: { tripId: Id<"trips"> }) {
  const overview = useQuery(api.adminTrail.overview, { tripId });
  const pack = useQuery(api.adminTrail.pack, { tripId });
  const setNote = useMutation(api.adminTrail.setSegmentNote);
  const removeWalk = useMutation(api.adminTrail.removeWalk);
  const reset = useMutation(api.adminTrail.resetTrail);
  const setOpenEnded = useMutation(api.adminTrail.setOpenEnded);
  const { run, busy, status } = useRun();
  const [segment, setSegment] = useState<number | null>(null);
  const [resetting, setResetting] = useState<"progress" | "all" | null>(null);

  if (overview === undefined || pack === undefined) return <Loading />;
  if (overview === null || pack === null) return <Empty>Trip not found.</Empty>;
  const g = overview.group;

  return (
    <>
      {status}
      {!overview.enabled && (
        <div className="mb-3">
          <Notice tone="amber">This trip&apos;s published layout has no trail blocks, so the app shows no trail. Use the Layout tab → start from the expedition template and publish.</Notice>
        </div>
      )}
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Kpi label="Walked (group)" value={`${g.doneKm} / ${overview.totalKm} km`} hint={`${g.percent}%`} />
        <Kpi
          label="Kid stages walked"
          value={`${completedStages(tripStages(pack, overview.notes), { segments: g.segments.map((row) => ({ ...row, ranges: row.ranges as [number, number][] })) }).length} / ${tripStages(pack, overview.notes).length}`}
          hint={`${g.completeSegments} / ${overview.segmentCount} segments`}
        />
        <Kpi label="Outings" value={overview.outings.length} hint={`${overview.outings.filter((outing) => outing.status === "done").length} done`} />
        <Kpi label="Photos" value={overview.photos} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Card title="Map">
          <div dir="ltr" className="flex justify-center">
            <TrailLinePreview pack={pack} width={280} height={520} done={g.segments.filter((row) => row.ranges.length).map((row) => ({ n: row.n, ranges: row.ranges as [number, number][] }))} selected={segment} onSelect={setSegment} />
          </div>
          <p className="mt-2 text-[11px] text-ink-400">Click a segment to edit its notes and split points. {pack.attribution}</p>
        </Card>
        <div className="space-y-4">
          <Card title="No fixed dates">
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={overview.openEnded}
                onChange={(event) => void run("open", () => setOpenEnded({ tripId, openEnded: event.target.checked }), event.target.checked ? "Now an ongoing trip (no dates shown)." : "Dates are shown again.")}
              />
              Open-ended expedition: My trips shows “Ongoing · n% done” instead of a countdown; the stored dates are only a placeholder.
            </label>
          </Card>
          <SegmentNotes key={segment ?? 0} pack={pack} tripId={tripId} segment={segment} onSegment={setSegment} notes={overview.notes} save={(n, notes, splits) => run("note", () => setNote({ tripId, segment: n, notes, splits }), `Segment ${n} saved.`)} busy={busy === "note"} />
          <Card title="Regions">
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {g.regions.map((region) => (
                <div key={region.region}>
                  <div className="flex justify-between text-[12px]">
                    <span>{regionName(pack, region.region, "en")}</span>
                    <span className="text-ink-500">
                      {region.doneKm}/{region.totalKm} km {region.complete ? "✓" : ""}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-cream-200">
                    <div className="h-1.5 rounded-full bg-sea-600" style={{ width: `${region.percent}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Families">
            {overview.families.length ? (
              <DataTable
                rows={overview.families}
                rowKey={(row) => row.id}
                initialSort={{ key: "km", dir: "desc" }}
                columns={[
                  { key: "name", label: "Family", sort: (row) => row.name, render: (row) => <span dir="auto">{row.name}</span> },
                  { key: "km", label: "Km", align: "right", sort: (row) => row.doneKm, render: (row) => row.doneKm },
                  { key: "pct", label: "%", align: "right", sort: (row) => row.percent, render: (row) => `${row.percent}%` },
                  { key: "seg", label: "Segments", align: "right", sort: (row) => row.completeSegments, render: (row) => row.completeSegments },
                ]}
              />
            ) : (
              <Empty>No families. Use Members &amp; families → Copy families from another trip.</Empty>
            )}
          </Card>
          <Card title="Badges (group)">{g.badges.length ? <div className="flex flex-wrap gap-1">{g.badges.map((badge) => <Badge key={badge}>{badge}</Badge>)}</div> : <Empty>None yet.</Empty>}</Card>
        </div>
      </div>

      <Card title={`Walks (${overview.walks.length})`} className="mt-4" pad={false}>
        <DataTable
          rows={overview.walks}
          rowKey={(row) => row.id}
          initialSort={{ key: "day", dir: "desc" }}
          columns={[
            { key: "day", label: "Day", sort: (row) => row.day, render: (row) => row.day },
            { key: "segment", label: "Segment", sort: (row) => row.segment, render: (row) => `${row.segment} · ${segmentOf(pack, row.segment) ? segmentName(segmentOf(pack, row.segment)!, "en") : ""}` },
            { key: "km", label: "Km", render: (row) => `${row.fromKm}–${row.toKm}` },
            { key: "scope", label: "Counts for", render: (row) => (row.scope === "group" ? <span dir="auto">group · {row.families.join(", ") || "—"}</span> : <span dir="auto">only {row.families.join(", ")}</span>) },
            { key: "by", label: "By", render: (row) => <span dir="auto">{row.byName}</span> },
            {
              key: "actions",
              label: "",
              align: "right",
              render: (row) => (
                <Button variant="ghost" busy={busy === row.id} onClick={() => void run(row.id, () => removeWalk({ walkId: row.id }), "Walk removed.")}>
                  Remove
                </Button>
              ),
            },
          ]}
          empty="Nothing walked yet."
        />
      </Card>

      <Card title={`Outings (${overview.outings.length})`} className="mt-4" pad={false}>
        <DataTable
          rows={overview.outings}
          rowKey={(row) => row.id}
          initialSort={{ key: "day", dir: "desc" }}
          columns={[
            { key: "day", label: "Day", sort: (row) => row.day ?? "", render: (row) => row.day ?? "not decided" },
            { key: "title", label: "Outing", render: (row) => <span dir="auto">{row.title || row.route}</span> },
            { key: "route", label: "Route", render: (row) => <span dir="auto">{row.route}</span> },
            { key: "status", label: "Status", render: (row) => <Badge tone={row.status === "done" ? "green" : "gray"}>{row.status}</Badge> },
            { key: "families", label: "Families", render: (row) => <span dir="auto">{row.families.join(", ") || "—"}</span> },
            { key: "by", label: "Planned by", render: (row) => <span dir="auto">{row.createdByName}</span> },
          ]}
          empty="No outings yet."
        />
      </Card>

      <Card title="Reset" className="mt-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="danger" onClick={() => setResetting("progress")}>
            Reset progress…
          </Button>
          <Button variant="danger" onClick={() => setResetting("all")}>
            Reset progress, outings and photos…
          </Button>
        </div>
      </Card>
      <ConfirmDialog
        open={resetting !== null}
        title={resetting === "all" ? "Delete all expedition data?" : "Reset expedition progress?"}
        description={resetting === "all" ? "Every walk, outing (and its schedule event) and photo of this trip's trail is deleted. Families and notes stay." : "Every walk is deleted; outings go back to planned. Photos and notes stay."}
        confirmLabel="Reset"
        onConfirm={async () => {
          await run("reset", () => reset({ tripId, ...(resetting === "all" ? { outings: true, photos: true } : {}) }), "Trail reset.");
          setResetting(null);
        }}
        onClose={() => setResetting(null)}
      />
    </>
  );
}

function SegmentNotes({
  pack,
  segment,
  onSegment,
  notes,
  save,
  busy,
}: {
  pack: RoutePack;
  tripId: Id<"trips">;
  segment: number | null;
  onSegment: (n: number | null) => void;
  notes: { segment: number; notes: string; splits: number[] }[];
  save: (n: number, notes: string, splits: number[]) => Promise<unknown>;
  busy: boolean;
}) {
  const current = segment ? notes.find((row) => row.segment === segment) : undefined;
  const [text, setText] = useState(current?.notes ?? "");
  const [splits, setSplits] = useState((current?.splits ?? []).join(", "));
  const info = segment ? segmentOf(pack, segment) : null;
  const parsed = splits
    .split(/[,\s]+/)
    .map(Number)
    .filter((km) => Number.isFinite(km) && km > 0);
  return (
    <Card title="Segment notes & split points" actions={<span className="text-xs text-ink-500">{notes.length} segments with notes</span>}>
      <div className="space-y-3">
        <select className={inputClass} value={segment ?? ""} onChange={(event) => onSegment(event.target.value ? Number(event.target.value) : null)} aria-label="Segment">
          <option value="">Choose a segment…</option>
          {pack.segments.map((row) => (
            <option key={row.n} value={row.n}>
              {row.n}. {segmentName(row, "en")} · {row.km} km{notes.some((note) => note.segment === row.n) ? " · ✎" : ""}
            </option>
          ))}
        </select>
        {info && (
          <>
            <p className="text-[12px] text-ink-500">
              {regionName(pack, info.region, "en")} · {info.effort} · water {info.water} · flags: {info.flags.join(", ") || "none"}
              {pack.infoUrl ? (
                <>
                  {" · "}
                  <A href={pack.infoUrl}>official page</A>
                </>
              ) : null}
            </p>
            <Field label="Notes members see on the segment">
              <textarea className={`${inputClass} h-24 py-2`} dir="auto" value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} />
            </Field>
            <Field label="Stage split points (km from the segment's start, comma separated; empty = the suggested kid stages)" hint={`Stages: ${segmentStages(pack, info.n, parsed).map((stage) => `${stage.fromKm}–${stage.toKm}`).join(" · ")} km`}>
              <input className={inputClass} value={splits} onChange={(event) => setSplits(event.target.value)} placeholder="e.g. 4.5, 9" />
            </Field>
            <StagesTable pack={pack} n={info.n} splits={parsed} />
            <Button variant="primary" busy={busy} onClick={() => void save(info.n, text, parsed)}>
              Save segment {info.n}
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

const ACCESS_LABEL = { parking: "P parking", road: "road", approx: "≈ no access" } as const;

/** The kid-sized stages of a segment (with these split points): length, kid time and age, access at each end, names. */
function StagesTable({ pack, n, splits }: { pack: RoutePack; n: number; splits: number[] }) {
  const segment = segmentOf(pack, n);
  const stages = segmentStages(pack, n, splits);
  if (!segment) return null;
  const name = (value: { he?: string; en?: string } | undefined) => value?.en ?? value?.he ?? "";
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[12px]">
        <thead className="text-left text-ink-500">
          <tr>
            <th className="py-1 pe-3">Stage</th>
            <th className="py-1 pe-3">km</th>
            <th className="py-1 pe-3">Kids</th>
            <th className="py-1 pe-3">Start</th>
            <th className="py-1 pe-3">End</th>
            <th className="py-1">Names</th>
          </tr>
        </thead>
        <tbody>
          {stages.map((stage) => (
            <tr key={stage.id} className="border-t border-cream-200">
              <td className="py-1 pe-3 font-medium">
                {stage.id}
                {stage.custom ? " ✎" : ""}
              </td>
              <td className="py-1 pe-3">
                {stage.fromKm}–{stage.toKm} ({stage.km})
              </td>
              <td className="py-1 pe-3">
                {Math.round((stageMinutes(stage.km, segment.effort) / 60) * 10) / 10} h · {stageMinAge(segment)}+{stage.water ? " · water" : ""}
              </td>
              <td className={`py-1 pe-3 ${stage.startAccess === "approx" ? "text-amber-700" : ""}`}>{ACCESS_LABEL[stage.startAccess]}</td>
              <td className={`py-1 pe-3 ${stage.endAccess === "approx" ? "text-amber-700" : ""}`}>{ACCESS_LABEL[stage.endAccess]}</td>
              <td className="py-1" dir="auto">
                {[name(stage.startName), name(stage.endName)].filter(Boolean).join(" → ")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Members & families → copy the families (and their people, not app seats) of another trip into this one. */
export function CopyFamiliesCard({ tripId }: { tripId: Id<"trips"> }) {
  const trips = useQuery(api.admin.listTrips, { limit: 200 });
  const copy = useMutation(api.adminTrail.copyFamilies);
  const { run, busy, status } = useRun();
  const [from, setFrom] = useState("");
  return (
    <Card title="Copy families from another trip" className="mt-4">
      {status}
      <p className="mb-2 text-[12px] text-ink-500">Copies each family and its people (names, kids, ages). App seats are not copied: people join this trip with its invite links. Families whose name already exists here are skipped.</p>
      <div className="flex flex-wrap items-end gap-2">
        <select className={`${inputClass} max-w-md`} value={from} onChange={(event) => setFrom(event.target.value)} aria-label="Source trip">
          <option value="">Choose a trip…</option>
          {(trips ?? [])
            .filter((row) => row.id !== tripId)
            .map((row) => (
              <option key={row.id} value={row.id}>
                {row.name} · {row.ownerName} · {row.startDate}
              </option>
            ))}
        </select>
        <Button
          variant="primary"
          disabled={!from}
          busy={busy === "copy"}
          onClick={() =>
            void run("copy", async () => {
              const result = await copy({ fromTripId: from as Id<"trips">, toTripId: tripId });
              return result;
            }).then((result) => result && setFrom(""))
          }
        >
          Copy families
        </Button>
      </div>
    </Card>
  );
}

/** Trips page: create an open-ended expedition trip on the default route for an owner (template applied, families optional). */
export function CreateTrailTripCard() {
  const router = useRouter();
  const trips = useQuery(api.admin.listTrips, { limit: 200 });
  const create = useMutation(api.adminTrail.createTrailTrip);
  const ensureTemplate = useMutation(api.adminTrail.createTrailTemplate);
  const { run, busy, status } = useRun();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [from, setFrom] = useState("");
  return (
    <Card title="Route expedition" className="mb-4">
      {status}
      <p className="mb-2 text-[12px] text-ink-500">
        Creates an open-ended trip (no dates) owned by the account with this email, with the route&apos;s expedition layout published and, optionally, the families of another trip. Nothing is
        sent to anyone; the owner shares the invite link.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <input className={`${inputClass} max-w-xs`} placeholder="Owner email" value={email} onChange={(event) => setEmail(event.target.value)} aria-label="Owner email" />
        <input className={`${inputClass} max-w-[200px]`} dir="auto" placeholder="Trip name (default: the route's)" value={name} onChange={(event) => setName(event.target.value)} aria-label="Trip name" />
        <select className={`${inputClass} max-w-sm`} value={from} onChange={(event) => setFrom(event.target.value)} aria-label="Copy families from">
          <option value="">No families (add later)</option>
          {(trips ?? []).map((row) => (
            <option key={row.id} value={row.id}>
              Families of: {row.name} · {row.ownerName}
            </option>
          ))}
        </select>
        <Button
          variant="primary"
          disabled={!email.trim()}
          busy={busy === "create"}
          onClick={() =>
            void run("create", () => create({ ownerEmail: email, name, ...(from ? { copyFamiliesFrom: from as Id<"trips"> } : {}) })).then((result) => {
              if (result) router.push(`/admin/trips/${result.tripId}`);
            })
          }
        >
          Create expedition trip
        </Button>
        <Button busy={busy === "template"} onClick={() => void run("template", () => ensureTemplate({}), "The expedition template is up to date.")}>
          Create / update template
        </Button>
      </div>
    </Card>
  );
}
