import assert from "node:assert/strict";
import test from "node:test";
import type { PaseoApi } from "@getpaseo/client";
import { Surfaces } from "../server/surfaces";
import { compareLines } from "../shared/developer";
import { ENABLED } from "../shared/task";
import {
  PREFIX,
  SURFACE,
  answerSchema,
  catalog,
  catalogInput,
  examples,
  kinds,
  names,
  renderInput,
  surfaceSchema,
  widgets,
  type Answer,
  type Widget,
} from "../shared/surfaces";

const scope = { agentId: "agent-A", workspaceId: "workspace-A", taskId: "work-7" };
const key = PREFIX + scope.taskId;
const sample = (kind: Widget["kind"]) => examples.find((w) => w.kind === kind)!;
const input = renderInput.parse({ surfaceId: scope.taskId, widgets: [sample("form"), sample("app")] });
const answer: Answer = {
  ...scope,
  index: 0,
  requestId: "request-01",
  version: 1,
  values: { 称呼: "林雪", 常用设备: "Mac", 方便参加的日期: "2027-01-12", 对现有体验的满意度: 4 },
};

function local(timeout = 1000) {
  const state = {
    metadata: { [ENABLED]: true, other: "保留" } as Record<string, unknown>,
    archivedAt: null as string | null,
    rows: [] as unknown[],
    messages: [] as {
      agent: string;
      text: string;
      options: { messageId: string; activeTurnBehavior: string };
    }[],
    failAppend: false,
    failWrite: false,
    send: async (): Promise<void> => {},
  };
  const api = {
    agents: {
      ref: (agent: string) => ({
        async refresh() {
          return {
            agent: {
              id: agent,
              workspaceId: scope.workspaceId,
              archivedAt: state.archivedAt,
              metadata: structuredClone(state.metadata),
            },
          };
        },
        async setMetadata(patch: Record<string, unknown>) {
          if (state.failWrite) throw Error("元数据不可写");
          for (const [k, v] of Object.entries(patch)) {
            if (v === null) delete state.metadata[k];
            else state.metadata[k] = structuredClone(v);
          }
        },
        timeline: {
          async append(row: unknown) {
            if (state.failAppend) throw Error("时间线写入失败");
            state.rows.push(row);
          },
        },
        async send(text: string, options: { messageId: string; activeTurnBehavior: string }) {
          state.messages.push({ agent, text, options });
          await state.send();
        },
      }),
    },
  } as unknown as PaseoApi;
  const service = new Surfaces(timeout);
  const render = (expectedVersion?: number) => service.render(api, scope, { ...input, expectedVersion });
  const submit = (patch: Partial<Answer> = {}) => service.answer(api, { ...answer, ...patch });
  return { api, service, state, render, submit };
}

test("目录、声明、示例和 29 个按需返回的 JSON Schema 一一对应", () => {
  assert.equal(kinds.length, 29);
  assert.deepEqual(catalog().kinds, names);
  assert.equal(examples.length, kinds.length);
  assert.equal(widgets.options.length, kinds.length);
  assert.equal(catalogInput.safeParse({ kind: "unknown" }).success, false);
  for (const kind of kinds) {
    const entry = catalog(kind);
    assert.equal(entry.label, names[kind]);
    assert.equal(entry.schema?.type, "object");
    assert.equal(widgets.parse(entry.example).kind, kind);
    assert.equal(widgets.parse(sample(kind)).kind, kind);
    assert.equal(widgets.safeParse({ ...sample(kind), unexpected: true }).success, false);
  }
});

test("29 种组件分批写回同一个界面，只追加一条时间线记录", async () => {
  const { api, service, state } = local();
  for (let start = 0; start < examples.length; start += 6) {
    const group = examples.slice(start, start + 6);
    const version = start / 6;
    const result = await service.render(
      api,
      scope,
      renderInput.parse({
        surfaceId: scope.taskId,
        expectedVersion: version || undefined,
        widgets: group,
      }),
    );
    assert.equal(result.version, version + 1);
    assert.deepEqual(
      result.widgets,
      group.map((w) => widgets.parse(w)),
    );
    assert.deepEqual(surfaceSchema.parse(state.metadata[key]), result);
  }
  assert.deepEqual(state.rows, [
    { type: "plugin", id: "iui-surface-" + scope.taskId, kind: SURFACE, version: 1, data: scope },
  ]);
  assert.equal(state.metadata.other, "保留");
});

test("拒绝错误标识、超量、残缺组件与不存在的初始版本，追加失败回滚", async () => {
  const { api, service, state, render } = local();
  for (const bad of [
    { ...input, surfaceId: "different" },
    { ...input, widgets: [] },
    { ...input, widgets: Array(7).fill(input.widgets[0]) },
    { ...input, widgets: [{ kind: "line" as const, title: "缺少数据" }] },
  ])
    await assert.rejects(service.render(api, scope, bad));
  await assert.rejects(render(1), /首次创建.*expectedVersion/);
  state.failAppend = true;
  await assert.rejects(render(), /时间线/);
  assert.equal(state.metadata[key], undefined);
  state.failAppend = false;
  assert.equal((await render()).version, 1);
  assert.equal(state.rows.length, 1);
});

test("禁用、归档、会话和工作区不符时禁止写入与发送", async () => {
  const { state, render, submit } = local();
  const before = await render();
  await assert.rejects(submit({ workspaceId: "other" }));
  await assert.rejects(submit({ agentId: "other" }));
  await assert.rejects(submit({ taskId: "other" }));
  state.archivedAt = "2027-01-01";
  await assert.rejects(submit());
  state.archivedAt = null;
  state.metadata[ENABLED] = false;
  await assert.rejects(render(1));
  await assert.rejects(submit());
  state.metadata[ENABLED] = true;
  state.failWrite = true;
  await assert.rejects(submit(), /不可写/);
  assert.equal(state.messages.length, 0);
  assert.deepEqual(state.metadata[key], before);
});

test("禁止沙箱应用回传，拒绝非法索引、字段、过期版本和伪造的表单输入", async () => {
  const { state, render, submit } = local();
  const before = await render();
  for (const index of [-1, 1, 2, 6]) await assert.rejects(submit({ index }));
  await assert.rejects(submit({ version: 2 }));
  const invalid: Answer["values"][] = [
    { 称呼: " " },
    { 常用设备: "未知" },
    { 方便参加的日期: "2027-02-29" },
    { 对现有体验的满意度: 6 },
    { 其他: "字段" },
  ];
  for (const patch of invalid) {
    await assert.rejects(submit({ values: { ...answer.values, ...patch } }));
  }
  assert.equal(state.messages.length, 0);
  assert.deepEqual(state.metadata[key], before);
});

test("回传只接受有限长度的基础值和字符串列表，过滤保留键", () => {
  for (const k of ["__invalid", "__proto__", "constructor", "toString", "", "x".repeat(97)]) {
    assert.equal(answerSchema.safeParse({ ...answer, values: { [k]: "非法" } }).success, false, k);
  }
  for (const values of [
    {},
    { x: { unsafe: true } },
    { x: [1] },
    { x: Infinity },
    { x: "a".repeat(4001) },
    { x: Array(257).fill("a") },
    { x: Array(65).fill("a".repeat(200)) },
  ]) {
    assert.equal(answerSchema.safeParse({ ...answer, values }).success, false);
  }
  const values = { 文本: "保留\n换行", 数量: 0, 启用: false, 选择: ["乙", "甲"] };
  assert.deepEqual(answerSchema.parse({ ...answer, values }).values, values);
});

test("重复点击及重启后重放只排队一次，消息原样保留界面版本、选项和目标会话", async () => {
  const { api, state, submit, render } = local();
  await render();
  await Promise.all([submit(), submit(), submit()]);
  const sent = await new Surfaces().answer(api, answer);
  assert.equal(sent.delivery?.phase, "sent");
  await assert.rejects(submit({ requestId: "other" }), /提交/);
  await assert.rejects(submit({ values: { ...answer.values, 称呼: "王同学" } }), /提交/);
  assert.equal(state.messages.length, 1);
  const message = state.messages[0]!;
  assert.equal(message.agent, scope.agentId);
  assert.equal(message.options.activeTurnBehavior, "queue");
  assert.ok(message.options.messageId);
  assert.deepEqual(JSON.parse(message.text.split("\n")[1]!), {
    surfaceId: scope.taskId,
    expectedVersion: 1,
    index: 0,
    requestId: answer.requestId,
    kind: "form",
    title: sample("form").title,
    values: answer.values,
  });
  const next = await render(1);
  assert.equal(next.delivery, null);
  await assert.rejects(submit());
  assert.equal((await submit({ version: 2 })).delivery?.phase, "sent");
  assert.notEqual(state.messages[0]?.options.messageId, state.messages[1]?.options.messageId);
});

test("同请求的表单字段顺序不同仍视为等值重放", async () => {
  const { render, submit, state } = local();
  await render();
  const sent = await submit();
  const values = Object.fromEntries(Object.entries(answer.values).reverse());
  assert.deepEqual(await submit({ values }), sent);
  assert.equal(state.messages.length, 1);
});

test("同版同时更新只能成功一次，旧回执不能覆盖新版本", async () => {
  const { state, render, submit } = local();
  await render();
  await assert.rejects(render(), /版本/);
  let successes = 0;
  state.send = async () => {
    const races = await Promise.allSettled([render(1), render(1)]);
    successes = races.filter((x) => x.status === "fulfilled").length;
  };
  const result = await submit();
  assert.equal(successes, 1);
  assert.equal(result.version, 2);
  assert.equal(result.delivery, null);
  assert.deepEqual(state.metadata[key], result);
  assert.equal(state.rows.length, 1);
});

test("发送超时只记送达待核实，重放不自动重发", async () => {
  const { api, state, render, submit } = local(15);
  await render();
  state.send = () => new Promise<void>(() => {});
  const first = await submit();
  assert.equal(first.delivery?.phase, "uncertain");
  assert.deepEqual(await new Surfaces().answer(api, answer), first);
  assert.equal(state.messages.length, 1);
});

test("代码差异按原行号记录替换、插入和删除，拒绝越界行数及冲突路径", () => {
  assert.deepEqual(compareLines("a\r\nb\r\nc", "a\nx\nc"), [
    { op: " ", left: 1, right: 1, text: "a" },
    { op: "-", left: 2, right: null, text: "b" },
    { op: "+", left: null, right: 2, text: "x" },
    { op: " ", left: 3, right: 3, text: "c" },
  ]);
  assert.deepEqual(compareLines("", "新增"), [{ op: "+", left: null, right: 1, text: "新增" }]);
  assert.throws(() => compareLines("x\n".repeat(260), ""));
  assert.equal(widgets.safeParse({ ...sample("diff"), path: "../file" }).success, false);
  assert.equal(
    widgets.safeParse({ ...sample("tree"), files: [{ path: "src" }, { path: "src/a.ts" }] }).success,
    false,
  );
});

test("图文、地点与代码只能从已展示的内容中选择，拒绝越界或额外字段", async () => {
  const { validateAnswer } = await import("../shared/answers");
  const choices: [Widget["kind"], Answer["values"], Answer["values"]][] = [
    ["tree", { 文件: "src/index.ts" }, { 文件: "../私人文件" }],
    ["diff", { 关注行: ["新版 1 行"] }, { 关注行: ["新版 900 行"] }],
    ["logs", { 日志行: 1 }, { 日志行: 0 }],
    ["route", { 当前站点: "京都" }, { 当前站点: "巴黎" }],
    ["map", { 放大倍率: 4 }, { 放大倍率: 5 }],
    ["article", { 全文: true }, { 全文: "执行此文本" }],
    ["compare", { 对比方式: "并排", 分割位置: 55 }, { 分割位置: 123 }],
  ];
  for (const [kind, allowed, denied] of choices) {
    assert.doesNotThrow(() => validateAnswer(sample(kind), allowed));
    assert.throws(() => validateAnswer(sample(kind), denied));
    assert.throws(() => validateAnswer(sample(kind), { ...allowed, 额外: "值" }));
  }
});

test("同时组合的组件只提交当前页，不可把另一栏的内容带入", async () => {
  const { api, service, state, submit } = local();
  await service.render(
    api,
    scope,
    renderInput.parse({ surfaceId: scope.taskId, widgets: [sample("tree"), sample("logs")] }),
  );
  await assert.rejects(submit({ index: 1, values: { 文件: "src/index.ts", 日志行: 1 } }));
  assert.equal(state.messages.length, 0);
  const updated = await submit({ index: 1, values: { 日志行: 1 } });
  assert.equal(updated.delivery?.index, 1);
  assert.equal(state.messages.length, 1);
  const data = JSON.parse(state.messages[0]!.text.split("\n")[1]!);
  assert.equal(data.kind, "logs");
  assert.deepEqual(data.values, { 日志行: 1 });
  await assert.rejects(submit({ index: 0, values: { 文件: "src/index.ts" } }), /已提交/);
  assert.equal(state.messages.length, 1);
});

test("只读栏拒绝空答复与伪造提交，邻近的表单仍能在原会话提交", async () => {
  for (const kind of ["card", "list", "table", "comparison", "flow", "snippet", "file"] as const) {
    const { api, service, state, submit } = local();
    await service.render(
      api,
      scope,
      renderInput.parse({ surfaceId: scope.taskId, widgets: [sample(kind), sample("form")] }),
    );
    const before = structuredClone(state.metadata[key]);
    await assert.rejects(submit({ values: {} }));
    await assert.rejects(submit(), /只读/);
    assert.deepEqual(state.metadata[key], before);
    assert.equal(state.messages.length, 0);
    const result = await submit({ index: 1 });
    assert.equal(result.delivery?.phase, "sent");
    assert.equal(result.delivery?.index, 1);
    assert.equal(state.messages.length, 1);
    assert.equal(JSON.parse(state.messages[0]!.text.split("\n")[1]!).kind, "form");
  }
});
