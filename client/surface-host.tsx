import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Text, View, Pressable } from "react-native";
import {
  useAgent,
  useSettings,
  useRpc,
  type PluginHostProps,
  type PluginTimelineItemProps,
  type PluginChatFooterItemProps,
} from "@getpaseo/plugin/client";
import { preferences, resolveMode } from "../shared/preferences";
import { type Scope, matches } from "../shared/task";
import { PREFIX, answerRpc, surfaceSchema, type Surface } from "../shared/surfaces";
import { Workspace } from "./workspace";
import { fromTheme } from "./kit";
import { viewKey, hasRow, mountRow, watchRows } from "./shortcut";
const identity = (host: string, scope: Scope) => "surface:" + viewKey(host, scope);
function HostPanel({
  surface,
  host,
  theme,
  enabled,
  collapse,
}: PluginHostProps & { surface: Surface; enabled: boolean; collapse?: () => void }) {
  const send = useRpc(answerRpc);
  return (
    <Workspace
      host={host.id}
      c={fromTheme(theme)}
      surface={surface}
      send={enabled ? send : undefined}
      collapse={collapse}
    />
  );
}
export function SurfaceRow(props: PluginTimelineItemProps<Scope>) {
  const scope = props.item.data;
  const agent = useAgent(props.agentId);
  const settings = useSettings(preferences);
  const enabled =
    !!agent &&
    settings.status === "ready" &&
    resolveMode(agent.metadata, agent.workspaceId, settings.values) !== "text";
  const raw = agent?.metadata[PREFIX + scope.taskId];
  const parsed = useMemo(() => surfaceSchema.safeParse(raw), [raw]);
  const id = identity(props.host.id, scope);
  useEffect(() => mountRow(id), [id]);
  if (
    !agent ||
    props.agentId !== scope.agentId ||
    agent.workspaceId !== scope.workspaceId ||
    !parsed.success ||
    !matches(parsed.data, scope)
  )
    return <Text style={{ color: props.theme.colors.foregroundMuted }}>请回到原会话查看最新界面。</Text>;
  return <HostPanel {...props} surface={parsed.data} enabled={enabled} />;
}
export function SurfaceFooter(props: PluginChatFooterItemProps) {
  const agent = useAgent(props.agentId);
  const settings = useSettings(preferences);
  const enabled =
    !!agent &&
    settings.status === "ready" &&
    resolveMode(agent.metadata, agent.workspaceId, settings.values) !== "text";
  const surface = useMemo(() => {
    if (!agent || !enabled) return;
    let latest: Surface | undefined;
    for (const [key, raw] of Object.entries(agent.metadata)) {
      if (!key.startsWith(PREFIX)) continue;
      const result = surfaceSchema.safeParse(raw);
      if (!result.success) continue;
      const doc = result.data;
      if (
        doc.agentId === agent.id &&
        doc.workspaceId === agent.workspaceId &&
        key === PREFIX + doc.taskId &&
        doc.at > (latest?.at ?? 0)
      )
        latest = doc;
    }
    return latest;
  }, [agent?.id, agent?.workspaceId, agent?.metadata, enabled]);
  if (!surface) return null;
  return <Bottom key={identity(props.host.id, surface)} {...props} surface={surface} />;
}
function Bottom(props: PluginHostProps & { surface: Surface }) {
  const { surface } = props;
  const mounted = useSyncExternalStore(watchRows, () => hasRow(identity(props.host.id, surface)));
  const [open, expand] = useState(false),
    [hidden, hide] = useState(0);
  if (mounted || surface.version === hidden) return null;
  const c = fromTheme(props.theme);
  if (open) return <HostPanel {...props} enabled collapse={() => expand(false)} />;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="展开交互界面"
        onPress={() => expand(true)}
        style={{ flex: 1, minHeight: 44, alignItems: "center", flexDirection: "row", gap: 10 }}
      >
        <Text numberOfLines={2} style={{ fontSize: 15, color: c.ink, fontWeight: "600", flex: 1 }}>
          {surface.widgets[0]!.title}
        </Text>
        <Text style={{ fontSize: 14, color: c.accent }}>展开 ›</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="隐藏本版入口"
        onPress={() => hide(surface.version)}
        hitSlop={9}
      >
        <Text style={{ color: c.muted, fontSize: 19 }}>×</Text>
      </Pressable>
    </View>
  );
}
