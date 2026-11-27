import { bingoLines, type BlockConfig } from "@together/shared/layout/client";
import { colors, radius } from "@together/shared/tokens";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Camera, Check } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useT } from "@/lib/i18n";
import { useTrip } from "@/lib/trip";
import { uploadToTrip } from "@/lib/upload";
import { ResetButton, useBlockState, useToggle } from "./progress";
import { type BlockProps, BlockTitle, useLabel } from "./shared";

/** A grid of things to spot or do; tick a cell (with an optional photo when the block allows it). Full lines score a bonus. */
export function Bingo({ block, config }: BlockProps<BlockConfig<"bingo">>) {
  const t = useT();
  const label = useLabel();
  const { id: tripId } = useTrip();
  const state = useBlockState(block.id);
  const { run, busyKey, error } = useToggle(block.id);
  const [uploading, setUploading] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState("");
  if (state === null) return null;

  const entries = new Map((state?.entries ?? []).filter((entry) => entry.done).map((entry) => [entry.key, entry]));
  const lines = bingoLines(config.size, config.cells.map((cell) => cell.id), new Set(entries.keys()));
  const canEdit = Boolean(state?.canEdit);

  async function tickWithPhoto(cellId: string) {
    setPhotoError("");
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.6, exif: false });
    if (result.canceled || !result.assets?.[0]) return;
    setUploading(cellId);
    try {
      const asset = result.assets[0];
      const storageId = await uploadToTrip(tripId, asset.uri, asset.mimeType ?? "image/jpeg");
      await run(cellId, true, storageId);
    } catch {
      setPhotoError(t("layout.bingo.photoFailed"));
    } finally {
      setUploading(null);
    }
  }

  function press(cellId: string, name: string) {
    if (!canEdit) return;
    if (entries.has(cellId)) return void run(cellId, false);
    if (!config.photo) return void run(cellId, true);
    Alert.alert(name, undefined, [
      { text: t("layout.bingo.withPhoto"), onPress: () => void tickWithPhoto(cellId) },
      { text: t("layout.bingo.without"), onPress: () => void run(cellId, true) },
      { text: t("layout.cancel"), style: "cancel" },
    ]);
  }

  const width = `${100 / config.size}%` as const;
  return (
    <View style={{ gap: 10 }}>
      <BlockTitle title={label(config.title) || t("layout.bingo.title")} trailing={state?.canReset ? <ResetButton blockId={block.id} /> : undefined} />
      {lines > 0 && (
        <Text variant="headline" weight="semibold" color={colors.route700}>
          {`${t("layout.bingo.bingo")} · ${t("layout.bingo.lines", { count: lines })}`}
        </Text>
      )}
      <View style={styles.grid}>
        {config.cells.map((cell) => {
          const entry = entries.get(cell.id);
          const name = label(cell.label);
          const busy = busyKey === cell.id || uploading === cell.id;
          return (
            <View key={cell.id} style={{ width, padding: 4 }}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={name}
                accessibilityState={{ checked: Boolean(entry), disabled: !canEdit }}
                disabled={!canEdit || busy}
                onPress={() => press(cell.id, name)}
                style={({ pressed }) => [styles.cell, entry && styles.cellOn, pressed && { opacity: 0.85 }]}
              >
                {entry?.photoUrl ? <Image source={entry.photoUrl} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                {entry?.photoUrl ? <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(36,84,79,0.45)" }]} /> : null}
                {busy ? (
                  <ActivityIndicator color={entry ? colors.paper : colors.ink500} />
                ) : (
                  <>
                    {entry ? <Icon icon={Check} size={18} color={colors.paper} /> : config.photo ? <Icon icon={Camera} size={14} color={colors.ink300} /> : null}
                    <Text variant="caption" weight="medium" align="center" numberOfLines={3} color={entry ? colors.paper : colors.ink900}>
                      {name}
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          );
        })}
      </View>
      {error || photoError ? (
        <Text variant="small" color={colors.terra600}>
          {photoError || error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Rows read in the app's direction; the grid itself is symmetric
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4 },
  cell: { aspectRatio: 1, borderRadius: radius.field, overflow: "hidden", alignItems: "center", justifyContent: "center", gap: 4, padding: 6, backgroundColor: colors.paper, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.chart200 },
  cellOn: { backgroundColor: colors.route500, borderColor: colors.route500 },
});
