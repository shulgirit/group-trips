import { labelText, type ScreenBlock } from "@together/shared/layout/client";
import { Redirect, Stack, useLocalSearchParams } from "expo-router";
import { BUILTIN_SCREENS, ScreenContent } from "@/components/layout/ScreenContent";
import { useLocale } from "@/lib/i18n";
import { useTripLayout } from "@/lib/layout";
import { useTrip } from "@/lib/trip";

/**
 * Trip Layouts: a screen pushed over the tabs — a layout screen by id (a button / card / More row opened it), or
 * `_<name>` for an original screen the layout left off the tab bar (e.g. /s/_guide when Guide isn't a tab).
 */
export default function LayoutPage() {
  const { screenId } = useLocalSearchParams<{ screenId: string }>();
  const { locale } = useLocale();
  const { id } = useTrip();
  const layout = useTripLayout();
  const name = String(screenId ?? "");

  if (name.startsWith("_")) {
    const Builtin = BUILTIN_SCREENS[name.slice(1) as ScreenBlock];
    if (!Builtin) return <Redirect href={`/t/${id}`} />;
    return <Builtin />;
  }
  const screen = layout?.spec.screens.find((candidate) => candidate.id === name);
  if (!screen) return <Redirect href={`/t/${id}`} />;
  return (
    <>
      <Stack.Screen options={{ title: labelText(screen.title, locale) }} />
      <ScreenContent screen={screen} edges={[]} showTitle={false} />
    </>
  );
}
