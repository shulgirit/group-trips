import type { BlockConfig } from "@together/shared/layout/client";
import { type KmRange, type LngLat, nearestOnRoute, packBounds, pointAtKm, type RoutePack, segmentMidpoint, segmentPortion } from "@together/shared/route/index";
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
 * The route map (full-screen block): the pack's segments on the system map, coloured by km actually walked (green),
 * planned outings (brass, dashed) and not yet (sand grey). Tap near a segment to open it. Group or one family's view.
 * The pack's attribution is shown under the map.
 */

const DONE = colors.route500;
const PLANNED = colors.brass500;
const TODO = "#b9b2a3";
const SELECTED = colors.ink900;

const toLatLng = ([lng, lat]: LngLat) => ({ latitude: lat, longitude: lng });
type BaseLine = { n: number; coordinates: { latitude: number; longitude: number }[] };

/** Built once per pack: the base line of every segment. */
const baseCache = new WeakMap<RoutePack, BaseLine[]>();
function baseLines(pack: RoutePack): BaseLine[] {
  let lines = baseCache.get(pack);
  if (!lines) {
    lines = pack.geometry.map((segment) => ({ n: segment.n, coordinates: segment.coords.map(toLatLng) }));
    baseCache.set(pack, lines);
  }
  return lines;
}

/** The whole route in view, with a little margin. */
function initialRegion(pack: RoutePack): Region {
  const b = packBounds(pack) ?? { minLng: 0, maxLng: 0, minLat: 0, maxLat: 0 };
  return {
    latitude: (b.minLat + b.maxLat) / 2,
    longitude: (b.minLng + b.maxLng) / 2,
    latitudeDelta: Math.max(0.05, (b.maxLat - b.minLat) * 1.15),
    longitudeDelta: Math.max(0.05, (b.maxLng - b.minLng) * 1.15),
  };
}

interface Overlay {
  key: string;
  n: number;
  coordinates: { latitude: number; longitude: number }[];
}

function overlaysOf(pack: RoutePack | undefined, ranges: Map<number, KmRange[]>, prefix: string): Overlay[] {
  const out: Overlay[] = [];
  if (!pack) return out;
  for (const [n, list] of ranges) list.forEach(([from, to], index) => out.push({ key: `${prefix}-${n}-${index}`, n, coordinates: segmentPortion(pack, n, from, to).map(toLatLng) }));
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
  const pack = view?.state.pack;
  const delta = useRef(0);
  const photos = useQuery(api.trail.photos, view ? { tripId, limit: 40 } : "skip");

  const done = useMemo(() => {
    const map = new Map<number, KmRange[]>();
    for (const segment of view?.progress.segments ?? []) if (segment.ranges.length) map.set(segment.n, segment.complete ? [[0, segment.km]] : segment.ranges);
    return map;
  }, [view?.progress]);
  const doneLines = useMemo(() => overlaysOf(pack, done, "done"), [pack, done]);
  const plannedLines = useMemo(() => overlaysOf(pack, view?.planned ?? new Map(), "plan"), [pack, view?.planned]);
  const pins = useMemo(
    () =>
      (photos ?? []).flatMap((photo) => {
        if (!pack) return [];
        const at: LngLat | null = photo.lat != null && photo.lng != null ? [photo.lng, photo.lat] : photo.km != null ? pointAtKm(pack, photo.segment, photo.km) : segmentMidpoint(pack, photo.segment);
        return at ? [{ id: photo.id, segment: photo.segment, coordinate: toLatLng(at) }] : [];
      }),
    [photos, pack]
  );

  const onMapPress = useCallback((point: LngLat) => {
    if (!pack) return;
    const near = nearestOnRoute(pack, point);
    // Accept taps within ~4% of the visible height from the line
    const threshold = Math.max(0.3, (delta.current || initialRegion(pack).latitudeDelta) * 111 * 0.04);
    setSelected(near && near.offKm <= threshold ? near.n : null);
  }, [pack]);

  if (view === null) return null;
  if (view === undefined) return <ActivityIndicator color={colors.ink500} style={{ marginTop: 80 }} />;
  const { progress, state } = view;
  const myFamily = state.families.find((family) => family.id === me.familyId);
  const who = familyId ? (state.families.find((family) => family.id === familyId)?.name ?? "") : text.t("trail.map.group");

  return (
    <View style={{ flex: 1, backgroundColor: colors.chart50 }}>
      {MAPS_AVAILABLE ? (
        <NativeTrailMap pack={view.state.pack} doneLines={doneLines} plannedLines={plannedLines} selected={selected} pins={pins} onPress={onMapPress} onPin={setSelected} onDelta={(value) => (delta.current = value)} />
      ) : (
        <SvgTrailMap pack={view.state.pack} done={done} planned={view.planned} selected={selected} onSelect={setSelected} />
      )}

      {/* Top: total and whose progress */}
      <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.panel}>
          <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
            <Text variant="headline" weight="semibold">
              {text.t("trail.kmOf", { done: formatKm(progress.doneKm), total: formatKm(progress.totalKm) })}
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
              {text.t("trail.progress.segments", { done: progress.completeSegments, total: progress.segmentCount })} · {text.t("trail.map.showing", { who })}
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
          {state.pack.attribution}
        </Text>
      </View>

      <SegmentSheet n={selected} familyId={familyId} onClose={() => setSelected(null)} />
      <Sheet open={regionsOpen} onClose={() => setRegionsOpen(false)} title={text.t("trail.progress.regions")}>
        <RegionBars pack={state.pack} progress={progress} />
      </Sheet>
    </View>
  );
}

const NativeTrailMap = memo(function NativeTrailMap({
  pack,
  doneLines,
  plannedLines,
  selected,
  pins,
  onPress,
  onPin,
  onDelta,
}: {
  pack: RoutePack;
  doneLines: Overlay[];
  plannedLines: Overlay[];
  selected: number | null;
  pins: { id: string; segment: number; coordinate: { latitude: number; longitude: number } }[];
  onPress: (point: LngLat) => void;
  onPin: (n: number) => void;
  onDelta: (delta: number) => void;
}) {
  const base = baseLines(pack);
  const selectedLine = selected ? base[selected - 1] : null;
  const region = useMemo(() => initialRegion(pack), [pack]);
  return (
    <MapView
      style={StyleSheet.absoluteFill}
      initialRegion={region}
      showsUserLocation
      rotateEnabled={false}
      pitchEnabled={false}
      toolbarEnabled={false}
      onRegionChangeComplete={(region) => onDelta(region.latitudeDelta)}
      onPress={(event) => onPress([event.nativeEvent.coordinate.longitude, event.nativeEvent.coordinate.latitude])}
    >
      {base.map((line) => (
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
function SvgTrailMap({ pack, done, planned, selected, onSelect }: { pack: RoutePack; done: Map<number, KmRange[]>; planned: Map<number, KmRange[]>; selected: number | null; onSelect: (n: number) => void }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const paths = useMemo(() => {
    const { width, height } = size;
    if (!width || !height) return null;
    const all = pack.geometry.flatMap((segment) => segment.coords);
    const lngs = all.map((point) => point[0]);
    const lats = all.map((point) => point[1]);
    const [minLng, maxLng, minLat, maxLat] = [Math.min(...lngs), Math.max(...lngs), Math.min(...lats), Math.max(...lats)];
    const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const pad = 24;
    const scale = Math.min((width - pad * 2) / ((maxLng - minLng) * k), (height - pad * 2 - 160) / (maxLat - minLat));
    const offsetX = (width - (maxLng - minLng) * k * scale) / 2;
    const offsetY = 140 + (height - 140 - (maxLat - minLat) * scale) / 2;
    const d = (line: LngLat[]) => line.map(([lng, lat], index) => `${index ? "L" : "M"}${(offsetX + (lng - minLng) * k * scale).toFixed(1)} ${(offsetY + (maxLat - lat) * scale).toFixed(1)}`).join(" ");
    const portions = (ranges: Map<number, KmRange[]>) => [...ranges].flatMap(([n, list]) => list.map(([from, to], index) => ({ key: `${n}-${index}`, d: d(segmentPortion(pack, n, from, to)) })));
    return {
      base: pack.geometry.map((segment) => ({ n: segment.n, d: d(segment.coords) })),
      done: portions(done),
      planned: portions(planned),
    };
  }, [size, pack, done, planned]);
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
