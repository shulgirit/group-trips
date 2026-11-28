import { colors } from "@together/shared/tokens";
import { Bell, BellOff } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { AppState, Linking } from "react-native";
import { useLocale, useT } from "@/lib/i18n";
import { notificationsAllowed, registerDevice } from "@/lib/push";
import { Row } from "./Row";

type Status = "granted" | "denied" | "undetermined" | "unavailable" | null;

/**
 * Settings row for this phone's notifications: shows whether they're on, asks for them when never asked
 * (or after "not now" on the Now card), and sends to the phone's settings when they were refused.
 */
export function NotifyRow({ last = false }: { last?: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const [status, setStatus] = useState<Status>(null);

  const refresh = useCallback(async () => {
    const current = await notificationsAllowed().catch(() => "undetermined" as const);
    if (current === "granted") {
      // Allowed (maybe just now in the phone's settings): make sure this device is registered
      const result = await registerDevice(locale, t("trip.home.navigate")).catch(() => "unavailable" as const);
      setStatus(result === "unavailable" ? "unavailable" : "granted");
    } else setStatus(current);
  }, [locale, t]);

  useEffect(() => {
    refresh();
    // Coming back from the phone's settings
    const subscription = AppState.addEventListener("change", (state) => state === "active" && refresh());
    return () => subscription.remove();
  }, [refresh]);

  async function onPress() {
    if (status === "undetermined") {
      const result = await registerDevice(locale, t("trip.home.navigate"), true).catch(() => "unavailable" as const);
      // iOS asks only once: a refusal now means the phone's settings from here on
      setStatus(result === "granted" ? "granted" : result === "denied" ? "denied" : "unavailable");
    } else if (status === "denied" || status === "granted") Linking.openSettings().catch(() => undefined);
  }

  const description =
    status === "granted" ? t("settings.notify.on") : status === "denied" ? t("settings.notify.blocked") : status === "unavailable" ? t("settings.notify.unavailable") : t("settings.notify.off");
  return (
    <Row
      icon={status === "granted" ? Bell : BellOff}
      tone={status === "denied" ? colors.terra600 : colors.ink700}
      label={t("settings.notify.title")}
      description={status === null ? undefined : description}
      onPress={status === null || status === "unavailable" ? undefined : onPress}
      last={last}
    />
  );
}
