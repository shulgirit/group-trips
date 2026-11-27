import { api } from "@together/backend/api";
import { LAYOUT_RENDERER_VERSION } from "@together/shared/layout/client";
import { useConvexAuth, useMutation } from "convex/react";
import * as Application from "expo-application";
import { getLocales } from "expo-localization";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";

/**
 * Presence for the owner's admin panel (last seen, platform, app version, daily actives, retention).
 * Calls presence.heartbeat when signed in, on mount and whenever the app returns to the foreground; the
 * server throttles writes. `country` is the device's region setting, not a location.
 *
 * Mount once, inside the Convex provider (e.g. the root layout): `usePresenceHeartbeat()`.
 */
export function usePresenceHeartbeat(): void {
  const { isAuthenticated } = useConvexAuth();
  const heartbeat = useMutation(api.presence.heartbeat);

  useEffect(() => {
    if (!isAuthenticated) return;
    const beat = () => {
      const region = getLocales()[0]?.regionCode ?? undefined;
      heartbeat({
        platform: Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web",
        appVersion: Application.nativeApplicationVersion ?? undefined,
        // Lets the admin panel warn when a trip layout needs a newer app than some members have
        layoutRenderer: LAYOUT_RENDERER_VERSION,
        country: region && /^[A-Za-z]{2}$/.test(region) ? region : undefined,
      }).catch(() => undefined);
    };
    beat();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") beat();
    });
    return () => subscription.remove();
  }, [isAuthenticated, heartbeat]);
}
