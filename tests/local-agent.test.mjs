import assert from "node:assert/strict";
import test from "node:test";
import { createLocalAgent, validateReport } from "../tools/local-agent.mjs";

test("回执只能逐项复述已运行的报告，拒绝伪造来源、缺项、重复或篡改", () => {
  const a = { id: "a", status: "failed", reason: "仍失败" };
  const b = { id: "b", status: "passed", reason: "成功" };
  const report = { source: "actual.tap", results: [a, b] };
  assert.doesNotThrow(() => validateReport({ ...report, results: [b, a] }, report));
  assert.throws(() => validateReport(report, undefined));
  for (const input of [
    { ...report, source: "other.tap" },
    { ...report, results: [a] },
    { ...report, results: [a, a] },
    { ...report, results: [a, b, b] },
    { ...report, results: [{ ...a, status: "passed" }, b] },
    { ...report, results: [a, { ...b, reason: "其他结果" }] },
  ])
    assert.throws(() => validateReport(input, report));
});

function harness(messages) {
  const calls = [];
  const runtime = {
    signal: new AbortController().signal,
    async chat() {
      const message = messages.shift();
      if (!message) throw Error("模型未请求下一轮");
      return { message };
    },
  };
  const client = createLocalAgent({
    runtime,
    serialize: () => ({}),
    readTask: async () => ({ phase: "ready", request: null }),
  });
  const paseoTools = {
    getTool: () => ({ group: "plugin" }),
    executeTool: async (name, input) => {
      calls.push({ name, input });
      return { structuredContent: {} };
    },
  };
  return { client, calls, ctx: { agentId: "isolated", paseoTools } };
}

test("只回复文字时，测试适配器不会自行创建卡片或构造工具请求", async () => {
  const { client, calls, ctx } = harness([{ content: "普通回答" }]);
  const session = await client.createSession({}, ctx);
  assert.equal((await session.run("普通问题")).finalText, "普通回答");
  assert.equal(client.turns[0].calls.length, 0);
  assert.deepEqual(calls, []);
  await assert.rejects(client.createSession({}, ctx), /一个会话/);
});

test("未经确认、没有执行证据和调用未知工具时均不允许写回", async () => {
  const requests = [
    ["store_rerun", { selected: ["login.a"] }],
    ["iui_failures", {}],
    ["iui_receipt", { phase: "completed", source: "invented.tap", results: [] }],
    ["unknown", {}],
  ];
  const { client, calls, ctx } = harness([
    { tool_calls: requests.map(([name, input]) => ({ function: { name, arguments: input } })) },
    { content: "无法执行" },
  ]);
  const session = await client.createSession({}, ctx);
  await session.run("测试");
  assert.equal(client.turns[0].calls.filter((c) => c.error).length, requests.length);
  assert.deepEqual(calls, []);
});

test("联动实测适配器仅转交原始工具参数，拦截错误标识，不能自行修复或重复发布", async () => {
  const root = { id: "root", kind: "stack", children: ["nights", "checkin", "plan"] };
  const start = {
    surfaceId: "stay-date",
    title: "京都住宿",
    nodes: [
      root,
      {
        id: "nights",
        kind: "metric",
        label: "住宿",
        expr: "daysBetween(checkin,'2027-04-03')",
        unit: "晚",
      },
      {
        id: "checkin",
        kind: "date",
        label: "入住日期",
        value: "2027-03-29",
        min: "2027-03-26",
        max: "2027-04-01",
      },
      {
        id: "plan",
        kind: "schedule",
        label: "行程",
        rows: [{ label: "住宿", start: "checkin", end: "2027-04-03" }],
      },
    ],
  };
  const patch = {
    surfaceId: "stay-date",
    mode: "patch",
    expectedVersion: 1,
    nodes: [
      { ...root, children: [...root.children, "confirmed"] },
      { id: "confirmed", kind: "text", text: "确认 {checkin}" },
    ],
  };
  const messages = [
    { action: "iui_compose", input: { ...start, surfaceId: "wrong" } },
    { action: "iui_compose", input: start },
    { action: "reply", text: "已展示" },
    { action: "iui_compose", input: patch },
    { action: "iui_compose", input: patch },
    { action: "reply", text: "已更新" },
  ];
  const calls = [];
  const client = createLocalAgent({
    runtime: {
      signal: new AbortController().signal,
      async chat(_history, _tools, _signal, format) {
        assert.equal(format, "json");
        return { message: { content: JSON.stringify(messages.shift()) } };
      },
    },
    serialize: () => ({}),
    compose: true,
    linked: true,
  });
  const paseoTools = {
    getTool: () => ({ group: "plugin", description: "行程" }),
    executeTool: async (name, input) => {
      calls.push({ name, input });
      return { structuredContent: { version: calls.length, surfaceId: "stay-date", complete: true } };
    },
  };
  const session = await client.createSession({}, { agentId: "isolated", paseoTools });
  try {
    await session.run("试算");
    await session.run("确认");
    assert.deepEqual(calls, [
      { name: "iui_compose", input: start },
      { name: "iui_compose", input: patch },
    ]);
    assert.match(client.turns[0].calls[0].error, /surfaceId/);
    assert.match(client.turns[1].calls[1].error, /本轮已经发布/);
  } finally {
    await session.close();
  }
});
