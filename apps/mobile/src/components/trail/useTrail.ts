import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import {
  completedStages,
  computeProgress,
  type KmRange,
  mergeRanges,
  personIdOf,
  type RoutePack,
  type RouteProgress,
  type RouteStage,
  segmentName,
  segmentOf,
  stageCode,
  stageCount,
  stageEnds,
  stageMinAge,
  stageMinutes,
  stagesOfParts,
  type StageStatus,
  stageStatus,
  tripStages,
  type WalkRow,
} from "@together/shared/route/index";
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

export const walkRows = (state: TrailState): WalkRow[] =>
  state.walks.map((walk) => ({ segment: walk.segment, fromKm: walk.fromKm, toKm: walk.toKm, scope: walk.scope, familyIds: walk.familyIds as string[], people: walk.people }));

export interface TrailView {
  state: TrailState;
  /** Whose progress is drawn: the group (null) or one family */
  progress: RouteProgress;
  groupProgress: RouteProgress;
  /** Planned (not yet walked) km ranges per segment, from planned outings */
  planned: Map<number, KmRange[]>;
  /** The trip's kid-sized stages (organizers' split points applied), in walking order */
  stages: RouteStage[];
  /** Each stage's status for the progress shown */
  status: Map<string, StageStatus>;
  /** The planned outing on a stage (the earliest), by stage id */
  plans: Map<string, OutingSummary>;
  doneStages: number;
}

/** Progress for the group or a family, plus planned ranges and stages, memoized on the live state. */
export function useTrailView(familyId: string | null = null): TrailView | null | undefined {
  const state = useTrailState();
  const notes = state?.notes;
  const pack = state?.pack;
  const stages = useMemo(() => (pack ? tripStages(pack, notes ?? []) : []), [pack, notes]);
  return useMemo(() => {
    if (!state) return state;
    const rows = walkRows(state);
    const groupProgress = computeProgress(state.pack, rows);
    const progress = familyId ? computeProgress(state.pack, rows, { familyId }) : groupProgress;
    const planned = new Map<number, KmRange[]>();
    const plans = new Map<string, OutingSummary>();
    const plannedOutings = state.outings.filter((outing) => outing.status === "planned").sort((a, b) => (a.day ?? "9999").localeCompare(b.day ?? "9999"));
    for (const outing of plannedOutings) {
      for (const part of outing.parts) planned.set(part.segment, [...(planned.get(part.segment) ?? []), [part.fromKm, part.toKm]]);
      for (const stage of stagesOfParts(stages, outing.parts)) if (!plans.has(stage.id)) plans.set(stage.id, outing);
    }
    for (const [n, ranges] of planned) planned.set(n, mergeRanges(ranges));
    const status = new Map(stages.map((stage) => [stage.id, stageStatus(stage, progress, planned)]));
    const doneStages = [...status.values()].filter((value) => value === "done").length;
    return { state, progress, groupProgress, planned, stages, status, plans, doneStages };
  }, [state, familyId, stages]);
}

export interface Person {
  id: string;
  familyId: string;
  familyName: string;
  name: string;
  kid: boolean;
  age: number | null;
}

/** Everyone on the trip's families roster (kids first within each family). */
export function peopleOf(state: TrailState, familyIds?: string[]): Person[] {
  return state.families
    .filter((family) => !familyIds || familyIds.includes(family.id))
    .flatMap((family) =>
      [...family.members]
        .sort((a, b) => Number(b.kid) - Number(a.kid))
        .map((member) => ({ id: personIdOf(family.id, member.key), familyId: family.id, familyName: family.name, name: member.name, kid: member.kid, age: member.age }))
    );
}

/** The youngest kid's age on the roster (of some families), null when no ages are known. */
export function youngestAge(state: TrailState, familyIds?: string[]): number | null {
  const ages = peopleOf(state, familyIds).flatMap((person) => (person.kid && typeof person.age === "number" ? [person.age] : []));
  return ages.length ? Math.min(...ages) : null;
}

/** Per-person km and stages (people with no recorded walks are left out), most km first. */
export function walkerBoard(state: TrailState, stages: RouteStage[]) {
  const rows = walkRows(state);
  return peopleOf(state)
    .map((person) => {
      const progress = computeProgress(state.pack, rows, { personId: person.id });
      return { person, km: progress.doneKm, stages: completedStages(stages, progress).length, progress };
    })
    .filter((row) => row.km > 0)
    .sort((a, b) => b.km - a.km || Number(b.person.kid) - Number(a.person.kid) || a.person.name.localeCompare(b.person.name));
}

/** Formatting helpers in the app's language. */
export function useTrailText() {
  const t = useT();
  const { locale } = useLocale();
  const pack = useTrailState()?.pack;
  const km = useCallback((value: number) => t("trail.km", { km: formatKm(value) }), [t]);
  const name = useCallback(
    (n: number) => {
      const segment = pack ? segmentOf(pack, n) : null;
      return segment ? segmentName(segment, locale) : "";
    },
    [locale, pack]
  );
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
  /** "Sat 14.12" style: weekday + day + month, no year */
  const shortDay = useCallback(
    (iso: string) => {
      try {
        return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "numeric" }).format(new Date(`${iso}T12:00:00`));
      } catch {
        return iso;
      }
    },
    [locale]
  );
  const code = useCallback((stage: Pick<RouteStage, "n" | "i">) => stageCode(stage, locale), [locale]);
  /** "A ← B", "From A", "To B", or "Segment 4, part 2 of 3" */
  const stageTitle = useCallback(
    (stage: RouteStage, stages: RouteStage[]) => {
      if (!pack) return "";
      const count = stageCount(stages, stage.n);
      const ends = stageEnds(pack, stage, count, locale);
      if (ends.from && ends.to && ends.from !== ends.to) return t("trail.stage.route", { from: ends.from, to: ends.to });
      if (ends.to) return t("trail.stage.to", { name: ends.to });
      if (ends.from) return t("trail.stage.from", { name: ends.from });
      return t("trail.stage.part", { n: stage.n, i: stage.i, count });
    },
    [pack, locale, t]
  );
  const duration = useCallback(
    (minutes: number) => {
      if (minutes < 60) return t("trail.stage.minutes", { m: minutes });
      if (minutes < 75) return t("trail.stage.hour");
      return t("trail.stage.hours", { h: formatKm(Math.round((minutes / 60) * 2) / 2) });
    },
    [t]
  );
  /** "4.8 km · About 2.5 hours · Easy" */
  const stageFacts = useCallback(
    (stage: RouteStage) => {
      const segment = pack ? segmentOf(pack, stage.n) : null;
      if (!segment) return km(stage.km);
      return [km(stage.km), duration(stageMinutes(stage.km, segment.effort)), t(`trail.effort.${segment.effort}`)].join(" · ");
    },
    [pack, km, duration, t]
  );
  const age = useCallback(
    (stage: RouteStage) => {
      const segment = pack ? segmentOf(pack, stage.n) : null;
      return segment ? t("trail.stage.age", { age: stageMinAge(segment) }) : "";
    },
    [pack, t]
  );
  return { t, locale, pack, km, name, part, outingTitle, day, shortDay, code, stageTitle, duration, stageFacts, age };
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

/** The stage an outing was planned from (or the first stage its parts touch). */
export function outingStage(stages: RouteStage[], outing: { stageId?: string | null; parts: { segment: number; fromKm: number; toKm: number }[] }): RouteStage | null {
  return (outing.stageId ? stages.find((stage) => stage.id === outing.stageId) : null) ?? stagesOfParts(stages, outing.parts)[0] ?? null;
}

export type TrailOutingId = Id<"trailOutings">;
