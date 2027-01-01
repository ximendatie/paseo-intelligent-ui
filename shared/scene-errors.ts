// Only return structural paths and fixed guidance. A Zod issue can contain raw
// input, untrusted property names or a whole expression in its error message.
import { z } from "zod";

// Metadata and submitted answers can include user-chosen object keys. Stop
// at the first field that isn't part of the public compose protocol.
const fields = new Set(
  (
    "surfaceId title expectedVersion mode complete nodes existing remove id kind when children gap columns " +
    "label open expr text style unit prefix digits emphasis min max step value options target labels series " +
    "name values cursor legend widget rows start end brush from to filter"
  ).split(" "),
);

// Only fixed messages can be returned to a model, even when the failing input
// or formula comes from a previous version of the card.
export const probeHints = {
  empty: "试算时界面没有可见内容。请检查 when，保留可见输入或结果",
  details: "折叠区只有分隔线或计算变量。请加入可见内容或移除该折叠区",
  button: "试算时按钮赋值无效。请核对目标类型、范围、步长或选项，必要时用 when 隐藏按钮",
  divide: "试算时除数为零。请用三元条件处理零值，或调整输入范围",
  flag: "试算时条件不是布尔值。请确保所有分支均返回 true 或 false",
  numeric: "试算时图表数值无效。请检查各分支，结果应为有限数字且绝对值不超过 1e12",
  date: "试算时日期无效。请检查日期格式、范围和 addDays 的整数天数",
  order: "试算时结束日期早于开始日期。请限制日期范围或先检查 weekendDays 的参数顺序",
  formula: "试算时公式计算失败。请检查输入边界、各分支类型与数值范围",
} as const;

function pathName(path: PropertyKey[]) {
  let result = "";
  for (const part of path) {
    if (typeof part === "number") result += "[" + part + "]";
    else if (typeof part === "string" && fields.has(part)) result += (result ? "." : "") + part;
    else break;
    // Widget-specific data can be keyed by arbitrary user-provided labels.
    if (part === "widget") break;
  }
  return result || "参数";
}

function semantic(message: string) {
  if (Object.values(probeHints).some((hint) => hint === message)) return message;
  if (
    message.startsWith("结束日期早于开始日期") ||
    message.startsWith("日期函数") ||
    message.startsWith("日期差") ||
    message.startsWith("日期运算") ||
    message.startsWith("请使用有效的 YYYY-MM-DD")
  )
    return "请使用真实的 YYYY-MM-DD 日期，daysBetween 需两个日期，weekendDays 需起日不晚于止日，addDays 需日期和整数天数";
  if (message.startsWith("找不到变量"))
    return "引用未定义。只用输入、let 或 metric 的 id，不加 $，不要引用中文标签";
  if (message.startsWith("公式循环引用")) return "存在公式循环。移除直接或间接的自身引用";
  if (message.startsWith("找不到子节点"))
    return "引用不存在。用 nodes 内已定义的 id，并同步修改 children";
  if (message.startsWith("存在未连接")) return "节点未连接。将其 id 加到一个容器的 children";
  if (message.startsWith("请更换保留")) return "改用非保留标识并同步更新所有引用";
  if (message.startsWith("控件初始值")) return "初值须在选项或范围内，并符合步长";
  if (message.includes("公式除数")) return "除数不能为零。用三元条件处理零值";
  if (message.startsWith("公式") || message.startsWith("字符串") || message.startsWith("无效"))
    return "检查括号、操作数和函数，变量直接写 id，禁止脚本或属性访问。函数列表见 iui_catalog 的 scene";
  if (message.startsWith("检查数据数量"))
    return "每组 values 须与 labels 等长，序列名唯一，总计不超过 480 个值";
  if (message.startsWith("按钮指向")) return "target 须为 slider、choice 或 toggle 的 id";
  if (message.startsWith("滑块范围")) return "min 须小于 max，step 为正数且不超过范围，步数不超过一百万";
  if (message.startsWith("需要一个 id 为 root"))
    return "根容器必须有 id=root、kind=stack、children，不能设置 when";
  if (message.startsWith("条件应返回")) return '条件必须返回布尔值，如 "count > 0"';
  return undefined;
}

function hint(issue: z.core.$ZodIssue) {
  const { path, code } = issue;
  const key = path.at(-1);
  if (code === "custom") {
    const advice = semantic(issue.message);
    if (advice) return advice;
    // Only fixed messages from our own schema, never arbitrary refine text.
    if (
      [
        "同一批不能重复写节点",
        "沙箱需单独启动",
        "按钮指向未知输入",
        "节点 id 重复",
        "布局含循环、重复节点或嵌套过深",
        "布局含循环或重复节点",
        "输入控件应始终可见，请仅对结果设置条件",
        "输入名称不能重复",
        "图表游标须绑定与标签数量一致的整数滑块",
        "日期范围需有序且跨度不超过 3660 天",
        "排期需要 ISO 日期或日期控件 id",
        "最晚开始日期须早于最早结束日期",
        "甘特图跨度不能超过 62 天",
        "框选需要两个独立滑块且不可与游标同时使用",
        "框选滑块需同范围、步长 1，取值数等于标签数",
        "柱图筛选需绑定顺序一致的选项且不可与游标同时使用",
        "图表需要有限数值",
        "最多嵌入 6 个已有组件",
        "不可使用保留名称",
      ].includes(issue.message)
    )
      return issue.message;
    if (key === "labels" || key === "options") return "条目不能重复";
  }
  if (code === "too_small" || code === "too_big") {
    const bound = code === "too_small" ? issue.minimum : issue.maximum;
    const op = code === "too_small" ? (issue.inclusive ? "≥" : ">") : issue.inclusive ? "≤" : "<";
    return (
      (issue.origin === "array" ? "条目数" : issue.origin === "string" ? "字符数" : "数值") +
      "应" +
      op +
      String(bound)
    );
  }
  if (code === "unrecognized_keys") return "含额外字段。仅保留目录为该类型列出的字段";
  if (key === "start" || key === "end") return "使用 YYYY-MM-DD 或 date 控件 id，结束日期不含当天";
  if (key === "filter") return "填写 choice 的 id，选项与柱图 labels 顺序一致";
  if (path.includes("brush")) return "brush 填写 from 和 to 两个整数滑块的 id，不能和 cursor 同用";
  if (key === "id" || (code === "invalid_format" && path[0] === "nodes"))
    return "id 用英文字母开头，仅可用字母、数字和下划线。禁止连字符，并同步更新所有引用";
  if (key === "kind") return "用目录支持的 kind，勿用 type，先查询 iui_catalog 的 scene";
  if (path.includes("children")) return "children 仅放子节点 id 字符串，节点对象平铺到 nodes";
  if (key === "when" || key === "emphasis")
    return '使用布尔表达式字符串如 "count > 0"，不要直接传 true 或 false';
  if (key === "expr") return '使用公式字符串，如 "count * 2"，不加等号';
  if (key === "cursor") return "填写整数滑块的 id 字符串，没有关联可省略";
  if (path.includes("values")) return "使用数字或公式字符串，数量与 labels 对齐";
  if (code === "invalid_type") {
    const types: Record<string, string> = {
      string: "字符串",
      number: "数字",
      boolean: "布尔值",
      object: "对象",
      array: "数组",
    };
    return "请填写" + (types[issue.expected] ?? "符合目录类型的值");
  }
  return "请按 iui_catalog 的 scene 核对字段和值";
}

export function composeFailure(error: unknown) {
  if (error instanceof z.ZodError) {
    const lines = ["界面未更新，请修正后重试。"];
    for (const issue of error.issues.slice(0, 5)) {
      const next = pathName(issue.path) + " " + hint(issue);
      if (lines.join("\n").length + 1 + next.length > 440) break;
      lines.push(next);
    }
    return lines.join("\n");
  }
  const message = error instanceof Error ? error.message : "";
  if (/^界面已更新。当前版本 [0-9]{1,16}$/.test(message)) return message;
  if (
    [
      "没有对应版本，界面尚未创建。首次创建请删除 expectedVersion 字段后重试。",
      "请回到已启用的原会话",
      "需要在原工作区中调用",
      "界面归属不匹配",
      "界面标识不匹配或内容超过 98,000 字符",
      "首次创建不能使用 patch",
      "仅 patch 支持移除节点",
      "移除列表重复",
      "创建界面需要标题",
      "合并后内容过长",
    ].includes(message)
  )
    return message;
  if (message.startsWith("找不到要移除")) return "移除失败。remove 只能填写当前界面中已有的 id";
  return "未更新界面，请核对节点与原会话状态";
}
