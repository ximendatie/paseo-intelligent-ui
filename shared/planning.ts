import { z } from "zod";

// Calendar cells represent civil dates. UTC arithmetic keeps DST and client time zones out of the model.
const DAY = 86_400_000;
export function validDate(iso: string) {
  if (!/^(19|20|21)\d{2}-\d{2}-\d{2}$/.test(iso)) return false;
  const stamp = Date.parse(iso + "T00:00:00Z");
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === iso;
}
export const dayNumber = (iso: string) => Date.parse(iso + "T00:00:00Z") / DAY;
const fromDay = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
export const shiftDay = (iso: string, offset: number) => fromDay(dayNumber(iso) + offset);
export function shiftMonth(month: string, offset: number) {
  const start = new Date(month + "-01T00:00:00Z");
  start.setUTCMonth(start.getUTCMonth() + offset);
  return start.toISOString().slice(0, 7);
}
export function monthCells(month: string) {
  const first = month + "-01";
  const mondayOffset = (new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7;
  const count = dayNumber(shiftMonth(month, 1) + "-01") - dayNumber(first);
  return Array.from({ length: Math.ceil((mondayOffset + count) / 7) * 7 }, (_, i) =>
    i < mondayOffset || i >= mondayOffset + count ? null : shiftDay(first, i - mondayOffset),
  );
}

const text = (max: number) => z.string().trim().min(1).max(max);
const title = text(80);
const label = text(40).refine(
  (s) => !s.startsWith("_") && !Object.hasOwn(Object.prototype, s),
  "名称不能使用保留字段",
);
const date = z.string().refine(validDate, "需要 1900 至 2199 年内的有效日期 YYYY-MM-DD");
const unique = (xs: readonly string[]) => new Set(xs).size === xs.length;
const uniqueTitles = (rows: { title: string }[]) => unique(rows.map((x) => x.title));
const owner = text(28).optional();
const period = z
  .strictObject({ title: label, start: date, end: date, progress: z.number().int().min(0).max(100), owner })
  .refine((t) => t.start <= t.end, "结束日期早于开始日期");
const gantt = z.strictObject({
  kind: z.literal("gantt"),
  title,
  tasks: z.array(period).min(1).max(16).refine(uniqueTitles, "任务标题需唯一"),
});
const calendar = z.strictObject({
  kind: z.literal("calendar"),
  title,
  month: z.string().refine((s) => validDate(s + "-01"), "月份应为 YYYY-MM"),
  events: z
    .array(
      z.strictObject({
        date,
        title,
        time: z
          .string()
          .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        detail: text(120).optional(),
      }),
    )
    .max(90),
});
const board = z
  .strictObject({
    kind: z.literal("board"),
    title,
    columns: z.array(text(20)).min(2).max(5).refine(unique, "列名需唯一"),
    cards: z
      .array(
        z.strictObject({
          title: label,
          column: text(20),
          owner,
          tag: text(12).optional(),
          priority: z.enum(["high", "normal", "low"]).optional(),
        }),
      )
      .min(1)
      .max(24)
      .refine(uniqueTitles, "卡片标题需唯一"),
  })
  .refine((b) => b.cards.every((t) => b.columns.includes(t.column)), "卡片指向未知列");
const timeline = z.strictObject({
  kind: z.literal("timeline"),
  title,
  items: z
    .array(
      z.strictObject({
        title: label,
        date,
        detail: text(320).optional(),
        owner,
        status: z.enum(["done", "active", "planned"]),
      }),
    )
    .min(1)
    .max(24)
    .refine(uniqueTitles, "节点标题需唯一"),
});

const field = { label, required: z.boolean().optional() };
const input = z.discriminatedUnion("type", [
  z.strictObject({ ...field, type: z.enum(["text", "textarea"]), placeholder: text(100).optional() }),
  z.strictObject({
    ...field,
    type: z.literal("select"),
    options: z.array(text(42)).min(2).max(18).refine(unique, "选项需唯一"),
  }),
  z.strictObject({ ...field, type: z.literal("date") }),
  z.strictObject({ ...field, type: z.literal("rating") }),
  z
    .strictObject({
      ...field,
      type: z.literal("number"),
      min: z.number().optional(),
      max: z.number().optional(),
    })
    .refine((f) => f.min === undefined || f.max === undefined || f.min <= f.max, "数值下限大于上限"),
]);
const form = z.strictObject({
  kind: z.literal("form"),
  title,
  fields: z
    .array(input)
    .min(1)
    .max(12)
    .refine((fs) => unique(fs.map((f) => f.label)), "字段名称需唯一"),
});
const decision = z
  .strictObject({
    kind: z.literal("decision"),
    title,
    criteria: z
      .array(
        z.strictObject({
          label: label.refine((s) => s !== "推荐方案" && s !== "我的选择"),
          weight: z.number().int().min(0).max(10),
        }),
      )
      .min(2)
      .max(8)
      .refine(
        (g) => unique(g.map((x) => x.label)) && g.some((x) => x.weight > 0),
        "评价维度不能重复，权重不能全为零",
      ),
    options: z
      .array(
        z.strictObject({
          title: label,
          detail: text(140).optional(),
          scores: z.array(z.number().min(0).max(10)).min(2).max(8),
        }),
      )
      .min(2)
      .max(5)
      .refine(uniqueTitles, "方案标题需唯一"),
  })
  .refine(
    (d) => d.options.every((o) => o.scores.length === d.criteria.length),
    "每种方案都要按维度顺序给出 0–10 分",
  );

export const planningSchema = z.discriminatedUnion("kind", [
  gantt,
  calendar,
  board,
  timeline,
  form,
  decision,
]);
export type Planning = z.infer<typeof planningSchema>;
export type Plan<K extends Planning["kind"]> = Extract<Planning, { kind: K }>;
type ValueMap = Readonly<Record<string, unknown>>;

export function fieldError(field: Plan<"form">["fields"][number], raw: unknown): string {
  if (
    raw !== undefined &&
    typeof raw !== "string" &&
    !(typeof raw === "number" && (field.type === "rating" || field.type === "number"))
  )
    return "字段类型有误";
  if (
    typeof raw === "string" &&
    raw.length >
      (field.type === "textarea"
        ? 500
        : field.type === "text"
          ? 120
          : field.type === "select"
            ? 42
            : field.type === "date"
              ? 10
              : 24)
  )
    return "超出字数限制";
  const value = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
  if (!value) return field.required ? "请填写" + field.label : "";
  switch (field.type) {
    case "select":
      return field.options.includes(value) ? "" : "请选择列表中的选项";
    case "rating":
      return /^[1-5]$/.test(value) ? "" : "请选择 1 至 5 星";
    case "date":
      return validDate(value) ? "" : "请输入有效日期，例如 2027-01-20";
    case "number": {
      if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value) || !Number.isFinite(Number(value)))
        return "请输入有效数值";
      if (field.min !== undefined && Number(value) < field.min) return "不能低于 " + field.min;
      if (field.max !== undefined && Number(value) > field.max) return "不能高于 " + field.max;
      return "";
    }
    default:
      return "";
  }
}
export function formError(data: Plan<"form">, values: ValueMap) {
  for (const f of data.fields) {
    const error = fieldError(f, values[f.label]);
    if (error) return error;
  }
  return "";
}

export function rankOptions(data: Plan<"decision">, values: ValueMap) {
  const weights = data.criteria.map(({ label, weight }) => {
    const n = values[label];
    return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 10 ? n : weight;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  const ranking = data.options
    .map((option, index) => {
      const numerator = option.scores.reduce((sum, score, i) => sum + score * weights[i]!, 0);
      const score = total ? Math.round((100 * numerator) / total) / 100 : 0;
      return { ...option, index, score };
    })
    .sort((a, b) => b.score - a.score);
  const winners = total ? ranking.filter((o) => o.score === ranking[0]?.score).map((o) => o.title) : [];
  return { weights, total, ranking, winners };
}

// Durations are inclusive. A milestone whose start equals its end occupies one full day.
export function schedule(tasks: Plan<"gantt">["tasks"], values: ValueMap) {
  const rows = tasks.map((task) => {
    const offset = values[task.title + " · 平移天数"];
    const delta =
      typeof offset === "number" && Number.isInteger(offset) && Math.abs(offset) <= 365 ? offset : 0;
    const start = shiftDay(task.start, delta),
      end = shiftDay(task.end, delta);
    return validDate(start) && validDate(end) ? { ...task, start, end, delta } : { ...task, delta: 0 };
  });
  const first = Math.min(...rows.map((t) => dayNumber(t.start)));
  const last = Math.max(...rows.map((t) => dayNumber(t.end)));
  const days = last - first + 1;
  return {
    start: fromDay(first),
    end: fromDay(last),
    days,
    rows: rows.map((t) => ({
      ...t,
      offset: dayNumber(t.start) - first,
      duration: dayNumber(t.end) - dayNumber(t.start) + 1,
    })),
  };
}

export function agendaFor(data: Plan<"calendar">, day: string) {
  return data.events
    .filter((event) => event.date === day)
    .sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""))
    .map((e) => [e.time, e.title].filter(Boolean).join(" "));
}

// Validate the original widget, not a client-supplied schema. Never trust derived answers.
export function validatePlanningAnswer(widget: { kind: string }, values: ValueMap): void {
  if (!planningSchema.options.some((schema) => schema.shape.kind.value === widget.kind)) return;
  const data = planningSchema.parse(widget);
  const keys = Object.keys(values);
  const only = (allowed: string[]) => keys.length > 0 && keys.every((k) => allowed.includes(k));
  const equal = (value: unknown, expected: string[]) =>
    Array.isArray(value) &&
    value.length === expected.length &&
    value.every((item, i) => item === expected[i]);
  switch (data.kind) {
    case "form": {
      if (!only(data.fields.map((f) => f.label))) break;
      const error = formError(data, values);
      if (error) throw Error(error);
      if (keys.some((k) => String(values[k]).trim().length)) return;
      break;
    }
    case "decision": {
      const { weights, winners, total } = rankOptions(data, values);
      if (
        only([...data.criteria.map((f) => f.label), "推荐方案", "我的选择"]) &&
        total > 0 &&
        data.criteria.every((axis, i) => values[axis.label] === weights[i]) &&
        equal(values["推荐方案"], winners) &&
        (values["我的选择"] === undefined || data.options.some((o) => o.title === values["我的选择"]))
      )
        return;
      break;
    }
    case "board":
      if (
        only(data.cards.map((card) => card.title)) &&
        keys.every((k) => data.columns.some((col) => col === values[k]))
      )
        return;
      break;
    case "timeline":
      if (
        only(data.items.map((item) => item.title)) &&
        keys.every((k) => {
          const status = data.items.find((item) => item.title === k)!.status;
          return values[k] === "已完成" || values[k] === (status === "active" ? "进行中" : "待跟进");
        })
      )
        return;
      break;
    case "calendar": {
      const day = values["所选日期"];
      if (
        only(["所选日期", "日程"]) &&
        typeof day === "string" &&
        validDate(day) &&
        equal(values["日程"], agendaFor(data, day))
      )
        return;
      break;
    }
    case "gantt": {
      const rows = schedule(data.tasks, values).rows;
      if (
        rows.some((t) => t.title === values["选中任务"]) &&
        keys.every(
          (k) => k === "选中任务" || rows.some((t) => k === t.title + " · 平移天数" && t.delta === values[k]),
        )
      )
        return;
      break;
    }
  }
  throw Error("选择与当前组件不匹配，请检查后重试");
}

export const planningExamples: Planning[] = [
  {
    kind: "gantt",
    title: "春季版本发布排期",
    tasks: [
      { title: "需求访谈", start: "2027-01-04", end: "2027-01-07", progress: 100, owner: "孟夏" },
      { title: "交互设计", start: "2027-01-06", end: "2027-01-12", progress: 80, owner: "林澈" },
      { title: "组件开发", start: "2027-01-10", end: "2027-01-19", progress: 45, owner: "陈舟" },
      { title: "可用性测试", start: "2027-01-16", end: "2027-01-22", progress: 10, owner: "周黎" },
      { title: "分批上线", start: "2027-01-21", end: "2027-01-24", progress: 0, owner: "陈舟" },
    ],
  },
  {
    kind: "calendar",
    title: "一月团队日程",
    month: "2027-01",
    events: [
      { date: "2027-01-06", title: "方向评审", time: "10:00" },
      { date: "2027-01-08", title: "用户访谈", time: "14:00" },
      { date: "2027-01-12", title: "原型走查", time: "10:30", detail: "设计组 · 线上会议室" },
      { date: "2027-01-12", title: "开发排期", time: "15:00", detail: "产品与研发 · 海棠厅" },
      { date: "2027-01-14", title: "素材交付" },
      { date: "2027-01-18", title: "内测启动", time: "09:30" },
      { date: "2027-01-21", title: "复盘", time: "17:00" },
      { date: "2027-01-26", title: "版本发布", time: "10:00" },
      { date: "2027-02-02", title: "回访问卷", time: "11:00" },
    ],
  },
  {
    kind: "board",
    title: "移动端体验改进",
    columns: ["待开始", "进行中", "已完成"],
    cards: [
      { title: "离线草稿恢复", column: "待开始", owner: "陈舟", tag: "研发", priority: "high" },
      { title: "键盘遮挡修复", column: "待开始", owner: "许然", tag: "体验", priority: "normal" },
      { title: "深色主题对比度", column: "进行中", owner: "林澈", tag: "设计", priority: "high" },
      { title: "筛选状态同步", column: "进行中", owner: "周黎", tag: "研发", priority: "normal" },
      { title: "触控区域优化", column: "已完成", owner: "许然", tag: "体验", priority: "low" },
      { title: "图标视觉校准", column: "已完成", owner: "林澈", tag: "设计", priority: "low" },
    ],
  },
  {
    kind: "timeline",
    title: "新用户体验研究",
    items: [
      {
        date: "2027-01-04",
        title: "确定研究问题",
        owner: "孟夏",
        status: "done",
        detail: "聚焦首次使用、首次保存与跨端继续三个关键时刻。",
      },
      {
        date: "2027-01-06",
        title: "完成参与者招募",
        owner: "周黎",
        status: "done",
        detail: "按使用频率分为两组，分别记录桌面和手机端的操作。",
      },
      {
        date: "2027-01-11",
        title: "开展一对一访谈",
        owner: "孟夏",
        status: "active",
        detail: "观察用户如何找到草稿，记录犹豫和回退的位置。",
      },
      {
        date: "2027-01-15",
        title: "整理行为与反馈",
        owner: "周黎",
        status: "planned",
        detail: "按问题频率和影响程度分组，保留能复查的原始记录。",
      },
      {
        date: "2027-01-20",
        title: "评审迭代方案",
        owner: "林澈",
        status: "planned",
        detail: "对比原型，确认优先级与验收方法。",
      },
    ],
  },
  {
    kind: "form",
    title: "产品内测报名",
    fields: [
      { type: "text", label: "称呼", placeholder: "怎么称呼你", required: true },
      {
        type: "select",
        label: "常用设备",
        options: ["iPhone", "Android 手机", "Mac", "Windows 电脑"],
        required: true,
      },
      { type: "date", label: "方便参加的日期", required: true },
      { type: "rating", label: "对现有体验的满意度", required: true },
      { type: "textarea", label: "想重点体验的功能", placeholder: "例如手机上继续编辑未完成的草稿" },
    ],
  },
  {
    kind: "decision",
    title: "选择团队协作方案",
    criteria: [
      { label: "易用性", weight: 8 },
      { label: "扩展能力", weight: 5 },
      { label: "成本优势", weight: 6 },
      { label: "数据控制", weight: 4 },
    ],
    options: [
      { title: "云端协作", scores: [10, 8, 7, 4], detail: "开通即用，共享与通知完善，数据托管在云端。" },
      { title: "本地部署", scores: [5, 9, 6, 10], detail: "权限和数据完全可控，需要团队自行维护。" },
      { title: "混合方案", scores: [7, 7, 5, 9], detail: "敏感资料留在本地，日常任务通过云端同步。" },
    ],
  },
];
