"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ExternalLink, Lock } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DailyBars } from "./charts";
import { EditDialog, type EditField } from "./EditDialog";
import { A, Badge, Button, Card, DataTable, Empty, fmtAgo, fmtBytes, fmtDate, fmtDateTime, fmtNum, fmtUsd, inputClass, KeyValues, Kpi, Loading, Notice, SERIES } from "./ui";
import { useRun } from "./useRun";

export type TripDetail = NonNullable<FunctionReturnType<typeof api.adminTrips.tripDetail>>;

const PLACE_CATEGORIES = ["attraction", "restaurant", "beach", "icecream", "shopping", "supermarket", "viewpoint", "parking", "accommodation", "sport", "other"];

/** Edit + delete state for one table: which row is open in the editor / the delete confirm. */
function useRowActions<T>() {
  const [editing, setEditing] = useState<T | null>(null);
  const [deleting, setDeleting] = useState<T | null>(null);
  return { editing, setEditing, deleting, setDeleting };
}

function RowButtons({ onEdit, onDelete }: { onEdit?: () => void; onDelete: () => void }) {
  return (
    <span className="flex justify-end gap-1">
      {onEdit && (
        <Button variant="ghost" onClick={onEdit}>
          Edit
        </Button>
      )}
      <Button variant="ghost" onClick={onDelete}>
        Delete
      </Button>
    </span>
  );
}

function DeleteConfirm({ open, what, detail, onConfirm, onClose, items }: { open: boolean; what: string; detail?: string; items?: string[]; onConfirm: () => Promise<unknown>; onClose: () => void }) {
  const [error, setError] = useState("");
  return (
    <ConfirmDialog
      open={open}
      title={`Delete ${what}?`}
      description={detail ?? "This is removed for everyone in the trip."}
      items={items}
      confirmLabel="Delete"
      error={error}
      onConfirm={async () => {
        setError("");
        try {
          await onConfirm();
          onClose();
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }}
      onClose={() => {
        setError("");
        onClose();
      }}
    />
  );
}

// ─── Overview ──────────────────────────────────────────────────────

export function OverviewTab({ detail }: { detail: TripDetail }) {
  const { trip } = detail;
  const updateTrip = useMutation(api.adminTrips.updateTrip);
  const [editing, setEditing] = useState(false);
  const fields: EditField[] = [
    { key: "name", label: "Name" },
    { key: "destination", label: "Destination (first stop label)" },
    { key: "startDate", label: "Start date", type: "date", hint: "Moving the start shifts the whole trip: stops, events, stays and reminders." },
    { key: "endDate", label: "End date", type: "date", hint: "Changes the last stop's end date." },
    { key: "timezone", label: "Time zone (IANA)", hint: "e.g. Europe/Rome. Reminders are rescheduled." },
    { key: "currency", label: "Currency (ISO)" },
  ];
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Trip" actions={<Button variant="ghost" onClick={() => setEditing(true)}>Edit</Button>}>
          <KeyValues
            rows={[
              ["Name", `${trip.name}`],
              ["Destination", trip.destination],
              ["Dates", `${trip.startDate} → ${trip.endDate}`],
              ["Time zone", trip.timezone],
              ["Currency", trip.currency],
              ["Status", trip.status + (trip.tentative ? " (tentative AI plan, private to the creator)" : "")],
              ["Group", `${trip.groupName} (${trip.groupKind})`],
              ["AI guide", `${trip.aiName} · ${trip.aiPreset}`],
              ["Members may delete places", trip.membersCanDeletePlaces ? "yes" : "no"],
              ["Planned by", trip.plannedFrom === "ai" ? "AI planner" : "wizard"],
              ["Trip id", <code key="id" className="text-xs">{trip.id}</code>],
              ["Created", fmtDateTime(trip.createdAt)],
              ["Updated", fmtDateTime(trip.updatedAt)],
            ]}
          />
        </Card>
        <div className="space-y-4">
          <Card title="Stops" pad={false}>
            <DataTable
              rows={trip.stops}
              rowKey={(row) => `${row.label}-${row.startDate}`}
              columns={[
                { key: "label", label: "Stop", render: (row) => row.label },
                { key: "country", label: "Country", render: (row) => row.country ?? "—" },
                { key: "dates", label: "Dates", render: (row) => `${row.startDate} → ${row.endDate}` },
              ]}
            />
          </Card>
          <Card title="Owner">
            <KeyValues
              rows={[
                ["Owner", detail.owner ? <A key="o" href={`/admin/users/${detail.owner.id}`}>{detail.owner.name}</A> : "—"],
                ["Email", detail.owner?.email ?? "—"],
              ]}
            />
            <p className="mt-3 text-xs text-ink-500">Transfer ownership from the Members tab.</p>
          </Card>
          <Card title="Invite links" pad={false}>
            <DataTable
              rows={detail.invites}
              rowKey={(row) => row.code}
              columns={[
                { key: "code", label: "Code", render: (row) => <code className="text-xs">{row.code}</code> },
                { key: "role", label: "Role", render: (row) => row.role },
                { key: "uses", label: "Uses", align: "right", render: (row) => `${row.uses}/${row.maxUses}` },
                { key: "exp", label: "Expires", render: (row) => (row.revoked ? <Badge tone="red">revoked</Badge> : fmtDate(row.expiresAt)) },
              ]}
              empty="No invite links."
            />
          </Card>
        </div>
      </div>
      <EditDialog
        open={editing}
        title="Edit trip"
        fields={fields}
        initial={{ name: trip.name, destination: trip.destination, startDate: trip.startDate, endDate: trip.endDate, timezone: trip.timezone, currency: trip.currency }}
        onSave={(changes) => updateTrip({ tripId: trip.id, ...(changes as Record<string, string>) })}
        onClose={() => setEditing(false)}
      />
    </>
  );
}

// ─── Members & families ────────────────────────────────────────────

export function MembersTab({ detail }: { detail: TripDetail }) {
  const tripId = detail.trip.id;
  const updateMembership = useMutation(api.adminTrips.updateMembership);
  const removeMember = useMutation(api.adminTrips.removeMember);
  const transferOwner = useMutation(api.adminTrips.transferOwner);
  const { run, busy, status } = useRun();
  type Member = TripDetail["members"][number];
  const [removing, setRemoving] = useState<Member | null>(null);
  const [transferring, setTransferring] = useState<Member | null>(null);
  const familyName = new Map(detail.families.map((family) => [family.id as string, family.name]));
  return (
    <>
      {status}
      <Card title="Members" pad={false}>
        <DataTable
          rows={detail.members}
          rowKey={(row) => row.membershipId}
          columns={[
            {
              key: "name",
              label: "Name",
              sort: (row) => row.displayName,
              render: (row) => (
                <span>
                  <A href={`/admin/users/${row.userId}`}>{row.displayName || row.accountName || "(no name)"}</A>
                  {row.guest && <span className="ml-1"><Badge>guest</Badge></span>}
                </span>
              ),
            },
            { key: "email", label: "Account", render: (row) => row.email ?? "—" },
            { key: "family", label: "Family", render: (row) => (row.familyId ? familyName.get(row.familyId) ?? "?" : "—") },
            {
              key: "role",
              label: "Role",
              sort: (row) => row.role,
              render: (row) =>
                row.role === "owner" ? (
                  <Badge tone="blue">owner</Badge>
                ) : (
                  <select
                    className={`${inputClass} h-7 w-auto`}
                    value={row.role}
                    disabled={busy !== null}
                    aria-label={`Role of ${row.displayName}`}
                    onChange={(event) => run("role", () => updateMembership({ membershipId: row.membershipId, role: event.target.value as "admin" | "member" | "kid" }), "Role changed.")}
                  >
                    <option value="admin">admin</option>
                    <option value="member">member</option>
                    <option value="kid">kid</option>
                  </select>
                ),
            },
            { key: "joined", label: "Joined", sort: (row) => row.joinedAt, render: (row) => fmtDate(row.joinedAt) },
            { key: "opened", label: "Opened trip", sort: (row) => row.lastOpenedAt, render: (row) => fmtAgo(row.lastOpenedAt) },
            { key: "seen", label: "Last seen", sort: (row) => row.lastSeenAt, render: (row) => fmtAgo(row.lastSeenAt) },
            {
              key: "actions",
              label: "",
              render: (row) =>
                row.role === "owner" ? null : (
                  <span className="flex justify-end gap-1">
                    {!row.guest && (
                      <Button variant="ghost" onClick={() => setTransferring(row)}>
                        Make owner
                      </Button>
                    )}
                    <Button variant="ghost" onClick={() => setRemoving(row)}>
                      Remove
                    </Button>
                  </span>
                ),
            },
          ]}
        />
      </Card>
      <Card title="Families (roster)" className="mt-4">
        {detail.families.length ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {detail.families.map((family) => (
              <div key={family.id} className="rounded-md border border-cream-200 p-3">
                <p className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: family.color }} aria-hidden />
                  {family.name}
                </p>
                <ul className="space-y-1 text-[13px] text-ink-700">
                  {family.members.map((member) => (
                    <li key={member.key} className="flex justify-between gap-2">
                      <span>
                        {member.name}
                        {member.kid && <span className="ml-1 text-xs text-ink-500">(kid{member.age != null ? `, ${member.age}` : ""})</span>}
                      </span>
                      <span className="text-xs text-ink-400">{member.linkedMembershipId ? "linked" : "no app seat"}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <Empty>No families.</Empty>
        )}
      </Card>
      <ConfirmDialog
        open={removing !== null}
        title={`Remove ${removing?.displayName ?? ""} from the trip?`}
        description="Same as an organizer removing them in the app:"
        items={["Their seat in this trip", "Their AI chats, private documents, booking imports, votes and shared location", "Places and events they added stay, without their name"]}
        confirmLabel="Remove"
        onConfirm={async () => {
          await run("remove", () => removeMember({ membershipId: removing!.membershipId }), "Member removed.");
          setRemoving(null);
        }}
        onClose={() => setRemoving(null)}
      />
      <ConfirmDialog
        open={transferring !== null}
        title={`Make ${transferring?.displayName ?? ""} the owner?`}
        description="The current owner becomes an admin (organizer) of the trip. Only the owner can archive or delete the trip in the app."
        confirmLabel="Transfer ownership"
        onConfirm={async () => {
          await run("transfer", () => transferOwner({ tripId, membershipId: transferring!.membershipId }), "Ownership transferred.");
          setTransferring(null);
        }}
        onClose={() => setTransferring(null)}
      />
    </>
  );
}

// ─── Schedule ──────────────────────────────────────────────────────

export function ScheduleTab({ tripId }: { tripId: Id<"trips"> }) {
  const rows = useQuery(api.adminTrips.tripEvents, { tripId });
  const updateEvent = useMutation(api.adminTrips.updateEvent);
  const deleteEvent = useMutation(api.adminTrips.deleteEvent);
  type Row = NonNullable<typeof rows>[number];
  const { editing, setEditing, deleting, setDeleting } = useRowActions<Row>();
  if (!rows) return <Loading />;
  return (
    <Card pad={false}>
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        initialSort={{ key: "when", dir: "asc" }}
        columns={[
          { key: "when", label: "When", sort: (row) => `${row.day} ${row.startTime}`, render: (row) => `${row.day} ${row.startTime}` },
          { key: "title", label: "Event", sort: (row) => row.title, render: (row) => `${row.emoji ? `${row.emoji} ` : ""}${row.title}` },
          { key: "dur", label: "Duration", align: "right", render: (row) => (row.durationMin ? `${row.durationMin} min` : "—") },
          { key: "who", label: "Who", render: (row) => row.participants },
          { key: "src", label: "Source", render: (row) => row.source ?? "—" },
          { key: "by", label: "Added by", render: (row) => row.createdByName ?? "—" },
          { key: "rem", label: "Reminder", render: (row) => (row.reminderScheduled ? "scheduled" : "—") },
          { key: "actions", label: "", render: (row) => <RowButtons onEdit={() => setEditing(row)} onDelete={() => setDeleting(row)} /> },
        ]}
        empty="No events."
      />
      <EditDialog
        open={editing !== null}
        title="Edit event"
        fields={[
          { key: "title", label: "Title" },
          { key: "day", label: "Day", type: "date" },
          { key: "startTime", label: "Start time", type: "time" },
          { key: "durationMin", label: "Duration (min)", type: "number" },
          { key: "notes", label: "Notes", type: "textarea" },
        ]}
        initial={editing ? { title: editing.title, day: editing.day, startTime: editing.startTime, durationMin: editing.durationMin, notes: editing.notes } : {}}
        onSave={(changes) => updateEvent({ eventId: editing!.id, ...(changes as { title?: string }) })}
        onClose={() => setEditing(null)}
      />
      <DeleteConfirm open={deleting !== null} what={`"${deleting?.title ?? ""}"`} detail="The event and its reminder are removed for everyone." onConfirm={() => deleteEvent({ eventId: deleting!.id })} onClose={() => setDeleting(null)} />
    </Card>
  );
}

// ─── Places ────────────────────────────────────────────────────────

export function PlacesTab({ tripId }: { tripId: Id<"trips"> }) {
  const rows = useQuery(api.adminTrips.tripPlaces, { tripId });
  const updatePlace = useMutation(api.adminTrips.updatePlace);
  const deletePlace = useMutation(api.adminTrips.deletePlace);
  type Row = NonNullable<typeof rows>[number];
  const { editing, setEditing, deleting, setDeleting } = useRowActions<Row>();
  if (!rows) return <Loading />;
  return (
    <Card pad={false}>
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        columns={[
          { key: "name", label: "Place", sort: (row) => row.name, render: (row) => (row.website ? <a className="text-sea-600 hover:underline" href={row.website} target="_blank" rel="noreferrer">{row.name}</a> : row.name) },
          { key: "cat", label: "Category", sort: (row) => row.category, render: (row) => row.category },
          { key: "area", label: "Area", render: (row) => row.area || "—" },
          { key: "addr", label: "Address", className: "max-w-xs truncate", render: (row) => row.address || "—" },
          { key: "pin", label: "Pin", render: (row) => (row.lat != null && row.lng != null ? <a className="text-sea-600 hover:underline" href={`https://www.google.com/maps?q=${row.lat},${row.lng}`} target="_blank" rel="noreferrer">map</a> : "—") },
          { key: "src", label: "Source", render: (row) => row.source ?? "—" },
          { key: "by", label: "Added", sort: (row) => row.createdAt, render: (row) => `${row.createdByName ?? "—"} · ${fmtDate(row.createdAt)}` },
          { key: "actions", label: "", render: (row) => <RowButtons onEdit={() => setEditing(row)} onDelete={() => setDeleting(row)} /> },
        ]}
        empty="No places."
      />
      <EditDialog
        open={editing !== null}
        title="Edit place"
        fields={[
          { key: "name", label: "Name" },
          { key: "category", label: "Category", type: "select", options: PLACE_CATEGORIES },
          { key: "area", label: "Area" },
          { key: "address", label: "Address" },
          { key: "website", label: "Website" },
          { key: "summary", label: "Summary", type: "textarea" },
        ]}
        initial={editing ? { name: editing.name, category: editing.category, area: editing.area, address: editing.address, website: editing.website, summary: editing.summary } : {}}
        onSave={(changes) => updatePlace({ placeId: editing!.id, ...(changes as { name?: string }) } as Parameters<typeof updatePlace>[0])}
        onClose={() => setEditing(null)}
      />
      <DeleteConfirm open={deleting !== null} what={`"${deleting?.name ?? ""}"`} detail="Events linked to this place keep their time slot and just lose the link." onConfirm={() => deletePlace({ placeId: deleting!.id })} onClose={() => setDeleting(null)} />
    </Card>
  );
}

// ─── Expenses ──────────────────────────────────────────────────────

export function ExpensesTab({ tripId }: { tripId: Id<"trips"> }) {
  const rows = useQuery(api.adminTrips.tripExpenses, { tripId });
  const updateExpense = useMutation(api.adminTrips.updateExpense);
  const deleteExpense = useMutation(api.adminTrips.deleteExpense);
  type Row = NonNullable<typeof rows>[number];
  const { editing, setEditing, deleting, setDeleting } = useRowActions<Row>();
  if (!rows) return <Loading />;
  return (
    <Card pad={false}>
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        initialSort={{ key: "date", dir: "desc" }}
        columns={[
          { key: "date", label: "Date", sort: (row) => row.date, render: (row) => row.date },
          { key: "desc", label: "Description", sort: (row) => row.description, render: (row) => (row.kind === "settlement" ? <span>{row.description} <Badge>settlement</Badge></span> : row.description) },
          { key: "amount", label: "Amount", align: "right", sort: (row) => row.amount, render: (row) => `${row.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${row.currency}` },
          { key: "payer", label: "Paid by", render: (row) => row.payer },
          { key: "for", label: "Split between", render: (row) => row.participants },
          { key: "actions", label: "", render: (row) => <RowButtons onEdit={() => setEditing(row)} onDelete={() => setDeleting(row)} /> },
        ]}
        empty="No expenses."
      />
      <EditDialog
        open={editing !== null}
        title="Edit expense"
        fields={[
          { key: "description", label: "Description" },
          { key: "amount", label: "Amount", type: "number" },
          { key: "currency", label: "Currency (ISO)" },
          { key: "date", label: "Date", type: "date" },
        ]}
        initial={editing ? { description: editing.description, amount: editing.amount, currency: editing.currency, date: editing.date } : {}}
        onSave={(changes) => updateExpense({ expenseId: editing!.id, ...(changes as { amount?: number }) })}
        onClose={() => setEditing(null)}
      />
      <DeleteConfirm open={deleting !== null} what={`"${deleting?.description ?? ""}"`} detail="The group's balances are recalculated without it." onConfirm={() => deleteExpense({ expenseId: deleting!.id })} onClose={() => setDeleting(null)} />
    </Card>
  );
}

// ─── Polls ─────────────────────────────────────────────────────────

export function PollsTab({ tripId }: { tripId: Id<"trips"> }) {
  const rows = useQuery(api.adminTrips.tripPolls, { tripId });
  const updatePoll = useMutation(api.adminTrips.updatePoll);
  const deletePoll = useMutation(api.adminTrips.deletePoll);
  type Row = NonNullable<typeof rows>[number];
  const { editing, setEditing, deleting, setDeleting } = useRowActions<Row>();
  if (!rows) return <Loading />;
  return (
    <Card pad={false}>
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        columns={[
          { key: "q", label: "Question", render: (row) => row.question },
          { key: "opts", label: "Options (votes)", render: (row) => row.options.map((option) => `${option.label} (${option.votes})`).join(" · ") },
          { key: "votes", label: "Votes", align: "right", sort: (row) => row.votes, render: (row) => row.votes },
          { key: "state", label: "State", render: (row) => <span className="flex gap-1">{row.closed ? <Badge>closed</Badge> : <Badge tone="green">open</Badge>}{row.pinned && <Badge tone="blue">pinned</Badge>}</span> },
          { key: "at", label: "Created", sort: (row) => row.createdAt, render: (row) => fmtDate(row.createdAt) },
          { key: "actions", label: "", render: (row) => <RowButtons onEdit={() => setEditing(row)} onDelete={() => setDeleting(row)} /> },
        ]}
        empty="No polls."
      />
      <EditDialog
        open={editing !== null}
        title="Edit poll"
        fields={[
          { key: "question", label: "Question" },
          { key: "closed", label: "Closed", type: "checkbox" },
          { key: "pinned", label: "Pinned", type: "checkbox" },
        ]}
        initial={editing ? { question: editing.question, closed: editing.closed, pinned: editing.pinned } : {}}
        onSave={(changes) => updatePoll({ pollId: editing!.id, ...(changes as { question?: string }) })}
        onClose={() => setEditing(null)}
      />
      <DeleteConfirm open={deleting !== null} what="this poll" detail={`"${deleting?.question ?? ""}" and its ${deleting?.votes ?? 0} votes are removed.`} onConfirm={() => deletePoll({ pollId: deleting!.id })} onClose={() => setDeleting(null)} />
    </Card>
  );
}

// ─── Documents ─────────────────────────────────────────────────────

export function DocumentsTab({ tripId }: { tripId: Id<"trips"> }) {
  const rows = useQuery(api.adminTrips.tripDocuments, { tripId });
  const openDocument = useMutation(api.adminTrips.openDocument);
  const updateDocument = useMutation(api.adminTrips.updateDocument);
  const deleteDocument = useMutation(api.adminTrips.deleteDocument);
  type Row = NonNullable<typeof rows>[number];
  const { editing, setEditing, deleting, setDeleting } = useRowActions<Row>();
  const [revealing, setRevealing] = useState<Row | null>(null);
  if (!rows) return <Loading />;
  return (
    <Card pad={false}>
      <div className="border-b border-cream-200 px-4 py-2 text-xs text-ink-500">Metadata only. Opening a member&apos;s private document is recorded in the audit log.</div>
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        columns={[
          { key: "name", label: "Name", sort: (row) => row.name, render: (row) => row.name },
          { key: "vis", label: "Visibility", render: (row) => (row.visibility === "private" ? <Badge tone="amber"><Lock size={10} className="mr-1" />private</Badge> : <Badge>shared</Badge>) },
          { key: "owner", label: "Owner", render: (row) => <A href={`/admin/users/${row.ownerId}`}>{row.ownerName}</A> },
          { key: "type", label: "Type", render: (row) => row.contentType },
          { key: "size", label: "Size", align: "right", sort: (row) => row.size, render: (row) => fmtBytes(row.size) },
          { key: "at", label: "Uploaded", sort: (row) => row.createdAt, render: (row) => fmtDate(row.createdAt) },
          {
            key: "open",
            label: "",
            render: (row) =>
              row.url ? (
                <a className="inline-flex items-center gap-1 text-sea-600 hover:underline" href={row.url} target="_blank" rel="noreferrer">
                  Open <ExternalLink size={12} />
                </a>
              ) : (
                <button type="button" className="text-sea-600 hover:underline" onClick={() => setRevealing(row)}>
                  Open…
                </button>
              ),
          },
          { key: "actions", label: "", render: (row) => <RowButtons onEdit={() => setEditing(row)} onDelete={() => setDeleting(row)} /> },
        ]}
        empty="No documents."
      />
      <EditDialog
        open={editing !== null}
        title="Rename document"
        fields={[{ key: "name", label: "Name" }]}
        initial={editing ? { name: editing.name } : {}}
        onSave={(changes) => updateDocument({ documentId: editing!.id, name: changes.name as string })}
        onClose={() => setEditing(null)}
      />
      <DeleteConfirm open={deleting !== null} what={`"${deleting?.name ?? ""}"`} detail="The document and its stored file are deleted." onConfirm={() => deleteDocument({ documentId: deleting!.id })} onClose={() => setDeleting(null)} />
      <ConfirmDialog
        open={revealing !== null}
        title="Open a private document?"
        description={`"${revealing?.name ?? ""}" is private to ${revealing?.ownerName ?? "its owner"}. Opening it is recorded in the audit log.`}
        confirmLabel="Open document"
        onConfirm={async () => {
          const url = await openDocument({ documentId: revealing!.id });
          window.open(url, "_blank", "noopener,noreferrer");
          setRevealing(null);
        }}
        onClose={() => setRevealing(null)}
      />
    </Card>
  );
}

// ─── AI usage ──────────────────────────────────────────────────────

export function AiTab({ tripId }: { tripId: Id<"trips"> }) {
  const data = useQuery(api.adminTrips.tripAi, { tripId });
  if (!data) return <Loading />;
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="AI replies (all time)" value={fmtNum(data.replies)} hint={`${data.failed} failed`} />
        <Kpi label="Estimated cost" value={fmtUsd(data.estimatedCostUsd)} hint="tokens × model price (estimate)" />
        <Kpi label="Tokens" value={fmtNum(data.promptTokens + data.completionTokens)} hint={`${fmtNum(data.promptTokens)} in · ${fmtNum(data.completionTokens)} out`} />
        <Kpi label="Chat sessions" value={fmtNum(data.chatSessions)} hint={`by ${data.chatOwners} members · contents are private`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Replies per day" className="lg:col-span-2">
          {data.days.length ? <DailyBars rows={data.days} series={[{ key: "replies", label: "Replies", color: SERIES.primary }]} ariaLabel="AI replies per day" /> : <Empty>No AI replies yet.</Empty>}
        </Card>
        <Card title="Monthly quota usage" pad={false}>
          <DataTable
            rows={data.usage}
            rowKey={(row) => row.month}
            columns={[
              { key: "m", label: "Month", render: (row) => row.month },
              { key: "ai", label: "AI calls", align: "right", render: (row) => row.aiCalls },
              { key: "imp", label: "Imports", align: "right", render: (row) => row.bookingImports },
            ]}
            empty="No usage rows."
          />
        </Card>
      </div>
      <Card title="Recent replies (no message text)" className="mt-4" pad={false}>
        <DataTable
          rows={data.recent}
          rowKey={(row) => String(row.at)}
          columns={[
            { key: "at", label: "When", render: (row) => fmtDateTime(row.at) },
            { key: "ok", label: "Result", render: (row) => (row.ok ? <Badge tone="green">ok</Badge> : <Badge tone="red">failed</Badge>) },
            { key: "model", label: "Model", render: (row) => row.model },
            { key: "ms", label: "Time", align: "right", render: (row) => `${(row.totalMs / 1000).toFixed(1)}s` },
            { key: "tok", label: "Tokens", align: "right", render: (row) => fmtNum(row.promptTokens + row.completionTokens) },
            { key: "tools", label: "Tools", render: (row) => row.tools.join(", ") || "—" },
          ]}
          empty="No AI replies yet."
        />
      </Card>
    </>
  );
}

// ─── View as ───────────────────────────────────────────────────────

export type EditTarget = "overview" | "members" | "schedule" | "places" | "expenses" | "polls" | "documents";

export function ViewAsTab({ detail, onEdit }: { detail: TripDetail; onEdit?: (tab: EditTarget) => void }) {
  const [membershipId, setMembershipId] = useState<Id<"memberships"> | "">("");
  const view = useQuery(api.adminTrips.viewAs, membershipId ? { tripId: detail.trip.id, membershipId } : "skip");
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-[13px] text-ink-700">View the trip as</span>
        <select className={`${inputClass} w-auto`} value={membershipId} onChange={(event) => setMembershipId(event.target.value as Id<"memberships">)} aria-label="Member">
          <option value="">Choose a member…</option>
          {detail.members.map((member) => (
            <option key={member.membershipId} value={member.membershipId}>
              {member.displayName || member.accountName} ({member.role})
            </option>
          ))}
        </select>
      </div>
      {!membershipId ? (
        <Notice>See the trip exactly as this member sees it (shared documents plus only their own private ones; their AI chats stay private). To change something, use the Edit buttons: they open the editable tab for that part of the trip.</Notice>
      ) : !view ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          <Notice tone="amber">
            Viewing as <b>{view.as.displayName}</b> ({view.as.role}
            {view.as.family ? `, ${view.as.family}` : ""}). Use Edit on any section to change it for everyone in the trip. {!view.visible && "This tentative trip is private to its creator: this member would not see it at all."}
          </Notice>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="What they can do" actions={onEdit && <Button variant="ghost" onClick={() => onEdit("members")}>Change role</Button>}>
              <KeyValues
                rows={[
                  ["Edit trip settings", yes(view.can.editTrip)],
                  ["Manage members", yes(view.can.manageMembers)],
                  ["Delete places", yes(view.can.deletePlaces)],
                  ["Import bookings", yes(view.can.importBookings)],
                  ["AI may change schedule", yes(view.can.aiChangesSchedule)],
                  ["AI chats (private)", `${view.chatSessionCount} sessions · not shown`],
                ]}
              />
            </Card>
            <Card title={`People (${view.members.length})`} actions={onEdit && <Button variant="ghost" onClick={() => onEdit("members")}>Edit</Button>}>
              <ul className="space-y-1 text-[13px]">
                {view.members.map((member, index) => (
                  <li key={index} className="flex justify-between">
                    <span className={member.isMe ? "font-semibold" : ""}>{member.displayName}{member.isMe && " (them)"}</span>
                    <span className="text-xs text-ink-500">{member.role}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title={`Documents they see (${view.documents.length})`} actions={onEdit && <Button variant="ghost" onClick={() => onEdit("documents")}>Edit</Button>}>
              {view.documents.length ? (
                <ul className="space-y-1 text-[13px]">
                  {view.documents.map((doc) => (
                    <li key={doc.id} className="flex justify-between gap-2">
                      <span className="truncate">{doc.name}</span>
                      <span className="shrink-0 text-xs text-ink-500">{doc.visibility === "private" ? "private (theirs)" : `shared · ${doc.ownerName}`}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>None.</Empty>
              )}
            </Card>
          </div>
          <Section title={`Schedule (${view.events.length})`} onEdit={onEdit && (() => onEdit("schedule"))}>
            <DataTable
              rows={view.events}
              rowKey={(row) => row.id}
              initialSort={{ key: "when", dir: "asc" }}
              columns={[
                { key: "when", label: "When", sort: (row) => `${row.day} ${row.startTime}`, render: (row) => `${row.day} ${row.startTime}` },
                { key: "t", label: "Event", render: (row) => `${row.emoji ? `${row.emoji} ` : ""}${row.title}` },
                { key: "mine", label: "Includes them", render: (row) => (row.mine ? "yes" : "—") },
              ]}
              empty="No events."
            />
          </Section>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title={`Places (${view.places.length})`} onEdit={onEdit && (() => onEdit("places"))}>
              <DataTable rows={view.places} rowKey={(row) => row.id} columns={[{ key: "n", label: "Place", render: (row) => row.name }, { key: "c", label: "Category", render: (row) => row.category }, { key: "a", label: "Area", render: (row) => row.area || "—" }]} empty="No places." />
            </Section>
            <Section title={`Expenses (${view.expenses.length})`} onEdit={onEdit && (() => onEdit("expenses"))}>
              <DataTable
                rows={view.expenses}
                rowKey={(row) => row.id}
                columns={[
                  { key: "d", label: "Date", render: (row) => row.date },
                  { key: "x", label: "Description", render: (row) => row.description },
                  { key: "a", label: "Amount", align: "right", render: (row) => `${row.amount} ${row.currency}` },
                  { key: "p", label: "Paid by", render: (row) => row.payer },
                ]}
                empty="No expenses."
              />
            </Section>
          </div>
          <Section title={`Polls (${view.polls.length})`} onEdit={onEdit && (() => onEdit("polls"))}>
            <DataTable
              rows={view.polls}
              rowKey={(row) => row.id}
              columns={[
                { key: "q", label: "Question", render: (row) => row.question },
                { key: "o", label: "Options", render: (row) => row.options.map((option) => `${option.label} (${option.votes})`).join(" · ") },
                { key: "v", label: "Their vote", render: (row) => row.myVote ?? "—" },
              ]}
              empty="No polls."
            />
          </Section>
        </div>
      )}
    </>
  );
}

const yes = (value: boolean) => (value ? "yes" : "no");

function Section({ title, children, onEdit }: { title: string; children: ReactNode; onEdit?: () => void }) {
  return (
    <Card title={title} pad={false} actions={onEdit && <Button variant="ghost" onClick={onEdit}>Edit</Button>}>
      {children}
    </Card>
  );
}
