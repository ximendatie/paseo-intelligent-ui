import test from "node:test";
import assert from "node:assert/strict";
import {
  validatePlanningAnswer,
  validDate,
  shiftDay,
  shiftMonth,
  monthCells,
  schedule,
  fieldError,
  formError,
  rankOptions,
  planningExamples,
  planningSchema,
  type Planning,
  type Plan,
} from "../shared/planning";

function example<K extends Planning["kind"]>(kind: K) {
  const result = planningExamples.find((item): item is Plan<K> => item.kind === kind);
  assert.ok(result);
  return structuredClone(result);
}
const invalid = (data: unknown) => assert.equal(planningSchema.safeParse(data).success, false);

test("六种规划组件以严格对象解析，未知字段与错误分支被拒绝", () => {
  assert.deepEqual(
    planningExamples.map((x) => x.kind),
    ["gantt", "calendar", "board", "timeline", "form", "decision"],
  );
  for (const sample of planningExamples) {
    assert.deepEqual(planningSchema.parse(sample), sample);
    invalid({ ...sample, extra: "ignored?" });
    invalid({ ...sample, kind: "graph" });
  }
});

test("月历从周一开始，包含六周月份、世纪闰年和跨年边界", () => {
  assert.equal(validDate("2000-02-29"), true);
  for (const date of [
    "1900-02-29",
    "2100-02-29",
    "2026-04-31",
    "2028-1-01",
    "2024-00-01",
    "2028-01-32",
    "2024-01-01T00:00:00Z",
  ])
    assert.equal(validDate(date), false);
  assert.equal(shiftDay("2027-03-14", 1), "2027-03-15");
  assert.equal(shiftDay("2028-03-01", -1), "2028-02-29");
  assert.equal(shiftMonth("2027-12", 1), "2028-01");
  assert.equal(shiftMonth("2028-01", -1), "2027-12");
  assert.equal(monthCells("2021-02").length, 28);
  assert.equal(monthCells("2027-05").length, 42);
  const january = monthCells("2027-01");
  assert.equal(january[4], "2027-01-01");
  assert.equal(january.filter(Boolean).length, 31);
  assert.equal(monthCells("2028-02").filter(Boolean).length, 29);
  const data = example("calendar");
  invalid({ ...data, month: "2027-13" });
  invalid({ ...data, events: [{ date: "2027-01-01", title: "无效", time: "24:00" }] });
});

test("甘特图保留同日里程碑、平移跨月任务、重新计算排期范围", () => {
  const tasks = [
    { title: "访谈", start: "2028-02-28", end: "2028-02-29", progress: 60 },
    { title: "评审", start: "2028-03-01", end: "2028-03-01", progress: 0 },
  ];
  const original = schedule(tasks, {});
  assert.equal(original.days, 3);
  assert.deepEqual(
    original.rows.map((x) => [x.duration, x.offset]),
    [
      [2, 0],
      [1, 2],
    ],
  );
  const later = schedule(tasks, { "评审 · 平移天数": 2 });
  assert.equal(later.end, "2028-03-03");
  assert.equal(later.days, 5);
  assert.equal(tasks[1]?.start, "2028-03-01");
  assert.deepEqual(schedule(tasks, { "评审 · 平移天数": Number.NaN }), original);
  const data = example("gantt");
  invalid({ ...data, tasks: [{ ...tasks[1], start: "2029-01-01" }] });
  invalid({ ...data, tasks: [{ ...tasks[1], progress: 101 }] });
  invalid({ ...data, tasks: [tasks[0], tasks[0]] });
});

test("看板拒绝重复列名和未知任务列，时间线拒绝无效日期与状态", () => {
  const board = example("board"),
    timeline = example("timeline");
  invalid({ ...board, columns: ["待开始", "待开始", "进行中", "已完成"] });
  invalid({ ...board, cards: [{ title: "组件开发", column: "不存在" }] });
  invalid({ ...board, cards: [board.cards[0], board.cards[0]] });
  invalid({ ...timeline, items: [{ ...timeline.items[0], status: "blocked" }] });
  invalid({ ...timeline, items: [{ ...timeline.items[0], date: "2027-02-29" }] });
});

test("表单防止字段覆盖及保留键污染，必填、选项、日期、评分、数值边界逐项验证", () => {
  const form = example("form");
  for (const label of ["__proto__", "__invalid", "constructor", "toString", ""])
    invalid({ ...form, fields: [{ type: "text", label }] });
  invalid({ ...form, fields: [form.fields[0], form.fields[0]] });
  invalid({ ...form, fields: [{ label: "数量", type: "number", min: 7, max: 5 }] });
  const known = { 称呼: "小叶", 常用设备: "iPhone", 方便参加的日期: "2028-02-29", 对现有体验的满意度: 4 };
  assert.equal(formError(form, known), "");
  for (const bad of [
    { 称呼: " " },
    { 常用设备: "未知设备" },
    { 方便参加的日期: "2027-02-29" },
    { 对现有体验的满意度: 0 },
    { 对现有体验的满意度: 6 },
    { 想重点体验的功能: "a".repeat(501) },
  ])
    assert.ok(formError(form, { ...known, ...bad }));
  const number = { type: "number", label: "数量", min: -1, max: 2, required: true } as const;
  for (const v of [-1, ".5", "2", 0]) assert.equal(fieldError(number, v), "");
  for (const v of ["", "-2", "2.1", "NaN", "0x01", Infinity]) assert.ok(fieldError(number, v));
});

test("加权决策动态换首位，明确并列与全零状态，拒绝维度错位与越界分值", () => {
  const data = example("decision");
  const first = rankOptions(data, {});
  assert.deepEqual(first.winners, ["云端协作"]);
  assert.equal(first.ranking[0]?.score, 7.74);
  assert.deepEqual(rankOptions(data, { 数据控制: 10 }).winners, ["本地部署"]);
  const tie = { ...data, options: [data.options[0]!, { ...data.options[0]!, title: "另一方案" }] };
  assert.deepEqual(rankOptions(tie, {}).winners, ["云端协作", "另一方案"]);
  const zero = Object.fromEntries(data.criteria.map((axis) => [axis.label, 0]));
  assert.deepEqual(rankOptions(data, zero).winners, []);
  assert.deepEqual(rankOptions(data, { 数据控制: 12 }), first);
  invalid({ ...data, criteria: data.criteria.map((axis) => ({ ...axis, weight: 0 })) });
  invalid({ ...data, options: [data.options[0], { title: "新方案", scores: [1, 2] }] });
  invalid({ ...data, options: [data.options[0], { title: "新方案", scores: [1, 2, 3, 11] }] });
});

test("服务端重新检验六种操作，拒绝伪造方案、日期、列名或额外字段", () => {
  const valid = [
    [example("form"), { 称呼: "小叶", 常用设备: "Mac", 方便参加的日期: "2028-02-29", 对现有体验的满意度: 4 }],
    [example("gantt"), { 选中任务: "组件开发", "组件开发 · 平移天数": -2 }],
    [example("board"), { 离线草稿恢复: "进行中" }],
    [example("timeline"), { 开展一对一访谈: "已完成" }],
    [example("calendar"), { 所选日期: "2027-01-12", 日程: ["10:30 原型走查", "15:00 开发排期"] }],
    [
      example("decision"),
      { 易用性: 8, 扩展能力: 5, 成本优势: 6, 数据控制: 10, 推荐方案: ["本地部署"], 我的选择: "混合方案" },
    ],
  ] as const;
  for (const [widget, values] of valid) {
    assert.doesNotThrow(() => validatePlanningAnswer(widget, values));
    assert.throws(() => validatePlanningAnswer(widget, { ...values, 不存在: "多余内容" }));
    assert.throws(() => validatePlanningAnswer(widget, {}));
  }
  assert.throws(() => validatePlanningAnswer(example("form"), { ...valid[0][1], 常用设备: "非法设备" }));
  assert.throws(() => validatePlanningAnswer(example("form"), { ...valid[0][1], 想重点体验的功能: [] }));
  assert.throws(() =>
    validatePlanningAnswer(example("gantt"), { ...valid[1][1], "组件开发 · 平移天数": 999 }),
  );
  assert.throws(() => validatePlanningAnswer(example("board"), { 离线草稿恢复: "不存在" }));
  assert.throws(() => validatePlanningAnswer(example("timeline"), { 开展一对一访谈: "待跟进" }));
  assert.throws(() => validatePlanningAnswer(example("calendar"), { ...valid[4][1], 日程: ["伪造安排"] }));
  assert.throws(() =>
    validatePlanningAnswer(example("decision"), { ...valid[5][1], 推荐方案: ["云端协作"] }),
  );
  assert.throws(() => validatePlanningAnswer(example("decision"), { ...valid[5][1], 成本优势: 10.5 }));
  assert.doesNotThrow(() => validatePlanningAnswer({ kind: "line" }, { 其他组件: "交由自身处理" }));
});
