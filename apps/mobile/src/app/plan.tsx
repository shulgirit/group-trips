import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { colors, radius } from "@together/shared/tokens";
import { useMutation, useQuery } from "convex/react";
import { type Href, router } from "expo-router";
import { ChevronLeft, Sparkles } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Chip } from "@/components/ui/Chip";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Screen } from "@/components/ui/Screen";
import { Text } from "@/components/ui/Text";
import { errorReason } from "@/lib/convert";
import { track } from "@/lib/analytics";
import { type TKey, useLocale, useT } from "@/lib/i18n";

const EXAMPLES: TKey[] = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `creator.planner.ex${n}` as TKey);
const SHOWN = 4;

/** A few examples, a different handful each time "More ideas" is tapped */
const pick = (offset: number) => Array.from({ length: SHOWN }, (_, i) => EXAMPLES[(offset + i) % EXAMPLES.length]);
const PHASES = ["queued", "outline", "days", "places", "building"] as const;

/** Free text → a tentative trip. Starts the planner on the server and follows its progress. */
export default function Plan() {
  const t = useT();
  const { locale } = useLocale();
  const start = useMutation(api.planner.start);
  const quota = useQuery(api.planner.quota, {});
  const [text, setText] = useState("");
  const [runId, setRunId] = useState<Id<"planRuns"> | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const run = useQuery(api.planner.status, runId ? { runId } : "skip");

  const startedAt = useRef(0);
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (run?.status === "done" && run.tripId) router.replace(`/t/${run.tripId}` as Href);
    if (run && run.status !== "running" && runId && reported.current !== runId) {
      reported.current = runId;
      const seconds = startedAt.current ? Math.round((Date.now() - startedAt.current) / 1000) : null;
      if (run.status === "done") track("plan_finished", { seconds });
      else track("plan_failed", { stage: "run", reason: run.error ?? "unknown", seconds });
    }
  }, [run, runId]);

  const reasonText = (reason: string | null | undefined) =>
    reason === "plan_limit"
      ? t("creator.planner.limit")
      : reason === "trip_limit"
        ? t("creator.planner.tripLimit")
        : reason === "plan_running"
          ? t("creator.planner.running")
          : t("creator.planner.failed");

  async function go() {
    setError(null);
    setRunId(null);
    setStarting(true);
    try {
      setRunId(await start({ text, locale }));
      startedAt.current = Date.now();
      track("plan_started", { length: text.length, locale });
    } catch (err) {
      const reason = errorReason(err);
      track("plan_failed", { stage: "start", reason: reason ?? "unknown" });
      setError(reasonText(reason));
    } finally {
      setStarting(false);
    }
  }

  // A failed run goes back to the form with the reason shown (derived, not stored)
  const failed = run?.status === "failed";
  const working = runId !== null && !failed;
  const shown = error ?? (failed ? reasonText(run?.error) : null);
  const phase = (PHASES as readonly string[]).includes(run?.phase ?? "") ? (run?.phase as (typeof PHASES)[number]) : "queued";
  const detail = phase === "places" || phase === "days" ? (run?.detail ?? "") : "";

  return (
    <Screen>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} disabled={working} onPress={() => router.back()} style={[styles.back, working && { opacity: 0.3 }]}>
        <Icon icon={ChevronLeft} size={22} color={colors.ink900} flip />
      </Pressable>
      <Text variant="display">{t("creator.planner.title")}</Text>
      {working ? (
        <Card style={styles.progress}>
          <ActivityIndicator size="large" color={colors.brass500} />
          <Text variant="title" align="center">
            {t(`creator.planner.${phase}` as TKey, { detail })}
          </Text>
          <Text variant="small" color={colors.ink500} align="center">
            {t("creator.planner.note")}
          </Text>
        </Card>
      ) : (
        <>
          <Card style={styles.ask}>
            <Text weight="semibold">{t("creator.planner.label")}</Text>
            <Field large multiline value={text} onChangeText={setText} maxLength={1500} placeholder={t("creator.planner.placeholder")} style={styles.input} textAlignVertical="top" />
            <Text variant="small" color={colors.ink500}>
              {t("creator.planner.tip")}
            </Text>
          </Card>
          <View style={styles.examples}>
            {pick(offset).map((key) => (
              <Chip key={key} label={t(key)} onPress={() => setText(t(key))} />
            ))}
            <Chip label={t("creator.planner.moreIdeas")} onPress={() => setOffset((n) => (n + SHOWN) % EXAMPLES.length)} />
          </View>
          {shown && (
            <View style={styles.error}>
              <Text variant="small" weight="medium" color={colors.terra600}>
                {shown}
              </Text>
            </View>
          )}
          <Button tone="brass" size="lg" icon={Sparkles} label={t("creator.planner.go")} busy={starting} disabled={text.trim().length < 8 || quota?.left === 0 || quota?.tripLimit === true} onPress={go} />
          {quota?.tripLimit && !shown ? (
            <Text variant="small" weight="medium" color={colors.terra600} align="center">
              {t("creator.planner.tripLimit")}
            </Text>
          ) : null}
          {quota && (
            <Text variant="small" color={colors.ink500} align="center">
              {t("creator.planner.left", { n: quota.left })}
            </Text>
          )}
          <Text variant="small" color={colors.ink500} align="center">
            {t("creator.planner.note")}
          </Text>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  examples: { gap: 8, alignItems: "flex-start" },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: colors.paper, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.chart200 },
  ask: { padding: 16, gap: 10 },
  error: { backgroundColor: colors.terra100, borderRadius: radius.field, paddingVertical: 10, paddingHorizontal: 14 },
  input: { minHeight: 140 },
  progress: { paddingVertical: 36, paddingHorizontal: 24, gap: 16, alignItems: "center", marginTop: 20, borderRadius: radius.photo },
});
