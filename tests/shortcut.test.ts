import assert from "node:assert/strict";
import test from "node:test";
import { hasRow, latestTask, mountRow, viewKey, watchRows } from "../client/shortcut";
import { createTask, ENABLED, taskKey } from "../shared/task";

function fixture(taskId: string, at: number) {
  return createTask(
    { taskId, agentId: "agent", workspaceId: "workspace" },
    "原会话",
    {
      taskId,
      title: "测试",
      total: 2,
      source: "report.tap",
      failures: [{ id: "a", name: "测试项", group: "组", reason: "失败" }],
    },
    at,
  );
}

test("普通文字、未启用、跨会话、跨工作区及损坏数据均无任务入口", () => {
  const task = fixture("case", 1);
  const row = { [taskKey(task)]: task };
  const enabled = { [ENABLED]: true };
  const data = { ...row, ...enabled };
  for (const metadata of [
    {},
    { ...row, [ENABLED]: false },
    enabled,
    { ...enabled, [taskKey(task)]: {} },
    { ...enabled, "other.k": task },
    { ...enabled, "muzhi.iui.v1.wrong": task },
  ])
    assert.equal(latestTask(metadata, "agent", "workspace"), undefined);
  assert.equal(latestTask(data, "wrong", "workspace"), undefined);
  assert.equal(latestTask(data, "agent", "wrong"), undefined);
  assert.deepEqual(latestTask(row, "agent", "workspace"), task);
  assert.deepEqual(latestTask(data, "agent", "workspace"), task);
});

test("入口按用例结果和新请求时间选择最近的任务", () => {
  const first = fixture("first", 1),
    second = fixture("second", 2);
  const metadata = { [ENABLED]: true, [taskKey(second)]: second, [taskKey(first)]: first };
  assert.equal(latestTask(metadata, "agent", "workspace")?.taskId, second.taskId);
  first.request = { base: 1, at: 3, requestId: "new", selected: ["a"] };
  assert.equal(latestTask(metadata, "agent", "workspace")?.taskId, first.taskId);
});

test("已挂载的时间线行只隐藏所在宿主与会话的入口，折叠后恢复", () => {
  const scope = fixture("a", 1);
  const key = viewKey("host", scope);
  const seen: boolean[] = [];
  const unsubscribe = watchRows(() => seen.push(hasRow(key)));
  const unmountA = mountRow(key),
    unmountB = mountRow(key);
  assert.ok(hasRow(key));
  assert.ok(!hasRow(viewKey("another", scope)));
  assert.ok(!hasRow(viewKey("host", { ...scope, agentId: "another" })));
  unmountA();
  assert.ok(hasRow(key));
  unmountB();
  assert.ok(!hasRow(key));
  unsubscribe();
  assert.deepEqual(seen, [true, true, true, false]);
});
