import { useState, useMemo, useEffect, type ReactNode } from "react";
import { View, Pressable, Text } from "react-native";
import { DatePicker, Schedule } from "./schedule";
import { groupLayout, plotHeight, figureSize } from "../shared/layout";
import { WidgetView } from "./widget-view";
import { Graph, Range } from "./metrics";
import { Btn, Segments, type Values, type Palette } from "./kit";
import { compileFormula, type Scalar } from "../shared/formula";
import {
  byId,
  isControl,
  compute,
  describe,
  reconcile,
  validateSceneAnswer,
  type Inputs,
  type Scene,
  type Computed,
  type Part,
} from "../shared/scene";
import type { Surface } from "../shared/surfaces";
import { metricNumber } from "../shared/metrics";
import { capture, carryBaseline, compare, type ComparisonRow, type Baseline } from "./comparison";

type Edit = (id: string, v: Scalar, linked?: Inputs) => void;
type Draft = {
  scene: Scene;
  version: number;
  edits: Inputs;
  warning?: string;
  computed?: Computed;
  baseline?: Baseline;
};
// Keep edits independent of tree position. Server versions invalidate confirmation, not compatible inputs.
const history = new Map<string, Draft>();
function migrate(scene: Scene, version: number, prev?: Draft, delivery?: Surface["delivery"]): Draft {
  if (delivery) return { scene, version, edits: validateSceneAnswer(scene, delivery.values) };
  const edits = prev && prev.version <= version ? reconcile(prev.scene, scene, prev.edits) : {};
  const reset = prev && Object.keys(prev.edits).some((k) => !(k in edits));
  const baseline =
    prev?.baseline && prev.version <= version
      ? carryBaseline(prev.scene, scene, prev.baseline)
      : undefined;
  const warning =
    prev?.baseline && !baseline
      ? "输入或计算规则已变更，对比已结束。请核对当前选项。"
      : reset
        ? "部分输入已变更或移除，请核对当前选项。"
        : undefined;
  return { scene, version, edits, warning, baseline };
}
export function useComposition(
  key: string,
  scene: Scene | undefined,
  version: number,
  delivery: Surface["delivery"],
) {
  const [draft, set] = useState<Draft | undefined>(() =>
    scene ? migrate(scene, version, history.get(key), delivery) : undefined,
  );
  const [sent, saved] = useState(delivery?.requestId);
  let current = draft;
  if (scene && (draft?.version !== version || delivery?.requestId !== sent)) {
    current = migrate(scene, version, draft, delivery);
    set(current);
    saved(delivery?.requestId);
  }
  useEffect(() => {
    if (!current || !scene) return;
    if ((history.get(key)?.version ?? 0) > version) return;
    history.delete(key);
    if (history.size >= 40) history.delete(history.keys().next().value!);
    history.set(key, current);
  }, [current, scene, key, version]);
  const calc = useMemo(() => {
    if (!current || !scene) return {};
    try {
      return { result: current.computed ?? compute(scene, current.edits) };
    } catch {
      return { warning: "参数在新公式中无法计算，请重置后重新选择。" };
    }
  }, [current, scene]);
  const comparison = useMemo(
    () =>
      scene && current?.baseline && calc.result
        ? compare(scene, current.baseline, calc.result)
        : undefined,
    [scene, current?.baseline, calc.result],
  );
  function edit(id: string, v: Scalar, linked?: Inputs) {
    if (!scene || !current) return;
    const edits = { ...current.edits, ...linked, [id]: v };
    try {
      set({ scene, version, edits, computed: compute(scene, edits), baseline: current.baseline });
    } catch {
      set({ ...current, warning: "该值无法计算，已保留上一次有效选择。" });
    }
  }
  const edits = current?.edits;
  return {
    result: calc.result,
    comparison,
    toggleComparison: () => {
      if (!scene || !current || !calc.result || delivery) return;
      set({ ...current, baseline: current.baseline ? undefined : capture(scene, calc.result) });
    },
    swap: () => {
      if (!scene || !current?.baseline || !calc.result || delivery) return;
      const { inputs, result } = current.baseline;
      set({ scene, version, edits: inputs, computed: result, baseline: capture(scene, calc.result) });
    },
    warning: calc.warning || current?.warning,
    changed:
      !!edits &&
      !!scene &&
      scene.nodes.some(
        (n) =>
          isControl(n) && Object.hasOwn(edits, n.id) && edits[n.id] !== (scene.saved?.[n.id] ?? n.value),
      ),
    differs:
      !!delivery &&
      !!calc.result &&
      Object.entries(calc.result.answer).some(([k, v]) => v !== delivery.values[k]),
    restore: () => {
      if (scene && delivery) set(migrate(scene, version, undefined, delivery));
    },
    edit,
    clear: () => {
      if (scene) set({ scene, version, edits: {}, baseline: current?.baseline });
    },
  };
}

type Display = { width: number; c: Palette };
type Scope = Display & { scene: Scene; result?: Computed; comparison?: ComparisonRow[]; change: Edit };
type Group = Extract<Part, { children: string[] }>;
type Settings = Display & { node: Group; children: ReactNode };
function GroupView({ node, c, children }: Settings) {
  const [open, toggle] = useState(node.kind === "details" && !!node.open);
  if (node.kind !== "details") return children;
  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={node.label}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={() => toggle(!open)}
        style={{
          minHeight: 44,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Text style={{ fontSize: 14, fontWeight: "500", color: c.ink, flex: 1 }}>{node.label}</Text>
        <Text style={{ fontSize: 19, color: c.muted }}>{open ? "−" : "＋"}</Text>
      </Pressable>
      {open && children}
    </View>
  );
}
function Embedded({ node, width, c }: Display & { node: Extract<Part, { kind: "widget" }> }) {
  const [v, save] = useState<Values>({});
  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: 16, lineHeight: 23, color: c.ink, fontWeight: "600" }}>
        {node.widget.title}
      </Text>
      <WidgetView
        data={node.widget}
        value={v}
        change={(p) => save((prev) => ({ ...prev, ...p }))}
        width={width}
        narrow={width < 470}
        c={c}
      />
    </View>
  );
}
const quiet = (c: Palette) => ({ fontSize: 13, lineHeight: 19, color: c.muted });
function Plot({
  node,
  width,
  c,
  result,
  change,
  parts,
}: Display & {
  node: Extract<Part, { kind: "line" | "bar" }>;
  result: Computed;
  change: Edit;
  parts: Map<string, Part>;
}) {
  const [pos, focus] = useState<number>();
  const cursor = node.cursor ? parts.get(node.cursor) : undefined;
  const filter = node.kind === "bar" ? node.filter : undefined;
  const range = node.kind === "line" ? node.brush : undefined;
  const first = range && parts.get(range.from);
  const offset = first?.kind === "slider" ? first.min : 0;
  const begin = range ? Number(result.env[range.from]) - offset : 0,
    end = range ? Number(result.env[range.to]) - offset : 0;
  const brush = range
    ? {
        from: Math.min(begin, end),
        to: Math.max(begin, end),
        onChange: (from: number, to: number) =>
          change(range.from, from + offset, { [range.to]: to + offset }),
      }
    : undefined;
  const active = filter
    ? node.labels.indexOf(String(result.env[filter]))
    : brush
      ? brush.to
      : cursor?.kind === "slider"
        ? Number(result.env[cursor.id]) - cursor.min
        : Math.min(pos ?? node.labels.length - 1, node.labels.length - 1);
  const series = result.plots.get(node.id)!.map((s, i) => ({ ...s, color: c.series[i]! }));
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <Text style={{ ...quiet(c), flexGrow: 1, flexShrink: 1 }}>
          {node.label ? node.label + "  ·  " : ""}
          {brush && brush.from !== brush.to
            ? node.labels[brush.from] + " – " + node.labels[brush.to]
            : node.labels[active]}
        </Text>
        {series.map((s) => (
          <View
            key={s.name}
            style={{ flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" }}
          >
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: s.color }} />
            <Text style={{ ...quiet(c), flexShrink: 1 }}>
              {s.name}
              {node.legend !== "labels" && (
                <Text style={{ fontWeight: "600", color: c.ink, fontVariant: ["tabular-nums"] }}>
                  {" "}
                  {metricNumber(s.values[active]!, 2)}
                  {node.unit ?? ""}
                </Text>
              )}
            </Text>
          </View>
        ))}
      </View>
      <Graph
        width={width}
        height={plotHeight(width, node.labels.length, series.length, !!brush)}
        brush={brush}
        {...{ c, active, series }}
        kind={node.kind}
        labels={node.labels}
        select={(i) =>
          brush
            ? brush.onChange(i, i)
            : filter
              ? change(filter, node.labels[i]!)
              : cursor?.kind === "slider"
                ? change(cursor.id, i + cursor.min)
                : focus(i)
        }
      />
      {filter && (
        <Text style={quiet(c)}>
          点选柱子切换{(parts.get(filter) as Extract<Part, { kind: "choice" }>).label}
        </Text>
      )}
    </View>
  );
}
export function SceneView({ scene, c, width, result, comparison, change }: Scope) {
  const parts = useMemo(() => byId(scene), [scene]);
  const references = useMemo(() => new Map(comparison?.map((row) => [row.id, row])), [comparison]);
  if (!result) return null;
  const { env, hidden, highlight } = result;
  const dates = Object.fromEntries(
    scene.nodes.flatMap((n) => (n.kind === "date" ? [[n.id, { ...n, value: String(env[n.id]) }]] : [])),
  ) as Record<string, { label: string; min: string; max: string; value: string }>;
  function draw(node: Part, w: number): ReactNode {
    if ("children" in node) {
      const nodes = node.children
        .map((k) => parts.get(k)!)
        .filter((n) => n.kind !== "let" && !hidden.has(n.id));
      const { gap, widths } = groupLayout(node, nodes, w);
      return (
        <GroupView node={node} c={c} width={w}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap }}>
            {nodes.map((child, i) => (
              <View
                key={child.id + ":" + child.kind}
                testID={"scene-" + child.id}
                style={{ width: widths[i], minWidth: 0 }}
              >
                {draw(child, widths[i]!)}
              </View>
            ))}
          </View>
        </GroupView>
      );
    }
    const v = env[node.id];
    switch (node.kind) {
      case "date": {
        const intervals = scene.nodes.flatMap((n) =>
          n.kind === "schedule" && !hidden.has(n.id) ? n.rows.filter((r) => r.start === node.id) : [],
        );
        const end = intervals.length === 1 ? intervals[0]?.end : undefined;
        return (
          <DatePicker
            node={node}
            width={w}
            value={String(v)}
            until={end ? (dates[end]?.value ?? end) : undefined}
            c={c}
            change={change}
          />
        );
      }
      case "schedule":
        return <Schedule node={node} width={w} dates={dates} c={c} change={change} />;
      case "let":
        return null;
      case "divider":
        return <View style={{ height: 1, backgroundColor: c.line }} />;
      case "text": {
        if (node.value !== undefined)
          return (
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 10,
                alignItems: "center",
                justifyContent: "space-between",
                borderTopWidth: 1,
                borderColor: c.line,
                paddingTop: 11,
              }}
            >
              <Text style={{ color: c.muted, fontSize: 14, lineHeight: 21, flexShrink: 1 }}>
                {describe(node.text, env)}
              </Text>
              <Text
                style={{
                  color: c.ink,
                  fontWeight: "600",
                  fontSize: 15,
                  lineHeight: 21,
                  maxWidth: "100%",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {describe(node.value, env)}
              </Text>
            </View>
          );
        const note = node.style === "note",
          title = node.style === "title";
        return (
          <View
            style={
              note
                ? {
                    paddingHorizontal: 16,
                    paddingVertical: 13,
                    borderRadius: 14,
                    backgroundColor: c.tint,
                  }
                : undefined
            }
          >
            <Text
              selectable
              accessibilityRole={title ? "header" : undefined}
              style={{
                color: note ? c.accent : node.style === "muted" ? c.muted : c.ink,
                fontSize: title ? 17 : node.style === "muted" ? 13 : 15,
                lineHeight: title ? 25 : node.style === "muted" ? 20 : 23,
                fontWeight: title ? "600" : note ? "500" : "400",
              }}
            >
              {describe(node.text, env)}
            </Text>
          </View>
        );
      }
      case "metric": {
        const label =
          (node.prefix ?? "") +
          (typeof v === "number"
            ? metricNumber(v, node.digits ?? 2)
            : typeof v === "boolean"
              ? v
                ? "是"
                : "否"
              : String(v));
        const reference = references.get(node.id);
        const big = figureSize(w, label + (node.unit ?? ""));
        return (
          <View style={{ gap: 4 }}>
            <Text style={quiet(c)}>{node.label}</Text>
            <Text
              selectable
              style={{
                color: highlight.has(node.id) ? c.accent : c.ink,
                fontWeight: "600",
                letterSpacing: -0.65,
                fontSize: big,
                lineHeight: big + 7,
                fontVariant: ["tabular-nums"],
              }}
            >
              {label}
              {!!node.unit && (
                <Text style={{ ...quiet(c), fontWeight: "400", letterSpacing: 0 }}> {node.unit}</Text>
              )}
            </Text>
            {reference && (
              <Text testID={"delta-" + node.id} style={{ ...quiet(c), fontVariant: ["tabular-nums"] }}>
                {reference.delta
                  ? "较原值 " + reference.delta
                  : reference.before === reference.after
                    ? "与原值相同"
                    : "原值 " + reference.before}
              </Text>
            )}
          </View>
        );
      }
      case "slider":
        return <Range {...node} value={Number(v)} c={c} onChange={(x) => change(node.id, x)} />;
      case "choice":
        return (
          <View style={{ gap: 7 }}>
            <Text style={quiet(c)}>{node.label}</Text>
            <Segments
              items={node.options}
              current={String(v)}
              onChange={(x) => change(node.id, x)}
              c={c}
            />
          </View>
        );
      case "toggle":
        return (
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel={node.label}
            accessibilityState={{ checked: !!v }}
            aria-checked={!!v}
            onPress={() => change(node.id, !v)}
            style={{
              minHeight: 44,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <Text style={{ flex: 1, fontSize: 15, color: c.ink }}>{node.label}</Text>
            <View
              style={{
                width: 46,
                height: 28,
                borderRadius: 15,
                padding: 3,
                backgroundColor: v ? c.accent : c.line,
                alignItems: v ? "flex-end" : "flex-start",
              }}
            >
              <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: c.bg }} />
            </View>
          </Pressable>
        );
      case "button": {
        let next: Scalar | undefined;
        try {
          next = compileFormula(node.expr).run(env);
        } catch {
          next = undefined;
        }
        return (
          <Btn
            c={c}
            label={node.label}
            disabled={next === undefined}
            onPress={() => {
              if (next !== undefined) change(node.target, next);
            }}
          />
        );
      }
      case "line":
      case "bar":
        return <Plot {...{ node, parts, change, c, result: result!, width: w }} />;
      case "widget":
        return <Embedded key={JSON.stringify(node.widget)} width={w} node={node} c={c} />;
    }
  }
  return <View testID="scene-root">{draw(parts.get("root")!, width)}</View>;
}
