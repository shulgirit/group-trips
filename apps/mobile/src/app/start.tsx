import { colors, glass, radius } from "@together/shared/tokens";
import { Image, type ImageSource } from "expo-image";
import { router } from "expo-router";
import { ArrowRight, ChevronLeft, ListChecks, Sparkles, type LucideIcon } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon } from "@/components/ui/Icon";
import { Screen } from "@/components/ui/Screen";
import { Text } from "@/components/ui/Text";
import { type TKey, useT } from "@/lib/i18n";

/** New trip: let the AI agent plan it from an idea, or set it up yourself when the dates and basics are known. */
export default function Start() {
  const t = useT();
  const card = (image: ImageSource, icon: LucideIcon, tag: TKey, title: TKey, text: TKey, href: "/plan" | "/new", primary: boolean) => (
    <Pressable accessibilityRole="button" accessibilityLabel={t(title)} onPress={() => router.replace(href)} style={({ pressed }) => [styles.card, pressed && { opacity: 0.93, transform: [{ scale: 0.99 }] }]}>
      <View style={styles.photo}>
        <Image source={image} style={StyleSheet.absoluteFill} contentFit="cover" />
        <View style={[styles.tag, primary && styles.tagPrimary]}>
          <Icon icon={icon} size={14} color={primary ? colors.night950 : colors.ink900} />
          <Text variant="caption" weight="semibold" color={primary ? colors.night950 : colors.ink900}>
            {t(tag)}
          </Text>
        </View>
      </View>
      <View style={styles.body}>
        <View style={{ flex: 1, gap: 6 }}>
          <Text variant="title">{t(title)}</Text>
          <Text variant="small" color={colors.ink700}>
            {t(text)}
          </Text>
        </View>
        <View style={[styles.go, primary && styles.goPrimary]}>
          <Icon icon={ArrowRight} size={20} color={primary ? colors.night950 : colors.ink900} flip />
        </View>
      </View>
    </Pressable>
  );
  return (
    <Screen>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} onPress={() => router.back()} style={styles.back}>
        <Icon icon={ChevronLeft} size={22} color={colors.ink900} flip />
      </Pressable>
      <Text variant="display" style={{ marginBottom: 6 }}>
        {t("creator.planner.startTitle")}
      </Text>
      {card(require("../../assets/onboarding/start-ai.webp"), Sparkles, "creator.planner.planTag", "creator.planner.planTitle", "creator.planner.planText", "/plan", true)}
      {card(require("../../assets/onboarding/start-manual.webp"), ListChecks, "creator.planner.manualTag", "creator.planner.manualTitle", "creator.planner.manualText", "/new", false)}
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: colors.paper, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.chart200 },
  card: { borderRadius: radius.photo, overflow: "hidden", backgroundColor: colors.paper, marginTop: 12, shadowColor: colors.ink900, shadowOpacity: 0.12, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 3 },
  photo: { height: 140, padding: 14, backgroundColor: colors.chart100 },
  tag: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: glass.bg, borderWidth: 1, borderColor: glass.border },
  tagPrimary: { backgroundColor: colors.brass500, borderColor: colors.brass500 },
  body: { flexDirection: "row", alignItems: "flex-end", gap: 14, paddingTop: 16, paddingBottom: 18, paddingStart: 20, paddingEnd: 16 },
  go: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: colors.chart50, borderWidth: 1, borderColor: colors.chart200 },
  goPrimary: { backgroundColor: colors.brass500, borderColor: colors.brass500 },
});
