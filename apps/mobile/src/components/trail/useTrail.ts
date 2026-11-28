import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { computeProgress, type KmRange, mergeRanges, type RoutePack, type RouteProgress, segmentName, segmentOf, type WalkRow } from "@together/shared/route/index";
import { useQuery } from "convex/react";
import { useCallback, useMemo } from "react";
import { useLocale, useT } from "@/lib/i18n";
import { useTrip } from "@/lib/trip";
import { useRoutePack } from "./routePack";

function useRawState() {
  const { id: tripId } = useTrip();
  try {
    return useQuery(api.trail.state, { tripId });
  } catch {
    return null;
  }
}

type RawState = NonNullable<ReturnType<typeof useRawState>>;
export type TrailState = Omit<RawState, "pack"> & { pack: RoutePack };

/**
 * The route-expedition state of the open trip with its route pack (one live subscription shared by every trail
 * block on screen; Convex dedupes identical queries). undefined = loading, null = the trip has no route.
 */
export function useTrailState(): TrailState | null | undefined {
  const { id: tripId } = useTrip();
  const raw = useRawState();
  const pack = useRoutePack(tripId, raw?.pack);
  return useMemo(() => (raw === null ? null : raw && pack ? { ...raw, pack } : undefined), [raw, pack]);
}
export type OutingSummary = TrailState["outings"][number];

export interface TrailView {
  state: TrailState;
  /** Whose progress is drawn: the group (null) or one family */
  progress: RouteProgress;
  groupProgress: RouteProgress;
  /** Planned (not yet walked) km ranges per segment, from planned outings */
  planned: Map<number, KmRange[]>;
}

/** Progress for the group or a family, plus planned ranges, memoized on the live state. */
export function useTrailView(familyId: string | null = null): TrailView | null | undefined {
  const state = useTrailState();
  return useMemo(() => {
    if (!state) return state;
    const rows: WalkRow[] = state.walks.map((walk) => ({ segment: walk.segment, fromKm: walk.fromKm, toKm: walk.toKm, scope: walk.scope, familyIds: walk.familyIds as string[] }));
    const groupProgress = computeProgress(state.pack, rows);
    const progress = familyId ? computeProgress(state.pack, rows, { familyId }) : groupProgress;
    const planned = new Map<number, KmRange[]>();
    for (const outing of state.outings) {
      if (outing.status !== "planned") continue;
      for (const part of outing.parts) planned.set(part.segment, [...(planned.get(part.segment) ?? []), [part.fromKm, part.toKm]]);
    }
    for (const [n, ranges] of planned) planned.set(n, mergeRanges(ranges));
    return { state, progress, groupProgress, planned };
  }, [state, familyId]);
}

/** Formatting helpers in the app's language. */
export function useTrailText() {
  const t = useT();
  const { locale } = useLocale();
  const pack = useTrailState()?.pack;
  const km = useCallback((value: number) => t("trail.km", { km: formatKm(value) }), [t]);
  const name = useCallback((n: number) => {
    const segment = pack ? segmentOf(pack, n) : null;
    return segment ? segmentName(segment, locale) : "";
  }, [locale, pack]);
  const part = useCallback(
    (p: { segment: number; fromKm: number; toKm: number }) => {
      const segment = pack ? segmentOf(pack, p.segment) : null;
      if (!segment) return "";
      const whole = p.fromKm <= 0.05 && p.toKm >= segment.km - 0.05;
      return whole ? t("trail.outings.whole", { n: p.segment, km: formatKm(segment.km) }) : t("trail.outings.part", { n: p.segment, from: formatKm(p.fromKm), to: formatKm(p.toKm) });
    },
    [t, pack]
  );
  const outingTitle = useCallback(
    (outing: { title: string; parts: { segment: number }[] }) => {
      if (outing.title) return outing.title;
      const first = outing.parts[0]?.segment;
      if (!first) return "";
      return outing.parts.length > 1 ? `${name(first)} +${outing.parts.length - 1}` : name(first);
    },
    [name]
  );
  const day = useCallback(
    (iso: string) => {
      try {
        return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${iso}T12:00:00`));
      } catch {
        return iso;
      }
    },
    [locale]
  );
  return { t, locale, pack, km, name, part, outingTitle, day };
}

/** "12" / "8.5" */
export const formatKm = (value: number) => (Math.round(value * 10) / 10).toString();

export const daysUntil = (iso: string, today: string) => Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);

/** The next dated outing (today or later), else the first planned one without a date. */
export function nextOuting(state: TrailState): OutingSummary | null {
  const planned = state.outings.filter((outing) => outing.status === "planned");
  const dated = planned.filter((outing) => outing.day && outing.day >= state.today).sort((a, b) => a.day!.localeCompare(b.day!));
  return dated[0] ?? planned.find((outing) => !outing.day) ?? null;
}

export type TrailOutingId = Id<"trailOutings">;
