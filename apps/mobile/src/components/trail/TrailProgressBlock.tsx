import type { BlockConfig } from "@together/shared/layout/client";
import { allBadges, type BadgeIcon, earnedBadges, regionName, type RouteBadge, type RoutePack } from "@together/shared/route/index";
import { colors, familyColors, radius } from "@together/shared/tokens";
import { Award, ChevronRight, Flag, Flashlight, Footprints, Map as MapIcon, Medal, Mountain, Stamp, Star, Sun, Trophy, type LucideIcon } from "lucide-react-native";
import { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ProgressBar } from "@/components/blocks/progress";
import { type BlockProps, BlockTitle, useLabel, useRunAction } from "@/components/blocks/shared";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useTrip } from "@/lib/trip";
import { RegionBars } from "./RegionBars";
import { formatKm, useTrailText, useTrailView, walkerBoard } from "./useTrail";

export const BADGE_ICONS: Record<BadgeIcon, LucideIcon> = {
  stamp: Stamp,
  cave: Flashlight,
  footprints: Footprints,
  boot: Footprints,
  mountain: Mountain,
  medal: Medal,
  trophy: Trophy,
  cactus: Sun,
  ladder: Award,
  flag: Flag,
  map: MapIcon,
  star: Star,
};

/** Total km and %, optional region bars, the family leaderboard and badges (kid-friendly). */
export function TrailProgressBlock({ config }: BlockProps<BlockConfig<"trailProgress">>) {
  const text = useTrailText();
  const { t } = text;
  const label = useLabel();
  const runAction = useRunAction();
  const { me } = useTrip();
  const view = useTrailView();
  const myFamily = me.familyId;
  const familyView = useTrailView(myFamily);
  const earned = useMemo(() => new Set(view ? earnedBadges(view.state.pack, view.groupProgress, view.stages).map((badge) => badge.id) : []), [view]);
  const mineEarned = useMemo(() => (familyView && myFamily ? earnedBadges(familyView.state.pack, familyView.progress, familyView.stages).length : 0), [familyView, myFamily]);
  const walkers = useMemo(() => (view && config.leaderboard ? walkerBoard(view.state, view.stages) : []), [view, config.leaderboard]);
  if (!view) return null;
  const { groupProgress: progress, state } = view;

  return (
    <View style={{ gap: 10 }}>
      <BlockTitle title={label(config.title)} />
      <View style={styles.surface}>
        <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
          <Text variant="display">{progress.percent}%</Text>
          <Text variant="small" color={colors.ink500}>
            {t("trail.kmOf", { done: formatKm(progress.doneKm), total: formatKm(progress.totalKm) })}
          </Text>
        </View>
        <ProgressBar percent={progress.percent} />
        <Text variant="small" color={colors.ink500}>
          {progress.doneKm > 0 ? t("trail.progress.segments", { done: progress.completeSegments, total: progress.segmentCount }) : t("trail.progress.empty")}
        </Text>
        {myFamily && familyView ? (
          <Text variant="caption" color={colors.route700}>
            {t("trail.progress.mine")}: {t("trail.progress.familyRow", { km: formatKm(familyView.progress.doneKm), segments: familyView.progress.completeSegments })}
            {mineEarned ? ` · ${mineEarned} ${t("trail.progress.badges")}` : ""}
          </Text>
        ) : null}
      </View>

      {config.badges && <Badges pack={state.pack} earned={earned} compact={!config.regions} />}

      {config.regions && (
        <View style={{ gap: 10 }}>
          <Text variant="headline" weight="semibold">
            {t("trail.progress.regions")}
          </Text>
          <View style={styles.surface}>
            <RegionBars pack={state.pack} progress={progress} />
          </View>
        </View>
      )}

      {config.leaderboard && state.leaderboard.length > 0 && (
        <View style={{ gap: 10 }}>
          <Text variant="headline" weight="semibold">
            {t("trail.progress.leaderboard")}
          </Text>
          <View style={[styles.surface, { padding: 0, gap: 0 }]}>
            {state.leaderboard.map((row, index) => (
              <View key={row.familyId} style={[styles.boardRow, index < state.leaderboard.length - 1 && styles.divider, row.familyId === myFamily && { backgroundColor: colors.route100 }]}>
                <Text weight="semibold" color={colors.ink500} style={{ width: 22 }}>
                  {index + 1}
                </Text>
                <View style={[styles.dot, { backgroundColor: familyColors[row.color] ?? colors.route500 }]} />
                <Text weight="medium" style={{ flex: 1 }} numberOfLines={1}>
                  {row.name}
                </Text>
                <Text variant="small" color={colors.ink500}>
                  {t("trail.progress.familyRow", { km: formatKm(row.km), segments: row.segments })}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Every walker's own km (kids collect their own stamps) */}
      {config.leaderboard && (
        <View style={{ gap: 10 }}>
          <Text variant="headline" weight="semibold">
            {t("trail.walkers.title")}
          </Text>
          {walkers.length === 0 ? (
            <Text variant="small" color={colors.ink500}>
              {t("trail.walkers.empty")}
            </Text>
          ) : (
            <View style={[styles.surface, { padding: 0, gap: 0 }]}>
              {walkers.map((row, index) => (
                <View key={row.person.id} style={[styles.boardRow, index < walkers.length - 1 && styles.divider]}>
                  <Text weight="semibold" color={colors.ink500} style={{ width: 22 }}>
                    {index + 1}
                  </Text>
                  <View style={{ flex: 1 }}>
                    <Text weight="medium" numberOfLines={1}>
                      {row.person.name}
                    </Text>
                    <Text variant="caption" color={colors.ink500} numberOfLines={1}>
                      {row.person.familyName}
                    </Text>
                  </View>
                  <Text variant="small" color={colors.ink500}>
                    {t("trail.walkers.row", { km: formatKm(row.km), stages: row.stages })}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>
      )}

      {config.more && (
        <Pressable accessibilityRole="button" onPress={() => runAction({ kind: "screen", screen: config.more!.screen })} style={styles.more}>
          <Text weight="medium" color={colors.route700} style={{ flex: 1 }}>
            {label(config.more.label)}
          </Text>
          <Icon icon={ChevronRight} size={18} color={colors.route700} flip />
        </Pressable>
      )}
    </View>
  );
}

/** Earned badges in colour, the rest faded (compact: only earned ones, in one scrolling line). */
function Badges({ pack, earned, compact }: { pack: RoutePack; earned: Set<string>; compact: boolean }) {
  const text = useTrailText();
  const all = allBadges(pack);
  const shown = compact ? all.filter((badge) => earned.has(badge.id)) : all;
  if (!shown.length) return null;
  const body = shown.map((badge) => <BadgeTile key={badge.id} badge={badge} on={earned.has(badge.id)} title={badgeTitle(text.t, pack, text.locale, badge)} />);
  return (
    <View style={{ gap: 8 }}>
      <Text variant="headline" weight="semibold">
        {text.t("trail.progress.badges")}
      </Text>
      {compact ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {body}
        </ScrollView>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>{body}</View>
      )}
    </View>
  );
}

export function badgeTitle(t: ReturnType<typeof useTrailText>["t"], pack: RoutePack, locale: string, badge: RouteBadge): string {
  if (badge.region) return t("trail.badge.regionDone", { region: regionName(pack, badge.region, locale) });
  return t(`trail.badge.${badge.id as BadgeKey}`);
}
/** The non-region badges (trail.badge.*); region badges use trail.badge.regionDone. */
type BadgeKey =
  | "firstSteps"
  | "firstSegment"
  | "km10"
  | "km50"
  | "km100"
  | "km250"
  | "km500"
  | "segments10"
  | "pct25"
  | "pct50"
  | "pct75"
  | "pct100"
  | "desertWalker"
  | "ladderHero"
  | "startPoint"
  | "finishLine"
  | "firstStage"
  | "stages5"
  | "stages10"
  | "stages25"
  | "stages50"
  | "caveExplorer";

function BadgeTile({ badge, on, title }: { badge: RouteBadge; on: boolean; title: string }) {
  return (
    <View style={[styles.badge, !on && { opacity: 0.35 }]} accessibilityLabel={title}>
      <View style={[styles.badgeIcon, { backgroundColor: on ? (badge.region ? colors.route500 : colors.brass500) : colors.chart200 }]}>
        <Icon icon={BADGE_ICONS[badge.icon]} size={22} color={colors.paper} />
      </View>
      <Text variant="caption" weight="medium" align="center" numberOfLines={2}>
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  surface: { backgroundColor: colors.paper, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200, padding: 16, gap: 8, overflow: "hidden" },
  boardRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.chart200 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  more: { flexDirection: "row", alignItems: "center", minHeight: 48, paddingHorizontal: 16, borderRadius: radius.card, backgroundColor: colors.route100 },
  badge: { width: 84, alignItems: "center", gap: 6 },
  badgeIcon: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
});
