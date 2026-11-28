"use client";

import { api } from "@together/backend/api";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { A, Badge, Card, DataTable, fmtAgo, inputClass, Loading, PageHeader, statusTone } from "@/components/admin/ui";

type Status = "all" | "active" | "draft" | "archived" | "tentative";

export default function TripsPage() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status>("all");
  useEffect(() => {
    const id = setTimeout(() => setSearch(text.trim()), 250);
    return () => clearTimeout(id);
  }, [text]);
  const rows = useQuery(api.admin.listTrips, { search: search || undefined, status: status === "all" ? undefined : status, limit: 200 });

  return (
    <>
      <PageHeader
        title="Trips"
        subtitle={
          <>
            Newest first · up to 200 matches · to make a trip for a client (with its add-ons), open the client in <A href="/admin/clients">Clients</A>
          </>
        }
      />
      <div className="mb-3 flex flex-wrap gap-2">
        <input className={`${inputClass} max-w-xs`} placeholder="Name, destination or id…" value={text} onChange={(event) => setText(event.target.value)} aria-label="Search trips" />
        <select className={`${inputClass} w-auto`} value={status} onChange={(event) => setStatus(event.target.value as Status)} aria-label="Status">
          <option value="all">Any status</option>
          <option value="active">Active</option>
          <option value="draft">Draft</option>
          <option value="tentative">Tentative (AI plan, unpublished)</option>
          <option value="archived">Archived</option>
        </select>
      </div>
      <Card pad={false}>
        {rows === undefined ? (
          <Loading />
        ) : (
          <DataTable
            rows={rows}
            rowKey={(row) => row.id}
            onRowClick={(row) => router.push(`/admin/trips/${row.id}`)}
            initialSort={{ key: "created", dir: "desc" }}
            columns={[
              { key: "name", label: "Trip", sort: (row) => row.name.toLowerCase(), render: (row) => <A href={`/admin/trips/${row.id}`}>{row.name}</A> },
              { key: "dest", label: "Destination", sort: (row) => row.destination, render: (row) => row.destination },
              { key: "countries", label: "Countries", render: (row) => row.countries.join(", ") || "—" },
              {
                key: "status",
                label: "Status",
                sort: (row) => row.status,
                render: (row) => (
                  <span className="flex gap-1">
                    <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                    {row.tentative && <Badge tone="amber">tentative</Badge>}
                  </span>
                ),
              },
              { key: "dates", label: "Dates", sort: (row) => row.startDate, render: (row) => (row.openEnded ? "ongoing (no dates)" : `${row.startDate} → ${row.endDate}`) },
              { key: "owner", label: "Owner", sort: (row) => row.ownerName, render: (row) => row.ownerName },
              { key: "members", label: "Members", align: "right", sort: (row) => row.members, render: (row) => row.members },
              { key: "created", label: "Created", sort: (row) => row.createdAt, render: (row) => fmtAgo(row.createdAt) },
            ]}
            empty="No trips match."
          />
        )}
      </Card>
    </>
  );
}
