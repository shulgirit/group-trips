import type { BlockConfig } from "@together/shared/layout/client";
import { colors } from "@together/shared/tokens";
import { useEffect, useState } from "react";
import { Countdown } from "@/components/trip/Countdown";
import { Card } from "@/components/ui/Card";
import { Text } from "@/components/ui/Text";
import { useT } from "@/lib/i18n";
import { useTrip } from "@/lib/trip";
import { type BlockProps, useLabel } from "./shared";

/** Days · hours · min · sec to the trip's start (or a set date), then a "we're off" line. */
export function CountdownBlock({ config }: BlockProps<BlockConfig<"countdown">>) {
  const t = useT();
  const label = useLabel();
  const { config: trip } = useTrip();
  const target = config.target === "tripStart" ? trip.countdownTarget : config.target;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const done = new Date(target).getTime() <= now;
  return (
    <Card style={{ padding: 18, gap: 4 }}>
      <Text variant="small" weight="medium" color={colors.brass700}>
        {label(config.title)}
      </Text>
      {done ? <Text variant="title">{label(config.doneText) || t("layout.countdown.done")}</Text> : <Countdown targetIso={target} />}
    </Card>
  );
}
