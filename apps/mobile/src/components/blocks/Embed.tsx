import type { BlockConfig } from "@together/shared/layout/client";
import { colors, radius } from "@together/shared/tokens";
import { Image } from "expo-image";
import * as WebBrowser from "expo-web-browser";
import { ExternalLink } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useT } from "@/lib/i18n";
import { type BlockProps, useLabel } from "./shared";

/** A web page as a card: opens in the in-app browser (never an embedded web view). */
export function Embed({ config }: BlockProps<BlockConfig<"embed">>) {
  const t = useT();
  const label = useLabel();
  const description = label(config.description);
  const host = (() => {
    try {
      return new URL(config.url).host;
    } catch {
      return "";
    }
  })();
  return (
    <Pressable accessibilityRole="link" onPress={() => void WebBrowser.openBrowserAsync(config.url).catch(() => undefined)} style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}>
      {config.image ? <Image source={config.image} style={styles.image} contentFit="cover" transition={150} /> : null}
      <View style={{ padding: 16, gap: 4 }}>
        <Text variant="headline" weight="medium">
          {label(config.title)}
        </Text>
        {description ? (
          <Text variant="small" color={colors.ink500}>
            {description}
          </Text>
        ) : null}
        <View style={styles.open}>
          <Icon icon={ExternalLink} size={14} color={colors.brass700} />
          <Text variant="small" weight="medium" color={colors.brass700}>
            {host ? `${t("layout.open")} · ${host}` : t("layout.open")}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, overflow: "hidden", backgroundColor: colors.paper, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200 },
  image: { width: "100%", aspectRatio: 2, backgroundColor: colors.chart100 },
  open: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
});
