import { Fragment, useMemo, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { parseLegacy, type LegacyPart, type LegacyBlock } from "../shared/legacy";
import { palette, type Palette, type Values } from "./kit";
import { MetricsView } from "./metrics";
import { ReadingView } from "./reading";

type CardPart = Extract<LegacyPart, { kind: "legacy" }>;
type Props = {
  text: string;
  phase?: "streaming" | "complete";
  dark?: boolean;
  c?: Palette;
  markdown?: (text: string) => ReactNode;
};

// This component has no agent, RPC, file or network capabilities. Only adjacent
// prose goes to the host Markdown renderer; legacy content stays inert text.
export function LegacyMessage({
  text,
  phase = "complete",
  dark = false,
  c = palette(dark),
  markdown,
}: Props) {
  const parts = useMemo(() => parseLegacy(text, phase), [text, phase]);
  const prose = (s: string) =>
    markdown ? (
      markdown(s)
    ) : (
      <Text selectable style={{ color: c.ink, fontSize: 15, lineHeight: 23 }}>
        {s}
      </Text>
    );
  if (!parts) return <>{prose(text)}</>;
  return (
    <View testID="iui-legacy" style={{ gap: 13, width: "100%", minWidth: 0 }}>
      {parts.map((part, index) =>
        part.kind === "markdown" ? (
          <Fragment key={index}>{part.text.trim() ? prose(part.text) : null}</Fragment>
        ) : (
          <ArchiveCard key={index} part={part} streaming={phase === "streaming"} c={c} />
        ),
      )}
    </View>
  );
}

function ArchiveCard({ part, c, streaming }: { part: CardPart; c: Palette; streaming: boolean }) {
  const [width, setWidth] = useState(0);
  const pending = streaming && part.incomplete;
  const section = part.title || (part.language === "app" ? "旧版应用" : "旧版卡片");
  return (
    <View
      testID="iui-legacy-card"
      style={{
        width: "100%",
        maxWidth: 840,
        paddingHorizontal: 15,
        paddingTop: 15,
        paddingBottom: pending || !part.source ? 15 : 4,
        borderRadius: 17,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.bg,
        gap: 12,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Text
          accessibilityRole="header"
          style={{ flex: 1, color: c.ink, fontWeight: "600", fontSize: 17, lineHeight: 24 }}
        >
          {section}
        </Text>
        <Text style={{ color: c.muted, fontSize: 12, lineHeight: 19 }}>
          {pending ? "接收中…" : "只读"}
        </Text>
      </View>
      {!pending && (
        <View
          onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width))}
          style={{ gap: 14 }}
        >
          {part.blocks.map((block, index) => (
            <ArchiveBlock key={index} block={block} c={c} width={width} />
          ))}
        </View>
      )}
      {!pending && !!part.source && <SourceDisclosure source={part.source} c={c} />}
    </View>
  );
}

function ArchiveBlock({ block, c, width }: { block: LegacyBlock; c: Palette; width: number }) {
  // Chart exploration (e.g. selecting a point) is confined to this row.
  const [value, setValue] = useState<Values>({});
  if (block.kind !== "widget") {
    const note = block.kind === "note";
    return (
      <Text
        selectable
        style={{ color: note ? c.muted : c.ink, fontSize: note ? 13 : 15, lineHeight: note ? 20 : 23 }}
      >
        {block.text}
      </Text>
    );
  }
  const data = block.widget;
  const props = { width, narrow: width < 470, c };
  // Explicit allowlist. Never route a legacy widget to an app, image, shell,
  // attachment or generic submission handler, even if new widget types appear.
  switch (data.kind) {
    case "card":
    case "list":
    case "table":
    case "comparison":
    case "flow":
    case "snippet":
    case "file":
      return <ReadingView {...props} data={data} />;
    case "line":
    case "bar":
    case "pie":
      return width > 0 ? <MetricsView {...props} data={data} value={value} change={setValue} /> : null;
    default:
      return <Text style={{ color: c.muted }}>此项无法以只读方式显示。</Text>;
  }
}

function SourceDisclosure({ c, source }: { c: Palette; source: string }) {
  // A virtualized row or an edited response may show a different source later.
  // Opening one preview must not expand a replacement automatically.
  const [visible, reveal] = useState<string>();
  const expanded = visible === source;
  return (
    <View style={{ borderTopColor: c.line, borderTopWidth: 1 }}>
      <Pressable
        testID="iui-legacy-source-toggle"
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => reveal(expanded ? undefined : source)}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          minHeight: 44,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Text style={{ fontSize: 13, color: c.muted }}>
          {expanded ? "收起原始代码" : "查看原始代码"}
        </Text>
        <Text style={{ fontSize: 17, color: c.muted }}>{expanded ? "−" : "+"}</Text>
      </Pressable>
      {expanded && (
        <Text
          testID="iui-legacy-source"
          selectable
          style={{
            marginBottom: 11,
            padding: 12,
            borderRadius: 11,
            backgroundColor: c.soft,
            color: c.ink,
            fontFamily: "monospace",
            fontSize: 12,
            lineHeight: 19,
          }}
        >
          {source}
        </Text>
      )}
    </View>
  );
}
