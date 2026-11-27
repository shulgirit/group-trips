import type { BlockConfig } from "@together/shared/layout/client";
import { colors, radius } from "@together/shared/tokens";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/Text";
import { type BlockProps, LayoutIcon, useLabel, useRunAction } from "./shared";

/** Up to four square shortcuts in a row (like the Now screen's quick actions). */
export function ButtonRow({ config }: BlockProps<BlockConfig<"buttonRow">>) {
  const label = useLabel();
  const run = useRunAction();
  return (
    <View style={styles.row}>
      {config.buttons.map((button, index) => (
        <Pressable key={index} accessibilityRole="button" onPress={() => run(button.action)} style={({ pressed }) => [styles.tile, pressed && { opacity: 0.85 }]}>
          <View style={styles.icon}>
            <LayoutIcon name={button.icon ?? "star"} size={20} color={colors.ink900} />
          </View>
          <Text variant="caption" weight="medium" align="center" numberOfLines={2}>
            {label(button.label)}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 10 },
  tile: { flex: 1, alignItems: "center", gap: 8, paddingVertical: 14, paddingHorizontal: 6, borderRadius: radius.card, backgroundColor: colors.paper, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200 },
  icon: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.chart50, alignItems: "center", justifyContent: "center" },
});
