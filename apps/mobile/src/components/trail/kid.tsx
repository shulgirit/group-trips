import type { StageStatus } from "@together/shared/route/index";
import { trailColors as k } from "@together/shared/tokens";
import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";

/**
 * Kid-friendly building blocks of the route screens (big touch targets, friendly colours): stage code boxes, pills,
 * selectable tiles, big buttons, the wizard's step bar.
 */

export const STATUS_TONE: Record<StageStatus, { bg: string; fg: string; border: string }> = {
  done: { bg: k.walked100, fg: k.walked700, border: k.walked },
  planned: { bg: k.planned100, fg: k.planned700, border: k.planned },
  free: { bg: k.ahead100, fg: k.ahead700, border: k.line },
};

/** The "4b" square of a stage, coloured by status. */
export function StageCode({ label, status, size = 54 }: { label: string; status: StageStatus; size?: number }) {
  const tone = STATUS_TONE[status];
  return (
    <View style={[styles.code, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: tone.bg }]}>
      <Text weight="semibold" color={tone.fg} style={{ fontSize: size * 0.33, lineHeight: size * 0.42 }}>
        {label}
      </Text>
    </View>
  );
}

type PillTone = "green" | "blue" | "orange" | "sand" | "dark";
const PILL: Record<PillTone, { bg: string; fg: string }> = {
  green: { bg: k.walked100, fg: k.walked700 },
  blue: { bg: k.planned100, fg: k.planned700 },
  orange: { bg: k.ahead100, fg: k.ahead700 },
  sand: { bg: k.sand, fg: k.ink },
  dark: { bg: k.ink, fg: "#ffffff" },
};

export function Pill({ label, tone = "sand", icon }: { label: string; tone?: PillTone; icon?: LucideIcon }) {
  const colors = PILL[tone];
  return (
    <View style={[styles.pill, { backgroundColor: colors.bg }]}>
      {icon ? <Icon icon={icon} size={14} color={colors.fg} /> : null}
      <Text variant="small" weight="medium" color={colors.fg}>
        {label}
      </Text>
    </View>
  );
}

/** A big selectable tile (wizard choices). */
export function Tile({
  label,
  sub,
  active,
  onPress,
  tone = "orange",
  icon,
  style,
  align = "center",
}: {
  label: string;
  sub?: string;
  active: boolean;
  onPress: () => void;
  tone?: "orange" | "green";
  icon?: LucideIcon;
  style?: ViewStyle;
  align?: "center" | "start";
}) {
  const on = tone === "green" ? { bg: k.walked100, border: k.walked, fg: k.walked700 } : { bg: k.ahead100, border: k.ahead, fg: k.ink };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        { alignItems: align === "center" ? "center" : "flex-start" },
        active ? { backgroundColor: on.bg, borderColor: on.border, borderWidth: 2 } : { backgroundColor: "#ffffff", borderColor: k.line, borderWidth: 1 },
        pressed && { opacity: 0.85 },
        style,
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {icon && active ? <Icon icon={icon} size={18} color={on.fg} /> : null}
        <Text weight={active ? "semibold" : "medium"} color={active ? on.fg : k.ink} align={align === "center" ? "center" : undefined} style={{ fontSize: 16 }}>
          {label}
        </Text>
      </View>
      {sub ? (
        <Text weight="semibold" color={k.ink} style={{ fontSize: 17 }}>
          {sub}
        </Text>
      ) : null}
    </Pressable>
  );
}

type BigTone = "dark" | "orange" | "green";
const BIG: Record<BigTone, { bg: string; fg: string; border?: string }> = {
  dark: { bg: k.ink, fg: "#ffffff" },
  orange: { bg: k.ahead100, fg: k.ahead700 },
  green: { bg: k.walked100, fg: k.walked700 },
};

/** A big, friendly button (56 pt). */
export function BigButton({ label, onPress, tone = "dark", icon, busy = false, disabled = false, height = 56, dashed = false, style }: { label: string; onPress: () => void; tone?: BigTone; icon?: LucideIcon; busy?: boolean; disabled?: boolean; height?: number; dashed?: boolean; style?: ViewStyle }) {
  const colors = BIG[tone];
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.big,
        { height, backgroundColor: colors.bg, opacity: disabled ? 0.5 : 1 },
        dashed && { borderWidth: 2, borderStyle: "dashed", borderColor: k.ahead },
        pressed && { transform: [{ scale: 0.985 }] },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={colors.fg} />
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          {icon ? <Icon icon={icon} size={dashed ? 26 : 20} color={colors.fg} /> : null}
          <Text weight="semibold" color={colors.fg} style={{ fontSize: dashed ? 18 : 17 }}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

/** The wizard's 3-step progress bar. */
export function StepBar({ step, label }: { step: 1 | 2 | 3; label: string }) {
  return (
    <View style={{ flexDirection: "row", gap: 6 }} accessibilityLabel={label}>
      {[1, 2, 3].map((index) => (
        <View key={index} style={{ width: 28, height: 6, borderRadius: 3, backgroundColor: index <= step ? k.ahead : k.line }} />
      ))}
    </View>
  );
}

/** A white rounded card. */
export function KCard({ children, style, border = true }: { children: ReactNode; style?: ViewStyle; border?: boolean }) {
  return <View style={[styles.card, border && { borderWidth: 1, borderColor: k.line }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  code: { alignItems: "center", justifyContent: "center" },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  tile: { minHeight: 60, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, justifyContent: "center", gap: 2 },
  big: { borderRadius: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  card: { backgroundColor: "#ffffff", borderRadius: 20, padding: 16, gap: 8 },
});
