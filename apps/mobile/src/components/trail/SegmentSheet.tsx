import { api } from "@together/backend/api";
import { inSeason, partsOf, regionName, seasonsOf, segmentOf } from "@together/shared/route/index";
import { colors, radius } from "@together/shared/tokens";
import { useMutation, useQuery } from "convex/react";
import { type Href, router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { AlertTriangle, Baby, Camera, CheckCircle2, Droplets, ExternalLink, Footprints, Info, Mountain, Trash2 } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ProgressBar } from "@/components/blocks/progress";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { ChipRow } from "@/components/ui/ChipRow";
import { Icon } from "@/components/ui/Icon";
import { Sheet } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import { photoLimitText } from "@/lib/photoUpload";
import { useTrip } from "@/lib/trip";
import { PhotoGrid } from "./PhotoGrid";
import { pickTrailPhotos } from "./photos";
import { formatKm, useTrailText, useTrailView } from "./useTrail";

/**
 * One segment: facts, kid flags, seasons (with an out-of-season warning), km walked, organizer notes, history,
 * photos and the actions (plan an outing, mark done — whole or a part, for the group or just our family — add photos).
 */
export function SegmentSheet({ n, familyId, onClose }: { n: number | null; familyId: string | null; onClose: () => void }) {
  const text = useTrailText();
  const segment = n && text.pack ? segmentOf(text.pack, n) : null;
  return (
    <Sheet open={Boolean(segment)} onClose={onClose} title={segment ? `${text.t("trail.segmentN", { n: segment.n })} · ${text.name(segment.n)}` : ""}>
      {segment ? <SegmentBody n={segment.n} familyId={familyId} onClose={onClose} /> : null}
    </Sheet>
  );
}

export function SegmentBody({ n, familyId, onClose }: { n: number; familyId: string | null; onClose: () => void }) {
  const { id: tripId, me } = useTrip();
  const text = useTrailText();
  const { t } = text;
  const view = useTrailView(familyId);
  const photos = useQuery(api.trail.photos, { tripId, segment: n, limit: 30 });
  const markWalk = useMutation(api.trail.markWalk);
  const removeWalk = useMutation(api.trail.removeWalk);
  const [marking, setMarking] = useState(false);
  const [range, setRange] = useState<[number, number] | null>(null);
  const [scope, setScope] = useState<"group" | "family">("group");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const segment = view ? segmentOf(view.state.pack, n) : null;
  const note = view?.state.notes.find((row) => row.segment === n);
  const parts = useMemo(() => (segment ? partsOf(segment, note?.splits) : []), [segment, note?.splits]);
  if (!view || !segment) return null;
  const { state, progress } = view;
  const mine = progress.segments[n - 1];
  const month = Number(state.today.slice(5, 7));
  const seasonOk = inSeason(segment, month);
  const familyName = new Map(state.families.map((family) => [family.id as string, family.name]));
  const history = state.walks.filter((walk) => walk.segment === n).sort((a, b) => b.day.localeCompare(a.day));
  const plannedOutings = state.outings.filter((outing) => outing.status === "planned" && outing.parts.some((part) => part.segment === n));
  const seasons = seasonsOf(segment.months)
    .map((season) => t(`trail.season.${season}`))
    .join(", ");

  async function save() {
    if (!range) return;
    setBusy(true);
    setError("");
    try {
      await markWalk({ tripId, segment: n, fromKm: range[0], toKm: range[1], scope });
      setMarking(false);
      setRange(null);
    } catch {
      setError(t("layout.failed"));
    } finally {
      setBusy(false);
    }
  }

  async function addPhotos() {
    setBusy(true);
    setError("");
    try {
      await pickTrailPhotos({ tripId, pack: state.pack, segment: n });
    } catch (err) {
      setError(photoLimitText(t, err) ?? t("trail.photos.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {/* Facts */}
      <View style={styles.card}>
        <View style={styles.row}>
          <Icon icon={Footprints} size={18} color={colors.route700} />
          <Text weight="semibold" style={{ flex: 1 }}>
            {text.km(segment.km)} · {regionName(state.pack, segment.region, text.locale)}
          </Text>
        </View>
        {segment.family && (
          <View style={styles.badge}>
            <Icon icon={Baby} size={14} color={colors.route700} />
            <Text variant="caption" weight="semibold" color={colors.route700}>
              {t("trail.segment.family")}
            </Text>
          </View>
        )}
        <Fact icon={Mountain} label={t("trail.effort.label")} value={t(`trail.effort.${segment.effort}`)} />
        <Fact icon={Droplets} label={t("trail.water.label")} value={t(`trail.water.${segment.water}`)} />
        <View style={[styles.season, !seasonOk && styles.seasonOff]}>
          <Icon icon={seasonOk ? CheckCircle2 : AlertTriangle} size={16} color={seasonOk ? colors.route700 : colors.terra600} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="small" weight="medium" color={seasonOk ? colors.route700 : colors.terra600}>
              {seasonOk ? t("trail.segment.inSeason") : t("trail.segment.outOfSeason", { seasons })}
            </Text>
            <Text variant="caption" color={colors.ink500}>
              {t("trail.segment.seasons")}: {seasons}
            </Text>
          </View>
        </View>
      </View>

      {/* Walked */}
      <View style={styles.card}>
        <Text weight="semibold">{mine.complete ? t("trail.segment.complete") : mine.doneKm > 0 ? t("trail.segment.walked", { done: formatKm(mine.doneKm), total: formatKm(segment.km) }) : t("trail.segment.notStarted")}</Text>
        <ProgressBar percent={(mine.doneKm / segment.km) * 100} />
        {plannedOutings.map((outing) => (
          <Pressable
            key={outing.id}
            accessibilityRole="button"
            onPress={() => {
              onClose();
              router.push(`/t/${tripId}/outing/${outing.id}` as Href);
            }}
          >
            <Text variant="small" color={colors.brass700}>
              {t("trail.segment.planned")}: {text.outingTitle(outing)}
              {outing.day ? ` · ${text.day(outing.day)}` : ""}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Kid flags and practical notes */}
      {segment.flags.length > 0 || segment.facts.length > 0 ? (
        <View style={styles.card}>
          {segment.flags.length > 0 && (
            <>
              <Text weight="semibold">{t("trail.flag.title")}</Text>
              {segment.flags.map((flag) => (
                <View key={flag} style={styles.row}>
                  <Icon icon={AlertTriangle} size={16} color={colors.terra600} />
                  <Text variant="small" style={{ flex: 1 }}>
                    {t(`trail.flag.${flag}`)}
                  </Text>
                </View>
              ))}
            </>
          )}
          {segment.facts.map((fact) => (
            <View key={fact} style={styles.row}>
              <Icon icon={Info} size={16} color={colors.ink500} />
              <Text variant="small" color={colors.ink700} style={{ flex: 1 }}>
                {t(`trail.fact.${fact}`)}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {note?.notes ? (
        <View style={[styles.card, { backgroundColor: colors.brass100, borderColor: colors.brass300 }]}>
          <Text variant="small" weight="semibold" color={colors.brass700}>
            {t("trail.segment.notes")}
          </Text>
          <Text variant="small">{note.notes}</Text>
        </View>
      ) : null}

      {/* Actions */}
      <View style={{ gap: 10 }}>
        {state.can.plan && (
          <Button
            label={t("trail.segment.plan")}
            icon={Footprints}
            onPress={() => {
              onClose();
              router.push(`/t/${tripId}/outing/new?segment=${n}` as Href);
            }}
          />
        )}
        {state.can.mark && !marking && <Button tone="outline" label={t("trail.segment.markDone")} icon={CheckCircle2} onPress={() => setMarking(true)} />}
        {marking && (
          <View style={styles.card}>
            <Text variant="small" weight="medium">
              {t("trail.manual.range")}
            </Text>
            <ChipRow>
              <Chip label={t("trail.outing.whole")} active={range?.[0] === 0 && range?.[1] === segment.km} onPress={() => setRange([0, segment.km])} />
              {parts.length > 1 &&
                parts.map(([from, to]) => (
                  <Chip key={`${from}-${to}`} label={t("trail.kmRange", { from: formatKm(from), to: formatKm(to) })} active={range?.[0] === from && range?.[1] === to} onPress={() => setRange([from, to])} />
                ))}
            </ChipRow>
            <Text variant="small" weight="medium">
              {t("trail.manual.forWhom")}
            </Text>
            <ChipRow>
              <Chip label={t("trail.outing.done.group")} active={scope === "group"} onPress={() => setScope("group")} />
              {me.familyId ? <Chip label={t("trail.outing.done.family")} active={scope === "family"} onPress={() => setScope("family")} /> : null}
            </ChipRow>
            <Button label={t("trail.manual.save")} onPress={() => void save()} busy={busy} disabled={!range} />
          </View>
        )}
        <Button tone="soft" label={t("trail.segment.addPhotos")} icon={Camera} onPress={() => void addPhotos()} busy={busy && !marking} />
        {error ? (
          <Text variant="small" color={colors.terra600}>
            {error}
          </Text>
        ) : null}
      </View>

      {/* Photos */}
      {photos && photos.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text variant="headline" weight="semibold">
            {t("trail.segment.photos")}
          </Text>
          <PhotoGrid photos={photos} />
        </View>
      )}

      {/* History */}
      <View style={{ gap: 8 }}>
        <Text variant="headline" weight="semibold">
          {t("trail.segment.history")}
        </Text>
        {history.length === 0 ? (
          <Text variant="small" color={colors.ink500}>
            {t("trail.segment.noHistory")}
          </Text>
        ) : (
          history.map((walk) => (
            <View key={walk.id} style={[styles.card, styles.row]}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="small" weight="medium">
                  {t("trail.kmRange", { from: formatKm(walk.fromKm), to: formatKm(walk.toKm) })} · {text.day(walk.day)}
                </Text>
                <Text variant="caption" color={colors.ink500}>
                  {walk.scope === "family" ? `${t("trail.outing.done.family")} · ` : ""}
                  {walk.familyIds.map((id) => familyName.get(id) ?? "").filter(Boolean).join(", ") || walk.byName}
                </Text>
              </View>
              {(state.can.manage || (walk.mine && state.can.mark)) && (
                <Pressable accessibilityRole="button" accessibilityLabel={t("trail.outing.done.undo")} hitSlop={10} onPress={() => void removeWalk({ tripId, walkId: walk.id }).catch(() => undefined)}>
                  <Icon icon={Trash2} size={16} color={colors.ink400} />
                </Pressable>
              )}
            </View>
          ))
        )}
      </View>

      {state.pack.infoUrl ? (
        <Pressable accessibilityRole="link" onPress={() => void WebBrowser.openBrowserAsync(state.pack.infoUrl!).catch(() => undefined)} style={styles.row}>
          <Icon icon={ExternalLink} size={16} color={colors.route700} />
          <Text variant="small" weight="medium" color={colors.route700}>
            {t("trail.segment.official")}
          </Text>
        </Pressable>
      ) : null}
    </>
  );
}

function Fact({ icon, label, value }: { icon: typeof Info; label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Icon icon={icon} size={16} color={colors.ink500} />
      <Text variant="small" color={colors.ink500}>
        {label}:
      </Text>
      <Text variant="small" style={{ flex: 1 }}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200, padding: 14, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  badge: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", backgroundColor: colors.route100, borderRadius: radius.chip, paddingHorizontal: 10, paddingVertical: 4 },
  season: { flexDirection: "row", gap: 8, padding: 10, borderRadius: radius.field, backgroundColor: colors.route100 },
  seasonOff: { backgroundColor: colors.terra100 },
});
