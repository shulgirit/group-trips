import { api } from "@together/backend/api";
import type { BlockConfig } from "@together/shared/layout/client";
import {
  allBadges,
  earnedBadges,
  type KmRange,
  type LngLat,
  nearestOnRoute,
  packBounds,
  pointAtKm,
  type RoutePack,
  type RouteStage,
  segmentMidpoint,
  segmentOf,
  segmentPortion,
  stageAt,
  stageMidKm,
  stageMinAge,
  type StageStatus,
} from "@together/shared/route/index";
import { colors, trailColors as k } from "@together/shared/tokens";
import { useQuery } from "convex/react";
import { type Href, router } from "expo-router";
import { Camera } from "lucide-react-native";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, type LayoutChangeEvent, Platform, Pressable, Text as RNText, StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline, type Region } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { type BlockProps, useRunAction } from "@/components/blocks/shared";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useTripLayout } from "@/lib/layout";
import { MAPS_AVAILABLE } from "@/lib/maps";
import { useTrip } from "@/lib/trip";
import { BigButton, Pill } from "./kid";
import { StageSheet } from "./StageSheet";
import { BADGE_ICONS } from "./TrailProgressBlock";
import { formatKm, nextOuting, outingStage, useTrailText, useTrailView } from "./useTrail";

/**
 * The route map (full-screen block), made for families: the route still ahead in thick orange on a white casing,
 * walked parts green, planned outings dashed blue, on a muted base map. Zoomed in, every kid-sized stage shows a
 * numbered dot; tap a dot or the line to open the stage. Top: km walked together, stages done, stamps. Bottom: the
 * next outing and "new outing". The pack's attribution is shown under the map.
 */

const AHEAD_WIDTH = 6;
const CASING_WIDTH = 11;
const WALKED_WIDTH = 8;
/** Stage dots appear below this latitude span (degrees) */
const DOTS_BELOW = 0.45;
const MAX_DOTS = 80;

const STATUS_COLOR: Record<StageStatus, string> = { done: k.walked, planned: k.planned, free: k.ahead };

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
    latitudeDelta: Math.max(0.05, (b.maxLat - b.minLat) * 1.25),
    longitudeDelta: Math.max(0.05, (b.maxLng - b.minLng) * 1.25),
  };
}

/** A quiet, light base map for Google Maps (Android): fewer colours and labels so the route stands out. */
const MUTED_STYLE = [
  { featureType: "all", elementType: "geometry", stylers: [{ saturation: -60 }, { lightness: 20 }] },
  { featureType: "all", elementType: "labels.text.fill", stylers: [{ saturation: -80 }, { lightness: 20 }] },
  { featureType: "poi", elementType: "labels", stylers: [{ visibility: "off" }] },
  { featureType: "poi.business", stylers: [{ visibility: "off" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { featureType: "road", elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#cfe6f2" }] },
  { featureType: "landscape.natural", elementType: "geometry", stylers: [{ color: "#f3eee2" }] },
];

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

interface Dot {
  id: string;
  label: string;
  stage: RouteStage;
  status: StageStatus;
  coordinate: { latitude: number; longitude: number };
}

export function TrailMap(_props: BlockProps<BlockConfig<"trailMap">>) {
  const { id: tripId, doc } = useTrip();
  const insets = useSafeAreaInsets();
  const text = useTrailText();
  const { t, code } = text;
  const view = useTrailView();
  const layout = useTripLayout();
  const runAction = useRunAction();
  const [selected, setSelected] = useState<string | null>(null);
  const [region, setRegion] = useState<Region | null>(null);
  const pack = view?.state.pack;
  const photos = useQuery(api.trail.photos, view ? { tripId, limit: 40 } : "skip");

  const done = useMemo(() => {
    const map = new Map<number, KmRange[]>();
    for (const segment of view?.progress.segments ?? []) if (segment.ranges.length) map.set(segment.n, segment.complete ? [[0, segment.km]] : segment.ranges);
    return map;
  }, [view?.progress]);
  const doneLines = useMemo(() => overlaysOf(pack, done, "done"), [pack, done]);
  const plannedLines = useMemo(() => overlaysOf(pack, view?.planned ?? new Map(), "plan"), [pack, view?.planned]);
  const dots = useMemo<Dot[]>(() => {
    if (!pack || !view) return [];
    return view.stages.flatMap((stage) => {
      const at = pointAtKm(pack, stage.n, stageMidKm(stage));
      return at ? [{ id: stage.id, label: code(stage), stage, status: view.status.get(stage.id) ?? "free", coordinate: toLatLng(at) }] : [];
    });
  }, [pack, view, code]);
  const visibleDots = useMemo(() => {
    if (!region || region.latitudeDelta > DOTS_BELOW) return [];
    const { latitude, longitude, latitudeDelta, longitudeDelta } = region;
    return dots
      .filter((dot) => Math.abs(dot.coordinate.latitude - latitude) <= latitudeDelta * 0.6 && Math.abs(dot.coordinate.longitude - longitude) <= longitudeDelta * 0.6)
      .slice(0, MAX_DOTS);
  }, [dots, region]);
  const selectedLine = useMemo(() => {
    const stage = view?.stages.find((candidate) => candidate.id === selected);
    return stage && pack ? segmentPortion(pack, stage.n, stage.fromKm, stage.toKm).map(toLatLng) : null;
  }, [selected, view?.stages, pack]);
  const pins = useMemo(
    () =>
      (photos ?? []).flatMap((photo) => {
        if (!pack) return [];
        const at: LngLat | null = photo.lat != null && photo.lng != null ? [photo.lng, photo.lat] : photo.km != null ? pointAtKm(pack, photo.segment, photo.km) : segmentMidpoint(pack, photo.segment);
        return at ? [{ id: photo.id, segment: photo.segment, km: photo.km, coordinate: toLatLng(at) }] : [];
      }),
    [photos, pack]
  );

  const regionRef = useRef<Region | null>(null);
  const onMapPress = useCallback(
    (point: LngLat) => {
      if (!pack || !view) return;
      const near = nearestOnRoute(pack, point);
      // Accept taps within ~5% of the visible height from the line
      const threshold = Math.max(0.25, (regionRef.current?.latitudeDelta ?? initialRegion(pack).latitudeDelta) * 111 * 0.05);
      setSelected(near && near.offKm <= threshold ? (stageAt(view.stages, near.n, near.km)?.id ?? null) : null);
    },
    [pack, view]
  );
  const onPin = useCallback(
    (segment: number, km: number | null) => {
      if (!view) return;
      const segmentKm = view.state.pack.segments[segment - 1]?.km ?? 0;
      setSelected(stageAt(view.stages, segment, km ?? segmentKm / 2)?.id ?? null);
    },
    [view]
  );

  if (view === null) return null;
  if (view === undefined) return <ActivityIndicator color={colors.ink500} style={{ marginTop: 80 }} />;
  const { state, groupProgress, stages, doneStages } = view;
  const earned = earnedBadges(state.pack, groupProgress, stages);
  const badgeTotal = allBadges({ regions: state.pack.regions, stages }).length;
  const outingsDone = state.outings.filter((outing) => outing.status === "done").length;
  const progressScreen = layout?.spec.screens.some((screen) => screen.id === "progress");
  const next = nextOuting(state);
  const nextStage = next ? outingStage(stages, next) : null;
  const nextSegment = nextStage ? segmentOf(state.pack, nextStage.n) : null;
  const nextKm = next ? next.parts.reduce((sum, part) => sum + (part.toKm - part.fromKm), 0) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: "#eaf3f7" }}>
      {MAPS_AVAILABLE ? (
        <NativeTrailMap
          pack={state.pack}
          doneLines={doneLines}
          plannedLines={plannedLines}
          selectedLine={selectedLine}
          dots={visibleDots}
          selected={selected}
          pins={pins}
          onPress={onMapPress}
          onDot={setSelected}
          onPin={onPin}
          onRegion={(value) => {
            regionRef.current = value;
            setRegion(value);
          }}
        />
      ) : (
        <SvgTrailMap pack={state.pack} done={done} planned={view.planned} selected={selected} stages={stages} onSelect={setSelected} />
      )}

      {/* Top: the trip, km together, stages, stamps */}
      <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.topCard}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
            <Text weight="semibold" color={k.ink} style={{ fontSize: 22, lineHeight: 28, flex: 1 }} numberOfLines={1}>
              {doc.name}
            </Text>
            {outingsDone > 0 ? (
              <Text variant="small" color={k.muted}>
                {t("trail.home.outings", { count: outingsDone })}
              </Text>
            ) : null}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text weight="semibold" color={k.walked} style={{ fontSize: 34, lineHeight: 40 }}>
              {formatKm(groupProgress.doneKm)}
            </Text>
            <View style={{ flex: 1 }}>
              <Text color={k.ink} style={{ fontSize: 15, lineHeight: 20 }}>
                {t("trail.home.together")}
              </Text>
              <Text color={k.muted} style={{ fontSize: 15, lineHeight: 20 }}>
                {t("trail.home.stagesOf", { done: doneStages, total: stages.length })}
              </Text>
            </View>
          </View>
          <Pressable
            accessibilityRole={progressScreen ? "button" : undefined}
            accessibilityLabel={t("trail.progress.badges")}
            disabled={!progressScreen}
            onPress={() => runAction({ kind: "screen", screen: "progress" })}
            style={{ flexDirection: "row", gap: 6 }}
          >
            {earned.slice(-4).map((badge) => (
              <View key={badge.id} style={[styles.stamp, { backgroundColor: k.sun }]}>
                <Icon icon={BADGE_ICONS[badge.icon]} size={17} color={k.ink} />
              </View>
            ))}
            {badgeTotal - earned.length > 0 ? (
              <View style={[styles.stamp, { backgroundColor: k.sand }]}>
                <RNText style={styles.stampMore}>+{badgeTotal - earned.length}</RNText>
              </View>
            ) : null}
          </Pressable>
        </View>
        <View style={styles.legend} pointerEvents="none">
          <Legend color={k.walked} label={t("trail.map.done")} />
          <Legend color={k.planned} label={t("trail.map.planned")} dashed />
          <Legend color={k.ahead} label={t("trail.home.ahead")} />
        </View>
      </View>

      {/* Bottom: the next outing and a new one */}
      <View style={[styles.bottom, { bottom: insets.bottom + 88 }]} pointerEvents="box-none">
        <Text variant="caption" color={k.muted} style={styles.attribution}>
          {state.pack.attribution}
        </Text>
        <View style={styles.bottomCard}>
          {next ? (
            <>
              <Text variant="small" weight="semibold" color={k.planned}>
                {next.day ? t("trail.home.next", { date: text.shortDay(next.day) }) : t("trail.home.nextUndecided")}
                {next.day && next.startTime ? ` · ${next.startTime}` : ""}
              </Text>
              <Text weight="semibold" color={k.ink} style={{ fontSize: 20, lineHeight: 26 }} numberOfLines={2}>
                {nextStage ? `${t("trail.stage.code", { code: text.code(nextStage) })} · ${next.title || text.stageTitle(nextStage, stages)}` : text.outingTitle(next)}
              </Text>
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                <Pill tone="green" label={text.km(nextKm)} />
                {nextSegment && nextStage ? <Pill tone="green" label={`${t(`trail.effort.${nextSegment.effort}`)} · ${t("trail.stage.age", { age: stageMinAge(nextSegment) })}`} /> : null}
                {next.familyIds.length ? <Pill label={t("trail.home.families", { count: next.familyIds.length })} /> : null}
              </View>
            </>
          ) : (
            <Text weight="semibold" color={k.ink} style={{ fontSize: 18, lineHeight: 24 }}>
              {t("trail.home.none")}
            </Text>
          )}
          <View style={{ flexDirection: "row", gap: 10 }}>
            {next ? <BigButton label={t("trail.home.details")} height={52} onPress={() => router.push(`/t/${tripId}/outing/${next.id}` as Href)} style={{ flex: 1 }} /> : null}
            {state.can.plan ? <BigButton tone="orange" label={t("trail.home.newOuting")} height={52} onPress={() => router.push(`/t/${tripId}/stages` as Href)} style={{ flex: 1 }} /> : null}
          </View>
        </View>
      </View>

      <StageSheet stageId={selected} onClose={() => setSelected(null)} />
    </View>
  );
}

const NativeTrailMap = memo(function NativeTrailMap({
  pack,
  doneLines,
  plannedLines,
  selectedLine,
  dots,
  selected,
  pins,
  onPress,
  onDot,
  onPin,
  onRegion,
}: {
  pack: RoutePack;
  doneLines: Overlay[];
  plannedLines: Overlay[];
  selectedLine: { latitude: number; longitude: number }[] | null;
  dots: Dot[];
  selected: string | null;
  pins: { id: string; segment: number; km: number | null; coordinate: { latitude: number; longitude: number } }[];
  onPress: (point: LngLat) => void;
  onDot: (id: string) => void;
  onPin: (segment: number, km: number | null) => void;
  onRegion: (region: Region) => void;
}) {
  const base = baseLines(pack);
  const region = useMemo(() => initialRegion(pack), [pack]);
  return (
    <MapView
      style={StyleSheet.absoluteFill}
      initialRegion={region}
      mapType={Platform.OS === "ios" ? "mutedStandard" : "standard"}
      customMapStyle={Platform.OS === "android" ? MUTED_STYLE : undefined}
      showsPointsOfInterests={false}
      showsUserLocation
      rotateEnabled={false}
      pitchEnabled={false}
      toolbarEnabled={false}
      onMapReady={() => onRegion(region)}
      onRegionChangeComplete={onRegion}
      onPress={(event) => onPress([event.nativeEvent.coordinate.longitude, event.nativeEvent.coordinate.latitude])}
    >
      {base.map((line) => (
        <Polyline key={`case-${line.n}`} coordinates={line.coordinates} strokeColor={k.casing} strokeWidth={CASING_WIDTH} lineCap="round" lineJoin="round" zIndex={1} />
      ))}
      {base.map((line) => (
        <Polyline key={`base-${line.n}`} coordinates={line.coordinates} strokeColor={k.ahead} strokeWidth={AHEAD_WIDTH} lineCap="round" lineJoin="round" zIndex={2} />
      ))}
      {plannedLines.map((line) => (
        <Polyline key={line.key} coordinates={line.coordinates} strokeColor={k.planned} strokeWidth={AHEAD_WIDTH} lineDashPattern={[4, 10]} lineCap="round" zIndex={3} />
      ))}
      {doneLines.map((line) => (
        <Polyline key={line.key} coordinates={line.coordinates} strokeColor={k.walked} strokeWidth={WALKED_WIDTH} lineCap="round" lineJoin="round" zIndex={4} />
      ))}
      {selectedLine && <Polyline key="selected" coordinates={selectedLine} strokeColor={k.ink} strokeWidth={3} zIndex={5} />}
      {dots.map((dot) => (
        <StageDot key={`${dot.id}-${dot.status}-${dot.id === selected ? 1 : 0}`} dot={dot} selected={dot.id === selected} onPress={onDot} />
      ))}
      {pins.map((pin) => (
        <Marker
          key={pin.id}
          coordinate={pin.coordinate}
          tracksViewChanges={false}
          anchor={{ x: 0.5, y: 0.5 }}
          onPress={(event) => {
            event.stopPropagation();
            onPin(pin.segment, pin.km);
          }}
        >
          <View style={styles.pin}>
            <Icon icon={Camera} size={12} color="#ffffff" />
          </View>
        </Marker>
      ))}
    </MapView>
  );
});

/** A numbered stage dot. Custom marker views render reliably only while tracked, so tracking stops after a moment. */
function StageDot({ dot, selected, onPress }: { dot: Dot; selected: boolean; onPress: (id: string) => void }) {
  const [track, setTrack] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setTrack(false), 800);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Marker
      coordinate={dot.coordinate}
      tracksViewChanges={track}
      anchor={{ x: 0.5, y: 0.5 }}
      zIndex={10}
      onPress={(event) => {
        event.stopPropagation();
        onPress(dot.id);
      }}
    >
      <View style={[styles.dot, { backgroundColor: STATUS_COLOR[dot.status], borderColor: selected ? k.ink : "#ffffff" }]}>
        <RNText style={styles.dotText}>{dot.label}</RNText>
      </View>
    </Marker>
  );
}

/** Android builds without a Google Maps key: the same colours on a plain drawing (no tiles). */
function SvgTrailMap({
  pack,
  done,
  planned,
  selected,
  stages,
  onSelect,
}: {
  pack: RoutePack;
  done: Map<number, KmRange[]>;
  planned: Map<number, KmRange[]>;
  selected: string | null;
  stages: RouteStage[];
  onSelect: (id: string) => void;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const paths = useMemo(() => {
    const { width, height } = size;
    if (!width || !height) return null;
    const all = pack.geometry.flatMap((segment) => segment.coords);
    const lngs = all.map((point) => point[0]);
    const lats = all.map((point) => point[1]);
    const [minLng, maxLng, minLat, maxLat] = [Math.min(...lngs), Math.max(...lngs), Math.min(...lats), Math.max(...lats)];
    const kx = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const pad = 24;
    const top = 220;
    const bottom = 260;
    const scale = Math.min((width - pad * 2) / ((maxLng - minLng) * kx), (height - top - bottom) / (maxLat - minLat));
    const offsetX = (width - (maxLng - minLng) * kx * scale) / 2;
    const offsetY = top + (height - top - bottom - (maxLat - minLat) * scale) / 2;
    const d = (line: LngLat[]) => line.map(([lng, lat], index) => `${index ? "L" : "M"}${(offsetX + (lng - minLng) * kx * scale).toFixed(1)} ${(offsetY + (maxLat - lat) * scale).toFixed(1)}`).join(" ");
    const portions = (ranges: Map<number, KmRange[]>) => [...ranges].flatMap(([n, list]) => list.map(([from, to], index) => ({ key: `${n}-${index}`, d: d(segmentPortion(pack, n, from, to)) })));
    return {
      base: pack.geometry.map((segment) => ({ n: segment.n, d: d(segment.coords) })),
      stages: stages.map((stage) => ({ id: stage.id, d: d(segmentPortion(pack, stage.n, stage.fromKm, stage.toKm)) })),
      done: portions(done),
      planned: portions(planned),
    };
  }, [size, pack, done, planned, stages]);
  const selectedPath = paths?.stages.find((stage) => stage.id === selected);
  return (
    <View style={StyleSheet.absoluteFill} onLayout={(event: LayoutChangeEvent) => setSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}>
      {paths && (
        <Svg width={size.width} height={size.height}>
          {paths.base.map((line) => (
            <Path key={`c${line.n}`} d={line.d} fill="none" stroke={k.casing} strokeWidth={CASING_WIDTH} strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {paths.stages.map((line) => (
            <Path key={`s${line.id}`} d={line.d} fill="none" stroke={k.ahead} strokeWidth={AHEAD_WIDTH} strokeLinecap="round" onPress={() => onSelect(line.id)} />
          ))}
          {paths.planned.map((line) => (
            <Path key={`p${line.key}`} d={line.d} fill="none" stroke={k.planned} strokeWidth={AHEAD_WIDTH} strokeDasharray="4 10" strokeLinecap="round" />
          ))}
          {paths.done.map((line) => (
            <Path key={`d${line.key}`} d={line.d} fill="none" stroke={k.walked} strokeWidth={WALKED_WIDTH} strokeLinecap="round" />
          ))}
          {selectedPath ? <Path d={selectedPath.d} fill="none" stroke={k.ink} strokeWidth={3} /> : null}
        </Svg>
      )}
    </View>
  );
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 3, width: 22 }}>
        {dashed ? [0, 1, 2].map((i) => <View key={i} style={{ width: 5, height: 6, borderRadius: 3, backgroundColor: color }} />) : <View style={{ width: 22, height: 6, borderRadius: 3, backgroundColor: color }} />}
      </View>
      <Text variant="small" color={k.ink}>
        {label}
      </Text>
    </View>
  );
}

const shadow = { shadowColor: k.ink, shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 4 };
const styles = StyleSheet.create({
  top: { position: "absolute", start: 16, end: 16, gap: 10 },
  topCard: { backgroundColor: "#ffffff", borderRadius: 24, paddingHorizontal: 18, paddingVertical: 16, gap: 10, ...shadow },
  stamp: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  stampMore: { fontSize: 12, color: "#6b746f", fontWeight: "600" },
  legend: { alignSelf: "flex-end", backgroundColor: "#ffffff", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, gap: 6, ...shadow, shadowOpacity: 0.1 },
  bottom: { position: "absolute", start: 12, end: 12, gap: 6 },
  bottomCard: { backgroundColor: "#ffffff", borderRadius: 28, padding: 18, gap: 12, ...shadow, shadowOpacity: 0.14 },
  attribution: { alignSelf: "flex-start", backgroundColor: "rgba(255,255,255,0.75)", paddingHorizontal: 6, borderRadius: 4, overflow: "hidden" },
  dot: { minWidth: 30, height: 30, paddingHorizontal: 5, borderRadius: 15, borderWidth: 3, alignItems: "center", justifyContent: "center" },
  dotText: { color: "#ffffff", fontSize: 12, fontWeight: "700" },
  pin: { width: 24, height: 24, borderRadius: 12, backgroundColor: k.ink, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#ffffff" },
});
