"use client";

import { api } from "@together/backend/api";
import { useConvexAuth, useQuery } from "convex/react";
import { BarChart3, Bell, Briefcase, ClipboardList, Flag, Globe2, LayoutDashboard, LayoutTemplate, LogOut, Map as MapIcon, Puzzle, Search, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { SignInPanel } from "@/components/auth/SignInPanel";
import { authClient } from "@/lib/convex";
import { Badge, inputClass, Loading } from "./ui";

const NAV = [
  { href: "/admin", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/admin/users", label: "Users", Icon: Users },
  { href: "/admin/trips", label: "Trips", Icon: MapIcon },
  { href: "/admin/clients", label: "Clients", Icon: Briefcase },
  { href: "/admin/addons", label: "Add-ons", Icon: Puzzle },
  { href: "/admin/map", label: "Map", Icon: Globe2 },
  { href: "/admin/templates", label: "Layout templates", Icon: LayoutTemplate },
  { href: "/admin/push", label: "Push", Icon: Bell },
  { href: "/admin/analytics", label: "Analytics", Icon: BarChart3 },
  { href: "/admin/reports", label: "Reports", Icon: Flag },
  { href: "/admin/audit", label: "Audit log", Icon: ClipboardList },
];

/**
 * The owner-only frame: decides who may see the panel (admin.me), then the sidebar + top search.
 * Every function behind it checks the platform-admin role again on the server.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.admin.me, isAuthenticated ? {} : "skip");

  let body: ReactNode;
  if (isLoading || (isAuthenticated && me === undefined)) body = <Centered><Loading /></Centered>;
  else if (!isAuthenticated)
    body = (
      <Centered>
        <div className="w-full max-w-sm rounded-lg border border-cream-200 bg-white p-6">
          <h1 className="mb-4 text-lg font-semibold text-ink-900">Together admin</h1>
          <SignInPanel />
        </div>
      </Centered>
    );
  else if (!me?.isAdmin)
    body = (
      <Centered>
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-semibold text-ink-900">Not authorized</h1>
          <p className="mt-2 text-sm text-ink-500">This account doesn&apos;t have access to the admin panel.</p>
          <button type="button" className="mt-4 text-sm text-sea-600 underline" onClick={() => authClient.signOut().then(() => window.location.reload())}>
            Sign out
          </button>
        </div>
      </Centered>
    );
  else body = <Frame name={me.name ?? ""}>{children}</Frame>;

  // English-only and left-to-right, whatever the visitor's site language
  return (
    <div dir="ltr" lang="en" className="min-h-dvh bg-[#f6f7f5] font-sans text-ink-900">
      {body}
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center px-4">{children}</div>;
}

function Frame({ name, children }: { name: string; children: ReactNode }) {
  const pathname = usePathname();
  const active = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname.startsWith(href));
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col border-r border-cream-200 bg-white md:flex">
        <div className="flex h-12 items-center gap-2 border-b border-cream-200 px-4">
          <span className="text-[15px] font-semibold tracking-tight">Together</span>
          <Badge tone="blue">admin</Badge>
        </div>
        <nav className="flex-1 space-y-0.5 p-2">
          {NAV.map(({ href, label, Icon }) => (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition ${
                active(href) ? "bg-sea-100 text-ink-900" : "text-ink-700 hover:bg-cream-100"
              }`}
            >
              <Icon size={15} strokeWidth={1.75} aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-cream-200 p-3 text-xs text-ink-500">
          <p className="truncate">{name}</p>
          <button type="button" className="mt-1 inline-flex items-center gap-1 hover:text-ink-900" onClick={() => authClient.signOut().then(() => window.location.reload())}>
            <LogOut size={12} aria-hidden /> Sign out
          </button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-12 items-center gap-3 border-b border-cream-200 bg-white/95 px-4 backdrop-blur">
          <select
            className={`${inputClass} w-auto md:hidden`}
            value={NAV.find((item) => active(item.href))?.href ?? "/admin"}
            onChange={(event) => (window.location.href = event.target.value)}
            aria-label="Section"
          >
            {NAV.map((item) => (
              <option key={item.href} value={item.href}>
                {item.label}
              </option>
            ))}
          </select>
          <GlobalSearch />
        </header>
        <main className="min-w-0 flex-1 px-4 py-5 md:px-6">{children}</main>
      </div>
    </div>
  );
}

/** Users and trips by name, email, destination or id. */
function GlobalSearch() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = setTimeout(() => setTerm(text.trim()), 250);
    return () => clearTimeout(id);
  }, [text]);
  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const users = useQuery(api.admin.listUsers, term.length >= 2 ? { search: term, limit: 6 } : "skip");
  const trips = useQuery(api.admin.listTrips, term.length >= 2 ? { search: term, limit: 6 } : "skip");
  const go = (href: string) => {
    setOpen(false);
    setText("");
    router.push(href);
  };
  return (
    <div ref={box} className="relative w-full max-w-md">
      <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" aria-hidden />
      <input
        className={`${inputClass} pl-8`}
        placeholder="Search users and trips…"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => event.key === "Escape" && setOpen(false)}
        aria-label="Search users and trips"
      />
      {open && term.length >= 2 && (
        <div className="absolute left-0 right-0 top-9 z-30 max-h-96 overflow-y-auto rounded-md border border-cream-200 bg-white py-1 text-[13px] shadow-[var(--shadow-float)]">
          {users === undefined || trips === undefined ? (
            <p className="px-3 py-2 text-ink-500">Searching…</p>
          ) : !users.length && !trips.length ? (
            <p className="px-3 py-2 text-ink-500">No matches.</p>
          ) : (
            <>
              {users.length > 0 && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">Users</p>}
              {users.map((user) => (
                <button key={user.id} type="button" onClick={() => go(`/admin/users/${user.id}`)} className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-cream-50">
                  <span className="truncate">{user.name || "(no name)"}</span>
                  <span className="truncate text-xs text-ink-500">{user.email ?? "guest"}</span>
                </button>
              ))}
              {trips.length > 0 && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">Trips</p>}
              {trips.map((trip) => (
                <button key={trip.id} type="button" onClick={() => go(`/admin/trips/${trip.id}`)} className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-cream-50">
                  <span className="truncate">{trip.name}</span>
                  <span className="truncate text-xs text-ink-500">{trip.destination}</span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
