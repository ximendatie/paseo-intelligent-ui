import { defaults } from "../shared/preferences";
import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import contribute from "../index.server";
import { ENABLED } from "../shared/task";
import { preflight } from "../shared/preflight";
import { composeFailure } from "../shared/scene-errors";
import { assemble, sceneSchema, type Compose } from "../shared/scene";

const slider = { id: "qty", kind: "slider", label: "人数", min: 1, max: 4, step: 1, value: 2 };
const choice = { id: "rate", kind: "choice", label: "选项", options: ["甲", "乙", "丙"], value: "甲" };
const toggle = { id: "enabled", kind: "toggle", label: "打开", value: false };
const date = {
  id: "arrival",
  kind: "date",
  label: "入住",
  min: "2028-02-28",
  max: "2028-03-01",
  value: "2028-02-28",
};
const metric = { id: "total", kind: "metric", label: "总计", expr: "qty*2" };
const button = { id: "more", kind: "button", label: "增加", target: "qty", expr: "qty+1" };
const root = (...children: string[]) => ({ id: "root", kind: "stack", children });
type Nodes = Compose["nodes"];
const scene = (...nodes: Nodes) =>
  sceneSchema.parse({
    kind: "scene",
    title: "试算",
    nodes: [root(...nodes.map((n) => n.id)), ...nodes],
    complete: true,
    generation: 1,
  });
function bad(nodes: Nodes, match: RegExp) {
  let failure: unknown;
  const current = scene(...nodes);
  try {
    preflight(current);
  } catch (e) {
    failure = e;
  }
  assert.ok(failure instanceof z.ZodError, "预检应拒绝定义");
  const hint = composeFailure(failure);
  assert.match(hint, match);
  assert.doesNotMatch(hint, /privateKey/);
}

test("小规模试算穷举独立输入组合，并保留原始定义和已确认值", () => {
  const input = { ...scene(slider, choice, toggle, metric), saved: { qty: 3, enabled: true } };
  const before = structuredClone(input);
  assert.deepEqual(preflight(input), { checked: 24, exhaustive: true, actions: 0 });
  assert.deepEqual(input, before);
  bad(
    [slider, choice, toggle, { ...metric, expr: "enabled && qty == 3 && rate == '乙' ? 1/0 : 1" }],
    /nodes\[4\]\.expr.*试算.*除数/,
  );
  const fraction = { ...slider, min: 0, max: 1, step: 0.3, value: 0.3 };
  assert.equal(preflight(scene(fraction, metric)).checked, 5);
});

test("百万刻度的宽域抽样覆盖端点、零、中点、交叉极值以及所有选择", () => {
  const wide = { ...slider, min: -300000, max: 700000 };
  const other = { ...wide, id: "price", label: "价格" };
  const many = { ...choice, options: ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛"] };
  const stats = preflight(scene(wide, other, many, toggle, metric));
  assert.equal(stats.exhaustive, false);
  assert.ok(stats.checked <= 64);
  for (const expr of [
    "1/qty",
    "1/(qty-200000)",
    "1/(qty-700000)",
    "1/(qty+300000)",
    "qty == -300000 && price == 700000 ? 1/0 : 1",
    "rate == '庚' ? 1/0 : 1",
    "enabled ? 1/0 : 1",
  ])
    bad([wide, other, many, toggle, { ...metric, expr }], /nodes\[5\]\.expr.*试算.*除数/);
});

test("可见按钮需要合法返回值，父容器和按钮的条件生效，持续点击有预算", () => {
  for (const expr of ["qty+1", "qty+0.25", "'privateKey'", "false"]) {
    bad([slider, { ...button, expr }], /nodes\[2\]\.expr.*按钮赋值/);
  }
  assert.equal(preflight(scene(slider, { ...button, when: "qty < 4" })).actions, 3);
  const guarded = sceneSchema.parse({
    kind: "scene",
    title: "带条件",
    nodes: [
      root("qty", "group"),
      slider,
      { id: "group", kind: "stack", children: ["more"], when: "qty < 4" },
      button,
    ],
    complete: true,
    generation: 1,
  });
  assert.equal(preflight(guarded).actions, 3);
  const wide = { ...slider, min: 0, max: 1000000 };
  const loop = preflight(scene(wide, { ...button, expr: "min(1000000,qty+1)" }));
  assert.ok(loop.actions > 0 && loop.actions <= 80);
  // This value is neither a boundary nor a sampled midpoint. It can be
  // produced by clicking a generated button, so its downstream formula matters.
  bad(
    [wide, { ...button, expr: "31415" }, { ...metric, expr: "7/(qty-31415)" }],
    /nodes\[3\]\.expr.*除数/,
  );
});

test("闰日、最小和最大日期、非整数日期偏移都经发布前试算", () => {
  const result = { ...metric, expr: "daysBetween(arrival,'2028-03-03')" };
  assert.equal(preflight(scene(date, result)).checked, 3);
  bad([date, { ...result, expr: "1/daysBetween(arrival,'2028-02-29')" }], /nodes\[2\]\.expr.*除数/);
  bad(
    [date, { ...result, expr: "addDays(arrival,arrival == '2028-03-01' ? 0.5 : 2)" }],
    /nodes\[2\]\.expr.*日期/,
  );
  bad([date, { ...result, expr: "weekendDays(arrival,'2028-02-29')" }], /nodes\[2\]\.expr.*weekendDays/);
  for (const d of ["1000-01-01", "9999-12-31"])
    assert.equal(preflight(scene({ ...date, min: d, max: d, value: d })).checked, 1);
});

test("检查条件非布尔值、折叠区空内容和全隐藏布局，单独输入仍有效", () => {
  bad([slider, { ...metric, emphasis: "qty == 4 ? 'privateKey' : true" }], /nodes\[2\]\.emphasis.*布尔/);
  bad([slider, { ...metric, when: "qty == 4 ? 1 : true" }], /nodes\[2\]\.when.*布尔/);
  bad([{ id: "only", kind: "text", text: "privateKey", when: "false" }], /nodes\[0\]\.children.*可见/);
  const empty = sceneSchema.parse({
    kind: "scene",
    title: "空白",
    nodes: [
      root("qty", "group"),
      slider,
      { id: "group", kind: "details", label: "更多", children: ["line"] },
      { id: "line", kind: "divider" },
    ],
    complete: true,
    generation: 1,
  });
  assert.throws(() => preflight(empty), /折叠区/);
  assert.equal(preflight(scene(toggle)).checked, 2);
});

test("图表试算错误精确到值的位置，不泄露输入、公式和数据序列名", () => {
  const chart = {
    kind: "bar",
    id: "chart",
    labels: ["甲", "乙"],
    series: [{ name: "privateKey", values: [1, "qty==4?'privateKey':qty"] }],
  };
  bad([slider, chart], /nodes\[2\]\.series\[0\]\.values\[1\].*图表数值/);
});

test("反馈保留日期、排期、框选、筛选字段路径", () => {
  const feedback = (nodes: Nodes, match: RegExp) => {
    try {
      assemble(undefined, { surfaceId: "trial", title: "验证", nodes }, 1);
    } catch (error) {
      assert.match(composeFailure(error), match);
      return;
    }
    assert.fail("无效绑定应拒绝");
  };
  feedback([root("arrival"), { ...date, value: "2027-02-29" }], /nodes\[1\]\.value.*YYYY-MM-DD/);
  const row = { label: "住宿", start: "arrival", end: "2028-02-29" };
  feedback(
    [root("arrival", "plan"), date, { kind: "schedule", id: "plan", label: "排期", rows: [row] }],
    /nodes\[2\]\.rows\[0\]\.end.*开始/,
  );
  const plot = {
    kind: "line",
    id: "chart",
    labels: ["甲", "乙"],
    series: [{ name: "数值", values: [1, 2] }],
  };
  feedback(
    [root("qty", "chart"), slider, { ...plot, brush: { from: "qty", to: "qty" } }],
    /nodes\[2\]\.brush.*独立/,
  );
  feedback(
    [root("rate", "chart"), choice, { ...plot, kind: "bar", filter: "rate" }],
    /nodes\[2\]\.filter.*选项/,
  );
});

test("发布前拦截极值错误，补丁指向原字段，修正后沿用原版本且只创建一张卡", async () => {
  type Tool = {
    name: string;
    execute(input: Compose, ctx: unknown): Promise<{ isError?: boolean; text: string }>;
  };
  type Hook = (ctx: unknown) => Promise<{ tools: Tool[] }>;
  let hook!: Hook;
  contribute({
    registerSettings: () => ({ read: async () => ({ status: "ready", values: defaults }) }),
    handle() {},
    addHook(_name: string, callback: Hook) {
      hook = callback;
    },
  } as never);
  const agent = { id: "test", workspaceId: "space", metadata: { [ENABLED]: true } };
  const { tools } = await hook({
    request: {
      ...agent,
      purpose: "interactive",
      capabilities: { tools: true, disabledTools: [] },
      tools: [],
    },
  });
  const compose = tools.find((t) => t.name === "iui_compose")!;
  let rows = 0,
    writes = 0;
  const ref = () => ({
    refresh: async () => ({ agent }),
    setMetadata: async (patch: unknown) => {
      writes++;
      Object.assign(agent.metadata, patch);
    },
    timeline: {
      append: async () => {
        rows++;
      },
    },
  });
  const submit = (input: Compose) => compose.execute(input, { agent, paseo: { agents: { ref } } });
  const surfaceId = "trial";
  const source = {
    surfaceId,
    title: "工作坊",
    nodes: [root("qty", "total"), slider, { ...metric, expr: "60/qty" }],
  };
  assert.equal(JSON.parse((await submit(source)).text).version, 1);
  const original = structuredClone(agent.metadata);
  const patch: Compose = { surfaceId, mode: "patch", expectedVersion: 1, nodes: [{ ...slider, min: 0 }] };
  const failure = await submit(patch);
  assert.equal(failure.isError, true);
  assert.match(failure.text, /existing\.nodes\[2\]\.expr.*除数/);
  assert.equal(writes, 1);
  assert.deepEqual(agent.metadata, original);
  const corrected = await submit({
    ...patch,
    nodes: [...patch.nodes, { ...metric, expr: "qty==0 ? 0 : 60/qty" }],
  });
  assert.equal(JSON.parse(corrected.text).version, 2);
  assert.equal(rows, 1);
  assert.equal(writes, 2);
});
