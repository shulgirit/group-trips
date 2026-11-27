import { type Feature, featureOn, visibleMoreMenu } from "@together/shared/layout/client";
import { colors, radius } from "@together/shared/tokens";
import { type Href, router } from "expo-router";
import { ChevronRight, LayoutGrid, Settings, Ticket, UserPlus, UserRound, Users, UsersRound, Vote, Wallet } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { Group, Row } from "@/components/more/Row";
import { GuideAvatar } from "@/components/trips/GuideAvatar";
import { Icon } from "@/components/ui/Icon";
import { Screen } from "@/components/ui/Screen";
import { Text } from "@/components/ui/Text";
import { lucideFor, useLabel, useRunAction } from "@/components/blocks/shared";
import { useT } from "@/lib/i18n";
import { type TripLayoutState, useTripLayout, useTripPath } from "@/lib/layout";
import { useMembers, useTrip } from "@/lib/trip";

/** More: the trip's other tools, then account and app. */
export default function More() {
  const t = useT();
  const { id, doc, config, isAdmin, avatarUrl } = useTrip();
  const members = useMembers();
  const layout = useTripLayout();
  const tripPath = useTripPath();
  // tripPath leaves every path as is without a layout; with one, a Guide that isn't a tab opens as a page
  const go = (path: string) => router.push(`/t/${id}${tripPath(path)}` as Href);
  const avatar = doc.ai.avatar?.kind === "bot" ? `bot:${doc.ai.avatar.id}` : avatarUrl;

  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <Text variant="small" color={colors.ink500} numberOfLines={1}>
          {config.name}
        </Text>
        <Text variant="display">{t("settings.more.title")}</Text>
      </View>

      {/* The guide: the one brass moment on this page */}
      {featureOn(layout?.spec, "guide") && (
      <Pressable accessibilityRole="button" onPress={() => go("/guide")} style={({ pressed }) => [styles.guide, pressed && { opacity: 0.9 }]}>
        <GuideAvatar avatar={avatar} emoji={config.ai.moreEmoji} size={48} />
        <View style={{ flex: 1 }}>
          <Text variant="headline" weight="medium" numberOfLines={1}>
            {config.ai.moreLabel}
          </Text>
          <Text variant="small" color={colors.ink500}>
            {t("settings.more.aiDescription")}
          </Text>
        </View>
        <Icon icon={ChevronRight} size={18} color={colors.brass700} flip />
      </Pressable>
      )}

      {/* Trip Layouts: the trip's own tool rows; every trip without a layout keeps the group below */}
      {layout ? <LayoutTripRows layout={layout} go={go} /> : (
      <Group title={t("settings.more.groupTrip")}>
        <Row icon={Vote} label={t("settings.more.polls")} description={t("settings.more.pollsDescription")} onPress={() => go("/polls")} />
        <Row icon={Wallet} label={t("settings.more.expenses")} description={t("settings.more.expensesDescription")} onPress={() => go("/expenses")} />
        <Row icon={Users} label={config.group.moreLabel} description={config.group.moreDescription} onPress={() => go("/families")} />
        <Row
          icon={Ticket}
          label={t("settings.more.documents")}
          description={t("settings.more.documentsDescription")}
          onPress={() => go("/documents")}
          last={!isAdmin}
        />
        {isAdmin && <Row icon={UserPlus} label={t("product.admin.inviteTitle")} description={t("settings.invite.lead")} onPress={() => go("/invites")} />}
        {isAdmin && (
          <Row
            icon={UsersRound}
            label={t("product.admin.members", { count: members?.length ?? 0 })}
            onPress={() => go("/members")}
            last
          />
        )}
      </Group>
      )}

      <Group title={t("settings.more.groupApp")}>
        <Row icon={Settings} label={t("settings.title")} description={t("settings.more.settingsDescription")} onPress={() => go("/settings")} />
        <Row icon={LayoutGrid} label={t("settings.more.myTrips")} description={t("settings.more.myTripsDescription")} onPress={() => router.replace("/trips")} />
        <Row icon={UserRound} label={t("product.account.title")} onPress={() => router.push("/account")} last />
      </Group>

    </Screen>
  );
}

/**
 * With a layout: its own More sections (spec.moreMenu, role-filtered), or the usual trip tools minus the features the
 * layout turned off. Settings / My trips / Account below always stay.
 */
function LayoutTripRows({ layout, go }: { layout: TripLayoutState; go: (path: string) => void }) {
  const t = useT();
  const label = useLabel();
  const run = useRunAction();
  const { config, isAdmin } = useTrip();
  const members = useMembers();
  const sections = visibleMoreMenu(layout.spec, layout.role);
  if (sections) {
    return (
      <>
        {sections.map((section) => (
          <Group key={section.id} title={label(section.title) || undefined}>
            {section.rows.map((row, index) => (
              <Row
                key={row.id}
                icon={lucideFor(row.icon)}
                label={label(row.label)}
                description={label(row.description) || undefined}
                onPress={() => run(row.action)}
                last={index === section.rows.length - 1}
              />
            ))}
          </Group>
        ))}
      </>
    );
  }
  const on = (feature: Feature) => featureOn(layout.spec, feature);
  const rows = [
    on("polls") && { key: "polls", icon: Vote, label: t("settings.more.polls"), description: t("settings.more.pollsDescription"), path: "/polls" },
    on("expenses") && { key: "expenses", icon: Wallet, label: t("settings.more.expenses"), description: t("settings.more.expensesDescription"), path: "/expenses" },
    on("families") && { key: "families", icon: Users, label: config.group.moreLabel, description: config.group.moreDescription, path: "/families" },
    on("documents") && { key: "documents", icon: Ticket, label: t("settings.more.documents"), description: t("settings.more.documentsDescription"), path: "/documents" },
    isAdmin && { key: "invites", icon: UserPlus, label: t("product.admin.inviteTitle"), description: t("settings.invite.lead"), path: "/invites" },
    isAdmin && { key: "members", icon: UsersRound, label: t("product.admin.members", { count: members?.length ?? 0 }), description: undefined, path: "/members" },
  ].filter((row) => row !== false);
  if (!rows.length) return null;
  return (
    <Group title={t("settings.more.groupTrip")}>
      {rows.map((row, index) => (
        <Row key={row.key} icon={row.icon} label={row.label} description={row.description} onPress={() => go(row.path)} last={index === rows.length - 1} />
      ))}
    </Group>
  );
}

const styles = StyleSheet.create({
  guide: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 14,
    borderRadius: radius.card,
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderColor: colors.brass300,
  },
});
