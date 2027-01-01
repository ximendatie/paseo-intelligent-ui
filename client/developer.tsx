import { useState, useMemo } from "react";
import { View, Text, TextInput, Pressable, Platform } from "react-native";
import { HtmlFrame } from "@getpaseo/plugin/client/ui";
import { type Developer, compareLines, diffLineLabel } from "../shared/developer";
import { Btn, Segments, type WidgetProps } from "./kit";

type Props = WidgetProps<Developer>;
const mono = Platform.OS === "ios" ? "Menlo" : "monospace";
const row = { flexDirection: "row", alignItems: "center", gap: 9 } as const;
const wrap = { ...row, flexWrap: "wrap" } as const;

function DiffView({ data, c, change, value, narrow }: Props) {
  const changes = useMemo(
    () => (data.kind === "diff" ? compareLines(data.before, data.after) : []),
    [data],
  );
  const [mode, setMode] = useState("全部代码");
  if (data.kind !== "diff") return null;
  const items = mode === "全部代码" ? changes : changes.filter((t) => t.op !== " ");
  return (
    <View style={{ gap: 14 }}>
      <View style={{ ...wrap, justifyContent: "space-between" }}>
        <View style={{ ...row, flexShrink: 1 }}>
          <Text style={{ color: c.muted, flexShrink: 1, fontSize: 14 }}>{data.path}</Text>
          <Text style={{ color: c.good, fontWeight: "600" }}>
            +{changes.filter((t) => t.op === "+").length}
          </Text>
          <Text style={{ color: c.bad, fontWeight: "600" }}>
            −{changes.filter((t) => t.op === "-").length}
          </Text>
        </View>
        <Segments items={["全部代码", "仅变更"]} current={mode} onChange={setMode} c={c} />
      </View>
      <View
        style={{ backgroundColor: c.soft, borderRadius: 13, overflow: "hidden", paddingVertical: 10 }}
      >
        {items.map(({ op, left, right, text }, i) => {
          const id = diffLineLabel({ op, left, right, text });
          const color = op === "+" ? c.good : op === "-" ? c.bad : c.ink;
          const selected = Array.isArray(value.关注行) ? value.关注行 : [];
          const checked = selected.includes(id);
          return (
            <Pressable
              key={i}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              accessibilityLabel={id}
              onPress={() => {
                const lines = checked ? selected.filter((x) => x !== id) : [...selected, id];
                change({ 关注行: lines, __invalid: lines.length === 0 });
              }}
              style={{
                ...row,
                alignItems: "flex-start",
                gap: 5,
                paddingHorizontal: narrow ? 7 : 13,
                paddingVertical: 9,
                borderLeftWidth: 3,
                borderColor: checked ? c.accent : "transparent",
                backgroundColor: checked ? c.tint : op === " " ? c.soft : color + "18",
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  lineHeight: 20,
                  width: 24,
                  textAlign: "right",
                  fontFamily: mono,
                  color: c.muted,
                }}
              >
                {left ?? ""}
              </Text>
              {!narrow && (
                <Text
                  style={{
                    fontSize: 12,
                    lineHeight: 20,
                    width: 24,
                    textAlign: "right",
                    fontFamily: mono,
                    color: c.muted,
                  }}
                >
                  {right ?? ""}
                </Text>
              )}
              <Text style={{ fontSize: 14, lineHeight: 20, width: 12, color }}>{op}</Text>
              <Text style={{ fontSize: 13, lineHeight: 20, flex: 1, color, fontFamily: mono }}>
                {text}
              </Text>
            </Pressable>
          );
        })}
        {!items.length && <Text style={{ padding: 12, color: c.muted }}>没有变更</Text>}
      </View>
      <Text style={{ color: c.muted, fontSize: 13 }}>点击代码行，标记需要讨论的位置。</Text>
    </View>
  );
}

function TreeView({ data, c, value, change, narrow, width }: Props) {
  const [closed, fold] = useState<string[]>([]);
  if (data.kind !== "tree") return null;
  const file = data.files.find((f) => f.path === value.文件) ?? data.files[0]!;
  const paths = new Map<string, boolean>();
  for (const f of data.files) {
    const parts = f.path.split("/");
    parts.forEach((_, i) => paths.set(parts.slice(0, i + 1).join("/"), i < parts.length - 1));
  }
  return (
    <View style={{ flexDirection: narrow ? "column" : "row", gap: 14 }}>
      <View style={{ width: narrow ? "100%" : Math.min(240, width * 0.38) }}>
        {Array.from(paths)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([path, folder]) => {
            if (closed.some((prefix) => path.startsWith(prefix + "/"))) return null;
            const level = path.split("/").length - 1;
            const active = path === file.path;
            return (
              <Pressable
                key={path}
                accessibilityRole="button"
                accessibilityLabel={path}
                accessibilityState={folder ? { expanded: !closed.includes(path) } : { selected: active }}
                onPress={() =>
                  folder
                    ? fold(closed.includes(path) ? closed.filter((d) => d !== path) : [...closed, path])
                    : change({ 文件: path })
                }
                style={{
                  ...row,
                  paddingLeft: 8 + Math.min(65, level * 15),
                  paddingRight: 6,
                  minHeight: 40,
                  backgroundColor: active ? c.tint : "transparent",
                  borderRadius: 9,
                }}
              >
                <Text
                  style={{
                    color: folder ? c.ink : c.muted,
                    fontWeight: "600",
                    width: 16,
                    fontSize: folder ? 16 : 12,
                  }}
                >
                  {folder ? (closed.includes(path) ? "›" : "⌄") : "{}"}
                </Text>
                <Text
                  style={{
                    flex: 1,
                    color: active ? c.accent : c.ink,
                    fontSize: 14,
                    fontWeight: folder || active ? "600" : "400",
                  }}
                >
                  {path.split("/").at(-1)}
                </Text>
              </Pressable>
            );
          })}
      </View>
      <View
        style={{
          flex: narrow ? undefined : 1,
          borderRadius: 14,
          padding: 16,
          backgroundColor: c.soft,
          gap: 12,
        }}
      >
        <Text style={{ color: c.ink, fontSize: 15, fontWeight: "600" }}>{file.path}</Text>
        {file.note && <Text style={{ color: c.muted, fontSize: 13 }}>{file.note}</Text>}
        <Text selectable style={{ fontFamily: mono, fontSize: 13, lineHeight: 21, color: c.ink }}>
          {file.content ?? "未提供文件内容"}
        </Text>
      </View>
    </View>
  );
}

function LogView({ data, c, change, value }: Props) {
  const [filter, set] = useState("全部"),
    [query, search] = useState("");
  if (data.kind !== "logs") return null;
  const names = { info: "信息", warn: "警告", error: "错误" };
  const colors = { info: c.muted, warn: c.amber, error: c.bad };
  const rows = data.entries
    .map((r, i) => ({ ...r, i }))
    .filter(
      (r) =>
        (filter === "全部" || names[r.level] === filter) &&
        (r.message + " " + (r.detail ?? "")).toLowerCase().includes(query.toLowerCase().trim()),
    );
  return (
    <View style={{ gap: 12 }}>
      <View style={{ ...wrap, justifyContent: "space-between" }}>
        <Segments items={["全部", "信息", "警告", "错误"]} current={filter} onChange={set} c={c} />
        <TextInput
          accessibilityLabel="搜索日志"
          placeholder="搜索日志"
          placeholderTextColor={c.muted}
          value={query}
          onChangeText={search}
          style={{
            flexGrow: 1,
            maxWidth: 300,
            minWidth: 120,
            borderRadius: 10,
            backgroundColor: c.soft,
            color: c.ink,
            paddingHorizontal: 12,
            height: 40,
            fontSize: 14,
          }}
        />
      </View>
      {rows.map((r) => (
        <Pressable
          key={r.i}
          accessibilityRole="button"
          accessibilityLabel={r.message}
          onPress={() =>
            change({
              日志行: value.日志行 === r.i + 1 ? 0 : r.i + 1,
              __invalid: value.日志行 === r.i + 1,
            })
          }
          style={{ gap: 9, paddingVertical: 12, borderTopWidth: 1, borderColor: c.line }}
        >
          <View style={row}>
            <Text style={{ color: c.muted, fontFamily: mono, fontSize: 12 }}>{r.time}</Text>
            <Text style={{ color: colors[r.level], fontSize: 12, fontWeight: "600" }}>
              {names[r.level]}
            </Text>
            <Text style={{ color: c.ink, flex: 1, fontSize: 14, lineHeight: 21 }}>{r.message}</Text>
          </View>
          {value.日志行 === r.i + 1 && (
            <Text
              selectable
              style={{
                padding: 12,
                borderRadius: 10,
                fontSize: 14,
                lineHeight: 22,
                color: c.ink,
                backgroundColor: c.soft,
              }}
            >
              {r.detail ?? r.message}
            </Text>
          )}
        </Pressable>
      ))}
      {!rows.length && <Text style={{ color: c.muted }}>未找到匹配的日志。试试其他关键词。</Text>}
    </View>
  );
}
function Sandbox({ data, c }: Props) {
  const [running, start] = useState(false),
    [error, fail] = useState(false),
    [source, show] = useState(false);
  if (data.kind !== "app") return null;
  return (
    <View style={{ gap: 12 }}>
      {running ? (
        <HtmlFrame
          testID="iui-sandbox"
          html={data.html}
          csp={{ resourceDomains: [], connectDomains: [] }}
          height={data.height ?? 360}
          onError={() => fail(true)}
        />
      ) : (
        <Text style={{ fontSize: 14, lineHeight: 23, color: c.muted }}>
          此页面包含生成的交互代码。启动后在独立沙箱中运行，无网络访问，不向会话回传数据。
        </Text>
      )}
      {error && (
        <Text accessibilityRole="alert" style={{ color: c.bad }}>
          页面运行出错或请求被阻止，请检查源码。
        </Text>
      )}
      <View style={wrap}>
        <Btn
          c={c}
          label={running ? "关闭应用" : "运行应用"}
          primary={!running}
          onPress={() => {
            start(!running);
            fail(false);
          }}
        />
        <Btn c={c} label={source ? "隐藏源码" : "查看源码"} onPress={() => show(!source)} />
      </View>
      {source && (
        <Text
          selectable
          style={{
            fontFamily: mono,
            fontSize: 12,
            lineHeight: 19,
            backgroundColor: c.soft,
            color: c.ink,
            borderRadius: 10,
            padding: 12,
          }}
        >
          {data.html}
        </Text>
      )}
    </View>
  );
}
export function DeveloperView(props: Props) {
  const ViewType = { diff: DiffView, logs: LogView, tree: TreeView, app: Sandbox }[props.data.kind];
  return <ViewType {...props} />;
}
