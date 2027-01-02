import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Switch, Text, View } from "react-native";
import {
  useAgent,
  usePaseo,
  useRpc,
  useSettings,
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
  type PluginSurfaceProps,
  type SettingsState,
} from "@getpaseo/plugin/client";
import { ComposerPill } from "@getpaseo/plugin/client/ui";
import {
  labels,
  preferences,
  resolveMode,
  sessionMode,
  stateRpc,
  type Mode,
  type OpenState,
} from "../shared/preferences";
import { Btn, fromTheme, Segments } from "./kit";
import { applySession } from "./apply-mode";
import { ModePicker, statusText } from "./mode-picker";

type Store = SettingsState<typeof preferences.schema>;
type Choice = Mode | "inherit";
function Loading({ store, color }: { store: Store; color: string }) {
  return (
    <Pressable onPress={() => void store.reload()} style={{ padding: 16 }}>
      <Text style={{ color }}>
        {store.status === "loading" ? "正在读取偏好…" : "偏好暂不可用，点击重试"}
      </Text>
    </Pressable>
  );
}
export function DisplaySettings({ theme }: PluginSurfaceProps) {
  const c = fromTheme(theme);
  const store = useSettings(preferences);
  if (store.status !== "ready") return <Loading store={store} color={c.muted} />;
  const { values, revision, saving } = store;
  return (
    <ScrollView contentContainerStyle={{ padding: 18 }}>
      <View style={{ gap: 16, maxWidth: 540, alignSelf: "center", width: "100%" }}>
        <Text style={{ fontWeight: "600", color: c.ink, fontSize: 18 }}>默认展示方式</Text>
        <ModePicker
          c={c}
          disabled={saving}
          current={values.mode}
          select={(mode) => {
            if (mode !== "inherit") void store.save({ ...values, mode }, revision);
          }}
        />
        <Text style={{ color: c.muted, fontSize: 13, lineHeight: 20 }}>
          应用到此宿主的普通工作区会话。工作区和会话可以单独设置。已有会话可在输入框上方刷新工具。
        </Text>
        <View
          style={{
            paddingTop: 16,
            borderTopWidth: 1,
            borderColor: c.line,
            flexDirection: "row",
            alignItems: "center",
            gap: 14,
          }}
        >
          <View style={{ flex: 1, gap: 5 }}>
            <Text style={{ color: c.ink, fontWeight: "600", fontSize: 15 }}>兼容旧版消息</Text>
            <Text style={{ color: c.muted, lineHeight: 19, fontSize: 13 }}>
              只读展示旧 GenUI 卡片。不会执行脚本、读取文件或发送操作。
            </Text>
          </View>
          <Switch
            accessibilityLabel="兼容旧版消息"
            disabled={saving}
            value={values.legacy}
            onValueChange={(legacy) => void store.save({ ...values, legacy }, revision)}
          />
        </View>
        {!!store.saveError && <Text style={{ color: c.bad }}>{store.saveError}</Text>}
      </View>
    </ScrollView>
  );
}

function Panel({ theme, agentId, workspaceId, close }: PluginComposerPillPopoverProps) {
  const c = fromTheme(theme);
  const agent = useAgent(agentId);
  const paseo = usePaseo();
  const store = useSettings(preferences);
  const check = useRpc(stateRpc);
  const [last, received] = useState<OpenState | null>();
  const [message, report] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("会话");
  const lock = useRef(false);
  useEffect(() => {
    let open = true;
    check({ agentId, workspaceId })
      .then((state) => {
        if (open) received(state);
      })
      .catch(() => {
        if (open) received(null);
      });
    return () => {
      open = false;
    };
  }, [agentId, workspaceId, check]);
  if (store.status !== "ready") return <Loading store={store} color={c.muted} />;
  if (!agent || agent.workspaceId !== workspaceId) return null;
  const { values, revision } = store;
  const effective = resolveMode(agent.metadata, workspaceId, values);
  const local = sessionMode(agent.metadata);
  const override = Object.hasOwn(values.workspaces, workspaceId)
    ? values.workspaces[workspaceId]
    : undefined;
  const blocked = busy || store.saving;
  const idle = agent.status === "idle" && !agent.backgroundWork?.count;
  const run = async (choice?: Choice) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    report("");
    try {
      if (!choice || tab === "会话") {
        await applySession({ agent, paseo }, choice);
        close();
      } else {
        const workspaces = { ...values.workspaces };
        if (choice === "inherit") delete workspaces[workspaceId];
        else workspaces[workspaceId] = choice;
        const next =
          tab === "工作区"
            ? { ...values, workspaces }
            : { ...values, mode: choice === "inherit" ? values.mode : choice };
        if (await store.save(next, revision)) report("已保存。跟随此设置的会话下次加载时生效。");
        else await store.reload();
      }
    } catch (error) {
      report(error instanceof Error ? error.message : "操作失败，请重试。");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <ScrollView
      style={{ maxHeight: 438 }}
      contentContainerStyle={{ padding: 12, gap: 8 }}
      testID="iui-mode-panel"
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Segments
          c={c}
          items={["会话", "工作区", "宿主"]}
          current={tab}
          onChange={(v) => {
            if (!blocked) {
              setTab(v);
              report("");
            }
          }}
        />
        <Pressable accessibilityRole="button" onPress={close} hitSlop={8}>
          <Text style={{ color: c.accent }}>完成</Text>
        </Pressable>
      </View>
      <ModePicker
        c={c}
        current={
          tab === "会话" ? (local ?? "inherit") : tab === "工作区" ? (override ?? "inherit") : values.mode
        }
        inherited={tab === "会话" ? (override ?? values.mode) : tab === "工作区" ? values.mode : undefined}
        disabled={blocked || (tab === "会话" && !idle)}
        select={(choice) => void run(choice)}
      />
      <Text style={{ color: c.muted, fontSize: 13, lineHeight: 19 }}>
        {tab === "会话"
          ? idle
            ? "切换模式会重新加载当前会话。"
            : "请等会话和后台任务结束后切换。"
          : tab === "宿主"
            ? "会话和工作区单独设置时优先。"
            : "本工作区内的会话可单独设置。"}
      </Text>
      <View style={{ gap: 6, borderTopColor: c.line, borderTopWidth: 1, paddingTop: 8 }}>
        <Text style={{ color: c.ink, fontSize: 13, lineHeight: 19 }}>
          {message || store.saveError || statusText(effective, last)}
        </Text>
        <Btn label="刷新当前会话工具" c={c} onPress={() => void run()} disabled={blocked || !idle} />
      </View>
    </ScrollView>
  );
}
export function ModePill({ agentId, openPopover }: PluginComposerPillItemProps) {
  const agent = useAgent(agentId);
  const store = useSettings(preferences);
  if (!agent || agent.background || !agent.workspaceId) return null;
  const label =
    store.status === "ready"
      ? labels[resolveMode(agent.metadata, agent.workspaceId, store.values)]
      : "设置";
  return (
    <ComposerPill
      icon="PanelsTopLeft"
      title="交互界面展示方式"
      label={"UI · " + label}
      onPress={() => openPopover(Panel)}
    />
  );
}
