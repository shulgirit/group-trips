"use client";

import { api } from "@together/backend/api";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { BarList, CohortTable, DailyBars, DailyLine } from "@/components/admin/charts";
import { EditDialog } from "@/components/admin/EditDialog";
import { A, Button, Card, DataTable, fmtNum, fmtPct, fmtUsd, Kpi, Loading, Notice, PageHeader, SERIES, Tabs } from "@/components/admin/ui";

type Tab = "growth" | "retention" | "trips" | "costs";

export default function AnalyticsPage() {
  const [tab, setTab] = useState<Tab>("growth");
  const [days, setDays] = useState(30);
  return (
    <>
      <PageHeader
        title="Analytics"
        subtitle="Activity comes from app heartbeats (presence) and starts when the app version that sends them is live."
        actions={
          tab !== "retention" && (
            <div className="flex gap-1" role="group" aria-label="Time range">
              {[30, 90, 180].map((n) => (
                <Button key={n} variant={days === n ? "primary" : "default"} onClick={() => setDays(n)}>
                  {n}d
                </Button>
              ))}
            </div>
          )
        }
      />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "growth", label: "Growth" },
          { key: "retention", label: "Retention" },
          { key: "trips", label: "Trip activity" },
          { key: "costs", label: "AI costs" },
        ]}
      />
      {tab === "growth" && <Growth days={days} />}
      {tab === "retention" && <Retention />}
      {tab === "trips" && <TripActivity days={days} />}
      {tab === "costs" && <Costs days={days} />}
    </>
  );
}

const Capped = ({ capped }: { capped: boolean }) => (capped ? <div className="mb-3"><Notice tone="amber">Some reads hit the dashboard limit; older data may be missing.</Notice></div> : null);

function Growth({ days }: { days: number }) {
  const data = useQuery(api.adminAnalytics.growth, { days });
  if (!data) return <Loading />;
  const signups = data.days.reduce((sum, row) => sum + row.accounts + row.guests, 0);
  const avgDau = data.days.length ? data.days.reduce((sum, row) => sum + row.dau, 0) / data.days.length : 0;
  return (
    <>
      <Capped capped={data.capped} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label={`Sign-ups (${days}d)`} value={fmtNum(signups)} hint={`${fmtNum(data.days.reduce((s, r) => s + r.accounts, 0))} accounts`} />
        <Kpi label="Avg daily actives" value={avgDau.toFixed(1)} />
        <Kpi label="Peak daily actives" value={fmtNum(Math.max(0, ...data.days.map((row) => row.dau)))} />
        <Kpi label="Today's actives" value={fmtNum(data.days[data.days.length - 1]?.dau ?? 0)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Sign-ups per day">
          <DailyBars
            rows={data.days}
            series={[
              { key: "accounts", label: "Accounts", color: SERIES.primary },
              { key: "guests", label: "Guests", color: SERIES.secondary },
            ]}
            ariaLabel="Sign-ups per day, accounts and guests"
          />
        </Card>
        <Card title="Daily active users">
          <DailyLine rows={data.days} valueKey="dau" label="Daily active users" />
        </Card>
        <Card title="All users by platform">
          <BarList rows={data.byPlatform.map((row) => ({ label: row.key, value: row.count }))} />
          <p className="mb-2 mt-4 text-xs font-medium text-ink-500">New in the last {days} days</p>
          <BarList rows={data.newByPlatform.map((row) => ({ label: row.key, value: row.count }))} />
        </Card>
        <Card title="All users by device region">
          <BarList rows={data.byCountry.map((row) => ({ label: row.key, value: row.count }))} />
          <p className="mb-2 mt-4 text-xs font-medium text-ink-500">New in the last {days} days</p>
          <BarList rows={data.newByCountry.map((row) => ({ label: row.key, value: row.count }))} max={8} />
        </Card>
      </div>
    </>
  );
}

function Retention() {
  const data = useQuery(api.adminAnalytics.retention, {});
  if (!data) return <Loading />;
  return (
    <>
      <Capped capped={data.capped} />
      {!data.trackingStart ? (
        <Notice>No activity recorded yet. Retention appears once the app sends heartbeats (presence.heartbeat).</Notice>
      ) : (
        <p className="mb-3 text-[13px] text-ink-500">Tracking since {data.trackingStart}. Users who signed up before that are left out.</p>
      )}
      <div className="mb-4 grid grid-cols-3 gap-3">
        {data.points.map((point) => (
          <Kpi key={point.n} label={`D${point.n} retention`} value={fmtPct(point.rate)} hint={`${point.retained} of ${point.eligible} users active on day ${point.n}`} />
        ))}
      </div>
      <Card title="Weekly cohorts (share of each sign-up week active in week N)">
        <CohortTable cohorts={data.cohorts} />
      </Card>
    </>
  );
}

function TripActivity({ days }: { days: number }) {
  const data = useQuery(api.adminAnalytics.tripActivity, { days });
  if (!data) return <Loading />;
  return (
    <>
      <Capped capped={data.capped} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Trips created per day">
          <DailyBars rows={data.days} series={[{ key: "trips", label: "Trips", color: SERIES.primary }]} ariaLabel="Trips created per day" />
        </Card>
        <Card title="AI guide replies per day">
          <DailyBars rows={data.days} series={[{ key: "aiReplies", label: "Replies", color: SERIES.primary }]} ariaLabel="AI guide replies per day" />
        </Card>
        <Card title="Members per trip (live trips)" actions={<span className="text-xs text-ink-500">avg {data.avgMembers.toFixed(1)}</span>}>
          <BarList rows={data.memberBuckets.map((row) => ({ label: `${row.label} member${row.label === "1" ? "" : "s"}`, value: row.trips }))} />
        </Card>
        <Card title="Trips by status and destination">
          <BarList rows={data.byStatus.map((row) => ({ label: row.key, value: row.count }))} />
          <p className="mb-2 mt-4 text-xs font-medium text-ink-500">Destinations (live trips)</p>
          <BarList rows={data.byCountry.map((row) => ({ label: row.key, value: row.count }))} max={10} />
        </Card>
      </div>
    </>
  );
}

function Costs({ days }: { days: number }) {
  const data = useQuery(api.adminAnalytics.costs, { days });
  const setConfig = useMutation(api.admin.setConfig);
  const [editing, setEditing] = useState<{ model: string; input: number; output: number } | null>(null);
  if (!data) return <Loading />;
  const tokens = data.days.reduce((sum, row) => sum + row.promptTokens + row.completionTokens, 0);
  const savePrices = (next: { model: string; input: number; output: number }[]) => setConfig({ key: "admin.model_prices", value: next });
  return (
    <>
      <Capped capped={data.capped} />
      <Notice tone="amber">Estimates: token counts × the model prices below (USD per 1M tokens). Check the provider&apos;s bill for real numbers.</Notice>
      <div className="my-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label={`Estimated cost (${days}d)`} value={fmtUsd(data.totalUsd)} />
        <Kpi label="Per day (avg)" value={fmtUsd(data.totalUsd / days)} />
        <Kpi label="Tokens" value={fmtNum(tokens)} />
        <Kpi label="Replies" value={fmtNum(data.days.reduce((sum, row) => sum + row.replies, 0))} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Estimated $ per day">
          <DailyBars rows={data.days} series={[{ key: "costUsd", label: "Est. cost", color: SERIES.primary }]} format={(n) => `$${n < 10 ? n.toFixed(2) : n.toFixed(0)}`} ariaLabel="Estimated AI cost per day" />
        </Card>
        <Card title="Tokens per day">
          <DailyBars
            rows={data.days}
            series={[
              { key: "promptTokens", label: "Input", color: SERIES.primary },
              { key: "completionTokens", label: "Output", color: SERIES.secondary },
            ]}
            format={(n) => (n >= 1000 ? `${(n / 1000).toFixed(0)}k` : String(n))}
            ariaLabel="Input and output tokens per day"
          />
        </Card>
        <Card title="Top trips by estimated cost" pad={false}>
          <DataTable
            rows={data.topTrips}
            rowKey={(row) => row.tripId}
            columns={[
              { key: "n", label: "Trip", render: (row) => <A href={`/admin/trips/${row.tripId}`}>{row.name}</A> },
              { key: "r", label: "Replies", align: "right", render: (row) => fmtNum(row.replies) },
              { key: "t", label: "Tokens", align: "right", render: (row) => fmtNum(row.tokens) },
              { key: "c", label: "Est. $", align: "right", render: (row) => fmtUsd(row.costUsd) },
            ]}
            empty="No AI usage in this range."
          />
        </Card>
        <div className="space-y-4">
          <Card title="By model" pad={false}>
            <DataTable
              rows={data.byModel}
              rowKey={(row) => row.model}
              columns={[
                { key: "m", label: "Model", render: (row) => row.model },
                { key: "r", label: "Replies", align: "right", render: (row) => fmtNum(row.replies) },
                { key: "c", label: "Est. $", align: "right", render: (row) => fmtUsd(row.costUsd) },
              ]}
              empty="No AI usage in this range."
            />
          </Card>
          <Card title="Model prices (estimate, USD / 1M tokens)" actions={<Button variant="ghost" onClick={() => setEditing({ model: "", input: 0, output: 0 })}>Add model</Button>} pad={false}>
            <DataTable
              rows={data.prices}
              rowKey={(row) => row.model}
              columns={[
                { key: "m", label: "Model (prefix)", render: (row) => row.model },
                { key: "i", label: "Input", align: "right", render: (row) => `$${row.input}` },
                { key: "o", label: "Output", align: "right", render: (row) => `$${row.output}` },
                { key: "e", label: "", render: (row) => <Button variant="ghost" onClick={() => setEditing(row)}>Edit</Button> },
              ]}
            />
          </Card>
        </div>
      </div>
      <EditDialog
        open={editing !== null}
        title={editing?.model ? `Price of ${editing.model}` : "Add a model price"}
        fields={[
          { key: "model", label: "Model id or prefix", hint: "'default' is used for unknown models." },
          { key: "input", label: "Input $ per 1M tokens", type: "number" },
          { key: "output", label: "Output $ per 1M tokens", type: "number" },
        ]}
        initial={editing ?? {}}
        onSave={async (changes) => {
          const row = { ...editing!, ...changes } as { model: string; input: number; output: number };
          if (!row.model.trim() || !(row.input >= 0) || !(row.output >= 0)) throw new Error("Model, input and output prices are required");
          const next = data.prices.filter((price) => price.model !== editing!.model && price.model !== row.model.trim());
          await savePrices([...next, { model: row.model.trim(), input: Number(row.input), output: Number(row.output) }]);
        }}
        onClose={() => setEditing(null)}
      />
    </>
  );
}
