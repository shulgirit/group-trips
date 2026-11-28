import { inSeason, regionName, type RouteStage, segmentOf, stageMinAge } from "@together/shared/route/index";
import { colors, trailColors as k } from "@together/shared/tokens";
import { type Href, router, Stack } from "expo-router";
import { Check, ChevronRight } from "lucide-react-native";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, SectionList, StyleSheet, View } from "react-native";
import { STATUS_TONE, StageCode } from "@/components/trail/kid";
import { formatKm, type TrailView, useTrailText, useTrailView, youngestAge } from "@/components/trail/useTrail";
import { Icon } from "@/components/ui/Icon";
import { Sheet } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import { useTrip } from "@/lib/trip";

/**
 * Choose a kid-sized stage: filters (youngest walker's age — from the roster when known —, good this season, region,
 * water on the way), stages grouped by segment with their status. Tap → the outing wizard on that stage.
 */
export default function StagesScreen() {
  const view = useTrailView();
  const { t } = useTrailText();
  if (view === undefined) return <ActivityIndicator color={colors.ink500} style={{ marginTop: 60 }} />;
  if (view === null) return null;
  return (
    <>
      <Stack.Screen options={{ title: t("trail.stages.title"), headerStyle: { backgroundColor: k.cream }, contentStyle: { backgroundColor: k.cream } }} />
      <StagesList view={view} />
    </>
  );
}

const AGES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14];

function StagesList({ view }: { view: TrailView }) {
  const { id: tripId } = useTrip();
  const text = useTrailText();
  const { t } = text;
  const { state, stages, status, plans } = view;
  const [age, setAge] = useState<number | null>(() => youngestAge(state));
  const [season, setSeason] = useState(true);
  const [region, setRegion] = useState<string | null>(null);
  const [water, setWater] = useState(false);
  const [sheet, setSheet] = useState<"age" | "region" | null>(null);
  const month = Number(state.today.slice(5, 7));

  const sections = useMemo(() => {
    const bySegment = new Map<number, RouteStage[]>();
    for (const stage of stages) bySegment.set(stage.n, [...(bySegment.get(stage.n) ?? []), stage]);
    const out: { n: number; all: number; data: RouteStage[] }[] = [];
    for (const [n, list] of bySegment) {
      const segment = segmentOf(state.pack, n);
      if (!segment) continue;
      if (region && segment.region !== region) continue;
      if (season && !inSeason(segment, month)) continue;
      if (age !== null && stageMinAge(segment) > age) continue;
      const data = water ? list.filter((stage) => stage.water || segment.water === "yes") : list;
      if (data.length) out.push({ n, all: list.length, data });
    }
    return out;
  }, [stages, state.pack, region, season, month, age, water]);

  return (
    <>
      <SectionList
        sections={sections}
        keyExtractor={(stage) => stage.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 48, gap: 10 }}
        style={{ backgroundColor: k.cream }}
        initialNumToRender={14}
        ListHeaderComponent={
          <View style={{ gap: 14, paddingTop: 8, paddingBottom: 4 }}>
            <Text color={k.muted} style={{ fontSize: 15, lineHeight: 22 }}>
              {t("trail.stages.intro")}
            </Text>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              <Filter label={age === null ? t("trail.stages.anyAge") : t("trail.stages.youngest", { age })} active={age !== null} onPress={() => setSheet("age")} />
              <Filter label={t("trail.stages.inSeason")} active={season} onPress={() => setSeason((on) => !on)} />
              <Filter label={region ? regionName(state.pack, region, text.locale) : t("trail.stages.region")} active={Boolean(region)} onPress={() => setSheet("region")} />
              <Filter label={t("trail.stages.water")} active={water} onPress={() => setWater((on) => !on)} />
            </View>
          </View>
        }
        ListEmptyComponent={
          <Text color={k.muted} style={{ paddingVertical: 24 }}>
            {t("trail.stages.empty")}
          </Text>
        }
        renderSectionHeader={({ section }) => {
          const segment = segmentOf(state.pack, section.n)!;
          return (
            <Text variant="small" weight="semibold" color={k.muted} style={{ marginTop: 14 }}>
              {t("trail.stage.segmentSummary", { n: section.n, name: text.name(section.n), km: formatKm(segment.km), count: section.all })}
            </Text>
          );
        }}
        renderItem={({ item: stage }) => {
          const value = status.get(stage.id) ?? "free";
          const plan = plans.get(stage.id);
          const segment = segmentOf(state.pack, stage.n)!;
          const extra = [stage.water || segment.water === "yes" ? t("trail.stage.water") : "", text.age(stage)].filter(Boolean).join(" · ");
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`/t/${tripId}/outing/new?stage=${stage.id}&from=list` as Href)}
              style={({ pressed }) => [
                styles.card,
                value === "done" ? { borderWidth: 2, borderColor: k.walked } : value === "planned" ? { borderWidth: 2, borderColor: k.planned, borderStyle: "dashed" } : { borderWidth: 1, borderColor: k.line },
                pressed && { opacity: 0.85 },
              ]}
            >
              <StageCode label={text.code(stage)} status={value} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text weight="semibold" color={k.ink} style={{ fontSize: 17, lineHeight: 22 }} numberOfLines={2}>
                  {text.stageTitle(stage, stages)}
                </Text>
                <Text variant="small" color={k.muted}>
                  {text.stageFacts(stage)}
                </Text>
                {extra ? (
                  <Text variant="caption" color={k.muted}>
                    {extra}
                  </Text>
                ) : null}
              </View>
              {value === "done" ? (
                <View style={[styles.chip, { backgroundColor: k.walked }]}>
                  <Text variant="small" weight="semibold" color="#ffffff">
                    {t("trail.stage.status.done")}
                  </Text>
                </View>
              ) : value === "planned" ? (
                <View style={[styles.chip, { backgroundColor: STATUS_TONE.planned.bg }]}>
                  <Text variant="small" weight="semibold" color={k.planned700}>
                    {plan?.day ? text.shortDay(plan.day) : t("trail.stage.status.planned")}
                  </Text>
                </View>
              ) : (
                <Icon icon={ChevronRight} size={22} color={k.ahead700} flip />
              )}
            </Pressable>
          );
        }}
      />

      <Sheet open={sheet === "age"} onClose={() => setSheet(null)} title={t("trail.stages.pickAge")}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          <Option label={t("trail.stages.anyAge")} active={age === null} onPress={() => (setAge(null), setSheet(null))} />
          {AGES.map((value) => (
            <Option key={value} label={String(value)} active={age === value} onPress={() => (setAge(value), setSheet(null))} />
          ))}
        </View>
      </Sheet>
      <Sheet open={sheet === "region"} onClose={() => setSheet(null)} title={t("trail.stages.region")}>
        <View style={{ gap: 8 }}>
          <Option wide label={t("trail.stages.allRegions")} active={region === null} onPress={() => (setRegion(null), setSheet(null))} />
          {state.pack.regions.map((row) => (
            <Option key={row.key} wide label={regionName(state.pack, row.key, text.locale)} active={region === row.key} onPress={() => (setRegion(row.key), setSheet(null))} />
          ))}
        </View>
      </Sheet>
    </>
  );
}

function Filter({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.filter, active ? { backgroundColor: k.ink, borderColor: k.ink } : { backgroundColor: "#ffffff", borderColor: k.line }]}>
      <Text variant="small" weight="medium" color={active ? "#ffffff" : k.ink}>
        {label}
      </Text>
    </Pressable>
  );
}

function Option({ label, active, onPress, wide = false }: { label: string; active: boolean; onPress: () => void; wide?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.option, wide ? { alignSelf: "stretch", justifyContent: "space-between" } : { minWidth: 64, justifyContent: "center" }, active ? { borderColor: k.ahead, borderWidth: 2, backgroundColor: k.ahead100 } : { borderColor: k.line, borderWidth: 1 }]}
    >
      <Text weight={active ? "semibold" : "medium"} color={k.ink} style={{ fontSize: 17 }}>
        {label}
      </Text>
      {wide && active ? <Icon icon={Check} size={18} color={k.ahead700} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: "#ffffff", borderRadius: 22, padding: 14, flexDirection: "row", gap: 12, alignItems: "center" },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  filter: { minHeight: 44, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, justifyContent: "center" },
  option: { minHeight: 52, paddingHorizontal: 16, borderRadius: 16, backgroundColor: "#ffffff", flexDirection: "row", alignItems: "center", gap: 8 },
});
