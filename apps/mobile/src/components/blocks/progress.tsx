import { api } from "@together/backend/api";
import { colors } from "@together/shared/tokens";
import { useMutation, useQuery } from "convex/react";
import { RotateCcw } from "lucide-react-native";
import { useCallback, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useT } from "@/lib/i18n";
import { useTrip } from "@/lib/trip";

/** Shared plumbing of the blocks that save progress (checklist, progress map, bingo, quiz). */

/** This person's saved state of a block (live). undefined = loading, null = unavailable (e.g. just unpublished). */
export function useBlockState(blockId: string) {
  const { id: tripId } = useTrip();
  try {
    return useQuery(api.layouts.blockState, { tripId, blockId });
  } catch {
    return null;
  }
}

/** Tick / untick with an optimistic "busy" key and a short error line. */
export function useToggle(blockId: string) {
  const { id: tripId } = useTrip();
  const t = useT();
  const toggle = useMutation(api.layouts.toggle);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const run = useCallback(
    async (key: string, done: boolean, photoStorageId?: string) => {
      setBusyKey(key);
      setError("");
      try {
        await toggle({ tripId, blockId, key, done, ...(photoStorageId ? { photoStorageId: photoStorageId as never } : {}) });
      } catch {
        setError(t("layout.failed"));
      } finally {
        setBusyKey(null);
      }
    },
    [toggle, tripId, blockId, t]
  );
  return { run, busyKey, error };
}

/** Organizers: clear everyone's progress in this block (after a confirmation). */
export function ResetButton({ blockId }: { blockId: string }) {
  const t = useT();
  const { id: tripId } = useTrip();
  const reset = useMutation(api.layouts.reset);
  const confirm = () =>
    Alert.alert(t("layout.resetTitle"), t("layout.resetText"), [
      { text: t("layout.cancel"), style: "cancel" },
      { text: t("layout.reset"), style: "destructive", onPress: () => void reset({ tripId, blockId }).catch(() => undefined) },
    ]);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t("layout.reset")} onPress={confirm} hitSlop={10}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Icon icon={RotateCcw} size={14} color={colors.ink500} />
        <Text variant="caption" color={colors.ink500}>
          {t("layout.reset")}
        </Text>
      </View>
    </Pressable>
  );
}

/** A thin progress bar (route green on sand). */
export function ProgressBar({ percent }: { percent: number }) {
  return (
    <View style={{ height: 8, borderRadius: 999, backgroundColor: colors.chart100, overflow: "hidden" }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }}>
      <View style={{ width: `${Math.max(0, Math.min(100, percent))}%`, height: "100%", borderRadius: 999, backgroundColor: colors.route500 }} />
    </View>
  );
}
