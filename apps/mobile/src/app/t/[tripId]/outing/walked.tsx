import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { computeProgress, earnedBadges, stageMidKm } from "@together/shared/route/index";
import { colors, trailColors as k } from "@together/shared/tokens";
import { useMutation, useQuery } from "convex/react";
import { type Href, router, Stack, useLocalSearchParams } from "expo-router";
import { Camera } from "lucide-react-native";
import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BigButton, KCard } from "@/components/trail/kid";
import { PhotoGrid } from "@/components/trail/PhotoGrid";
import { pickTrailPhotos } from "@/components/trail/photos";
import { badgeTitle } from "@/components/trail/TrailProgressBlock";
import { formatKm, outingStage, peopleOf, useTrailText, useTrailView, walkRows } from "@/components/trail/useTrail";
import { Text } from "@/components/ui/Text";
import { useTripLayout } from "@/lib/layout";
import { photoLimitText } from "@/lib/photoUpload";
import { useTrip } from "@/lib/trip";

/**
 * "We walked it!" — after an outing is marked done: a stamp for the stage, the km it added and the group's total, a
 * new stamp if one was earned; one big button to add today's photos (several at once; each lands on the map by its
 * GPS, else the stage's middle); and "who walked today?" so every kid collects their own km.
 */
export default function WalkedScreen() {
  const { id: outingId } = useLocalSearchParams<{ id: string }>();
  const { id: tripId } = useTrip();
  const text = useTrailText();
  const { t } = text;
  const view = useTrailView();
  const layout = useTripLayout();
  const outing = useQuery(api.trail.outing, { tripId, outingId: String(outingId) });
  const photos = useQuery(api.trail.photos, outing ? { tripId, outingId: outing._id, limit: 60 } : "skip");
  const setWalkers = useMutation(api.trail.setWalkers);
  const [upload, setUpload] = useState<{ done: number; count: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [walkers, setLocalWalkers] = useState<string[] | null>(null);

  const newBadge = useMemo(() => {
    if (!view || !outing) return null;
    const { state, stages } = view;
    const rows = walkRows(state);
    const without = rows.filter((_, index) => state.walks[index].outingId !== outing._id);
    const before = new Set(earnedBadges(state.pack, computeProgress(state.pack, without), stages).map((badge) => badge.id));
    const after = earnedBadges(state.pack, computeProgress(state.pack, rows), stages);
    return after.filter((badge) => !before.has(badge.id)).pop() ?? null;
  }, [view, outing]);

  if (outing === undefined || view === undefined) return <ActivityIndicator color={colors.ink500} style={{ marginTop: 60 }} />;
  if (!outing || !view) return null;
  const { state, stages, groupProgress } = view;
  const stage = outingStage(stages, outing);
  const km = outing.parts.reduce((sum, part) => sum + (part.toKm - part.fromKm), 0);
  const people = peopleOf(state, outing.familyIds.length ? outing.familyIds : undefined);
  const chosen = new Set(walkers ?? outing.walkers ?? people.map((person) => person.id));
  const canEdit = state.can.mark;

  async function addPhotos() {
    setBusy(true);
    setError("");
    try {
      const segment = stage?.n ?? outing!.parts[0].segment;
      const at = stage ? stageMidKm(stage) : Math.round(((outing!.parts[0].fromKm + outing!.parts[0].toKm) / 2) * 10) / 10;
      await pickTrailPhotos({ tripId, pack: state.pack, segment, km: at, outingId: outing!._id as Id<"trailOutings">, onProgress: (done, count) => setUpload({ done, count }) });
    } catch (err) {
      setError(photoLimitText(t, err) ?? t("trail.photos.failed"));
    } finally {
      setBusy(false);
      setUpload(null);
    }
  }

  function toggle(id: string) {
    if (!canEdit) return;
    const next = chosen.has(id) ? [...chosen].filter((person) => person !== id) : [...chosen, id];
    setLocalWalkers(next);
    void setWalkers({ tripId, outingId: outing!._id, people: next }).catch(() => setError(t("layout.failed")));
  }

  function toMap() {
    const tab = layout?.tabs.find((candidate) => candidate.screen.blocks.some((block) => block.type === "trailMap"));
    if (tab) router.navigate(`/t/${tripId}${tab.route === "index" ? "" : `/${tab.route}`}` as Href);
    else router.back();
  }

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: k.cream }}>
      <Stack.Screen options={{ title: "", headerStyle: { backgroundColor: k.cream } }} />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.hero}>
          <View style={styles.stamp}>
            <Text weight="semibold" color={k.ink} style={{ fontSize: 22, lineHeight: 26 }}>
              {stage ? text.code(stage) : "✓"}
            </Text>
            <Text weight="semibold" color={k.ink} style={{ fontSize: 12, lineHeight: 15 }}>
              {t("trail.walked.stamp")}
            </Text>
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text weight="semibold" color="#ffffff" style={{ fontSize: 26, lineHeight: 32 }}>
              {t("trail.walked.title")}
            </Text>
            <Text color="#ffffff" style={{ fontSize: 16 }}>
              {t("trail.walked.added", { km: formatKm(km), total: formatKm(groupProgress.doneKm) })}
            </Text>
            {newBadge ? (
              <Text color="#ffffff" style={{ fontSize: 14, opacity: 0.92 }}>
                {t("trail.walked.newBadge", { badge: badgeTitle(t, state.pack, text.locale, newBadge) })}
              </Text>
            ) : null}
          </View>
        </View>

        <BigButton
          tone="orange"
          dashed
          height={72}
          icon={Camera}
          label={upload ? t("trail.walked.uploading", { done: upload.done, count: upload.count }) : t("trail.walked.addPhotos")}
          busy={busy && !upload}
          disabled={busy}
          onPress={() => void addPhotos()}
        />
        <Text variant="small" color={k.muted} style={{ marginTop: -8 }}>
          {t("trail.walked.photosHint")}
        </Text>
        {photos && photos.length > 0 ? <PhotoGrid photos={photos} /> : null}

        {people.length > 0 && (
          <KCard>
            <Text weight="semibold" color={k.ink} style={{ fontSize: 16 }}>
              {t("trail.walked.who")}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {people.map((person) => {
                const on = chosen.has(person.id);
                return (
                  <Pressable
                    key={person.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on, disabled: !canEdit }}
                    disabled={!canEdit}
                    onPress={() => toggle(person.id)}
                    style={[styles.person, on ? { backgroundColor: k.walked, borderColor: k.walked } : { backgroundColor: "#ffffff", borderColor: k.line }]}
                  >
                    <Text variant="small" weight="medium" color={on ? "#ffffff" : k.muted}>
                      {person.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text variant="small" color={k.muted}>
              {t("trail.walked.whoHint")}
            </Text>
          </KCard>
        )}

        {error ? (
          <Text variant="small" color={k.ahead700}>
            {error}
          </Text>
        ) : null}
      </ScrollView>
      <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
        <BigButton label={t("trail.walked.toMap")} onPress={toMap} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24, gap: 14 },
  hero: { backgroundColor: k.walked, borderRadius: 28, padding: 20, flexDirection: "row", gap: 16, alignItems: "center" },
  stamp: { width: 84, height: 84, borderRadius: 42, backgroundColor: k.sun, alignItems: "center", justifyContent: "center", borderWidth: 4, borderStyle: "dashed", borderColor: "#ffffff" },
  person: { minHeight: 44, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, justifyContent: "center" },
});
