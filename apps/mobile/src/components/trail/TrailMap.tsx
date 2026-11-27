import type { BlockConfig } from "@together/shared/layout/client";
import { type KmRange, segmentOf, TRAIL_TOTAL_KM } from "@together/shared/trail/index";
import { type LngLat, nearestOnTrail, OSM_ATTRIBUTION, pointAtKm, segmentMidpoint, segmentPortion, TRAIL_GEOMETRY } from "@together/shared/trail/geometry";
import { colors, glass, radius } from "@together/shared/tokens";
import { api } from "@together/backend/api";
import { useQuery } from "convex/react";
import { Camera, Layers } from "lucide-react-native";
import { memo, useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, type LayoutChangeEvent, Pressable, ScrollView, StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline, type Region } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import type { BlockProps } from "@/components/blocks/shared";
import { Icon } from "@/components/ui/Icon";
import { Sheet } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import { MAPS_AVAILABLE } from "@/lib/maps";
import { useTrip } from "@/lib/trip";
import { RegionBars } from "./RegionBars";
import { SegmentSheet } from "./SegmentSheet";
import { formatKm, useTrailText, useTrailView } from "./useTrail";

/**
 * The trail map (full-screen block): the 56 SPNI segments on the system map, coloured by km actually walked (green),
 * planned outings (brass, dashed) and not yet (sand grey). Tap near a segment to open it. Group or one family's view.
 * Route © OpenStreetMap contributors (ODbL).
 */

const DONE = colors.route500;
const PLANNED = colors.brass500;
const TODO = "#b9b2a3";
const SELECTED = colors.ink900;

const toLatLng = ([lng, lat]: LngLat) => ({ latitude: lat, longitude: lng });
/** Built once: the base line of every segment (≈11k points). */
const BASE_LINES = TRAIL_GEOMETRY.segments.map((segment) => ({ n: segment.n, coordinates: segment.coords.map(toLatLng) }));
const INITIAL_REGION: Region = { latitude: 31.4, longitude: 35.05, latitudeDelta: 4.4, longitudeDelta: 2.2 };

interface Overlay {
  key: string;
  n: number;
  coordinates: { latitude: number; longitude: number }[];
}

function overlaysOf(ranges: Map<number, KmRange[]>, prefix: string): Overlay[] {
  const out: Overlay[] = [];
  for (const [n, list] of ranges) list.forEach(([from, to], index) => out.push({ key: `${prefix}-${n}-${index}`, n, coordinates: segmentPortion(n, from, to).map(toLatLng) }));
  return out;
}

export function TrailMap(_props: BlockProps<BlockConfig<"trailMap">>) {
  const { id: tripId, me } = useTrip();
  const insets = useSafeAreaInsets();
  const text = useTrailText();
  const [familyId, setFamilyId] = useState<string | null>(null);
  const view = useTrailView(familyId);
  const [selected, setSelected] = useState<number | null>(null);
  const [regionsOpen, setRegionsOpen] = useState(false);
  const delta = useRef(INITIAL_REGION.latitudeDelta);
  const photos = useQuery(api.trail.photos, view ? { tripId, limit: 40 } : "skip");

  const done = useMemo(() => {
    const map = new Map<number, KmRange[]>();
    for (const segment of view?.progress.segments ?? []) if (segment.ranges.length) map.set(segment.n, segment.complete ? [[0, segment.km]] : segment.ranges);
    return map;
  }, [view?.progress]);
  const doneLines = useMemo(() => overlaysOf(done, "done"), [done]);
  const plannedLines = useMemo(() => overlaysOf(view?.planned ?? new Map(), "plan"), [view?.planned]);
  const pins = useMemo(
    () =>
      (photos ?? []).flatMap((photo) => {
        const at: LngLat | null = photo.lat != null && photo.lng != null ? [photo.lng, photo.lat] : photo.km != null ? pointAtKm(photo.segment, photo.km) : segmentMidpoint(photo.segment);
        return at ? [{ id: photo.id, segment: photo.segment, coordinate: toLatLng(at) }] : [];
      }),
    [photos]
  );

  const onMapPress = useCallback((point: LngLat) => {
    const near = nearestOnTrail(point);
    // Accept taps within ~4% of the visible height from the line
    const threshold = Math.max(0.3, delta.current * 111 * 0.04);
    setSelected(near && near.offKm <= threshold ? near.n : null);
  }, []);

  if (view === null) return null;
  if (view === undefined) return <ActivityIndicator color={colors.ink500} style={{ marginTop: 80 }} />;
  const { progress, state } = view;
  const myFamily = state.families.find((family) => family.id === me.familyId);
  const who = familyId ? (state.families.find((family) => family.id === familyId)?.name ?? "") : text.t("trail.map.group");

  return (
    <View style={{ flex: 1, backgroundColor: colors.chart50 }}>
      {MAPS_AVAILABLE ? (
        <NativeTrailMap doneLines={doneLines} plannedLines={plannedLines} selected={selected} pins={pins} onPress={onMapPress} onPin={setSelected} onDelta={(value) => (delta.current = value)} />
      ) : (
        <SvgTrailMap done={done} planned={view.planned} selected={selected} onSelect={setSelected} />
      )}

      {/* Top: total and whose progress */}
      <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.panel}>
          <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
            <Text variant="headline" weight="semibold">
              {text.t("trail.kmOf", { done: formatKm(progress.doneKm), total: formatKm(TRAIL_TOTAL_KM) })}
            </Text>
            <Text variant="headline" weight="semibold" color={colors.route700}>
              {progress.percent}%
            </Text>
          </View>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${progress.percent}%` }]} />
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text variant="caption" color={colors.ink500}>
              {text.t("trail.progress.segments", { done: progress.completeSegments, total: 56 })} · {text.t("trail.map.showing", { who })}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel={text.t("trail.map.regions")} onPress={() => setRegionsOpen(true)} hitSlop={10} style={styles.regionsButton}>
              <Icon icon={Layers} size={15} color={colors.route700} />
              <Text variant="caption" weight="medium" color={colors.route700}>
                {text.t("trail.map.regions")}
              </Text>
            </Pressable>
          </View>
        </View>
        {state.families.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 2 }}>
            <FilterChip label={text.t("trail.map.group")} active={!familyId} onPress={() => setFamilyId(null)} />
            {[...(myFamily ? [myFamily] : []), ...state.families.filter((family) => family.id !== myFamily?.id)].map((family) => (
              <FilterChip key={family.id} label={family.name} active={familyId === family.id} onPress={() => setFamilyId(family.id)} />
            ))}
          </ScrollView>
        )}
      </View>

      {/* Bottom: legend and attribution */}
      <View style={[styles.bottom, { bottom: insets.bottom + 92 }]} pointerEvents="none">
        <View style={styles.legend}>
          <Legend color={DONE} label={text.t("trail.map.done")} />
          <Legend color={PLANNED} label={text.t("trail.map.planned")} dashed />
          <Legend color={TODO} label={text.t("trail.map.todo")} />
        </View>
        <Text variant="caption" color={colors.ink500} style={styles.attribution}>
          {OSM_ATTRIBUTION}
        </Text>
      </View>

      <SegmentSheet n={selected} familyId={familyId} onClose={() => setSelected(null)} />
      <Sheet open={regionsOpen} onClose={() => setRegionsOpen(false)} title={text.t("trail.progress.regions")}>
        <RegionBars progress={progress} />
      </Sheet>
    </View>
  );
}

const NativeTrailMap = memo(function NativeTrailMap({
  doneLines,
  plannedLines,
  selected,
  pins,
  onPress,
  onPin,
  onDelta,
}: {
  doneLines: Overlay[];
  plannedLines: Overlay[];
  selected: number | null;
  pins: { id: string; segment: number; coordinate: { latitude: number; longitude: number } }[];
  onPress: (point: LngLat) => void;
  onPin: (n: number) => void;
  onDelta: (delta: number) => void;
}) {
  const selectedLine = selected ? BASE_LINES[selected - 1] : null;
  return (
    <MapView
      style={StyleSheet.absoluteFill}
      initialRegion={INITIAL_REGION}
      showsUserLocation
      rotateEnabled={false}
      pitchEnabled={false}
      toolbarEnabled={false}
      onRegionChangeComplete={(region) => onDelta(region.latitudeDelta)}
      onPress={(event) => onPress([event.nativeEvent.coordinate.longitude, event.nativeEvent.coordinate.latitude])}
    >
      {BASE_LINES.map((line) => (
        <Polyline key={`base-${line.n}`} coordinates={line.coordinates} strokeColor={TODO} strokeWidth={4} lineCap="round" lineJoin="round" zIndex={1} />
      ))}
      {plannedLines.map((line) => (
        <Polyline key={line.key} coordinates={line.coordinates} strokeColor={PLANNED} strokeWidth={5} lineDashPattern={[10, 8]} zIndex={2} />
      ))}
      {doneLines.map((line) => (
        <Polyline key={line.key} coordinates={line.coordinates} strokeColor={DONE} strokeWidth={6} lineCap="round" lineJoin="round" zIndex={3} />
      ))}
      {selectedLine && <Polyline key={`sel-${selectedLine.n}`} coordinates={selectedLine.coordinates} strokeColor={SELECTED} strokeWidth={3} zIndex={4} />}
      {pins.map((pin) => (
        <Marker
          key={pin.id}
          coordinate={pin.coordinate}
          tracksViewChanges={false}
          anchor={{ x: 0.5, y: 0.5 }}
          onPress={(event) => {
            event.stopPropagation();
            onPin(pin.segment);
          }}
        >
          <View style={styles.pin}>
            <Icon icon={Camera} size={12} color={colors.paper} />
          </View>
        </Marker>
      ))}
    </MapView>
  );
});

/** Android builds without a Google Maps key: the same colours on a plain drawing (no tiles). */
function SvgTrailMap({ done, planned, selected, onSelect }: { done: Map<number, KmRange[]>; planned: Map<number, KmRange[]>; selected: number | null; onSelect: (n: number) => void }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const paths = useMemo(() => {
    const { width, height } = size;
    if (!width || !height) return null;
    const all = TRAIL_GEOMETRY.segments.flatMap((segment) => segment.coords);
    const lngs = all.map((point) => point[0]);
    const lats = all.map((point) => point[1]);
    const [minLng, maxLng, minLat, maxLat] = [Math.min(...lngs), Math.max(...lngs), Math.min(...lats), Math.max(...lats)];
    const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const pad = 24;
    const scale = Math.min((width - pad * 2) / ((maxLng - minLng) * k), (height - pad * 2 - 160) / (maxLat - minLat));
    const offsetX = (width - (maxLng - minLng) * k * scale) / 2;
    const offsetY = 140 + (height - 140 - (maxLat - minLat) * scale) / 2;
    const d = (line: LngLat[]) => line.map(([lng, lat], index) => `${index ? "L" : "M"}${(offsetX + (lng - minLng) * k * scale).toFixed(1)} ${(offsetY + (maxLat - lat) * scale).toFixed(1)}`).join(" ");
    const portions = (ranges: Map<number, KmRange[]>) => [...ranges].flatMap(([n, list]) => list.map(([from, to], index) => ({ key: `${n}-${index}`, d: d(segmentPortion(n, from, to)) })));
    return {
      base: TRAIL_GEOMETRY.segments.map((segment) => ({ n: segment.n, d: d(segment.coords) })),
      done: portions(done),
      planned: portions(planned),
    };
  }, [size, done, planned]);
  return (
    <View style={StyleSheet.absoluteFill} onLayout={(event: LayoutChangeEvent) => setSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}>
      {paths && (
        <Svg width={size.width} height={size.height}>
          {paths.base.map((line) => (
            <Path key={`b${line.n}`} d={line.d} fill="none" stroke={selected === line.n ? SELECTED : TODO} strokeWidth={selected === line.n ? 6 : 5} strokeLinecap="round" onPress={() => onSelect(line.n)} />
          ))}
          {paths.planned.map((line) => (
            <Path key={`p${line.key}`} d={line.d} fill="none" stroke={PLANNED} strokeWidth={5} strokeDasharray="8 6" />
          ))}
          {paths.done.map((line) => (
            <Path key={`d${line.key}`} d={line.d} fill="none" stroke={DONE} strokeWidth={6} strokeLinecap="round" />
          ))}
        </Svg>
      )}
    </View>
  );
}

function FilterChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={[styles.chip, active && styles.chipOn]}>
      <Text variant="caption" weight="medium" color={active ? colors.paper : colors.ink700} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View style={{ flexDirection: "row", gap: 2 }}>
        {dashed ? [0, 1].map((i) => <View key={i} style={{ width: 7, height: 4, borderRadius: 2, backgroundColor: color }} />) : <View style={{ width: 16, height: 4, borderRadius: 2, backgroundColor: color }} />}
      </View>
      <Text variant="caption" color={colors.ink700}>
        {label}
      </Text>
    </View>
  );
}

/** Used by the segment sheet header. */
export const segmentKm = (n: number) => segmentOf(n)?.km ?? 0;

const styles = StyleSheet.create({
  top: { position: "absolute", start: 12, end: 12, gap: 8 },
  panel: { backgroundColor: glass.bg, borderColor: glass.border, borderWidth: 1, borderRadius: radius.card, padding: 14, gap: 8, shadowColor: colors.ink900, shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
  track: { height: 8, borderRadius: 999, backgroundColor: colors.chart100, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 999, backgroundColor: DONE },
  regionsButton: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32 },
  chip: { minHeight: 34, paddingHorizontal: 12, justifyContent: "center", borderRadius: radius.chip, backgroundColor: glass.bg, borderWidth: 1, borderColor: glass.border },
  chipOn: { backgroundColor: colors.ink900, borderColor: colors.ink900 },
  bottom: { position: "absolute", start: 12, end: 12, gap: 4, alignItems: "flex-start" },
  legend: { flexDirection: "row", gap: 14, backgroundColor: glass.bg, borderColor: glass.border, borderWidth: 1, borderRadius: radius.chip, paddingHorizontal: 12, paddingVertical: 6 },
  attribution: { backgroundColor: "rgba(255,255,255,0.7)", paddingHorizontal: 6, borderRadius: 4, overflow: "hidden" },
  pin: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.brass600, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.paper },
});
