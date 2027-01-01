import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import { TaskPanel } from "../client/panel";
import { Session } from "../client/session";
import { createTask, editable, initialSchema, receiptSchema, type Task } from "../shared/task";
import { receive, reserve, saveDraft } from "../shared/flow";
import type { Initial, Receipt } from "../shared/task";
declare const initial: Initial;
declare const rerun: { source: string; results: NonNullable<Receipt["results"]> };

const light = {
  surface0: "#ffffff",
  surface1: "#f1f6ff",
  surface2: "#ebeff5",
  border: "#dce2ec",
  foreground: "#152238",
  foregroundMuted: "#54657a",
  accent: "#2157cf",
  accentForeground: "#ffffff",
  statusSuccess: "#148167",
  statusWarning: "#945909",
  statusDanger: "#c03838",
};
const dark = {
  surface0: "#171c26",
  surface1: "#1f2d44",
  surface2: "#28303e",
  border: "#343e4d",
  foreground: "#f0f3fb",
  foregroundMuted: "#afbdd0",
  accent: "#98b9ff",
  accentForeground: "#0f213d",
  statusSuccess: "#64d6b2",
  statusWarning: "#f8bb6a",
  statusDanger: "#ff8c8c",
};
const scope = { agentId: "demo-store-42", workspaceId: "local", taskId: initial.taskId };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function simulator(epoch: number) {
  let task = createTask(scope, "商城 · 登录回归", initialSchema.parse(initial), Date.now() - 180000);
  let offline = false;
  let mode = "正常";
  const check = () => {
    if (offline) throw Error("离线");
  };
  const push = (next: Task) => {
    task = next;
    if (!offline) session.accept(next);
    return next;
  };
  const session: Session = new Session(
    scope,
    {
      async read() {
        check();
        return task;
      },
      async save(input) {
        check();
        return push(saveDraft(task, input));
      },
      async submit(input): Promise<Task> {
        check();
        const next = reserve(task, input);
        if (next === task) return next;
        const scenario = mode;
        push(next);
        await wait(140);
        if (scenario === "超时") return push({ ...next, phase: "uncertain" });
        push({ ...next, phase: "sent" });
        const base = { taskId: scope.taskId, requestId: input.requestId };
        setTimeout(() => {
          if (scenario === "失败") {
            push(
              receive(task, {
                ...base,
                version: task.version,
                phase: "error",
                error: "演示环境无法读取测试文件，请核对后重试。",
              }),
            );
            return;
          }
          push(receive(task, { ...base, version: task.version, phase: "running" }));
          setTimeout(() => {
            const results = input.selected.map(
              (id) =>
                rerun.results.find((r) => r.id === id) ?? {
                  id,
                  status: "failed",
                  reason: "演示结果 · 购物车金额仍不符",
                },
            );
            const reference =
              input.selected.length === 2 && input.selected.every((id) => id.startsWith("login."));
            push(
              receive(
                task,
                receiptSchema.parse({
                  ...base,
                  version: task.version,
                  phase: "completed",
                  results,
                  source: reference ? rerun.source + "（回放）" : "模拟数据 · 无实际执行",
                }),
              ),
            );
          }, 1400);
        }, 1100);
        return task;
      },
    },
    "preview-" + epoch,
  );
  return {
    session,
    network(value: boolean) {
      offline = value;
      void session.refresh();
    },
    setMode(value: string) {
      mode = value;
    },
    change() {
      if (!editable(task)) return;
      const id = task.tests.find((t) => t.status === "failed" && !task.draft.selected.includes(t.id))?.id;
      push(
        saveDraft(task, {
          ...scope,
          version: task.version,
          revision: task.draft.revision,
          selected: id ? [id] : [],
        }),
      );
    },
    advance() {
      if (!editable(task)) return;
      const failed = task.tests.find((t) => t.status === "failed");
      if (!failed) return;
      const requestId = "peer-" + task.version;
      // Another device completed a request while this preview was offline.
      const pending = reserve(task, {
        ...scope,
        requestId,
        version: task.version,
        revision: task.draft.revision,
        selected: [failed.id],
      });
      push(
        receive(pending, {
          taskId: scope.taskId,
          requestId,
          version: pending.version,
          phase: "completed",
          source: "模拟的另一台设备",
          results: [{ id: failed.id, status: "passed", reason: "另一台设备已回传通过" }],
        }),
      );
    },
    recover() {
      if (task.phase === "uncertain" && task.request)
        push(
          receive(task, {
            taskId: task.taskId,
            requestId: task.request.requestId,
            version: task.version,
            phase: "error",
            error: "模拟 Agent 确认未执行。可重新选择并发送。",
          }),
        );
    },
  };
}

export function Demo() {
  const [epoch, reset] = useState(0);
  const [isDark, setDark] = useState(false);
  const [large, setLarge] = useState(false);
  const [offline, setOffline] = useState(false);
  const [mode, selectMode] = useState("正常");
  const instance = useRef(0);
  const demo = useMemo(() => simulator(++instance.current), [epoch]);
  const { task } = useSyncExternalStore(demo.session.subscribe, demo.session.snapshot);
  const c = isDark ? dark : light;
  const action = (label: string, onPress: () => void, active = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        paddingHorizontal: 11,
        minHeight: 40,
        justifyContent: "center",
        borderRadius: 10,
        backgroundColor: active ? c.surface1 : pressed ? c.surface2 : "transparent",
      })}
    >
      <Text style={{ fontSize: 14, color: active ? c.accent : c.foregroundMuted, fontWeight: "500" }}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: isDark ? "#0f131a" : "#f5f7fb",
        paddingHorizontal: 12,
        flex: 1,
      }}
    >
      <View style={{ maxWidth: 824, width: "100%", paddingVertical: 18, gap: 14 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 6,
          }}
        >
          <View style={{ gap: 5, paddingLeft: 5 }}>
            <Text style={{ fontSize: 16, fontWeight: "700", color: c.foreground }}>
              Paseo Intelligent UI　<Text style={{ fontSize: 13, color: c.foregroundMuted }}>v0.1</Text>
            </Text>
            <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>
              交互预览 · 模拟回执，不会发送到真实会话
            </Text>
          </View>
          <View style={{ flexDirection: "row" }}>
            {action(isDark ? "浅色" : "深色", () => setDark(!isDark))}
            {action("大字号", () => setLarge(!large), large)}
            {action("重置", () => {
              reset(epoch + 1);
              setOffline(false);
              selectMode("正常");
            })}
          </View>
        </View>
        <TaskPanel
          key={epoch}
          session={demo.session}
          theme={{
            colors: c,
            fontSize: large
              ? {
                  content: 20,
                  base: 18,
                  sm: 16,
                  lg: 20,
                  xl: 24,
                  "2xl": 28,
                  "3xl": 32,
                  "4xl": 36,
                  code: 17,
                }
              : undefined,
          }}
        />
        <View style={{ paddingHorizontal: 5, gap: 4 }}>
          <Text style={{ fontSize: 13, lineHeight: 21, color: c.foregroundMuted }}>
            勾选两个登录用例，确认发送后回放本地测试报告。其他组合使用模拟数据。
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}>
            <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>模拟回执　</Text>
            {["正常", "失败", "超时"].map((m) =>
              action(
                m,
                () => {
                  selectMode(m);
                  demo.setMode(m);
                },
                mode === m,
              ),
            )}
            {task?.phase === "uncertain" && action("确认未执行", demo.recover)}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}>
            <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>多端测试　</Text>
            {action(
              offline ? "重新连接" : "断开连接",
              () => {
                setOffline(!offline);
                demo.network(!offline);
              },
              offline,
            )}
            {action("异端改选", demo.change)}
            {action("新版本", demo.advance)}
          </View>
        </View>
      </View>
    </View>
  );
}
