"use client";

import { api } from "@together/backend/api";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { A, Badge, Card, DataTable, fmtAgo, inputClass, Loading, PageHeader } from "@/components/admin/ui";

type Kind = "all" | "accounts" | "guests";

export default function UsersPage() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [platform, setPlatform] = useState("all");
  useEffect(() => {
    const id = setTimeout(() => setSearch(text.trim()), 250);
    return () => clearTimeout(id);
  }, [text]);
  const rows = useQuery(api.admin.listUsers, { search: search || undefined, limit: 200 });
  const filtered = (rows ?? []).filter(
    (row) => (kind === "all" || (kind === "guests") === row.guest) && (platform === "all" || (row.platform ?? "unknown") === platform)
  );

  return (
    <>
      <PageHeader title="Users" subtitle="Newest first · up to 200 matches" />
      <div className="mb-3 flex flex-wrap gap-2">
        <input className={`${inputClass} max-w-xs`} placeholder="Name, email or id…" value={text} onChange={(event) => setText(event.target.value)} aria-label="Search users" />
        <select className={`${inputClass} w-auto`} value={kind} onChange={(event) => setKind(event.target.value as Kind)} aria-label="Account type">
          <option value="all">Accounts & guests</option>
          <option value="accounts">Accounts</option>
          <option value="guests">Guests</option>
        </select>
        <select className={`${inputClass} w-auto`} value={platform} onChange={(event) => setPlatform(event.target.value)} aria-label="Platform">
          <option value="all">Any platform</option>
          <option value="ios">iOS</option>
          <option value="android">Android</option>
          <option value="web">Web</option>
          <option value="unknown">Unknown</option>
        </select>
      </div>
      <Card pad={false}>
        {rows === undefined ? (
          <Loading />
        ) : (
          <DataTable
            rows={filtered}
            rowKey={(row) => row.id}
            onRowClick={(row) => router.push(`/admin/users/${row.id}`)}
            initialSort={{ key: "joined", dir: "desc" }}
            columns={[
              { key: "name", label: "Name", sort: (row) => row.name.toLowerCase(), render: (row) => <A href={`/admin/users/${row.id}`}>{row.name || "(no name)"}</A> },
              { key: "email", label: "Email", sort: (row) => row.email ?? "", render: (row) => (row.guest ? <Badge>guest</Badge> : row.email) },
              { key: "platform", label: "Platform", sort: (row) => row.platform ?? "", render: (row) => row.platform ?? "—" },
              { key: "country", label: "Region", sort: (row) => row.country ?? "", render: (row) => row.country ?? "—" },
              { key: "locale", label: "Lang", render: (row) => row.locale ?? "—" },
              { key: "seen", label: "Last seen", sort: (row) => row.lastSeenAt, render: (row) => fmtAgo(row.lastSeenAt) },
              { key: "joined", label: "Joined", sort: (row) => row.createdAt, render: (row) => fmtAgo(row.createdAt) },
            ]}
            empty="No users match."
          />
        )}
      </Card>
    </>
  );
}
