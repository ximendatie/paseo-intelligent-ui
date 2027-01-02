import { defineAgentTool, type PluginServerContext, type AgentToolContext } from "@getpaseo/plugin/server";
import {
  preferences,
  resolveMode,
  stateRpc,
  type OpenState,
  type CanInteract,
  type Metadata,
} from "./shared/preferences";
import { planOpen } from "./server/activation";
import { initialSchema, receiptSchema, type Task } from "./shared/task";
import { draftRpc, readRpc, submitRpc, events } from "./shared/rpc";
import { Tasks } from "./server/tasks";
import { composeInput, sceneCatalog } from "./shared/scene";
import { composeFailure } from "./shared/scene-errors";
import { Surfaces } from "./server/surfaces";
import { answerRpc, catalog, catalogInput, renderInput } from "./shared/surfaces";

function origin({ agent }: AgentToolContext, taskId: string) {
  if (!agent.workspaceId) throw Error("需要在原工作区中调用");
  return { agentId: agent.id, workspaceId: agent.workspaceId, taskId };
}

async function report(work: () => Promise<Task>) {
  try {
    const { taskId, phase, version, request } = await work();
    const data = { taskId, phase, version, requestId: request?.requestId ?? null };
    return { text: JSON.stringify(data), structuredContent: data };
  } catch (err) {
    return { isError: true, text: err instanceof Error ? err.message : "未更新任务，请检查输入并重试" };
  }
}

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(preferences);
  const mode = async (metadata: Metadata, workspaceId: string) => {
    const prefs = await settings.read().catch(() => null);
    return prefs?.status === "ready" ? resolveMode(metadata, workspaceId, prefs.values) : "text";
  };
  const allowed: CanInteract = async (data, workspaceId) => (await mode(data, workspaceId)) !== "text";
  const tasks = new Tasks(undefined, allowed);
  const surfaces = new Surfaces(undefined, allowed);
  // A record of our latest contribution, not a claim about the provider's live tool list.
  const opened = new Map<string, OpenState>();
  const key = (workspaceId: string, agentId: string) => JSON.stringify([workspaceId, agentId]);
  server.handle(stateRpc, async ({ agentId, workspaceId }, { paseo }) => {
    const agent = (await paseo.agents.ref(agentId).refresh())?.agent;
    if (!agent || agent.workspaceId !== workspaceId || agent.id !== agentId || agent.archivedAt)
      return null;
    return opened.get(key(workspaceId, agentId)) ?? null;
  });
  server.handle(answerRpc, (input, { paseo }) => surfaces.answer(paseo, input));
  const directory = defineAgentTool({
    name: "iui_catalog",
    input: catalogInput,
    description:
      "查询可交互 UI 组件。省略 kind 列出类型，传 kind 获取单个组件的完整字段和例子。需要动态布局和联动计算请传 scene。普通文字问题不调用。",
    execute: async ({ kind }) => ({
      text: JSON.stringify(kind === "scene" ? sceneCatalog() : catalog(kind)),
    }),
  });
  const compose = defineAgentTool({
    name: "iui_compose",
    input: composeInput,
    description:
      "组合多项输入、公式、图表和嵌套布局。日期甘特联动用 date 和 schedule，折线框选用 brush，柱图筛选用 filter。发布前自动检查代表性输入，失败请按字段提示修正后重试。组件目录可用时先查 scene 的节点格式。首次传 surfaceId、title、nodes，禁止传 expectedVersion。nodes 第一项应显式创建根节点 {id:'root',kind:'stack',children:[子节点 id]}。可先 complete:false 交互，再用 mode:'patch'、expectedVersion 和变化节点增量更新，最后 complete:true。工具成功才可声称展示。动态金额以界面为准，避免在回复中重复。普通问答不调用。",
    execute: async (input, ctx) => {
      try {
        const v = await surfaces.compose(ctx.paseo, origin(ctx, input.surfaceId), input);
        const scene = v.widgets[0]!;
        if (scene.kind !== "scene") throw Error("未能创建动态界面");
        const info = { surfaceId: v.taskId, version: v.version, complete: scene.complete };
        return { text: JSON.stringify(info), structuredContent: info };
      } catch (e) {
        return {
          isError: true,
          text: composeFailure(e),
        };
      }
    },
  });
  const render = defineAgentTool({
    name: "iui_render",
    input: renderInput,
    description:
      "需要对比、操作、浏览或填写时，在本会话展示 1 至 6 个组件。widgets 数组每项为含 kind、title 和组件参数的对象。首次创建只传 surfaceId 和 widgets，必须省略 expectedVersion。更新同一份界面时传原 surfaceId、最新 expectedVersion 和完整 widgets。只有工具返回版本号才表示已展示。失败时按错误提示修正，不能声称已展示。重跑测试需要专用工具。普通回复不调用。",
    execute: async (input, ctx) => {
      try {
        const view = await surfaces.render(ctx.paseo, origin(ctx, input.surfaceId), input);
        const info = {
          surfaceId: view.taskId,
          version: view.version,
          kinds: view.widgets.map((w) => w.kind),
        };
        return { text: JSON.stringify(info), structuredContent: info };
      } catch (e) {
        return {
          isError: true,
          text: e instanceof Error ? e.message.slice(0, 500) : "创建失败，请核对字段",
        };
      }
    },
  });
  server.handle(readRpc, (input, { paseo }) => tasks.read(paseo, input));
  server.handle(submitRpc, (input, { paseo }) => tasks.submit(paseo, input));
  server.handle(draftRpc, (input, { paseo }) => tasks.draft(paseo, input));
  server.handle(events, (input, ctx) => tasks.subscribe(ctx.paseo, input, (task) => ctx.push(task)));
  const failures = defineAgentTool({
    name: "iui_failures",
    input: initialSchema,
    description:
      "用户要求勾选、选择要重跑的失败测试时，必须调用本工具展示可勾选列表，文字列表无法勾选。拿到报告后调用一次，保留原始用例 ID、名称、分组、原因和来源。taskId 唯一，total 仅含已通过或失败的测试。普通问答不调用。",
    execute: (input, ctx) =>
      report(() =>
        tasks.create(
          ctx.paseo,
          origin(ctx, input.taskId),
          ctx.agent.title?.trim().slice(0, 200) || ctx.agent.id,
          input,
        ),
      ),
  });
  const receipt = defineAgentTool({
    name: "iui_receipt",
    input: receiptSchema,
    description:
      "把本会话实际重跑结果写回原任务。严格复制 taskId、requestId 和最新 version。启动后可报 running，下一次使用返回的新版本。已有报告直接用 completed，传入 source 和全部已选项的 results。无法执行时报 error 并说明原因。没有报告禁止推测结果。",
    execute: (input, ctx) => report(() => tasks.receipt(ctx.paseo, origin(ctx, input.taskId), input)),
  });
  return server.addHook("agent.open.before", async ({ request }) => {
    if (!request.workspaceId || request.purpose !== "interactive" || request.background) return;
    const plan = planOpen(request, await mode(request.metadata, request.workspaceId), [
      failures,
      receipt,
      directory,
      render,
      compose,
    ]);
    if (!plan) return;
    const id = key(request.workspaceId, request.agentId);
    opened.delete(id);
    if (opened.size >= 512) opened.delete(opened.keys().next().value!);
    opened.set(id, plan.state);
    return plan.update;
  });
}
