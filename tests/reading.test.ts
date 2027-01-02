import test from "node:test";
import assert from "node:assert/strict";
import { validateAnswer } from "../shared/answers";
import { isReadingKind, readingExamples, readingSchema, sortedRows } from "../shared/reading";
import { catalog, surfaceSchema, widgets } from "../shared/surfaces";

const scope = { agentId: "agent-A", workspaceId: "workspace-A", taskId: "read-1", at: 1, version: 1 };
const valid = (obj: unknown) => readingSchema.safeParse(obj).success;

test("seven informational kinds are discoverable, strict and read-only", () => {
  assert.deepEqual(
    readingExamples.map((w) => w.kind),
    ["card", "list", "table", "comparison", "flow", "snippet", "file"],
  );
  for (const example of readingExamples) {
    assert.ok(isReadingKind(example.kind));
    const entry = catalog(example.kind);
    assert.match(entry.usage, /只读/);
    assert.deepEqual(entry.example, example);
    assert.deepEqual(widgets.parse(example), example);
    assert.equal(valid({ ...example, onPress: "Send" }), false);
    for (const values of [{}, { choice: 1 }] as Record<string, number>[]) {
      assert.throws(() => validateAnswer(example, values), /只读/);
      const surface = { ...scope, widgets: [example], delivery: null };
      assert.ok(surfaceSchema.safeParse(surface).success);
      const delivery = { phase: "sent", requestId: "read1", index: 0, values };
      assert.equal(surfaceSchema.safeParse({ ...surface, delivery }).success, false);
    }
  }
  for (const kind of ["", "form", "app", "scene", "logs", "prototype", "__proto__"])
    assert.equal(isReadingKind(kind), false);
});

test("card facts and list items reject nested actions and excess data", () => {
  const card = { kind: "card", title: "标题", body: "摘要" };
  const list = { kind: "list", title: "清单" };
  assert.ok(valid({ ...card, facts: [{ label: "库存", value: 0 }] }));
  assert.equal(valid({ ...card, facts: [{ label: "库存", value: 0, action: "open" }] }), false);
  assert.equal(valid({ ...list, items: [{ title: "发布", action: { send: true } }] }), false);
  assert.equal(valid({ ...list, items: Array(49).fill({ title: "内容" }) }), false);
  assert.equal(valid({ ...card, body: " ".repeat(10) }), false);
});

test("tables require unique labels, primitive cells and rectangular data", () => {
  const table = {
    kind: "table",
    title: "状态",
    columns: ["项目", "通过"],
    rows: [
      ["线上", true],
      ["预览", null],
    ],
  };
  assert.ok(valid(table));
  assert.equal(valid({ ...table, columns: ["项目", " 项目 "] }), false);
  for (const rows of [
    [["线上"]],
    [["线上", false, 1]],
    [["线上", { html: "<a>" }]],
    Array(101).fill(["线上", 0]),
  ]) {
    assert.equal(valid({ ...table, rows }), false);
  }
});

test("table sort stays stable, puts missing data last and preserves original order", () => {
  const rows = [
    ["C", 10],
    ["D", null],
    ["B", 2],
    ["A", 2],
  ];
  const indexed = (descending: boolean) => sortedRows(rows, { column: 1, descending }).map((r) => r[0]);
  assert.deepEqual(indexed(false), ["B", "A", "C", "D"]);
  assert.deepEqual(indexed(true), ["C", "B", "A", "D"]);
  assert.deepEqual(
    sortedRows(rows).map((r) => r[0]),
    ["C", "D", "B", "A"],
  );
});

test("comparison highlights only an existing alternative", () => {
  const data = { kind: "comparison", title: "用时", columns: ["维度", "A", "B"], rows: [["秒", 3, 5]] };
  assert.ok(valid(data));
  assert.ok(valid({ ...data, recommended: 2 }));
  for (const recommended of [0, -1, 1.5, 3]) assert.equal(valid({ ...data, recommended }), false);
  assert.equal(valid({ ...data, columns: ["维度", "A"], rows: [["秒", 3]] }), false);
});

test("a flow can return to an earlier node and cannot contain dangling or duplicate edges", () => {
  const nodes = [
    { id: "a", label: "结果" },
    { id: "b", label: "重试" },
  ];
  const edge = { from: "a", to: "b", label: "失败" };
  const graph = { kind: "flow", title: "检查", nodes, edges: [edge, { from: "b", to: "a" }] };
  assert.ok(valid(graph));
  assert.equal(valid({ ...graph, nodes: [...nodes, nodes[0]] }), false);
  assert.equal(valid({ ...graph, edges: [...graph.edges, edge] }), false);
  assert.equal(valid({ ...graph, edges: [{ from: "x", to: "b" }] }), false);
});

test("snippets require supplied source, preserve indentation and bound lines and length", () => {
  const snippet = { kind: "snippet", title: "函数", path: "src/unknown.ts" };
  const sample = { ...snippet, code: "  throw Error('example')\r\n" };
  assert.deepEqual(readingSchema.parse(sample), sample);
  for (const code of [undefined, "", " \n", "x".repeat(16001), "a\r\n".repeat(300)])
    assert.equal(valid({ ...snippet, code }), false);
  assert.equal(valid({ ...sample, startLine: 0 }), false);
  assert.equal(valid({ ...sample, run: true }), false);
});

test("file references validate a positive ordered line range and disallow links", () => {
  const file = { kind: "file", title: "入口", path: "/example/not-on-disk.ts" };
  assert.ok(valid(file));
  assert.ok(valid({ ...file, line: 10, endLine: 10 }));
  for (const range of [{ line: 0 }, { endLine: 4 }, { line: 7, endLine: 6 }])
    assert.equal(valid({ ...file, ...range }), false);
  for (const path of ["https://example.com", "file:///etc/passwd", "a\u0000b", "a\nb"]) {
    assert.equal(valid({ ...file, path }), false);
    assert.equal(valid({ ...file, kind: "snippet", code: "x", path }), false);
  }
});
