import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import {
  type BuiltinRoutes,
  builtinRoutes,
  type Feature,
  featureOn,
  LAYOUT_RENDERER_VERSION,
  type LayoutSpec,
  type ResolvedTab,
  readSpec,
  resolveTabs,
  resolveTripPath,
  type TripRoleName,
} from "@together/shared/layout/client";
import { useQuery } from "convex/react";
import { createContext, useContext, useEffect, useMemo } from "react";

/**
 * Trip Layouts on the phone. A trip with a published layout gets a TripLayoutState; every other trip gets null and
 * renders the app exactly as before (the original code paths). The query is live: a publish in the admin panel
 * updates open apps immediately.
 */
export interface TripLayoutState {
  version: number;
  spec: LayoutSpec;
  /** The tabs this person sees (role-filtered), each with its route slot */
  tabs: ResolvedTab[];
  routes: BuiltinRoutes;
  role: TripRoleName;
}

/**
 * The trip's layout: undefined while loading, null for the default app. A failure (e.g. a backend without layouts)
 * reads as null, never as an error on screen.
 */
export function useLayoutQuery(tripId: Id<"trips"> | null | undefined) {
  try {
    return useQuery(api.layouts.forTrip, tripId ? { tripId, renderer: LAYOUT_RENDERER_VERSION } : "skip");
  } catch {
    return null;
  }
}

export function buildLayoutState(raw: { version: number; spec: unknown } | null | undefined, role: TripRoleName): TripLayoutState | null {
  if (!raw) return null;
  const spec = readSpec(raw.spec);
  if (!spec) return null;
  const tabs = resolveTabs(spec, role);
  return { version: raw.version, spec, tabs, routes: builtinRoutes(tabs), role };
}

const LayoutContext = createContext<TripLayoutState | null>(null);

/** Where each moved built-in lives per trip, for links opened outside the trip's screens (notifications). */
const routesByTrip = new Map<string, BuiltinRoutes>();

export function TripLayoutProvider({ tripId, value, children }: { tripId: string; value: TripLayoutState | null; children: React.ReactNode }) {
  useEffect(() => {
    if (value) routesByTrip.set(tripId, value.routes);
    else routesByTrip.delete(tripId);
  }, [tripId, value]);
  return <LayoutContext.Provider value={value}>{children}</LayoutContext.Provider>;
}

/** The open trip's layout, or null = the default app. */
export function useTripLayout(): TripLayoutState | null {
  return useContext(LayoutContext);
}

/** A feature switch of the open trip (always on without a layout). */
export function useFeature(feature: Feature): boolean {
  const layout = useTripLayout();
  return featureOn(layout?.spec, feature);
}

/** Builds hrefs inside the trip that follow the layout (a moved Schedule tab, a hidden Places tab…). */
export function useTripPath() {
  const layout = useTripLayout();
  return useMemo(() => {
    const routes = layout?.routes ?? null;
    return (path: string) => resolveTripPath(path, routes);
  }, [layout]);
}

/** A /t/<id>/… URL from outside the trip (a notification) rewritten for that trip's layout, when it has one. */
export function layoutAwarePath(url: string): string {
  const match = /^\/t\/([^/?#]+)(.*)$/.exec(url);
  if (!match) return url;
  const routes = routesByTrip.get(match[1]);
  if (!routes) return url;
  return `/t/${match[1]}${resolveTripPath(match[2] || "", routes)}`;
}
