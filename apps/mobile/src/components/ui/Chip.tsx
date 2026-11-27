import { colors, onDark, radius } from "@together/shared/tokens";
import { Pressable, StyleSheet } from "react-native";
import { Text } from "./Text";

export function Chip({ label, active = false, night = false, onPress }: { label: string; active?: boolean; /** On the dark invite screen: the original size and tones */ night?: boolean; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.chip, active ? styles.active : styles.idle, night && styles.night, night && !active && styles.nightIdle]}
    >
      <Text variant="small" weight="medium" color={active ? (night ? onDark : colors.paper) : colors.ink700}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: { minHeight: 44, paddingVertical: 8, paddingHorizontal: 16, borderRadius: radius.chip, alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth * 2 },
  idle: { backgroundColor: colors.paper, borderColor: colors.chart200 },
  active: { backgroundColor: colors.ink900, borderColor: colors.ink900 },
  night: { minHeight: 40 },
  nightIdle: { borderColor: "#d9ddd5" },
});
