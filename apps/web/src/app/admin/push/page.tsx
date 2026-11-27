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
type Lang = "he" | "en" | "ar" | "es";

const LANGS: { code: Lang; label: string; rtl: boolean }[] = [
  { code: "he", label: "Hebrew", rtl: true },
  { code: "en", label: "English", rtl: false },
  { code: "ar", label: "Arabic", rtl: true },
  { code: "es", label: "Spanish", rtl: false },
];
const EMPTY: Record<Lang, { title: string; body: string }> = { he: { title: "", body: "" }, en: { title: "", body: "" }, ar: { title: "", body: "" }, es: { title: "", body: "" } };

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
  const [lang, setLang] = useState<Lang>("he");
  const [drafts, setDrafts] = useState(EMPTY);
  const { title, body } = drafts[lang];
  const setTitle = (value: string) => setDrafts((all) => ({ ...all, [lang]: { ...all[lang], title: value } }));
  const setBody = (value: string) => setDrafts((all) => ({ ...all, [lang]: { ...all[lang], body: value } }));
  const rtl = LANGS.find((item) => item.code === lang)!.rtl;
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
  const filled = LANGS.filter((item) => drafts[item.code].title.trim());
  const reach = (code: Lang) => recipients?.byLanguage[code] ?? { users: 0, devices: 0 };
  const willReach = filled.reduce((sum, item) => ({ users: sum.users + reach(item.code).users, devices: sum.devices + reach(item.code).devices }), { users: 0, devices: 0 });
  const ready = Boolean(target && filled.length && recipients && willReach.devices > 0);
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
            <Field label="Language" hint="Each language's message goes only to people whose app is set to that language. Leave a language empty to skip it.">
              <div className="flex flex-wrap gap-1">
                {LANGS.map((item) => {
                  const done = Boolean(drafts[item.code].title.trim());
                  return (
                    <Button key={item.code} variant={lang === item.code ? "primary" : "default"} onClick={() => setLang(item.code)}>
                      {item.label}
                      <span className="ms-1.5 text-[11px] opacity-70">{recipients ? `${fmtNum(reach(item.code).users)}` : "…"}</span>
                      {done && <span className="ms-1 text-[11px]">✓</span>}
                    </Button>
                  );
                })}
              </div>
            </Field>
            <Field label={`Title in ${LANGS.find((item) => item.code === lang)!.label} (${title.length}/100)`}>
              <input dir={rtl ? "rtl" : "ltr"} className={inputClass} value={title} maxLength={100} onChange={(event) => setTitle(event.target.value)} />
            </Field>
            <Field label={`Message (${body.length}/500)`} hint="Tapping opens the trip (one trip) or the app's home.">
              <textarea dir={rtl ? "rtl" : "ltr"} className={`${inputClass} h-24 py-1.5`} value={body} maxLength={500} onChange={(event) => setBody(event.target.value)} />
            </Field>
            <div className="flex items-center justify-between gap-3 border-t border-cream-200 pt-3">
              <p className="text-[13px] text-ink-700">
                {!target
                  ? "Choose who receives it."
                  : !recipients
                    ? "Counting recipients…"
                    : filled.length
                      ? `Will reach ${fmtNum(willReach.users)} people · ${fmtNum(willReach.devices)} devices in ${filled.map((item) => item.label).join(", ")} (audience: ${fmtNum(recipients.users)} people in all languages)${recipients.capped ? " — capped" : ""}`
                      : `${fmtNum(recipients.users)} people · ${fmtNum(recipients.devices)} devices (${recipients.ios} iOS, ${recipients.android} Android). Write at least one language.`}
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
                <p dir={rtl ? "rtl" : "ltr"} className="truncate text-[13px] font-semibold text-ink-900">{title || "Title"}</p>
                <p dir={rtl ? "rtl" : "ltr"} className="line-clamp-3 text-[13px] text-ink-700">{body || "Message"}</p>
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
        description={`${filled.map((item) => `${item.label}: "${drafts[item.code].title}" to ${fmtNum(reach(item.code).users)} people`).join(" · ")}. Languages left empty are not sent. A push can't be unsent.`}
        confirmWord={kind === "everyone" ? "SEND" : undefined}
        confirmLabel="Send now"
        onConfirm={async () => {
          if (!target) return;
          const messages = filled.map((item) => ({ lang: item.code, title: drafts[item.code].title, body: drafts[item.code].body }));
          const ok = await run("send", () => sendPush({ target, messages }), "Sending… the delivery result per language appears in Recent sends.");
          setConfirming(false);
          if (ok !== undefined) setDrafts(EMPTY);
        }}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}
