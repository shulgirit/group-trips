import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { partsOf, segmentOf } from "@together/shared/route/index";
import { colors } from "@together/shared/tokens";
import { useMutation, useQuery } from "convex/react";
import { type Href, router, Stack, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { type OutingDraft, OutingForm, outingInputOf } from "@/components/trail/OutingForm";
import { useTrailState } from "@/components/trail/useTrail";
import { useLocale, useT } from "@/lib/i18n";
import { useTrip } from "@/lib/trip";

/** Plan an outing (modal), or edit one (?id=). ?segment= (and ?from=&to=) start it on a segment / part. */
export default function NewOuting() {
  const t = useT();
  const { locale } = useLocale();
  const { id: tripId } = useTrip();
  const params = useLocalSearchParams<{ id?: string; segment?: string; from?: string; to?: string }>();
  const state = useTrailState();
  const existing = useQuery(api.trail.outing, params.id ? { tripId, outingId: params.id } : "skip");
  const create = useMutation(api.trail.createOuting);
  const update = useMutation(api.trail.updateOuting);

  if (!state || (params.id && existing === undefined)) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.chart50 }}>
        <ActivityIndicator color={colors.ink500} />
      </View>
    );
  }

  let initial: OutingDraft;
  if (existing) {
    initial = {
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
  } else {
    const segment = params.segment ? segmentOf(state.pack, Number(params.segment)) : null;
    const splits = segment ? state.notes.find((row) => row.segment === segment.n)?.splits : undefined;
    const first = segment ? partsOf(segment, splits)[0] : null;
    const from = params.from !== undefined ? Number(params.from) : first?.[0];
    const to = params.to !== undefined ? Number(params.to) : first?.[1];
    initial = {
      title: "",
      parts: segment && from !== undefined && to !== undefined ? [{ segment: segment.n, fromKm: from, toKm: to }] : [],
      mode: "date",
      day: "",
      startTime: "08:00",
      candidates: [],
      // Everyone by default
      familyIds: state.families.map((family) => family.id),
      meetingPoint: "",
      notes: "",
      cars: [],
      points: [],
    };
  }

  return (
    <>
      <Stack.Screen options={{ title: t(existing ? "trail.outing.editTitle" : "trail.outing.newTitle") }} />
      <OutingForm
        initial={initial}
        state={state}
        submitLabel={t(existing ? "trail.outing.save" : "trail.outing.create")}
        onSubmit={async (draft) => {
          const input = outingInputOf(draft);
          if (existing) {
            await update({ tripId, outingId: existing._id, input, locale });
            router.back();
          } else {
            const outingId: Id<"trailOutings"> = await create({ tripId, input, locale });
            router.back();
            router.push(`/t/${tripId}/outing/${outingId}` as Href);
          }
        }}
      />
    </>
  );
}
