import { BLOCKS, type BuiltinPage } from "@together/shared/layout/client";
import { colors, radius } from "@together/shared/tokens";
import { StyleSheet, View } from "react-native";
import { Row } from "@/components/more/Row";
import { useT } from "@/lib/i18n";
import { useMembers, useTrip } from "@/lib/trip";
import { type BlockProps, lucideFor, useRunAction } from "./shared";

/**
 * An existing app page (Polls, Expenses, Documents, Families, Members) as an entry row that opens it — the pages
 * themselves stay exactly as they are (they live in the trip's stack, not inside a layout screen).
 */
export function PageCard({ block }: BlockProps) {
  const meta = BLOCKS[block.type as keyof typeof BLOCKS];
  const { isAdmin } = useTrip();
  // The members page is for organizers whatever the layout says
  if (!meta?.page || (meta.page === "members" && !isAdmin)) return null;
  return <PageRow page={meta.page} icon={meta.icon} />;
}

function PageRow({ page, icon }: { page: BuiltinPage; icon: (typeof BLOCKS)[keyof typeof BLOCKS]["icon"] }) {
  const t = useT();
  const run = useRunAction();
  const { config } = useTrip();
  const members = useMembers();
  const copy: Partial<Record<BuiltinPage, { label: string; description?: string }>> = {
    polls: { label: t("settings.more.polls"), description: t("settings.more.pollsDescription") },
    expenses: { label: t("settings.more.expenses"), description: t("settings.more.expensesDescription") },
    documents: { label: t("settings.more.documents"), description: t("settings.more.documentsDescription") },
    families: { label: config.group.moreLabel, description: config.group.moreDescription },
    members: { label: t("product.admin.members", { count: members?.length ?? 0 }) },
  };
  const text = copy[page];
  if (!text) return null;
  return (
    <View style={styles.surface}>
      <Row icon={lucideFor(icon)} label={text.label} description={text.description} onPress={() => run({ kind: "page", page })} last />
    </View>
  );
}

const styles = StyleSheet.create({
  surface: { backgroundColor: colors.paper, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200, overflow: "hidden" },
});
