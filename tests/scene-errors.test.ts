import { defaults } from "../shared/preferences";
import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import contribute from "../index.server";
import { ENABLED } from "../shared/task";
import { assemble, composeInput, sceneCatalog, type Compose } from "../shared/scene";
import { composeFailure } from "../shared/scene-errors";

const source = composeInput.parse(sceneCatalog().example);
const scene = assemble(undefined, source, 1);
const root = source.nodes[0]!;
const cost = source.nodes[2]!;
function feedback(nodes: Compose["nodes"], patch?: Partial<Compose>) {
  const input = { ...source, nodes, ...patch };
  const before = structuredClone(input);
  try {
    assemble(patch ? scene : undefined, composeInput.parse(input), 2);
  } catch (error) {
    assert.deepEqual(input, before);
    const message = composeFailure(error);
    assert.doesNotMatch(message, /privateKey/);
    assert.ok(message.length <= 440);
    return message;
  }
  assert.fail("输入应被拒绝");
}
test("字段错误一次定位多个节点，未知属性与输入内容不回显", () => {
  const msg = feedback([
    { ...root, children: [{ id: "privateKey" }] },
    { ...source.nodes[1]!, value: "privateKey" },
    { ...cost, emphasis: true, privateKey: "privateKey" },
    { id: "extra", kind: "privateKey" },
  ]);
  assert.match(msg, /nodes\[0\]\.children\[0\].*字符串/);
  assert.match(msg, /nodes\[1\]\.value.*数字/);
  assert.match(msg, /nodes\[2\]\.emphasis.*布尔表达式/);
  assert.match(msg, /nodes\[2\].*额外字段/);
  assert.match(msg, /nodes\[3\]\.kind.*iui_catalog/);
});
test("非法 id、根容器、重复节点和子引用会给出修正位置", () => {
  assert.match(feedback([{ ...root, id: "privateKey-id" }]), /nodes\[0\]\.id.*连字符/);
  assert.match(feedback([cost]), /nodes.*id=root.*kind=stack/);
  assert.match(feedback([{ ...root, kind: "row" }]), /nodes\[0\]\.kind.*根容器/);
  assert.match(feedback([root, root]), /nodes\[1\]\.id.*重复/);
  assert.match(
    feedback([{ ...root, children: ["privateKey"] }]),
    /nodes\[0\]\.children\[0\].*引用不存在/,
  );
});
test("patch 按本批次定位，受删除影响的已有节点按原序定位", () => {
  const patch = { mode: "patch" } as const;
  assert.match(feedback([{ ...cost, expr: "privateKey + 2" }], patch), /nodes\[0\]\.expr.*引用未定义/);
  assert.match(feedback([{ ...cost, expr: "cost" }], patch), /nodes\[0\]\.expr.*循环/);
  assert.match(feedback([{ ...cost, expr: "privateKey + (" }], patch), /nodes\[0\]\.expr.*括号/);
  assert.match(
    feedback([{ ...root, children: ["cost"] }], { ...patch, remove: ["seats"] }),
    /existing\.nodes\[2\]\.expr.*未定义/,
  );
  assert.match(feedback([], { ...patch, remove: ["seats"] }), /existing\.nodes\[0\]\.children\[0\]/);
});
test("图表公式错误精确到具体序列和数值", () => {
  const msg = feedback([
    { ...root, children: ["chart"] },
    {
      id: "chart",
      kind: "line",
      labels: ["A", "B"],
      series: [{ name: "privateKey", values: [1, "1/0"] }],
    },
  ]);
  assert.match(msg, /nodes\[1\]\.series\[0\]\.values\[1\].*除数/);
});
test("工具错误限长、保留冲突版本，未知宿主错误不泄露", () => {
  const msg = feedback(
    Array.from({ length: 80 }, (_, i) => ({ ...cost, id: "cost" + i, emphasis: true })),
  );
  assert.ok(msg.split("\n").length <= 6);
  assert.equal(composeFailure(new Error("界面已更新。当前版本 9")), "界面已更新。当前版本 9");
  assert.doesNotMatch(composeFailure(new Error("privateKey")), /privateKey/);
  const badMetadata = z.record(z.string(), z.number()).safeParse({ privateKey: "privateKey" });
  assert.doesNotMatch(composeFailure(badMetadata.error), /privateKey/);
});

test("已启用会话中的 iui_compose 返回可修正的错误，不写入 metadata", async () => {
  type Tool = {
    name: string;
    execute(input: Compose, ctx: unknown): Promise<{ isError?: boolean; text: string }>;
  };
  type Hook = (args: unknown) => Promise<{ tools: Tool[] }>;
  let hook!: Hook;
  contribute({
    registerSettings: () => ({ read: async () => ({ status: "ready", values: defaults }) }),
    handle() {},
    addHook(_event: string, open: Hook) {
      hook = open;
    },
  } as never);
  const agent = { id: "a", workspaceId: "w", metadata: { [ENABLED]: true } };
  const { tools } = await hook({
    request: {
      ...agent,
      purpose: "interactive",
      capabilities: { tools: true, disabledTools: [] },
      tools: [],
    },
  });
  const compose = tools.find((t) => t.name === "iui_compose")!;
  let writes = 0;
  const ref = () => ({
    refresh: async () => ({ agent }),
    setMetadata: async () => {
      writes++;
    },
  });
  const input = { ...source, nodes: [root, source.nodes[1]!, { ...cost, expr: "privateKey + 5" }] };
  const result = await compose.execute(input, { agent, paseo: { agents: { ref } } });
  assert.equal(result.isError, true);
  assert.match(result.text, /nodes\[2\]\.expr.*引用未定义/);
  assert.doesNotMatch(result.text, /privateKey/);
  assert.equal(writes, 0);
});
