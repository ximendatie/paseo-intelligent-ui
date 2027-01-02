import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertPluginCompatibility } from "@getpaseo/protocol/plugin-requirements";
import { createTask, summary, visible, message } from "../shared/task";

test("宿主官方兼容检查分别约束 daemon、桌面及旧版本", () => {
  const manifest = JSON.parse(readFileSync("paseo-plugin.json", "utf8"));
  const check = (runtime: "app" | "daemon", version: string) =>
    assertPluginCompatibility({ ...manifest, runtime, version });
  check("app", "0.23.2");
  check("app", "0.23.3");
  assert.throws(() => check("app", "0.23.1"));
  check("app", "0.22.4");
  check("daemon", "0.22.4");
  assert.throws(() => check("daemon", "0.23.2"));
  assert.throws(() => check("app", "0.22.3"));
  assert.throws(() => check("app", "0.24.0"));
});

test("筛选时保留跨组选择，预览只含选中的测试", () => {
  const scope = { agentId: "agent", workspaceId: "workspace", taskId: "run42" };
  const failures = ["login.1", "login.2", "cart"].map((id, i) => ({
    id,
    name: id,
    group: i < 2 ? "登录" : "购物车",
    reason: "超时",
  }));
  const input = { taskId: scope.taskId, title: "检查", source: "base.json", total: 12, failures };
  const task = createTask(scope, "原会话", input);
  const selected = visible(task, "登录").map((t) => t.id);
  assert.equal(visible(task, "购物车").length, 1);
  assert.deepEqual(summary(task, selected), { failed: 3, passed: 9, selected: 2 });
  const body = message({ ...scope, version: 1, revision: 0, selected, requestId: "req1" });
  assert.match(body, /login.1.*login.2/);
  assert.doesNotMatch(body, /cart/);
  assert.throws(() => createTask(scope, "会话", { ...input, failures: [...failures, ...failures] }));
});

test("严格的 RPC 与 Agent 输入拒绝命令、空来源和额外会话字段", async () => {
  const { submitSchema, initialSchema, receiptSchema } = await import("../shared/task");
  const submit = {
    agentId: "agent",
    workspaceId: "workspace",
    taskId: "run",
    version: 1,
    revision: 0,
    requestId: "test-001",
    selected: ["login.a"],
  };
  assert.ok(submitSchema.safeParse(submit).success);
  assert.ok(!submitSchema.safeParse({ ...submit, command: "echo hi" }).success);
  assert.ok(!submitSchema.safeParse({ ...submit, selected: ["login.a\nmore"] }).success);
  const fixture = {
    taskId: "run",
    title: "检查",
    total: 1,
    source: "test.tap",
    failures: [{ id: "login.a", group: "登录", name: "会话", reason: "失败" }],
  };
  assert.ok(!initialSchema.safeParse({ ...fixture, agentId: "override" }).success);
  assert.ok(!initialSchema.safeParse({ ...fixture, source: "   " }).success);
  assert.ok(
    !receiptSchema.safeParse({
      taskId: "run",
      requestId: "test-001",
      version: 2,
      phase: "completed",
      results: [{ id: "login.a", status: "maybe", reason: "?" }],
    }).success,
  );
});
