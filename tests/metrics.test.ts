import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import {
  validateMetricsAnswer,
  metricAnswer,
  calculate,
  domain,
  intervals,
  metricsExamples,
  metricsSchema,
  pressKey,
  simulate,
  snap,
} from "../shared/metrics";

test("七个指标组件的声明均可序列化，拒绝未知字段与非法数值", () => {
  assert.equal(z.toJSONSchema(metricsSchema).oneOf?.length, 7);
  assert.deepEqual(
    metricsExamples.map((d) => metricsSchema.parse(d).kind),
    ["line", "bar", "pie", "gauge", "slider", "calculator", "simulation"],
  );
  for (const example of metricsExamples) {
    assert.equal(metricsSchema.safeParse({ ...example, command: "run" }).success, false);
  }
  const [line, bar, pie, gauge, slider, calculator, simulation] = metricsExamples;
  const bad = [
    { ...line, labels: ["一", "二"] },
    { ...bar, focus: 8 },
    {
      ...line,
      series: [
        { name: "A", values: [1, 2] },
        { name: "A", values: [2, 3] },
      ],
      labels: ["甲", "乙"],
    },
    {
      ...pie,
      slices: [
        { name: "一", value: 0 },
        { name: "二", value: 0 },
      ],
    },
    {
      ...pie,
      slices: [
        { name: "一", value: 20 },
        { name: "二", value: -10 },
      ],
    },
    { ...gauge, target: 101 },
    { ...slider, min: 51 },
    { ...slider, step: 0 },
    { ...slider, value: Infinity },
    { ...calculator, precision: -1 },
    { ...simulation, annualRate: NaN },
    { ...simulation, years: 0.25 },
  ];
  for (const input of bad) assert.equal(metricsSchema.safeParse(input).success, false);
});

test("图表刻度含全部数据，兼容常量、负数、微小数和零基线", () => {
  for (const values of [
    [0, 0],
    [-7, -7],
    [-23, 0.2, 6],
    [0.00001, 0.00002],
    [200, 300],
    [1e-310, 2e-310],
  ]) {
    for (const zero of [true, false]) {
      const axis = domain(values, zero);
      assert.ok(axis.min < axis.max);
      assert.ok(axis.min <= Math.min(...values));
      assert.ok(axis.max >= Math.max(...values));
      assert.ok(axis.ticks.length >= 2 && axis.ticks.length <= 8);
      assert.ok(axis.ticks.every(Number.isFinite));
      if (zero) assert.ok(axis.min <= 0 && axis.max >= 0);
    }
  }
});

test("堆叠柱将正负两组分别累计，分组柱都从零开始", () => {
  const data = [
    { name: "A", values: [1, -2] },
    { name: "B", values: [-4, -2] },
    { name: "C", values: [3, 10] },
  ];
  assert.deepEqual(intervals(data, true), [
    [
      { from: 0, to: 1 },
      { from: 0, to: -2 },
    ],
    [
      { from: 0, to: -4 },
      { from: -2, to: -4 },
    ],
    [
      { from: 1, to: 4 },
      { from: 0, to: 10 },
    ],
  ]);
  assert.ok(
    intervals(data, false)
      .flat()
      .every((s) => s.from === 0),
  );
});

test("滑杆和仪表支持上下界、非零起点和小数步长", () => {
  const limits = { min: -0.5, max: 1, step: 0.1 };
  assert.equal(snap(-200, limits), -0.5);
  assert.equal(snap(200, limits), 1);
  assert.equal(snap(-0.21, limits), -0.2);
  assert.equal(snap(0.15, limits), 0.2);
  assert.equal(snap(0.1 + 0.2, limits), 0.3);
});

test("计算器按优先级计算、处理百分比和正负舍入，拒绝除零与外部表达式", () => {
  assert.equal(calculate("110+50×20%−4÷2="), 118);
  assert.equal(calculate("10÷-4"), -2.5);
  assert.equal(calculate("0.1+0.2", 6), 0.3);
  assert.equal(calculate("1.005"), 1.01);
  assert.equal(calculate("-1.005"), -1.01);
  assert.equal(calculate("10÷0"), "不能除以零");
  assert.equal(calculate("Math.random()"), "待输入");
  assert.equal(calculate("10×"), "待输入");
  assert.equal(calculate("1".repeat(105)), "算式过长");
});

test("键盘支持退格、切换正负、继续上次结果、清空和替换运算符", () => {
  const keys = (input: string) => Array.from(input).reduce((t, k) => pressKey(t, k), "0");
  assert.equal(keys("7×8=+2="), "56+2=");
  assert.equal(keys("7×8=3"), "3");
  assert.equal(keys("77⌫+÷2±"), "7÷-2");
  assert.equal(keys(".2.3"), "0.23");
  assert.equal(keys("4÷0=C"), "0");
  assert.equal(keys("9×10%="), "9×10%=");
  assert.equal(keys("9÷1±⌫⌫"), "9÷");
});

test("模拟按月末追加，以独立年金公式核对多期、零增长和负增长", () => {
  for (const rate of [0, 4.5, -12]) {
    const years = 7,
      initial = 10000,
      monthly = 500,
      r = rate / 1200;
    const { balance, contributed, balances, deposits, growth } = simulate({
      initial,
      monthly,
      years,
      annualRate: rate,
    });
    const factor = (1 + r) ** (years * 12);
    const expected = r ? initial * factor + (monthly * (factor - 1)) / r : initial + years * 12 * monthly;
    assert.ok(Math.abs(balance - expected) < 1e-6);
    assert.equal(contributed, initial + monthly * 12 * years);
    assert.equal(growth, balance - contributed);
    assert.equal(balances.length, years + 1);
    assert.equal(deposits[0], initial);
    assert.equal(balances.at(-1), balance);
  }
});

test("七类组件只接受源数据可重算的答案，禁止多报、漏报和修改派生字段", () => {
  const cases = [
    ["line", { 选中: "6 月", 显示序列: ["今年", "去年"] }, { 数值: ["今年 46 万人", "去年 31 万人"] }],
    ["bar", { 选中: "搜索", 显示序列: ["本月"], 排列: "堆叠" }, { 数值: ["本月 580 单"] }],
    ["pie", { 分类: "交通" }, { 数值: "2,400 元", 占比: "30%" }],
    ["gauge", { 目标值: 91 }, { 实际值: "83.6%", 达标条件: "≥ 91%" }],
    ["slider", { 取值: 13 }, { 参数: "成员人数", 单位: "人", 结果: "1,004 元" }],
    ["calculator", { 算式: "7×8=" }, { 结果: "56 元" }],
    [
      "simulation",
      { 初始投入: 20000, 每月追加: 1500, 年数: 10, 年增长率: 0, 查看年份: 5 },
      { 累计投入: "110,000 元", 模拟余额: "110,000 元" },
    ],
  ] satisfies [string, Record<string, string | number | string[]>, Record<string, string | string[]>][];
  for (const [kind, input, derived] of cases) {
    const widget = metricsExamples.find((d) => d.kind === kind)!;
    const value = { ...input, ...derived };
    assert.deepEqual(metricAnswer(widget, input), value);
    validateMetricsAnswer(widget, value);
    assert.throws(() => validateMetricsAnswer(widget, { ...value, 多余: "x" }));
    for (const key of Object.keys(derived)) {
      assert.throws(() => validateMetricsAnswer(widget, { ...value, [key]: "篡改" }));
      const partial: Record<string, string | number | string[]> = { ...value };
      delete partial[key];
      assert.throws(() => validateMetricsAnswer(widget, partial));
    }
  }
  assert.doesNotThrow(() => validateMetricsAnswer({ kind: "form" }, {}));
});

test("拒绝未知分项、重复序列、越界目标、半步输入、无效表达式与越界模拟年份", () => {
  const invalid: [string, Record<string, string | number | string[]>][] = [
    ["line", { 选中: "6 月", 显示序列: ["今年", "今年"], 数值: ["今年 46 万人"] }],
    ["bar", { 选中: "搜索", 显示序列: ["本月"], 排列: "非法", 数值: ["本月 580 单"] }],
    ["pie", { 分类: "未知", 数值: "2,400 元", 占比: "30%" }],
    ["gauge", { 目标值: 101, 实际值: "83.6%", 达标条件: "≥ 101%" }],
    ["slider", { 取值: 13.5, 参数: "成员人数", 单位: "人", 结果: "1,038 元" }],
    ["calculator", { 算式: "1÷0", 结果: "不能除以零" }],
    [
      "simulation",
      {
        初始投入: 20000,
        每月追加: 1500,
        年数: 4,
        年增长率: 0,
        查看年份: 5,
        累计投入: "110,000 元",
        模拟余额: "110,000 元",
      },
    ],
  ];
  for (const [kind, values] of invalid)
    assert.throws(() => validateMetricsAnswer(metricsExamples.find((d) => d.kind === kind)!, values));
});
