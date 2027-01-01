import { SurfaceRow, SurfaceFooter } from "./client/surface-host";
import { SURFACE } from "./shared/surfaces";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import {
  useAgent,
  useRpc,
  useSubscription,
  type PluginChatFooterItemProps,
  type PluginClientContext,
  type PluginHostProps,
  type PluginTimelineItemProps,
} from "@getpaseo/plugin/client";
import { ENABLED, KIND, scopeSchema, summary, type Scope, type Task } from "./shared/task";
import { draftRpc, readRpc, submitRpc, events } from "./shared/rpc";
import { Session } from "./client/session";
import { phaseLabel, TaskPanel } from "./client/panel";
import { hasRow, latestTask, mountRow, viewKey, watchRows } from "./client/shortcut";

function Connected({
  scope,
  theme,
  host,
  layout,
  onCollapse,
}: PluginHostProps & { scope: Scope; onCollapse?: () => void }) {
  const read = useRpc(readRpc);
  const save = useRpc(draftRpc);
  const submit = useRpc(submitRpc);
  const { agentId, workspaceId, taskId } = scope;
  const session = useMemo(
    () => new Session({ agentId, workspaceId, taskId }, { read, save, submit }, host.id),
    [agentId, workspaceId, taskId, host.id, read, save, submit],
  );
  const stream = useSubscription(events, scope, session.accept);
  return (
    <TaskPanel
      session={session}
      theme={theme}
      compact={layout.compact}
      onCollapse={onCollapse}
      disconnected={stream.status === "error" || stream.status === "closed"}
    />
  );
}

function TimelineRow(props: PluginTimelineItemProps<Scope>) {
  const key = viewKey(props.host.id, props.item.data);
  useEffect(() => mountRow(key), [key]);
  return <Connected {...props} scope={props.item.data} />;
}

function Shortcut({ task, ...props }: PluginHostProps & { task: Task }) {
  const key = viewKey(props.host.id, task);
  const mounted = useSyncExternalStore(watchRows, () => hasRow(key));
  const [open, setOpen] = useState(false);
  const [hidden, hide] = useState<number>();
  const { agentId, workspaceId, taskId } = task;
  const scope = useMemo(() => ({ agentId, workspaceId, taskId }), [agentId, workspaceId, taskId]);
  if (mounted || hidden === task.version) return null;
  const { colors, fontSize } = props.theme;
  const { failed, selected } = summary(task, task.draft.selected);
  const label = task.phase === "ready" ? "选择重跑项" : "查看任务";
  const status = task.phase === "ready" && selected ? "已选 " + selected + " 项" : phaseLabel[task.phase];
  const small = Math.max(13, (fontSize?.content ?? 15) - 2);
  return (
    <View testID="iui-shortcut" style={{ gap: 6, paddingVertical: 8 }}>
      {open ? (
        <Connected {...props} scope={scope} onCollapse={() => setOpen(false)} />
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ expanded: false }}
            onPress={() => setOpen(true)}
            style={{ flex: 1, minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 }}
          >
            <View style={{ flex: 1, gap: 3 }}>
              <Text
                numberOfLines={1}
                style={{ fontSize: small + 1, color: colors.foreground, fontWeight: "600" }}
              >
                {task.title}
              </Text>
              <Text style={{ fontSize: small, color: colors.foregroundMuted }}>
                {status} · {failed} 项失败
              </Text>
            </View>
            <Text style={{ color: colors.accent, fontSize: small, fontWeight: "600" }}>{label} ›</Text>
          </Pressable>
          {task.phase === "completed" && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="隐藏本轮入口"
              style={{ minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "center" }}
              onPress={() => hide(task.version)}
            >
              <Text style={{ color: colors.foregroundMuted, fontSize: 18 }}>×</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

function Footer(props: PluginChatFooterItemProps) {
  const agent = useAgent(props.agentId);
  const task = useMemo(
    () => agent && latestTask(agent.metadata, props.agentId, agent.workspaceId),
    [agent?.metadata, agent?.workspaceId, props.agentId],
  );
  if (!task) return null;
  return <Shortcut key={viewKey(props.host.id, task)} task={task} {...props} />;
}

export default function contribute(client: PluginClientContext) {
  const clean = [
    client.addChatFooterItem({ id: "iui-surface-footer", Component: SurfaceFooter }),
    client.addTimelineRenderer({ kind: SURFACE, version: 1, schema: scopeSchema, Component: SurfaceRow }),
    client.addChatFooterItem({ id: "iui-latest", Component: Footer }),
    client.addTimelineRenderer({
      kind: KIND,
      version: 1,
      schema: scopeSchema,
      Component: (props) =>
        props.agentId === props.item.data.agentId ? (
          <TimelineRow {...props} />
        ) : (
          <Text style={{ color: props.theme.colors.foregroundMuted }}>请回原会话查看测试任务。</Text>
        ),
    }),
  ];
  for (const enabled of [true, false]) {
    clean.push(
      client.addSlashCommand({
        name: enabled ? "iui-on" : "iui-off",
        context: "agent",
        argumentHint: "",
        description: enabled
          ? "启用交互图表、排期和测试选择，重新加载当前空闲会话"
          : "停用 Intelligent UI 工具，重新加载当前空闲会话",
        async onSubmit({ agent, paseo }) {
          const handle = paseo.agents.ref(agent.ref);
          const snapshot = await handle.refresh();
          if (!snapshot || handle.status !== "idle" || handle.activeTurn)
            throw Error("请等原会话空闲后操作");
          await handle.setMetadata({ [ENABLED]: enabled ? true : null });
          await handle.reload();
        },
      }),
    );
  }
  return () => {
    for (const dispose of clean) void dispose();
  };
}
