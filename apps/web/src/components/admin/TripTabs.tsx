"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
import { ArrowDown, ArrowUp, ExternalLink, Lock, Pencil, Plus, Star } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Glyph } from "@/components/ui/Icon";
import { DailyBars } from "./charts";
import {
  AddButton,
  DeleteFamilyDialog,
  DocumentDialog,
  type DocumentRow,
  EventDialog,
  type EventRow,
  ExpenseDialog,
  type ExpenseRow,
  FamilyDialog,
  familyHex,
  InviteDialog,
  MemberDialog,
  offeredCurrencies,
  PersonDialog,
  PlaceDialog,
  type PlaceRow,
  PollDialog,
  type PollRow,
  TripAiDialog,
  TripBasicsDialog,
  TripDatesDialog,
  type TripDetail,
  TripGroupDialog,
  TripMoneyDialog,
  TripStopsDialog,
} from "./TripEditors";
import { A, Badge, Button, Card, DataTable, Empty, errorText, fmtAgo, fmtBytes, fmtDate, fmtDateTime, fmtNum, fmtUsd, inputClass, KeyValues, Kpi, Loading, Notice, SERIES } from "./ui";
import { useRun } from "./useRun";

export type { TripDetail };

/** Edit + delete state for one table: which row is open in the editor / the delete confirm, and "add new". */
function useRowActions<T>() {
  const [editing, setEditing] = useState<T | null>(null);
  const [deleting, setDeleting] = useState<T | null>(null);
  const [adding, setAdding] = useState(false);
  return { editing, setEditing, deleting, setDeleting, adding, setAdding };
}

function RowButtons({ onEdit, onDelete, children }: { onEdit?: () => void; onDelete?: () => void; children?: ReactNode }) {
  return (
    // Row clicks open the editor; the buttons handle their own clicks
    <span className="flex justify-end gap-1" onClick={(event) => event.stopPropagation()}>
      {onEdit && (
        <Button onClick={onEdit}>
          <Pencil size={13} /> Edit
        </Button>
      )}
      {children}
      {onDelete && (
        <Button variant="ghost" onClick={onDelete}>
          Delete
        </Button>
      )}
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
          setError(errorText(err));
        }
      }}
      onClose={() => {
        setError("");
        onClose();
      }}
    />
  );
}

const EditButton = ({ onClick, label = "Edit" }: { onClick: () => void; label?: string }) => (
  <Button onClick={onClick}>
    <Pencil size={13} /> {label}
  </Button>
);

const clamp = (text: string, max = 160) => (text.length > max ? `${text.slice(0, max)}…` : text || "—");
const Rtl = ({ children }: { children: ReactNode }) => <span dir="auto">{children}</span>;

// ─── Overview ──────────────────────────────────────────────────────

type OverviewDialog = "basics" | "dates" | "stops" | "money" | "group" | "ai" | null;

export function OverviewTab({ detail }: { detail: TripDetail }) {
  const { trip, settings } = detail;
  const [open, setOpen] = useState<OverviewDialog>(null);
  const close = () => setOpen(null);
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card title="Basics" actions={<EditButton onClick={() => setOpen("basics")} />}>
            <KeyValues
              rows={[
                ["Name", <Rtl key="n">{trip.name}</Rtl>],
                ["Icon", <span key="i" className="inline-flex items-center gap-1.5"><Glyph value={trip.emoji} size={16} /> <code className="text-xs">{trip.emoji}</code></span>],
                ["Status", trip.status + (trip.tentative ? " (tentative AI plan, private to the creator)" : "")],
                ["Dates approximate", yes(settings.datesApproximate)],
                ["Members may delete places", yes(trip.membersCanDeletePlaces)],
                [
                  "Cover",
                  trip.coverImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key="c" src={trip.coverImage} alt="" className="h-16 w-28 rounded border border-cream-200 object-cover" />
                  ) : (
                    "none"
                  ),
                ],
                ["Planned by", trip.plannedFrom === "ai" ? "AI planner" : "wizard"],
                ["Trip id", <code key="id" className="text-xs">{trip.id}</code>],
                ["Created", fmtDateTime(trip.createdAt)],
                ["Updated", fmtDateTime(trip.updatedAt)],
              ]}
            />
          </Card>
          <Card title="Dates and time zone" actions={<EditButton onClick={() => setOpen("dates")} />}>
            <KeyValues
              rows={[
                ["Dates", `${trip.startDate} → ${trip.endDate}`],
                ["Time zone", trip.timezone],
              ]}
            />
          </Card>
          <Card title="Group" actions={<EditButton onClick={() => setOpen("group")} />}>
            <KeyValues
              rows={[
                ["Group", <Rtl key="g">{`${trip.groupName || "—"} (${trip.groupKind})`}</Rtl>],
                ["About us", <Rtl key="a">{clamp(settings.aboutUs)}</Rtl>],
                ["Home base", settings.homeBase ? <Rtl key="h">{`${settings.homeBase.name}${settings.homeBase.address ? `, ${settings.homeBase.address}` : ""}`}</Rtl> : "none"],
                ["Departure", `${settings.departureAt?.replace("T", " ").slice(0, 16) ?? "default (08:00 on the start date)"}${settings.departureNote ? ` · ${settings.departureNote}` : ""}`],
              ]}
            />
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Itinerary" pad={false} actions={<EditButton label="Edit itinerary" onClick={() => setOpen("stops")} />}>
            <DataTable
              rows={settings.stops}
              rowKey={(row) => row.id}
              columns={[
                { key: "label", label: "Stop", render: (row) => <Rtl>{row.label}</Rtl> },
                { key: "country", label: "Country", render: (row) => row.country ?? "—" },
                { key: "dates", label: "Dates", render: (row) => `${row.startDate} → ${row.endDate}` },
                { key: "tz", label: "Zone", render: (row) => row.timezone },
                { key: "cur", label: "Cur.", render: (row) => row.currency },
              ]}
            />
          </Card>
          <Card title="Money" actions={<EditButton onClick={() => setOpen("money")} />}>
            <KeyValues
              rows={[
                ["Trip currency", trip.currency],
                ["Offered for expenses", `${offeredCurrencies(detail).join(", ")}${settings.currencies === null ? " (default)" : ""}`],
                ["Main (settle-up)", settings.mainCurrency ?? "default"],
                ["Manual rates", settings.rateOverrides.length ? settings.rateOverrides.map((row) => `${row.code} ${row.rate}`).join(", ") : "none (market rates)"],
              ]}
            />
          </Card>
          <Card title="AI guide" actions={<EditButton onClick={() => setOpen("ai")} />}>
            <KeyValues
              rows={[
                ["Name", <Rtl key="n">{settings.ai.name}</Rtl>],
                ["Preset", settings.ai.preset],
                ["Avatar", settings.ai.avatarUrl ? "uploaded image" : settings.ai.avatarBot ? `robot: ${settings.ai.avatarBot}` : "none"],
                ["Rules", settings.ai.rules.join(", ") || "—"],
                ["Custom rules", <Rtl key="r">{clamp(settings.ai.customRules)}</Rtl>],
                ["Custom prompt", settings.ai.customPrompt ? `set (${settings.ai.customPrompt.length} chars)` : "none (uses the preset)"],
              ]}
            />
          </Card>
          <StorageCard tripId={trip.id} />
          <Card title="Owner">
            <KeyValues
              rows={[
                ["Owner", detail.owner ? <A key="o" href={`/admin/users/${detail.owner.id}`}>{detail.owner.name}</A> : "—"],
                ["Email", detail.owner?.email ?? "—"],
              ]}
            />
            <p className="mt-3 text-xs text-ink-500">Transfer ownership, edit people, families and invite links in the Members & families tab.</p>
          </Card>
        </div>
      </div>
      {open === "basics" && <TripBasicsDialog detail={detail} onClose={close} />}
      {open === "dates" && <TripDatesDialog detail={detail} onClose={close} />}
      {open === "stops" && <TripStopsDialog detail={detail} onClose={close} />}
      {open === "money" && <TripMoneyDialog detail={detail} onClose={close} />}
      {open === "group" && <TripGroupDialog detail={detail} onClose={close} />}
      {open === "ai" && <TripAiDialog detail={detail} onClose={close} />}
    </>
  );
}

/** File storage of the trip: photos (gallery + route; photos from before sizes were stored are estimated) and documents. */
function StorageCard({ tripId }: { tripId: Id<"trips"> }) {
  const storage = useQuery(api.adminTrips.tripStorage, { tripId });
  return (
    <Card title="Storage">
      {storage === undefined ? (
        <Loading />
      ) : storage === null ? (
        <span className="text-[13px] text-ink-500">—</span>
      ) : (
        <>
          <KeyValues
            rows={[
              ["Photos", `${fmtNum(storage.photos)} · ${storage.estimatedPhotos ? "≈ " : ""}${fmtBytes(storage.photoBytes)}`],
              ["Documents", `${fmtNum(storage.documents)} · ${fmtBytes(storage.documentBytes)}`],
              ["Total", `${storage.estimatedPhotos ? "≈ " : ""}${fmtBytes(storage.photoBytes + storage.documentBytes)}`],
            ]}
          />
          {(storage.estimatedPhotos > 0 || storage.capped) && (
            <p className="mt-3 text-xs text-ink-500">
              {storage.estimatedPhotos > 0 && `${fmtNum(storage.estimatedPhotos)} older photos have no stored size and count as ~300 KB each. `}
              {storage.capped && "Counts are capped."}
            </p>
          )}
        </>
      )}
    </Card>
  );
}

// ─── Members & families ────────────────────────────────────────────

type Family = TripDetail["families"][number];
type Person = Family["members"][number];
type Member = TripDetail["members"][number];
type Invite = TripDetail["invites"][number];

export function MembersTab({ detail }: { detail: TripDetail }) {
  const tripId = detail.trip.id;
  const removeMember = useMutation(api.adminTrips.removeMember);
  const transferOwner = useMutation(api.adminTrips.transferOwner);
  const reorderFamilies = useMutation(api.adminEdit.reorderFamilies);
  const removePerson = useMutation(api.adminEdit.removeFamilyMember);
  const updateInvite = useMutation(api.adminEdit.updateInvite);
  const { run, busy, status } = useRun();
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [transferring, setTransferring] = useState<Member | null>(null);
  const [familyDialog, setFamilyDialog] = useState<Family | "new" | null>(null);
  const [deletingFamily, setDeletingFamily] = useState<Family | null>(null);
  const [personDialog, setPersonDialog] = useState<{ family: Family; person?: Person } | null>(null);
  const [removingPerson, setRemovingPerson] = useState<{ family: Family; person: Person } | null>(null);
  const [inviteDialog, setInviteDialog] = useState<Invite | "new" | null>(null);
  const familyName = new Map(detail.families.map((family) => [family.id as string, family.name]));
  const seatName = new Map(detail.members.map((member) => [member.membershipId as string, member.displayName]));
  const [now] = useState(() => Date.now());

  const moveFamily = (index: number, by: number) => {
    const ids = detail.families.map((family) => family.id);
    const [id] = ids.splice(index, 1);
    ids.splice(index + by, 0, id);
    return run("reorder", () => reorderFamilies({ tripId, familyIds: ids }));
  };

  return (
    <>
      {status}
      <Card title={`Members (${detail.members.length})`} pad={false} actions={<span className="text-xs text-ink-500">People join with invite links (below)</span>}>
        <DataTable
          rows={detail.members}
          rowKey={(row) => row.membershipId}
          onRowClick={setEditingMember}
          columns={[
            {
              key: "name",
              label: "Name in trip",
              sort: (row) => row.displayName,
              render: (row) => (
                <span>
                  <Rtl>{row.displayName || row.accountName || "(no name)"}</Rtl>
                  {row.guest && (
                    <span className="ml-1">
                      <Badge>guest</Badge>
                    </span>
                  )}
                </span>
              ),
            },
            {
              key: "email",
              label: "Account",
              render: (row) => (
                <span onClick={(event) => event.stopPropagation()}>
                  <A href={`/admin/users/${row.userId}`}>{row.email ?? row.accountName ?? "account"}</A>
                </span>
              ),
            },
            {
              key: "family",
              label: "Family / person",
              render: (row) => {
                if (!row.familyId) return "—";
                const family = detail.families.find((f) => f.id === row.familyId);
                const person = family?.members.find((m) => m.key === row.memberKey);
                return (
                  <Rtl>
                    {familyName.get(row.familyId) ?? "?"}
                    {person ? ` · ${person.name}` : ""}
                  </Rtl>
                );
              },
            },
            { key: "role", label: "Role", sort: (row) => row.role, render: (row) => <Badge tone={row.role === "owner" ? "blue" : row.role === "admin" ? "green" : "gray"}>{row.role}</Badge> },
            { key: "joined", label: "Joined", sort: (row) => row.joinedAt, render: (row) => fmtDate(row.joinedAt) },
            { key: "opened", label: "Opened trip", sort: (row) => row.lastOpenedAt, render: (row) => fmtAgo(row.lastOpenedAt) },
            { key: "seen", label: "Last seen", sort: (row) => row.lastSeenAt, render: (row) => fmtAgo(row.lastSeenAt) },
            {
              key: "actions",
              label: "",
              render: (row) => (
                <RowButtons onEdit={() => setEditingMember(row)}>
                  {row.role !== "owner" && !row.guest && (
                    <Button variant="ghost" onClick={() => setTransferring(row)}>
                      Make owner
                    </Button>
                  )}
                  {row.role !== "owner" && (
                    <Button variant="ghost" onClick={() => setRemoving(row)}>
                      Remove
                    </Button>
                  )}
                </RowButtons>
              ),
            },
          ]}
        />
      </Card>

      <Card title={`Families (${detail.families.length})`} className="mt-4" actions={<AddButton label="Add family" onClick={() => setFamilyDialog("new")} />}>
        {detail.families.length ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {detail.families.map((family, index) => (
              <div key={family.id} className="flex flex-col rounded-md border border-cream-200">
                <div className="flex items-center justify-between gap-2 border-b border-cream-100 px-3 py-2">
                  <p className="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: familyHex(family.color) }} aria-hidden />
                    <Rtl>{family.name}</Rtl>
                  </p>
                  <span className="flex shrink-0 gap-0.5">
                    <Button variant="ghost" title="Move up" disabled={index === 0 || busy !== null} onClick={() => moveFamily(index, -1)}>
                      <ArrowUp size={13} />
                    </Button>
                    <Button variant="ghost" title="Move down" disabled={index === detail.families.length - 1 || busy !== null} onClick={() => moveFamily(index, 1)}>
                      <ArrowDown size={13} />
                    </Button>
                    <EditButton onClick={() => setFamilyDialog(family)} />
                    <Button variant="ghost" onClick={() => setDeletingFamily(family)}>
                      Delete
                    </Button>
                  </span>
                </div>
                <ul className="flex-1 divide-y divide-cream-100 text-[13px] text-ink-700">
                  {family.members.map((person) => (
                    <li key={person.key} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <span className="min-w-0">
                        <Rtl>{person.name}</Rtl>
                        {person.kid && <span className="ml-1 text-xs text-ink-500">(kid{person.age != null ? `, ${person.age}` : ""})</span>}
                        {!person.kid && person.age != null && <span className="ml-1 text-xs text-ink-500">({person.age})</span>}
                        <span className="block text-[11px] text-ink-400">{person.linkedMembershipId ? `app seat: ${seatName.get(person.linkedMembershipId) ?? "linked"}` : "no app seat"}</span>
                      </span>
                      <span className="flex shrink-0 gap-0.5">
                        <Button variant="ghost" onClick={() => setPersonDialog({ family, person })}>
                          <Pencil size={13} /> Edit
                        </Button>
                        <Button variant="ghost" onClick={() => setRemovingPerson({ family, person })}>
                          Remove
                        </Button>
                      </span>
                    </li>
                  ))}
                  {!family.members.length && <li className="px-3 py-2 text-xs text-ink-400">No people yet.</li>}
                </ul>
                <div className="border-t border-cream-100 px-3 py-2">
                  <Button variant="ghost" onClick={() => setPersonDialog({ family })}>
                    <Plus size={13} /> Add person
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty>No families.</Empty>
        )}
      </Card>

      <Card title="Invite links" className="mt-4" pad={false} actions={<AddButton label="New invite link" onClick={() => setInviteDialog("new")} />}>
        <DataTable
          rows={detail.invites}
          rowKey={(row) => row.code}
          onRowClick={setInviteDialog}
          initialSort={{ key: "created", dir: "asc" }}
          columns={[
            {
              key: "code",
              label: "Link",
              render: (row) => (
                <a className="font-mono text-xs text-sea-600 hover:underline" href={`/j/${row.code}`} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>
                  /j/{row.code}
                </a>
              ),
            },
            { key: "role", label: "Joins as", render: (row) => row.role },
            { key: "family", label: "Family", render: (row) => (row.familyId ? (familyName.get(row.familyId) ?? "?") : "any") },
            { key: "uses", label: "Uses", align: "right", render: (row) => `${row.uses}/${row.maxUses}` },
            { key: "exp", label: "Expires", sort: (row) => row.expiresAt, render: (row) => fmtDate(row.expiresAt) },
            {
              key: "state",
              label: "State",
              render: (row) =>
                row.revoked ? <Badge tone="red">revoked</Badge> : row.expiresAt < now ? <Badge>expired</Badge> : row.uses >= row.maxUses ? <Badge>used up</Badge> : <Badge tone="green">live</Badge>,
            },
            { key: "created", label: "Created", sort: (row) => row.createdAt, render: (row) => fmtDate(row.createdAt) },
            {
              key: "actions",
              label: "",
              render: (row) => (
                <RowButtons onEdit={() => setInviteDialog(row)}>
                  {!row.revoked && (
                    <Button variant="ghost" busy={busy === `revoke-${row.code}`} onClick={() => run(`revoke-${row.code}`, () => updateInvite({ inviteId: row.id, revoked: true }), "Invite link revoked.")}>
                      Revoke
                    </Button>
                  )}
                </RowButtons>
              ),
            },
          ]}
          empty="No invite links."
        />
      </Card>

      {editingMember && <MemberDialog detail={detail} member={editingMember} onClose={() => setEditingMember(null)} />}
      {familyDialog && <FamilyDialog tripId={tripId} family={familyDialog === "new" ? undefined : familyDialog} onClose={() => setFamilyDialog(null)} />}
      {deletingFamily && <DeleteFamilyDialog family={deletingFamily} families={detail.families} members={detail.members} onClose={() => setDeletingFamily(null)} />}
      {personDialog && <PersonDialog family={personDialog.family} person={personDialog.person} families={detail.families} onClose={() => setPersonDialog(null)} />}
      {inviteDialog && <InviteDialog detail={detail} invite={inviteDialog === "new" ? undefined : inviteDialog} onClose={() => setInviteDialog(null)} />}
      <DeleteConfirm
        open={removingPerson !== null}
        what={`${removingPerson?.person.name ?? ""} from ${removingPerson?.family.name ?? ""}`}
        detail="The person leaves the roster. An app seat linked to them stays in the trip (unlinked); events only for them fall back to everyone."
        onConfirm={() => removePerson({ familyId: removingPerson!.family.id, key: removingPerson!.person.key })}
        onClose={() => setRemovingPerson(null)}
      />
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

function audienceText(detail: TripDetail, audience: EventRow["audience"]) {
  if (audience.type === "all") return "everyone";
  if (audience.type === "families") return audience.familyIds.map((id) => detail.families.find((family) => family.id === id)?.name ?? "?").join(", ");
  const people = new Map(detail.families.flatMap((family) => family.members.map((member) => [member.key, member.name])));
  return audience.memberIds.map((key) => people.get(key) ?? "?").join(", ");
}

export function ScheduleTab({ detail }: { detail: TripDetail }) {
  const tripId = detail.trip.id;
  const rows = useQuery(api.adminTrips.tripEvents, { tripId });
  const places = useQuery(api.adminTrips.tripPlaces, { tripId });
  const deleteEvent = useMutation(api.adminTrips.deleteEvent);
  const { editing, setEditing, deleting, setDeleting, adding, setAdding } = useRowActions<EventRow>();
  if (!rows || !places) return <Loading />;
  const placeName = new Map(places.map((place) => [place.id as string, place.name]));
  return (
    <Card title="Schedule" pad={false} actions={<AddButton label="Add event" onClick={() => setAdding(true)} />}>
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        initialSort={{ key: "when", dir: "asc" }}
        onRowClick={setEditing}
        columns={[
          { key: "when", label: "When", sort: (row) => `${row.day} ${row.startTime}`, render: (row) => `${row.day} ${row.startTime}` },
          {
            key: "title",
            label: "Event",
            sort: (row) => row.title,
            render: (row) => (
              <span className="inline-flex items-center gap-1.5">
                {row.emoji && <Glyph value={row.emoji} size={14} />}
                <Rtl>{row.title}</Rtl>
              </span>
            ),
          },
          { key: "dur", label: "Duration", align: "right", render: (row) => (row.durationMin ? `${row.durationMin} min` : "—") },
          { key: "place", label: "Place", render: (row) => (row.placeId ? <Rtl>{placeName.get(row.placeId) ?? "?"}</Rtl> : "—") },
          { key: "who", label: "Who", render: (row) => <Rtl>{audienceText(detail, row.audience)}</Rtl> },
          { key: "src", label: "Source", render: (row) => row.source ?? "—" },
          { key: "rem", label: "Reminder", render: (row) => (row.reminderScheduled ? "scheduled" : "—") },
          { key: "actions", label: "", render: (row) => <RowButtons onEdit={() => setEditing(row)} onDelete={() => setDeleting(row)} /> },
        ]}
        empty="No events yet."
      />
      {(editing || adding) && (
        <EventDialog
          detail={detail}
          places={places}
          event={editing ?? undefined}
          onClose={() => {
            setEditing(null);
            setAdding(false);
          }}
        />
      )}
      <DeleteConfirm open={deleting !== null} what={`"${deleting?.title ?? ""}"`} detail="The event and its reminder are removed for everyone." onConfirm={() => deleteEvent({ eventId: deleting!.id })} onClose={() => setDeleting(null)} />
    </Card>
  );
}

// ─── Places ────────────────────────────────────────────────────────

export function PlacesTab({ tripId }: { tripId: Id<"trips"> }) {
  const rows = useQuery(api.adminTrips.tripPlaces, { tripId });
  const deletePlace = useMutation(api.adminTrips.deletePlace);
  const { editing, setEditing, deleting, setDeleting, adding, setAdding } = useRowActions<PlaceRow>();
  const [notice, setNotice] = useState("");
  if (!rows) return <Loading />;
  return (
    <>
      {notice && (
        <div className="mb-3">
          <Notice>{notice}</Notice>
        </div>
      )}
      <Card title="Places" pad={false} actions={<AddButton label="Add place" onClick={() => setAdding(true)} />}>
        <DataTable
          rows={rows}
          rowKey={(row) => row.id}
          onRowClick={setEditing}
          columns={[
            {
              key: "name",
              label: "Place",
              sort: (row) => row.name,
              render: (row) => (
                <span className="inline-flex items-center gap-1">
                  {row.favorite && <Star size={12} className="fill-brass-500 text-brass-500" aria-label="favorite" />}
                  <Rtl>{row.name}</Rtl>
                  {row.website && (
                    <a className="text-sea-600" href={row.website} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()} aria-label="Website">
                      <ExternalLink size={12} />
                    </a>
                  )}
                </span>
              ),
            },
            { key: "cat", label: "Category", sort: (row) => row.category, render: (row) => row.category },
            { key: "area", label: "Area", render: (row) => <Rtl>{row.area || "—"}</Rtl> },
            { key: "addr", label: "Address", className: "max-w-xs truncate", render: (row) => <Rtl>{row.address || "—"}</Rtl> },
            {
              key: "pin",
              label: "Pin",
              render: (row) =>
                row.lat != null && row.lng != null ? (
                  <a className="text-sea-600 hover:underline" href={`https://www.google.com/maps?q=${row.lat},${row.lng}`} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>
                    map
                  </a>
                ) : (
                  "—"
                ),
            },
            { key: "stay", label: "Stay", render: (row) => (row.stayFrom || row.stayTo ? `${row.stayFrom ?? "?"} → ${row.stayTo ?? "?"}` : "—") },
            { key: "by", label: "Added", sort: (row) => row.createdAt, render: (row) => `${row.createdByName ?? row.source ?? "—"} · ${fmtDate(row.createdAt)}` },
            { key: "actions", label: "", render: (row) => <RowButtons onEdit={() => setEditing(row)} onDelete={() => setDeleting(row)} /> },
          ]}
          empty="No places yet."
        />
        {(editing || adding) && (
          <PlaceDialog
            tripId={tripId}
            place={editing ?? undefined}
            onNotice={setNotice}
            onClose={() => {
              setEditing(null);
              setAdding(false);
            }}
          />
        )}
        <DeleteConfirm open={deleting !== null} what={`"${deleting?.name ?? ""}"`} detail="Events linked to this place keep their time slot and just lose the link." onConfirm={() => deletePlace({ placeId: deleting!.id })} onClose={() => setDeleting(null)} />
      </Card>
    </>
  );
}

// ─── Expenses ──────────────────────────────────────────────────────

export function ExpensesTab({ detail }: { detail: TripDetail }) {
  const rows = useQuery(api.adminTrips.tripExpenses, { tripId: detail.trip.id });
  const deleteExpense = useMutation(api.adminTrips.deleteExpense);
  const { editing, setEditing, deleting, setDeleting, adding, setAdding } = useRowActions<ExpenseRow>();
  if (!rows) return <Loading />;
  return (
    <Card title="Expenses" pad={false} actions={<AddButton label="Add expense" onClick={() => setAdding(true)} />}>
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        initialSort={{ key: "date", dir: "desc" }}
        onRowClick={setEditing}
        columns={[
          { key: "date", label: "Date", sort: (row) => row.date, render: (row) => row.date },
          {
            key: "desc",
            label: "Description",
            sort: (row) => row.description,
            render: (row) =>
              row.kind === "settlement" ? (
                <span>
                  repayment <Badge>settlement</Badge>
                  {row.settledByName && <span className="ml-1 text-xs text-ink-500">by {row.settledByName}</span>}
                </span>
              ) : (
                <Rtl>{row.description}</Rtl>
              ),
          },
          { key: "amount", label: "Amount", align: "right", sort: (row) => row.amount, render: (row) => `${row.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${row.currency}` },
          { key: "payer", label: "Paid by", render: (row) => <Rtl>{row.payer}</Rtl> },
          { key: "for", label: "Split between", render: (row) => <Rtl>{row.kind === "settlement" ? `to ${row.participants}` : row.participants}</Rtl> },
          { key: "actions", label: "", render: (row) => <RowButtons onEdit={() => setEditing(row)} onDelete={() => setDeleting(row)} /> },
        ]}
        empty="No expenses yet."
      />
      {(editing || adding) && (
        <ExpenseDialog
          detail={detail}
          expense={editing ?? undefined}
          onClose={() => {
            setEditing(null);
            setAdding(false);
          }}
        />
      )}
      <DeleteConfirm open={deleting !== null} what={`"${deleting?.description ?? ""}"`} detail="The group's balances are recalculated without it." onConfirm={() => deleteExpense({ expenseId: deleting!.id })} onClose={() => setDeleting(null)} />
    </Card>
  );
}

// ─── Polls ─────────────────────────────────────────────────────────

export function PollsTab({ tripId }: { tripId: Id<"trips"> }) {
  const rows = useQuery(api.adminTrips.tripPolls, { tripId });
  const places = useQuery(api.adminTrips.tripPlaces, { tripId });
  const deletePoll = useMutation(api.adminTrips.deletePoll);
  const { editing, setEditing, deleting, setDeleting, adding, setAdding } = useRowActions<PollRow>();
  if (!rows || !places) return <Loading />;
  return (
    <Card title="Polls" pad={false} actions={<AddButton label="New poll" onClick={() => setAdding(true)} />}>
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        onRowClick={setEditing}
        columns={[
          { key: "q", label: "Question", render: (row) => <Rtl>{row.question}</Rtl> },
          {
            key: "opts",
            label: "Options and votes",
            render: (row) => (
              <ul className="space-y-0.5">
                {row.options.map((option) => (
                  <li key={option.id}>
                    <Rtl>{option.label}</Rtl> <span className="tabular-nums text-ink-500">({option.votes})</span>
                    {option.voters.length > 0 && <span className="ml-1 text-xs text-ink-400">{option.voters.join(", ")}</span>}
                  </li>
                ))}
              </ul>
            ),
          },
          { key: "votes", label: "Votes", align: "right", sort: (row) => row.votes, render: (row) => row.votes },
          {
            key: "state",
            label: "State",
            render: (row) => (
              <span className="flex gap-1">
                {row.closed ? <Badge>closed</Badge> : <Badge tone="green">open</Badge>}
                {row.pinned && <Badge tone="blue">pinned</Badge>}
              </span>
            ),
          },
          { key: "at", label: "Created", sort: (row) => row.createdAt, render: (row) => fmtDate(row.createdAt) },
          { key: "actions", label: "", render: (row) => <RowButtons onEdit={() => setEditing(row)} onDelete={() => setDeleting(row)} /> },
        ]}
        empty="No polls yet."
      />
      {(editing || adding) && (
        <PollDialog
          tripId={tripId}
          poll={editing ?? undefined}
          places={places}
          onClose={() => {
            setEditing(null);
            setAdding(false);
          }}
        />
      )}
      <DeleteConfirm open={deleting !== null} what="this poll" detail={`"${deleting?.question ?? ""}" and its ${deleting?.votes ?? 0} votes are removed.`} onConfirm={() => deletePoll({ pollId: deleting!.id })} onClose={() => setDeleting(null)} />
    </Card>
  );
}

// ─── Documents ─────────────────────────────────────────────────────

export function DocumentsTab({ tripId }: { tripId: Id<"trips"> }) {
  const rows = useQuery(api.adminTrips.tripDocuments, { tripId });
  const openDocument = useMutation(api.adminTrips.openDocument);
  const deleteDocument = useMutation(api.adminTrips.deleteDocument);
  const { editing, setEditing, deleting, setDeleting } = useRowActions<DocumentRow>();
  const [revealing, setRevealing] = useState<DocumentRow | null>(null);
  if (!rows) return <Loading />;
  return (
    <Card title="Documents" pad={false} actions={<span className="text-xs text-ink-500">Members upload files in the app</span>}>
      <div className="border-b border-cream-200 px-4 py-2 text-xs text-ink-500">Metadata only. Opening a member&apos;s private document is recorded in the audit log.</div>
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        onRowClick={setEditing}
        columns={[
          { key: "name", label: "Name", sort: (row) => row.name, render: (row) => <Rtl>{row.name}</Rtl> },
          {
            key: "vis",
            label: "Visibility",
            render: (row) =>
              row.visibility === "private" ? (
                <Badge tone="amber">
                  <Lock size={10} className="mr-1" />
                  private
                </Badge>
              ) : (
                <Badge>shared</Badge>
              ),
          },
          {
            key: "owner",
            label: "Owner",
            render: (row) => (
              <span onClick={(event) => event.stopPropagation()}>
                <A href={`/admin/users/${row.ownerId}`}>{row.ownerName}</A>
              </span>
            ),
          },
          { key: "type", label: "Type", render: (row) => row.contentType },
          { key: "size", label: "Size", align: "right", sort: (row) => row.size, render: (row) => fmtBytes(row.size) },
          { key: "at", label: "Uploaded", sort: (row) => row.createdAt, render: (row) => fmtDate(row.createdAt) },
          {
            key: "open",
            label: "",
            render: (row) =>
              row.url ? (
                <a className="inline-flex items-center gap-1 text-sea-600 hover:underline" href={row.url} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>
                  Open <ExternalLink size={12} />
                </a>
              ) : (
                <button
                  type="button"
                  className="text-sea-600 hover:underline"
                  onClick={(event) => {
                    event.stopPropagation();
                    setRevealing(row);
                  }}
                >
                  Open…
                </button>
              ),
          },
          { key: "actions", label: "", render: (row) => <RowButtons onEdit={() => setEditing(row)} onDelete={() => setDeleting(row)} /> },
        ]}
        empty="No documents."
      />
      {editing && <DocumentDialog doc={editing} onClose={() => setEditing(null)} />}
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
