import { colors, familyColors, radius } from "@together/shared/tokens";
import { type Href, Stack, useRouter } from "expo-router";
import { Pencil, Plus, Users } from "lucide-react-native";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Screen } from "@/components/ui/Screen";
import { Text } from "@/components/ui/Text";
import { useLocale, useT } from "@/lib/i18n";
import { Avatar } from "@/components/ui/Avatar";
import { useFaces, useFamilies, useTrip } from "@/lib/trip";

/** Roster members written by the creator carry `kid: true`. */
const isKid = (member: object) => Boolean((member as { kid?: boolean }).kid);

/** The group: every family/unit with its travelers; "that's me" on your seat. */
export default function Families() {
  const t = useT();
  const { locale } = useLocale();
  const router = useRouter();
  const { id, config, me, isAdmin } = useTrip();
  const editFamily = (familyId?: string) => router.push((familyId ? `/t/${id}/family-edit?familyId=${familyId}` : `/t/${id}/family-edit`) as Href);
  const families = useFamilies();
  const faces = useFaces();

  const everyone = (families ?? []).flatMap((family) => family.members.map((member) => ({ ...member, color: familyColors[family.color] ?? colors.route500 })));
  const kids = everyone.filter(isKid).length;

  return (
    <>
      <Stack.Screen options={{ title: config.group.pageTitle }} />
      <Screen edges={[]}>
        {families === undefined ? (
          <ActivityIndicator color={colors.ink500} style={{ marginTop: 32 }} />
        ) : families.length === 0 ? (
          <Card style={styles.empty}>
            <Icon icon={Users} size={26} color={colors.ink400} />
            <Text variant="headline" weight="medium" align="center">
              {t("settings.families.emptyTitle")}
            </Text>
            <Text variant="small" color={colors.ink500} align="center">
              {t("settings.families.emptyText")}
            </Text>
            {isAdmin && <Button icon={Plus} label={t("settings.families.edit.addTitle")} onPress={() => editFamily()} />}
          </Card>
        ) : (
          <>
            {/* The whole group at a glance */}
            <View style={styles.summary}>
              <View style={{ flexDirection: "row" }}>
                {everyone.slice(0, 6).map((member, index) => (
                  <Avatar key={`${member.id}-${index}`} image={faces.bySeat.get(member.id)} name={member.name} size={36} background={member.color} textColor={colors.paper} style={{ borderWidth: 2, borderColor: colors.chart50, ...(index > 0 ? { marginStart: -8 } : {}) }} />
                ))}
              </View>
              <View style={{ flex: 1 }}>
                <Text weight="medium">
                  {t("settings.families.travelers", { count: everyone.length })}
                  {kids > 0 ? ` · ${t("settings.families.kids", { count: kids })}` : ""}
                </Text>
                <Text variant="small" color={colors.ink500}>
                  {families.length} {config.group.unitLabel.toLocaleLowerCase(locale)}
                  {config.group.summarySuffix}
                </Text>
              </View>
            </View>

            {families.map((family) => {
              const tone = familyColors[family.color] ?? colors.route500;
              const familyKids = family.members.filter(isKid).length;
              const mine = me.familyId === family.id;
              return (
                <Card key={family.id} style={{ padding: 16, gap: 12 }}>
                  <View style={styles.head}>
                    <View style={[styles.dot, { backgroundColor: tone }]} />
                    <Text variant="title" numberOfLines={1} style={{ flex: 1 }}>
                      {family.name}
                    </Text>
                    {isAdmin && (
                      <Pressable accessibilityRole="button" accessibilityLabel={t("settings.families.edit.editTitle")} onPress={() => editFamily(family.id)} style={styles.edit} hitSlop={6}>
                        <Icon icon={Pencil} size={16} color={colors.route700} />
                        <Text variant="caption" weight="medium" color={colors.route700}>
                          {t("settings.families.edit.edit")}
                        </Text>
                      </Pressable>
                    )}
                    {mine && (
                      <View style={styles.badge}>
                        <Text variant="caption" weight="medium" color={colors.route700}>
                          {t("settings.families.yours")}
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text variant="caption" color={colors.ink500}>
                    {t("settings.families.travelers", { count: family.members.length })}
                    {familyKids > 0 ? ` · ${t("settings.families.kids", { count: familyKids })}` : ""}
                  </Text>
                  <View style={styles.people}>
                    {family.members.map((member) => {
                      const isMe = mine && me.memberKey === member.id;
                      return (
                        <View key={member.id} style={[styles.person, isMe && styles.personMe]}>
                          <Avatar image={faces.bySeat.get(member.id)} name={member.name} size={32} background={tone} textColor={colors.paper} />
                          <Text variant="small">{member.name}</Text>
                          {isKid(member) && (
                            <Text variant="caption" color={colors.ink500}>
                              {t("settings.families.kid")}
                            </Text>
                          )}
                          {isMe && (
                            <Text variant="caption" weight="medium" color={colors.route700}>
                              {t("settings.families.you")}
                            </Text>
                          )}
                        </View>
                      );
                    })}
                  </View>
                </Card>
              );
            })}
            {isAdmin && <Button tone="soft" icon={Plus} label={t("settings.families.edit.addTitle")} onPress={() => editFamily()} />}
          </>
        )}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  empty: { padding: 24, gap: 10, alignItems: "center" },
  summary: { flexDirection: "row", alignItems: "center", gap: 14 },
  face: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: colors.chart50, alignItems: "center", justifyContent: "center" },
  head: { flexDirection: "row", alignItems: "center", gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  edit: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 36, paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.route100 },
  badge: { backgroundColor: colors.route100, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  people: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  person: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, borderRadius: radius.chip, backgroundColor: colors.chart50, paddingStart: 4, paddingEnd: 14 },
  personMe: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.route300 },
  avatar: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
});
