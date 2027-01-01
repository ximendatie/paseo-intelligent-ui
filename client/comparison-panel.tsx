import { useState } from "react";
import { Pressable, Text, View, type TextStyle } from "react-native";
import type { Palette } from "./kit";
import type { ComparisonRow } from "./comparison";

type Action = { label: string; action: () => void; c: Palette };
export function CompareAction({ label, action, c }: Action) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={action}
      hitSlop={4}
      style={({ pressed }) => ({
        minHeight: 36,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingHorizontal: 10,
        borderRadius: 11,
        backgroundColor: pressed ? c.tint : c.soft,
      })}
    >
      {label === "保留对比" && (
        <View style={{ width: 14, height: 14, flexDirection: "row", alignItems: "center", gap: 2 }}>
          {[9, 14].map((height) => (
            <View
              key={height}
              style={{ height, width: 5, borderRadius: 2, borderWidth: 1.4, borderColor: c.accent }}
            />
          ))}
        </View>
      )}
      <Text style={{ color: c.accent, fontSize: 13, lineHeight: 19, fontWeight: "500" }}>{label}</Text>
    </Pressable>
  );
}

export function ComparisonPanel({
  comparison,
  c,
  width,
  swap,
}: {
  comparison: { changes: ComparisonRow[]; metrics: ComparisonRow[] };
  c: Palette;
  width: number;
  swap: () => void;
}) {
  const [all, expand] = useState(false);
  const { changes, metrics } = comparison;
  const compact = width < 470;
  const rows = [...changes, ...metrics];
  const limit = 6;
  const labels = { fontSize: 13, lineHeight: 19, color: c.muted };
  const columns = { flexDirection: "row", alignItems: "center", gap: compact ? 6 : 14 } as const;
  const number: TextStyle = {
    textAlign: "right",
    fontVariant: ["tabular-nums"],
    fontSize: compact ? 14 : 15,
    lineHeight: 21,
    flex: 1,
    minWidth: 0,
  };
  const label = { flex: compact ? 1.24 : 1.5, minWidth: 0 };
  return (
    <View
      testID="iui-comparison"
      style={{ gap: 10, borderTopWidth: 1, borderColor: c.line, paddingTop: 12 }}
    >
      {!changes.length ? (
        <Text style={{ ...labels, color: c.accent }} accessibilityLiveRegion="polite">
          已保留当前方案，调整参数可看差额。
        </Text>
      ) : (
        <>
          <View style={{ ...columns, justifyContent: "space-between" }}>
            <Text accessibilityRole="header" style={{ fontSize: 16, color: c.ink, fontWeight: "600" }}>
              方案对比
            </Text>
            <CompareAction c={c} label="交换方案" action={swap} />
          </View>
          <View style={{ ...columns, paddingBottom: 7, borderBottomWidth: 1, borderColor: c.line }}>
            <Text style={{ ...labels, ...label }}>项目</Text>
            <Text style={{ ...number, ...labels }}>已保留</Text>
            <Text style={{ ...number, ...labels, color: c.accent, fontWeight: "600" }}>当前</Text>
            {!compact && <Text style={{ ...number, ...labels }}>差额</Text>}
          </View>
          {(all ? rows : rows.slice(0, limit)).map((r, i) => (
            <View
              key={r.id}
              testID={"compare-" + r.id}
              style={{
                ...columns,
                ...(i === changes.length
                  ? { paddingTop: 10, borderTopWidth: 1, borderColor: c.line }
                  : {}),
              }}
            >
              <Text style={{ ...labels, ...label, color: c.ink }}>{r.label}</Text>
              <Text style={{ ...number, color: c.muted }}>{r.before}</Text>
              <View style={{ flex: 1, minWidth: 0, alignItems: "stretch" }}>
                <Text style={{ ...number, flex: undefined, color: c.ink, fontWeight: "600" }}>
                  {r.after}
                </Text>
                {compact && r.delta && (
                  <Text style={{ ...labels, textAlign: "right", color: c.accent }}>{r.delta}</Text>
                )}
              </View>
              {!compact && (
                <Text style={{ ...number, color: r.delta ? c.accent : c.muted, fontWeight: "500" }}>
                  {r.delta ?? "—"}
                </Text>
              )}
            </View>
          ))}
          {rows.length > limit && (
            <CompareAction
              label={all ? "收起对比明细" : "查看全部 " + rows.length + " 项"}
              c={c}
              action={() => expand(!all)}
            />
          )}
          <Text style={labels}>仅发送当前输入，保留值只在本页可见。</Text>
        </>
      )}
    </View>
  );
}
