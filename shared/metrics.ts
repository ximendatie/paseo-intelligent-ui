import { z } from "zod";

const name = z.string().trim().min(1).max(48);
const unit = z.string().trim().max(12).optional();
const amount = z.number().min(-1e12).max(1e12);
const common = { title: z.string().trim().min(1).max(90), unit };
const unique = (values: string[]) => new Set(values).size === values.length;

const plot = {
  ...common,
  labels: z.array(name).min(2).max(48).refine(unique, "横轴标签不能重复"),
  series: z
    .array(z.strictObject({ name, values: z.array(amount).min(2).max(48) }))
    .min(1)
    .max(5),
  focus: z.number().int().nonnegative().optional(),
};
type Series = { name: string; values: number[] };
function aligned(input: { labels: string[]; series: Series[]; focus?: number }) {
  return (
    (input.focus ?? 0) < input.labels.length &&
    unique(input.series.map((s) => s.name)) &&
    input.series.every((s) => s.values.length === input.labels.length)
  );
}
const limits = { min: amount, max: amount, value: amount, step: amount.positive() };
type Limits = { min: number; max: number; step: number };
function legal({ min, max, value, step }: Limits & { value: number }) {
  return min < max && min <= value && value <= max && step <= max - min && (max - min) / step <= 1e7;
}

export const metricsSchema = z.discriminatedUnion("kind", [
  z
    .strictObject({ kind: z.literal("line"), ...plot })
    .refine(aligned, "请核对标签、序列名及各组数据长度"),
  z.strictObject({ kind: z.literal("bar"), ...plot }).refine(aligned, "请核对标签、序列名及各组数据长度"),
  z
    .strictObject({
      kind: z.literal("pie"),
      ...common,
      slices: z
        .array(z.strictObject({ name, value: amount.nonnegative() }))
        .min(2)
        .max(10),
    })
    .refine(
      (d) => d.slices.some((s) => s.value > 0) && unique(d.slices.map((s) => s.name)),
      "分项名称须不同且总和大于零",
    ),
  z
    .strictObject({
      kind: z.literal("gauge"),
      ...common,
      ...limits,
      target: amount,
      direction: z.enum(["atLeast", "atMost"]).optional(),
    })
    .refine((d) => legal(d) && d.target >= d.min && d.target <= d.max, "数值、目标或步长超出范围"),
  z
    .strictObject({
      kind: z.literal("slider"),
      ...common,
      ...limits,
      label: name,
      rate: amount.optional(),
      base: amount.optional(),
      outputLabel: name.optional(),
      outputUnit: unit,
    })
    .refine(
      (d) =>
        legal(d) &&
        (d.rate !== undefined || [d.base, d.outputLabel, d.outputUnit].every((v) => v === undefined)),
      "请检查滑动范围与单价",
    ),
  z.strictObject({
    kind: z.literal("calculator"),
    ...common,
    value: amount.optional(),
    precision: z.number().int().min(0).max(8).optional(),
  }),
  z.strictObject({
    kind: z.literal("simulation"),
    ...common,
    initial: z.number().min(0).max(1e7),
    monthly: z.number().min(0).max(1e5),
    years: z.number().int().min(1).max(40),
    annualRate: z.number().min(-20).max(20),
  }),
]);
export type Metrics = z.infer<typeof metricsSchema>;
export type Plot = Extract<Metrics, { kind: "line" | "bar" }>;
type Growth = Pick<
  Extract<Metrics, { kind: "simulation" }>,
  "initial" | "monthly" | "years" | "annualRate"
>;

export const metricsExamples: Metrics[] = [
  {
    kind: "line",
    title: "每月活跃用户",
    unit: "万人",
    labels: [
      "1 月",
      "2 月",
      "3 月",
      "4 月",
      "5 月",
      "6 月",
      "7 月",
      "8 月",
      "9 月",
      "10 月",
      "11 月",
      "12 月",
    ],
    series: [
      { name: "今年", values: [26, 34, 32, 47, 53, 46, 57, 69, 63, 75, 81, 94] },
      { name: "去年", values: [21, 24, 28, 32, 35, 31, 38, 42, 40, 49, 52, 61] },
    ],
  },
  {
    kind: "bar",
    title: "各渠道新增订单",
    unit: "单",
    labels: ["推荐", "搜索", "社群", "门店", "活动", "其他"],
    focus: 1,
    series: [
      { name: "本月", values: [460, 580, 335, 410, 285, 178] },
      { name: "上月", values: [330, 425, 365, 280, 183, 110] },
    ],
  },
  {
    kind: "pie",
    title: "旅行费用构成",
    unit: "元",
    slices: [
      { name: "住宿", value: 3200 },
      { name: "交通", value: 2400 },
      { name: "餐饮", value: 1320 },
      { name: "体验", value: 760 },
      { name: "其他", value: 320 },
    ],
  },
  {
    kind: "gauge",
    title: "本月交付达成率",
    min: 0,
    max: 100,
    value: 83.6,
    target: 90,
    unit: "%",
    step: 1,
  },
  {
    kind: "slider",
    title: "团队订阅费用",
    label: "成员人数",
    min: 1,
    max: 50,
    value: 12,
    step: 1,
    unit: "人",
    rate: 68,
    base: 120,
    outputLabel: "每月合计",
    outputUnit: "元",
  },
  { kind: "calculator", title: "随手算", value: 1280, unit: "元", precision: 2 },
  {
    kind: "simulation",
    title: "每月存一笔，未来有多少",
    unit: "元",
    initial: 20000,
    monthly: 1500,
    annualRate: 4.5,
    years: 10,
  },
];

export function snap(n: number, { min, max, step }: Limits) {
  if (n <= min) return min;
  if (n >= max) return max;
  const rounded = min + Math.round(Number(((n - min) / step).toPrecision(14))) * step;
  return Math.min(max, Math.max(min, Number(rounded.toPrecision(14))));
}

// Use the same positive and negative accumulators when finding the axis and drawing stacked bars.
export function intervals(series: Series[], stacked: boolean) {
  const above = series[0]!.values.map(() => 0),
    below = [...above];
  return series.map((s) =>
    s.values.map((value, index) => {
      const side = value < 0 ? below : above;
      const from = stacked ? side[index]! : 0;
      side[index] = from + value;
      return { from, to: from + value };
    }),
  );
}

export function domain(values: number[], zero: boolean) {
  let low = Math.min(...values),
    high = Math.max(...values);
  if (zero) {
    low = Math.min(low, 0);
    high = Math.max(high, 0);
  }
  if (low === high) {
    const room = Math.abs(low) * 0.1 || 1;
    low -= zero ? 0 : room;
    high += room;
  }
  const rough = Math.max(1e-300, (high - low) / 4);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * power >= rough)! * power;
  const min = Math.floor(low / step) * step,
    max = Math.ceil(high / step) * step;
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) =>
    Number((min + i * step).toPrecision(14)),
  );
  return { min, max, ticks };
}

// Nominal annual growth divided by twelve. Deposits occur at the end of each month.
export function simulate({ initial, monthly, years, annualRate }: Growth) {
  const balances = [initial],
    deposits = [initial];
  let balance = initial;
  for (let year = 1; year <= years; year++) {
    for (let month = 1; month <= 12; month++) balance = balance * (1 + annualRate / 1200) + monthly;
    balances.push(balance);
    deposits.push(initial + monthly * 12 * year);
  }
  return {
    balances,
    deposits,
    balance,
    contributed: deposits[years]!,
    growth: balance - deposits[years]!,
  };
}

// The keypad accepts decimal literals and four operators. A trailing % divides that literal by 100.
export function calculate(expression: string, precision = 2): number | string {
  const parts = expression.replace(/=$/, "").split(/([+−×÷])/);
  if (expression.length > 96 || parts.length > 63) return "算式过长";
  let sum = 0,
    product = 0;
  for (let index = 0; index < parts.length; index += 2) {
    const token = parts[index]!;
    if (!/^-?\d+(\.\d*)?%?$/.test(token)) return "待输入";
    const n = Number(token.replace(/%$/, "")) / (token.endsWith("%") ? 100 : 1);
    switch (parts[index - 1] ?? "+") {
      case "÷":
        if (n === 0) return "不能除以零";
        product /= n;
        break;
      case "×":
        product *= n;
        break;
      case "+":
      case "−":
        sum += product;
        product = parts[index - 1] === "−" ? -n : n;
        break;
    }
  }
  if (!Number.isFinite(sum + product) || Math.abs(sum + product) > 1e14) return "结果过大";
  // Shift decimal digits before rounding, so values such as ±1.005 round symmetrically.
  const value = sum + product;
  const [mantissa, exponent] = Math.abs(value).toExponential(14).split("e");
  const shifted = Number(mantissa + "e" + (Number(exponent) + precision));
  if (!Number.isSafeInteger(Math.floor(shifted))) return Number(value.toFixed(precision));
  return (Math.sign(value) * Math.round(shifted)) / 10 ** precision || 0;
}

export function pressKey(input: string, key: string, precision = 2) {
  let text = input;
  const operator = /^[+−×÷]$/;
  if (key === "C") return "0";
  if (key === "⌫") return text.slice(0, -1).replace(/^-$|^$/, "0");
  if (text.endsWith("=")) {
    const last = calculate(text, precision);
    text =
      typeof last === "number" && !/^[\d.]$/.test(key)
        ? last
            .toFixed(precision)
            .replace(/(\.\d*?)0+$/, "$1")
            .replace(/\.$/, "")
        : "0";
  }
  const token = text.split(/[+−×÷]/).at(-1)!;
  const left = text.slice(0, text.length - token.length);
  if (key === "=") return typeof calculate(text, precision) === "number" ? text + "=" : text;
  if (text.length >= 90) return text;
  if (operator.test(key)) return (token && token !== "-" ? text : left.slice(0, -1)) + key;
  if (key === "±") return left + (token.startsWith("-") ? token.slice(1) || "0" : "-" + (token || "0"));
  if (key === "%" && /\d$/.test(text)) return text + "%";
  if (token.endsWith("%")) return text;
  if (key === "." && !token.includes(".")) return text + (token && token !== "-" ? "." : "0.");
  if (/^\d$/.test(key) && token.length < 15) return left + token.replace(/^(-?)0$/, "$1") + key;
  return text;
}

type Values = Record<string, string | number | boolean | string[]>;

export const metricNumber = (n: number, precision = 4) =>
  precision > 0 && n !== 0 && Math.abs(n) < 0.5 * 10 ** -precision
    ? n.toExponential(2)
    : n.toLocaleString("zh-CN", { maximumFractionDigits: precision });
export function metricLabel(n: number, unit = "", precision = 4) {
  return metricNumber(n, precision) + (unit && unit !== "%" ? " " : "") + unit;
}

export function simulationControls(data: Extract<Metrics, { kind: "simulation" }>) {
  const unit = data.unit ?? "元";
  return [
    {
      name: "初始投入",
      min: 0,
      max: Math.min(1e7, Math.max(100000, Math.ceil(data.initial / 50000) * 100000)),
      step: 1000,
      unit,
      start: data.initial,
    },
    {
      name: "每月追加",
      min: 0,
      max: Math.min(1e5, Math.max(5000, Math.ceil(data.monthly / 2500) * 5000)),
      step: 100,
      unit,
      start: data.monthly,
    },
    { name: "年增长率", min: -20, max: 20, step: 0.5, unit: "%", start: data.annualRate },
    { name: "年数", min: 1, max: 40, step: 1, unit: "年", start: data.years },
  ] as const;
}

function invalid(): never {
  throw Error("选择或计算结果与当前组件不匹配，请重新确认");
}
function field(raw: unknown, limits: Limits, start?: number) {
  if (typeof raw !== "number" || (raw !== start && raw !== snap(raw, limits))) invalid();
  return raw;
}

// Reconstruct a canonical answer from the original widget and the user's independent choices.
export function metricAnswer(data: Metrics, v: Values): Values {
  switch (data.kind) {
    case "bar":
    case "line": {
      const series = v.显示序列;
      if (typeof v.选中 !== "string" || !Array.isArray(series)) invalid();
      const index = data.labels.indexOf(v.选中);
      const chosen = data.series.filter((s) => series.includes(s.name));
      if (index < 0 || !chosen.length) invalid();
      const stacked = data.kind === "bar" && data.series.length > 1 && v.排列 === "堆叠";
      return {
        选中: v.选中,
        显示序列: chosen.map((s) => s.name),
        数值: chosen.map((s) => s.name + " " + metricLabel(s.values[index]!, data.unit, 8)),
        ...(data.kind === "bar" ? { 排列: stacked ? "堆叠" : "分组" } : {}),
      };
    }
    case "pie": {
      const chosen = data.slices.find((s) => s.name === v.分类);
      if (!chosen) invalid();
      const total = data.slices.reduce((sum, s) => sum + s.value, 0);
      return {
        分类: chosen.name,
        数值: metricLabel(chosen.value, data.unit, 8),
        占比: metricLabel((100 * chosen.value) / total, "%", 2),
      };
    }
    case "gauge": {
      const target = field(v.目标值, data);
      return {
        目标值: target,
        实际值: metricLabel(data.value, data.unit),
        达标条件: (data.direction === "atMost" ? "≤ " : "≥ ") + metricLabel(target, data.unit),
      };
    }
    case "slider": {
      const n = field(v.取值, data);
      return {
        参数: data.label,
        取值: n,
        ...(data.unit ? { 单位: data.unit } : {}),
        ...(data.rate !== undefined
          ? { 结果: metricLabel((data.base ?? 0) + data.rate * n, data.outputUnit, 6) }
          : {}),
      };
    }
    case "calculator": {
      if (typeof v.算式 !== "string") invalid();
      const precision = data.precision ?? 2;
      const result = calculate(v.算式, precision);
      if (typeof result !== "number") invalid();
      return { 算式: v.算式, 结果: metricLabel(result, data.unit, precision) };
    }
    case "simulation": {
      const [a, b, r, t] = simulationControls(data);
      const initial = field(v.初始投入, a, a.start),
        monthly = field(v.每月追加, b, b.start);
      const annualRate = field(v.年增长率, r, r.start),
        years = field(v.年数, t, t.start);
      const focus = field(v.查看年份, { min: 0, max: years, step: 1 });
      const forecast = simulate({ initial, monthly, annualRate, years: focus });
      return {
        初始投入: initial,
        每月追加: monthly,
        年数: years,
        年增长率: annualRate,
        查看年份: focus,
        累计投入: metricLabel(forecast.contributed, a.unit, 2),
        模拟余额: metricLabel(forecast.balance, a.unit, 2),
      };
    }
  }
}

export function validateMetricsAnswer(widget: { kind: string }, values: Values): void {
  if (!metricsSchema.options.some((s) => s.shape.kind.value === widget.kind)) return;
  const expected = metricAnswer(metricsSchema.parse(widget), values);
  if (Object.keys(values).length !== Object.keys(expected).length) invalid();
  for (const [k, v] of Object.entries(expected)) {
    const actual = values[k];
    if (Array.isArray(v)) {
      if (!Array.isArray(actual) || actual.length !== v.length || !v.every((s, i) => s === actual[i]))
        invalid();
    } else if (v !== actual) invalid();
  }
}
