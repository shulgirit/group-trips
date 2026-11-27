"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { LayoutEditor } from "@/components/admin/layout/LayoutEditor";
import { CopyFamiliesCard, TrailPanel } from "@/components/admin/trail/TrailPanel";
import { AiTab, DocumentsTab, ExpensesTab, MembersTab, OverviewTab, PlacesTab, PollsTab, ScheduleTab, ViewAsTab } from "@/components/admin/TripTabs";
import { Badge, Button, Empty, Loading, PageHeader, statusTone, Tabs } from "@/components/admin/ui";
import { useRun } from "@/components/admin/useRun";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

type Tab = "overview" | "members" | "schedule" | "places" | "expenses" | "polls" | "documents" | "ai" | "viewas" | "layout" | "trail";

export default function TripDetailPage() {
  const { id } = useParams<{ id: string }>();
  const tripId = id as Id<"trips">;
  const detail = useQuery(api.adminTrips.tripDetail, { tripId });
  const updateTrip = useMutation(api.adminTrips.updateTrip);
  const [tab, setTab] = useState<Tab>("overview");
  const [archiving, setArchiving] = useState(false);
  const { run, busy, status } = useRun();

  if (detail === undefined) return <Loading />;
  if (detail === null) return <Empty>Trip not found (maybe deleted).</Empty>;
  const { trip, counts } = detail;
  const archived = trip.status === "archived";

  return (
    <>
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
            <bdi>{trip.destination}</bdi> · {trip.startDate} → {trip.endDate} · owner <bdi>{detail.owner?.name ?? "?"}</bdi>
          </>
        }
        actions={
          archived ? (
            <Button busy={busy === "restore"} onClick={() => run("restore", () => updateTrip({ tripId, status: "active" }), "Trip restored.")}>
              Restore
            </Button>
          ) : trip.status === "active" ? (
            <Button variant="danger" onClick={() => setArchiving(true)}>
              Archive…
            </Button>
          ) : null
        }
      />
      {status}
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "overview", label: "Overview" },
          { key: "members", label: "Members & families", count: detail.members.length },
          { key: "schedule", label: "Schedule", count: counts.events },
          { key: "places", label: "Places", count: counts.places },
          { key: "expenses", label: "Expenses", count: counts.expenses },
          { key: "polls", label: "Polls", count: counts.polls },
          { key: "documents", label: "Documents", count: counts.documents },
          { key: "ai", label: "AI usage" },
          { key: "viewas", label: "View as" },
          { key: "layout", label: "Layout" },
          { key: "trail", label: "Trail" },
        ]}
      />
      {tab === "overview" && <OverviewTab detail={detail} />}
      {tab === "members" && (
        <>
          <MembersTab detail={detail} />
          <CopyFamiliesCard tripId={tripId} />
        </>
      )}
      {tab === "schedule" && <ScheduleTab detail={detail} />}
      {tab === "places" && <PlacesTab tripId={tripId} />}
      {tab === "expenses" && <ExpensesTab detail={detail} />}
      {tab === "polls" && <PollsTab tripId={tripId} />}
      {tab === "documents" && <DocumentsTab tripId={tripId} />}
      {tab === "ai" && <AiTab tripId={tripId} />}
      {tab === "viewas" && <ViewAsTab detail={detail} onEdit={setTab} />}
      {tab === "layout" && <LayoutEditor source={{ kind: "trip", tripId }} />}
      {tab === "trail" && <TrailPanel tripId={tripId} />}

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
