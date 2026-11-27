"use client";

import { api } from "@together/backend/api";
import { useQuery } from "convex/react";
import { useState } from "react";
import { Badge, Card, DataTable, fmtDateTime, inputClass, Loading, PageHeader } from "@/components/admin/ui";

export default function AuditPage() {
  const rows = useQuery(api.admin.auditLog, { limit: 200 });
  const [action, setAction] = useState("all");
  const [text, setText] = useState("");
  if (!rows) return <Loading />;
  const actions = [...new Set(rows.map((row) => row.action))].sort();
  const needle = text.trim().toLowerCase();
  const filtered = rows.filter(
    (row) => (action === "all" || row.action === action) && (!needle || `${row.target} ${row.detail ?? ""} ${row.admin}`.toLowerCase().includes(needle))
  );
  return (
    <>
      <PageHeader title="Audit log" subtitle="Every change made from the admin panel (latest 200)." />
      <div className="mb-3 flex flex-wrap gap-2">
        <select className={`${inputClass} w-auto`} value={action} onChange={(event) => setAction(event.target.value)} aria-label="Action">
          <option value="all">All actions</option>
          {actions.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <input className={`${inputClass} max-w-xs`} placeholder="Filter by target or detail…" value={text} onChange={(event) => setText(event.target.value)} aria-label="Filter" />
      </div>
      <Card pad={false}>
        <DataTable
          rows={filtered}
          rowKey={(row) => row.id}
          initialSort={{ key: "at", dir: "desc" }}
          columns={[
            { key: "at", label: "When", sort: (row) => row.at, render: (row) => <span className="whitespace-nowrap">{fmtDateTime(row.at)}</span> },
            { key: "admin", label: "Admin", render: (row) => row.admin },
            { key: "action", label: "Action", sort: (row) => row.action, render: (row) => <Badge tone={row.action.startsWith("delete") || row.action === "open_private_document" ? "red" : "gray"}>{row.action}</Badge> },
            { key: "target", label: "Target", render: (row) => <code className="text-xs text-ink-500">{row.target}</code> },
            { key: "detail", label: "Detail", className: "max-w-lg", render: (row) => row.detail ?? "—" },
          ]}
          empty="Nothing logged."
        />
      </Card>
    </>
  );
}
