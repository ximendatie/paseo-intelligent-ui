import assert from "node:assert/strict";
import test from "node:test";
import type {
  AgentToolContext,
  AgentToolDefinition,
  PluginHookRequests,
  PluginServerContext,
} from "@getpaseo/plugin/server";
import { z } from "zod";
import contribute from "../index.server";
import { planOpen } from "../server/activation";
import {
  MODE,
  defaults,
  modePatch,
  modes,
  preferences,
  resolveMode,
  sessionMode,
  settingsSchema,
  stateRpc,
  type OpenState,
} from "../shared/preferences";
import { ENABLED } from "../shared/task";

const scope = { workspaceId: "work", agentId: "agent" };
const names = ["iui_failures", "iui_receipt", "iui_catalog", "iui_render", "iui_compose"];
const tool = (name: string): AgentToolDefinition => ({
  name,
  input: z.unknown(),
  description: name,
  execute: () => ({}),
});
const candidates = names.map(tool);
type Open = PluginHookRequests["agent.open.before"];
const capabilities = { tools: true, disabledTools: [], appendSystemPrompt: true, mcpServers: false };
function request(patch: Partial<Open> = {}): Open {
  return {
    ...scope,
    provider: "codex",
    cwd: "/work",
    reason: "resume",
    purpose: "interactive",
    title: null,
    background: false,
    labels: {},
    metadata: {},
    capabilities,
    appendSystemPrompt: ["保留宿主提示"],
    tools: [],
    env: {},
    mcpServers: {},
    ...patch,
  };
}

test("四档偏好按会话、工作区、宿主继承，回到默认时同时清除两个会话字段", () => {
  assert.deepEqual(defaults, { mode: "smart", workspaces: {}, legacy: true });
  assert.equal(resolveMode({}, "work"), "smart");
  assert.deepEqual(modePatch("inherit"), { [MODE]: null, [ENABLED]: null });
  for (const mode of modes) {
    const prefs = settingsSchema.parse({ mode, workspaces: { work: "quiet" }, legacy: false });
    assert.equal(resolveMode({}, "elsewhere", prefs), mode);
    assert.equal(resolveMode(modePatch("inherit"), "work", prefs), "quiet");
    assert.equal(resolveMode({}, "work", { ...prefs, workspaces: { work: mode } }), mode);
    assert.deepEqual(modePatch(mode), { [MODE]: mode, [ENABLED]: mode !== "text" });
    assert.equal(resolveMode(modePatch(mode), "work", prefs), mode);
    assert.equal(resolveMode(modePatch(mode), "", prefs), "text");
  }
});

test("v0.1 删除标记与未配置无法区分，都继承默认；显式关闭压过旧的模式", () => {
  const prefs = settingsSchema.parse({ mode: "rich", workspaces: { work: "text" } });
  assert.equal(sessionMode({}), undefined);
  assert.equal(resolveMode({}, "work", prefs), "text");
  assert.equal(resolveMode({}, "other", prefs), "rich");
  assert.equal(resolveMode({ [ENABLED]: true }, "work", prefs), "smart");
  assert.equal(sessionMode({ [ENABLED]: true, [MODE]: "quiet" }), "quiet");
  assert.equal(sessionMode({ [ENABLED]: false, [MODE]: "rich" }), "text");
  assert.equal(sessionMode({ [MODE]: "unknown" }), "text");
  assert.equal(sessionMode({ [ENABLED]: "false" }), "text");
});

test("工作区偏好和状态查询拒绝空键、原型属性、非法模式及多余查询字段", () => {
  for (const key of [" ", "constructor", "toString", "x".repeat(257)]) {
    assert.ok(!settingsSchema.safeParse({ workspaces: { [key]: "smart" } }).success);
    assert.ok(!stateRpc.input.safeParse({ ...scope, workspaceId: key }).success);
  }
  assert.equal(resolveMode({}, "constructor"), "smart");
  assert.ok(!settingsSchema.safeParse({ workspaces: { work: "unknown" } }).success);
  assert.ok(!stateRpc.input.safeParse({ ...scope, mode: "rich" }).success);
});

test("打开时保留原有提示和工具，各档提示均覆盖旧 GenUI 要求且不带示例围栏", () => {
  const original = request({ tools: [tool("host")] });
  const prompts = new Set<string>();
  for (const mode of modes) {
    const plan = planOpen(original, mode, candidates)!;
    const enabled = mode === "text" ? [] : names;
    assert.deepEqual(plan.state, { mode, tools: enabled, guided: true, capable: true });
    assert.deepEqual(
      plan.update?.tools.map((t) => t.name),
      ["host", ...enabled],
    );
    const lines = plan.update!.appendSystemPrompt!;
    assert.deepEqual(lines.slice(0, -1), ["保留宿主提示"]);
    const prompt = lines.at(-1)!;
    assert.match(prompt, /GenUI.*过期/);
    assert.match(prompt, /不要.*ui.*app.*源码/);
    assert.doesNotMatch(prompt, /\x60{3}|(?:Card|Snippet|Load)\s*\(/);
    if (mode === "text") assert.doesNotMatch(prompt, /iui_/);
    prompts.add(prompt);
  }
  assert.equal(prompts.size, modes.length);
  assert.deepEqual(original.appendSystemPrompt, ["保留宿主提示"]);
  assert.deepEqual(
    original.tools.map((t) => t.name),
    ["host"],
  );
});

test("宿主禁用与同名冲突都只保留可用工具，回执缺失时不提供重跑选择", () => {
  for (const blocked of names) {
    for (const collision of [false, true]) {
      const original = request(
        collision
          ? { tools: [tool(blocked)] }
          : { capabilities: { ...capabilities, disabledTools: [blocked] } },
      );
      const { state, update } = planOpen(original, "smart", candidates)!;
      const expected = names.filter(
        (name) => name !== blocked && !(blocked === "iui_receipt" && name === "iui_failures"),
      );
      assert.deepEqual(state.tools, expected);
      assert.deepEqual(update?.tools, [
        ...original.tools,
        ...candidates.filter((t) => expected.includes(t.name)),
      ]);
      const prompt = update!.appendSystemPrompt!.at(-1)!;
      for (const name of names) assert.equal(prompt.includes(name), expected.includes(name), name);
    }
  }
});

test("提供工具和追加提示是两项独立能力；两者都缺失时不改请求", () => {
  for (const tools of [false, true])
    for (const appendSystemPrompt of [false, true]) {
      const original = request({ capabilities: { ...capabilities, tools, appendSystemPrompt } });
      const { state, update } = planOpen(original, "rich", candidates)!;
      assert.deepEqual(state, {
        mode: "rich",
        tools: tools ? names : [],
        guided: appendSystemPrompt,
        capable: tools,
      });
      assert.equal(!!update, tools || appendSystemPrompt);
      if (!update) continue;
      assert.deepEqual(update.tools, tools ? candidates : []);
      if (!appendSystemPrompt) assert.deepEqual(update.appendSystemPrompt, original.appendSystemPrompt);
      if (!tools) assert.doesNotMatch(update.appendSystemPrompt!.at(-1)!, /iui_/);
    }
});

// Use the plugin entry point and real tools. Only the host boundary is in memory.
function bootstrap() {
  const config = { status: "ready" as "ready" | "invalid" | "unreachable", values: defaults, reads: 0 };
  const agent = {
    id: scope.agentId,
    workspaceId: scope.workspaceId,
    metadata: {} as Open["metadata"],
    archivedAt: null as string | null,
  };
  const writes: string[] = [];
  const ref = {
    refresh: async () => ({ agent }),
    setMetadata: async () => writes.push("metadata"),
    timeline: { append: async () => writes.push("timeline") },
  };
  const context = { agent, paseo: { agents: { ref: () => ref } } } as unknown as AgentToolContext;
  let hook!: (args: { request: Open }) => Promise<Open | undefined>;
  let query!: (args: typeof scope, ctx: AgentToolContext) => Promise<OpenState | null>;
  contribute({
    registerSettings(def: unknown) {
      assert.equal(def, preferences);
      assert.equal(preferences.scope, "host");
      return {
        async read() {
          config.reads++;
          if (config.status === "unreachable") throw Error("settings offline");
          return config.status === "ready"
            ? { status: "ready", values: config.values, revision: "1" }
            : { status: "invalid", error: "bad settings", revision: "2" };
        },
      };
    },
    handle(contract: unknown, handler: typeof query) {
      if (contract === stateRpc) query = handler;
    },
    addHook(name: string, handler: typeof hook) {
      assert.equal(name, "agent.open.before");
      hook = handler;
      return () => {};
    },
  } as unknown as PluginServerContext);
  return {
    config,
    agent,
    context,
    writes,
    open: (input = request({ metadata: agent.metadata })) => hook({ request: input }),
    state: async (input = scope) => stateRpc.output.parse(await query(input, context)),
  };
}

test("后台、历史导入和无工作区请求跳过设置读取，不留下打开记录", async () => {
  const host = bootstrap();
  for (const input of [
    request({ background: true }),
    request({ purpose: "history", reason: "import" }),
    request({ workspaceId: null }),
  ]) {
    assert.equal(planOpen(input, "rich", candidates), undefined);
    assert.equal(await host.open(input), undefined);
  }
  assert.equal(host.config.reads, 0);
  assert.equal(await host.state(), null);
});

test("真实入口注册宿主设置和状态查询，仅对原会话返回最近一次提供的工具", async () => {
  const host = bootstrap();
  host.config.values = settingsSchema.parse({ mode: "rich", workspaces: { work: "quiet" } });
  assert.equal(await host.state(), null);
  assert.deepEqual(
    (await host.open())?.tools.map((t) => t.name),
    names,
  );
  assert.deepEqual(await host.state(), { mode: "quiet", tools: names, guided: true, capable: true });
  host.agent.metadata = modePatch("text");
  assert.equal((await host.state())?.mode, "quiet");
  assert.deepEqual((await host.open())?.tools, []);
  assert.deepEqual(await host.state(), { mode: "text", tools: [], guided: true, capable: true });
  host.agent.id = "other";
  assert.equal(await host.state(), null);
  host.agent.id = scope.agentId;
  host.agent.workspaceId = "other";
  assert.equal(await host.state(), null);
  assert.equal(await host.state({ ...scope, workspaceId: "other" }), null);
  host.agent.workspaceId = scope.workspaceId;
  host.agent.archivedAt = "2026-12-01";
  assert.equal(await host.state(), null);
});

test("设置损坏或不可读时即使显式启用也回退文字，已下发的工具写入前重新检查", async () => {
  const host = bootstrap();
  host.agent.metadata = modePatch("rich");
  const { tools } = (await host.open())!;
  const invoke = async (name: string, input: unknown) => {
    const selected = tools.find((t) => t.name === name)!;
    return selected.execute(selected.input.parse(input), host.context);
  };
  const render = () =>
    invoke("iui_render", {
      surfaceId: "sales",
      widgets: [
        { kind: "bar", title: "销量", labels: ["甲", "乙"], series: [{ name: "数量", values: [2, 5] }] },
      ],
    });
  const failures = () =>
    invoke("iui_failures", {
      taskId: "retry",
      title: "重跑",
      total: 2,
      source: "report.tap",
      failures: [{ id: "login", name: "登录", group: "访问", reason: "超时" }],
    });
  for (const status of ["invalid", "unreachable"] as const) {
    host.config.status = status;
    assert.deepEqual((await host.open())?.tools, []);
    assert.equal((await host.state())?.mode, "text");
    assert.equal((await render()).isError, true);
    assert.equal((await failures()).isError, true);
  }
  host.config.status = "ready";
  host.config.values = settingsSchema.parse({ mode: "text" });
  host.agent.metadata = {};
  assert.equal((await render()).isError, true);
  assert.equal((await failures()).isError, true);
  assert.deepEqual(host.writes, []);
  host.config.values = defaults;
  assert.ok(!(await render()).isError);
  assert.ok(!(await failures()).isError);
  assert.deepEqual(host.writes, ["metadata", "timeline", "metadata", "timeline"]);
});

test("工具说明不要求调用已禁用或冲突的辅助工具", async () => {
  const host = bootstrap();
  const update = await host.open(
    request({ capabilities: { ...capabilities, disabledTools: ["iui_catalog", "iui_receipt"] } }),
  );
  assert.deepEqual(
    update?.tools.map((t) => t.name),
    ["iui_render", "iui_compose"],
  );
  for (const tool of update!.tools)
    assert.doesNotMatch(tool.description ?? "", /iui_(catalog|failures|receipt)/);
});
