"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import type { LayoutIconName } from "@together/shared/layout/index";
import { useMutation, useQuery } from "convex/react";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LayoutIcon } from "@/components/admin/layout/icons";
import { FormDialog, Text } from "@/components/admin/forms";
import { A, Badge, Button, Card, inputClass, Loading, PageHeader } from "@/components/admin/ui";
import { useRun } from "@/components/admin/useRun";

type Filter = "all" | "ready" | "beta" | "builtin" | "requested";

/** Admin → Add-ons: everything a trip can have, how many trips use it, and "Add to trip…". */
export default function AddonsCatalogPage() {
  const catalog = useQuery(api.adminAddons.catalog, {});
  const [filter, setFilter] = useState<Filter>("all");
  const [addingTo, setAddingTo] = useState<{ id: string; name: string } | null>(null);
  const [showBuiltins, setShowBuiltins] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const updateRequest = useMutation(api.adminAddons.updateRequest);
  const { run, status } = useRun();

  if (catalog === undefined) return <Loading />;
  const show = (kind: Filter) => filter === "all" || filter === kind;
  const openRequests = catalog.requests.filter((request) => request.status !== "declined");

  return (
    <>
      <PageHeader title="Add-ons" subtitle="Everything a trip can have. Add one to a trip here or from the trip's Add-ons tab, or to a client's starting setup." />
      {status}
      <div className="mb-4 flex flex-wrap gap-1">
        {(
          [
            ["all", "All"],
            ["ready", "Ready"],
            ["beta", "Beta"],
            ["builtin", "Built-in"],
            ["requested", `Requested${openRequests.length ? ` (${openRequests.length})` : ""}`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-full px-3 py-1 text-[12px] font-medium ${filter === key ? "bg-ink-900 text-white" : "bg-cream-100 text-ink-700 hover:bg-cream-200"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {catalog.addons
          .filter((addon) => show(addon.status))
          .map((addon) => (
            <CatalogCard
              key={addon.id}
              icon={addon.icon as LayoutIconName}
              status={
                <>
                  <Badge tone={addon.status === "ready" ? "green" : "amber"}>{addon.status === "ready" ? "Ready" : "Beta"}</Badge> <span className="text-ink-400">v{addon.version}</span>
                </>
              }
              name={addon.name}
              description={addon.description}
              lines={[`Adds: ${addon.adds}`, addon.settings.length ? `Settings: ${addon.settings.join(", ")}` : "No settings", ...(addon.soon.length ? [`Coming: ${addon.soon.join(", ")}`] : [])]}
              footer={
                <>
                  <span className="text-[12px] text-ink-500" title={addon.trips.map((trip) => trip.name).join(", ")}>
                    {addon.trips.length} trip{addon.trips.length === 1 ? "" : "s"}
                    {addon.trips.length > 0 && (
                      <>
                        {": "}
                        {addon.trips.slice(0, 2).map((trip, index) => (
                          <span key={trip.id}>
                            {index > 0 && ", "}
                            <A href={`/admin/trips/${trip.id}?tab=addons`}>
                              <bdi>{trip.name}</bdi>
                            </A>
                          </span>
                        ))}
                        {addon.trips.length > 2 && "…"}
                      </>
                    )}
                  </span>
                  <Button onClick={() => setAddingTo({ id: addon.id, name: addon.name })}>Add to trip…</Button>
                </>
              }
            />
          ))}

        {show("builtin") && (
          <CatalogCard
            icon="grid"
            status={<Badge>Built-in</Badge>}
            name={catalog.builtins
              .slice(0, 4)
              .map((part) => part.name)
              .join(", ")
              .concat("…")}
            description="The standard parts every trip has. Each can be hidden (its data stays) or renamed per trip, and tabs can move into the More menu."
            lines={showBuiltins ? catalog.builtins.map((part) => `${part.name}: ${part.description}${part.canBeTab ? " (tab)" : ""}`) : [`${catalog.builtins.length} built-in parts`]}
            footer={
              <>
                <span className="text-[12px] text-ink-500">All trips</span>
                <Button onClick={() => setShowBuiltins(!showBuiltins)}>{showBuiltins ? "Hide" : "View"}</Button>
              </>
            }
          />
        )}

        {show("requested") &&
          catalog.requests.map((request) => (
            <CatalogCard
              key={request.id}
              icon="message"
              status={<Badge tone={request.status === "planned" ? "blue" : request.status === "declined" ? "red" : "gray"}>{request.status === "requested" ? "Requested" : request.status === "planned" ? "Planned" : "Declined"}</Badge>}
              name={request.name}
              description={request.description || "No description."}
              lines={["Not built yet · needs an app update", request.clientName ? `Asked by ${request.clientName}` : "Asked by: not recorded"]}
              footer={
                <>
                  <select
                    className={`${inputClass} w-32`}
                    value={request.status}
                    onChange={(event) => void run("status", () => updateRequest({ requestId: request.id, status: event.target.value as "requested" | "planned" | "declined" }))}
                    aria-label={`${request.name} status`}
                  >
                    <option value="requested">Requested</option>
                    <option value="planned">Planned</option>
                    <option value="declined">Declined</option>
                  </select>
                  <Button variant="ghost" onClick={() => void run("remove", () => updateRequest({ requestId: request.id, remove: true }), "Request removed.")}>
                    <Trash2 size={13} /> Remove
                  </Button>
                </>
              }
            />
          ))}
        {show("requested") && (
          <button
            type="button"
            onClick={() => setRequesting(true)}
            className="flex min-h-40 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-cream-300 text-[13px] text-ink-500 hover:bg-white"
          >
            <Plus size={16} /> Note a requested add-on
          </button>
        )}
      </div>

      {addingTo && <AddToTripDialog addon={addingTo} onClose={() => setAddingTo(null)} />}
      {requesting && <RequestDialog onClose={() => setRequesting(false)} />}
    </>
  );
}

function CatalogCard({ icon, status, name, description, lines, footer }: { icon: LayoutIconName; status: React.ReactNode; name: string; description: string; lines: string[]; footer: React.ReactNode }) {
  return (
    <Card className="flex flex-col">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sea-100 text-sea-600">
          <LayoutIcon name={icon} size={18} />
        </span>
        <div className="min-w-0">
          <div className="text-[12px]">{status}</div>
          <h3 className="text-[15px] font-semibold">{name}</h3>
        </div>
      </div>
      <p className="mt-2 text-[13px] text-ink-700">{description}</p>
      <ul className="mt-2 space-y-0.5 text-[12px] text-ink-500">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-cream-200 pt-3">{footer}</div>
    </Card>
  );
}

/** Picks a trip and adds the add-on to its draft, then opens the trip's Add-ons tab to review and publish. */
function AddToTripDialog({ addon, onClose }: { addon: { id: string; name: string }; onClose: () => void }) {
  const router = useRouter();
  const add = useMutation(api.adminAddons.addToTrip);
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [tripId, setTripId] = useState<Id<"trips"> | "">("");
  useEffect(() => {
    const id = setTimeout(() => setSearch(text.trim()), 250);
    return () => clearTimeout(id);
  }, [text]);
  const trips = useQuery(api.admin.listTrips, { search: search || undefined, status: "active", limit: 50 });
  return (
    <FormDialog
      title={`Add ${addon.name} to a trip`}
      subtitle="It goes into the trip's draft: you review its settings and publish from the trip's Add-ons tab. Members see nothing until then."
      submitLabel="Add to draft"
      onClose={onClose}
      onSubmit={async () => {
        if (!tripId) throw new Error("Choose a trip");
        await add({ tripId, addonId: addon.id });
        router.push(`/admin/trips/${tripId}?tab=addons`);
      }}
    >
      <input className={inputClass} placeholder="Search trips by name, destination or id…" value={text} onChange={(event) => setText(event.target.value)} aria-label="Search trips" />
      <div className="mt-2 max-h-72 overflow-y-auto rounded-md border border-cream-200">
        {trips === undefined ? (
          <Loading />
        ) : trips.length === 0 ? (
          <p className="p-3 text-[13px] text-ink-500">No active trips match.</p>
        ) : (
          trips.map((trip) => (
            <label key={trip.id} className={`flex cursor-pointer items-center gap-2 px-3 py-2 text-[13px] hover:bg-cream-50 ${tripId === trip.id ? "bg-sea-100" : ""}`}>
              <input type="radio" name="trip" checked={tripId === trip.id} onChange={() => setTripId(trip.id)} />
              <span className="flex-1 truncate">
                <bdi>{trip.name}</bdi>
              </span>
              <span className="text-[11px] text-ink-500">
                <bdi>{trip.ownerName}</bdi> · {trip.openEnded ? "ongoing" : trip.startDate}
              </span>
            </label>
          ))
        )}
      </div>
    </FormDialog>
  );
}

function RequestDialog({ onClose }: { onClose: () => void }) {
  const add = useMutation(api.adminAddons.addRequest);
  const clients = useQuery(api.adminClients.list, {}) ?? [];
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [clientId, setClientId] = useState("");
  return (
    <FormDialog
      title="Note a requested add-on"
      subtitle="Something a client asked for that the app doesn't have yet. It shows in the catalog as Requested."
      submitLabel="Add"
      onClose={onClose}
      onSubmit={() => add({ name, description, ...(clientId ? { clientId: clientId as Id<"clients"> } : {}) })}
    >
      <div className="space-y-3">
        <Text label="Name" value={name} onChange={setName} />
        <Text label="What it does" value={description} onChange={setDescription} />
        <label className="block text-xs font-medium text-ink-500">
          Asked by
          <select className={`${inputClass} mt-1`} value={clientId} onChange={(event) => setClientId(event.target.value)}>
            <option value="">Not recorded</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </select>
        </label>
      </div>
    </FormDialog>
  );
}
