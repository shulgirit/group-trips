"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { LayoutEditor } from "@/components/admin/layout/LayoutEditor";
import { A, Button, Empty, inputClass, Loading, PageHeader } from "@/components/admin/ui";
import { useRun } from "@/components/admin/useRun";

/** One layout template: rename it and edit it with the same editor trips use. */
export default function TemplatePage() {
  const { id } = useParams<{ id: string }>();
  const layoutId = id as Id<"layouts">;
  const template = useQuery(api.adminLayouts.template, { layoutId });
  const updateTemplate = useMutation(api.adminLayouts.updateTemplate);
  const { run, busy, status } = useRun();
  const [name, setName] = useState<string | null>(null);

  if (template === undefined) return <Loading />;
  if (template === null) return <Empty>Template not found.</Empty>;
  return (
    <>
      <PageHeader
        title={template.name}
        subtitle={
          <>
            <A href="/admin/templates">Layout templates</A> · a trip gets a copy of the published version (trip page → Layout → Start from template)
          </>
        }
        actions={
          <span className="flex gap-2">
            <input className={`${inputClass} w-48`} value={name ?? template.name} onChange={(event) => setName(event.target.value)} aria-label="Template name" />
            <Button busy={busy === "rename"} disabled={!name || name === template.name} onClick={() => void run("rename", () => updateTemplate({ layoutId, name: name ?? "" }), "Renamed.")}>
              Rename
            </Button>
          </span>
        }
      />
      {status}
      <LayoutEditor source={{ kind: "template", layoutId }} />
    </>
  );
}
