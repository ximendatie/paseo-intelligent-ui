import { Call, parseLiterals, type Value } from "./legacy-syntax";
import { widgets, type Widget } from "./widgets";

export type LegacyBlock =
  | { kind: "text"; text: string }
  | { kind: "note"; text: string }
  | { kind: "widget"; widget: Widget };
type LegacyCard = {
  kind: "legacy";
  language: "ui" | "app";
  title: string;
  blocks: LegacyBlock[];
  source: string;
  incomplete: boolean;
};
export type LegacyPart = { kind: "markdown"; text: string } | LegacyCard;
type Phase = "streaming" | "complete";

// Only standalone Markdown fences. A longer enclosing code example must
// protect the inner fences from interpretation. Preserve surrounding prose.
type Fence = { start: number; body: number; language: LegacyCard["language"] };
function* fences(text: string) {
  let marker = "";
  let active: Fence | undefined;
  for (let i = 0; i < text.length; ) {
    const newline = text.indexOf("\n", i);
    const end = newline < 0 ? text.length : newline;
    const line = text.slice(i, end).replace(/\r$/, "");
    const match = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (match) {
      const run = match[1]!;
      const info = line.slice(match[0].length).trim().toLowerCase();
      if (!marker && !(run[0] === "`" && info.includes("`"))) {
        marker = run;
        if (info === "ui" || info === "app")
          active = { start: i, body: Math.min(end + 1, text.length), language: info };
      } else if (marker && run[0] === marker[0] && run.length >= marker.length && !info) {
        const closingEnd = text[end - 1] === "\r" ? end - 1 : end;
        if (active) yield { ...active, stop: i, end: closingEnd, closed: true };
        active = undefined;
        marker = "";
      }
    }
    i = end + 1;
  }
  if (active) yield { ...active, stop: text.length, end: text.length, closed: false };
}

export function isLegacyCandidate(text: string, _phase: Phase = "complete") {
  if (!text.includes("```") && !text.includes("~~~")) return false;
  return !fences(text).next().done;
}

function scalar(value: Value): string | number | undefined {
  if (typeof value === "string" || typeof value === "number") return value;
  if (value instanceof Call && ["Text", "Badge"].includes(value.name)) return scalar(value.args[0]);
  return undefined;
}

function chart(call: Call) {
  const [kind, ticks, data, suffix] = call.args;
  if (!Array.isArray(ticks) || ticks.length > 48 || (data instanceof Map && data.size > 5)) return;
  // Never silently reinterpret a stacked or partially computed chart.
  if (call.options.has("stacked") && call.options.get("stacked") !== false) return;
  if (call.args.length > 4 && call.args[4] !== false) return;
  const labels = ticks.map((t) => (typeof t === "number" ? String(t) : t));
  const unit = call.options.get("unit") ?? suffix;
  const series =
    data instanceof Map
      ? Array.from(data, ([name, points]) => ({
          name,
          values: points instanceof Map ? points.get("values") : points,
        }))
      : [{ name: "数值", values: data }];
  if (series.some((s) => !Array.isArray(s.values) || s.values.length !== labels.length)) return;
  if (kind === "line" || kind === "bar")
    return { kind, title: kind === "line" ? "趋势" : "对比", labels, series, unit };
  const values = series[0]?.values;
  if (kind === "pie" && series.length === 1 && Array.isArray(values) && values.length === labels.length)
    return { kind, title: "占比", unit, slices: labels.map((name, i) => ({ name, value: values[i] })) };
}

// Construct only inert widgets. In particular Snippet(path, ...) is a
// reference to the past, not permission to read the current file.
function widgetFor(call: Call) {
  const [first, second, third] = call.args;
  switch (call.name) {
    case "List":
      if (!Array.isArray(first) || first.length > 48) return;
      return {
        kind: "list",
        title: "清单",
        items: first.map((item) => {
          if (typeof item === "string") return { title: item };
          if (!(item instanceof Map)) return;
          return {
            title: item.get("title"),
            detail: item.get("detail"),
            tone: item.get("tone"),
            value: scalar(item.get("value")),
          };
        }),
      };
    case "Table":
      if (!Array.isArray(first) || first.length > 10 || !Array.isArray(second) || second.length > 100)
        return;
      return {
        kind: "table",
        title: "数据表",
        columns: first,
        rows: second.map((row) =>
          Array.isArray(row)
            ? row.map((cell) => (cell == null || typeof cell === "boolean" ? cell : scalar(cell)))
            : undefined,
        ),
      };
    case "KeyValue":
      if ((first instanceof Map && first.size > 100) || (Array.isArray(first) && first.length > 100))
        return;
      return {
        kind: "table",
        title: "详情",
        columns: ["项目", "内容"],
        rows: first instanceof Map ? Array.from(first) : first,
      };
    case "Code":
      return {
        kind: "snippet",
        title: "代码",
        code: first,
        language: second ?? call.options.get("language"),
      };
    case "File":
    case "Snippet":
      return {
        kind: "file",
        title: "文件引用",
        path: first,
        line: second ?? call.options.get(call.name === "File" ? "line" : "from"),
        endLine: call.name === "Snippet" ? (third ?? call.options.get("to")) : undefined,
        note: "仅保留原消息中的位置，未读取文件。",
      };
    case "Chart":
      return chart(call);
  }
}

// Limit rendered cells and chart points across the entire message, even
// when several independent fences each contain otherwise valid widgets.
function cost(widget: Widget) {
  switch (widget.kind) {
    case "line":
    case "bar":
      return widget.series.length * widget.labels.length;
    case "table":
      return widget.columns.length * widget.rows.length;
    case "list":
      return widget.items.length;
    case "snippet":
      return widget.code.split("\n").length;
    default:
      return 1;
  }
}
type Budget = { widgets: number; blocks: number; validations: number; cells: number };

function renderLiterals(source: string, card: LegacyCard, budget: Budget) {
  let skipped = false;
  function append(block: LegacyBlock) {
    budget.blocks--;
    card.blocks.push(block);
  }
  function visit(value: Value) {
    if (budget.blocks <= 0) {
      skipped = true;
      return;
    }
    if (Array.isArray(value)) {
      for (const child of value) visit(child);
      return;
    }
    if (!(value instanceof Call)) {
      skipped = true;
      return;
    }
    const [first, second, third] = value.args;
    switch (value.name) {
      case "Card":
      case "Details":
        if (typeof first === "string") {
          if (value.name === "Card" && !card.title && !card.blocks.length)
            card.title = first.slice(0, 90);
          else append({ kind: "text", text: first });
        } else skipped = true;
        visit(second);
        return;
      case "Stack":
      case "Row":
      case "Grid":
      case "Carousel":
        visit(first);
        return;
      case "Divider":
        return;
      case "Text":
      case "Badge":
      case "Callout":
        if (typeof first === "string" && first.trim()) {
          const heading = value.options.get("title") ?? third;
          const prefix = value.name === "Callout" && typeof heading === "string" ? heading + "\n" : "";
          append({ kind: "text", text: prefix + first });
        } else skipped = true;
        return;
      case "Metric": {
        const amount = scalar(second);
        const note = value.options.get("note") ?? third;
        if (typeof first === "string" && amount !== undefined)
          append({
            kind: "text",
            text: first + " · " + amount + (typeof note === "string" ? "  " + note : ""),
          });
        else skipped = true;
        return;
      }
    }
    if (budget.widgets > 0 && budget.validations > 0) {
      const widget = widgetFor(value);
      if (widget) {
        budget.validations--;
        const parsed = widgets.safeParse(widget);
        if (parsed.success) {
          const cells = cost(parsed.data);
          if (cells > budget.cells) {
            skipped = true;
            return;
          }
          budget.cells -= cells;
          budget.widgets--;
          append({ kind: "widget", widget: parsed.data });
          return;
        }
      }
    }
    skipped = true;
  }
  visit(parseLiterals(source));
  if (skipped || !card.blocks.length)
    card.blocks.push({
      kind: "note",
      text: card.blocks.length
        ? "仅展示可还原的内容。动态计算和旧操作已略过。"
        : "这段旧版界面无法静态还原，原文已折叠。",
    });
}

/** Called only on assistant text. No host APIs, network access or callbacks. */
export function parseLegacy(text: string, phase: Phase = "complete"): LegacyPart[] | undefined {
  const parts: LegacyPart[] = [];
  const budget: Budget = { widgets: 12, blocks: 48, validations: 24, cells: 480 };
  const tail: string[] = [];
  let cursor = 0;
  let count = 0;
  for (const fence of fences(text)) {
    // Past the preview limit, preserve intervening prose without allocating
    // unbounded React rows or letting legacy code fall through to Markdown.
    if (count > 12) {
      if (cursor < fence.start) tail.push(text.slice(cursor, fence.start));
      cursor = fence.end;
      continue;
    }
    if (cursor < fence.start) parts.push({ kind: "markdown", text: text.slice(cursor, fence.start) });
    const overflow = ++count > 12;
    const size = fence.stop - fence.body;
    const clipped = size > 48_000;
    const source = text.slice(fence.body, fence.body + Math.min(size, 48_000)).replace(/\r?\n$/, "");
    const card: LegacyCard = {
      kind: "legacy",
      language: fence.language,
      title: "",
      blocks: [],
      source: clipped ? source + "\n…（原文过长，已截断）" : source,
      incomplete: !fence.closed,
    };
    const note = (message: string) => card.blocks.push({ kind: "note", text: message });
    if (overflow) note("剩余旧版卡片已略过，仅保留第一段超出数量限制的原文预览。");
    else if (clipped) note("旧版内容过长，已折叠为原文预览。");
    else if (!fence.closed)
      note(phase === "streaming" ? "正在接收旧版内容…" : "原消息不完整，未尝试运行。");
    else if (fence.language === "app") note("旧版应用已折叠。为保护当前会话，不会运行历史代码。");
    else {
      try {
        renderLiterals(source, card, budget);
      } catch {
        note("旧版界面格式无法识别，原文已折叠。");
      }
    }
    parts.push(card);
    cursor = fence.end;
  }
  if (!parts.length) return undefined;
  if (cursor < text.length) tail.push(text.slice(cursor));
  if (tail.length) parts.push({ kind: "markdown", text: tail.join("") });
  return parts;
}
