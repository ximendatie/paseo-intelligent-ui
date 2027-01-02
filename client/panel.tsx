import {fromTheme} from "./kit";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View, type ViewStyle } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import { editable, message, summary, visible, type Task } from "../shared/task";
import type { Session } from "./session";

type Props = {
  session: Session;
  theme: PluginTheme;
  compact?: boolean;
  disconnected?: boolean;
  readOnly?: boolean;
  onCollapse?: () => void;
};
const row: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 10 };
const wrap: ViewStyle = { ...row, flexWrap: "wrap" };
export const phaseLabel = {
  ready: "待选择",
  sending: "正在请求送达",
  sent: "已发送，等待执行回执",
  running: "执行中",
  completed: "已有结果",
  error: "未完成",
  uncertain: "送达待核实",
};
function date(ms: number) {
  const d = new Date(ms);
  const two = (v: number) => String(v).padStart(2, "0");
  return d.getMonth() + 1 + "/" + d.getDate() + " " + two(d.getHours()) + ":" + two(d.getMinutes());
}
function Waiting({ task, color, size }: { task: Task; color: string; size: number }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timeout = setTimeout(
      () => setLate(true),
      Math.max(0, (task.request?.at ?? Date.now()) + 60000 - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [task.request?.at]);
  if (!task.request) return null;
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color, fontSize: size, fontWeight: "600" }}>
        {phaseLabel[task.phase]} · {task.request.selected.length} 项
      </Text>
      <Text selectable style={{ color, fontSize: size - 1 }}>
        请求 {task.request.requestId} · {date(task.request.at)}
      </Text>
      {(late || task.phase === "uncertain") && (
        <Text selectable style={{ color, fontSize: size }}>
          等待时间较长或送达未知。请刷新，并在原会话核对请求号。若未执行，请让原 Agent 用 iui_receipt 回传
          error。不会自动重发。
        </Text>
      )}
    </View>
  );
}

export function TaskPanel({ session, theme, compact, disconnected, readOnly, onCollapse }: Props) {
  const { task, selected, preview, busy, error, conflict, dirty } = useSyncExternalStore(
    session.subscribe,
    session.snapshot,
  );
  const [width, setWidth] = useState(0);
  const [group, filter] = useState<string | null>(null);
  const [expanded, expand] = useState<string | null>(null);
  const [full, showFull] = useState(false);
  useEffect(() => {
    showFull(false);
  }, [preview?.requestId]);
  const palette = fromTheme(theme);
  const c = {...theme.colors, foreground:palette.ink,foregroundMuted:palette.muted, border:palette.line, surface1:palette.tint, surface2:palette.soft, accent:palette.accent, accentForeground:palette.bg, statusSuccess:palette.good,statusDanger:palette.bad};
  const size = theme.fontSize?.content ?? 15;
  const small = Math.max(13, size - 2);
  const narrow = compact || width < Math.max(550, size * 38);
  const stacked = width < size * 19;
  const pad = narrow ? 15 : 24;
  const normal = { fontSize: size, color: c.foreground };
  const muted = { fontSize: small, color: c.foregroundMuted };
  const border = { borderColor: c.border, borderTopWidth: 1 };
  useEffect(() => {
    void session.refresh();
  }, [session]);
  useEffect(() => {
    filter(null);
    expand(null);
  }, [task?.version, session]);
  useEffect(() => {
    if (!disconnected) return;
    const timer = setInterval(session.refresh, 12000);
    return () => clearInterval(timer);
  }, [session, disconnected]);
  const button = (label: string, press: () => void, primary = false, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      accessibilityState={{ disabled }}
      onPress={press}
      style={({ pressed }) => ({
        alignItems: "center",
        justifyContent: "center",
        minHeight: 44,
        borderRadius: 24,
        opacity: pressed ? 0.7 : 1,
        paddingVertical: 8,
        paddingHorizontal: primary ? 16 : 5,
        backgroundColor: primary ? (disabled ? c.surface2 : c.foreground) : "transparent",
        maxWidth: "100%",
        alignSelf: primary && narrow ? "stretch" : "center",
      })}
    >
      <Text
        style={{
          fontSize: primary ? size : small,
          fontWeight: "600",
          textAlign: "center",
          color: primary && !disabled ? c.surface0 : c.foregroundMuted,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
  if (!task)
    return (
      <View style={wrap}>
        <Text style={muted}>{error ?? "正在读取测试任务…"}</Text>
        {error && button("重新读取", session.refresh)}
        {onCollapse && button("收起任务", onCollapse)}
      </View>
    );
  const live = !readOnly && editable(task);
  const { failed, passed, selected: count } = summary(task, selected);
  const groups = [...new Set(task.tests.map((t) => t.group))];
  const shown = visible(task, group);
  const round = task.history.length;
  const rerun = task.tests.filter((t) => t.round === round && round > 0);
  const hide = count - shown.filter((t) => selected.includes(t.id)).length;
  const viewOnly = !!preview || !!conflict || busy || !live;
  const decision = task.phase === "completed";
  const check = (t: Task["tests"][number]) => {
    const open = expanded === t.id;
    const ok = t.status === "passed";
    const checked = !ok && (live ? selected : (task.request?.selected ?? [])).includes(t.id);
    const old = decision && t.round !== round;
    const tone = old ? c.foregroundMuted : ok ? c.statusSuccess : c.statusDanger;
    const status = (
      <Text style={{ fontSize: small, color: tone, fontWeight: '600', flexShrink: 0, backgroundColor:old?c.surface2:tone+'12', borderRadius:8,overflow:'hidden',paddingHorizontal:7,paddingVertical:3 }}>
        {old ? "未重跑" : ok ? "✓ 通过" : "× 失败"}
      </Text>
    );
    const phrase = (
      <Text style={{ ...muted, flexShrink: 1, lineHeight: small * 1.45 }}>
        {old ? date(t.at) + (ok ? " 通过 · " : " 失败 · ") : ""}
        {t.reason}
      </Text>
    );
    const toggle = () =>
      session.choose(checked ? selected.filter((i) => i !== t.id) : [...selected, t.id]);
    return (
      <View key={t.id} style={{ ...border, backgroundColor: c.surface0 }}>
        <View style={{ ...row, paddingLeft: pad, paddingRight: Math.max(0, pad - 10), gap: 2 }}>
          <Pressable
            accessibilityRole="checkbox"
            aria-checked={checked}
            accessibilityState={{ checked, disabled: ok || viewOnly }}
            accessibilityLabel={t.name}
            disabled={ok || viewOnly}
            onPress={toggle}
            style={({ pressed }) => ({
              ...row,
              flex: 1,
              minHeight: 68,
              paddingVertical: narrow?14:16,
              opacity: pressed ? 0.72 : 1,
              alignItems: narrow ? "flex-start" : "center",
            })}
          >
            <View
              style={{
                alignItems: "center",
                justifyContent: "center",
                height: 20,
                width: 20,
                borderRadius: ok?10:6,
                backgroundColor: checked ? c.accent : c.surface0,
                borderWidth: 1.5,
                borderColor: checked ? c.accent : ok ? c.surface0 : palette.dark ? "#85938d" : "#78857f",
              }}
            >
              {(checked || ok) && (
                <Text
                  style={{
                    fontSize: 14,
                    lineHeight: 17,
                    fontWeight: "700",
                    color: ok ? c.statusSuccess : c.accentForeground,
                  }}
                >
                  ✓
                </Text>
              )}
            </View>
            <View style={{ flex: 1, gap: 5 }}>
              <View style={{ ...row, justifyContent: "space-between" }}>
                <Text style={{ ...normal, flexShrink: 1, fontWeight: "600" }}>{t.name}</Text>
                {narrow && !stacked && status}
              </View>
              {stacked && status}
              {narrow && phrase}
            </View>
            {!narrow && <View style={{ flex: 1.25, paddingRight: 6 }}>{phrase}</View>}
            {!narrow && status}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={"详情 " + t.name}
            aria-expanded={open}
            accessibilityState={{ expanded: open }}
            onPress={() => expand(open ? null : t.id)}
            style={{ width: 44, minHeight: 48, justifyContent: "center", alignItems: "center" }}
          >
            <View
              style={{
                width: 8,
                height: 8,
                borderColor: c.foregroundMuted,
                borderRightWidth: 1.5,
                borderBottomWidth: 1.5,
                transform: [{ rotate: open ? "225deg" : "45deg" }],
              }}
            />
          </Pressable>
        </View>
        {open && (
          <View style={{ paddingHorizontal: pad, paddingBottom: 16, gap: 6 }}>
            <Text selectable style={muted}>
              {t.id} · {t.round ? "第 " + t.round + " 轮" : "初次执行"} · {date(t.at)}
            </Text>
            {t.log && (
              <Text
                selectable
                style={{
                  ...normal,
                  fontSize: theme.fontSize?.code ?? small,fontFamily:'monospace',lineHeight:22,
                  padding: 12,
                  borderRadius: 8,
                  backgroundColor: c.surface2,
                }}
              >
                {t.log}
              </Text>
            )}
            <Text selectable style={muted}>
              来源　{t.source}
            </Text>
          </View>
        )}
      </View>
    );
  };
  return (
    <View
      key="task"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      testID="iui-task"
      style={{
        backgroundColor: c.surface0,
        width: "100%",
        maxWidth: 840,
        alignSelf: "center",
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 21,
        overflow: "hidden",
      }}
    >
      <View style={{ paddingHorizontal: pad, paddingTop:narrow?15:20, paddingBottom:12, gap:narrow?13:17 }}>
        <View style={{ ...row, justifyContent: "space-between" }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ ...normal, fontSize: size + (narrow?4:7), letterSpacing:-.35, fontWeight: "700" }}>{task.title}</Text>
            <Text selectable style={muted}>
              {task.taskId}　/　v{task.version}
              {round ? "　·　第 " + round + " 轮" : ""}
            </Text>
          </View>
          {button("↻  刷新", session.refresh)}
          {onCollapse && button("收起任务", onCollapse)}
        </View>

        <View style={{gap:10}}>
        <View style={{...wrap,alignItems:"baseline"}}>
         <Text style={{fontSize:size+12,lineHeight:size+18,letterSpacing:-.7,color:c.foreground,fontWeight:"700",fontVariant:["tabular-nums"]}}>{passed}<Text style={{fontSize:size+1,color:c.foregroundMuted,fontWeight:"500"}}> / {task.total} 通过</Text></Text>
         <Text style={{marginLeft:"auto",fontSize:size-1,color:failed?c.statusDanger:c.statusSuccess,fontWeight:"600"}}>{failed?failed+" 项失败":"全部通过"}</Text>
        </View>
        <View style={{...row,gap:4}}>
          {task.total<=30?Array.from({length:task.total},(_,i)=><View key={i} style={{height:6,borderRadius:3,flex:1,backgroundColor:i<passed?c.statusSuccess:c.statusDanger}}/>):
          <><View style={{height:6,borderRadius:4,flex:passed,backgroundColor:c.statusSuccess}}/><View style={{height:6,borderRadius:4,flex:failed,backgroundColor:c.statusDanger}}/></>}
        </View>
        </View>
        {decision && (
          <Text style={{ ...normal, fontWeight: "500" }}>
            本轮 {rerun.length} 项，{rerun.filter((t) => t.status === "passed").length} 项通过，
            {rerun.filter((t) => t.status === "failed").length} 项仍失败
          </Text>
        )}
        <View style={{ ...wrap, gap: 3, alignSelf:"flex-start", maxWidth:"100%", padding:3,borderRadius:13,backgroundColor:c.surface2 }}>
          {[null, ...groups].map((g) => (
            <Pressable
              key={g === null ? "all" : "g" + g}
              accessibilityRole="button"
              accessibilityLabel={g ?? "全部"}
              accessibilityState={{ selected: group === g }}
              onPress={() => filter(g)}
              style={{
                minHeight: 34,
                justifyContent:"center",
                borderRadius:10,
                paddingHorizontal:stacked?6:narrow?10:15,
                maxWidth:"100%",
                backgroundColor:group===g?c.surface0:"transparent",
              }}
            >
              <Text
                style={{
                  fontSize: small,
                  color: group === g ? c.foreground : c.foregroundMuted,
                  fontWeight: group === g ? "700" : "500",
                }}
              >
                {g ?? "全部"}
                {stacked ? " " : "　"}
                {visible(task, g).length}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      {shown.map(check)}
      <View style={{ ...border, paddingHorizontal:pad,paddingVertical:narrow?15:19, gap: 12 }}>
        {(error || disconnected) && (
          <Text accessibilityRole="alert" style={{ ...muted, color: c.statusWarning }}>
            {error ?? "实时连接中断，正在定期刷新。不会自动发送请求。"}
          </Text>
        )}
        {task.error && (
          <Text selectable style={{ ...normal, color: c.statusWarning }}>
            未完成 · {task.error}
          </Text>
        )}
        {conflict && (
          <View style={{ gap: 4 }}>
            <Text style={{ ...normal, color: c.statusWarning }}>{conflict}</Text>
            <Text style={muted}>本机选择　{selected.join("、") || "无"}</Text>
            <View style={wrap}>
              {button("使用最新记录", () => session.resolve(false))}
              {live && button("保留仍失败的选择", () => session.resolve(true))}
            </View>
          </View>
        )}
        {!editable(task) && <Waiting task={task} color={c.foreground} size={size} />}
        {readOnly && editable(task) && (
          <Text style={{ color: c.foregroundMuted }}>当前仅供查看，启用交互后可提交。</Text>
        )}
        {live && !conflict && preview && (
          <View style={{ gap: 8 }}>
            <Text style={{ ...normal, fontWeight: "600" }}>
              发送预览 · 仅限所选 {preview.selected.length} 项
            </Text>
            <View style={{ gap: 5, backgroundColor: c.surface1, padding: 12, borderRadius: 9 }}>
              {task.tests
                .filter((t) => preview.selected.includes(t.id))
                .map((t) => (
                  <Text key={t.id} selectable style={{ ...normal, lineHeight: size * 1.5 }}>
                    {t.name}　<Text style={muted}>{t.id}</Text>
                  </Text>
                ))}
              <Text style={{ ...muted, lineHeight: small * 1.5 }}>
                请原 Agent 重跑并回传结果，不修改代码。
              </Text>
              {full && (
                <Text selectable style={{ ...muted, lineHeight: small * 1.55 }}>
                  {message(preview)}
                </Text>
              )}
              <View style={{ alignItems: "flex-start", alignSelf: "flex-start" }}>
                {button(full ? "收起原文" : "查看发送原文", () => showFull(!full))}
              </View>
            </View>
          </View>
        )}
        <View style={narrow ? { gap: 8 } : { ...row, justifyContent: "space-between" }}>
          <View style={{ flexShrink: 1, gap: 4 }}>
            <Text style={muted}>原会话 · {task.target}</Text>
            {preview && full && (
              <Text selectable style={muted}>
                {task.agentId}
              </Text>
            )}
            {!preview && live && !conflict && !!failed && (
              <Text style={muted}>
                已选 {count} 项{hide > 0 ? "（筛选外 " + hide + " 项）" : ""}
                {dirty ? " · 本机草稿" : count ? " · 已保存" : ""}
              </Text>
            )}
          </View>
          {live && !conflict && !!failed && (
            <View
              style={narrow ? (preview ? { ...wrap, justifyContent: "space-between" } : { gap: 4 }) : row}
            >
              {preview ? (
                <>
                  {button("返回修改", session.cancel, false, busy)}
                  {button(
                    busy ? "正在发送…" : dirty ? "保存中…" : "确认发送",
                    session.confirm,
                    true,
                    dirty || busy || !!error,
                  )}
                </>
              ) : (
                button("请求重跑已选 " + count + " 项", session.review, true, !count || busy || !!error)
              )}
            </View>
          )}
        </View>
      </View>
    </View>
  );
}
