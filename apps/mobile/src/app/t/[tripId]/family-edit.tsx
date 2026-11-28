import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { colors, radius } from "@together/shared/tokens";
import { useMutation } from "convex/react";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Baby, Plus, Trash2, UserRound } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Screen } from "@/components/ui/Screen";
import { Text } from "@/components/ui/Text";
import { useT } from "@/lib/i18n";
import { useFamilies, useTrip } from "@/lib/trip";

interface Person {
  /** Existing roster key (kept so seats, expenses and walks still point at the person); new people have none */
  key?: string;
  /** Local row id */
  row: string;
  name: string;
  kid: boolean;
  age: number | null;
}

let counter = 0;
const nextRow = () => `r${++counter}`;

/** Organizers: add or edit one family (name, adults and kids) without the whole trip wizard. */
export default function FamilyEdit() {
  const t = useT();
  const router = useRouter();
  const { id: tripId, isAdmin } = useTrip();
  const { familyId } = useLocalSearchParams<{ familyId?: string }>();
  const families = useFamilies();
  const current = familyId ? families?.find((family) => family.id === familyId) : undefined;

  const [name, setName] = useState<string | null>(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation(api.families.save);
  const remove = useMutation(api.families.remove);

  // Start from the family once it's loaded (or an empty one with one adult)
  const loaded = !familyId || families !== undefined;
  const shownName = name ?? current?.name ?? "";
  const shownPeople: Person[] =
    people ??
    (current
      ? current.members.map((member) => {
          const extra = member as { kid?: boolean; age?: number | null };
          return { key: member.id, row: member.id, name: member.name, kid: Boolean(extra.kid), age: extra.age ?? null };
        })
      : [{ row: "first", name: "", kid: false, age: null }]);

  const edit = (next: Person[]) => setPeople(next);
  const patch = (row: string, change: Partial<Person>) => edit(shownPeople.map((person) => (person.row === row ? { ...person, ...change } : person)));
  const add = (kid: boolean) => edit([...shownPeople, { row: nextRow(), name: "", kid, age: null }]);
  const drop = (row: string) => edit(shownPeople.filter((person) => person.row !== row));

  const filled = shownPeople.filter((person) => person.name.trim());
  const canSave = isAdmin && loaded && shownName.trim().length > 0 && filled.length > 0 && !busy;

  async function onSave() {
    setBusy(true);
    setError(null);
    try {
      await save({
        tripId,
        ...(current ? { familyId: current.id as Id<"families"> } : {}),
        name: shownName,
        members: filled.map((person) => ({ ...(person.key ? { key: person.key } : {}), name: person.name, kid: person.kid, age: person.kid ? person.age : null })),
      });
      router.back();
    } catch {
      setError(t("settings.families.edit.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  function onDelete() {
    if (!current) return;
    Alert.alert(t("settings.families.edit.deleteTitle", { name: current.name }), t("settings.families.edit.deleteText"), [
      { text: t("settings.families.edit.cancel"), style: "cancel" },
      {
        text: t("settings.families.edit.delete"),
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          setError(null);
          try {
            await remove({ tripId, familyId: current.id as Id<"families"> });
            router.back();
          } catch (caught) {
            const inUse = JSON.stringify((caught as { data?: unknown })?.data ?? (caught as Error)?.message ?? "").includes("family_in_use");
            setError(inUse ? t("settings.families.edit.inUse") : t("settings.families.edit.saveFailed"));
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  }

  return (
    <>
      <Stack.Screen options={{ title: current ? t("settings.families.edit.editTitle") : t("settings.families.edit.addTitle") }} />
      <Screen edges={["bottom"]}>
        <Card style={{ padding: 16, gap: 10 }}>
          <Text weight="medium">{t("settings.families.edit.name")}</Text>
          <Field value={shownName} onChangeText={setName} placeholder={t("settings.families.edit.namePlaceholder")} maxLength={40} autoFocus={!familyId} />
        </Card>

        <Card style={{ padding: 16, gap: 12 }}>
          <Text weight="medium">{t("settings.families.edit.people")}</Text>
          {shownPeople.map((person) => (
            <View key={person.row} style={styles.row}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={person.kid ? t("settings.families.edit.makeAdult") : t("settings.families.edit.makeKid")}
                onPress={() => patch(person.row, { kid: !person.kid })}
                style={[styles.kind, person.kid && styles.kindKid]}
              >
                <Icon icon={person.kid ? Baby : UserRound} size={18} color={person.kid ? colors.route700 : colors.ink700} />
                <Text variant="caption" weight="medium" color={person.kid ? colors.route700 : colors.ink700}>
                  {person.kid ? t("settings.families.kid") : t("settings.families.edit.adult")}
                </Text>
              </Pressable>
              <Field
                value={person.name}
                onChangeText={(text) => patch(person.row, { name: text })}
                placeholder={t("settings.families.edit.personName")}
                maxLength={30}
                style={{ flex: 1, minHeight: 48, paddingVertical: 8, paddingHorizontal: 12 }}
              />
              {person.kid && (
                <Field
                  value={person.age === null ? "" : String(person.age)}
                  onChangeText={(text) => {
                    const age = Number.parseInt(text, 10);
                    patch(person.row, { age: Number.isFinite(age) ? Math.min(Math.max(age, 0), 17) : null });
                  }}
                  keyboardType="number-pad"
                  placeholder={t("settings.families.edit.age")}
                  accessibilityLabel={t("settings.families.edit.age")}
                  style={{ width: 60, minHeight: 48, paddingHorizontal: 4, textAlign: "center" }}
                />
              )}
              <Pressable accessibilityRole="button" accessibilityLabel={t("settings.families.edit.removePerson")} onPress={() => drop(person.row)} style={styles.remove} hitSlop={4}>
                <Icon icon={Trash2} size={18} color={colors.ink400} />
              </Pressable>
            </View>
          ))}
          <View style={styles.adds}>
            <Button tone="soft" icon={Plus} label={t("settings.families.edit.addAdult")} onPress={() => add(false)} />
            <Button tone="soft" icon={Plus} label={t("settings.families.edit.addKid")} onPress={() => add(true)} />
          </View>
        </Card>

        {error && (
          <Text variant="small" color={colors.terra600} align="center">
            {error}
          </Text>
        )}
        <Button label={t("settings.families.edit.save")} onPress={onSave} disabled={!canSave} busy={busy} />
        {current && isAdmin && (
          <Pressable accessibilityRole="button" onPress={onDelete} disabled={busy} style={styles.delete}>
            <Text weight="medium" color={colors.terra600} align="center">
              {t("settings.families.edit.delete")}
            </Text>
          </Pressable>
        )}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  kind: { width: 64, minHeight: 48, borderRadius: radius.field, backgroundColor: colors.chart100, alignItems: "center", justifyContent: "center", gap: 2 },
  kindKid: { backgroundColor: colors.route100 },
  remove: { width: 40, height: 48, alignItems: "center", justifyContent: "center" },
  adds: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  delete: { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.terra100, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
});
