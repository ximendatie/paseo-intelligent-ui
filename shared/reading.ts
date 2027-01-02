import { z } from "zod";

const text = (length: number) => z.string().trim().min(1).max(length);
const title = text(90);
const value = z.union([text(120), z.number()]);
const card = z.strictObject({
  kind: z.literal("card"),
  title,
  body: text(4000),
  facts: z
    .array(z.strictObject({ label: text(48), value }))
    .min(1)
    .max(8)
    .optional(),
  detail: text(4000).optional(),
});
const item = z.strictObject({
  title: text(180),
  detail: text(1200).optional(),
  value: value.optional(),
  tone: z.enum(["neutral", "good", "warn", "bad", "info"]).optional(),
});
const list = z.strictObject({
  kind: z.literal("list"),
  title,
  items: z.array(item).min(1).max(48),
});

const cell = z.union([z.string().max(600), z.number(), z.boolean(), z.null()]);
type Cell = z.infer<typeof cell>;
const rows = z.array(z.array(cell).min(1).max(10)).min(1).max(100);
const columns = z.array(text(64));
function checkRows(data: { columns: string[]; rows: Cell[][] }, ctx: z.RefinementCtx) {
  if (new Set(data.columns).size !== data.columns.length) {
    ctx.addIssue({ code: "custom", path: ["columns"], message: "列名不能重复" });
  }
  data.rows.forEach((row, i) => {
    if (row.length !== data.columns.length) {
      ctx.addIssue({ code: "custom", path: ["rows", i], message: "请让每行与列数一致，缺项用 null 表示" });
    }
  });
}
const table = z
  .strictObject({
    kind: z.literal("table"),
    title,
    columns: columns.min(1).max(10),
    rows,
  })
  .superRefine(checkRows);
const comparison = z
  .strictObject({
    kind: z.literal("comparison"),
    title,
    columns: columns.min(3).max(7).describe("第一列为比较维度，后面每列一个方案"),
    rows,
    recommended: z.number().int().min(1).max(6).describe("可选的推荐方案列，第一种方案为 1").optional(),
  })
  .superRefine(checkRows)
  .refine((w) => w.recommended === undefined || w.recommended < w.columns.length, {
    message: "推荐列必须是已有的方案",
    path: ["recommended"],
  });

const id = text(48);
const flow = z
  .strictObject({
    kind: z.literal("flow"),
    title,
    nodes: z
      .array(z.strictObject({ id, label: text(80), detail: text(600).optional() }))
      .min(2)
      .max(18),
    edges: z
      .array(z.strictObject({ from: id, to: id, label: text(80).optional() }))
      .min(1)
      .max(36),
  })
  .superRefine(({ nodes, edges }, ctx) => {
    const ids = new Set(nodes.map((n) => n.id));
    if (ids.size !== nodes.length)
      ctx.addIssue({ code: "custom", path: ["nodes"], message: "节点标识必须唯一" });
    const seen = new Set<string>();
    edges.forEach(({ from, to, label }, i) => {
      const path = ["edges", i];
      if (!ids.has(from) || !ids.has(to))
        ctx.addIssue({ code: "custom", path, message: "连线两端必须引用已有节点" });
      const key = JSON.stringify([from, to, label]);
      if (seen.has(key)) ctx.addIssue({ code: "custom", path, message: "相同连线请只填一次" });
      seen.add(key);
    });
  });

// References are inert labels. Neither widget resolves the path or opens links.
const path = text(360).refine(
  (v) => !/[\x00-\x1f\x7f]/.test(v) && !/^[a-z][a-z0-9+.\-]*:/i.test(v),
  "请提供文件路径而非链接",
);
const line = z.number().int().min(1).max(10000000);
const snippet = z.strictObject({
  kind: z.literal("snippet"),
  title,
  code: z
    .string()
    .min(1)
    .max(16000)
    .refine((v) => !!v.trim() && v.split(/\r\n?|\n/).length <= 300, "代码不能为空，最多 300 行")
    .describe("直接传入代码文本，组件不会读取文件或执行代码"),
  language: text(40).optional(),
  path: path.optional(),
  startLine: line.optional(),
});
const file = z
  .strictObject({
    kind: z.literal("file"),
    title,
    path: path.describe("文件路径仅作展示，不会读取磁盘"),
    line: line.optional(),
    endLine: line.optional(),
    note: text(1200).optional(),
  })
  .refine((w) => w.endLine === undefined || (w.line !== undefined && w.line <= w.endLine), {
    message: "填写结束行时也需填写起始行，且结束行不小于起始行",
    path: ["endLine"],
  });

export const readingSchema = z.discriminatedUnion("kind", [
  card,
  list,
  table,
  comparison,
  flow,
  snippet,
  file,
]);
export type Reading = z.infer<typeof readingSchema>;
export function isReadingKind(kind: string): kind is Reading["kind"] {
  return readingSchema.options.some((o) => o.shape.kind.value === kind);
}

export type Sort = { column: number; descending: boolean };
export function sortedRows(rows: Cell[][], sort?: Sort) {
  if (!sort) return rows;
  const { column, descending } = sort;
  return [...rows].sort((a, b) => {
    const x = a[column],
      y = b[column];
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    const result =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), "zh-CN", { numeric: true });
    return descending ? -result : result;
  });
}

export const readingExamples: Reading[] = [
  {
    kind: "card",
    title: "春日设计共创会",
    body: "周六上午在湖畔书店见。我们会一起拆解一款产品，再用纸笔做出第一版原型。",
    facts: [
      { label: "日期", value: "3 月 20 日" },
      { label: "时间", value: "10:00 – 12:00" },
      { label: "剩余名额", value: "4 席" },
    ],
    detail: "从书店东门进入，沿楼梯上到二层。现场备有纸笔，请带一件希望改进的日常用品。",
  },
  {
    kind: "list",
    title: "工作坊筹备清单",
    items: [
      { title: "场地预订", value: "已确认", tone: "good", detail: "湖畔书店二楼，含投影和 4 张长桌。" },
      {
        title: "印刷材料",
        value: "待校对",
        tone: "warn",
        detail: "每组一份案例集和两张原型纸，送印前检查出血边距。",
      },
      {
        title: "学员邀请",
        value: "12 / 16",
        tone: "info",
        detail: "周四前确认剩余席位，按报名顺序通知候补。",
      },
      { title: "现场摄影", value: "待安排", detail: "请提前告知参与者拍摄范围。" },
    ],
  },
  {
    kind: "table",
    title: "门店周报（单位：元）",
    columns: ["门店", "订单量", "客单价", "销售额"],
    rows: [
      ["湖滨店", 126, 58, 7308],
      ["运河店", 105, 54, 5670],
      ["西山店", 88, 63, 5544],
      ["城南店", 142, 49, 6958],
      ["书院店", 96, 61, 5856],
    ],
  },
  {
    kind: "comparison",
    title: "三种通勤方式",
    columns: ["维度", "公交", "骑行", "地铁"],
    recommended: 2,
    rows: [
      ["单程用时", "36 分钟", "22 分钟", "28 分钟"],
      ["单程费用", "2 元", "1.5 元", "4 元"],
      ["换乘", "1 次", "无需", "无需"],
      ["适合场景", "雨天出行", "天气晴朗", "准时到达"],
      ["到站步行", "5 分钟", "2 分钟", "8 分钟"],
      ["需要预约", "无需", "无需", "无需"],
    ],
  },
  {
    kind: "flow",
    title: "订单如何发货",
    nodes: [
      { id: "order", label: "提交订单", detail: "记录商品和收件地址，生成订单编号。" },
      { id: "stock", label: "核对库存", detail: "按仓库检查可售库存，避免重复分配。" },
      { id: "send", label: "打包发货", detail: "分配运单号，更新配送状态。" },
      { id: "notify", label: "通知补货", detail: "发送预计到货时间，等待买家确认。" },
    ],
    edges: [
      { from: "order", to: "stock" },
      { from: "stock", to: "send", label: "有货" },
      { from: "stock", to: "notify", label: "缺货" },
    ],
  },
  {
    kind: "snippet",
    title: "计算剩余席位",
    path: "src/workshop.ts",
    language: "TypeScript",
    startLine: 12,
    code: "export function available(\n  capacity: number,\n  reserved: number,\n) {\n  return Math.max(0, capacity - reserved);\n}\n\nexport function isFull(capacity: number, reserved: number) {\n  return available(capacity, reserved) === 0;\n}",
  },
  {
    kind: "file",
    title: "报名规则在哪里",
    path: "src/workshops/registration/capacity.ts",
    line: 12,
    endLine: 26,
    note: "在这里核对名额、候补和取消报名时的处理逻辑。",
  },
];
