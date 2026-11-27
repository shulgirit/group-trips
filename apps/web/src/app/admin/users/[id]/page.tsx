"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { A, Badge, Button, Card, DataTable, Empty, fmtAgo, fmtDate, fmtDateTime, inputClass, KeyValues, Loading, PageHeader, statusTone } from "@/components/admin/ui";
import { useRun } from "@/components/admin/useRun";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

type Role = "admin" | "member" | "kid";

export default function UserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const userId = id as Id<"users">;
  const user = useQuery(api.adminUsers.userDetail, { userId });
  const updateUser = useMutation(api.adminUsers.updateUser);
  const deleteUser = useMutation(api.adminUsers.deleteUser);
  const updateMembership = useMutation(api.adminTrips.updateMembership);
  const removeMember = useMutation(api.adminTrips.removeMember);
  const { run, busy, status } = useRun();
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ membershipId: Id<"memberships">; tripName: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  if (user === undefined) return <Loading />;
  if (user === null) return <Empty>User not found (maybe deleted).</Empty>;
  const confirmWord = user.email ?? user.name;

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            {user.name || "(no name)"}
            {user.guest && <Badge>guest</Badge>}
            {user.isPlatformAdmin && <Badge tone="blue">platform admin</Badge>}
          </span>
        }
        subtitle={user.email ?? "Guest device (no account)"}
        actions={
          !user.isPlatformAdmin && (
            <Button variant="danger" onClick={() => setDeleting(true)}>
              Delete account…
            </Button>
          )
        }
      />
      {status}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Profile" actions={editing === null && <Button variant="ghost" onClick={() => setEditing(user.name)}>Edit name</Button>}>
          {editing !== null && (
            <form
              className="mb-3 flex gap-2"
              onSubmit={async (event) => {
                event.preventDefault();
                const ok = await run("name", () => updateUser({ userId, name: editing }), "Name updated.");
                if (ok !== undefined) setEditing(null);
              }}
            >
              <input className={inputClass} value={editing} onChange={(event) => setEditing(event.target.value)} maxLength={60} aria-label="Name" autoFocus />
              <Button type="submit" variant="primary" busy={busy === "name"}>
                Save
              </Button>
              <Button onClick={() => setEditing(null)}>Cancel</Button>
            </form>
          )}
          <KeyValues
            rows={[
              ["User id", <code key="id" className="text-xs">{user.id}</code>],
              ["Joined", fmtDateTime(user.createdAt)],
              ["Last seen", `${fmtAgo(user.lastSeenAt)}${user.lastSeenAt ? ` (${fmtDateTime(user.lastSeenAt)})` : ""}`],
              ["Platform", user.platform ? `${user.platform}${user.appVersion ? ` · v${user.appVersion}` : ""}` : "—"],
              ["Device region", user.country ?? "—"],
              ["Language", user.locale ?? "—"],
              ["Sign-in", user.providers.length ? user.providers.map((p) => p.provider).join(", ") : user.guest ? "anonymous (guest)" : "—"],
              ["Migrated", user.migrated ? "yes (from the Firebase app)" : "no"],
              ["Active days (90d)", String(user.activeDays.length)],
            ]}
          />
        </Card>
        <Card title="Devices (push)" className="lg:col-span-2" pad={false}>
          <DataTable
            rows={user.devices}
            rowKey={(row) => `${row.tokenTail}-${row.updatedAt}`}
            columns={[
              { key: "platform", label: "Platform", render: (row) => row.platform },
              { key: "locale", label: "Locale", render: (row) => row.locale },
              { key: "token", label: "Token", render: (row) => <code className="text-xs text-ink-500">…{row.tokenTail}</code> },
              { key: "updated", label: "Registered", render: (row) => fmtAgo(row.updatedAt) },
            ]}
            empty="No push devices registered."
          />
        </Card>
      </div>

      <Card title={`Trips (${user.trips.length})`} className="mt-4" pad={false}>
        <DataTable
          rows={user.trips}
          rowKey={(row) => row.membershipId}
          columns={[
            { key: "trip", label: "Trip", sort: (row) => row.tripName, render: (row) => <A href={`/admin/trips/${row.tripId}`}>{row.tripName}</A> },
            { key: "open", label: "", render: (row) => <A href={`/admin/trips/${row.tripId}`}>Open & edit trip →</A> },
            {
              key: "status",
              label: "Status",
              render: (row) => (
                <span className="flex gap-1">
                  {row.tripStatus && <Badge tone={statusTone(row.tripStatus)}>{row.tripStatus}</Badge>}
                  {row.tentative && <Badge tone="amber">tentative</Badge>}
                </span>
              ),
            },
            { key: "dates", label: "Dates", sort: (row) => row.startDate, render: (row) => (row.startDate ? `${row.startDate} → ${row.endDate}` : "—") },
            { key: "seat", label: "Shown as", render: (row) => row.displayName },
            {
              key: "role",
              label: "Role",
              render: (row) =>
                row.role === "owner" ? (
                  <Badge tone="blue">owner</Badge>
                ) : (
                  <select
                    className={`${inputClass} h-7 w-auto`}
                    value={row.role}
                    disabled={busy !== null}
                    aria-label={`Role in ${row.tripName}`}
                    onChange={(event) => run("role", () => updateMembership({ membershipId: row.membershipId, role: event.target.value as Role }), "Role changed.")}
                  >
                    <option value="admin">admin</option>
                    <option value="member">member</option>
                    <option value="kid">kid</option>
                  </select>
                ),
            },
            { key: "joined", label: "Joined", sort: (row) => row.joinedAt, render: (row) => fmtDate(row.joinedAt) },
            { key: "opened", label: "Last opened", sort: (row) => row.lastOpenedAt, render: (row) => fmtAgo(row.lastOpenedAt) },
            {
              key: "actions",
              label: "",
              render: (row) =>
                row.role === "owner" ? (
                  <span className="text-xs text-ink-400" title="Transfer ownership on the trip page first">owner</span>
                ) : (
                  <Button variant="ghost" onClick={() => setRemoving({ membershipId: row.membershipId, tripName: row.tripName })}>
                    Remove
                  </Button>
                ),
            },
          ]}
          empty="Not in any trip."
        />
      </Card>

      <ConfirmDialog
        open={removing !== null}
        title={`Remove ${user.name} from ${removing?.tripName ?? ""}?`}
        description="Same as an organizer removing them in the app. Their personal data in this trip is deleted:"
        items={["Their seat in the trip", "Their AI chats, private documents and booking imports", "Their votes and shared location", "Places and events they added stay, without their name"]}
        confirmLabel="Remove from trip"
        onConfirm={async () => {
          const ok = await run("remove", () => removeMember({ membershipId: removing!.membershipId }), "Removed from the trip.");
          if (ok !== undefined) setRemoving(null);
        }}
        onClose={() => setRemoving(null)}
      />
      <ConfirmDialog
        open={deleting}
        title={`Delete ${user.name || "this user"}'s account?`}
        description="Exactly what 'Delete my account' does in the app. Trips they own pass to the next organizer, or are deleted when nobody else is in them."
        items={["Profile, sign-in methods and sessions", "Every trip seat with their chats, private documents, votes and location", "Push devices and activity history", "Trips with no other members (permanently)"]}
        confirmWord={confirmWord}
        confirmLabel="Delete account permanently"
        error={deleteError}
        onConfirm={async () => {
          setDeleteError("");
          try {
            await deleteUser({ userId, confirm: confirmWord });
            router.replace("/admin/users");
          } catch (error) {
            setDeleteError(error instanceof Error ? error.message : String(error));
          }
        }}
        onClose={() => {
          setDeleting(false);
          setDeleteError("");
        }}
      />
    </>
  );
}
