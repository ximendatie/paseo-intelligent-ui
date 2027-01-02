import test from "node:test";
import assert from "node:assert/strict";
import { isLegacyCandidate, parseLegacy, type LegacyPart } from "../shared/legacy";

const fence = (content: string, language = "ui") => ["```" + language, content, "```"].join("\n");
const card = (part?: LegacyPart) => {
  assert.equal(part?.kind, "legacy");
  return part;
};
const read = (source: string) => card(parseLegacy(fence(source))?.[0]);
const widgets = (source: string) =>
  read(source).blocks.flatMap((b) => (b.kind === "widget" ? [b.widget] : []));

test("普通消息、引用、行内代码和示例中的嵌套围栏保持原样", () => {
  for (const text of [
    "Card('just a sentence', [])",
    "请解释 ```ui 语法",
    fence("Card('X', [])", "ui-demo"),
    fence("Card('X', [])", "tsx"),
    "    " + fence("Card('X', [])"),
    "> " + fence("Card('X', [])"),
    "````markdown\n" + fence("Card('X', [])") + "\n````",
    "~~~txt\n" + fence("Card('X', [])") + "\n~~~",
  ]) {
    assert.equal(isLegacyCandidate(text), false);
    assert.equal(parseLegacy(text), undefined);
  }
});

test("独立历史块保留前后 Markdown、多块顺序及标题，接受大小写、波浪线和 CRLF", () => {
  const text =
    "起始\r\n   ~~~UI \r\nCard('历史', [Text(\"第一句\")])\r\n~~~~\r\n段落\n" +
    fence('Text("末尾")', " ui") +
    "\n结束";
  assert.equal(isLegacyCandidate(text), true);
  const parts = parseLegacy(text)!;
  assert.deepEqual(
    parts.map((p) => p.kind),
    ["markdown", "legacy", "markdown", "legacy", "markdown"],
  );
  assert.equal(card(parts[1]).title, "历史");
  assert.deepEqual(card(parts[1]).blocks, [{ kind: "text", text: "第一句" }]);
  assert.deepEqual(
    parts.filter((p) => p.kind === "markdown").map((p) => p.text),
    ["起始\r\n", "\r\n段落\n", "\n结束"],
  );
  assert.equal(card(parts[3]).source, 'Text("末尾")');
});

test("还原静态 Card、List 和 Snippet 引用，原操作和文件内容绝不带入组件", () => {
  const src = `Card("排查记录", [
    Text('it\\'s "safe"'),
    List([{title: "核对注册", detail: "第 7 行", value: "已完成", tone: "good", action: Send("ACTION")}]),
    Details("原始位置", [Snippet("shared/example.ts", 7, 14), File("README.md", line: 2)]),
    Code("const sample = 42", "ts")
  ])`;
  const result = read(src);
  assert.equal(result.title, "排查记录");
  assert.deepEqual(result.blocks[0], { kind: "text", text: 'it\'s "safe"' });
  assert.doesNotMatch(JSON.stringify(result.blocks), /ACTION|Send|action/);
  assert.equal(result.source, src);
  const parts = widgets(src);
  assert.deepEqual(
    parts.map((p) => p.kind),
    ["list", "file", "file", "snippet"],
  );
  const [list, location] = parts;
  assert.ok(list?.kind === "list" && location?.kind === "file");
  assert.equal(list.items[0]?.title, "核对注册");
  assert.deepEqual([location.path, location.line, location.endLine], ["shared/example.ts", 7, 14]);
});

test("允许字面量表格、文本标签、三类图表与原始数字", () => {
  const result = widgets(`
    Table(["名称","状态","数量"], [["新款",Badge("启用", tone:"good"),2],["旧款",Text("停用"),0]])
    KeyValue({name:"样例", "另一个字段":true})
    Chart("line", ["周一","周二"], {"本周": [3e2,-5.5], last:{values:[0,2], tone:'info'}}, unit:"元")
    Chart("bar", [2025,2026], {销售:[1,0]})
    Chart("pie", ["一","二"], [1,4])`);
  assert.deepEqual(
    result.map((r) => r.kind),
    ["table", "table", "line", "bar", "pie"],
  );
  const [table, , line] = result;
  assert.ok(table?.kind === "table" && line?.kind === "line");
  assert.deepEqual(table.rows[0], ["新款", "启用", 2]);
  assert.deepEqual(line.series[0]?.values, [300, -5.5]);
  assert.equal(line.unit, "元");
  const bar = result[3];
  assert.ok(bar?.kind === "bar");
  assert.deepEqual(bar.labels, ["2025", "2026"]);
  assert.equal(bar.series[0]?.name, "销售");
});

test("受限语法不执行表达式，不展开数据来源，不发送动作，仍显示可用相邻内容", () => {
  const result = read(`Card("保留标题", [
    Text("始"),
    Image("https://example.invalid/MARKER"),
    Text(globalThis.run("MARKER")),
    Text(Load("MARKER")),
    Button("发送", [Queue("MARKER"),Send("MARKER")]),
    File("https://example.invalid/MARKER"),
    Code(Load("MARKER")),
    Unknown("MARKER", {__proto__: {title:"MARKER"}}),
    Text("末")
  ])`);
  assert.equal(result.title, "保留标题");
  assert.doesNotMatch(JSON.stringify(result.blocks), /MARKER/);
  assert.deepEqual(
    result.blocks.map((p) => p.kind),
    ["text", "text", "note"],
  );
  const html = '<script>throw Error("MARKER")</script>';
  const app = card(parseLegacy(fence(html, "app"))?.[0]);
  assert.equal(app.source, html);
  assert.deepEqual(
    app.blocks.map((p) => p.kind),
    ["note"],
  );
  assert.doesNotMatch(JSON.stringify(app.blocks), /MARKER/);
});

test("未闭合的流式消息不提前构造组件，完整后再渲染", () => {
  const src = "```ui\nText('内容')";
  for (const phase of ["streaming", "complete"] as const) {
    assert.equal(isLegacyCandidate(src, phase), true);
    const pending = card(parseLegacy(src, phase)?.[0]);
    assert.equal(pending.incomplete, true);
    assert.deepEqual(
      pending.blocks.map((p) => p.kind),
      ["note"],
    );
  }
  const complete = card(parseLegacy(src + "\n```", "streaming")?.[0]);
  assert.equal(complete.incomplete, false);
  assert.deepEqual(complete.blocks, [{ kind: "text", text: "内容" }]);
});

test("超限、非法、维度错误或无法忠实还原的输入安全退化", () => {
  for (const source of [
    'Text("未闭合)',
    'Text("' + "A".repeat(50_000) + '")',
    "Row([".repeat(32) + 'Text("x")' + "])".repeat(32),
    "List([" + "1,".repeat(3000) + "])",
    'Table(["A"], [[1, 2]])',
    'Chart("bar",["A","B"],[1,2], stacked:true)',
    'Chart("bar",["A","B"],[1,2], stacked:foo)',
    'Chart("line",["A","B"],[1])',
    'Chart("pie",["A","B"],[1,2,3])',
    'Snippet("file:///test",1,2)',
    "Code(`dynamic`)",
  ]) {
    const result = read(source);
    assert.deepEqual(
      result.blocks.map((b) => b.kind),
      ["note"],
    );
    assert.ok(result.source.length < 49_000);
  }
  const huge = read("Text('ok')\n".repeat(400));
  assert.ok(huge.blocks.length <= 49);
  const many = parseLegacy((fence('List(["ok"])') + "\n").repeat(1000) + "尾段")!;
  const last = many.at(-1);
  assert.ok(last?.kind === "markdown" && last.text.trim() === "尾段");
  assert.ok(many.length <= 26);
  assert.equal(
    many.flatMap((part) => (part.kind === "legacy" ? part.blocks : [])).filter((b) => b.kind === "widget")
      .length,
    12,
  );
});

test("多块表格共享单条消息的渲染预算，普通结尾仍可见", () => {
  const rows = Array.from({ length: 100 }, (_, i) => [i, "ok"]);
  const input = fence('Table(["编号","数据"],' + JSON.stringify(rows) + ")");
  const parts = parseLegacy([input, input, input, "结论"].join("\n"))!;
  assert.deepEqual(
    parts.flatMap((p) => (p.kind === "legacy" ? p.blocks.map((b) => b.kind) : [])),
    ["widget", "widget", "note"],
  );
  assert.deepEqual(parts.at(-1), { kind: "markdown", text: "\n结论" });
});
