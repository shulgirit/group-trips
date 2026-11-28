import { api } from "@together/backend/api";
import { inSeason, nextStage, type RouteStage, segmentOf, segmentStages, stageMidKm, stageMinutes } from "@together/shared/route/index";
import { trailColors as k } from "@together/shared/tokens";
import { useMutation } from "convex/react";
import { type Href, router } from "expo-router";
import { Camera, ChevronDown, ChevronUp, Droplets, Footprints, Minus, SquareParking, Plus } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon } from "@/components/ui/Icon";
import { Sheet } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import { photoLimitText } from "@/lib/photoUpload";
import { useTrip } from "@/lib/trip";
import { BigButton, KCard, Pill } from "./kid";
import { pickTrailPhotos } from "./photos";
import { SegmentBody } from "./SegmentSheet";
import { formatKm, useTrailText, useTrailView } from "./useTrail";

/**
 * One kid-sized stage (tap on the map): length, time with kids, youngest age, water, how cars reach its ends, its
 * status, and a big "plan an outing" button. Organizers can move its end point (the trip's split points). The whole
 * segment (facts, history, marking progress) opens below.
 */
export function StageSheet({ stageId, onClose }: { stageId: string | null; onClose: () => void }) {
  const text = useTrailText();
  const view = useTrailView();
  const stage = stageId ? view?.stages.find((candidate) => candidate.id === stageId) : null;
  return (
    <Sheet open={Boolean(stage)} onClose={onClose} title={stage && view ? `${text.t("trail.stage.code", { code: text.code(stage) })} · ${text.stageTitle(stage, view.stages)}` : ""}>
      {stage ? <StageBody stage={stage} onClose={onClose} /> : null}
    </Sheet>
  );
}

function StageBody({ stage, onClose }: { stage: RouteStage; onClose: () => void }) {
  const { id: tripId } = useTrip();
  const text = useTrailText();
  const { t } = text;
  const view = useTrailView();
  const setNote = useMutation(api.trail.setSegmentNote);
  const [segmentOpen, setSegmentOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  if (!view) return null;
  const { state } = view;
  const segment = segmentOf(state.pack, stage.n);
  if (!segment) return null;
  const status = view.status.get(stage.id) ?? "free";
  const plan = view.plans.get(stage.id);
  const month = Number(state.today.slice(5, 7));
  const water = stage.water || segment.water === "yes";
  const siblings = view.stages.filter((candidate) => candidate.n === stage.n);
  const after = nextStage(view.stages, stage);
  const lastInSegment = stage.i === siblings.length;
  const note = state.notes.find((row) => row.segment === stage.n);
  const custom = siblings.some((candidate) => candidate.custom);

  const run = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key);
    setError("");
    try {
      await work();
    } catch (err) {
      setError(photoLimitText(t, err) ?? t("layout.failed"));
    } finally {
      setBusy(null);
    }
  };

  /** Moves the cut between this stage and the next one (same segment) by `delta` km. */
  const moveEnd = (delta: number) => {
    const next = siblings[stage.i];
    if (!next) return;
    const cuts = siblings.slice(0, -1).map((candidate) => candidate.toKm);
    const moved = Math.round(Math.max(stage.fromKm + 1, Math.min(next.toKm - 1, stage.toKm + delta)) * 10) / 10;
    cuts[stage.i - 1] = moved;
    void run("move", () => setNote({ tripId, segment: stage.n, notes: note?.notes ?? "", splits: cuts }));
  };

  const accessLabel = (kind: RouteStage["startAccess"]) => t(`trail.stage.access.${kind}`);
  const bothParking = stage.startAccess === "parking" && stage.endAccess === "parking";

  return (
    <>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        <Pill tone="green" label={text.km(stage.km)} icon={Footprints} />
        <Pill tone="green" label={`${t(`trail.effort.${segment.effort}`)} · ${text.age(stage)}`} />
        <Pill label={text.duration(stageMinutes(stage.km, segment.effort))} />
        {water ? <Pill tone="blue" label={t("trail.stage.water")} icon={Droplets} /> : null}
        {!inSeason(segment, month) ? <Pill tone="orange" label={t("trail.wizard.outOfSeason")} /> : null}
      </View>

      <KCard>
        {bothParking ? (
          <Row icon={SquareParking} label={t("trail.stage.parkingBoth")} />
        ) : (
          <>
            <Row icon={SquareParking} label={t("trail.stage.accessStart", { kind: accessLabel(stage.startAccess) })} />
            <Row icon={SquareParking} label={t("trail.stage.accessEnd", { kind: accessLabel(stage.endAccess) })} />
            {stage.startAccess === "approx" || stage.endAccess === "approx" ? (
              <Text variant="small" color={k.ahead700}>
                {t("trail.stage.approxHint")}
              </Text>
            ) : null}
          </>
        )}
        {segment.flags.length > 0 ? (
          <Text variant="small" color={k.ahead700}>
            {segment.flags.map((flag) => t(`trail.flag.${flag}`)).join(" · ")}
          </Text>
        ) : null}
      </KCard>

      {status === "done" ? (
        <View style={[styles.status, { backgroundColor: k.walked100 }]}>
          <Text weight="semibold" color={k.walked700}>
            {t("trail.stage.status.done")}
          </Text>
        </View>
      ) : plan ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            onClose();
            router.push(`/t/${tripId}/outing/${plan.id}` as Href);
          }}
          style={[styles.status, { backgroundColor: k.planned100 }]}
        >
          <Text weight="semibold" color={k.planned700}>
            {t("trail.stage.status.planned")}
            {plan.day ? ` · ${text.shortDay(plan.day)}` : ""}
          </Text>
        </Pressable>
      ) : null}

      {state.can.plan && status !== "done" ? (
        <BigButton
          label={t("trail.stage.plan")}
          icon={Footprints}
          onPress={() => {
            onClose();
            router.push(`/t/${tripId}/outing/new?stage=${stage.id}` as Href);
          }}
        />
      ) : null}
      <BigButton
        tone="orange"
        label={busy === "photos" ? t("trail.photos.uploading") : t("trail.segment.addPhotos")}
        icon={Camera}
        busy={busy === "photos"}
        onPress={() => void run("photos", () => pickTrailPhotos({ tripId, pack: state.pack, segment: stage.n, km: stageMidKm(stage) }))}
      />

      {state.can.manage && !lastInSegment && after ? (
        <KCard>
          <Text weight="semibold">{t("trail.stage.moveEnd")}</Text>
          <Text variant="small" color={k.muted}>
            {t("trail.stage.moveHint")}
          </Text>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Step icon={Minus} label={t("trail.stage.earlier", { km: "0.5" })} disabled={busy !== null || stage.km <= 1.5} onPress={() => moveEnd(-0.5)} />
            <Step icon={Plus} label={t("trail.stage.later", { km: "0.5" })} disabled={busy !== null || (siblings[stage.i]?.km ?? 0) <= 1.5} onPress={() => moveEnd(0.5)} />
          </View>
          {custom ? (
            <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void run("reset", () => setNote({ tripId, segment: stage.n, notes: note?.notes ?? "", splits: [] }))} style={{ minHeight: 44, justifyContent: "center" }}>
              <Text variant="small" weight="medium" color={k.planned700}>
                {t("trail.stage.resetSplits")}
              </Text>
            </Pressable>
          ) : null}
        </KCard>
      ) : custom ? (
        <Text variant="caption" color={k.muted}>
          {t("trail.stage.custom")}
        </Text>
      ) : null}

      {error ? (
        <Text variant="small" color={k.ahead700}>
          {error}
        </Text>
      ) : null}

      {/* The whole segment: facts, seasons, history, marking progress */}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: segmentOpen }} onPress={() => setSegmentOpen((open) => !open)} style={styles.segmentToggle}>
        <Text weight="semibold" style={{ flex: 1 }}>
          {t("trail.stage.segmentSummary", { n: stage.n, name: text.name(stage.n), km: formatKm(segment.km), count: segmentStages(state.pack, stage.n, note?.splits).length })}
        </Text>
        <Icon icon={segmentOpen ? ChevronUp : ChevronDown} size={20} color={k.muted} />
      </Pressable>
      {segmentOpen ? <SegmentBody n={stage.n} familyId={null} onClose={onClose} /> : null}
    </>
  );
}

function Row({ icon, label }: { icon: typeof Plus; label: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Icon icon={icon} size={18} color={k.ink} />
      <Text style={{ flex: 1 }}>{label}</Text>
    </View>
  );
}

function Step({ icon, label, disabled, onPress }: { icon: typeof Plus; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.step, disabled && { opacity: 0.4 }]}>
      <Icon icon={icon} size={16} color={k.ink} />
      <Text variant="small" weight="medium">
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  status: { minHeight: 48, borderRadius: 16, paddingHorizontal: 16, justifyContent: "center" },
  segmentToggle: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 52, paddingHorizontal: 16, borderRadius: 16, backgroundColor: k.sand },
  step: { flex: 1, minHeight: 48, borderRadius: 14, backgroundColor: k.sand, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 8 },
});
