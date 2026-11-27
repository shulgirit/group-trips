import type { BlockConfig } from "@together/shared/layout/client";
import { colors } from "@together/shared/tokens";
import { View } from "react-native";
import { Card } from "@/components/ui/Card";
import { Text } from "@/components/ui/Text";
import { type BlockProps, BlockTitle, useLabel } from "./shared";

/** Bold runs: **like this**. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <Text>
      {parts.map((part, index) =>
        part.startsWith("**") && part.endsWith("**") ? (
          <Text key={index} weight="semibold">
            {part.slice(2, -2)}
          </Text>
        ) : (
          part
        )
      )}
    </Text>
  );
}

/** Paragraphs, "- " bullets, "# " headings and **bold** — deliberately small (no HTML, no links). */
export function RichText({ config }: BlockProps<BlockConfig<"richText">>) {
  const label = useLabel();
  const lines = label(config.body).split("\n");
  return (
    <Card style={{ padding: 18, gap: 10 }}>
      <BlockTitle title={label(config.title)} />
      {lines.map((raw, index) => {
        const line = raw.trimEnd();
        if (!line.trim()) return <View key={index} style={{ height: 2 }} />;
        if (line.startsWith("# "))
          return (
            <Text key={index} variant="headline" weight="medium">
              {line.slice(2)}
            </Text>
          );
        if (/^[-•] /.test(line))
          return (
            <View key={index} style={{ flexDirection: "row", gap: 8, paddingStart: 4 }}>
              <Text color={colors.brass700}>•</Text>
              <View style={{ flex: 1 }}>
                <Inline text={line.slice(2)} />
              </View>
            </View>
          );
        return <Inline key={index} text={line} />;
      })}
    </Card>
  );
}
