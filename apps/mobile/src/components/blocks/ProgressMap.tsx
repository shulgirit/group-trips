import { type BlockConfig, earnedBadges, percentDone, projectRegions } from "@together/shared/layout/client";
import { colors, radius } from "@together/shared/tokens";
import { Award, Check } from "lucide-react-native";
import { useMemo, useState } from "react";
import { type LayoutChangeEvent, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useT } from "@/lib/i18n";
import { ProgressBar, ResetButton, useBlockState, useToggle } from "./progress";
import { type BlockProps, BlockTitle, useLabel } from "./shared";

const MAP_HEIGHT = 300;

/**
 * A multi-stage route (e.g. the Israel National Trail) drawn from the layout's geometry with react-native-svg:
 * done sections in route green, the rest in sand. Tap a section (or its row) to mark it, when allowed.
 */
export function ProgressMap({ block, config }: BlockProps<BlockConfig<"progressMap">>) {
  const t = useT();
  const label = useLabel();
  const state = useBlockState(block.id);
  const { run, busyKey, error } = useToggle(block.id);
  const [width, setWidth] = useState(0);
  const projected = useMemo(() => (width ? projectRegions(config.regions, width, MAP_HEIGHT, 18) : []), [config.regions, width]);
  if (state === null) return null;
  const done = new Set((state?.entries ?? []).filter((entry) => entry.done).map((entry) => entry.key));
  const count = config.regions.filter((region) => done.has(region.id)).length;
  const percent = percentDone(count, config.regions.length);
  const badges = earnedBadges(config.badges, percent);
  const canEdit = Boolean(state?.canEdit);
  const toggle = (id: string) => canEdit && busyKey === null && void run(id, !done.has(id));
  const motivation = label(config.motivation);

  return (
    <View style={{ gap: 10 }}>
      <BlockTitle title={label(config.title)} trailing={state?.canReset ? <ResetButton blockId={block.id} /> : undefined} />
      <View style={styles.surface}>
        <View style={{ padding: 16, gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
            <Text variant="display">{t("layout.progress.percent", { percent })}</Text>
            <Text variant="small" color={colors.ink500}>
              {t("layout.progress.sections", { done: count, total: config.regions.length })}
            </Text>
          </View>
          <ProgressBar percent={percent} />
          {motivation ? (
            <Text variant="small" color={colors.brass700}>
              {motivation}
            </Text>
          ) : null}
        </View>

        {/* The map itself: west is left in every language (a map doesn't mirror) */}
        <View style={styles.map} onLayout={(event: LayoutChangeEvent) => setWidth(Math.round(event.nativeEvent.layout.width))}>
          {width > 0 && (
            <Svg width={width} height={MAP_HEIGHT}>
              {projected.map((region) => {
                const on = done.has(region.id);
                if (region.kind === "point")
                  return <Circle key={region.id} cx={region.x} cy={region.y} r={9} fill={on ? colors.route500 : colors.paper} stroke={on ? colors.route700 : colors.chart300} strokeWidth={2} onPress={() => toggle(region.id)} />;
                if (region.kind === "line")
                  return (
                    <Path key={region.id} d={region.d} fill="none" stroke={on ? colors.route500 : colors.chart300} strokeWidth={on ? 7 : 5} strokeLinecap="round" strokeLinejoin="round" onPress={() => toggle(region.id)} />
                  );
                return <Path key={region.id} d={region.d} fill={on ? colors.route300 : colors.chart100} stroke={on ? colors.route700 : colors.chart300} strokeWidth={1.5} onPress={() => toggle(region.id)} />;
              })}
            </Svg>
          )}
        </View>

        {config.regions.map((region, index) => {
          const on = done.has(region.id);
          return (
            <Pressable
              key={region.id}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: !canEdit }}
              disabled={!canEdit || busyKey !== null}
              onPress={() => toggle(region.id)}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.chart100 }]}
            >
              <View style={[styles.step, on && styles.stepOn]}>
                {on ? <Icon icon={Check} size={13} color={colors.paper} /> : <Text variant="caption" weight="semibold" color={colors.ink500}>{index + 1}</Text>}
              </View>
              <Text style={{ flex: 1 }} color={on ? colors.ink900 : colors.ink700} weight={on ? "medium" : "regular"}>
                {label(region.label)}
              </Text>
            </Pressable>
          );
        })}
        <Text variant="caption" color={colors.ink500} style={{ padding: 14, paddingTop: 4 }}>
          {canEdit ? t("layout.progress.tapToMark") : t("layout.progress.organizersMark")}
        </Text>
      </View>

      {badges.length > 0 && (
        <View style={styles.badges}>
          {badges.map((badge) => (
            <View key={badge.percent} style={styles.badge}>
              <Icon icon={Award} size={16} color={colors.brass700} />
              <Text variant="small" weight="medium" color={colors.brass700}>
                {label(badge.label)}
              </Text>
            </View>
          ))}
        </View>
      )}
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
  map: { height: MAP_HEIGHT, backgroundColor: colors.chart50, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200, direction: "ltr" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 14, paddingVertical: 8 },
  step: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: colors.chart300, alignItems: "center", justifyContent: "center" },
  stepOn: { backgroundColor: colors.route500, borderColor: colors.route500 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  badge: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.brass100, borderWidth: 1, borderColor: colors.brass300 },
});
