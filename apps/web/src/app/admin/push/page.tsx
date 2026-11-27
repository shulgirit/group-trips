"use client";

import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
import { Bell } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Card, DataTable, Field, fmtDateTime, fmtNum, inputClass, Notice, PageHeader } from "@/components/admin/ui";
import { useRun } from "@/components/admin/useRun";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

type Kind = "user" | "trip" | "everyone";

function useDebounced(value: string) {
  const [out, setOut] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setOut(value.trim()), 250);
    return () => clearTimeout(id);
  }, [value]);
  return out;
}

export default function PushPage() {
  const [kind, setKind] = useState<Kind>("trip");
  const [pick, setPick] = useState<{ id: string; label: string } | null>(null);
  const [query, setQuery] = useState("");
  const term = useDebounced(query);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [confirming, setConfirming] = useState(false);
  const { run, status } = useRun();
  const sendPush = useMutation(api.adminPush.sendPush);

  const users = useQuery(api.admin.listUsers, kind === "user" && term.length >= 2 ? { search: term, limit: 8 } : "skip");
  const trips = useQuery(api.admin.listTrips, kind === "trip" && term.length >= 2 ? { search: term, limit: 8 } : "skip");
  const target =
    kind === "everyone"
      ? ({ kind: "everyone" } as const)
      : pick
        ? kind === "user"
          ? ({ kind: "user", userId: pick.id as Id<"users"> } as const)
          : ({ kind: "trip", tripId: pick.id as Id<"trips"> } as const)
        : null;
  const recipients = useQuery(api.adminPush.pushRecipients, target ? { target } : "skip");
  const log = useQuery(api.admin.auditLog, { limit: 200 });
  const sends = (log ?? []).filter((row) => row.action === "send_push" || row.action === "push_result").slice(0, 30);
  const ready = Boolean(target && title.trim() && recipients && recipients.devices > 0);
  const options = kind === "user" ? (users ?? []).map((u) => ({ id: u.id, label: `${u.name || "(no name)"} · ${u.email ?? "guest"}` })) : (trips ?? []).map((t) => ({ id: t.id, label: `${t.name} · ${t.destination}` }));

  return (
    <>
      <PageHeader title="Push & announcements" subtitle="Sent to the app's registered devices through Expo push. Every send is in the audit log." />
      {status}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Compose">
          <div className="space-y-3">
            <Field label="Send to">
              <div className="flex gap-1">
                {(["user", "trip", "everyone"] as const).map((option) => (
                  <Button
                    key={option}
                    variant={kind === option ? "primary" : "default"}
                    onClick={() => {
                      setKind(option);
                      setPick(null);
                      setQuery("");
                    }}
                  >
                    {option === "user" ? "One user" : option === "trip" ? "One trip" : "Everyone"}
                  </Button>
                ))}
              </div>
            </Field>
            {kind !== "everyone" && (
              <Field label={kind === "user" ? "User" : "Trip"}>
                {pick ? (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-cream-300 px-2.5 py-1.5 text-[13px]">
                    <span className="truncate">{pick.label}</span>
                    <button type="button" className="text-xs text-sea-600 hover:underline" onClick={() => setPick(null)}>
                      change
                    </button>
                  </div>
                ) : (
                  <div>
                    <input className={inputClass} placeholder={kind === "user" ? "Search name or email…" : "Search trip name or destination…"} value={query} onChange={(event) => setQuery(event.target.value)} />
                    {term.length >= 2 && (
                      <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border border-cream-200 text-[13px]">
                        {options.length ? (
                          options.map((option) => (
                            <li key={option.id}>
                              <button type="button" className="w-full px-2.5 py-1.5 text-left hover:bg-cream-50" onClick={() => setPick(option)}>
                                {option.label}
                              </button>
                            </li>
                          ))
                        ) : (
                          <li className="px-2.5 py-1.5 text-ink-500">No matches.</li>
                        )}
                      </ul>
                    )}
                  </div>
                )}
              </Field>
            )}
            <Field label={`Title (${title.length}/100)`}>
              <input className={inputClass} value={title} maxLength={100} onChange={(event) => setTitle(event.target.value)} />
            </Field>
            <Field label={`Message (${body.length}/500)`} hint="Not translated: write it in the language your audience reads. Tapping opens the trip (one trip) or the app's home.">
              <textarea className={`${inputClass} h-24 py-1.5`} value={body} maxLength={500} onChange={(event) => setBody(event.target.value)} />
            </Field>
            <div className="flex items-center justify-between gap-3 border-t border-cream-200 pt-3">
              <p className="text-[13px] text-ink-700">
                {!target
                  ? "Choose who receives it."
                  : !recipients
                    ? "Counting recipients…"
                    : `${fmtNum(recipients.users)} people · ${fmtNum(recipients.devices)} devices (${recipients.ios} iOS, ${recipients.android} Android)${recipients.capped ? " — capped" : ""}`}
              </p>
              <Button variant="primary" disabled={!ready} onClick={() => setConfirming(true)}>
                Review & send
              </Button>
            </div>
          </div>
        </Card>
        <Card title="Preview">
          <div className="mx-auto max-w-sm rounded-2xl bg-cream-100 p-3">
            <div className="flex gap-2.5 rounded-xl bg-white/90 p-3 shadow-[var(--shadow-card)]">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sea-900 text-white">
                <Bell size={15} aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="text-xs text-ink-500">Together · now</p>
                <p className="truncate text-[13px] font-semibold text-ink-900">{title || "Title"}</p>
                <p className="line-clamp-3 text-[13px] text-ink-700">{body || "Message"}</p>
              </div>
            </div>
          </div>
          {kind === "everyone" && (
            <div className="mt-4">
              <Notice tone="amber">This goes to every registered device. You&apos;ll be asked to type SEND to confirm.</Notice>
            </div>
          )}
        </Card>
      </div>

      <Card title="Recent sends" className="mt-4" pad={false}>
        <DataTable
          rows={sends}
          rowKey={(row) => row.id}
          columns={[
            { key: "at", label: "When", render: (row) => fmtDateTime(row.at) },
            { key: "what", label: "", render: (row) => (row.action === "send_push" ? "sent" : "result") },
            { key: "target", label: "Target", render: (row) => row.target },
            { key: "detail", label: "Detail", render: (row) => row.detail },
          ]}
          empty="Nothing sent yet."
        />
      </Card>

      <ConfirmDialog
        open={confirming}
        title="Send this notification?"
        description={`"${title}" goes to ${recipients ? `${fmtNum(recipients.users)} people on ${fmtNum(recipients.devices)} devices` : "the selected audience"}. A push can't be unsent.`}
        confirmWord={kind === "everyone" ? "SEND" : undefined}
        confirmLabel="Send now"
        onConfirm={async () => {
          if (!target) return;
          const ok = await run("send", () => sendPush({ target, title, body }), "Sending… the delivery result appears in Recent sends.");
          setConfirming(false);
          if (ok !== undefined) {
            setTitle("");
            setBody("");
          }
        }}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}
