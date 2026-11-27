import type { BlockConfig } from "@together/shared/layout/client";
import { colors, radius } from "@together/shared/tokens";
import { Image } from "expo-image";
import { View } from "react-native";
import { Text } from "@/components/ui/Text";
import { type BlockProps, useLabel } from "./shared";

export function ImageBlock({ config }: BlockProps<BlockConfig<"image">>) {
  const label = useLabel();
  const caption = label(config.caption);
  return (
    <View style={{ gap: 8 }}>
      <Image
        source={config.url}
        accessibilityLabel={caption || undefined}
        style={{ width: "100%", aspectRatio: config.aspect ?? 1.5, borderRadius: radius.photo, backgroundColor: colors.chart100 }}
        contentFit="cover"
        transition={200}
      />
      {caption ? (
        <Text variant="small" color={colors.ink500}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
}
