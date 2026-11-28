import { api } from "@together/backend/api";
import { colors } from "@together/shared/tokens";
import { useConvexAuth, useQuery } from "convex/react";
import { Redirect, Stack, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { ActivityIndicator, View } from "react-native";
import { fontFor } from "@/lib/fonts";
import { buildLayoutState, TripLayoutProvider, useLayoutQuery } from "@/lib/layout";
import { LiveShareBridge } from "@/lib/live-share";
import { useLocale, useT } from "@/lib/i18n";
import { TripProvider } from "@/lib/trip";

/**
 * Every /t/<trip> screen: resolves the link (a Convex id, or the Firestore id
 * of a migrated trip), checks the caller is a member, then provides the trip.
 * The tabs live in (tabs); detail and tool screens push over them.
 */
export default function TripLayout() {
  const t = useT();
  const { locale } = useLocale();
  const { tripId: ref } = useLocalSearchParams<{ tripId: string }>();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const tripId = useQuery(api.trips.resolve, isAuthenticated ? { ref: String(ref) } : "skip");
  const data = useQuery(api.trips.get, tripId ? { tripId } : "skip");
  // Trip Layouts: null (= the default app) for almost every trip. Loaded alongside the trip (same round trip) so the
  // tab bar never changes after it appears; a failure reads as null.
  const layoutRaw = useLayoutQuery(tripId);
  const role = data?.me.role;
  const layout = useMemo(() => (role ? buildLayoutState(layoutRaw, role) : null), [layoutRaw, role]);

  if (!isLoading && !isAuthenticated) return <Redirect href="/welcome" />;
  if (tripId === null) return <Redirect href="/trips" />;
  if (!data || layoutRaw === undefined) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.chart50 }}>
        <ActivityIndicator color={colors.ink500} />
      </View>
    );
  }

  const title = { fontFamily: fontFor(locale, "semibold", false), color: colors.ink900 };
  return (
    <TripProvider value={data}>
      <TripLayoutProvider tripId={data.trip._id} value={layout}>
        {layout?.spec.features?.liveLocation === false ? null : <LiveShareBridge />}
        <Stack
          screenOptions={{
            headerShown: true,
            headerShadowVisible: false,
            headerStyle: { backgroundColor: colors.chart50 },
            headerTitleStyle: title,
            headerTintColor: colors.ink900,
            headerBackButtonDisplayMode: "minimal",
            contentStyle: { backgroundColor: colors.chart50 },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="documents" options={{ title: t("money.docs.title") }} />
          <Stack.Screen name="families" options={{ title: "" }} />
          <Stack.Screen name="invites" options={{ title: t("product.admin.inviteTitle") }} />
          <Stack.Screen name="members" options={{ title: "" }} />
          <Stack.Screen name="settings" options={{ title: t("settings.title") }} />
          <Stack.Screen name="expenses" options={{ title: "" }} />
          <Stack.Screen name="expense/new" options={{ presentation: "modal", title: t("money.add.title") }} />
          <Stack.Screen name="polls" options={{ title: "" }} />
          <Stack.Screen name="poll/new" options={{ presentation: "modal", title: t("polls.new.title") }} />
          <Stack.Screen name="event/[eventId]" options={{ title: "" }} />
          <Stack.Screen name="event/new" options={{ presentation: "modal", title: t("trip.quickAdd.addEvent") }} />
          <Stack.Screen name="place/[placeId]" options={{ title: "", headerTransparent: true }} />
          <Stack.Screen name="place/new" options={{ presentation: "modal", title: t("trip.newPlace.title") }} />
          {/* Route expedition (trail blocks) */}
          <Stack.Screen name="outing/[outingId]" options={{ title: "" }} />
          <Stack.Screen name="outing/new" options={{ presentation: "modal", title: t("trail.outing.newTitle") }} />
          <Stack.Screen name="outing/walked" options={{ title: "" }} />
          <Stack.Screen name="family-edit" options={{ presentation: "modal", title: "" }} />
          <Stack.Screen name="stages" options={{ title: t("trail.stages.title") }} />
          {/* Trip Layouts: a layout screen (or a built-in that isn't on a tab) pushed over the tabs */}
          <Stack.Screen name="s/[screenId]" options={{ title: "" }} />
        </Stack>
      </TripLayoutProvider>
    </TripProvider>
  );
}
