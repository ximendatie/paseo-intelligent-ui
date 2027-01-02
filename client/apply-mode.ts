import type { PluginAgentCommandContext } from "@getpaseo/plugin/client";
import { modePatch, type Mode } from "../shared/preferences";

type Context = Pick<PluginAgentCommandContext, "agent" | "paseo">;
const pending = new Set<string>();

export async function applySession({ agent, paseo }: Context, choice?: Mode | "inherit") {
  const id = JSON.stringify([agent.hostId, agent.id]);
  if (pending.has(id)) throw Error("正在刷新这个会话。");
  pending.add(id);
  try {
    const handle = paseo.agents.ref(agent.ref);
    const check = async () => {
      const current = (await handle.refresh())?.agent;
      if (
        !current ||
        current.id !== agent.id ||
        current.workspaceId !== agent.workspaceId ||
        current.archivedAt ||
        current.background ||
        current.backgroundWork?.count ||
        current.nextTurnPending ||
        agent.background ||
        agent.backgroundWork?.count ||
        handle.status !== "idle" ||
        handle.activeTurn ||
        handle.pendingPermissions?.length
      )
        throw Error("请等当前会话和后台任务空闲后操作");
    };
    await check();
    if (choice) await handle.setMetadata(modePatch(choice));
    try {
      // A new turn might have started during the write. Paseo reload may interrupt it.
      if (choice) await check();
      const next = (await handle.reload())?.agent;
      if (next?.id !== agent.id || next.workspaceId !== agent.workspaceId) throw Error();
    } catch {
      throw Error(choice ? "偏好已保存，请在空闲时刷新会话。" : "刷新失败，请稍后再试。");
    }
  } finally {
    pending.delete(id);
  }
}
