import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { anyDesert, segmentOf, segmentPortion, waterPlan } from "@together/shared/route/index";
import { colors, radius, trailColors } from "@together/shared/tokens";
import { useMutation, useQuery } from "convex/react";
import { type Href, router, Stack, useLocalSearchParams } from "expo-router";
import { Camera, Car, Check, CheckCircle2, MapPin, Pencil, Plus, Trash2, Users } from "lucide-react-native";
import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import { PhotoGrid } from "@/components/trail/PhotoGrid";
import { pickTrailPhotos } from "@/components/trail/photos";
import { ShuttleWarnings, shuttleWarnings } from "@/components/trail/OutingForm";
import { mapsUrl, openUrl, wazeUrl } from "@/components/trail/nav";
import { formatKm, outingStage, useTrailState, useTrailText, useTrailView } from "@/components/trail/useTrail";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { ChipRow } from "@/components/ui/ChipRow";
import { DateField } from "@/components/ui/DateField";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Screen } from "@/components/ui/Screen";
import { Text } from "@/components/ui/Text";
import { useLocale } from "@/lib/i18n";
import { MAPS_AVAILABLE } from "@/lib/maps";
import { photoLimitText } from "@/lib/photoUpload";
import { useTrip } from "@/lib/trip";

type ItemCode = "water" | "snacks" | "firstAid" | "hats" | "headlamps" | "tellHome" | "layers" | "shoes";

/** One outing: when (or the date poll), route, who, cars, the shared checklist, points, photos, and "we walked it". */
export default function OutingPage() {
  const { outingId } = useLocalSearchParams<{ outingId: string }>();
  const { id: tripId, me } = useTrip();
  const { locale } = useLocale();
  const text = useTrailText();
  const { t } = text;
  const state = useTrailState();
  const view = useTrailView();
  const outing = useQuery(api.trail.outing, { tripId, outingId: String(outingId) });
  const photos = useQuery(api.trail.photos, outing ? { tripId, outingId: outing._id, limit: 30 } : "skip");
  const setDay = useMutation(api.trail.setOutingDay);
  const markDone = useMutation(api.trail.markOutingDone);
  const undoDone = useMutation(api.trail.undoOutingDone);
  const markWalk = useMutation(api.trail.markWalk);
  const tick = useMutation(api.trail.tick);
  const addItem = useMutation(api.trail.addChecklistItem);
  const removeItem = useMutation(api.trail.removeChecklistItem);
  const remove = useMutation(api.trail.deleteOuting);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [newItem, setNewItem] = useState("");
  const [makeup, setMakeup] = useState(false);
  const [doneMsg, setDoneMsg] = useState(false);

  const pack = state?.pack;
  const lines = useMemo(
    () => (pack ? (outing?.parts ?? []).map((part) => segmentPortion(pack, part.segment, part.fromKm, part.toKm).map(([lng, lat]) => ({ latitude: lat, longitude: lng }))) : []),
    [outing?.parts, pack]
  );
  const mapRegion = useMemo(() => {
    const all = [...lines.flat(), ...(outing?.points ?? []).map((point) => ({ latitude: point.lat, longitude: point.lng }))];
    if (!all.length) return null;
    const lats = all.map((p) => p.latitude);
    const lngs = all.map((p) => p.longitude);
    const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
    return { latitude: (minLat + maxLat) / 2, longitude: (minLng + maxLng) / 2, latitudeDelta: Math.max(0.03, (maxLat - minLat) * 1.4), longitudeDelta: Math.max(0.03, (maxLng - minLng) * 1.4) };
  }, [lines, outing?.points]);

  if (outing === undefined || state === undefined) return <ActivityIndicator color={colors.ink500} style={{ marginTop: 60 }} />;
  if (outing === null || state === null) {
    return (
      <Screen edges={[]}>
        <Text color={colors.ink500}>{t("trail.outings.empty")}</Text>
      </Screen>
    );
  }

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

  const stage = view ? outingStage(view.stages, outing) : null;
  const familyName = new Map(state.families.map((family) => [family.id as string, family.name]));
  const coming = state.families.filter((family) => outing.familyIds.includes(family.id));
  const adults = coming.reduce((sum, family) => sum + family.adults, 0);
  const kids = coming.reduce((sum, family) => sum + family.kids, 0);
  const km = outing.parts.reduce((sum, part) => sum + (part.toKm - part.fromKm), 0);
  const water = waterPlan({ adults, kids, desert: anyDesert(state.pack, outing.parts.map((part) => part.segment)), km });
  const warnings = shuttleWarnings(outing, state);
  const done = outing.status === "done";
  const canEdit = state.can.plan;
  const canDelete = state.can.manage || (outing.mine && state.can.plan);
  const myFamily = me.familyId;
  const itemLabel = (item: (typeof outing.checklist)[number]) => (item.code ? t(`trail.outing.checklist.items.${item.code as ItemCode}`) : (item.label ?? ""));

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: text.outingTitle(outing) }} />

      {/* When */}
      <View style={styles.card}>
        {outing.day ? (
          <Text variant="headline" weight="semibold">
            {text.day(outing.day)}
            {outing.startTime ? ` · ${outing.startTime}` : ""}
          </Text>
        ) : (
          <Text variant="headline" weight="semibold" color={colors.brass700}>
            {t("trail.outings.undecided")}
          </Text>
        )}
        {outing.poll && !outing.poll.closed && (
          <View style={{ gap: 8 }}>
            <Text variant="small" color={colors.ink500}>
              {t("trail.outing.pollOpen")}
            </Text>
            {outing.poll.options.map((option) => (
              <View key={option.id} style={styles.row}>
                <Text style={{ flex: 1 }}>
                  {option.label} · {option.votes}
                </Text>
                {canEdit && option.day && (
                  <Button
                    tone="soft"
                    label={t("trail.outing.setDate", { date: option.label })}
                    busy={busy === option.id}
                    onPress={() => void run(option.id, () => setDay({ tripId, outingId: outing._id, day: option.day!, locale }))}
                  />
                )}
              </View>
            ))}
            <Pressable accessibilityRole="link" onPress={() => router.push(`/t/${tripId}/polls` as Href)}>
              <Text variant="small" weight="medium" color={colors.route700}>
                {t("trail.outings.votes")} →
              </Text>
            </Pressable>
          </View>
        )}
        {!outing.day && !outing.poll && canEdit && (
          <DateField value="" onChange={(day) => day && void run("day", () => setDay({ tripId, outingId: outing._id, day, locale }))} label={t("trail.outing.date")} min={state.today} placeholder={`+ ${t("trail.outing.date")}`} />
        )}
        {stage ? (
          <Text weight="semibold" color={colors.ink900}>
            {t("trail.stage.code", { code: text.code(stage) })} · {text.stageTitle(stage, view?.stages ?? [])}
          </Text>
        ) : null}
        {outing.meetingPoint ? (
          <View style={styles.row}>
            <Icon icon={MapPin} size={16} color={colors.ink500} />
            <Text variant="small" style={{ flex: 1 }}>
              {t("trail.outing.meeting")}: {outing.meetingPoint}
            </Text>
          </View>
        ) : null}
        {outing.meetingAt ? (
          <View style={[styles.row, { gap: 16 }]}>
            <Pressable accessibilityRole="link" hitSlop={6} onPress={() => openUrl(wazeUrl(outing.meetingAt!.lat, outing.meetingAt!.lng))} style={{ minHeight: 36, justifyContent: "center" }}>
              <Text variant="small" weight="medium" color={colors.route700}>
                {t("trail.wizard.waze")}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="link" hitSlop={6} onPress={() => openUrl(mapsUrl(outing.meetingAt!.lat, outing.meetingAt!.lng))} style={{ minHeight: 36, justifyContent: "center" }}>
              <Text variant="small" weight="medium" color={colors.route700}>
                {t("trail.wizard.maps")}
              </Text>
            </Pressable>
          </View>
        ) : null}
        {outing.returnPlan ? (
          <View style={styles.row}>
            <Icon icon={Car} size={16} color={colors.ink500} />
            <Text variant="small" style={{ flex: 1 }}>
              {t(`trail.wizard.return.${outing.returnPlan}`)}
            </Text>
          </View>
        ) : null}
        {coming.length > 0 && (
          <View style={styles.row}>
            <Icon icon={Users} size={16} color={colors.ink500} />
            <Text variant="small" style={{ flex: 1 }}>
              {coming.map((family) => family.name).join(", ")}
            </Text>
          </View>
        )}
        {outing.notes ? (
          <Text variant="small" color={colors.ink700}>
            {outing.notes}
          </Text>
        ) : null}
      </View>

      {/* Route */}
      <View style={styles.card}>
        <Text weight="semibold">{t("trail.outing.route")}</Text>
        {outing.parts.map((part, index) => (
          <View key={`${part.segment}-${index}`} style={{ gap: 2 }}>
            <Text variant="small" weight="medium">
              {text.part(part)}
            </Text>
            <Text variant="caption" color={colors.ink500}>
              {text.name(part.segment)}
              {segmentOf(state.pack, part.segment)?.flags.length ? ` · ${segmentOf(state.pack, part.segment)!.flags.map((flag) => t(`trail.flag.${flag}`)).join(" · ")}` : ""}
            </Text>
          </View>
        ))}
        <Text variant="caption" color={colors.ink500}>
          {t("trail.outings.totalKm", { km: formatKm(km) })}
        </Text>
        {MAPS_AVAILABLE && mapRegion && (
          <View style={styles.map}>
            <MapView style={StyleSheet.absoluteFill} initialRegion={mapRegion} rotateEnabled={false} pitchEnabled={false} toolbarEnabled={false}>
              {lines.map((line, index) => (
                <Polyline key={index} coordinates={line} strokeColor={done ? trailColors.walked : trailColors.ahead} strokeWidth={6} lineCap="round" lineJoin="round" />
              ))}
              {outing.points.map((point) => (
                <Marker key={point.id} coordinate={{ latitude: point.lat, longitude: point.lng }} title={point.name || t(`trail.outing.points.kind.${point.kind}`)} description={t(`trail.outing.points.kind.${point.kind}`)} pinColor={colors.brass600} />
              ))}
            </MapView>
          </View>
        )}
        {outing.points.map((point) => (
          <View key={point.id} style={styles.row}>
            <Icon icon={MapPin} size={15} color={colors.brass700} />
            <Text variant="small" style={{ flex: 1 }}>
              {point.name || t(`trail.outing.points.kind.${point.kind}`)} · {t(`trail.outing.points.kind.${point.kind}`)}
            </Text>
          </View>
        ))}
      </View>

      {/* Cars */}
      {outing.cars.length > 0 && (
        <View style={styles.card}>
          <Text weight="semibold">{t("trail.outing.cars.title")}</Text>
          {outing.cars.map((car) => (
            <View key={car.id} style={styles.row}>
              <Icon icon={Car} size={16} color={colors.ink700} />
              <Text variant="small" style={{ flex: 1 }}>
                {car.driver || "—"} · {car.seats} {t("trail.outing.cars.seats")}
                {car.kidSeats ? ` · ${car.kidSeats} ${t("trail.outing.cars.kidSeats")}` : ""}
                {car.fourByFour ? ` · ${t("trail.outing.cars.fourByFour")}` : ""}
                {car.waitsAtEnd ? ` · ${t("trail.outing.cars.waitsAtEnd")}` : ""}
              </Text>
            </View>
          ))}
          <ShuttleWarnings warnings={warnings} />
        </View>
      )}

      {/* Checklist: each family ticks what it brings */}
      <View style={styles.card}>
        <Text weight="semibold">{t("trail.outing.checklist.title")}</Text>
        <Text variant="small" color={colors.route700}>
          {t("trail.outing.checklist.water", { total: formatKm(water.total), adult: formatKm(water.perAdult), kid: formatKm(water.perKid) })}
        </Text>
        {outing.checklist.map((item) => {
          const ticks = outing.ticks.filter((row) => row.itemId === item.id);
          const mine = ticks.some((row) => row.familyId === myFamily);
          const who = ticks.map((row) => (row.familyId ? familyName.get(row.familyId) : row.byName)).filter(Boolean);
          return (
            <View key={item.id} style={[styles.row, styles.item]}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: mine }}
                accessibilityLabel={itemLabel(item)}
                disabled={busy !== null}
                onPress={() => void run(`tick-${item.id}`, () => tick({ tripId, outingId: outing._id, itemId: item.id, done: !mine }))}
                style={[styles.box, mine && styles.boxOn]}
              >
                {busy === `tick-${item.id}` ? <ActivityIndicator size="small" color={mine ? colors.paper : colors.ink500} /> : mine ? <Icon icon={Check} size={15} color={colors.paper} /> : null}
              </Pressable>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="small">{itemLabel(item)}</Text>
                <Text variant="caption" color={colors.ink500}>
                  {item.perFamily ? t("trail.outing.checklist.everyFamily") : t("trail.outing.checklist.oneFamily")}
                  {who.length ? ` · ${t("trail.outing.checklist.brings", { family: who.join(", ") })}` : ""}
                </Text>
              </View>
              {canEdit && !item.code && (
                <Pressable accessibilityRole="button" accessibilityLabel={t("trail.outing.removePart")} hitSlop={10} onPress={() => void run("remove-item", () => removeItem({ tripId, outingId: outing._id, itemId: item.id }))}>
                  <Icon icon={Trash2} size={15} color={colors.ink400} />
                </Pressable>
              )}
            </View>
          );
        })}
        {canEdit && (
          <View style={styles.row}>
            <Field value={newItem} onChangeText={setNewItem} placeholder={t("trail.outing.checklist.addPlaceholder")} style={{ flex: 1 }} maxLength={80} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("trail.outing.checklist.add")}
              disabled={!newItem.trim() || busy !== null}
              onPress={() =>
                void run("add-item", async () => {
                  await addItem({ tripId, outingId: outing._id, label: newItem, perFamily: false });
                  setNewItem("");
                })
              }
              style={[styles.addButton, !newItem.trim() && { opacity: 0.4 }]}
            >
              <Icon icon={Plus} size={18} color={colors.paper} />
            </Pressable>
          </View>
        )}
      </View>

      {/* We walked it */}
      {done ? (
        <View style={[styles.card, { backgroundColor: colors.route100, borderColor: colors.route300 }]}>
          <View style={styles.row}>
            <Icon icon={CheckCircle2} size={20} color={colors.route700} />
            <Text weight="semibold" color={colors.route700} style={{ flex: 1 }}>
              {doneMsg ? t("trail.outing.done.marked") : outing.day ? t("trail.outing.done.walkedOn", { date: text.day(outing.day) }) : t("trail.outings.done")}
            </Text>
          </View>
          <Text variant="small" color={colors.route700}>
            {t("trail.outing.done.credited", { families: coming.map((family) => family.name).join(", ") || "—" })}
          </Text>
          <Button icon={Camera} label={t("trail.walked.open")} onPress={() => router.push(`/t/${tripId}/outing/walked?id=${outing._id}` as Href)} />
          {state.can.mark && (
            <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
              <Button tone="outline" label={t("trail.outing.done.undo")} busy={busy === "undo"} onPress={() => void run("undo", () => undoDone({ tripId, outingId: outing._id }))} />
              {myFamily && !outing.familyIds.includes(myFamily) && (
                <Button
                  tone="soft"
                  label={t("trail.outing.done.family")}
                  busy={busy === "makeup"}
                  onPress={() =>
                    void run("makeup", async () => {
                      for (const part of outing.parts) await markWalk({ tripId, segment: part.segment, fromKm: part.fromKm, toKm: part.toKm, scope: "family", outingId: outing._id });
                    })
                  }
                />
              )}
            </View>
          )}
        </View>
      ) : (
        state.can.mark && (
          <View style={styles.card}>
            <Text weight="semibold">{t("trail.outing.done.title")}</Text>
            <ChipRow>
              <Chip label={t("trail.outing.done.group")} active={!makeup} onPress={() => setMakeup(false)} />
              {myFamily ? <Chip label={t("trail.outing.done.family")} active={makeup} onPress={() => setMakeup(true)} /> : null}
            </ChipRow>
            <Text variant="caption" color={colors.ink500}>
              {t("trail.outing.done.credited", { families: makeup ? (familyName.get(myFamily ?? "") ?? "") : coming.map((family) => family.name).join(", ") || "—" })}
            </Text>
            <Button
              label={t("trail.outing.done.action")}
              icon={CheckCircle2}
              busy={busy === "done"}
              onPress={() =>
                void run("done", async () => {
                  if (makeup) {
                    for (const part of outing.parts) await markWalk({ tripId, segment: part.segment, fromKm: part.fromKm, toKm: part.toKm, scope: "family", outingId: outing._id, ...(outing.day ? { day: outing.day } : {}) });
                  } else {
                    await markDone({ tripId, outingId: outing._id });
                    // The celebration: photos from today and who walked
                    router.push(`/t/${tripId}/outing/walked?id=${outing._id}` as Href);
                  }
                  setDoneMsg(true);
                })
              }
            />
          </View>
        )
      )}

      {/* Photos */}
      <View style={{ gap: 10 }}>
        <Button
          tone="soft"
          icon={Camera}
          label={busy === "photos" ? t("trail.photos.uploading") : t("trail.photos.add")}
          busy={busy === "photos"}
          onPress={() => void run("photos", () => pickTrailPhotos({ tripId, pack: state.pack, segment: outing.parts[0].segment, outingId: outing._id as Id<"trailOutings"> }))}
        />
        {photos && photos.length > 0 && <PhotoGrid photos={photos} />}
      </View>

      {error ? (
        <Text variant="small" color={colors.terra600}>
          {error}
        </Text>
      ) : null}

      {(canEdit || canDelete) && (
        <View style={{ flexDirection: "row", gap: 10 }}>
          {canEdit && <Button tone="outline" icon={Pencil} label={t("common.edit")} onPress={() => router.push(`/t/${tripId}/outing/new?id=${outing._id}` as Href)} style={{ flex: 1 }} />}
          {canDelete && (
            <Button
              tone="danger"
              icon={Trash2}
              label={t("trail.outing.delete")}
              style={{ flex: 1 }}
              onPress={() =>
                Alert.alert(t("trail.outing.deleteTitle"), t("trail.outing.deleteText"), [
                  { text: t("layout.cancel"), style: "cancel" },
                  {
                    text: t("common.delete"),
                    style: "destructive",
                    onPress: () =>
                      void remove({ tripId, outingId: outing._id })
                        .then(() => router.back())
                        .catch(() => setError(t("layout.failed"))),
                  },
                ])
              }
            />
          )}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200, padding: 16, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  item: { minHeight: 44 },
  box: { width: 28, height: 28, borderRadius: 8, borderWidth: 1.5, borderColor: colors.chart300, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: colors.route500, borderColor: colors.route500 },
  addButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.ink900, alignItems: "center", justifyContent: "center" },
  map: { height: 220, borderRadius: radius.field, overflow: "hidden", backgroundColor: colors.chart100 },
});
