import { api } from "@together/backend/api";
import { findStage, type RouteStage, suggestSegments } from "@together/shared/route/index";
import { colors } from "@together/shared/tokens";
import { useMutation, useQuery } from "convex/react";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { type OutingDraft, OutingForm, outingInputOf } from "@/components/trail/OutingForm";
import { OutingWizard } from "@/components/trail/OutingWizard";
import { type TrailView, useTrailView, youngestAge } from "@/components/trail/useTrail";
import { useLocale, useT } from "@/lib/i18n";
import { useTrip } from "@/lib/trip";

/**
 * Plan an outing (modal): the 3-step wizard on a kid-sized stage (?stage=4a, or ?segment= → its first stage not
 * walked yet, or a suggestion). Edit an existing one (?id=) with the form.
 */
export default function NewOuting() {
  const t = useT();
  const { locale } = useLocale();
  const { id: tripId } = useTrip();
  const params = useLocalSearchParams<{ id?: string; stage?: string; segment?: string; from?: string }>();
  const view = useTrailView();
  const existing = useQuery(api.trail.outing, params.id ? { tripId, outingId: params.id } : "skip");
  const update = useMutation(api.trail.updateOuting);

  if (!view || (params.id && existing === undefined)) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.chart50 }}>
        <ActivityIndicator color={colors.ink500} />
      </View>
    );
  }

  if (!existing) {
    const stage = initialStage(view, params.stage, params.segment);
    if (!stage) return null;
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <OutingWizard key={stage.id} view={view} initial={stage} fromList={params.from === "list"} />
      </>
    );
  }

  const initial: OutingDraft = {
    title: existing.title,
    parts: existing.parts,
    mode: existing.day ? "date" : "undecided",
    day: existing.day ?? "",
    startTime: existing.startTime ?? "08:00",
    candidates: existing.candidateDays ?? [],
    familyIds: existing.familyIds,
    meetingPoint: existing.meetingPoint ?? "",
    notes: existing.notes ?? "",
    cars: existing.cars,
    points: existing.points,
  };
  return (
    <>
      <Stack.Screen options={{ title: t("trail.outing.editTitle") }} />
      <OutingForm
        initial={initial}
        state={view.state}
        submitLabel={t("trail.outing.save")}
        onSubmit={async (draft) => {
          await update({ tripId, outingId: existing._id, input: outingInputOf(draft), locale });
          router.back();
        }}
      />
    </>
  );
}

/** The stage asked for, else the segment's first stage not walked, else the best next one for the group. */
function initialStage(view: TrailView, stageId: string | undefined, segment: string | undefined): RouteStage | null {
  const { stages, status, state } = view;
  const free = (stage: RouteStage) => status.get(stage.id) !== "done";
  const asked = findStage(stages, stageId);
  if (asked) return asked;
  if (segment) {
    const mine = stages.filter((stage) => stage.n === Number(segment));
    if (mine.length) return mine.find(free) ?? mine[0];
  }
  const month = Number(state.today.slice(5, 7));
  for (const suggestion of suggestSegments(state.pack, view.groupProgress, month, { youngestKid: youngestAge(state), limit: 10 })) {
    const stage = stages.find((candidate) => candidate.n === suggestion.n && free(candidate));
    if (stage) return stage;
  }
  return stages.find(free) ?? stages[0] ?? null;
}
