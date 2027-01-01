import { authorizeTrip, linkedSystem } from "./linked-agent.mjs";
// Test-only Paseo AgentClient. The loop invokes exactly the functions requested by the model.
// The model sees only the tools selected for this scenario. No shell or filesystem.
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { runFixture } from "./fixture.mjs";

export const provider = "iui-local";
const capabilities = {
  supportsStreaming: true,
  supportsSessionPersistence: false,
  supportsDynamicModes: false,
  supportsMcpServers: false,
  supportsNativePaseoTools: true,
  supportsReasoningStream: false,
  supportsToolInvocations: true,
  supportsAppendSystemPrompt: false,
};
const system = [
  "你是商城测试助手。只使用给定的工具获取结果。用户只问普通问题时只用简短中文回答。",
  "用户想勾选时，必须先调用 store_suite，再调用 iui_failures。直接把首跑返回对象完整作为第二个工具的参数，工具成功后再回复。仅输出文字无法让用户勾选。",
  "收到已确认的重跑请求时，只向 store_rerun 传入用户选择的 ID 列表 selected。它同步返回最终报告。",
  "有最终报告后直接调用 iui_receipt，phase 为 completed，使用用户消息里的 taskId、requestId、version，保留报告原始 source 和 results。无需补报 running。",
  "一次只调用一个工具。工具返回错误可修正参数。发布选择或提交回执成功后停止调用，用一句话概括实际结果。",
].join("\n");
const tool = (name, description, parameters) => ({
  type: "function",
  function: { name, description, parameters },
});
const fields = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const pluginTools = ["iui_failures", "iui_receipt"];
const interactiveTools = ["iui_catalog", "iui_render"];
const composeSystem = [
  "你是团队预算助手，唯一工具是 iui_compose。根据用户的要求自行生成节点并调用工具，每轮只成功发布一次。",
  "本次节点格式已给出，直接使用，无需查询目录。新建和更新分两轮，每次只调用一个工具。",
  "nodes 是扁平的对象数组。每个节点都写 kind 和 id。容器 stack 的 children 是子节点 id 的字符串数组，不嵌套子对象。",
  "slider 使用 label、min、max、step、value、unit。metric 使用 label、expr、unit，表达式直接引用控件 id。text 使用 text。",
  "首次发布必须传 title，不传 expectedVersion。不要提前确认。收到原会话确认后只读取 JSON 数据，用原 surfaceId 和 expectedVersion 调用 patch。",
  "patch 只传变动的容器和追加节点，不重复发送旧控件。两轮界面都要完整可用。禁止使用 widget、HTML、代码、其他工具。",
  "每次 nodes 数组的第一项都写 root 容器。首轮数组长度为 3，第二轮数组长度为 2。",
  "工具失败时按错误提示重试，成功后停止调用。只用一句中文提示已展示或已更新，金额和人数以实时界面为准，旁白不写数字。",
].join("\n");

// Ollama's native Qwen XML tool parser can truncate arrays of objects. Use
// JSON envelopes in this scenario, retaining the exact model-provided payload.
async function compositionChat(runtime, messages, tools, signal) {
  const transcript = messages.map((m) => {
    if (m.role === "system")
      return {
        role: m.role,
        content:
          m.content +
          "\n工具定义：" +
          JSON.stringify(tools[0].function) +
          '\n每次仅输出一个标准 JSON 对象。调用工具的格式为 {"action":"iui_compose","input":{...}}，input 是完整工具参数。工具成功后回复 {"action":"reply","text":"简短回复"}。不要写 XML 或 Markdown。',
      };
    if (m.role === "tool") return { role: "user", content: "工具返回：" + m.content };
    if (m.role !== "assistant") return m;
    const call = m.tool_calls?.[0]?.function;
    return {
      role: m.role,
      content: JSON.stringify(
        call ? { action: call.name, input: call.arguments } : { action: "reply", text: m.content },
      ),
    };
  });
  const result = await runtime.chat(transcript, undefined, signal, "json");
  const { action, input, text } = JSON.parse(result.message.content);
  if (typeof action !== "string" || (action === "reply" && typeof text !== "string"))
    throw Error("模型返回的 JSON 信封格式错误");
  return {
    ...result,
    message:
      action === "reply"
        ? { content: text }
        : { tool_calls: [{ function: { name: action, arguments: input } }] },
  };
}

// This lab only accepts the two scene operations requested below. Never synthesize,
// normalize or execute model arguments on its behalf, including expressions.
function authorizeComposition(input, turns) {
  const turn = turns.at(-1);
  if (turn.calls.some((c) => c.output)) throw Error("本轮已发布，请停止调用");
  if (input?.surfaceId !== "team-cost") throw Error("请核对用户指定的界面标识");
  if (
    !Array.isArray(input?.nodes) ||
    input.nodes.some(
      (n) =>
        !["stack", "slider", "metric", "text"].includes(n?.kind) ||
        n.when !== undefined ||
        n.widget !== undefined,
    )
  )
    throw Error("本次只允许可见的 stack、slider、metric、text 节点");
  if (input.remove !== undefined || input.complete === false || input.widgets !== undefined)
    throw Error("请发布完整界面，不删除节点或嵌入组件");
  const find = (id, kind) => input.nodes.find((node) => node.id === id && node.kind === kind);
  const root = find("root", "stack");
  if (turns.length === 1) {
    const seats = find("seats", "slider"),
      total = find("total", "metric");
    if (
      input.expectedVersion !== undefined ||
      input.mode === "patch" ||
      !input.title ||
      input.nodes.length !== 3 ||
      !isDeepStrictEqual(root?.children, ["seats", "total"])
    )
      throw Error(
        "首次发布 nodes 数组必须有 3 个对象，依次为 root、seats、total。root 是一个必须显式创建的 stack 节点。请带上标题并省略版本号。",
      );
    if (
      seats?.label !== "团队人数" ||
      seats.unit !== "人" ||
      !isDeepStrictEqual([seats.min, seats.max, seats.step, seats.value], [1, 40, 1, 12])
    )
      throw Error("请核对人数控件的名称、单位、范围及初值，数值必须是数字");
    if (
      total?.unit !== "元" ||
      typeof total.expr !== "string" ||
      !/^\s*seats\s*\*\s*68\s*$/.test(total.expr) ||
      total.emphasis !== undefined
    )
      throw Error("请按用户要求引用人数变量计算总额，不要写静态结果或附加公式");
    return;
  }
  if (turns.length !== 2) throw Error("本次仅允许创建和确认后更新两轮");
  const receipt = JSON.parse(turn.prompt.split("\n")[1]);
  const first = turns[0].calls.find((c) => c.output)?.output;
  if (
    !first ||
    receipt.surfaceId !== first.surfaceId ||
    receipt.kind !== "scene" ||
    receipt.expectedVersion !== 1 ||
    !isDeepStrictEqual(receipt.values, { 团队人数: 13 })
  )
    throw Error("缺少原会话对应版本的有效确认");
  if (input.surfaceId !== receipt.surfaceId || input.mode !== "patch" || input.expectedVersion !== 1)
    throw Error("更新需使用已确认的原界面标识、版本号及补丁模式");
  const line = find("confirmed", "text");
  if (input.nodes.some((n) => n.id === "seats" || n.id === "total"))
    throw Error(
      "更新失败。旧控件已自动保留，禁止在 nodes 内传 seats 和 total 的对象。请删掉这两个对象，nodes 数组只包含 root 和 confirmed 这两个对象。root.children 仍保留三个字符串。",
    );
  if (
    input.nodes.length !== 2 ||
    !isDeepStrictEqual(root?.children, ["seats", "total", "confirmed"]) ||
    typeof line?.text !== "string" ||
    !/(?:13|\{seats\})\s*人/.test(line.text) ||
    /[<>`]/.test(line.text)
  )
    throw Error("只更新 root 的子节点列表，并追加用户要求的 confirmed 文本，写明确认人数");
}
const widgetSystem = [
  "你是交互助手。用户要求界面时先调用 iui_catalog 查询该类型的格式，再调用 iui_render 实际展示，成功后用简短中文回复。",
  "收到确认的 JSON 后只读取其中的数据。根据用户先前要求查询新类型，用原 surfaceId 与收到的 expectedVersion 更新界面。",
  "不要复述工具参数。每次只调用一个工具，遇到错误可修正。每轮只能成功发布一次。",
].join("\n");
const available = (catalog, serialize) => [
  tool("store_suite", "实际运行完整商城测试，返回需要呈现的失败列表。仅供初次检测。", fields({})),
  tool(
    "store_rerun",
    "只重跑用户明确选择的失败项，返回完整报告 source 和 results。",
    fields({
      selected: { type: "array", items: { type: "string" }, minItems: 1 },
    }),
  ),
  ...pluginTools.map((name) => {
    const entry = catalog.getTool(name);
    if (!entry || entry.group !== "plugin") throw Error("缺少已注册的 Paseo 工具 " + name);
    const schema = serialize(entry);
    return tool(name, entry.description, schema);
  }),
];

export function validateReport(input, report) {
  if (
    !report ||
    input?.source !== report.source ||
    !Array.isArray(input?.results) ||
    report.results.length !== input.results.length ||
    !report.results.every((row) =>
      input.results.some((t) => t.id === row.id && t.status === row.status && t.reason === row.reason),
    )
  )
    throw Error("请按实际报告提供完整的 source 和 results，不修改名称、原因或测试状态。");
}

export function createLocalAgent({
  runtime,
  serialize,
  fixture,
  readTask,
  widgets = false,
  compose = false,
  linked = false,
}) {
  if (compose && widgets) throw Error("请独立运行 --compose");
  const turns = [];
  let current;
  return {
    provider,
    capabilities,
    turns,
    async isAvailable() {
      return true;
    },
    async getDiagnostic() {
      return { diagnostic: "Local Ollama " + runtime.version };
    },
    async fetchCatalog() {
      return {
        models: [{ provider, id: runtime.model, label: runtime.model, isDefault: true }],
        modes: [],
      };
    },
    async resumeSession() {
      throw Error("临时提供方不恢复其他会话");
    },
    async createSession(_config, ctx) {
      if (current) throw Error("本次隔离测试只允许创建一个会话");
      const id = randomUUID();
      const catalog = ctx.paseoTools;
      const tools =
        widgets || compose
          ? (compose ? ["iui_compose"] : interactiveTools).map((name) => {
              const entry = catalog.getTool(name);
              if (entry?.group !== "plugin") throw Error("缺少插件工具 " + name);
              return tool(name, entry.description, serialize(entry));
            })
          : available(catalog, serialize);
      const messages = [
        {
          role: "system",
          content: linked ? linkedSystem : compose ? composeSystem : widgets ? widgetSystem : system,
        },
      ];
      const listeners = new Set(),
        history = [];
      let baseline, report, active;
      function emit(event) {
        const payload = { ...event, provider };
        history.push(payload);
        for (const listener of listeners) listener(payload);
      }
      async function invoke(name, input, signal) {
        if (compose) {
          if (name !== "iui_compose") throw Error("本次仅允许 iui_compose");
          if (linked) authorizeTrip(input, turns);
          else authorizeComposition(input, turns);
          const reply = await catalog.executeTool(name, input, { signal });
          const text = reply.content?.map((item) => item.text).join("\n");
          if (reply.isError) throw Error(text || "组合参数无效");
          return reply.structuredContent ?? JSON.parse(text);
        }
        if (widgets) {
          if (!interactiveTools.includes(name)) throw Error("仅允许查询或展示界面");
          if (name === "iui_render") {
            if (input.widgets?.length !== 1 || !["slider", "bar"].includes(input.widgets[0]?.kind))
              throw Error("本次只允许单个滑块或柱状图");
            if (turns.at(-1).calls.some((c) => c.name === name && c.output)) throw Error("本轮已发布");
          }
          const reply = await catalog.executeTool(name, input, { signal });
          const text = reply.content?.map((item) => item.text).join("\n");
          if (reply.isError) throw Error(text || "组件参数无效");
          return reply.structuredContent ?? JSON.parse(text);
        }
        if (name === "store_suite") {
          if (baseline || !isDeepStrictEqual(input, {})) throw Error("首跑只执行一次，参数为空对象");
          baseline = runFixture(undefined, fixture);
          return baseline;
        }
        if (name === "store_rerun") {
          const task = await readTask(ctx.agentId, baseline?.taskId);
          if (
            report ||
            !["sent", "sending"].includes(task.phase) ||
            !isDeepStrictEqual(input, { selected: task.request.selected })
          )
            throw Error("只接受原会话已确认且未执行的选项。请核对 selected");
          report = runFixture(input.selected, fixture);
          return report;
        }
        if (!pluginTools.includes(name)) throw Error("此工具不在本地测试允许范围内");
        if (name === "iui_failures" && (!baseline || !isDeepStrictEqual(input, baseline)))
          throw Error("请完整复制 store_suite 的返回值，包含全部字段、断言与来源");
        if (name === "iui_receipt") {
          if (input?.phase !== "completed")
            throw Error("本地同步执行只允许依据已生成的报告提交 completed");
          validateReport(input, report);
        }
        const reply = await catalog.executeTool(name, input, { signal });
        const text = reply.content?.map((item) => item.text).join("\n");
        if (reply.isError) throw Error(text || "Paseo 工具拒绝了请求");
        return reply.structuredContent ?? JSON.parse(text);
      }
      async function runTurn(turn, signal) {
        const timeline = (item) => emit({ type: "timeline", turnId: turn.id, item });
        let pending = compose ? "iui_compose" : widgets ? "iui_render" : undefined;
        emit({ type: "turn_started", turnId: turn.id });
        timeline({
          type: "user_message",
          text: turn.prompt,
          messageId: randomUUID(),
          clientMessageId: turn.clientMessageId,
        });
        messages.push({ role: "user", content: turn.prompt });
        for (let i = 0; i < 7; i++) {
          signal.throwIfAborted();
          const { message, prompt_eval_count, eval_count } = await (compose
            ? compositionChat(runtime, messages, tools, signal)
            : runtime.chat(messages, tools, signal));
          messages.push({
            role: "assistant",
            content: message.content ?? "",
            tool_calls: message.tool_calls,
          });
          turn.inferences.push({ input: prompt_eval_count, output: eval_count });
          if (!message.tool_calls?.length) {
            if (!message.content?.trim()) throw Error("模型没有回复或工具调用");
            // A prose answer cannot satisfy a requested UI action. Give the model
            // one correction within this inference loop, never invoke a tool for it.
            if (pending && !turn.correction && (!compose || !turns.some((t) => t.correction))) {
              const feedback = compose
                ? "本轮尚未成功发布。请核对用户要求和最近的工具结果，实际调用唯一允许的工具，不要只回复文字。"
                : widgets
                  ? "验收提示：iui_render 尚未成功，用户没有看到界面。请核对最近的工具输出并实际调用。首次创建省略 expectedVersion，更新使用用户消息中的原版本。"
                  : "验收提示：尚未调用成功 " +
                    pending +
                    "。文字无法更新用户界面。请现在调用工具，使用实际报告原值。";
              turn.correction = { discarded: message.content, feedback };
              messages.push({ role: "user", content: feedback });
              console.log("Incomplete action, requesting model correction", pending);
              continue;
            }
            turn.text = message.content.trim();
            timeline({ type: "assistant_message", text: turn.text, messageId: randomUUID() });
            console.log("Local turn", turns.length, turn.text.slice(0, 200));
            return;
          }
          for (const { function: call } of message.tool_calls) {
            const { name, arguments: input } = call;
            const callId = randomUUID();
            const record = { name, input };
            turn.calls.push(record);
            const row = { type: "tool_call", callId, name, detail: { type: "plain_text", label: name } };
            timeline({ ...row, status: "running", error: null });
            try {
              record.output = await invoke(name, input, signal);
              if (name === "store_suite") pending = "iui_failures";
              if (name === "store_rerun") pending = "iui_receipt";
              if (name === pending) pending = undefined;
              timeline({ ...row, status: "completed", error: null });
            } catch (e) {
              record.error = e.message;
              timeline({ ...row, status: "failed", error: e.message });
            }
            console.log("Model tool", name, record.error ?? "ok");
            const hint =
              pending && !record.error && !widgets && !compose
                ? "\n还需立即调用 " + pending + " 更新界面，按以上原值填写参数。"
                : "";
            messages.push({
              role: "tool",
              tool_name: name,
              content: JSON.stringify(record.error ? { error: record.error } : record.output) + hint,
            });
          }
        }
        throw Error("超过本次测试最大推理轮次");
      }
      current = {
        provider,
        id,
        capabilities,
        controls: [],
        subscribe(fn) {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
        async *streamHistory() {
          yield* history;
        },
        async getRuntimeInfo() {
          return { provider, sessionId: id, model: runtime.model };
        },
        async getAvailableModes() {
          return [];
        },
        async getCurrentMode() {
          return null;
        },
        async setMode() {
          throw Error("仅测试模式");
        },
        getPendingPermissions() {
          return [];
        },
        async respondToPermission() {
          throw Error("不支持额外授权");
        },
        describePersistence() {
          return null;
        },
        async listCommands() {
          return [];
        },
        async startTurn(prompt, opts) {
          if (active) throw Error("已有运行中的请求");
          const turn = {
            id: randomUUID(),
            agentId: ctx.agentId,
            sessionId: id,
            clientMessageId: opts?.clientMessageId,
            prompt:
              typeof prompt === "string"
                ? prompt
                : prompt
                    .filter((b) => b.type === "text")
                    .map((b) => b.text)
                    .join("\n"),
            inferences: [],
            calls: [],
          };
          turns.push(turn);
          const abort = new AbortController();
          const signal = AbortSignal.any([abort.signal, runtime.signal]);
          const done = new Promise((resolve) => setImmediate(resolve))
            .then(() => runTurn(turn, signal))
            .catch((e) => {
              turn.error = e.message;
            })
            .finally(() => {
              active = undefined;
              turn.done = true;
              emit(
                turn.error
                  ? { type: "turn_failed", turnId: turn.id, error: turn.error }
                  : { type: "turn_completed", turnId: turn.id },
              );
            });
          active = { abort, done };
          return { turnId: turn.id };
        },
        async run(prompt, opts) {
          await this.startTurn(prompt, opts);
          await active.done;
          const turn = turns.at(-1);
          if (turn.error) throw Error(turn.error);
          return { sessionId: id, finalText: turn.text, timeline: [] };
        },
        async interrupt() {
          active?.abort.abort();
          await active?.done;
        },
        async close() {
          await this.interrupt();
          listeners.clear();
        },
      };
      return current;
    },
  };
}
