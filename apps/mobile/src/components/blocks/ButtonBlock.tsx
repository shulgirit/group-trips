import type { BlockConfig } from "@together/shared/layout/client";
import { Button } from "@/components/ui/Button";
import { type BlockProps, lucideFor, useLabel, useRunAction } from "./shared";

export function ButtonBlock({ config }: BlockProps<BlockConfig<"button">>) {
  const label = useLabel();
  const run = useRunAction();
  return <Button label={label(config.label)} icon={config.icon ? lucideFor(config.icon) : undefined} tone={config.tone ?? "primary"} size="lg" onPress={() => run(config.action)} />;
}
