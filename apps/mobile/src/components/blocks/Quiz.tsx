import { api } from "@together/backend/api";
import type { BlockConfig, Label } from "@together/shared/layout/client";
import { colors, radius } from "@together/shared/tokens";
import { useMutation } from "convex/react";
import { Check, X } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useT } from "@/lib/i18n";
import { useTrip } from "@/lib/trip";
import { ResetButton, useBlockState } from "./progress";
import { type BlockProps, BlockTitle, useLabel } from "./shared";

/** Questions as published to phones: the right answer stays on the server until you answer. */
type Question = { id: string; prompt: Label; options: Label[]; points?: number };

/**
 * One question at a time, one try each; the server scores it and reveals the right answer. Kids can play.
 * Scores feed the Leaderboard block.
 */
export function Quiz({ block, config }: BlockProps<Omit<BlockConfig<"quiz">, "questions"> & { questions: Question[] }>) {
  const t = useT();
  const label = useLabel();
  const { id: tripId } = useTrip();
  const state = useBlockState(block.id);
  const answer = useMutation(api.layouts.answer);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState("");
  if (state === null) return null;

  const answers = new Map((state?.entries ?? []).map((entry) => [entry.key, entry]));
  const points = (state?.entries ?? []).reduce((sum, entry) => sum + entry.points, 0);
  const current = config.questions.find((question) => !answers.has(question.id)) ?? null;
  // The latest answered question: its result shows above the next one
  const last = [...config.questions].reverse().find((question) => answers.has(question.id));

  async function choose(question: Question, index: number) {
    setBusy(index);
    setError("");
    try {
      await answer({ tripId, blockId: block.id, questionId: question.id, answer: index });
    } catch {
      setError(t("layout.failed"));
    } finally {
      setBusy(null);
    }
  }

  const lastEntry = last ? answers.get(last.id) : undefined;
  return (
    <View style={{ gap: 10 }}>
      <BlockTitle title={label(config.title)} trailing={state?.canReset ? <ResetButton blockId={block.id} /> : undefined} />
      <Card style={{ padding: 18, gap: 14 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
          <Text variant="small" color={colors.ink500}>
            {current ? t("layout.quiz.question", { index: config.questions.indexOf(current) + 1, total: config.questions.length }) : t("layout.quiz.done")}
          </Text>
          <Text variant="small" weight="semibold" color={colors.brass700}>
            {t("layout.quiz.score", { points })}
          </Text>
        </View>

        {/* The result of the previous answer */}
        {last && lastEntry && (
          <View style={[styles.result, lastEntry.correct ? styles.resultOk : styles.resultNo]}>
            <Icon icon={lastEntry.correct ? Check : X} size={16} color={lastEntry.correct ? colors.route700 : colors.terra600} />
            <Text variant="small" weight="medium" color={lastEntry.correct ? colors.route700 : colors.terra600} style={{ flex: 1 }}>
              {lastEntry.correct
                ? t("layout.quiz.correct")
                : t("layout.quiz.wrong", { answer: lastEntry.rightAnswer !== null ? label(last.options[lastEntry.rightAnswer]) : "" })}
            </Text>
          </View>
        )}

        {current && (
          <>
            <Text variant="headline" weight="medium">
              {label(current.prompt)}
            </Text>
            <View style={{ gap: 8 }}>
              {current.options.map((option, index) => (
                <Pressable
                  key={index}
                  accessibilityRole="button"
                  disabled={busy !== null || state === undefined}
                  onPress={() => void choose(current, index)}
                  style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.chart100 }, busy === index && { borderColor: colors.ink900 }]}
                >
                  <Text weight="medium">{label(option)}</Text>
                </Pressable>
              ))}
            </View>
          </>
        )}
        {error ? (
          <Text variant="small" color={colors.terra600}>
            {error}
          </Text>
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  option: { minHeight: 50, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 12, borderRadius: radius.field, borderWidth: 1.5, borderColor: colors.chart200, backgroundColor: colors.paper },
  result: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: radius.field },
  resultOk: { backgroundColor: colors.route100 },
  resultNo: { backgroundColor: colors.terra100 },
});
