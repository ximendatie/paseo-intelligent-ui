import type { AgentToolDefinition, PluginHookRequests } from "@getpaseo/plugin/server";
import type { Mode, OpenState } from "../shared/preferences";

type Open = PluginHookRequests["agent.open.before"];
const instruction: Record<Mode, string> = {
  text: "只回答可读正文，不生成交互界面。",
  quiet: "默认用文字。仅在用户明确要界面、图表或需要勾选确认时使用交互工具。",
  smart:
    "简单提问直接用文字。比较多个方案、趋势、排期、可调试算、填写或选择时，若能节省用户操作，主动用交互工具。",
  rich: "简单问答保持简短。对有数据的分析、计划和对比，优先给一张紧凑的交互界面，不堆叠多张卡片。",
};

// Contribute only to this open. Never mutate the provider's saved system prompt.
export function planOpen(request: Open, mode: Mode, candidates: AgentToolDefinition[]) {
  if (request.purpose !== "interactive" || request.background || !request.workspaceId) return;
  const { tools: capable, disabledTools, appendSystemPrompt } = request.capabilities;
  const unavailable = new Set([...disabledTools, ...request.tools.map((t) => t.name)]);
  const extra =
    !capable || mode === "text"
      ? []
      : candidates.filter(
          (t) => !unavailable.has(t.name) && !(t.name === "iui_failures" && unavailable.has("iui_receipt")),
        );
  const tools = extra.map((t) => t.name);
  const state: OpenState = { mode, tools, guided: appendSystemPrompt, capable };
  const lines = [
    "[Paseo Intelligent UI] 本会话当前展示规则。旧 GenUI 的 UI 代码块指令已过期。不要在回答中输出 ui 或 app 围栏、组件调用源码、工具参数或伪造界面。用户明确询问代码时可以解释。",
    instruction[mode],
    "不适合交互、工具不可用或调用失败时，直接用自然语言概括结果。工具成功后再简短说明，不能把已请求说成已执行。",
  ];
  if (tools.includes("iui_catalog")) lines.push("需要字段或示例时先查 iui_catalog。");
  if (tools.includes("iui_render"))
    lines.push("单项图表、卡片、表格、方案对比、流程、代码或文件引用用 iui_render。");
  if (tools.includes("iui_compose")) lines.push("多项联动、计算与分段更新用 iui_compose。");
  if (tools.includes("iui_failures"))
    lines.push("需要用户选择失败测试时用 iui_failures，收到选择后按实际执行结果用 iui_receipt 回传。");
  else if (tools.includes("iui_receipt")) lines.push("已有重跑任务的真实结果用 iui_receipt 回传。");
  if (!tools.length) lines.push("当前无可用交互工具，保持纯文字。");
  return {
    state,
    update:
      extra.length || appendSystemPrompt
        ? {
            ...request,
            tools: [...request.tools, ...extra],
            ...(appendSystemPrompt
              ? { appendSystemPrompt: [...(request.appendSystemPrompt ?? []), lines.join("\n")] }
              : {}),
          }
        : undefined,
  };
}
