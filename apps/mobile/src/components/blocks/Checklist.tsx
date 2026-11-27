import type { BlockConfig } from "@together/shared/layout/client";
import { colors, radius } from "@together/shared/tokens";
import { Check } from "lucide-react-native";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useT } from "@/lib/i18n";
import { ProgressBar, ResetButton, useBlockState, useToggle } from "./progress";
import { type BlockProps, BlockTitle, useLabel } from "./shared";

/** Tick-off items, personal / per family / shared by the trip (block config). */
export function Checklist({ block, config }: BlockProps<BlockConfig<"checklist">>) {
  const t = useT();
  const label = useLabel();
  const state = useBlockState(block.id);
  const { run, busyKey, error } = useToggle(block.id);
  if (state === null) return null;
  const done = new Set((state?.entries ?? []).filter((entry) => entry.done).map((entry) => entry.key));
  const total = config.items.length;
  const count = config.items.filter((item) => done.has(item.id)).length;
  const scopeLabel = t(config.scope === "user" ? "layout.checklist.mine" : config.scope === "family" ? "layout.checklist.family" : "layout.checklist.trip");

  return (
    <View style={{ gap: 10 }}>
      <BlockTitle title={label(config.title) || scopeLabel} trailing={state?.canReset && config.scope !== "user" ? <ResetButton blockId={block.id} /> : undefined} />
      <View style={styles.surface}>
        <View style={{ padding: 14, gap: 8 }}>
          <Text variant="small" color={colors.ink500}>
            {t("layout.checklist.progress", { done: count, total })}
          </Text>
          <ProgressBar percent={total ? (count / total) * 100 : 0} />
        </View>
        {config.items.map((item, index) => {
          const checked = done.has(item.id);
          const busy = busyKey === item.id;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked, disabled: !state?.canEdit }}
              disabled={!state?.canEdit || busy}
              onPress={() => void run(item.id, !checked)}
              style={({ pressed }) => [styles.row, index === config.items.length - 1 ? null : styles.divider, pressed && { backgroundColor: colors.chart100 }]}
            >
              <View style={[styles.box, checked && styles.boxOn]}>
                {busy ? <ActivityIndicator size="small" color={checked ? colors.paper : colors.ink500} /> : checked ? <Icon icon={Check} size={15} color={colors.paper} /> : null}
              </View>
              <Text style={{ flex: 1 }} color={checked ? colors.ink500 : colors.ink900}>
                {label(item.label)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <Text variant="small" color={colors.terra600}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  surface: { backgroundColor: colors.paper, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 10 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.chart200 },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 1.5, borderColor: colors.chart300, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: colors.route500, borderColor: colors.route500 },
});
