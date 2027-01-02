import { useState, type ReactNode } from "react";
import { View, Text, Pressable, Platform, type TextStyle, type ViewStyle } from "react-native";
import { sortedRows, type Reading, type Sort } from "../shared/reading";
import type { Palette, WidgetProps } from "./kit";

type Props = Pick<WidgetProps<Reading>, "data" | "c" | "width" | "narrow">;
type Info<K extends Reading["kind"]> = Extract<Reading, { kind: K }>;
const row: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 10 };
const wrap: ViewStyle = { ...row, flexWrap: "wrap" };
const flex: ViewStyle = { flex: 1, minWidth: 0 };
const mono = Platform.OS === "ios" ? "Menlo" : "monospace";
const small = (c: Palette): TextStyle => ({ color: c.muted, fontSize: 13, lineHeight: 19 });
const text = (c: Palette): TextStyle => ({ color: c.ink, fontSize: 15, lineHeight: 23 });
const line = (c: Palette): ViewStyle => ({ borderTopColor: c.line, borderTopWidth: 1 });
const digits: TextStyle = { fontVariant: ["tabular-nums"] };

function Action({
  label,
  press,
  children,
  expanded,
  selected,
  style,
}: {
  label: string;
  press: () => void;
  children: ReactNode;
  expanded?: boolean;
  selected?: boolean;
  style?: ViewStyle;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded, selected }}
      onPress={press}
      style={({ pressed }) => ({
        minHeight: 40,
        maxWidth: "100%",
        justifyContent: "center",
        ...style,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      {children}
    </Pressable>
  );
}
function Disclosure({
  c,
  show,
  hide,
  children,
}: {
  c: Palette;
  show: string;
  hide: string;
  children: ReactNode;
}) {
  const [open, set] = useState(false);
  const label = open ? hide : show;
  return (
    <View style={{ gap: 6 }}>
      {open && children}
      <Action label={label} expanded={open} press={() => set(!open)} style={{ alignSelf: "flex-start" }}>
        <Text style={{ ...small(c), fontWeight: "600", color: c.accent }}>
          {label}　{open ? "−" : "＋"}
        </Text>
      </Action>
    </View>
  );
}

function Summary({ data, c, width }: { data: Info<"card">; c: Palette; width: number }) {
  const stacked = width < 355;
  return (
    <View style={{ gap: 14 }}>
      <Text selectable style={text(c)}>
        {data.body}
      </Text>
      {data.facts && (
        <View
          style={{
            ...wrap,
            alignItems: "stretch",
            gap: 16,
            padding: 16,
            backgroundColor: c.soft,
            borderRadius: 14,
          }}
        >
          {data.facts.map(({ label, value }, i) => (
            <View
              key={i}
              style={{
                gap: 5,
                flexGrow: 1,
                flexBasis: stacked ? "100%" : 108,
                maxWidth: "100%",
                ...(stacked
                  ? { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }
                  : {}),
              }}
            >
              <Text style={{ ...small(c), ...(stacked ? { flexShrink: 1, maxWidth: "45%" } : {}) }}>
                {label}
              </Text>
              <Text
                selectable
                style={{
                  ...digits,
                  color: i === 0 ? c.accent : c.ink,
                  ...(stacked ? { flexShrink: 1, textAlign: "right" } : {}),
                  fontSize: stacked ? 15 : 17,
                  fontWeight: "600",
                  lineHeight: 24,
                }}
              >
                {value}
              </Text>
            </View>
          ))}
        </View>
      )}
      {data.detail && (
        <Disclosure c={c} show="查看详情" hide="收起详情">
          <Text selectable style={text(c)}>
            {data.detail}
          </Text>
        </Disclosure>
      )}
    </View>
  );
}

function Entry({ data, c }: { data: Info<"list">["items"][number]; c: Palette }) {
  const [open, set] = useState(false);
  const color =
    data.tone === "info"
      ? c.accent
      : data.tone && data.tone !== "neutral"
        ? c[data.tone === "warn" ? "amber" : data.tone]
        : c.muted;
  const content = (
    <View style={{ ...row, minHeight: 46 }}>
      <View style={{ height: 7, width: 7, borderRadius: 4, backgroundColor: color }} />
      <Text style={{ ...text(c), ...flex, fontWeight: "500" }}>{data.title}</Text>
      {data.value !== undefined && (
        <Text
          style={{ ...small(c), ...digits, color, textAlign: "right", maxWidth: "37%", fontWeight: "600" }}
        >
          {data.value}
        </Text>
      )}
      {data.detail && <Text style={{ color: c.muted, fontSize: 18 }}>{open ? "−" : "＋"}</Text>}
    </View>
  );
  return (
    <View style={line(c)}>
      {data.detail ? (
        <Action label={data.title} press={() => set(!open)} expanded={open}>
          {content}
        </Action>
      ) : (
        content
      )}
      {open && (
        <Text selectable style={{ ...small(c), paddingLeft: 17, paddingBottom: 13 }}>
          {data.detail}
        </Text>
      )}
    </View>
  );
}
function Entries({ data, c }: { data: Info<"list">; c: Palette }) {
  const items = data.items.map((item, i) => <Entry key={i} data={item} c={c} />);
  return (
    <View>
      {items.slice(0, 8)}
      {items.length > 8 && (
        <Disclosure c={c} show={"其余 " + (items.length - 8) + " 项"} hide="收起列表">
          {items.slice(8)}
        </Disclosure>
      )}
    </View>
  );
}

function display(value: string | number | boolean | null) {
  return value === null ? "—" : typeof value === "boolean" ? (value ? "是" : "否") : String(value);
}
function Grid({ data, c, width }: { data: Info<"table" | "comparison">; c: Palette; width: number }) {
  const [sort, setSort] = useState<Sort>();
  const [diff, setDiff] = useState(false);
  const comparison = data.kind === "comparison";
  const { columns } = data;
  const dense = width < columns.length * 105;
  // Keep short comparisons side by side. Longer values switch to labeled rows.
  const compact =
    width < columns.length * 60 ||
    (dense &&
      (columns.some((col) => col.length > 8) || data.rows.some((r) => r.some((v) => display(v).length > 8))));
  const recommended = comparison ? data.recommended : undefined;
  const rows = comparison
    ? data.rows.filter((r) => !diff || r.slice(2).some((v) => v !== r[1]))
    : sortedRows(data.rows, sort);
  const numeric = columns.map((_, i) => data.rows.every((r) => r[i] === null || typeof r[i] === "number"));
  const cell = (i: number): ViewStyle => ({
    ...flex,
    ...(recommended === i ? { backgroundColor: c.tint } : {}),
    paddingVertical: 11,
    paddingHorizontal: dense ? 3 : 8,
  });
  const heading = (i: number) => (
    <Text
      style={{
        ...small(c),
        fontWeight: "600",
        color: recommended === i ? c.accent : c.muted,
        textAlign: numeric[i] && !compact ? "right" : "left",
      }}
    >
      {columns[i]}
      {recommended === i ? (dense && !compact ? "\n推荐" : " · 推荐") : ""}
    </Text>
  );
  const header = columns.map((label, i) => {
    const active = sort?.column === i;
    if (comparison)
      return (
        <View key={i} style={cell(i)}>
          {heading(i)}
        </View>
      );
    return (
      <Action
        key={i}
        label={"按" + label + "排序"}
        selected={active}
        press={() =>
          setSort(
            !active
              ? { column: i, descending: false }
              : !sort.descending
                ? { column: i, descending: true }
                : undefined,
          )
        }
        style={
          compact
            ? { paddingHorizontal: 10, borderRadius: 10, backgroundColor: active ? c.tint : c.soft }
            : cell(i)
        }
      >
        <Text
          style={{
            ...small(c),
            color: active ? c.accent : c.muted,
            fontWeight: "600",
            textAlign: numeric[i] && !compact ? "right" : "left",
          }}
        >
          {label} {active ? (sort.descending ? "↓" : "↑") : "↕"}
        </Text>
      </Action>
    );
  });
  const entries = rows.map((r, j) => (
    <View
      key={j}
      style={compact ? { ...line(c), gap: 9, paddingVertical: 13 } : { ...line(c), flexDirection: "row" }}
    >
      {r.map((v, i) => {
        const style: TextStyle = {
          ...digits,
          color: recommended === i ? c.accent : c.ink,
          fontSize: dense && !compact ? 13 : 14,
          lineHeight: 21,
          fontWeight: i === 0 || recommended === i ? "600" : "400",
        };
        if (!compact)
          return (
            <View key={i} style={cell(i)}>
              <Text selectable style={{ ...style, textAlign: numeric[i] ? "right" : "left" }}>
                {display(v)}
              </Text>
            </View>
          );
        if (i === 0)
          return (
            <Text key={i} selectable style={{ ...style, fontSize: 15 }}>
              {display(v)}
            </Text>
          );
        return (
          <View key={i} style={{ ...row, alignItems: "flex-start" }}>
            <View style={{ width: "40%" }}>{heading(i)}</View>
            <Text selectable style={{ ...style, ...flex, textAlign: "right" }}>
              {display(v)}
            </Text>
          </View>
        );
      })}
    </View>
  ));
  return (
    <View>
      {comparison && (
        <View style={{ ...wrap, justifyContent: "space-between", marginBottom: 8 }}>
          <Text style={small(c)}>
            {columns.length - 1} 个方案 · {rows.length} 项
          </Text>
          <Action
            label="仅看差异"
            selected={diff}
            press={() => setDiff(!diff)}
            style={{ paddingHorizontal: 12, borderRadius: 11, backgroundColor: diff ? c.tint : c.soft }}
          >
            <Text style={{ ...small(c), color: diff ? c.accent : c.ink }}>{diff ? "✓ " : ""}仅看差异</Text>
          </Action>
        </View>
      )}
      {(!compact || !comparison) && (
        <View
          style={
            compact
              ? { ...wrap, gap: 6, marginBottom: 12 }
              : {
                  flexDirection: "row",
                  borderTopLeftRadius: 9,
                  borderTopRightRadius: 9,
                  overflow: "hidden",
                  backgroundColor: c.soft,
                }
          }
        >
          {header}
        </View>
      )}
      {entries.slice(0, 8)}
      {entries.length === 0 && <Text style={text(c)}>各项内容相同。</Text>}
      {entries.length > 8 && (
        <Disclosure c={c} show={"显示其余 " + (entries.length - 8) + " 行"} hide="收起行">
          {entries.slice(8)}
        </Disclosure>
      )}
    </View>
  );
}

// Each node expands once. A join or back edge stays visible as a reference
// to the same node, so loops cannot make the view grow without bound.
function Diagram({ data, c, width }: { data: Info<"flow">; c: Palette; width: number }) {
  const [selected, select] = useState(data.nodes[0]!.id);
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const target = byId.get(selected);
  const rendered = new Set<string>();
  const wire = { width: 1.5, height: 14, backgroundColor: c.muted, alignSelf: "center" } as const;
  function branch(id: string, available: number): ReactNode {
    const n = byId.get(id)!;
    const ref = rendered.has(id);
    rendered.add(id);
    const outgoing = ref ? [] : data.edges.filter((e) => e.from === id);
    const active = id === selected;
    const sideBySide = outgoing.length > 1 && available / outgoing.length >= 108;
    const nextWidth = sideBySide ? available / outgoing.length : available;
    return (
      <View style={{ minWidth: 0 }}>
        <Action
          label={n.label}
          selected={active}
          press={() => select(id)}
          style={{
            alignSelf: "center",
            backgroundColor: active ? c.accent : c.soft,
            paddingVertical: 11,
            paddingHorizontal: 14,
            borderRadius: 13,
          }}
        >
          <Text
            style={{
              fontSize: 14,
              lineHeight: 21,
              fontWeight: "600",
              color: active ? c.bg : c.ink,
              textAlign: "center",
            }}
          >
            {ref ? "↪ " : ""}
            {n.label}
          </Text>
        </Action>
        {sideBySide && <View style={wire} />}
        {!!outgoing.length && (
          <View style={{ flexDirection: sideBySide ? "row" : "column" }}>
            {outgoing.map((e, i) => (
              <View key={i} style={sideBySide ? flex : {}}>
                {sideBySide && (
                  <View
                    style={{
                      height: 1.5,
                      backgroundColor: c.muted,
                      marginLeft: i === 0 ? "50%" : 0,
                      marginRight: i === outgoing.length - 1 ? "50%" : 0,
                    }}
                  />
                )}
                {sideBySide || outgoing.length === 1 ? <View style={wire} /> : null}
                {(e.label || (!sideBySide && outgoing.length > 1)) && (
                  <Text
                    style={{
                      ...small(c),
                      textAlign: "center",
                      marginTop: !sideBySide && outgoing.length > 1 ? 10 : 0,
                    }}
                  >
                    {!sideBySide && outgoing.length > 1 ? n.label + (e.label ? " · " : "") : ""}
                    {e.label}
                  </Text>
                )}
                <View
                  style={{
                    alignSelf: "center",
                    borderTopWidth: 6,
                    borderTopColor: c.muted,
                    borderLeftWidth: 4,
                    borderRightWidth: 4,
                    borderLeftColor: "transparent",
                    borderRightColor: "transparent",
                    marginVertical: 3,
                  }}
                />
                <View style={{ paddingHorizontal: sideBySide ? 4 : 0 }}>
                  {branch(e.to, nextWidth - (sideBySide ? 8 : 0))}
                </View>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  }
  const roots = data.nodes.filter((n) => !data.edges.some((e) => e.to === n.id));
  const forest = [...roots, ...data.nodes].map((n) =>
    rendered.has(n.id) ? null : <View key={n.id}>{branch(n.id, width)}</View>,
  );
  return (
    <View style={{ gap: 17 }}>
      {forest}
      {target && (
        <View style={{ ...line(c), paddingTop: 13, gap: 6 }}>
          <Text style={{ ...small(c), fontWeight: "600", color: c.accent }}>{target.label}</Text>
          {target.detail ? (
            <Text selectable style={text(c)}>
              {target.detail}
            </Text>
          ) : (
            <Text style={text(c)}>
              {data.edges
                .filter((e) => e.from === target.id)
                .map((e) => (e.label ? e.label + " → " : "") + byId.get(e.to)!.label)
                .join(" · ") || "结束"}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

function Source({ data, c, narrow }: { data: Info<"snippet">; c: Palette; narrow: boolean }) {
  const [open, set] = useState(false);
  const lines = data.code.split(/\r\n?|\n/);
  const index = data.startLine ?? 1;
  const size = narrow ? 12 : 13;
  const numWidth = (String(index + lines.length - 1).length + 1) * size * 0.7;
  const limit = 7;
  const label = open ? "收起代码" : "展开全部 " + lines.length + " 行";
  return (
    <View style={{ gap: 8 }}>
      <View style={{ backgroundColor: c.soft, borderRadius: 13, paddingVertical: 11, gap: 1 }}>
        {(data.path || data.language) && (
          <View
            style={{
              ...wrap,
              marginBottom: 9,
              paddingHorizontal: 12,
              borderBottomColor: c.line,
              borderBottomWidth: 1,
              paddingBottom: 9,
            }}
          >
            {data.path && (
              <Text selectable style={{ ...small(c), flexGrow: 1, flexShrink: 1 }}>
                {data.path}
              </Text>
            )}
            {data.language && (
              <Text style={{ ...small(c), fontWeight: "500", color: c.accent }}>{data.language}</Text>
            )}
          </View>
        )}
        {lines.slice(0, open ? lines.length : limit).map((line, i) => (
          <View key={i} style={{ ...row, alignItems: "flex-start", paddingHorizontal: narrow ? 8 : 12 }}>
            <Text
              style={{
                fontFamily: mono,
                fontSize: size,
                lineHeight: 21,
                width: numWidth,
                textAlign: "right",
                color: c.muted,
              }}
            >
              {index + i}
            </Text>
            <Text
              selectable
              style={{ ...flex, fontFamily: mono, fontSize: size, lineHeight: 21, color: c.ink }}
            >
              {line}
            </Text>
          </View>
        ))}
      </View>
      {lines.length > limit && (
        <Action label={label} expanded={open} press={() => set(!open)} style={{ alignSelf: "flex-start" }}>
          <Text style={{ ...small(c), color: c.accent, fontWeight: "600" }}>
            {label}　{open ? "−" : "＋"}
          </Text>
        </Action>
      )}
    </View>
  );
}

function Reference({ data, c }: { data: Info<"file">; c: Palette }) {
  const name = data.path.split(/[\\/]/).pop() || data.path;
  const where = data.line
    ? "第 " + data.line + (data.endLine && data.endLine !== data.line ? "–" + data.endLine : "") + " 行"
    : "文件引用";
  return (
    <View style={{ gap: 14 }}>
      <View style={{ ...row, padding: 14, borderRadius: 13, backgroundColor: c.soft }}>
        <View
          style={{
            width: 28,
            height: 34,
            borderColor: c.accent,
            borderWidth: 1.5,
            borderRadius: 6,
            padding: 5,
            justifyContent: "flex-end",
            gap: 4,
          }}
        >
          <View style={{ height: 1.5, backgroundColor: c.accent }} />
          <View style={{ height: 1.5, width: "65%", backgroundColor: c.accent }} />
        </View>
        <View style={{ ...flex, gap: 3 }}>
          <Text selectable style={{ ...text(c), fontWeight: "600" }}>
            {name}
          </Text>
          <Text style={{ ...small(c), ...digits }}>{where}</Text>
        </View>
      </View>
      {data.note && (
        <Text selectable style={text(c)}>
          {data.note}
        </Text>
      )}
      {name !== data.path && (
        <Disclosure c={c} show="查看文件路径" hide="收起路径">
          <Text selectable style={{ ...small(c), fontFamily: mono }}>
            {data.path}
          </Text>
        </Disclosure>
      )}
    </View>
  );
}

export function ReadingView({ data, c, width, narrow }: Props) {
  switch (data.kind) {
    case "card":
      return <Summary data={data} c={c} width={width} />;
    case "list":
      return <Entries data={data} c={c} />;
    case "table":
    case "comparison":
      return <Grid data={data} c={c} width={width} />;
    case "flow":
      return <Diagram data={data} c={c} width={width} />;
    case "snippet":
      return <Source data={data} c={c} narrow={narrow} />;
    case "file":
      return <Reference data={data} c={c} />;
  }
}
