"use client";

import { api } from "@together/backend/api";
import { addonManifest } from "@together/shared/addons/index";
import { useMutation, useQuery } from "convex/react";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Area, FormDialog, Text } from "@/components/admin/forms";
import { A, Button, Card, DataTable, fmtAgo, Loading, PageHeader } from "@/components/admin/ui";

/** Admin → Clients: the agencies / groups the app is sold to, each with a starting setup for its trips. */
export default function ClientsPage() {
  const router = useRouter();
  const clients = useQuery(api.adminClients.list, {});
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader
        title="Clients"
        subtitle="Agencies and groups. Each has a starting setup of add-ons its new trips get, and can apply it to all its trips."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus size={13} /> New client
          </Button>
        }
      />
      <Card pad={false}>
        {clients === undefined ? (
          <Loading />
        ) : (
          <DataTable
            rows={clients}
            rowKey={(row) => row.id}
            onRowClick={(row) => router.push(`/admin/clients/${row.id}`)}
            initialSort={{ key: "name", dir: "asc" }}
            columns={[
              { key: "name", label: "Client", sort: (row) => row.name.toLowerCase(), render: (row) => <A href={`/admin/clients/${row.id}`}>{row.name}</A> },
              { key: "contact", label: "Contact", render: (row) => row.contact || "—" },
              {
                key: "setup",
                label: "Starting setup",
                render: (row) => (
                  <span>
                    {row.setupName && <b className="mr-1">{row.setupName}:</b>}
                    {row.addons.map((id) => addonManifest(id)?.name ?? id).join(", ") || "standard app"}
                  </span>
                ),
              },
              { key: "trips", label: "Trips", align: "right", sort: (row) => row.trips, render: (row) => row.trips },
              { key: "updated", label: "Updated", sort: (row) => row.updatedAt, render: (row) => fmtAgo(row.updatedAt) },
            ]}
            empty="No clients yet."
          />
        )}
      </Card>
      {creating && <NewClientDialog onClose={() => setCreating(false)} onCreated={(id) => router.push(`/admin/clients/${id}`)} />}
    </>
  );
}

function NewClientDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const create = useMutation(api.adminClients.create);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [notes, setNotes] = useState("");
  return (
    <FormDialog
      title="New client"
      submitLabel="Create client"
      onClose={onClose}
      onSubmit={async () => {
        const id = await create({ name, contact, notes });
        onCreated(id);
      }}
    >
      <div className="space-y-3">
        <Text label="Name" value={name} onChange={setName} required maxLength={80} />
        <Text label="Contact" value={contact} onChange={setContact} placeholder="Name, email or phone" maxLength={200} />
        <Area label="Notes" value={notes} onChange={setNotes} maxLength={2000} />
      </div>
    </FormDialog>
  );
}
