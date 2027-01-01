// Just data for iui_compose. Both examples run the exact same interpreter as agent cards.
import type { Compose } from "../shared/scene";

export const stay: Compose = {
  surfaceId: "spring-trip",
  title: "京都春日行程",
  nodes: [
    { id: "root", kind: "stack", children: ["summary", "plan", "terms", "pricing", "details"] },
    { id: "summary", kind: "row", children: ["nights", "total", "each"] },
    {
      id: "nights",
      kind: "metric",
      label: "住宿时长",
      unit: "晚",
      expr: "daysBetween(checkin,'2027-04-03')",
    },
    {
      id: "total",
      kind: "metric",
      label: "住宿合计",
      prefix: "¥",
      expr: "nights*rate+weekends*120",
      emphasis: "true",
    },
    { id: "each", kind: "metric", label: "两人人均", prefix: "¥", expr: "total/2" },
    { id: "plan", kind: "row", gap: "wide", children: ["checkin", "itinerary"] },
    {
      id: "checkin",
      kind: "date",
      label: "入住日期",
      min: "2027-03-26",
      max: "2027-04-01",
      value: "2027-03-29",
    },
    {
      id: "itinerary",
      kind: "schedule",
      label: "行程安排",
      rows: [
        { label: "京都住宿", start: "checkin", end: "2027-04-03" },
        { label: "特展开馆", start: "2027-03-27", end: "2027-03-31" },
        { label: "夜间点灯", start: "2027-03-30", end: "2027-04-03" },
      ],
    },
    { id: "feeNote", kind: "let", expr: "weekends>0 ? '，周末另计 '+weekends*120+' 元' : ''" },
    { id: "weekends", kind: "let", expr: "weekendDays(checkin,'2027-04-03')" },
    { id: "rate", kind: "let", expr: "room=='标准房' ? 560 : (room=='庭院房'?720:980)" },
    {
      id: "terms",
      kind: "text",
      style: "note",
      text: "4/3 离店 · {room} ¥{rate}/晚{feeNote}",
    },
    {
      id: "pricing",
      kind: "bar",
      label: "房型比价",
      labels: ["标准房", "庭院房", "套房"],
      series: [
        { name: "合计", values: [560, 720, 980].map((price) => "nights*" + price + "+weekends*120") },
      ],
      filter: "room",
      unit: "元",
    },
    { id: "details", kind: "details", label: "更换房型与计费说明", children: ["room", "note"] },
    { id: "room", kind: "choice", label: "房型", options: ["标准房", "庭院房", "套房"], value: "庭院房" },
    {
      id: "note",
      kind: "text",
      style: "muted",
      text: "只计算一间房，周六、周日入住的每一晚加收 120 元。展览和点灯标注的是开放日期。",
    },
  ],
};

const stores = ["湖滨店", "运河店", "西溪店"];
const revenue = [
  [1280, 1660, 1420, 2210, 1890, 2680, 2450],
  [970, 1520, 1260, 1880, 1690, 2190, 2810],
  [1440, 1330, 1910, 1690, 2410, 2050, 2320],
];
const days = Array.from({ length: 7 }, (_, i) => i + 1);
const between = (i: number) => "lo<=" + i + " && hi>=" + i;
const selected = (i: number) =>
  "branch=='湖滨店'?" +
  revenue[0]![i - 1] +
  ":(branch=='运河店'?" +
  revenue[1]![i - 1] +
  ":" +
  revenue[2]![i - 1] +
  ")";
const rangeSum = (v: (i: number) => string) =>
  days.map((i) => "(" + between(i) + "?" + v(i) + ":0)").join("+");

export const sales: Compose = {
  surfaceId: "store-week",
  title: "五月门店周报",
  nodes: [
    { id: "root", kind: "stack", children: ["summary", "charts", "hint", "controls", "records"] },
    { id: "summary", kind: "row", children: ["sum", "average"] },
    {
      id: "sum",
      kind: "metric",
      label: "所选门店营收",
      expr: rangeSum((i) => "amount" + i),
      prefix: "¥",
      emphasis: "true",
    },
    { id: "average", kind: "metric", label: "日均营收", expr: "round(sum/(hi-lo+1))", prefix: "¥" },
    { id: "charts", kind: "row", gap: "wide", children: ["trend", "regions"] },
    {
      id: "trend",
      kind: "line",
      label: "五月",
      labels: days.map((i) => i + " 日"),
      series: [{ name: "日营收", values: days.map((i) => "amount" + i) }],
      brush: { from: "begin", to: "finish" },
      unit: "元",
      legend: "labels",
    },
    {
      id: "regions",
      kind: "bar",
      label: "各店合计",
      labels: stores,
      series: [{ name: "营收", values: revenue.map((row) => rangeSum((i) => String(row[i - 1]))) }],
      unit: "元",
      filter: "branch",
    },
    {
      id: "hint",
      kind: "text",
      style: "note",
      text: "{branch} · {period}，共 {count} 天。",
    },
    { id: "controls", kind: "details", label: "手动筛选", children: ["branch", "begin", "finish"] },
    { id: "branch", kind: "choice", label: "门店", value: stores[0], options: stores },
    { id: "begin", kind: "slider", label: "区间端点一", min: 1, max: 7, value: 1, step: 1, unit: "日" },
    { id: "finish", kind: "slider", label: "区间端点二", min: 1, max: 7, value: 7, step: 1, unit: "日" },
    { id: "lo", kind: "let", expr: "min(begin,finish)" },
    { id: "hi", kind: "let", expr: "max(begin,finish)" },
    { id: "period", kind: "let", expr: "lo==hi ? '5 月 '+lo+' 日':'5 月 '+lo+' 日至 '+hi+' 日'" },
    { id: "count", kind: "let", expr: "hi-lo+1" },
    ...days.map((i) => ({ id: "amount" + i, kind: "let", expr: selected(i) })),
    { id: "records", kind: "stack", children: ["heading", ...days.map((i) => "day" + i)] },
    { id: "heading", kind: "text", style: "title", text: "{branch}明细" },
    ...days.map((i) => ({
      id: "day" + i,
      kind: "text",
      text: "5 月 " + i + " 日",
      value: "¥{amount" + i + "}",
      when: between(i),
    })),
  ],
};
export const linked = [stay, sales];
