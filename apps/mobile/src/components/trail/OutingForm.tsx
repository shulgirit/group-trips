import type { Id } from "@together/backend/dataModel";
import { inSeason, partsOf, regionName, segmentOf } from "@together/shared/route/index";
import { colors, radius } from "@together/shared/tokens";
import { AlertTriangle, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { ChipRow } from "@/components/ui/ChipRow";
import { DateField } from "@/components/ui/DateField";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Labeled } from "@/components/ui/Label";
import { PickerSheet } from "@/components/ui/PickerSheet";
import { Screen } from "@/components/ui/Screen";
import { Text } from "@/components/ui/Text";
import { TimeField } from "@/components/ui/TimeField";
import { formatKm, type TrailState, useTrailText } from "./useTrail";

export type PointKind = "viewpoint" | "spring" | "lunch" | "parking" | "other";
export interface OutingDraft {
  title: string;
  parts: { segment: number; fromKm: number; toKm: number }[];
  mode: "date" | "undecided";
  day: string;
  startTime: string;
  candidates: string[];
  familyIds: string[];
  meetingPoint: string;
  notes: string;
  cars: { id?: string; driver: string; seats: number; kidSeats: number; fourByFour: boolean; waitsAtEnd: boolean }[];
  points: { id?: string; kind: PointKind; name: string; lat: number; lng: number }[];
}

/** The mutation input from a draft. */
export function outingInputOf(draft: OutingDraft) {
  return {
    title: draft.title.trim(),
    parts: draft.parts,
    day: draft.mode === "date" && draft.day ? draft.day : null,
    startTime: draft.mode === "date" && draft.day ? draft.startTime : null,
    ...(draft.mode === "undecided" && draft.candidates.length ? { candidateDays: draft.candidates } : {}),
    familyIds: draft.familyIds as Id<"families">[],
    meetingPoint: draft.meetingPoint.trim(),
    notes: draft.notes.trim(),
    cars: draft.cars,
    points: draft.points,
  };
}

/** Shuttle warnings for a route: 4x4-only start / end, seats for the people coming. */
export function shuttleWarnings(draft: Pick<OutingDraft, "parts" | "cars" | "familyIds">, state: TrailState) {
  const first = draft.parts[0];
  const last = draft.parts[draft.parts.length - 1];
  const firstSegment = first ? segmentOf(state.pack, first.segment) : null;
  const lastSegment = last ? segmentOf(state.pack, last.segment) : null;
  const start4x4 = Boolean(firstSegment?.flags.includes("start4x4") && first!.fromKm <= 0.05);
  const end4x4 = Boolean(lastSegment?.flags.includes("end4x4") && last!.toKm >= lastSegment.km - 0.05);
  const people = state.families.filter((family) => draft.familyIds.includes(family.id)).reduce((sum, family) => sum + family.adults + family.kids, 0);
  const seats = draft.cars.reduce((sum, car) => sum + car.seats, 0);
  return {
    start4x4: start4x4 && !draft.cars.some((car) => car.fourByFour),
    end4x4: end4x4 && !draft.cars.some((car) => car.fourByFour && car.waitsAtEnd),
    noEndCar: draft.cars.length > 0 && !draft.cars.some((car) => car.waitsAtEnd),
    seats,
    people,
    seatsShort: draft.cars.length > 0 && people > seats,
  };
}

export function OutingForm({ initial, state, submitLabel, onSubmit }: { initial: OutingDraft; state: TrailState; submitLabel: string; onSubmit: (draft: OutingDraft) => Promise<void> }) {
  const text = useTrailText();
  const { t } = text;
  const [draft, setDraft] = useState<OutingDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof OutingDraft>(key: K, value: OutingDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const segmentOptions = useMemo(
    () =>
      state.pack.segments.map((segment) => ({
        value: String(segment.n),
        label: `${segment.n}. ${text.name(segment.n)}`,
        detail: `${text.km(segment.km)} · ${regionName(state.pack, segment.region, text.locale)}`,
      })),
    [text, state.pack]
  );
  const month = draft.mode === "date" && draft.day ? Number(draft.day.slice(5, 7)) : Number(state.today.slice(5, 7));
  const outOfSeason = draft.parts.filter((part) => !inSeason(segmentOf(state.pack, part.segment) ?? { months: [] }, month)).map((part) => part.segment);
  const flags = new Set(draft.parts.flatMap((part) => segmentOf(state.pack, part.segment)?.flags ?? []));
  const totalKm = draft.parts.reduce((sum, part) => sum + (part.toKm - part.fromKm), 0);

  const updatePart = (index: number, part: OutingDraft["parts"][number]) => set("parts", draft.parts.map((existing, i) => (i === index ? part : existing)));

  async function submit() {
    if (!draft.parts.length) {
      setError(t("trail.outing.needRoute"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSubmit(draft);
    } catch {
      setError(t("layout.failed"));
      setBusy(false);
    }
  }

  return (
    <Screen edges={[]}>
      <Labeled label={t("trail.outing.name")}>
        <Field value={draft.title} onChangeText={(value) => set("title", value)} placeholder={t("trail.outing.namePlaceholder")} maxLength={80} />
      </Labeled>

      {/* Route: segments and parts (family days) */}
      <Labeled label={t("trail.outing.route")}>
        <View style={{ gap: 10 }}>
          {draft.parts.map((part, index) => {
            const segment = segmentOf(state.pack, part.segment)!;
            const note = state.notes.find((row) => row.segment === part.segment);
            const options = partsOf(segment, note?.splits);
            const whole = part.fromKm <= 0 && part.toKm >= segment.km;
            return (
              <View key={`${part.segment}-${index}`} style={styles.box}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text weight="semibold" style={{ flex: 1 }}>
                    {part.segment}. {text.name(part.segment)} · {text.km(segment.km)}
                  </Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={t("trail.outing.removePart")} onPress={() => set("parts", draft.parts.filter((_, i) => i !== index))} hitSlop={10}>
                    <Icon icon={X} size={18} color={colors.ink500} />
                  </Pressable>
                </View>
                <ChipRow>
                  <Chip label={t("trail.outing.whole")} active={whole} onPress={() => updatePart(index, { segment: part.segment, fromKm: 0, toKm: segment.km })} />
                  {options.length > 1 &&
                    options.map(([from, to]) => (
                      <Chip
                        key={`${from}-${to}`}
                        label={t("trail.kmRange", { from: formatKm(from), to: formatKm(to) })}
                        active={part.fromKm === from && part.toKm === to}
                        onPress={() => updatePart(index, { segment: part.segment, fromKm: from, toKm: to })}
                      />
                    ))}
                </ChipRow>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <KmField label={t("trail.outing.fromKm")} value={part.fromKm} max={segment.km} onChange={(km) => updatePart(index, { ...part, fromKm: Math.min(km, part.toKm) })} />
                  <KmField label={t("trail.outing.toKm")} value={part.toKm} max={segment.km} onChange={(km) => updatePart(index, { ...part, toKm: Math.max(km, part.fromKm) })} />
                </View>
              </View>
            );
          })}
          <PickerSheet
            title={t("trail.outing.pickSegment")}
            value=""
            none={`+ ${t("trail.outing.addSegment")}`}
            options={segmentOptions}
            onChange={(value) => {
              const segment = segmentOf(state.pack, Number(value));
              if (!segment) return;
              const options = partsOf(segment, state.notes.find((row) => row.segment === segment.n)?.splits);
              const [from, to] = options[0];
              set("parts", [...draft.parts, { segment: segment.n, fromKm: from, toKm: to }]);
            }}
          />
          {draft.parts.length > 0 && (
            <Text variant="small" color={colors.ink500}>
              {t("trail.outings.totalKm", { km: formatKm(totalKm) })}
            </Text>
          )}
        </View>
      </Labeled>

      {/* When: a date, or a poll of candidate dates */}
      <Labeled label={t("trail.outing.when")}>
        <ChipRow>
          <Chip label={t("trail.outing.date")} active={draft.mode === "date"} onPress={() => set("mode", "date")} />
          <Chip label={t("trail.outing.noDate")} active={draft.mode === "undecided"} onPress={() => set("mode", "undecided")} />
        </ChipRow>
        {draft.mode === "date" ? (
          <View style={{ flexDirection: "row", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
            <DateField value={draft.day} onChange={(value) => set("day", value)} label={t("trail.outing.date")} min={state.today} placeholder={t("trail.outing.date")} />
            <TimeField value={draft.startTime} onChange={(value) => set("startTime", value)} label={t("trail.outing.time")} />
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <Text variant="small" color={colors.ink500}>
              {t("trail.outing.pollDates")}
            </Text>
            <ChipRow>
              {draft.candidates.map((day) => (
                <Chip key={day} label={`${text.day(day)} ✕`} active onPress={() => set("candidates", draft.candidates.filter((candidate) => candidate !== day))} />
              ))}
            </ChipRow>
            {draft.candidates.length < 8 && (
              <DateField
                value=""
                onChange={(value) => value && !draft.candidates.includes(value) && set("candidates", [...draft.candidates, value].sort())}
                label={t("trail.outing.addCandidate")}
                min={state.today}
                placeholder={`+ ${t("trail.outing.addCandidate")}`}
              />
            )}
          </View>
        )}
      </Labeled>

      {/* Warnings: season, floods, firing zone */}
      {(outOfSeason.length > 0 || flags.has("floodClosure") || flags.has("restrictedZone")) && (
        <View style={styles.warning}>
          {outOfSeason.map((n) => (
            <Warning key={n} text={t("trail.outing.warnings.outOfSeason", { n })} />
          ))}
          {flags.has("floodClosure") && <Warning text={t("trail.outing.warnings.flood")} />}
          {flags.has("restrictedZone") && <Warning text={t("trail.outing.warnings.restricted")} />}
        </View>
      )}

      {state.families.length > 0 && (
        <Labeled label={t("trail.outing.who")}>
          <ChipRow>
            {state.families.map((family) => {
              const on = draft.familyIds.includes(family.id);
              return <Chip key={family.id} label={family.name} active={on} onPress={() => set("familyIds", on ? draft.familyIds.filter((id) => id !== family.id) : [...draft.familyIds, family.id])} />;
            })}
          </ChipRow>
        </Labeled>
      )}

      <Labeled label={t("trail.outing.meeting")}>
        <Field value={draft.meetingPoint} onChangeText={(value) => set("meetingPoint", value)} placeholder={t("trail.outing.meetingPlaceholder")} maxLength={200} />
      </Labeled>

      <Labeled label={t("trail.outing.notes")}>
        <Field value={draft.notes} onChangeText={(value) => set("notes", value)} multiline style={{ minHeight: 90, textAlignVertical: "top", paddingTop: 12 }} maxLength={1000} />
      </Labeled>

      {error ? (
        <Text variant="small" color={colors.terra600}>
          {error}
        </Text>
      ) : null}
      <Button size="lg" label={submitLabel} onPress={() => void submit()} busy={busy} />
    </Screen>
  );
}

export function ShuttleWarnings({ warnings }: { warnings: ReturnType<typeof shuttleWarnings> }) {
  const { t } = useTrailText();
  const lines = [
    warnings.start4x4 ? t("trail.outing.cars.start4x4") : "",
    warnings.end4x4 ? t("trail.outing.cars.end4x4") : "",
    warnings.noEndCar ? t("trail.outing.cars.noEndCar") : "",
    warnings.seatsShort ? t("trail.outing.cars.seatsShort", { seats: warnings.seats, people: warnings.people }) : "",
  ].filter(Boolean);
  if (!lines.length) return null;
  return (
    <View style={styles.warning}>
      {lines.map((line) => (
        <Warning key={line} text={line} />
      ))}
    </View>
  );
}

function Warning({ text }: { text: string }) {
  return (
    <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
      <Icon icon={AlertTriangle} size={16} color={colors.terra600} />
      <Text variant="small" color={colors.terra600} style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}

function KmField({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (km: number) => void }) {
  const [textValue, setText] = useState(formatKm(value));
  // A chip (whole / a part) changed the km: show it (typing keeps its own text)
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (Number(textValue.replace(",", ".")) !== value) setText(formatKm(value));
  }
  return (
    <View style={{ flex: 1, gap: 4 }}>
      <Text variant="caption" color={colors.ink500}>
        {label}
      </Text>
      <Field
        value={textValue}
        keyboardType="decimal-pad"
        onChangeText={(raw) => {
          setText(raw);
          const parsed = Number(raw.replace(",", "."));
          if (Number.isFinite(parsed)) onChange(Math.max(0, Math.min(max, Math.round(parsed * 10) / 10)));
        }}
        onBlur={() => setText(formatKm(value))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.paper, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200, padding: 14, gap: 10 },
  warning: { backgroundColor: colors.terra100, borderRadius: radius.field, padding: 12, gap: 6 },
  step: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.chart100, alignItems: "center", justifyContent: "center" },
});
