import { fullScreenBlockOf, type LayoutScreenSpec, type ScreenBlock, screenBlockOf, type TabRoute, visibleBlocks } from "@together/shared/layout/client";
import { colors } from "@together/shared/tokens";
import type { ComponentType } from "react";
import { View } from "react-native";
import type { Edge } from "react-native-safe-area-context";
import { Block } from "@/components/blocks";
import { useLabel } from "@/components/blocks/shared";
import { Screen } from "@/components/ui/Screen";
import { Text } from "@/components/ui/Text";
import { useTripLayout } from "@/lib/layout";
import { useTrip } from "@/lib/trip";
import GuideScreen from "@/screens/trip/GuideScreen";
import MoreScreen from "@/screens/trip/MoreScreen";
import NowScreen from "@/screens/trip/NowScreen";
import PlacesScreen from "@/screens/trip/PlacesScreen";
import ScheduleScreen from "@/screens/trip/ScheduleScreen";

const MapScreen = () => <PlacesScreen initialView="map" />;

/** The app's original screens, as whole-screen blocks. */
export const BUILTIN_SCREENS: Record<ScreenBlock, ComponentType> = {
  now: NowScreen,
  guide: GuideScreen,
  schedule: ScheduleScreen,
  places: PlacesScreen,
  map: MapScreen,
  more: MoreScreen,
};

/** Which original screen each tab route showed before layouts (and still shows for every trip without one). */
const LEGACY_ROUTES: Record<TabRoute, ComponentType | null> = {
  index: NowScreen,
  guide: GuideScreen,
  schedule: ScheduleScreen,
  places: PlacesScreen,
  more: MoreScreen,
  tab1: null,
  tab2: null,
  tab3: null,
};

/**
 * What a tab route file renders. No layout → the original screen of that route, unchanged. With a layout → the
 * screen of the tab the layout put on this slot.
 */
export function TabSlot({ route }: { route: TabRoute }) {
  const layout = useTripLayout();
  const Legacy = LEGACY_ROUTES[route];
  const tab = layout?.tabs.find((candidate) => candidate.route === route);
  if (!tab) return Legacy ? <Legacy /> : null;
  return <ScreenContent screen={tab.screen} edges={["top"]} />;
}

/** A layout screen: an original screen when it is one, else its blocks. */
export function ScreenContent({ screen, edges, showTitle = true }: { screen: LayoutScreenSpec; edges: Edge[]; showTitle?: boolean }) {
  const builtin = screenBlockOf(screen);
  if (builtin) {
    const Builtin = BUILTIN_SCREENS[builtin];
    return <Builtin />;
  }
  return <FullScreenOrBlocks screen={screen} edges={edges} showTitle={showTitle} />;
}

/** A screen that is one full-screen block (the trail map) fills it edge to edge; any other is a scrolling page. */
function FullScreenOrBlocks({ screen, edges, showTitle }: { screen: LayoutScreenSpec; edges: Edge[]; showTitle: boolean }) {
  const layout = useTripLayout();
  const { me } = useTrip();
  const full = fullScreenBlockOf(screen);
  if (full) {
    const [visible] = visibleBlocks(screen, me.role, layout?.spec ?? null);
    return <View style={{ flex: 1, backgroundColor: colors.chart50 }}>{visible ? <Block block={visible} /> : null}</View>;
  }
  return <LayoutScreen screen={screen} edges={edges} showTitle={showTitle} />;
}

/** A screen of content blocks (hero, checklist, quiz…) on the sand ground. */
export function LayoutScreen({ screen, edges, showTitle }: { screen: LayoutScreenSpec; edges: Edge[]; showTitle: boolean }) {
  const layout = useTripLayout();
  const { me, config } = useTrip();
  const label = useLabel();
  const blocks = visibleBlocks(screen, me.role, layout?.spec ?? null);
  const title = label(screen.title);
  return (
    <Screen edges={edges}>
      {showTitle && title ? (
        <View style={{ gap: 4 }}>
          <Text variant="small" color={colors.ink500} numberOfLines={1}>
            {config.name}
          </Text>
          <Text variant="display">{title}</Text>
        </View>
      ) : null}
      {blocks.map((block) => (
        <Block key={block.id} block={block} />
      ))}
    </Screen>
  );
}
