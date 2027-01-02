import { useCallback, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { isReadingKind } from "../shared/reading";
import { WidgetView } from "./widget-view";
import { SceneView, useComposition } from "./composition";
import { CompareAction, ComparisonPanel } from "./comparison-panel";
import { Btn, type Palette, type Values } from "./kit";
import { names, answerSchema, answerBody, type Surface, type Answer } from "../shared/surfaces";

const row = { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 9 } as const;
type Props = {
  surface: Surface;
  c: Palette;
  host: string;
  send?: (args: Answer) => Promise<Surface>;
  collapse?: () => void;
  preview?: boolean;
};
type Cache = { index: number; values: Record<number, Values> };
// Unsent fields never leave the client. Preserve the active panel on a virtualized chat row.
const drafts = new Map<string, Cache>();
function remember(key: string, state: Cache) {
  if (drafts.size >= 60 && !drafts.has(key)) drafts.delete(drafts.keys().next().value!);
  drafts.set(key, state);
}
export function Workspace(props: Props) {
  const { host, surface: s } = props;
  const initial = s.widgets[0];
  const key = JSON.stringify([
    host,
    s.workspaceId,
    s.agentId,
    s.taskId,
    initial?.kind === "scene" ? "scene-" + initial.generation : s.version,
  ]);
  return <SurfacePanel key={key} {...props} cacheKey={key} />;
}
function SurfacePanel({ surface, c, send, cacheKey, collapse, preview }: Props & { cacheKey: string }) {
  const [state, set] = useState<Cache>(
    () =>
      drafts.get(cacheKey) ?? {
        index: surface.delivery?.index ?? 0,
        values: surface.delivery ? { [surface.delivery.index]: surface.delivery.values } : {},
      },
  );
  const [epoch, reset] = useState(0);
  const [outer, measure] = useState(0);
  const [review, show] = useState<Answer>();
  const [error, report] = useState("");
  const [raw, details] = useState(false);
  const [sending, busy] = useState(false);
  const [delivered, received] = useState<Pick<Surface, "version" | "delivery">>();
  const lock = useRef(false);
  const { index, values } = state;
  const data = surface.widgets[index]!;
  const value = values[index] ?? {};
  const delivery = surface.delivery ?? (delivered?.version === surface.version ? delivered.delivery : null);
  const scene = data.kind === "scene" ? data : undefined;
  const interaction = useComposition(cacheKey, scene, surface.version, delivery);
  const canCompare =
    scene &&
    !delivery &&
    !review &&
    !sending &&
    interaction.result &&
    Object.keys(interaction.result.answer).length > 0 &&
    (interaction.comparison || scene.nodes.some((n) => n.kind === "metric"));
  const editing =
    !!scene && scene.complete && !!interaction.result && Object.keys(interaction.result.answer).length > 0;
  const [revision, move] = useState(surface.version);
  if (revision !== surface.version) {
    move(surface.version);
    if (review) report("界面已更新，请重新核对最新内容。");
    show(undefined);
    details(false);
  }
  function update(
    id: string,
    v: string | boolean | number,
    linked?: Record<string, string | number | boolean>,
  ) {
    if (lock.current) return;
    show(undefined);
    details(false);
    report("");
    interaction.edit(id, v, linked);
  }
  const change = useCallback(
    (patch: Values) => {
      if (lock.current) return;
      show(undefined);
      report("");
      set((prev) => {
        const next = {
          ...prev,
          values: { ...prev.values, [prev.index]: { ...prev.values[prev.index], ...patch } },
        };
        remember(cacheKey, next);
        return next;
      });
    },
    [cacheKey],
  );
  const go = (i: number, clear = false) => {
    if (lock.current) return;
    const next = { index: i, values: clear ? { ...values, [i]: {} } : values };
    remember(cacheKey, next);
    set(next);
    show(undefined);
    details(false);
    report("");
    reset((n) => n + 1);
  };
  const ask = () => {
    if (scene && !editing) return;
    const { agentId, workspaceId, taskId, version } = surface;
    const requestId = "a" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    const parsed = answerSchema.safeParse({
      agentId,
      workspaceId,
      taskId,
      version,
      index,
      requestId,
      values: scene
        ? interaction.result?.answer
        : Object.fromEntries(Object.entries(value).filter(([k]) => !k.startsWith("__"))),
    });
    if (!parsed.success) {
      report("所选内容太长或格式不符，请调整后再试。");
      return;
    }
    show(parsed.data);
    details(false);
  };
  async function submit() {
    if (!review || review.version !== surface.version || lock.current || delivery || !send) return;
    busy(true);
    lock.current = true;
    report("");
    try {
      const updated = await send(review);
      if (updated.version === surface.version) received(updated);
      show(undefined);
    } catch (e) {
      report(e instanceof Error ? e.message : "未能确认送达，请在原会话核对。");
    } finally {
      busy(false);
      lock.current = false;
    }
  }
  // Use the border box so switching padding cannot flip the breakpoint back.
  const narrow = outer < 510;
  const pad = narrow ? 15 : 24;
  const width = Math.max(0, outer - 2 * pad - 2);
  const dirty = !isReadingKind(data.kind) && Object.keys(value).some((k) => !k.startsWith("__"));
  const muted = { fontSize: 13, lineHeight: 20, color: c.muted };
  const primary = { color: c.ink, fontSize: 15, lineHeight: 22 };
  return (
    <View
      testID="iui-surface"
      onLayout={(event) => measure(Math.floor(event.nativeEvent.layout.width))}
      style={{
        width: "100%",
        maxWidth: 840,
        alignSelf: "center",
        borderWidth: 1,
        borderColor: c.line,
        borderRadius: 21,
        backgroundColor: c.bg,
        paddingHorizontal: pad,
        paddingVertical: narrow ? 17 : 23,
      }}
    >
      <View style={{ gap: narrow ? 17 : 21 }}>
        {surface.widgets.length > 1 && (
          <View style={row}>
            {surface.widgets.map((w, i) => (
              <Btn
                key={i}
                c={c}
                label={
                  (w.kind === "scene" ? "组合" : names[w.kind]) +
                  (surface.widgets.filter((t) => t.kind === w.kind).length > 1 ? " " + (i + 1) : "")
                }
                onPress={() => go(i)}
                active={i === index}
                disabled={sending}
              />
            ))}
          </View>
        )}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
          <Text
            accessibilityRole="header"
            style={{
              color: c.ink,
              fontSize: narrow ? 19 : 22,
              lineHeight: narrow ? 26 : 30,
              fontWeight: "700",
              letterSpacing: -0.35,
              flex: 1,
            }}
          >
            {data.title}
          </Text>
          {surface.version > 1 && <Text style={muted}>v{surface.version}</Text>}
          {canCompare && (
            <CompareAction
              c={c}
              label={interaction.comparison ? "结束对比" : "保留对比"}
              action={() => {
                if (!lock.current) interaction.toggleComparison();
              }}
            />
          )}
          {collapse && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="收起界面"
              onPress={collapse}
              hitSlop={10}
            >
              <Text style={muted}>收起</Text>
            </Pressable>
          )}
        </View>
        {width > 0 && (
          <View testID={"iui-" + data.kind}>
            {data.kind === "scene" ? (
              <SceneView
                key={epoch}
                scene={data}
                result={interaction.result}
                comparison={canCompare ? interaction.comparison?.metrics : undefined}
                width={width}
                c={c}
                change={update}
              />
            ) : (
              <WidgetView
                key={epoch}
                data={data}
                value={value}
                change={change}
                width={width}
                c={c}
                narrow={narrow}
              />
            )}
          </View>
        )}
        {scene && !scene.complete && (
          <Text accessibilityLiveRegion="polite" style={muted}>
            正在补充内容，已显示的控件可以操作。
          </Text>
        )}
        {scene && interaction.warning && (
          <Text accessibilityRole="alert" style={{ ...muted, color: c.amber }}>
            {interaction.warning}
          </Text>
        )}
        {canCompare && interaction.comparison && width > 0 && (
          <ComparisonPanel
            c={c}
            comparison={interaction.comparison}
            width={width}
            swap={() => {
              if (!lock.current) {
                report("");
                interaction.swap();
              }
            }}
          />
        )}
        {send && review && review.version === surface.version && !delivery && (
          <View style={{ gap: 10, padding: 15, borderRadius: 14, backgroundColor: c.soft }}>
            <Text style={{ ...primary, fontWeight: "600" }}>
              {preview ? "预览将要回传的数据" : "确认发送到当前会话"}
            </Text>
            {Object.entries(review.values).map(([name, v]) => (
              <View key={name} style={{ flexDirection: "row", alignItems: "flex-start", gap: 14 }}>
                <Text style={{ ...muted, maxWidth: "42%", flexShrink: 1 }}>{name}</Text>
                <Text selectable style={{ ...primary, flex: 1, textAlign: "right", fontWeight: "500" }}>
                  {Array.isArray(v)
                    ? v.join("、") || "无"
                    : typeof v === "boolean"
                      ? v
                        ? "是"
                        : "否"
                      : String(v) || "未填写"}
                </Text>
              </View>
            ))}
            <Pressable accessibilityRole="button" onPress={() => details(!raw)}>
              <Text style={{ color: c.accent, fontSize: 14, paddingVertical: 6 }}>
                {raw ? "收起原文" : "查看发送原文"}
              </Text>
            </Pressable>
            {raw && (
              <Text selectable style={muted}>
                {answerBody(surface, review)}
              </Text>
            )}
          </View>
        )}
        {!!error && (
          <Text accessibilityRole="alert" style={{ ...muted, color: c.bad }}>
            {error}
          </Text>
        )}
        {(dirty || delivery || editing || (scene && interaction.changed)) && (
          <View
            style={{
              ...row,
              justifyContent: "space-between",
              borderTopWidth: 1,
              paddingTop: 14,
              borderColor: c.line,
            }}
          >
            {delivery && interaction.differs ? (
              <>
                <Text style={{ ...muted, flexShrink: 1 }}>
                  {delivery.phase === "sent" ? "新调整仅供本地试算" : "送达待核实，新调整仅供试算"}
                </Text>
                <Btn c={c} label="恢复确认值" onPress={interaction.restore} />
              </>
            ) : delivery ? (
              <Text style={{ ...muted, color: delivery.phase === "sent" ? c.good : c.amber }}>
                {delivery.phase === "sent"
                  ? preview
                    ? "模拟完成，未发送消息"
                    : "本版已发回原会话"
                  : delivery.phase === "sending"
                    ? "正在确认送达"
                    : "送达待核实，请检查原会话"}
              </Text>
            ) : review && send ? (
              <>
                <Btn c={c} label="返回修改" disabled={sending} onPress={() => show(undefined)} />
                <Btn
                  c={c}
                  label={sending ? "正在确认" : preview ? "模拟确认" : "确认发送"}
                  primary
                  disabled={sending}
                  onPress={() => void submit()}
                />
              </>
            ) : (
              <>
                <Btn
                  c={c}
                  label="重置"
                  disabled={!!scene && !interaction.changed}
                  onPress={() => {
                    interaction.clear();
                    go(index, true);
                  }}
                />
                {send && !isReadingKind(data.kind) && (!scene || editing) && (
                  <Btn c={c} label="预览选择" onPress={ask} disabled={!!value.__invalid} primary />
                )}
              </>
            )}
          </View>
        )}
      </View>
    </View>
  );
}
