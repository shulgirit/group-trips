import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import {
  anyDesert,
  inSeason,
  type LngLat,
  nextStage,
  nextWeekdays,
  type RouteStage,
  segmentOf,
  segmentPortion,
  shortPart,
  stageMinutes,
  waterPlan,
} from "@together/shared/route/index";
import { trailColors as k } from "@together/shared/tokens";
import { useMutation } from "convex/react";
import { type Href, router } from "expo-router";
import { Check, Droplets } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import { SafeAreaView } from "react-native-safe-area-context";
import { DateField } from "@/components/ui/DateField";
import { Field } from "@/components/ui/Field";
import { Text } from "@/components/ui/Text";
import { useLocale } from "@/lib/i18n";
import { MAPS_AVAILABLE } from "@/lib/maps";
import { useTrip } from "@/lib/trip";
import { BigButton, KCard, Pill, StepBar, Tile } from "./kid";
import { mapsUrl, openUrl, shareOnWhatsApp, wazeUrl } from "./nav";
import { formatKm, type TrailView, useTrailText, youngestAge } from "./useTrail";

/**
 * Plan an outing in three steps, built around one kid-sized stage:
 * 1. where — the stage on a small map with its parking, and how far (a short part, the whole stage, two stages);
 * 2. when and who — the next good weekend days, another date, or ask the group (a date poll); which families come;
 *    the meeting point is the stage start (navigation links), changeable;
 * 3. ready — a summary, how we get back to the cars, and the checklist the app makes (water for the actual people).
 * "Send to the group" creates the outing (schedule event and reminder, or the date poll); WhatsApp shares it too.
 */

type Length = "short" | "whole" | "two";
type When = { kind: "day"; day: string } | { kind: "ask" } | { kind: "other"; day: string };
type ReturnPlan = "carAtEnd" | "pickup" | "outAndBack";

const START_TIME = "08:00";
/** Saturday: a weekend day almost everywhere */
const WEEKEND_DAY = 6;

export function OutingWizard({ view, initial, fromList }: { view: TrailView; initial: RouteStage; fromList: boolean }) {
  const { id: tripId } = useTrip();
  const { locale } = useLocale();
  const text = useTrailText();
  const { t } = text;
  const { state, stages } = view;
  const create = useMutation(api.trail.createOuting);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const stage = initial;
  const [length, setLength] = useState<Length>("whole");
  const segment = segmentOf(state.pack, stage.n)!;
  const after = nextStage(stages, stage);
  const short = shortPart(stage);

  // The next good weekend days for this stage (any weekend when it's out of season all year round)
  const inSeasonDays = nextWeekdays(state.today, WEEKEND_DAY, 4, segment.months);
  const goodDays = inSeasonDays.length >= 2 ? inSeasonDays : nextWeekdays(state.today, WEEKEND_DAY, 4);
  const [when, setWhen] = useState<When | null>(goodDays[0] ? { kind: "day", day: goodDays[0] } : null);
  const [familyIds, setFamilyIds] = useState<string[]>(state.families.map((family) => family.id));
  const startAt = stage.start;
  const defaultMeeting = stage.startAccess === "parking" ? t("trail.wizard.meetingParking") : stage.startAccess === "road" ? t("trail.wizard.meetingRoad") : t("trail.wizard.meetingApprox");
  const [meeting, setMeeting] = useState<{ text: string; at: LngLat | null }>({ text: defaultMeeting, at: startAt });
  const [editingMeeting, setEditingMeeting] = useState(false);
  const [returnPlan, setReturnPlan] = useState<ReturnPlan>(stage.endAccess === "approx" ? "outAndBack" : "carAtEnd");
  const [busy, setBusy] = useState<"send" | "share" | null>(null);
  const [error, setError] = useState("");
  const [createdId, setCreatedId] = useState<Id<"trailOutings"> | null>(null);

  const parts = useMemo(() => {
    if (length === "short" && short) return [{ segment: stage.n, fromKm: short[0], toKm: short[1] }];
    if (length === "two" && after) {
      return after.n === stage.n ? [{ segment: stage.n, fromKm: stage.fromKm, toKm: after.toKm }] : [{ segment: stage.n, fromKm: stage.fromKm, toKm: stage.toKm }, { segment: after.n, fromKm: after.fromKm, toKm: after.toKm }];
    }
    return [{ segment: stage.n, fromKm: stage.fromKm, toKm: stage.toKm }];
  }, [length, short, after, stage]);
  const km = Math.round(parts.reduce((sum, part) => sum + (part.toKm - part.fromKm), 0) * 10) / 10;
  const walkKm = returnPlan === "outAndBack" ? km * 2 : km;
  const coming = state.families.filter((family) => familyIds.includes(family.id));
  const adults = coming.reduce((sum, family) => sum + family.adults, 0);
  const kids = coming.reduce((sum, family) => sum + family.kids, 0);
  const youngest = youngestAge(state, familyIds);
  const water = waterPlan({ adults, kids, desert: anyDesert(state.pack, parts.map((part) => part.segment)), km: walkKm });
  const cave = parts.some((part) => segmentOf(state.pack, part.segment)?.facts.includes("caveLamps"));
  const day = when && when.kind !== "ask" ? when.day : null;
  const askDays = goodDays.slice(0, 4);
  const stageName = `${t("trail.stage.code", { code: text.code(stage) })} · ${text.stageTitle(stage, stages)}`;
  const whenText = day ? `${text.shortDay(day)} · ${START_TIME}` : t("trail.wizard.ask");

  function close() {
    if (router.canGoBack()) router.back();
    else router.replace(`/t/${tripId}` as Href);
  }

  async function ensureCreated(): Promise<Id<"trailOutings">> {
    if (createdId) return createdId;
    const outingId: Id<"trailOutings"> = await create({
      tripId,
      locale,
      input: {
        title: "",
        parts,
        day,
        startTime: day ? START_TIME : null,
        ...(when?.kind === "ask" ? { candidateDays: askDays } : {}),
        familyIds: familyIds as Id<"families">[],
        meetingPoint: meeting.text.trim(),
        notes: "",
        stageId: stage.id,
        meetingAt: meeting.at ? { lat: meeting.at[1], lng: meeting.at[0] } : null,
        returnPlan,
      },
    });
    setCreatedId(outingId);
    return outingId;
  }

  /** The wizard (a modal) gives way to the new outing's page. */
  function openOuting(outingId: Id<"trailOutings">) {
    router.replace(`/t/${tripId}/outing/${outingId}` as Href);
  }

  async function send(share: boolean) {
    setBusy(share ? "share" : "send");
    setError("");
    try {
      const outingId = await ensureCreated();
      if (share) {
        const familiesText = coming.map((family) => family.name).join(", ") || t("trail.home.families", { count: 0 });
        const lines = [t("trail.wizard.shareText", { title: stageName, when: whenText, km: formatKm(km), families: familiesText, meeting: meeting.text.trim() || "—" })];
        if (meeting.at) lines.push(t("trail.wizard.navLine", { url: wazeUrl(meeting.at[1], meeting.at[0]) }));
        await shareOnWhatsApp(lines.join("\n"));
      }
      openOuting(outingId);
    } catch {
      setError(t("layout.failed"));
      setBusy(null);
    }
  }

  const next = () => {
    if (step === 2) {
      if (!when || (when.kind === "other" && !when.day)) return setError(t("trail.wizard.needDate"));
      if (state.families.length && !familyIds.length) return setError(t("trail.wizard.needFamily"));
    }
    setError("");
    setStep((current) => (current === 1 ? 2 : 3));
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: k.cream }}>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" hitSlop={12} onPress={() => (step === 1 ? close() : setStep((current) => (current === 3 ? 2 : 1)))} style={{ minHeight: 44, justifyContent: "center" }}>
          <Text color={k.ink} style={{ fontSize: 15 }}>
            {step === 1 ? t("trail.wizard.cancel") : t("trail.wizard.back")}
          </Text>
        </Pressable>
        <StepBar step={step} label={t("trail.wizard.step", { step })} />
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {step === 1 && (
          <>
            <Title>{t("trail.wizard.where")}</Title>
            {MAPS_AVAILABLE ? <StageMiniMap view={view} stage={stage} parts={parts} /> : null}
            <View style={{ gap: 8 }}>
              <Text weight="semibold" color={k.ink} style={{ fontSize: 20, lineHeight: 26 }}>
                {stageName}
              </Text>
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                <Pill tone="green" label={`${t(`trail.effort.${segment.effort}`)} · ${text.age(stage)}`} />
                <Pill label={text.duration(stageMinutes(km, segment.effort))} />
                {stage.water || segment.water === "yes" ? <Pill label={t("trail.stage.water")} icon={Droplets} /> : null}
                {!inSeason(segment, Number((day ?? state.today).slice(5, 7))) ? <Pill tone="orange" label={t("trail.wizard.outOfSeason")} /> : null}
              </View>
            </View>
            <View style={{ gap: 8 }}>
              <Label>{t("trail.wizard.howFar")}</Label>
              <View style={styles.grid3}>
                {short ? <Tile label={t("trail.wizard.short")} sub={text.km(short[1] - short[0])} active={length === "short"} onPress={() => setLength("short")} style={{ flex: 1 }} /> : null}
                <Tile label={t("trail.wizard.whole")} sub={text.km(stage.km)} active={length === "whole"} onPress={() => setLength("whole")} style={{ flex: 1 }} />
                {after ? <Tile label={t("trail.wizard.two")} sub={text.km(stage.km + after.km)} active={length === "two"} onPress={() => setLength("two")} style={{ flex: 1 }} /> : null}
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (fromList) router.back();
                else router.replace(`/t/${tripId}/stages` as Href);
              }}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text weight="medium" color={k.ahead700}>
                {t("trail.wizard.changeStage")}
              </Text>
            </Pressable>
          </>
        )}

        {step === 2 && (
          <>
            <Title>{t("trail.wizard.when")}</Title>
            <View style={{ gap: 8 }}>
              <Label>{t("trail.wizard.whenLabel")}</Label>
              <View style={styles.grid2}>
                {goodDays.slice(0, 2).map((value) => (
                  <Tile key={value} label={text.shortDay(value)} active={when?.kind === "day" && when.day === value} onPress={() => setWhen({ kind: "day", day: value })} style={styles.half} />
                ))}
                <Tile label={t("trail.wizard.otherDate")} active={when?.kind === "other"} onPress={() => setWhen({ kind: "other", day: when?.kind === "other" ? when.day : "" })} style={styles.half} />
                <Tile label={t("trail.wizard.ask")} active={when?.kind === "ask"} onPress={() => setWhen({ kind: "ask" })} style={styles.half} />
              </View>
              {when?.kind === "other" ? <DateField value={when.day} onChange={(value) => setWhen({ kind: "other", day: value })} label={t("trail.wizard.otherDate")} min={state.today} placeholder={t("trail.outing.date")} /> : null}
              <Text variant="small" color={k.muted}>
                {when?.kind === "ask"
                  ? t("trail.wizard.askHint", { dates: askDays.map((value) => text.shortDay(value)).join(", ") })
                  : inSeason(segment, Number((day ?? state.today).slice(5, 7)))
                    ? t("trail.wizard.seasonHint", { time: START_TIME })
                    : t("trail.wizard.outOfSeason")}
              </Text>
            </View>

            {state.families.length > 0 && (
              <View style={{ gap: 8 }}>
                <Label>{t("trail.wizard.who")}</Label>
                <View style={styles.grid2}>
                  {state.families.map((family) => {
                    const on = familyIds.includes(family.id);
                    return (
                      <Tile
                        key={family.id}
                        tone="green"
                        icon={Check}
                        label={family.name}
                        active={on}
                        onPress={() => setFamilyIds((ids) => (on ? ids.filter((id) => id !== family.id) : [...ids, family.id]))}
                        style={{ ...styles.half, minHeight: 64 }}
                      />
                    );
                  })}
                </View>
                <Text variant="small" color={k.muted}>
                  {t("trail.wizard.counts", { adults, kids })}
                  {youngest !== null ? ` ${t("trail.wizard.youngestKid", { age: youngest })}` : ""}
                </Text>
              </View>
            )}

            <KCard>
              <Text variant="small" color={k.muted}>
                {t("trail.wizard.meeting")}
              </Text>
              {editingMeeting ? (
                <Field value={meeting.text} onChangeText={(value) => setMeeting({ text: value, at: null })} placeholder={t("trail.wizard.meetingPlaceholder")} maxLength={200} autoFocus />
              ) : (
                <Text weight="semibold" color={k.ink}>
                  {meeting.text}
                </Text>
              )}
              <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16 }}>
                {meeting.at ? <LinkText label={t("trail.wizard.waze")} onPress={() => openUrl(wazeUrl(meeting.at![1], meeting.at![0]))} /> : null}
                {meeting.at ? <LinkText label={t("trail.wizard.maps")} onPress={() => openUrl(mapsUrl(meeting.at![1], meeting.at![0]))} /> : null}
                {!editingMeeting ? <LinkText label={t("trail.wizard.change")} onPress={() => setEditingMeeting(true)} /> : null}
              </View>
            </KCard>
          </>
        )}

        {step === 3 && (
          <>
            <Title>{t("trail.wizard.ready")}</Title>
            <KCard border={false} style={styles.summary}>
              <Text variant="small" weight="semibold" color={k.planned}>
                {whenText}
              </Text>
              <Text weight="semibold" color={k.ink} style={{ fontSize: 20, lineHeight: 26 }}>
                {stageName}
              </Text>
              <Text color={k.muted} style={{ fontSize: 15 }}>
                {[text.km(km), coming.length ? t("trail.home.families", { count: coming.length }) : "", meeting.text ? t("trail.wizard.meetAt", { place: meeting.text }) : ""].filter(Boolean).join(" · ")}
              </Text>
            </KCard>

            <View style={{ gap: 8 }}>
              <Label>{t("trail.wizard.getBack")}</Label>
              {(["carAtEnd", "pickup", "outAndBack"] as ReturnPlan[]).map((plan) => (
                <Tile key={plan} align="start" label={t(`trail.wizard.return.${plan}`)} active={returnPlan === plan} onPress={() => setReturnPlan(plan)} style={{ minHeight: 52 }} />
              ))}
              {returnPlan === "outAndBack" ? (
                <Text variant="small" color={k.muted}>
                  {t("trail.wizard.outAndBackKm", { km: formatKm(walkKm) })}
                </Text>
              ) : null}
            </View>

            <KCard>
              <Text weight="semibold" color={k.ink}>
                {t("trail.wizard.checklist")}
              </Text>
              <CheckRow label={t("trail.outing.checklist.items.water")} value={t("trail.wizard.waterAll", { total: formatKm(water.total) })} strong />
              <CheckRow label={t("trail.wizard.hats")} value={kids ? t("trail.wizard.everyKid") : ""} />
              {cave ? <CheckRow label={t("trail.wizard.lamp")} value={t("trail.wizard.lampWhy")} /> : null}
              <CheckRow label={t("trail.wizard.snacks")} value={t("trail.wizard.more", { count: 3 })} />
              <Text variant="caption" color={k.muted}>
                {t("trail.wizard.editLater")}
              </Text>
            </KCard>
          </>
        )}

        {error ? (
          <Text variant="small" color={k.ahead700}>
            {error}
          </Text>
        ) : null}
      </ScrollView>

      <View style={styles.foot}>
        {step === 1 && <BigButton label={t("trail.wizard.nextWhen")} onPress={next} />}
        {step === 2 && <BigButton label={t("trail.wizard.nextSummary")} onPress={next} />}
        {step === 3 && (
          <>
            <BigButton label={t("trail.wizard.send")} busy={busy === "send"} disabled={busy !== null} onPress={() => void send(false)} />
            <BigButton tone="green" height={48} label={t("trail.wizard.whatsapp")} busy={busy === "share"} disabled={busy !== null} onPress={() => void send(true)} />
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

/** The stage (or the chosen length) on a small muted map, with its access points. */
function StageMiniMap({ view, stage, parts }: { view: TrailView; stage: RouteStage; parts: { segment: number; fromKm: number; toKm: number }[] }) {
  const { t } = useTrailText();
  const pack = view.state.pack;
  const lines = useMemo(() => parts.map((part) => segmentPortion(pack, part.segment, part.fromKm, part.toKm).map(([lng, lat]) => ({ latitude: lat, longitude: lng }))), [pack, parts]);
  const region = useMemo(() => {
    const all = [...lines.flat(), { latitude: stage.start[1], longitude: stage.start[0] }, { latitude: stage.end[1], longitude: stage.end[0] }];
    const lats = all.map((point) => point.latitude);
    const lngs = all.map((point) => point.longitude);
    const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
    return { latitude: (minLat + maxLat) / 2, longitude: (minLng + maxLng) / 2, latitudeDelta: Math.max(0.02, (maxLat - minLat) * 1.6), longitudeDelta: Math.max(0.02, (maxLng - minLng) * 1.6) };
  }, [lines, stage]);
  const both = stage.startAccess === "parking" && stage.endAccess === "parking";
  const ends: { key: string; at: LngLat; access: RouteStage["startAccess"] }[] = [
    { key: "start", at: stage.start, access: stage.startAccess },
    { key: "end", at: stage.end, access: stage.endAccess },
  ];
  return (
    <View style={styles.map}>
      <MapView
        key={`${stage.id}-${parts.length}-${parts[parts.length - 1]?.toKm}`}
        style={StyleSheet.absoluteFill}
        initialRegion={region}
        mapType={Platform.OS === "ios" ? "mutedStandard" : "standard"}
        showsPointsOfInterests={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
      >
        {lines.map((line, index) => (
          <Polyline key={`c${index}`} coordinates={line} strokeColor={k.casing} strokeWidth={11} lineCap="round" lineJoin="round" zIndex={1} />
        ))}
        {lines.map((line, index) => (
          <Polyline key={`l${index}`} coordinates={line} strokeColor={k.ahead} strokeWidth={6} lineCap="round" lineJoin="round" zIndex={2} />
        ))}
        {ends.map((end) => (
          <Marker key={end.key} coordinate={{ latitude: end.at[1], longitude: end.at[0] }} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
            <View style={[styles.access, end.access === "approx" && { backgroundColor: k.muted }]}>
              <Text weight="semibold" color="#ffffff" style={{ fontSize: 13 }}>
                {end.access === "parking" ? "P" : end.access === "road" ? "⇆" : "?"}
              </Text>
            </View>
          </Marker>
        ))}
      </MapView>
      {both ? (
        <View style={styles.mapChip} pointerEvents="none">
          <Text variant="small" weight="medium" color={k.ink}>
            {t("trail.stage.parkingBoth")}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function Title({ children }: { children: string }) {
  return (
    <Text weight="semibold" color={k.ink} style={{ fontSize: 28, lineHeight: 34 }}>
      {children}
    </Text>
  );
}

function Label({ children }: { children: string }) {
  return (
    <Text weight="semibold" color={k.ink} style={{ fontSize: 16 }}>
      {children}
    </Text>
  );
}

function LinkText({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6} style={{ minHeight: 36, justifyContent: "center" }}>
      <Text variant="small" weight="medium" color={k.ahead700}>
        {label}
      </Text>
    </Pressable>
  );
}

function CheckRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
      <Text color={k.ink} style={{ fontSize: 15, flexShrink: 1 }}>
        {label}
      </Text>
      {value ? (
        <Text weight={strong ? "semibold" : "regular"} color={strong ? k.ink : k.muted} style={{ fontSize: 15 }}>
          {value}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 8 },
  body: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 24, gap: 16 },
  foot: { paddingHorizontal: 16, paddingBottom: 12, paddingTop: 8, gap: 8 },
  grid3: { flexDirection: "row", gap: 8 },
  grid2: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  half: { flexBasis: "48%", flexGrow: 1 },
  map: { height: 230, borderRadius: 24, overflow: "hidden", backgroundColor: k.sand },
  mapChip: { position: "absolute", top: 12, start: 12, backgroundColor: "#ffffff", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  access: { width: 32, height: 32, borderRadius: 16, backgroundColor: k.ink, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#ffffff" },
  summary: { borderRadius: 24, shadowColor: k.ink, shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
});
