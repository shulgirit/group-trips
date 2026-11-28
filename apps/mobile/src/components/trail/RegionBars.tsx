import { regionName, type RoutePack, type RouteProgress } from "@together/shared/route/index";
import { colors } from "@together/shared/tokens";
import { Check } from "lucide-react-native";
import { View } from "react-native";
import { ProgressBar } from "@/components/blocks/progress";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useLocale, useT } from "@/lib/i18n";
import { formatKm } from "./useTrail";

/** One bar per region of the route, in walking order: km walked of the region's total. */
export function RegionBars({ pack, progress }: { pack: RoutePack; progress: RouteProgress }) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <View style={{ gap: 14 }}>
      {progress.regions.map((region) => (
        <View key={region.region} style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {region.complete ? <Icon icon={Check} size={15} color={colors.route500} /> : null}
            <Text variant="small" weight="medium" style={{ flex: 1 }} numberOfLines={1}>
              {regionName(pack, region.region, locale)}
            </Text>
            <Text variant="caption" color={colors.ink500}>
              {t("trail.kmOf", { done: formatKm(region.doneKm), total: formatKm(region.totalKm) })}
            </Text>
          </View>
          <ProgressBar percent={region.percent} />
        </View>
      ))}
    </View>
  );
}
