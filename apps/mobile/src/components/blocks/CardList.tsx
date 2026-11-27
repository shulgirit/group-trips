import type { BlockConfig } from "@together/shared/layout/client";
import { colors, radius } from "@together/shared/tokens";
import { Image } from "expo-image";
import { ChevronRight } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { type BlockProps, BlockTitle, LayoutIcon, useLabel, useRunAction } from "./shared";

/** Cards with an image or icon, title and subtitle; tappable when they have an action. */
export function CardList({ config }: BlockProps<BlockConfig<"cardList">>) {
  const label = useLabel();
  const run = useRunAction();
  return (
    <View style={{ gap: 10 }}>
      <BlockTitle title={label(config.title)} />
      {config.items.map((item) => {
        const subtitle = label(item.subtitle);
        return (
          <Pressable
            key={item.id}
            accessibilityRole={item.action ? "button" : undefined}
            disabled={!item.action}
            onPress={() => run(item.action)}
            style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.chart100 }]}
          >
            {item.image ? (
              <Image source={item.image} style={styles.thumb} contentFit="cover" transition={150} />
            ) : (
              <View style={styles.icon}>
                <LayoutIcon name={item.icon ?? "star"} size={20} color={colors.ink700} />
              </View>
            )}
            <View style={{ flex: 1, gap: 2 }}>
              <Text weight="medium" numberOfLines={2}>
                {label(item.title)}
              </Text>
              {subtitle ? (
                <Text variant="small" color={colors.ink500} numberOfLines={3}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            {item.action ? <Icon icon={ChevronRight} size={16} color={colors.ink300} flip /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: 14, padding: 12, borderRadius: radius.card, backgroundColor: colors.paper, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200 },
  thumb: { width: 64, height: 64, borderRadius: 16, backgroundColor: colors.chart100 },
  icon: { width: 48, height: 48, borderRadius: 16, backgroundColor: colors.chart50, alignItems: "center", justifyContent: "center" },
});
