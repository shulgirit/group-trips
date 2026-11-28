"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { defaultLayout } from "@together/shared/layout/index";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { A, Badge, Button, Card, DataTable, fmtAgo, inputClass, Loading, PageHeader } from "@/components/admin/ui";
import { useRun } from "@/components/admin/useRun";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

/** Layout templates: reusable starting points for trip layouts (copied into a trip, never linked). */
export default function TemplatesPage() {
  const router = useRouter();
  const rows = useQuery(api.adminLayouts.listTemplates, {});
  const create = useMutation(api.adminLayouts.createTemplate);
  const remove = useMutation(api.adminLayouts.deleteTemplate);
  const ensureTrail = useMutation(api.adminTrail.createTrailTemplate);
  const starters = useQuery(api.adminLayouts.starterTemplates, {});
  const { run, busy, status } = useRun();
  const [name, setName] = useState("");
  const [start, setStart] = useState("default");
  const [deleting, setDeleting] = useState<{ id: Id<"layouts">; name: string } | null>(null);

  async function add() {
    const base = start === "default" ? defaultLayout() : (starters ?? []).find((template) => template.name === start)?.spec ?? defaultLayout();
    const id = await run("create", () => create({ name: name.trim(), spec: JSON.parse(JSON.stringify(base)) }));
    if (id) router.push(`/admin/templates/${id}`);
  }

  return (
    <>
      <PageHeader title="Layout templates" subtitle="Starting points for trip layouts. A trip gets a copy: editing a template never changes trips made from it." />
      {status}
      <Card title="New template" className="mb-4">
        <div className="flex flex-wrap items-end gap-2">
          <input className={`${inputClass} max-w-xs`} placeholder="Name (e.g. School trip)" value={name} onChange={(event) => setName(event.target.value)} aria-label="Template name" />
          <select className={`${inputClass} w-auto`} value={start} onChange={(event) => setStart(event.target.value)} aria-label="Start from">
            <option value="default">Start from the default app</option>
            {(starters ?? []).map((template) => (
              <option key={template.name} value={template.name}>
                Start from “{template.name}”
              </option>
            ))}
          </select>
          <Button variant="primary" busy={busy === "create"} disabled={!name.trim()} onClick={() => void add()}>
            Create
          </Button>
        </div>
      </Card>
      <Card title="Route expedition" className="mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 text-[12px] text-ink-500">
            The expedition template of the default route (route map, outings, progress, badges; app renderer 2). Creates it, or publishes the server&apos;s current version as a new
            template version when it changed. Trips that already use it keep their own copy.
          </p>
          <Button busy={busy === "trail"} onClick={() => void run("trail", () => ensureTrail({}), "The expedition template is up to date.")}>
            Create / update the expedition template
          </Button>
        </div>
      </Card>
      <Card pad={false}>
        {rows === undefined ? (
          <Loading />
        ) : (
          <DataTable
            rows={rows}
            rowKey={(row) => row.id}
            initialSort={{ key: "updated", dir: "desc" }}
            onRowClick={(row) => router.push(`/admin/templates/${row.id}`)}
            columns={[
              { key: "name", label: "Template", sort: (row) => row.name.toLowerCase(), render: (row) => <A href={`/admin/templates/${row.id}`}>{row.name}</A> },
              {
                key: "version",
                label: "Version",
                render: (row) => (
                  <span className="flex gap-1">
                    {row.currentVersion ? <Badge tone="green">v{row.currentVersion}</Badge> : <Badge>unpublished</Badge>}
                    {row.hasDraft && <Badge tone="amber">draft</Badge>}
                  </span>
                ),
              },
              { key: "tabs", label: "Tabs", align: "right", render: (row) => row.tabs },
              { key: "updated", label: "Updated", sort: (row) => row.updatedAt, render: (row) => fmtAgo(row.updatedAt) },
              {
                key: "actions",
                label: "",
                render: (row) => (
                  <span onClick={(event) => event.stopPropagation()}>
                    <Button variant="ghost" onClick={() => setDeleting({ id: row.id, name: row.name })}>
                      Delete
                    </Button>
                  </span>
                ),
              },
            ]}
            empty="No templates yet. Create one above, or open a trip → Layout and use Save as template."
          />
        )}
      </Card>
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete “${deleting?.name}”?`}
        description="The template and its history are deleted. Trips that started from it keep their own copy."
        confirmLabel="Delete template"
        onConfirm={async () => {
          if (deleting) await run("delete", () => remove({ layoutId: deleting.id }), "Template deleted.");
          setDeleting(null);
        }}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
