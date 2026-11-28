import { api } from "@together/backend/api";
import type { Id } from "@together/backend/dataModel";
import { type BlockConfig, labelText } from "@together/shared/layout/client";
import { colors, onDark, radius } from "@together/shared/tokens";
import { useMutation, useQuery } from "convex/react";
import { File, Paths } from "expo-file-system";
import { Image } from "expo-image";
import * as Sharing from "expo-sharing";
import { Camera, ChevronLeft, ChevronRight, Share2, Trash2, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { type BlockProps, BlockTitle, useLabel } from "@/components/blocks/shared";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useLocale, useT } from "@/lib/i18n";
import { fullSource, PHOTO_CACHE, thumbSource } from "@/lib/photoSource";
import { photoLimitText } from "@/lib/photoUpload";
import { useTrip } from "@/lib/trip";
import { pickGalleryPhotos } from "./photos";

/**
 * Gallery add-on: every photo of the trip (route photos too) by day or by place, an "Add photos" button for whoever
 * the trip allows, and a full-screen viewer (previous / next, share or save, delete for its uploader or organizers).
 */

type GalleryPhoto = NonNullable<ReturnType<typeof useGallery>>["photos"][number];
const useGallery = (tripId: Id<"trips">) => useQuery(api.gallery.list, { tripId });

export function GalleryBlock({ config }: BlockProps<BlockConfig<"gallery">>) {
  const t = useT();
  const label = useLabel();
  const { locale } = useLocale();
  const { id: tripId } = useTrip();
  const data = useGallery(tripId);
  const [mode, setMode] = useState<"day" | "place">("day");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const sections = useMemo(() => {
    const photos = (data?.photos ?? []).filter((photo) => photo.url);
    const groups = new Map<string, { key: string; title: string; photos: GalleryPhoto[] }>();
    const dayTitle = (iso: string) => {
      try {
        return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${iso}T12:00:00`));
      } catch {
        return iso;
      }
    };
    for (const photo of photos) {
      const place = labelText(photo.place, locale);
      const key = mode === "day" ? photo.day : place || "~";
      const title = mode === "day" ? dayTitle(photo.day) : place || t("gallery.otherPlaces");
      if (!groups.has(key)) groups.set(key, { key, title, photos: [] });
      groups.get(key)!.photos.push(photo);
    }
    const list = [...groups.values()];
    // Days newest first (the server's order); places by name, "no place" last
    if (mode === "place") list.sort((a, b) => (a.key === "~" ? 1 : b.key === "~" ? -1 : a.title.localeCompare(b.title, locale)));
    return list;
  }, [data, mode, locale, t]);
  const ordered = useMemo(() => sections.flatMap((section) => section.photos), [sections]);

  if (data === undefined) return <ActivityIndicator color={colors.ink500} />;
  if (data === null) return null;

  async function add() {
    setError("");
    setProgress({ done: 0, total: 0 });
    try {
      await pickGalleryPhotos({ tripId, onProgress: (done, total) => setProgress({ done, total }) });
    } catch (err) {
      setError(photoLimitText(t, err) ?? t("gallery.failed"));
    } finally {
      setProgress(null);
    }
  }

  const index = open ? ordered.findIndex((photo) => photo.id === open) : -1;
  return (
    <View style={{ gap: 12 }}>
      <BlockTitle
        title={label(config.title) || t("gallery.title")}
        trailing={
          data.canUpload ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t("gallery.add")} onPress={() => void add()} hitSlop={10} disabled={Boolean(progress)} style={styles.add}>
              {progress ? <ActivityIndicator size="small" color={colors.route700} /> : <Icon icon={Camera} size={16} color={colors.route700} />}
              <Text variant="small" weight="medium" color={colors.route700}>
                {progress && progress.total ? t("gallery.uploading", { done: progress.done, total: progress.total }) : t("gallery.add")}
              </Text>
            </Pressable>
          ) : null
        }
      />
      {!data.canUpload && (
        <Text variant="small" color={colors.ink500}>
          {t("gallery.organizersOnly")}
        </Text>
      )}
      {error ? (
        <Text variant="small" color={colors.terra600}>
          {error}
        </Text>
      ) : null}
      {ordered.length === 0 ? (
        <Text color={colors.ink500}>{data.canUpload ? t("gallery.empty") : t("gallery.emptyReadOnly")}</Text>
      ) : (
        <>
          <View style={styles.modes} accessibilityRole="tablist">
            {(["day", "place"] as const).map((key) => (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected: mode === key }}
                onPress={() => setMode(key)}
                style={[styles.mode, mode === key && styles.modeOn]}
              >
                <Text variant="small" weight="medium" color={mode === key ? colors.paper : colors.ink700}>
                  {key === "day" ? t("gallery.byDay") : t("gallery.byPlace")}
                </Text>
              </Pressable>
            ))}
            <View style={{ flex: 1 }} />
            <Text variant="small" color={colors.ink500}>
              {t("gallery.count", { count: ordered.length })}
            </Text>
          </View>
          {sections.map((section) => (
            <View key={section.key} style={{ gap: 8 }}>
              <Text weight="medium">{section.title}</Text>
              <View style={styles.grid}>
                {section.photos.map((photo) => (
                  <Pressable key={photo.id} accessibilityRole="imagebutton" accessibilityLabel={t("gallery.byWhom", { name: photo.byName })} onPress={() => setOpen(photo.id)} style={styles.cell}>
                    <Image source={thumbSource(photo)} cachePolicy={PHOTO_CACHE} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} recyclingKey={photo.id} />
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </>
      )}
      <Viewer
        photos={ordered}
        index={index}
        onMove={(next) => setOpen(ordered[next]?.id ?? null)}
        onClose={() => setOpen(null)}
        title={(photo) => [labelText(photo.place, locale), photo.day].filter(Boolean).join(" · ")}
      />
    </View>
  );
}

function Viewer({ photos, index, onMove, onClose, title }: { photos: GalleryPhoto[]; index: number; onMove: (index: number) => void; onClose: () => void; title: (photo: GalleryPhoto) => string }) {
  const t = useT();
  const { id: tripId } = useTrip();
  const removeOwn = useMutation(api.gallery.remove);
  const removeTrail = useMutation(api.trail.removePhoto);
  const [sharing, setSharing] = useState(false);
  const photo = index >= 0 ? photos[index] : null;

  async function share() {
    if (!photo?.url) return;
    setSharing(true);
    try {
      const file = await File.downloadFileAsync(photo.url, new File(Paths.cache, `together-${photo.id}.jpg`), { idempotent: true });
      await Sharing.shareAsync(file.uri, { mimeType: "image/jpeg", UTI: "public.jpeg", dialogTitle: t("gallery.share") });
    } catch {
      Alert.alert(t("gallery.failed"));
    } finally {
      setSharing(false);
    }
  }

  function remove() {
    if (!photo) return;
    Alert.alert(t("gallery.deleteTitle"), t("gallery.deleteText"), [
      { text: t("gallery.cancel"), style: "cancel" },
      {
        text: t("gallery.delete"),
        style: "destructive",
        onPress: () => {
          const done = photo.kind === "trail" ? removeTrail({ tripId, photoId: photo.id as Id<"trailPhotos"> }) : removeOwn({ tripId, photoId: photo.id as Id<"tripPhotos"> });
          void done.catch(() => Alert.alert(t("gallery.failed")));
          if (photos.length > 1) onMove(index < photos.length - 1 ? index + 1 : index - 1);
          else onClose();
        },
      },
    ]);
  }

  return (
    <Modal visible={Boolean(photo)} animationType="fade" onRequestClose={onClose} transparent={false}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.night950 }}>
        <View style={styles.bar}>
          <Pressable accessibilityRole="button" accessibilityLabel={t("common.close")} onPress={onClose} hitSlop={12}>
            <Icon icon={X} size={24} color={onDark} />
          </Pressable>
          <View style={{ flexDirection: "row", gap: 22 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={t("gallery.share")} onPress={() => void share()} hitSlop={12} disabled={sharing}>
              {sharing ? <ActivityIndicator color={onDark} /> : <Icon icon={Share2} size={22} color={onDark} />}
            </Pressable>
            {photo?.canDelete && (
              <Pressable accessibilityRole="button" accessibilityLabel={t("gallery.delete")} onPress={remove} hitSlop={12}>
                <Icon icon={Trash2} size={22} color={onDark} />
              </Pressable>
            )}
          </View>
        </View>
        <View style={{ flex: 1 }}>
          {photo?.url ? <Image source={fullSource(photo)} placeholder={thumbSource(photo)} placeholderContentFit="contain" cachePolicy={PHOTO_CACHE} style={{ flex: 1 }} contentFit="contain" recyclingKey={photo.id} /> : null}
          {/* Previous / next: start = previous in reading order, so the arrows follow the language direction */}
          {index > 0 && (
            <Pressable accessibilityRole="button" accessibilityLabel={t("gallery.previous")} onPress={() => onMove(index - 1)} style={[styles.nav, { start: 8 }]} hitSlop={8}>
              <Icon icon={ChevronLeft} size={28} color={onDark} flip />
            </Pressable>
          )}
          {index >= 0 && index < photos.length - 1 && (
            <Pressable accessibilityRole="button" accessibilityLabel={t("gallery.next")} onPress={() => onMove(index + 1)} style={[styles.nav, { end: 8 }]} hitSlop={8}>
              <Icon icon={ChevronRight} size={28} color={onDark} flip />
            </Pressable>
          )}
        </View>
        {photo && (
          <View style={{ padding: 16, gap: 2 }}>
            <Text weight="medium" color={onDark}>
              {title(photo)}
            </Text>
            <Text variant="small" color="rgba(241,243,239,0.75)">
              {t("gallery.byWhom", { name: photo.byName })} · {index + 1}/{photos.length}
            </Text>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  add: { flexDirection: "row", alignItems: "center", gap: 6 },
  modes: { flexDirection: "row", alignItems: "center", gap: 6 },
  mode: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.chart100 },
  modeOn: { backgroundColor: colors.ink900 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  cell: { width: "31.5%", aspectRatio: 1, borderRadius: radius.field, overflow: "hidden", backgroundColor: colors.chart100 },
  bar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10 },
  nav: { position: "absolute", top: "45%", padding: 8, borderRadius: 999, backgroundColor: "rgba(7,12,22,0.45)" },
});
