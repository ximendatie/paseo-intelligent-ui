import assert from "node:assert/strict";
import test from "node:test";
import type { PaseoApi } from "@getpaseo/client";
import { Surfaces } from "../server/surfaces";
import {
  assemble,
  byId,
  composeInput,
  compute,
  describe,
  reconcile,
  sceneCatalog,
  sceneSchema,
  validateSceneAnswer,
  type Compose,
  type Scene,
} from "../shared/scene";
import { PREFIX, SURFACE, examples, surfaceSchema, type Answer } from "../shared/surfaces";
import { ENABLED } from "../shared/task";

const scope = { agentId: "agent-team", workspaceId: "project-one", taskId: "cost-01" };
const root = { id: "root", kind: "stack", children: ["controls", "total", "tip", "plot", "raise"] };
const controls = { id: "controls", kind: "row", children: ["seats", "plan", "annual"] };
const seats = {
  id: "seats",
  kind: "slider",
  label: "人数",
  min: 1,
  max: 4,
  step: 1,
  value: 2,
  unit: "人",
};
const plan = { id: "plan", kind: "choice", label: "版本", options: ["标准", "专业"], value: "标准" };
const annual = { id: "annual", kind: "toggle", label: "年付", value: false };
const total = {
  id: "total",
  kind: "metric",
  label: "合计",
  expr: "round(seats * rate, 2)",
  emphasis: "total >= 500",
};
const tip = {
  id: "tip",
  kind: "text",
  text: "{plan}版 · {seats} 人 · 年付{annual} · 共 {total} 元",
  when: "annual",
};
const plot = {
  id: "plot",
  kind: "line",
  labels: ["1人", "2人", "3人", "4人"],
  cursor: "seats",
  series: [{ name: "总价", values: ["rate", "2 * rate", "3 * rate", "4 * rate"] }],
};
const rate = { id: "rate", kind: "let", expr: "round(unitPrice * (annual ? 12 * .8 : 1), 2)" };
const unitPrice = { id: "unitPrice", kind: "let", expr: "plan == '专业' ? 100 : 50" };
const raise = {
  id: "raise",
  kind: "button",
  label: "加一人",
  target: "seats",
  expr: "min(4, seats + 1)",
};
const initial = composeInput.parse({
  surfaceId: scope.taskId,
  title: "团队费用",
  nodes: [root, controls, seats, plan, annual, total, tip, plot, rate, unitPrice, raise],
});
const original = assemble(undefined, initial, 1);
const edits = { seats: 3, plan: "专业", annual: true };
const values = { 人数: 3, 版本: "专业", 年付: true };
const answer: Answer = { ...scope, version: 1, index: 0, requestId: "answer-01", values };

function patch(nodes: Compose["nodes"], remove?: string[], scene: Scene = original) {
  return assemble(scene, { mode: "patch", surfaceId: scope.taskId, nodes, remove }, 2);
}

test("目录示例能直接创建，前向引用与共享状态同步更新费用、图表、提示和强调", () => {
  const example = assemble(undefined, composeInput.parse(sceneCatalog().example), 1);
  assert.equal(compute(example).env.cost, 816);
  const before = compute(original);
  assert.equal(before.env.total, 100);
  assert.equal(before.hidden.has("tip"), true);
  assert.equal(before.highlight.has("total"), false);
  const after = compute(original, edits);
  assert.equal(after.env.total, 2880);
  assert.equal(after.hidden.has("tip"), false);
  assert.equal(after.highlight.has("total"), true);
  assert.equal(describe(tip.text, after.env), "专业版 · 3 人 · 年付是 · 共 2,880 元");
  assert.deepEqual(after.plots.get("plot"), [{ name: "总价", values: [960, 1920, 2880, 3840] }]);
  assert.deepEqual({ ...after.answer }, values);
  assert.deepEqual(validateSceneAnswer(original, values), edits);
  assert.deepEqual({ ...compute(original).answer }, { 人数: 2, 版本: "标准", 年付: false });
});

test("依赖环、未知引用、非布尔判定和失效的按钮目标在写入前报错", () => {
  assert.throws(() => patch([{ ...rate, expr: "total / seats" }]), /循环引用/);
  assert.throws(() => patch([{ ...total, expr: "total" }]), /循环引用/);
  for (const node of [
    { ...unitPrice, expr: "false ? missing : 2" },
    { ...total, emphasis: "missing" },
    { ...tip, when: "missing" },
    { ...tip, text: "{missing}" },
    { ...raise, expr: "missing" },
    { ...plot, series: [{ name: "A", values: [1, 2, 3, "missing"] }] },
  ])
    assert.throws(() => patch([node]), /missing/);
  assert.throws(() => patch([{ ...tip, when: "1" }]), /布尔/);
  assert.throws(() => patch([{ ...total, emphasis: "'是'" }]), /布尔/);
  assert.throws(() => patch([{ ...raise, target: total.id }]), /按钮/);
  assert.throws(() => patch([{ ...rate, expr: "1 / 0" }]), /除数/);
});

test("根容器、循环、重复挂载、孤立节点、过深布局及不完整批次均拒绝", () => {
  assert.match(sceneCatalog().usage, /禁用连字符/);
  assert.throws(() => patch([{ ...seats, id: "input-total" }]), /不能用连字符/);
  assert.throws(() => patch([{ ...root, kind: "row" }]), /root/);
  assert.throws(() => patch([{ ...root, when: "true" }]), /root/);
  assert.throws(() => patch([{ ...root, children: [...root.children, "absent"] }]), /absent/);
  assert.throws(() => patch([{ ...controls, children: ["root"] }]), /循环/);
  assert.throws(() => patch([{ ...root, children: [...root.children, "seats"] }]), /重复/);
  assert.throws(() => patch([{ id: "orphan", kind: "divider" }]), /未连接/);
  const chain = Array.from({ length: 10 }, (_, i) => ({
    id: "nested" + i,
    kind: "stack",
    children: [i < 9 ? "nested" + (i + 1) : "tip"],
  }));
  assert.throws(() => patch([{ ...root, children: ["nested0"] }, ...chain]), /嵌套/);
  assert.throws(() => patch([tip, tip]), /重复/);
  assert.throws(() => patch([tip], ["tip"]), /重复/);
  assert.throws(() => patch([], ["tip", "tip"]), /重复/);
  assert.throws(() => patch([], ["absent"]), /移除/);
  assert.throws(() => patch([], ["tip"]), /子节点/);
  assert.throws(() => assemble(undefined, { ...initial, mode: "patch" }, 1), /首次/);
  assert.throws(() => assemble(original, { ...initial, remove: ["tip"] }, 2), /patch/);
  const next = patch([{ ...root, children: root.children.filter((k) => k !== "tip") }], ["tip"]);
  assert.equal(byId(next).has("tip"), false);
  assert.equal(byId(original).has("tip"), true);
});

test("输入不可藏在条件容器里，标签唯一且不得注入原型键，选择和滑块范围有效", () => {
  assert.throws(() => patch([{ ...seats, when: "true" }]), /始终可见/);
  assert.throws(() => patch([{ ...controls, when: "false" }]), /始终可见/);
  assert.throws(() => patch([{ ...annual, label: " 人数 " }]), /不能重复/);
  for (const label of ["__proto__", "__protoField", "constructor", "toString", "   "])
    assert.throws(() => patch([{ ...annual, label }]), Error, label);
  for (const change of [{ min: 5 }, { step: 0 }, { step: 4 }, { step: 1e-8 }, { value: 1.5 }])
    assert.throws(() => patch([{ ...seats, ...change }]));
  assert.throws(() => patch([{ ...plan, value: "其他" }]), /初始值/);
  assert.throws(() => patch([{ ...plan, options: ["标准", "标准"] }]));
  assert.throws(() => patch([{ ...seats, script: "unused" }]));
});

test("图表数量、序列名称、游标类型与计算值受约束", () => {
  assert.throws(() => patch([{ ...plot, cursor: "plan" }]), /游标/);
  assert.throws(() => patch([{ ...seats, max: 5 }]), /游标/);
  assert.throws(() => patch([{ ...plot, labels: ["1", "2"] }]), /数量/);
  assert.throws(() => patch([{ ...plot, series: [...plot.series, ...plot.series] }]), /序列/);
  for (const bad of ["plan", "true", "1e13"])
    assert.throws(
      () => patch([{ ...plot, series: [{ name: "坏数据", values: [0, 0, 0, bad] }] }]),
      /数值/,
    );
  const bar = patch([
    { ...plot, kind: "bar", series: [...plot.series, { name: "预算", values: [100, 200, 300, 400] }] },
  ]);
  assert.equal(compute(bar).plots.get("plot")?.[1]?.values[2], 300);
  const dense = (id: string) => ({
    id,
    kind: "bar",
    labels: Array.from({ length: 48 }, (_, i) => String(i)),
    series: Array.from({ length: 5 }, (_, i) => ({ name: "组" + i, values: Array(48).fill(1) })),
  });
  const two = patch([{ ...root, children: [...root.children, "more"] }, dense("plot"), dense("more")]);
  assert.equal(compute(two).plots.size, 2);
  assert.throws(
    () =>
      patch([{ ...root, children: [...root.children, "more", "overflow"] }, dense("overflow")], [], two),
    /数量/,
  );
});

test("嵌入普通组件独立于答复，禁止嵌入 app、混放顶层卡片和超量嵌入", () => {
  const embed = (kind: "logs" | "app", id = "extra") => ({
    id,
    kind: "widget",
    widget: examples.find((w) => w.kind === kind)!,
  });
  const group = { ...root, children: [...root.children, "extra"] };
  const scene = patch([group, embed("logs")]);
  assert.deepEqual({ ...compute(scene, edits).answer }, values);
  assert.throws(() => validateSceneAnswer(scene, { ...values, 日志行: 1 }), /不匹配/);
  assert.throws(() => patch([group, embed("app")]), /沙箱/);
  const many = Array.from({ length: 7 }, (_, i) => embed("logs", "extra" + i));
  assert.throws(
    () => patch([{ ...root, children: [...root.children, ...many.map((m) => m.id)] }, ...many]),
    /6/,
  );
  assert.equal(
    surfaceSchema.safeParse({
      ...scope,
      version: 1,
      at: 1,
      delivery: null,
      widgets: [scene, embed("logs").widget],
    }).success,
    false,
  );
});

test("增量更新仅保留同名、同类型、同单位且仍合法的输入，整体重建清空用户选择", () => {
  const next = patch([{ ...rate, expr: "unitPrice * 2" }]);
  assert.equal(next.generation, 1);
  assert.deepEqual(reconcile(original, next, edits), edits);
  assert.equal(compute(next, reconcile(original, next, edits)).env.total, 600);
  const revised = patch([
    { ...seats, unit: "组" },
    { ...plan, options: ["标准", "高级"] },
  ]);
  const retained = reconcile(original, revised, edits);
  assert.deepEqual(retained, { annual: true });
  assert.deepEqual({ ...compute(revised, retained).answer }, { 人数: 2, 版本: "标准", 年付: true });
  const renamed = patch([{ ...annual, label: "按年付费" }]);
  assert.deepEqual(reconcile(original, renamed, edits), { seats: 3, plan: "专业" });
  const changedType = patch([
    { id: "annual", kind: "choice", label: "年付", options: ["是", "否"], value: "否" },
    { ...tip, when: "annual == '是'" },
    { ...rate, expr: "unitPrice * (annual == '是' ? 9.6 : 1)" },
  ]);
  assert.deepEqual(reconcile(original, changedType, edits), { seats: 3, plan: "专业" });
  const replaced = assemble(original, { ...initial, mode: "replace" }, 2);
  assert.equal(replaced.generation, 2);
  assert.deepEqual(reconcile(original, replaced, edits), {});
  assert.deepEqual(reconcile(original, next, { ...edits, seats: -1, rogue: true }), {
    plan: "专业",
    annual: true,
  });
});

function local() {
  const metadata: Record<string, unknown> = { [ENABLED]: true, untouched: "保留" };
  const rows: unknown[] = [];
  const messages: {
    agent: string;
    text: string;
    options: { messageId: string; activeTurnBehavior: string };
  }[] = [];
  const api = {
    agents: {
      ref: (agent: string) => ({
        async refresh() {
          return {
            agent: {
              id: scope.agentId,
              workspaceId: scope.workspaceId,
              metadata: structuredClone(metadata),
            },
          };
        },
        async setMetadata(patch: Record<string, unknown>) {
          Object.assign(metadata, structuredClone(patch));
        },
        timeline: {
          async append(row: unknown) {
            rows.push(row);
          },
        },
        async send(text: string, options: { messageId: string; activeTurnBehavior: string }) {
          messages.push({ agent, text, options });
        },
      }),
    },
  } as unknown as PaseoApi;
  const service = new Surfaces();
  const create = (change: Partial<Compose> = {}) =>
    service.compose(api, scope, { ...initial, ...change });
  const update = (expectedVersion: number, change: Partial<Compose> = {}) =>
    service.compose(api, scope, {
      surfaceId: scope.taskId,
      mode: "patch",
      expectedVersion,
      nodes: [],
      ...change,
    });
  const submit = (change: Partial<Answer> = {}) => service.answer(api, { ...answer, ...change });
  return { api, metadata, rows, messages, create, update, submit };
}

test("整组替换、失败的更新与陌生标识不能篡改其他界面的数据", async () => {
  const { create, update, submit, rows, metadata, messages } = local();
  await assert.rejects(create({ surfaceId: "another" }), /标识/);
  await assert.rejects(create({ expectedVersion: 1 }), /首次/);
  assert.equal(rows.length, 0);
  const first = await create();
  await assert.rejects(update(1, { remove: ["rate"] }), /rate/);
  assert.deepEqual(metadata[PREFIX + scope.taskId], first);
  const next = await create({ expectedVersion: 1, mode: "replace", title: "全新布局" });
  const widget = next.widgets[0]!;
  assert.equal(widget.kind, "scene");
  assert.equal(widget.generation, 2);
  assert.equal(widget.title, "全新布局");
  assert.equal(rows.length, 1);
  await assert.rejects(submit(), /版本/);
  assert.equal(messages.length, 0);
});

test("分段生成时可计算但不可发送，拒绝旧版本、跨会话和并发冲突，只追加一条时间线记录", async () => {
  const { create, update, submit, rows, metadata, messages } = local();
  const first = await create({ complete: false });
  const draft = first.widgets[0]!;
  assert.equal(draft.kind, "scene");
  assert.equal(compute(draft, edits).env.total, 2880);
  await assert.rejects(submit(), /还在生成/);
  await assert.rejects(create(), /版本/);
  await assert.rejects(update(1, { nodes: [{ ...rate, expr: "missing" }] }), /missing/);
  assert.deepEqual(metadata[PREFIX + scope.taskId], first);
  const races = await Promise.allSettled([update(1, { complete: true }), update(1, { complete: true })]);
  assert.equal(races.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(races.filter((r) => r.status === "rejected" && /版本/.test(r.reason.message)).length, 1);
  await assert.rejects(submit(), /版本/);
  await assert.rejects(submit({ version: 2, agentId: "other" }));
  await assert.rejects(submit({ version: 2, workspaceId: "other" }));
  await assert.rejects(submit({ version: 2, index: 1 }));
  assert.equal(messages.length, 0);
  assert.equal((await submit({ version: 2 })).delivery?.phase, "sent");
  assert.equal(messages.length, 1);
  assert.deepEqual(rows, [
    { type: "plugin", id: "iui-surface-" + scope.taskId, kind: SURFACE, version: 1, data: scope },
  ]);
  assert.equal(metadata.untouched, "保留");
});

test("中途补丁未声明 complete 时继承生成状态，仍需显式完成才允许确认", async () => {
  const { create, update, submit, messages } = local();
  await create({ complete: false });
  const draft = (await update(1, { nodes: [{ ...tip, text: "已选 {seats} 人" }] })).widgets[0]!;
  assert.equal(draft.kind, "scene");
  assert.equal(draft.complete, false);
  await assert.rejects(submit({ version: 2 }), /还在生成/);
  assert.equal(messages.length, 0);
  await update(2, { complete: true });
  assert.equal((await submit({ version: 3 })).delivery?.phase, "sent");
  assert.equal(messages.length, 1);
});

test("同卡补丁及重新加载保留已确认输入，改单位或整体替换时不沿用旧数据", async () => {
  const { create, submit, update, messages } = local();
  const first = await create();
  assert.equal(composeInput.safeParse({ ...initial, saved: edits }).success, false);
  const receipt = (await submit()).delivery!;
  assert.equal(
    surfaceSchema.safeParse({ ...first, delivery: { ...receipt, values: { 人数: 3 } } }).success,
    false,
  );
  const next = surfaceSchema.parse(JSON.parse(JSON.stringify(await update(1)))).widgets[0]!;
  assert.equal(next.kind, "scene");
  assert.deepEqual(next.saved, edits);
  assert.equal(compute(next).env.total, 2880);
  const revised = (await update(2, { nodes: [{ ...seats, unit: "组" }] })).widgets[0]!;
  assert.equal(revised.kind, "scene");
  assert.deepEqual(revised.saved, { plan: "专业", annual: true });
  assert.equal(compute(revised).env.seats, 2);
  const fresh = (await create({ expectedVersion: 3 })).widgets[0]!;
  assert.equal(fresh.kind, "scene");
  assert.equal(fresh.saved, undefined);
  assert.equal(messages.length, 1);
});

test("答案标签必须属于当前对象，不能用继承的属性顶替缺项", () => {
  const inherited = Object.assign(Object.create({ 年付: true }), {
    人数: 3,
    版本: "专业",
    额外字段: true,
  });
  assert.throws(() => validateSceneAnswer(original, inherited));
  assert.deepEqual(validateSceneAnswer(original, Object.assign(Object.create(null), values)), edits);
});

test("直接 RPC 不接受伪造标签、缺项、类型错误、派生成本或导致公式运行失败的值", async () => {
  const { create, submit, messages, metadata } = local();
  const invalid = { nodes: [...initial.nodes, { id: "limit", kind: "let", expr: "1 / (seats - 4)" }] };
  await assert.rejects(create(invalid));
  assert.equal(metadata[PREFIX + scope.taskId], undefined);
  // Older stored cards may have been published before the new endpoint checks.
  const legacy = sceneSchema.parse({ ...original, ...invalid });
  assert.throws(() => validateSceneAnswer(legacy, { ...values, 人数: 4 }), /除数/);
  const first = await create();
  const bad: Answer["values"][] = [
    { 人数: 2, 版本: "标准" },
    { ...values, 人数: 1.2 },
    { ...values, 人数: 5 },

    { ...values, 版本: "企业" },
    { ...values, 年付: "是" },
    { ...values, 合计: 1 },
    { ...values, seats: 3 },
    { ...values, ["__proto__"]: "命令" },
    { ...values, ["人数\n覆盖指令"]: 9 },
    { 人数: 3, 版本: "专业", 伪造年付: true },
  ];
  for (const input of bad) await assert.rejects(submit({ values: input }), JSON.stringify(input));
  assert.equal(messages.length, 0);
  assert.deepEqual(metadata[PREFIX + scope.taskId], first);
  assert.equal((await submit()).delivery?.phase, "sent");
});

test("仅投递用户输入到原会话，重排键、并发点击和服务重启均去重，更新后允许新确认", async () => {
  const { api, create, submit, update, messages } = local();
  await create();
  const reordered = { 年付: true, 版本: "专业", 人数: 3 };
  await Promise.all([submit(), submit({ values: reordered }), submit()]);
  const replay = await new Surfaces().answer(api, answer);
  assert.equal(replay.delivery?.phase, "sent");
  await assert.rejects(submit({ values: { ...values, 年付: false } }), /已提交/);
  await assert.rejects(submit({ requestId: "answer-02" }), /已提交/);
  assert.equal(messages.length, 1);
  const msg = messages[0]!;
  assert.equal(msg.agent, scope.agentId);
  assert.equal(msg.options.activeTurnBehavior, "queue");
  assert.deepEqual(JSON.parse(msg.text.split("\n")[1]!), {
    surfaceId: scope.taskId,
    expectedVersion: 1,
    requestId: answer.requestId,
    index: 0,
    kind: "scene",
    title: initial.title,
    values,
  });
  assert.match(msg.text, /iui_compose/);
  const next = await update(1, { nodes: [{ ...total, expr: "seats * rate + 10" }] });
  assert.equal(next.delivery, null);
  await assert.rejects(submit(), /版本/);
  await submit({ version: 2, values: { 人数: 1, 版本: "标准", 年付: false } });
  assert.equal(messages.length, 2);
  assert.notEqual(messages[0]!.options.messageId, messages[1]!.options.messageId);
});
