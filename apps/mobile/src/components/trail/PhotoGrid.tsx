import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { colors, onDark, radius } from "@together/shared/tokens";
import { useMutation } from "convex/react";
import { Image } from "expo-image";
import { Trash2, X } from "lucide-react-native";
import { useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { fullSource, PHOTO_CACHE, type PhotoUrls, thumbSource } from "@/lib/photoSource";
import { useTrip } from "@/lib/trip";
import { useTrailText } from "./useTrail";

export interface TrailPhoto extends PhotoUrls {
  id: Id<"trailPhotos">;
  segment: number;
  byName: string;
  createdAt: number;
  canDelete: boolean;
}

/** A 3-column grid of trail photos (previews); tap opens one full screen (with delete for its uploader / organizers). */
export function PhotoGrid({ photos, columns = 3 }: { photos: TrailPhoto[]; columns?: number }) {
  const [open, setOpen] = useState<TrailPhoto | null>(null);
  return (
    <>
      <View style={styles.grid}>
        {photos.map((photo) =>
          photo.url ? (
            <Pressable key={photo.id} accessibilityRole="imagebutton" onPress={() => setOpen(photo)} style={[styles.cell, { width: `${100 / columns - 2}%` }]}>
              <Image source={thumbSource(photo)} cachePolicy={PHOTO_CACHE} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} recyclingKey={photo.id} />
            </Pressable>
          ) : null
        )}
      </View>
      <PhotoViewer photo={open} onClose={() => setOpen(null)} />
    </>
  );
}

function PhotoViewer({ photo, onClose }: { photo: TrailPhoto | null; onClose: () => void }) {
  const { id: tripId } = useTrip();
  const text = useTrailText();
  const remove = useMutation(api.trail.removePhoto);
  return (
    <Modal visible={Boolean(photo)} animationType="fade" onRequestClose={onClose} transparent={false}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.night950 }}>
        <View style={styles.bar}>
          <Pressable accessibilityRole="button" accessibilityLabel={text.t("common.close")} onPress={onClose} hitSlop={12}>
            <Icon icon={X} size={24} color={onDark} />
          </Pressable>
          {photo?.canDelete && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={text.t("trail.photos.delete")}
              hitSlop={12}
              onPress={() => {
                void remove({ tripId, photoId: photo.id }).catch(() => undefined);
                onClose();
              }}
            >
              <Icon icon={Trash2} size={22} color={onDark} />
            </Pressable>
          )}
        </View>
        {photo?.url ? <Image source={fullSource(photo)} placeholder={thumbSource(photo)} placeholderContentFit="contain" cachePolicy={PHOTO_CACHE} style={{ flex: 1 }} contentFit="contain" recyclingKey={photo.id} /> : null}
        {photo && (
          <View style={{ padding: 16, gap: 2 }}>
            <Text weight="medium" color={onDark}>
              {text.t("trail.segmentN", { n: photo.segment })} · {text.name(photo.segment)}
            </Text>
            <Text variant="small" color="rgba(241,243,239,0.75)">
              {photo.byName} · {text.day(new Date(photo.createdAt).toISOString().slice(0, 10))}
            </Text>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  cell: { aspectRatio: 1, borderRadius: radius.field, overflow: "hidden", backgroundColor: colors.chart100 },
  bar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10 },
});
