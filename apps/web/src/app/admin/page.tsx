"use client";

import { api } from "@together/backend/api";
import { useQuery } from "convex/react";
import { BarList } from "@/components/admin/charts";
import { A, Badge, Card, DataTable, fmtAgo, fmtBytes, fmtNum, fmtUsd, Kpi, Loading, Notice, PageHeader, statusTone } from "@/components/admin/ui";

export default function DashboardPage() {
  const data = useQuery(api.adminAnalytics.dashboard, {});
  if (!data) return <Loading />;
  const { users, trips, ai } = data;
  return (
    <>
      <PageHeader title="Dashboard" subtitle="Live numbers from production data. Costs are estimates." />
      {(data.capped.users || data.capped.trips) && <Notice tone="amber">Counts are capped at the dashboard read limit; see Analytics for trends.</Notice>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Kpi label="Total users" value={fmtNum(users.total)} hint={`${fmtNum(users.accounts)} accounts · ${fmtNum(users.guests)} guests`} />
        <Kpi label="New today" value={fmtNum(users.newToday)} hint={`${fmtNum(users.new7d)} in 7d · ${fmtNum(users.new30d)} in 30d`} />
        <Kpi label="Active now" value={fmtNum(users.activeNow)} hint={`last 30 min · ${fmtNum(users.active24h)} in 24h`} />
        <Kpi label="Active today (DAU)" value={fmtNum(users.activeToday)} hint="UTC day, from app heartbeats" />
        <Kpi label="Trips" value={fmtNum(trips.total)} hint={`${trips.active} active · ${trips.draft} draft · ${trips.archived} archived`} />
        <Kpi label="Trips happening now" value={fmtNum(trips.liveNow)} hint={`${trips.tentative} tentative · ${trips.new7d} new in 7d`} />
        <Kpi label="AI replies 7d" value={fmtNum(ai.d7.replies)} hint={`${ai.d7.failed} failed`} />
        <Kpi label="AI cost 7d (est.)" value={fmtUsd(ai.d7.costUsd)} hint={`${fmtNum(ai.d7.tokens)} tokens`} />
        <Kpi label="AI replies 30d" value={fmtNum(ai.d30.replies)} hint={`${ai.d30.failed} failed`} />
        <Kpi label="AI cost 30d (est.)" value={fmtUsd(ai.d30.costUsd)} hint={`${fmtNum(ai.d30.tokens)} tokens`} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Recent sign-ups" className="lg:col-span-2" pad={false}>
          <DataTable
            rows={data.recentSignups}
            rowKey={(row) => row.id}
            columns={[
              { key: "name", label: "Name", render: (row) => <A href={`/admin/users/${row.id}`}>{row.name || "(no name)"}</A> },
              { key: "email", label: "Email", render: (row) => (row.guest ? <Badge>guest</Badge> : <span className="text-ink-700">{row.email}</span>) },
              { key: "platform", label: "Platform", render: (row) => row.platform ?? "—" },
              { key: "country", label: "Region", render: (row) => row.country ?? "—" },
              { key: "at", label: "Joined", render: (row) => fmtAgo(row.createdAt) },
            ]}
            empty="No users yet."
          />
        </Card>
        <Card title="Active now by device region" actions={<span className="text-xs text-ink-500">last 30 min</span>}>
          <BarList rows={data.activeNowByCountry.map((row) => ({ label: row.key, value: row.count }))} />
          <p className="mb-2 mt-4 text-xs font-medium text-ink-500">Last 24 hours</p>
          <BarList rows={data.active24hByCountry.map((row) => ({ label: row.key, value: row.count }))} max={8} />
        </Card>
      </div>

      <Card title="Recent trips" className="mt-4" pad={false}>
        <DataTable
          rows={data.recentTrips}
          rowKey={(row) => row.id}
          columns={[
            { key: "name", label: "Trip", render: (row) => <A href={`/admin/trips/${row.id}`}>{row.name}</A> },
            { key: "dest", label: "Destination", render: (row) => row.destination },
            {
              key: "status",
              label: "Status",
              render: (row) => (
                <span className="flex gap-1">
                  <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                  {row.tentative && <Badge tone="amber">tentative</Badge>}
                </span>
              ),
            },
            { key: "owner", label: "Owner", render: (row) => row.ownerName },
            { key: "start", label: "Starts", render: (row) => row.startDate },
            { key: "at", label: "Created", render: (row) => fmtAgo(row.createdAt) },
          ]}
          empty="No trips yet."
        />
      </Card>

      <StorageCard />
    </>
  );
}

/** Trips by file storage (photos + documents); photos from before sizes were stored count as ~300 KB ("≈"). */
function StorageCard() {
  const data = useQuery(api.adminAnalytics.storageTop, { limit: 15 });
  const approx = (estimated: number) => (estimated > 0 ? "≈ " : "");
  return (
    <Card
      title="Top trips by storage"
      className="mt-4"
      pad={false}
      actions={
        data && (
          <span className="text-xs text-ink-500">
            All trips: {fmtNum(data.total.photos)} photos · {approx(data.total.estimatedPhotos)}
            {fmtBytes(data.total.photoBytes + data.total.documentBytes)}
            {data.capped ? " (capped)" : ""}
          </span>
        )
      }
    >
      {!data ? (
        <Loading />
      ) : (
        <DataTable
          rows={data.trips}
          rowKey={(row) => row.tripId}
          initialSort={{ key: "storage", dir: "desc" }}
          columns={[
            { key: "name", label: "Trip", render: (row) => <A href={`/admin/trips/${row.tripId}`}>{row.name}</A> },
            { key: "photos", label: "Photos", align: "right", sort: (row) => row.photos, render: (row) => fmtNum(row.photos) },
            { key: "photoBytes", label: "Photo MB", align: "right", sort: (row) => row.photoBytes, render: (row) => `${approx(row.estimatedPhotos)}${fmtBytes(row.photoBytes)}` },
            { key: "docs", label: "Documents", align: "right", sort: (row) => row.documentBytes, render: (row) => `${fmtNum(row.documents)} · ${fmtBytes(row.documentBytes)}` },
            { key: "storage", label: "Storage", align: "right", sort: (row) => row.bytes, render: (row) => `${approx(row.estimatedPhotos)}${fmtBytes(row.bytes)}` },
          ]}
          empty="No photos or documents yet."
        />
      )}
    </Card>
  );
}
