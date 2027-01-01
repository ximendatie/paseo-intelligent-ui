import { type Compose } from "../shared/scene";
const axis = Array.from({ length: 40 }, (_, i) => i + 1);
const inputs = [
  { kind: "slider", id: "seats", label: "团队人数", value: 16, min: 1, max: 40, step: 1, unit: "人" },
  { kind: "slider", id: "rate", label: "按人单价", value: 68, min: 20, max: 150, step: 1, unit: "元" },
  {
    kind: "slider",
    id: "base",
    label: "团队基础费",
    value: 360,
    min: 0,
    max: 1500,
    step: 10,
    unit: "元",
  },
  {
    kind: "slider",
    id: "extra",
    label: "团队每人单价",
    value: 38,
    min: 10,
    max: 100,
    step: 1,
    unit: "元",
  },
];
const prices = [
  { id: "prices", kind: "row", children: ["solo", "team"] },
  {
    id: "solo",
    kind: "metric",
    prefix: "¥",
    label: "按人付费 / 月",
    expr: "seats * rate",
    emphasis: "solo < team",
  },
  {
    id: "team",
    kind: "metric",
    prefix: "¥",
    label: "团队套餐 / 月",
    expr: "base + seats * extra",
    emphasis: "team < solo",
  },
];
const head = [
  ...inputs,
  ...prices,
  { kind: "details", id: "adjust", label: "调整定价", children: ["rate", "base", "extra"] },
];
const result = [
  { kind: "let", id: "savings", expr: "abs(solo-team)*12" },
  { kind: "let", id: "best", expr: "solo < team ? '按人付费' : '团队套餐'" },
  { kind: "let", id: "cutover", expr: "rate > extra ? floor(base/(rate-extra))+1 : 0" },
  {
    kind: "text",
    id: "equal",
    when: "solo == team",
    style: "note",
    text: "两种方案价格相同，每月都是 {solo} 元。",
  },
  {
    kind: "text",
    id: "advice",
    when: "solo != team",
    style: "note",
    text: "选{best}，每年可省 {savings} 元。",
  },
  {
    kind: "line",
    id: "fees",
    cursor: "seats",
    legend: "labels",
    labels: axis.map((i) => i + " 人"),
    series: [
      { name: "按人付费", values: axis.map((i) => i + "*rate") },
      { name: "团队套餐", values: axis.map((i) => "base+" + i + "*extra") },
    ],
    unit: "元",
  },
  {
    kind: "text",
    id: "threshold",
    style: "muted",
    when: "cutover > 0",
    text: "从 {cutover} 人起，团队套餐更便宜。点选折线可同步调整人数。",
  },
  {
    kind: "text",
    id: "never",
    style: "muted",
    when: "cutover == 0",
    text: "当前定价下，团队套餐没有价格优势。",
  },
  { kind: "stack", gap: "tight", id: "hints", children: ["advice", "equal", "threshold", "never"] },
];
const root = { kind: "stack", id: "root", children: ["prices", "fees", "seats", "hints", "adjust"] };
export const subscription: Compose = {
  surfaceId: "plan",
  title: "团队订阅费用",
  nodes: [root, ...head, ...result],
};
export const firstBatch: Compose = {
  surfaceId: "replay",
  title: "团队订阅费用",
  complete: false,
  nodes: [{ ...root, children: ["prices", "seats", "adjust"] }, ...head],
};
export const nextBatch: Compose = {
  surfaceId: "replay",
  mode: "patch",
  expectedVersion: 1,
  complete: true,
  nodes: [root, ...result],
};
export const holiday: Compose = {
  surfaceId: "holiday",
  title: "京都慢旅行",
  nodes: [
    { kind: "stack", id: "root", children: ["spread", "sum", "advice", "options"] },
    { kind: "row", gap: "wide", id: "spread", children: ["photo", "settings"] },
    {
      kind: "widget",
      id: "photo",
      widget: {
        kind: "article",
        title: "傍晚的东山",
        image: "kyoto",
        description: "从清水寺往北，沿途是町屋、茶铺和灯笼。",
        caption: "八坂塔下的石板路",
      },
    },
    { kind: "stack", id: "settings", children: ["nights", "party", "stay", "transfer"] },
    { kind: "slider", id: "nights", label: "住宿晚数", value: 3, min: 1, max: 10, step: 1, unit: "晚" },
    { kind: "slider", id: "party", label: "同行人数", value: 2, min: 1, max: 6, step: 1, unit: "人" },
    { kind: "choice", id: "stay", label: "房型", options: ["标准", "庭院", "套房"], value: "庭院" },
    { kind: "toggle", id: "transfer", label: "包含机场接送", value: false },
    { kind: "let", id: "rate", expr: "stay == '标准' ? 460 : (stay == '庭院' ? 720 : 1160)" },
    { kind: "let", id: "rooms", expr: "ceil(party/2)" },
    { kind: "row", id: "sum", children: ["total", "each"] },
    {
      kind: "metric",
      id: "total",
      label: "预计总费用",
      prefix: "¥",
      expr: "nights*rate*rooms+(transfer?450:0)",
    },
    {
      kind: "metric",
      id: "each",
      label: "人均费用",
      prefix: "¥",
      expr: "round(total/party)",
      emphasis: "true",
    },
    {
      kind: "text",
      id: "advice",
      style: "note",
      text: "{rooms} 间房，每晚 {rate} 元/间。仅计住宿与接送。",
    },
    { kind: "grid", columns: 2, id: "options", children: ["longer", "cheaper"] },
    { kind: "button", id: "longer", label: "多住一晚", target: "nights", expr: "min(nights+1,10)" },
    { kind: "button", id: "cheaper", label: "改选标准房", target: "stay", expr: "'标准'" },
  ],
};
export const demos = [subscription, holiday, firstBatch];
