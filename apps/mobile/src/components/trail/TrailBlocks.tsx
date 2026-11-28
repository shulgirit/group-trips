import { api } from "@together/backend/api";
import type { BlockConfig } from "@together/shared/layout/client";
import { segmentOf } from "@together/shared/route/index";
import { colors, radius } from "@together/shared/tokens";
import { useQuery } from "convex/react";
import { type Href, router } from "expo-router";
import { CalendarDays, Camera, ChevronRight, Footprints, Plus, Vote } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { type BlockProps, BlockTitle, useLabel } from "@/components/blocks/shared";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { photoLimitText } from "@/lib/photoUpload";
import { useTrip } from "@/lib/trip";
import { PhotoGrid } from "./PhotoGrid";
import { pickTrailPhotos } from "./photos";
import { daysUntil, formatKm, nextOuting, type OutingSummary, type TrailState, useTrailState, useTrailText } from "./useTrail";

/** The next outing: date (or "not decided"), route, families; a plan button when there's none. */
export function TrailNextBlock({ config }: BlockProps<BlockConfig<"trailNext">>) {
  const label = useLabel();
  const state = useTrailState();
  const text = useTrailText();
  const { id } = useTrip();
  if (!state) return null;
  const next = nextOuting(state);
  return (
    <View style={{ gap: 10 }}>
      <BlockTitle title={label(config.title)} />
      {next ? (
        <OutingCard outing={next} state={state} highlight />
      ) : (
        <View style={styles.card}>
          <Text color={colors.ink500}>{text.t("trail.next.none")}</Text>
          {state.can.plan && <Button label={text.t("trail.next.plan")} icon={Plus} onPress={() => router.push(`/t/${id}/stages` as Href)} />}
        </View>
      )}
    </View>
  );
}

/** Latest photos (grid) with an add button. */
export function TrailPhotosBlock({ config }: BlockProps<BlockConfig<"trailPhotos">>) {
  const label = useLabel();
  const text = useTrailText();
  const { id: tripId } = useTrip();
  const state = useTrailState();
  const photos = useQuery(api.trail.photos, state ? { tripId, limit: config.limit ?? 9 } : "skip");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!state) return null;
  // New photos go to the next / latest outing's first segment, else segment 1
  const latest = nextOuting(state) ?? [...state.outings].filter((outing) => outing.status === "done").sort((a, b) => (b.day ?? "").localeCompare(a.day ?? ""))[0];
  const segment = latest?.parts[0]?.segment ?? 1;
  const pack = state.pack;

  async function add() {
    setBusy(true);
    setError("");
    try {
      await pickTrailPhotos({ tripId, pack, segment, outingId: latest?.id });
    } catch (err) {
      setError(photoLimitText(text.t, err) ?? text.t("trail.photos.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 10 }}>
      <BlockTitle
        title={label(config.title) || text.t("trail.photos.title")}
        trailing={
          <Pressable accessibilityRole="button" accessibilityLabel={text.t("trail.photos.add")} onPress={() => void add()} hitSlop={10} disabled={busy} style={styles.addPhoto}>
            {busy ? <ActivityIndicator size="small" color={colors.route700} /> : <Icon icon={Camera} size={16} color={colors.route700} />}
            <Text variant="small" weight="medium" color={colors.route700}>
              {busy ? text.t("trail.photos.uploading") : text.t("trail.photos.add")}
            </Text>
          </Pressable>
        }
      />
      {photos === undefined ? (
        <ActivityIndicator color={colors.ink500} />
      ) : photos.length === 0 ? (
        <Text variant="small" color={colors.ink500}>
          {text.t("trail.photos.empty")}
        </Text>
      ) : (
        <PhotoGrid photos={photos} />
      )}
      {error ? (
        <Text variant="small" color={colors.terra600}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** Every outing: coming up (dated), date not decided (with a poll), done. Adults plan new ones. */
export function TrailOutingsBlock({ config }: BlockProps<BlockConfig<"trailOutings">>) {
  const label = useLabel();
  const text = useTrailText();
  const { id } = useTrip();
  const state = useTrailState();
  if (state === undefined) return <ActivityIndicator color={colors.ink500} />;
  if (!state) return null;
  const planned = state.outings.filter((outing) => outing.status === "planned");
  const upcoming = planned.filter((outing) => outing.day).sort((a, b) => a.day!.localeCompare(b.day!));
  const undecided = planned.filter((outing) => !outing.day);
  const done = state.outings.filter((outing) => outing.status === "done").sort((a, b) => (b.day ?? "").localeCompare(a.day ?? ""));
  const section = (title: string, rows: OutingSummary[]) =>
    rows.length ? (
      <View style={{ gap: 8 }}>
        <Text variant="small" weight="semibold" color={colors.ink500}>
          {title}
        </Text>
        {rows.map((outing) => (
          <OutingCard key={outing.id} outing={outing} state={state} />
        ))}
      </View>
    ) : null;
  return (
    <View style={{ gap: 16 }}>
      {label(config.title) ? <BlockTitle title={label(config.title)} /> : null}
      {state.can.plan && <Button label={text.t("trail.outings.plan")} icon={Plus} onPress={() => router.push(`/t/${id}/stages` as Href)} />}
      {state.outings.length === 0 ? (
        <Text color={colors.ink500}>{text.t("trail.outings.empty")}</Text>
      ) : (
        <>
          {section(text.t("trail.outings.upcoming"), upcoming)}
          {section(text.t("trail.outings.undecided"), undecided)}
          {section(text.t("trail.outings.done"), done)}
        </>
      )}
    </View>
  );
}

/** One outing as a card (tap → its page). */
export function OutingCard({ outing, state, highlight = false }: { outing: OutingSummary; state: TrailState; highlight?: boolean }) {
  const text = useTrailText();
  const { t } = text;
  const { id } = useTrip();
  const km = outing.parts.reduce((sum, part) => sum + (part.toKm - part.fromKm), 0);
  const days = outing.day ? daysUntil(outing.day, state.today) : null;
  const when = !outing.day
    ? t("trail.outings.undecided")
    : outing.status === "planned" && days !== null && days >= 0 && days <= 30
      ? days === 0
        ? t("trail.next.today")
        : days === 1
          ? t("trail.next.tomorrow")
          : t("trail.next.inDays", { count: days })
      : text.day(outing.day);
  const done = outing.status === "done";
  const families = outing.familyIds.length;
  const flags = new Set(outing.parts.flatMap((part) => segmentOf(state.pack, part.segment)?.flags ?? []));
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/t/${id}/outing/${outing.id}` as Href)}
      style={({ pressed }) => [styles.card, highlight && styles.highlight, done && { opacity: 0.85 }, pressed && { opacity: 0.9 }]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={[styles.chip, done ? { backgroundColor: colors.route100 } : !outing.day ? { backgroundColor: colors.brass100 } : null]}>
          <Icon icon={done ? Footprints : outing.hasPoll && !outing.day ? Vote : CalendarDays} size={13} color={done ? colors.route700 : colors.brass700} />
          <Text variant="caption" weight="semibold" color={done ? colors.route700 : colors.brass700}>
            {done ? `${t("trail.outings.done")} · ${outing.day ? text.day(outing.day) : ""}` : when}
            {!done && outing.startTime ? ` · ${outing.startTime}` : ""}
          </Text>
        </View>
        <View style={{ flex: 1 }} />
        <Icon icon={ChevronRight} size={18} color={colors.ink400} flip />
      </View>
      <Text variant="headline" weight="semibold" numberOfLines={2}>
        {text.outingTitle(outing)}
      </Text>
      {outing.parts.map((part, index) => (
        <Text key={`${part.segment}-${index}`} variant="small" color={colors.ink700}>
          {text.part(part)}
        </Text>
      ))}
      <Text variant="caption" color={colors.ink500}>
        {t("trail.outings.totalKm", { km: formatKm(km) })}
        {families ? ` · ${t("trail.outings.families", { count: families })}` : ""}
        {!outing.day && outing.hasPoll ? ` · ${t("trail.outings.votes")}` : ""}
      </Text>
      {!done && flags.size > 0 && (
        <Text variant="caption" color={colors.terra600} numberOfLines={2}>
          {[...flags].map((flag) => t(`trail.flag.${flag}`)).join(" · ")}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200, padding: 16, gap: 6 },
  highlight: { borderColor: colors.brass300, borderWidth: 1.5 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.chip, backgroundColor: colors.brass100 },
  addPhoto: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32 },
});
