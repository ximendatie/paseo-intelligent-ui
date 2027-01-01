import { z } from "zod";
import { compileFormula, isFormulaName, type Scalar } from "./formula";
import { dayIndex, isDate } from "./dates";
import { preflight } from "./preflight";
import { snap } from "./metrics";
import { scopeSchema } from "./task";
import { widgets } from "./widgets";

const text = (n: number) => z.string().trim().min(1).max(n);
const id = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/, "节点 id 需以字母开头，只用英文字母、数字、下划线，不能用连字符")
  .refine((s) => !Object.hasOwn(Object.prototype, s), "不可使用保留名称");
const label = text(56).refine((s) => !s.startsWith("__") && !Object.hasOwn(Object.prototype, s));
const expr = text(512),
  unit = z.string().max(14).optional();
const value = z.number().min(-1e9).max(1e9);
const base = { id, when: expr.optional() };
const group = {
  ...base,
  children: z.array(id).min(1).max(32),
  gap: z.enum(["tight", "normal", "wide"]).optional(),
};
const unique = (a: string[]) => a.length === new Set(a).size;
const date = z.string().refine(isDate, "请使用有效的 YYYY-MM-DD 日期");
const chart = {
  ...base,
  label: label.optional(),
  unit,
  labels: z.array(text(36)).min(2).max(48).refine(unique),
  series: z
    .array(
      z.strictObject({
        name: text(32),
        values: z
          .array(z.union([expr, value]))
          .min(2)
          .max(48),
      }),
    )
    .min(1)
    .max(5),
  cursor: id.optional(),
  legend: z.enum(["values", "labels"]).optional(),
};
export const nodeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...group, kind: z.literal("stack") }),
  z.strictObject({ ...group, kind: z.literal("row") }),
  z.strictObject({ ...group, kind: z.literal("grid"), columns: z.number().int().min(2).max(4) }),
  z.strictObject({ ...group, kind: z.literal("details"), label, open: z.boolean().optional() }),
  z.strictObject({ ...base, kind: z.literal("divider") }),
  z.strictObject({ id, kind: z.literal("let"), expr }),
  z.strictObject({
    ...base,
    kind: z.literal("text"),
    text: text(600),
    value: text(100).optional(),
    style: z.enum(["title", "body", "muted", "note"]).optional(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("metric"),
    label,
    expr,
    unit,
    prefix: z.string().max(10).optional(),
    digits: z.number().int().min(0).max(6).optional(),
    emphasis: expr.optional(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("slider"),
    label,
    unit,
    min: value,
    max: value,
    step: value.positive(),
    value,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("choice"),
    label,
    options: z.array(text(40)).min(2).max(8).refine(unique),
    value: text(40),
  }),
  z.strictObject({ ...base, kind: z.literal("toggle"), label, value: z.boolean() }),
  z.strictObject({ ...base, kind: z.literal("button"), label, target: id, expr }),
  z.strictObject({ ...base, kind: z.literal("date"), label, min: date, max: date, value: date }),
  z.strictObject({
    ...base,
    kind: z.literal("schedule"),
    label,
    rows: z
      .array(
        z.strictObject({
          label,
          start: z.union([date, id]),
          end: z.union([date, id]),
        }),
      )
      .min(1)
      .max(12),
  }),
  z.strictObject({ ...chart, kind: z.literal("bar"), filter: id.optional() }),
  z.strictObject({
    ...chart,
    kind: z.literal("line"),
    brush: z.strictObject({ from: id, to: id }).optional(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("widget"),
    widget: widgets.refine((w) => w.kind !== "app", "沙箱需单独启动"),
  }),
]);
export type Part = z.infer<typeof nodeSchema>;
const nodeBatch = z.array(nodeSchema).max(80);
export type Control = Extract<Part, { kind: "slider" | "choice" | "toggle" | "date" }>;
export const isControl = (n: Part): n is Control =>
  n.kind === "slider" || n.kind === "toggle" || n.kind === "choice" || n.kind === "date";
export type Inputs = Record<string, Scalar>;
const sceneBase = z.strictObject({
  kind: z.literal("scene"),
  title: text(90),
  nodes: z.array(nodeSchema).min(1).max(80),
  complete: z.boolean(),
  generation: z.number().int().positive(),
  // Only created by the host from validated confirmations, never in composeInput.
  saved: z.record(id, z.union([value, z.boolean(), text(40)])).optional(),
});
export type Scene = z.infer<typeof sceneBase>;
export const composeInput = z.strictObject({
  surfaceId: scopeSchema.shape.taskId,
  title: text(90).optional(),
  expectedVersion: z.number().int().positive().optional().describe("只在更新时传当前版本，新建省略"),
  mode: z.enum(["patch", "replace"]).optional(),
  complete: z.boolean().optional().describe("false 允许先交互，最后一批置 true 才能确认"),
  nodes: z.array(z.looseObject({ id, kind: text(20) })).max(80),
  remove: z.array(id).max(80).optional(),
});
export type Compose = z.infer<typeof composeInput>;
export const byId = (scene: Scene) => new Map(scene.nodes.map((n) => [n.id, n]));
// Keep a structural location separate from the human-readable error text.
// A node may have a different index in a patch than in the merged layout.
export class LocatedError extends Error {
  constructor(
    message: string,
    readonly node: string,
    readonly path: (string | number)[],
  ) {
    super(message);
  }
}
function ensure(
  condition: unknown,
  message: string,
  node?: Part,
  ...path: (string | number)[]
): asserts condition {
  if (!condition) {
    if (node) throw new LocatedError(message, node.id, path);
    throw Error(message);
  }
}
export function allowed(n: Control, v: unknown): v is Scalar {
  if (n.kind === "date") return isDate(v) && n.min <= v && v <= n.max;
  if (n.kind === "toggle") return typeof v === "boolean";
  if (n.kind === "choice") return typeof v === "string" && n.options.includes(v);
  return typeof v === "number" && Number.isFinite(v) && v >= n.min && v <= n.max && snap(v, n) === v;
}
const interpolate = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;
export const describe = (s: string, env: Inputs) =>
  s.replace(interpolate, (_, key: string) => {
    const v = env[key];
    return typeof v === "number"
      ? v.toLocaleString("zh-CN", { maximumFractionDigits: 4 })
      : typeof v === "boolean"
        ? v
          ? "是"
          : "否"
        : String(v);
  });
function inspect(scene: Scene) {
  const parts = byId(scene),
    root = parts.get("root");
  for (const key of Object.keys(scene.saved ?? {})) {
    const n = parts.get(key);
    ensure(n && isControl(n) && allowed(n, scene.saved![key]), "已确认值与控件不匹配");
  }
  ensure(parts.size === scene.nodes.length, "节点 id 重复");
  ensure(
    root?.kind === "stack" && !root.when,
    "需要一个 id 为 root 的 stack 容器",
    root,
    root?.kind === "stack" ? "when" : "kind",
  );
  const visited = new Set<string>(),
    labels = new Set<string>();
  function walk(node: Part, depth: number, hidden: boolean) {
    ensure(!visited.has(node.id) && depth <= 9, "布局含循环、重复节点或嵌套过深", node, "id");
    visited.add(node.id);
    if (isControl(node)) {
      ensure(!hidden && !node.when, "输入控件应始终可见，请仅对结果设置条件", node, "when");
      ensure(!labels.has(node.label), "输入名称不能重复", node, "label");
      labels.add(node.label);
      if (node.kind === "slider")
        ensure(
          node.min < node.max &&
            node.step <= node.max - node.min &&
            (node.max - node.min) / node.step <= 1e6,
          "滑块范围或步长有误",
          node,
          "step",
        );
      ensure(allowed(node, node.value), "控件初始值不合法 " + node.id, node, "value");
    }
    if ("children" in node)
      for (const [i, child] of node.children.entries()) {
        const n = parts.get(child);
        ensure(n, "找不到子节点 " + child, node, "children", i);
        ensure(!visited.has(child), "布局含循环或重复节点", node, "children", i);
        walk(n, depth + 1, hidden || !!node.when);
      }
  }
  walk(root, 0, false);
  let cells = 0,
    embeds = 0;
  for (const n of scene.nodes) {
    ensure(visited.has(n.id) || n.kind === "let", "存在未连接的节点 " + n.id, n, "id");
    if (n.kind === "widget") ensure(++embeds <= 6, "最多嵌入 6 个已有组件");
    if (isControl(n) || n.kind === "let" || n.kind === "metric")
      ensure(isFormulaName(n.id), "请更换保留标识 " + n.id, n, "id");
    if (n.kind === "button")
      ensure(
        scene.nodes.some((t) => t.id === n.target && isControl(t)),
        "按钮指向未知输入",
        n,
        "target",
      );
    if (n.kind === "date")
      ensure(
        n.min <= n.max && dayIndex(n.max) - dayIndex(n.min) <= 3660,
        "日期范围需有序且跨度不超过 3660 天",
        n,
        "max",
      );
    if (n.kind === "schedule") {
      const bounds = (ref: string, i: number, side: string) => {
        if (isDate(ref)) return { min: ref, max: ref };
        const field = parts.get(ref);
        ensure(field?.kind === "date", "排期需要 ISO 日期或日期控件 id", n, "rows", i, side);
        return field;
      };
      let left = Infinity,
        right = -Infinity;
      for (const [i, row] of n.rows.entries()) {
        const a = bounds(row.start, i, "start"),
          b = bounds(row.end, i, "end");
        ensure(a.max < b.min, "最晚开始日期须早于最早结束日期", n, "rows", i, "end");
        left = Math.min(left, dayIndex(a.min));
        right = Math.max(right, dayIndex(b.max));
      }
      ensure(right - left <= 62, "甘特图跨度不能超过 62 天", n, "rows");
    }
    if (n.kind === "line" && n.brush) {
      ensure(
        !n.cursor && n.brush.from !== n.brush.to,
        "框选需要两个独立滑块且不可与游标同时使用",
        n,
        "brush",
      );
      const first = parts.get(n.brush.from);
      for (const key of ["from", "to"] as const) {
        const field = parts.get(n.brush[key]);
        ensure(
          field?.kind === "slider" &&
            first?.kind === "slider" &&
            field.min === first.min &&
            Number.isInteger(field.min) &&
            field.step === 1 &&
            field.max - field.min === n.labels.length - 1,
          "框选滑块需同范围、步长 1，取值数等于标签数",
          n,
          "brush",
          key,
        );
      }
    }
    if (n.kind === "bar" && n.filter) {
      const field = parts.get(n.filter);
      ensure(
        !n.cursor &&
          field?.kind === "choice" &&
          field.options.length === n.labels.length &&
          field.options.every((v, i) => v === n.labels[i]),
        "柱图筛选需绑定顺序一致的选项且不可与游标同时使用",
        n,
        "filter",
      );
    }
    if (n.kind === "bar" || n.kind === "line") {
      cells += n.series.length * n.labels.length;
      ensure(
        cells <= 480 &&
          unique(n.series.map((s) => s.name)) &&
          n.series.every((s) => s.values.length === n.labels.length),
        "检查数据数量、序列名称与图表标签",
        n,
        "series",
      );
      if (n.cursor) {
        const link = parts.get(n.cursor);
        ensure(
          link?.kind === "slider" &&
            Number.isInteger(link.min) &&
            link.step === 1 &&
            link.max - link.min + 1 === n.labels.length,
          "图表游标须绑定与标签数量一致的整数滑块",
          n,
          "cursor",
        );
      }
    }
  }
}
export type Computed = {
  env: Inputs;
  hidden: Set<string>;
  highlight: Set<string>;
  plots: Map<string, { name: string; values: number[] }[]>;
  answer: Inputs;
};
export function compute(scene: Scene, edits: Inputs = {}): Computed {
  const env: Inputs = Object.create(null),
    answer: Inputs = Object.create(null),
    hidden = new Set<string>(),
    highlight = new Set<string>();
  const defs = new Map<string, string>(),
    busy = new Set<string>(),
    plots: Computed["plots"] = new Map();
  for (const n of scene.nodes) {
    if (isControl(n)) {
      const v = Object.hasOwn(edits, n.id) ? edits[n.id] : (scene.saved?.[n.id] ?? n.value);
      ensure(allowed(n, v), "输入不符合当前范围 " + n.label);
      env[n.id] = v;
      answer[n.label] = v;
    }
    if (n.kind === "let" || n.kind === "metric") defs.set(n.id, n.expr);
  }
  function resolve(key: string) {
    if (Object.hasOwn(env, key)) return;
    const source = defs.get(key);
    ensure(source, "找不到变量 " + key);
    ensure(!busy.has(key), "公式循环引用 " + key);
    busy.add(key);
    env[key] = located(key, "expr", () => run(source));
    busy.delete(key);
  }
  function run(source: string): Scalar {
    const f = compileFormula(source);
    for (const k of f.refs) resolve(k);
    return f.run(env);
  }
  function located<T>(node: string, field: string, evaluate: () => T, ...rest: (number | string)[]): T {
    try {
      return evaluate();
    } catch (e) {
      if (e instanceof LocatedError) throw e;
      throw new LocatedError(e instanceof Error ? e.message : "公式无效", node, [field, ...rest]);
    }
  }
  function flag(s: string) {
    const v = run(s);
    ensure(typeof v === "boolean", "条件应返回布尔值");
    return v;
  }
  for (const k of defs.keys()) resolve(k);
  for (const n of scene.nodes) {
    if ("when" in n && n.when && !located(n.id, "when", () => flag(n.when!))) hidden.add(n.id);
    if (n.kind === "text")
      for (const field of ["text", "value"] as const)
        for (const m of (n[field] ?? "").matchAll(interpolate))
          located(n.id, field, () => resolve(m[1]!));
    if (n.kind === "metric" && n.emphasis && located(n.id, "emphasis", () => flag(n.emphasis!)))
      highlight.add(n.id);
    if (n.kind === "button")
      located(n.id, "expr", () => {
        for (const k of compileFormula(n.expr).refs) resolve(k);
      });
    if (n.kind === "line" || n.kind === "bar") {
      plots.set(
        n.id,
        n.series.map((s, i) => ({
          name: s.name,
          values: s.values.map((f, j) => {
            const v = typeof f === "number" ? f : located(n.id, "series", () => run(f), i, "values", j);
            ensure(
              typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e12,
              "图表需要有限数值",
              n,
              "series",
              i,
              "values",
              j,
            );
            return v;
          }),
        })),
      );
    }
  }
  return { env, hidden, highlight, plots, answer };
}
export const sceneSchema = sceneBase.superRefine((scene, ctx) => {
  try {
    inspect(scene);
    compute(scene);
  } catch (e) {
    const path =
      e instanceof LocatedError
        ? ["nodes", scene.nodes.findIndex((n) => n.id === e.node), ...e.path]
        : ["nodes"];
    ctx.addIssue({ code: "custom", path, message: e instanceof Error ? e.message : "界面定义不完整" });
  }
});
export function assemble(
  old: Scene | undefined,
  input: Compose,
  version: number,
  confirmed?: Inputs,
): Scene {
  const patch = input.mode === "patch";
  if (patch) ensure(old, "首次创建不能使用 patch");
  else ensure(!input.remove?.length, "仅 patch 支持移除节点");
  const nodes = new Map((patch ? old!.nodes : []).map((n) => [n.id, n]));
  const batch = new Set(input.remove ?? []);
  ensure(batch.size === (input.remove?.length ?? 0), "移除列表重复");
  for (const k of batch) ensure(nodes.delete(k), "找不到要移除的节点 " + k);
  const parsed = nodeBatch.safeParse(input.nodes);
  if (!parsed.success)
    throw new z.ZodRealError(
      parsed.error.issues.map((issue) => ({ ...issue, path: ["nodes", ...issue.path] })),
    );
  for (const [index, n] of parsed.data.entries()) {
    if (batch.has(n.id))
      throw new z.ZodRealError([
        { code: "custom", message: "同一批不能重复写节点", path: ["nodes", index, "id"] },
      ]);
    batch.add(n.id);
    nodes.set(n.id, n);
  }
  const title = input.title ?? (patch ? old!.title : undefined);
  ensure(title, "创建界面需要标题");
  const out: Scene = {
    kind: "scene",
    title,
    nodes: [...nodes.values()],
    complete: input.complete ?? (patch ? old!.complete : true),
    generation: patch ? old!.generation : version,
  };
  if (patch && old && (confirmed || old.saved)) {
    const saved = reconcile(old, out, confirmed ?? old.saved!);
    if (Object.keys(saved).length) out.saved = saved;
  }
  ensure(JSON.stringify(out).length <= 98000, "合并后内容过长");
  try {
    const parsed = sceneSchema.parse(out);
    preflight(parsed);
    return parsed;
  } catch (error) {
    if (!patch || !(error instanceof z.ZodError)) throw error;
    throw new z.ZodRealError(
      error.issues.map((issue) => {
        const [head, index, ...rest] = issue.path;
        if (head !== "nodes" || typeof index !== "number") return issue;
        const target = out.nodes[index]?.id;
        const changed = input.nodes.findIndex((n) => n.id === target);
        return {
          ...issue,
          path:
            changed === -1
              ? ["existing", "nodes", old!.nodes.findIndex((n) => n.id === target), ...rest]
              : ["nodes", changed, ...rest],
        };
      }),
    );
  }
}
export function reconcile(old: Scene, current: Scene, values: Inputs) {
  const next: Inputs = {},
    before = byId(old);
  if (current.generation === old.generation)
    for (const n of current.nodes) {
      const prev = before.get(n.id);
      const v = values[n.id];
      if (
        isControl(n) &&
        prev?.kind === n.kind &&
        prev.label === n.label &&
        (n.kind !== "slider" || (prev.kind === "slider" && prev.unit === n.unit)) &&
        allowed(n, v)
      )
        next[n.id] = v;
    }
  return next;
}
export function validateSceneAnswer(scene: Scene, raw: Record<string, unknown>) {
  ensure(scene.complete, "界面还在生成");
  const edits: Inputs = {};
  for (const n of scene.nodes)
    if (isControl(n)) {
      ensure(Object.hasOwn(raw, n.label), "缺少输入 " + n.label);
      const v = raw[n.label];
      ensure(allowed(n, v), "请核对 " + n.label);
      edits[n.id] = v;
    }
  ensure(
    Object.keys(edits).length > 0 && Object.keys(edits).length === Object.keys(raw).length,
    "选择内容不匹配",
  );
  compute(scene, edits);
  return edits;
}

// A compact model-facing reference. Nested Zod schemas stay out of the tool list.
export function sceneCatalog() {
  return {
    tool: "iui_compose",
    usage:
      "首次传 surfaceId、title、nodes，省略 expectedVersion。nodes 为扁平对象数组，每项必填 id 和 kind，字段平铺。id 建议用短小的英文字母，字母开头，只允许字母、数字和下划线，禁用连字符。第一项是 id=root、kind=stack 的根容器，children 只写子节点 id 字符串。每个可见子节点恰好被一个父节点引用。变量直接写 id，无需 $。每批都须能独立渲染。优先使用最少节点，只展示用户需要的结果，简单算式直接写在 metric.expr，不要附加多余指标。",
    updates:
      "可先传 complete:false 展示可操作的第一批。用相同 surfaceId、当前 expectedVersion、mode:'patch' 和完整的改动节点替换同 id 节点，可用 remove 删除 id。最后 complete:true。省略 mode 则完整重建。只会回传用户预览后确认的输入标签和值。",
    nodes: [
      "stack / row / grid / details: children 为 id 数组，gap? tight|normal|wide。grid 要 columns 2–4，details 要 label，open? 布尔。",
      "slider: label,min,max,step,value,unit?。choice: label,options 字符串数组,value 字符串。toggle: label,value 布尔。输入不可隐藏，label 须唯一。",
      'let: expr 仅计算。metric: label,expr,unit?,prefix?,digits?,emphasis?。expr 必须是公式字符串，emphasis 和 when 必须是返回布尔值的公式字符串，如 "amount > 0"，不可传布尔字面量。可通过 id 引用结果。',
      "text: text 和右侧 value? 字符串内可插入 {id}，style? title|body|muted|note。divider 分隔。结果支持 when 条件公式。",
      "button: label,target 输入 id,expr 用于为输入赋新值。line / bar: labels 为 2–48 个不同的标签，series 为 [{name,values:[数字或公式字符串]}]，每组 values 与 labels 等长。label?,unit?,cursor? 必须是对应整数滑块的 id，步长为 1，取值数量等于标签数。legend? labels 仅显示图例名。",
      "date: label 表示名称，min,max,value 为 YYYY-MM-DD。schedule: label,rows 为 [{label,start,end}]，起止为 date 控件 id 或 YYYY-MM-DD，右端不含，起止可选范围不能相交，总跨度不超过 62 天。拖动更新关联日期。",
      "line 可加 brush:{from,to} 绑定两个同范围整数滑块 id，步长 1，取值数等于标签数，区间公式用 min 和 max 归一化。bar 可加 filter 绑定与标签选项完全相同的 choice id。这些操作与 cursor 互斥。",
      "widget: widget 为 iui_catalog 指定的已有组件（app 除外）。嵌入项目独立操作，不参与回传。",
    ],
    formulas:
      "算术 + - * / %，比较 < > <= >= == !=，&& || !，三元条件，字符串，布尔，min/max/round/ceil/floor/abs/pow，daysBetween(起日,止日) 返回相差天数，weekendDays(起日,止日) 统计周末天数（止日不计），addDays(日期,整数) 返回日期文本。固定常量直接写在算式中，不增加输入。向下取整用 floor，四舍五入用 round。禁止脚本与外部调用。",
    example: {
      surfaceId: "team",
      title: "团队月费",
      nodes: [
        { id: "root", kind: "stack", children: ["seats", "cost"] },
        {
          id: "seats",
          kind: "slider",
          label: "团队人数",
          min: 1,
          max: 40,
          step: 1,
          value: 12,
          unit: "人",
        },
        { id: "cost", kind: "metric", label: "每月合计", expr: "seats*68", unit: "元" },
      ],
    },
  };
}
