"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { type AddonsState, addonManifest, canonicalJson, compileLayout, normalizeState } from "@together/shared/addons/index";
import { useMutation, useQuery } from "convex/react";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { StateEditor } from "@/components/admin/addons/StateEditor";
import { Preview } from "@/components/admin/addons/TripAddons";
import { Area, FormDialog, Text } from "@/components/admin/forms";
import { A, Badge, Button, Card, Empty, errorText, Field, inputClass, Loading, Notice, PageHeader } from "@/components/admin/ui";
import { useRun } from "@/components/admin/useRun";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

type ClientPage = NonNullable<ReturnType<typeof useClient>>;
const useClient = (clientId: Id<"clients">) => useQuery(api.adminClients.get, { clientId });

/** Admin → Clients → one client: details, starting setup, its trips and "new trip for this client". */
export default function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const clientId = id as Id<"clients">;
  const client = useClient(clientId);
  const [editing, setEditing] = useState(false);
  const [newTrip, setNewTrip] = useState(false);
  if (client === undefined) return <Loading />;
  if (client === null) return <Empty>Client not found.</Empty>;
  return (
    <>
      <div className="mb-1 text-[12px] text-ink-500">
        <Link href="/admin/clients" className="hover:underline">
          Clients
        </Link>{" "}
        › <bdi>{client.name}</bdi>
      </div>
      <PageHeader
        title={<bdi>{client.name}</bdi>}
        subtitle={
          <>
            {client.contact ? (
              <>
                contact <bdi>{client.contact}</bdi> ·{" "}
              </>
            ) : null}
            {client.trips.length} trip{client.trips.length === 1 ? "" : "s"}
          </>
        }
        actions={
          <span className="flex gap-2">
            <Button onClick={() => setEditing(true)}>Edit details</Button>
            <Button variant="primary" onClick={() => setNewTrip(true)}>
              <Plus size={13} /> New trip for this client
            </Button>
          </span>
        }
      />
      {client.notes && <p className="mb-4 whitespace-pre-wrap rounded-lg border border-cream-200 bg-white p-3 text-[13px] text-ink-700">{client.notes}</p>}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <SetupCard client={client} />
          <TripsCard client={client} />
        </div>
        <div className="xl:sticky xl:top-16">
          <SetupPreview client={client} />
        </div>
      </div>
      {editing && <EditClientDialog client={client} onClose={() => setEditing(false)} />}
      {newTrip && <NewTripDialog client={client} onClose={() => setNewTrip(false)} />}
    </>
  );
}

function SetupPreview({ client }: { client: ClientPage }) {
  const { spec } = compileLayout(client.setup as AddonsState, client.context);
  return <Preview spec={spec} trip={{ name: client.setupName || client.name, cover: null }} label="Preview (saved setup)" />;
}

/** The starting setup: edit locally, Save, then "Apply to all N trips…". */
function SetupCard({ client }: { client: ClientPage }) {
  const saved = client.setup as AddonsState;
  const savedCanon = canonicalJson(saved);
  const [working, setWorking] = useState<AddonsState>(() => normalizeState(saved));
  const [seen, setSeen] = useState(savedCanon);
  const dirty = canonicalJson(working) !== savedCanon;
  if (savedCanon !== seen) {
    setSeen(savedCanon);
    if (!dirty) setWorking(normalizeState(saved));
  }
  const saveSetup = useMutation(api.adminClients.saveSetup);
  const update = useMutation(api.adminClients.update);
  const [setupName, setSetupName] = useState(client.setupName);
  const [applying, setApplying] = useState(false);
  const { run, busy, status } = useRun();
  const issues = compileLayout(working, client.context).issues;
  const activeTrips = client.trips.filter((trip) => trip.status !== "archived");

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          Starting setup <Badge tone="green">used for new trips</Badge>
        </span>
      }
    >
      {status}
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Field label="Setup name (shown on the button that creates trips)">
          <input className={`${inputClass} w-72`} dir="auto" value={setupName} placeholder="e.g. Families on the trail" onChange={(event) => setSetupName(event.target.value)} />
        </Field>
        {setupName !== client.setupName && (
          <Button busy={busy === "name"} onClick={() => void run("name", () => update({ clientId: client.id as Id<"clients">, setupName }), "Name saved.")}>
            Save name
          </Button>
        )}
      </div>
      <StateEditor
        title="What every new trip of this client gets"
        state={working}
        onChange={setWorking}
        context={client.context}
        baseline={saved}
        hint={<p className="text-[12px] text-ink-500">Changing the setup doesn&apos;t touch existing trips until you apply it.</p>}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-cream-200 pt-3">
        <Button variant="primary" disabled={!dirty || issues.length > 0} busy={busy === "save"} onClick={() => void run("save", () => saveSetup({ clientId: client.id as Id<"clients">, setup: working }), "Setup saved.")}>
          Save setup
        </Button>
        {dirty && (
          <Button variant="ghost" onClick={() => setWorking(normalizeState(saved))}>
            Discard changes
          </Button>
        )}
        <span className="flex-1" />
        <Button disabled={dirty || !activeTrips.length} onClick={() => setApplying(true)} title={dirty ? "Save the setup first" : undefined}>
          Apply to all {activeTrips.length} trip{activeTrips.length === 1 ? "" : "s"}…
        </Button>
      </div>
      <p className="mt-2 text-[12px] text-ink-500">
        Applying keeps changes made on a single trip, shows you the trips it changes first, and publishes a new version of each (undo per trip in its Versions tab).
      </p>
      {issues.length > 0 && <Notice tone="red">{issues.join(" ")}</Notice>}
      {applying && <ApplyDialog clientId={client.id as Id<"clients">} onClose={() => setApplying(false)} />}
    </Card>
  );
}

function ApplyDialog({ clientId, onClose }: { clientId: Id<"clients">; onClose: () => void }) {
  const preview = useQuery(api.adminClients.applyPreview, { clientId });
  const apply = useMutation(api.adminClients.applyToAll);
  const [result, setResult] = useState("");
  const updates = preview?.filter((plan) => plan.action === "update") ?? [];
  return (
    <FormDialog
      wide
      title="Apply the setup to all trips?"
      subtitle="Each trip below keeps its own changes. Trips that change get a new version, live on members' phones right away."
      submitLabel={updates.length ? `Publish ${updates.length} trip${updates.length === 1 ? "" : "s"}` : "Mark trips up to date"}
      onClose={onClose}
      onSubmit={async () => {
        const done = await apply({ clientId });
        setResult(`${done.updated.length} published, ${done.marked.length} already matched, ${done.skipped.length} skipped.`);
        return false;
      }}
      footer={result}
    >
      {preview === undefined ? (
        <Loading />
      ) : preview.length === 0 ? (
        <p className="text-[13px] text-ink-500">This client has no trips.</p>
      ) : (
        <ul className="divide-y divide-cream-200 rounded-md border border-cream-200">
          {preview.map((plan) => (
            <li key={plan.tripId} className="space-y-1 p-3 text-[13px]">
              <div className="flex items-center gap-2">
                <b className="flex-1">
                  <bdi>{plan.name}</bdi>
                </b>
                {plan.action === "update" ? <Badge tone="blue">new version</Badge> : plan.action === "mark" ? <Badge tone="green">no change</Badge> : <Badge tone="amber">skipped</Badge>}
              </div>
              {plan.action === "skip" && <p className="text-[12px] text-brass-600">{plan.reason}</p>}
              {plan.changes.length > 0 && (
                <ul className="list-disc pl-5 text-[12px] text-ink-700">
                  {plan.changes.map((change) => (
                    <li key={change}>{change}</li>
                  ))}
                </ul>
              )}
              {plan.kept.length > 0 && <p className="text-[12px] text-ink-500">Keeps this trip&apos;s own changes: {plan.kept.join("; ")}</p>}
            </li>
          ))}
        </ul>
      )}
    </FormDialog>
  );
}

const STATUS_TONE = { "up to date": "green", differs: "amber", "not using setup": "gray" } as const;

function TripsCard({ client }: { client: ClientPage }) {
  const trips = useQuery(api.admin.listTrips, { limit: 200 });
  const assign = useMutation(api.adminClients.assignTrip);
  const { run, status } = useRun();
  const [adding, setAdding] = useState("");
  const [unlinking, setUnlinking] = useState<{ id: Id<"trips">; name: string } | null>(null);
  const mine = new Set(client.trips.map((trip) => trip.id as string));
  return (
    <Card title="Trips">
      {status}
      {client.trips.length === 0 ? (
        <p className="text-[13px] text-ink-500">No trips yet. Create one with &quot;New trip for this client&quot;, or link an existing trip below.</p>
      ) : (
        <ul className="divide-y divide-cream-200">
          {client.trips.map((trip) => (
            <li key={trip.id} className="flex flex-wrap items-center gap-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1">
                <A href={`/admin/trips/${trip.id}?tab=addons`}>
                  <bdi>{trip.name}</bdi>
                </A>
                <span className="block text-[12px] text-ink-500">
                  {trip.openEnded ? "ongoing" : `${trip.startDate} – ${trip.endDate}`} ·{" "}
                  {trip.mode === "default" ? "standard app (no add-ons)" : trip.mode === "advanced" ? `advanced layout v${trip.version}` : `version ${trip.version}`}
                  {trip.addons.length > 0 && ` · ${trip.addons.map((addon) => addonManifest(addon)?.name ?? addon).join(", ")}`}
                  {trip.overrides.length > 0 && ` · own changes: ${trip.overrides.join("; ")}`}
                </span>
              </span>
              {trip.status === "archived" && <Badge>archived</Badge>}
              <Badge tone={STATUS_TONE[trip.setupStatus]}>{trip.setupStatus}</Badge>
              <Button variant="ghost" onClick={() => setUnlinking({ id: trip.id, name: trip.name })}>
                Unlink
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-cream-200 pt-3">
        <select className={`${inputClass} max-w-sm`} value={adding} onChange={(event) => setAdding(event.target.value)} aria-label="Link an existing trip">
          <option value="">Link an existing trip…</option>
          {(trips ?? [])
            .filter((trip) => !mine.has(trip.id))
            .map((trip) => (
              <option key={trip.id} value={trip.id}>
                {trip.name} · {trip.ownerName}
              </option>
            ))}
        </select>
        <Button
          disabled={!adding}
          onClick={() => void run("link", () => assign({ tripId: adding as Id<"trips">, clientId: client.id as Id<"clients"> }), "Trip linked. Its app is unchanged until you apply the setup.").then(() => setAdding(""))}
        >
          Link
        </Button>
      </div>
      <ConfirmDialog
        open={unlinking !== null}
        title={`Unlink ${unlinking?.name ?? ""}?`}
        description="The trip stops belonging to this client. Its app doesn't change."
        confirmLabel="Unlink"
        onConfirm={async () => {
          if (unlinking) await run("unlink", () => assign({ tripId: unlinking.id, clientId: null }), "Trip unlinked.");
          setUnlinking(null);
        }}
        onClose={() => setUnlinking(null)}
      />
    </Card>
  );
}

function EditClientDialog({ client, onClose }: { client: ClientPage; onClose: () => void }) {
  const update = useMutation(api.adminClients.update);
  const remove = useMutation(api.adminClients.remove);
  const router = useRouter();
  const [name, setName] = useState(client.name);
  const [contact, setContact] = useState(client.contact);
  const [notes, setNotes] = useState(client.notes);
  const [error, setError] = useState("");
  return (
    <FormDialog
      title="Client details"
      onClose={onClose}
      onSubmit={() => update({ clientId: client.id as Id<"clients">, name, contact, notes })}
      footer={
        client.trips.length === 0 ? (
          <button
            type="button"
            className="text-terra-600 underline"
            onClick={() =>
              void remove({ clientId: client.id as Id<"clients"> })
                .then(() => router.push("/admin/clients"))
                .catch((err) => setError(errorText(err)))
            }
          >
            Delete client
          </button>
        ) : (
          error
        )
      }
    >
      <div className="space-y-3">
        <Text label="Name" value={name} onChange={setName} required maxLength={80} />
        <Text label="Contact" value={contact} onChange={setContact} maxLength={200} />
        <Area label="Notes" value={notes} onChange={setNotes} maxLength={2000} />
        {error && <Notice tone="red">{error}</Notice>}
      </div>
    </FormDialog>
  );
}

/** Owner, name, dates or ongoing, families from another trip → a trip with the client's setup published. */
function NewTripDialog({ client, onClose }: { client: ClientPage; onClose: () => void }) {
  const router = useRouter();
  const create = useMutation(api.adminClients.createTrip);
  const trips = useQuery(api.admin.listTrips, { limit: 200 });
  const [ownerEmail, setOwnerEmail] = useState("");
  const [name, setName] = useState("");
  const [ongoing, setOngoing] = useState(true);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [from, setFrom] = useState<string>(client.trips[0]?.id ?? "");
  const setupLabel = client.setupName || "the client's setup";
  const addons = (client.setup as AddonsState).addons.filter((entry) => entry.enabled).map((entry) => addonManifest(entry.id)?.name ?? entry.id);
  return (
    <FormDialog
      title={`New trip for ${client.name}`}
      subtitle={`Starts with ${setupLabel}: ${addons.join(", ") || "the standard app"}. Nothing is sent to anyone; the owner shares the invite link.`}
      submitLabel={`Create trip with "${setupLabel}"`}
      onClose={onClose}
      onSubmit={async () => {
        if (!ongoing && (!startDate || !endDate)) throw new Error("Pick both dates, or choose Ongoing.");
        const result = await create({
          clientId: client.id as Id<"clients">,
          ownerEmail,
          name,
          ...(ongoing ? {} : { startDate, endDate }),
          ...(from ? { copyFamiliesFrom: from as Id<"trips"> } : {}),
        });
        router.push(`/admin/trips/${result.tripId}?tab=addons`);
      }}
    >
      <div className="space-y-3">
        <Text label="Owner email (an existing account)" value={ownerEmail} onChange={setOwnerEmail} required />
        <Text label="Trip name" value={name} onChange={setName} placeholder={addons.includes("Route expedition") ? "Default: the route's name" : ""} maxLength={80} />
        <fieldset className="space-y-1.5 text-[13px]">
          <legend className="mb-1 text-xs font-medium text-ink-500">Dates</legend>
          <label className="flex items-center gap-2">
            <input type="radio" checked={!ongoing} onChange={() => setOngoing(false)} /> With dates
          </label>
          {!ongoing && (
            <div className="flex gap-2 pl-6">
              <input type="date" className={`${inputClass} w-40`} value={startDate} onChange={(event) => setStartDate(event.target.value)} aria-label="Start date" />
              <input type="date" className={`${inputClass} w-40`} value={endDate} min={startDate} onChange={(event) => setEndDate(event.target.value)} aria-label="End date" />
            </div>
          )}
          <label className="flex items-center gap-2">
            <input type="radio" checked={ongoing} onChange={() => setOngoing(true)} /> Ongoing (no dates)
          </label>
        </fieldset>
        <Field label="Families" hint="Copies each family and its people (not app seats). Place, time zone and currency also come from this trip unless the setup has a route.">
          <select className={inputClass} value={from} onChange={(event) => setFrom(event.target.value)}>
            <option value="">No families (add later)</option>
            {(trips ?? []).map((trip) => (
              <option key={trip.id} value={trip.id}>
                Copy from: {trip.name} · {trip.ownerName}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </FormDialog>
  );
}
