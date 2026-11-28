"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
import { Eye } from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState } from "react";
import { TripAddonsTab, TripVersionsTab } from "@/components/admin/addons/TripAddons";
import { LayoutEditor } from "@/components/admin/layout/LayoutEditor";
import { CopyFamiliesCard } from "@/components/admin/trail/TrailPanel";
import { AiTab, DocumentsTab, type EditTarget, ExpensesTab, MembersTab, OverviewTab, PlacesTab, PollsTab, ScheduleTab, ViewAsTab } from "@/components/admin/TripTabs";
import { Badge, Button, Empty, Loading, PageHeader, statusTone, Tabs } from "@/components/admin/ui";
import { useRun } from "@/components/admin/useRun";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

type Tab = "overview" | "people" | "content" | "addons" | "versions" | "advanced" | "ai" | "viewas";
type Content = "schedule" | "places" | "expenses" | "polls" | "documents";
const TABS: Tab[] = ["overview", "people", "content", "addons", "versions", "advanced", "ai", "viewas"];

export default function TripDetailPage() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const tripId = id as Id<"trips">;
  const detail = useQuery(api.adminTrips.tripDetail, { tripId });
  const addons = useQuery(api.adminAddons.tripState, { tripId });
  const updateTrip = useMutation(api.adminTrips.updateTrip);
  const initial = search.get("tab") as Tab | null;
  const [tab, setTab] = useState<Tab>(initial && TABS.includes(initial) ? initial : "overview");
  const [content, setContent] = useState<Content>("schedule");
  const [archiving, setArchiving] = useState(false);
  const { run, busy, status } = useRun();

  if (detail === undefined) return <Loading />;
  if (detail === null) return <Empty>Trip not found (maybe deleted).</Empty>;
  const { trip, counts } = detail;
  const archived = trip.status === "archived";
  // "View as" can jump to the part of the trip to edit
  const edit = (target: EditTarget) => {
    if (target === "overview") setTab("overview");
    else if (target === "members") setTab("people");
    else {
      setContent(target);
      setTab("content");
    }
  };
  const draftChanges = addons && addons.published ? JSON.stringify(addons.published) !== JSON.stringify(addons.draft) : false;

  return (
    <>
      <div className="mb-1 text-[12px] text-ink-500">
        <Link href="/admin/trips" className="hover:underline">
          Trips
        </Link>{" "}
        › <bdi>{trip.name}</bdi>
      </div>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            {trip.name}
            <Badge tone={statusTone(trip.status)}>{trip.status}</Badge>
            {trip.tentative && <Badge tone="amber">tentative</Badge>}
          </span>
        }
        subtitle={
          // <bdi>: a Hebrew/Arabic destination or name must not flip the dates around it
          <>
            {addons?.client && (
              <>
                Client:{" "}
                <Link className="underline" href={`/admin/clients/${addons.client.id}`}>
                  <bdi>{addons.client.name}</bdi>
                </Link>{" "}
                ·{" "}
              </>
            )}
            <bdi>{trip.destination}</bdi> · {addons?.trip.openEnded ? "ongoing (no dates)" : `${trip.startDate} → ${trip.endDate}`} · {detail.members.length} member
            {detail.members.length === 1 ? "" : "s"} · owner <bdi>{detail.owner?.name ?? "?"}</bdi>
          </>
        }
        actions={
          <span className="flex gap-2">
            <Button onClick={() => setTab("viewas")}>
              <Eye size={13} /> View as member
            </Button>
            {archived ? (
              <Button busy={busy === "restore"} onClick={() => run("restore", () => updateTrip({ tripId, status: "active" }), "Trip restored.")}>
                Restore
              </Button>
            ) : trip.status === "active" ? (
              <Button variant="danger" onClick={() => setArchiving(true)}>
                Archive…
              </Button>
            ) : null}
          </span>
        }
      />
      {status}
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "overview", label: "Overview" },
          { key: "people", label: "People & families", count: detail.members.length },
          { key: "content", label: "Content", count: counts.events + counts.places + counts.expenses + counts.polls + counts.documents },
          { key: "addons", label: draftChanges ? "Add-ons •" : "Add-ons", count: addons ? addons.draft.addons.length : undefined },
          { key: "versions", label: "Versions", count: addons?.versions.length },
          { key: "advanced", label: "Advanced layout" },
          { key: "ai", label: "AI usage" },
          { key: "viewas", label: "View as" },
        ]}
      />
      {tab === "overview" && <OverviewTab detail={detail} />}
      {tab === "people" && (
        <>
          <MembersTab detail={detail} />
          <CopyFamiliesCard tripId={tripId} />
        </>
      )}
      {tab === "content" && (
        <>
          <div className="mb-3 flex flex-wrap gap-1">
            {(
              [
                ["schedule", "Schedule", counts.events],
                ["places", "Places", counts.places],
                ["expenses", "Expenses", counts.expenses],
                ["polls", "Polls", counts.polls],
                ["documents", "Documents", counts.documents],
              ] as const
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                onClick={() => setContent(key)}
                className={`rounded-full px-3 py-1 text-[12px] font-medium ${content === key ? "bg-ink-900 text-white" : "bg-cream-100 text-ink-700 hover:bg-cream-200"}`}
              >
                {label} <span className="opacity-60">{count}</span>
              </button>
            ))}
          </div>
          {content === "schedule" && <ScheduleTab detail={detail} />}
          {content === "places" && <PlacesTab tripId={tripId} />}
          {content === "expenses" && <ExpensesTab detail={detail} />}
          {content === "polls" && <PollsTab tripId={tripId} />}
          {content === "documents" && <DocumentsTab tripId={tripId} />}
        </>
      )}
      {tab === "addons" && <TripAddonsTab tripId={tripId} onOpenAdvanced={() => setTab("advanced")} />}
      {tab === "versions" && <TripVersionsTab tripId={tripId} />}
      {tab === "advanced" && (
        <>
          <div className="mb-3 rounded-lg border border-brass-300 bg-brass-100/60 px-3 py-2 text-[12px] text-ink-700">
            <b>Advanced layout</b> edits the trip&apos;s screens block by block. Publishing here makes the trip an <b>advanced layout</b>: the Add-ons tab keeps its draft but stops
            driving the app until you publish add-ons again (or roll back to an add-ons version in Versions).
            {addons?.mode === "addons" && " Right now the app is made from add-ons."}
          </div>
          <LayoutEditor source={{ kind: "trip", tripId }} />
        </>
      )}
      {tab === "ai" && <AiTab tripId={tripId} />}
      {tab === "viewas" && <ViewAsTab detail={detail} onEdit={edit} />}

      <ConfirmDialog
        open={archiving}
        title={`Archive ${trip.name}?`}
        description="The trip disappears from every member's list and stops sending reminders. Nothing is deleted: Restore brings it back."
        confirmLabel="Archive trip"
        onConfirm={async () => {
          await run("archive", () => updateTrip({ tripId, status: "archived" }), "Trip archived.");
          setArchiving(false);
        }}
        onClose={() => setArchiving(false)}
      />
    </>
  );
}
