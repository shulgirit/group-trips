import { api } from "@together/backend/api";
import type { BlockConfig } from "@together/shared/layout/client";
import { colors, familyColors, radius } from "@together/shared/tokens";
import { useQuery } from "convex/react";
import { Trophy } from "lucide-react-native";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useT } from "@/lib/i18n";
import { useTrip } from "@/lib/trip";
import { type BlockProps, BlockTitle, useLabel } from "./shared";

const MEDALS = [colors.brass500, colors.ink300, colors.terra500];

function useBoard(blockId: string) {
  const { id: tripId } = useTrip();
  try {
    return useQuery(api.layouts.leaderboard, { tripId, blockId });
  } catch {
    return null;
  }
}

/** Points from the layout's quiz / bingo blocks, by person or family (live). */
export function Leaderboard({ block, config }: BlockProps<BlockConfig<"leaderboard">>) {
  const t = useT();
  const label = useLabel();
  const board = useBoard(block.id);
  if (board === null) return null;
  return (
    <View style={{ gap: 10 }}>
      <BlockTitle title={label(config.title)} />
      <View style={styles.surface}>
        {board === undefined ? (
          <ActivityIndicator color={colors.ink500} style={{ padding: 20 }} />
        ) : board.length === 0 ? (
          <View style={{ padding: 18, alignItems: "center", gap: 8 }}>
            <Icon icon={Trophy} size={24} color={colors.ink300} />
            <Text variant="small" color={colors.ink500} align="center">
              {t("layout.leaderboard.empty")}
            </Text>
          </View>
        ) : (
          board.map((entry, index) => (
            <View key={entry.key} style={[styles.row, index < board.length - 1 && styles.divider, entry.isMine && { backgroundColor: colors.brass100 }]}>
              <View style={[styles.rank, { backgroundColor: index < 3 ? MEDALS[index] : colors.chart100 }]}>
                <Text variant="caption" weight="semibold" color={index < 3 ? colors.paper : colors.ink700}>
                  {index + 1}
                </Text>
              </View>
              {entry.color ? <View style={[styles.dot, { backgroundColor: familyColors[entry.color] ?? colors.route500 }]} /> : null}
              <Text weight={entry.isMine ? "semibold" : "medium"} style={{ flex: 1 }} numberOfLines={1}>
                {entry.isMine ? `${entry.name} · ${t("layout.leaderboard.you")}` : entry.name}
              </Text>
              <Text weight="semibold" style={{ fontVariant: ["tabular-nums"] }}>
                {t("layout.leaderboard.points", { points: entry.points })}
              </Text>
            </View>
          ))
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  surface: { backgroundColor: colors.paper, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 10 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.chart200 },
  rank: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
