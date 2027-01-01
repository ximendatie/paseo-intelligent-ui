import test from "node:test";
import assert from "node:assert/strict";
import { Session } from "../client/session";
import { createTask, type Submit } from "../shared/task";
import { reserve, saveDraft } from "../shared/flow";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
function stub(host: string) {
  const scope = { agentId: "agent", workspaceId: "work", taskId: "suite" };
  const submitted: Submit[] = [];
  let task = createTask(scope, "标签", {
    taskId: "suite",
    title: "测试",
    total: 3,
    source: "report.tap",
    failures: ["a", "b"].map((id) => ({ id, group: "登录", name: id, reason: "失败" })),
  });
  let connected = true;
  const session = new Session(
    scope,
    {
      async read() {
        if (!connected) throw Error();
        return task;
      },
      async save(draft) {
        if (!connected) throw Error();
        task = saveDraft(task, draft);
        session.accept(task);
        return task;
      },
      async submit(input) {
        submitted.push(input);
        task = reserve(task, input);
        session.accept(task);
        return { ...task, phase: "sent" };
      },
    },
    host,
  );
  session.accept(task);
  return {
    session,
    scope,
    submitted,
    read: () => task,
    network: (on: boolean) => {
      connected = on;
    },
  };
}

test("勾选后立刻预览，使用已确认的新草稿修订号，连点仅送达一次", async () => {
  const { session, submitted } = stub("quick");
  session.choose(["a", "b"]);
  session.review();
  await tick();
  assert.equal(session.snapshot().preview?.revision, 1);
  session.cancel();
  session.choose(["a"]);
  session.review();
  await tick();
  assert.equal(session.snapshot().preview?.revision, 2);
  await Promise.all([session.confirm(), session.confirm()]);
  assert.equal(submitted.length, 1);
  assert.deepEqual(submitted[0]?.selected, ["a"]);
  assert.equal(session.snapshot().task?.phase, "sent");
});
test("其他设备提交、迟到的旧推送和刷新不会自动确认或重发", async () => {
  const { session, scope, read, submitted } = stub("peer");
  session.choose(["a", "b"]);
  session.review();
  await tick();
  const stale = read();
  const sent = reserve(stale, { ...scope, selected: ["a"], version: 1, revision: 1, requestId: "peer" });
  session.accept(sent);
  session.accept(stale);
  await session.refresh();
  assert.match(session.snapshot().conflict!, /v1 → v2/);
  assert.equal(session.snapshot().preview, undefined);
  await session.confirm();
  assert.equal(submitted.length, 0);
});
test("断线后保留勾选，重连只刷新，用户需再次预览和确认", async () => {
  const { session, submitted, network } = stub("offline");
  network(false);
  session.choose(["a"]);
  session.review();
  await tick();
  assert.match(session.snapshot().error!, /本机/);
  network(true);
  await session.refresh();
  assert.deepEqual(session.snapshot().selected, ["a"]);
  assert.equal(submitted.length, 0);
  session.review();
  await tick();
  await session.confirm();
  assert.equal(submitted.length, 1);
});
