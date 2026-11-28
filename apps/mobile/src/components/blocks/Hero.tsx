import type { BlockConfig } from "@together/shared/layout/client";
import { colors, glass, radius } from "@together/shared/tokens";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui/Text";
import { useTripLayout } from "@/lib/layout";
import { useTrip } from "@/lib/trip";
import { type BlockProps, useLabel } from "./shared";

/** A photo with a frosted title panel (the Now cover's look, inside a screen). */
export function Hero({ block, config }: BlockProps<BlockConfig<"hero">>) {
  const label = useLabel();
  const { config: trip } = useTrip();
  const layout = useTripLayout();
  const image = config.image ?? (config.useTripCover ? (layout?.spec.theme?.cover ?? trip.heroImage) : undefined);
  const subtitle = label(config.subtitle);
  return (
    <View style={[styles.hero, { minHeight: config.height ?? 220 }]}>
      {image ? <Image source={image} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} /> : null}
      <LinearGradient colors={["rgba(7,12,22,0.05)", "rgba(7,12,22,0.55)"]} style={StyleSheet.absoluteFill} />
      <View style={styles.panel}>
        {/* The route add-on's home cover ("home-hero") carries the trip's own name; its text is only a fallback */}
        <Text variant="title">{(block.id === "home-hero" && trip.name.trim()) || label(config.title)}</Text>
        {subtitle ? (
          <Text variant="small" color={colors.ink700}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: radius.photo, overflow: "hidden", backgroundColor: colors.route700, justifyContent: "flex-end", padding: 14 },
  panel: { gap: 4, padding: 16, borderRadius: radius.card, backgroundColor: glass.bg, borderWidth: 1, borderColor: glass.border },
});
