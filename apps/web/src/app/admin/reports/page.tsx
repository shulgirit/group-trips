"use client";

import { api } from "@together/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { A, Badge, Button, Card, DataTable, fmtDateTime, Loading, PageHeader, statusTone } from "@/components/admin/ui";
import { useRun } from "@/components/admin/useRun";

type Filter = "open" | "reviewed" | "all";

export default function ReportsPage() {
  const [filter, setFilter] = useState<Filter>("open");
  const rows = useQuery(api.adminReports.listReports, { status: filter === "all" ? undefined : filter });
  const resolve = useMutation(api.adminReports.resolveReport);
  const { run, busy, status } = useRun();
  return (
    <>
      <PageHeader
        title="Reports"
        subtitle="Reported AI replies, places and members from inside the app. Review within a day (App Store guideline 1.2)."
        actions={
          <div className="flex gap-1">
            {(["open", "reviewed", "all"] as const).map((option) => (
              <Button key={option} variant={filter === option ? "primary" : "default"} onClick={() => setFilter(option)}>
                {option}
              </Button>
            ))}
          </div>
        }
      />
      {status}
      <Card pad={false}>
        {!rows ? (
          <Loading />
        ) : (
          <DataTable
            rows={rows}
            rowKey={(row) => row.id}
            columns={[
              { key: "at", label: "Reported", sort: (row) => row.createdAt, render: (row) => fmtDateTime(row.createdAt) },
              { key: "kind", label: "Kind", render: (row) => <Badge>{row.kind.replace("_", " ")}</Badge> },
              { key: "what", label: "What was reported", className: "max-w-md", render: (row) => <span className="line-clamp-4 whitespace-pre-wrap">{row.excerpt}</span> },
              { key: "why", label: "Reason", className: "max-w-xs", render: (row) => row.reason || "—" },
              { key: "trip", label: "Trip", render: (row) => <A href={`/admin/trips/${row.tripId}`}>{row.tripName}</A> },
              { key: "by", label: "By", render: (row) => <A href={`/admin/users/${row.reporterId}`}>{row.reporterName}</A> },
              { key: "target", label: "Target id", render: (row) => <code className="text-xs text-ink-500">{row.targetId}</code> },
              { key: "status", label: "Status", render: (row) => <Badge tone={statusTone(row.status)}>{row.status}</Badge> },
              {
                key: "act",
                label: "",
                render: (row) =>
                  row.status === "open" ? (
                    <Button busy={busy === row.id} onClick={() => run(row.id, () => resolve({ reportId: row.id, status: "reviewed" }))}>
                      Mark reviewed
                    </Button>
                  ) : (
                    <Button variant="ghost" busy={busy === row.id} onClick={() => run(row.id, () => resolve({ reportId: row.id, status: "open" }))}>
                      Reopen
                    </Button>
                  ),
              },
            ]}
            empty={filter === "open" ? "No open reports." : "No reports."}
          />
        )}
      </Card>
    </>
  );
}
