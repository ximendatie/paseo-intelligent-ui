import assert from "node:assert/strict";
import test from "node:test";
import type { PaseoApi } from "@getpaseo/client";
import { Tasks } from "../server/tasks";
import { receive, reserve, saveDraft } from "../shared/flow";
import { createTask, ENABLED, KIND, message, summary, type Initial, type Receipt } from "../shared/task";

const scope = { agentId: "agent-1", workspaceId: "workspace-1", taskId: "run-42" };
const initial: Initial = {
  taskId: scope.taskId,
  title: "回归测试",
  total: 12,
  source: "initial.tap",
  failures: ["login.a", "login.b", "cart.c"].map((id, i) => ({
    id,
    name: id,
    group: i < 2 ? "登录" : "购物车",
    reason: "超时",
    log: "首轮记录",
  })),
};
const submit = {
  ...scope,
  version: 1,
  revision: 0,
  requestId: "req-001",
  selected: ["login.a", "login.b"],
};
const running: Receipt = {
  taskId: scope.taskId,
  requestId: submit.requestId,
  version: 2,
  phase: "running",
};
const pass = { id: "login.a", status: "passed" as const, reason: "通过" };
const fail = { id: "login.b", status: "failed" as const, reason: "依然超时" };
const completed: Receipt = {
  ...running,
  version: 3,
  phase: "completed",
  source: "rerun.tap",
  results: [fail, pass],
};

// Emulate the subset of the SDK used by Tasks. Reads return detached snapshots so a
// mutation that skipped setMetadata cannot masquerade as a successful write.
function localHost() {
  const state = {
    metadata: { [ENABLED]: true, other: "保留" } as Record<string, unknown>,
    rows: [] as unknown[],
    messages: [] as {
      agent: string;
      text: string;
      options: { messageId: string; activeTurnBehavior: string };
    }[],
    archivedAt: null as string | null,
    failAppend: false,
    failWrite: false,
    send: async (): Promise<void> => {},
  };
  const api = {
    agents: {
      ref: (agent: string) => ({
        async refresh() {
          return {
            agent: {
              id: agent,
              workspaceId: scope.workspaceId,
              archivedAt: state.archivedAt,
              metadata: structuredClone(state.metadata),
            },
          };
        },
        async setMetadata(patch: Record<string, unknown>) {
          if (state.failWrite) throw Error("元数据不可写");
          for (const [key, value] of Object.entries(patch)) {
            if (value === null) delete state.metadata[key];
            else state.metadata[key] = structuredClone(value);
          }
        },
        timeline: {
          async append(row: unknown) {
            if (state.failAppend) throw Error("时间线写入失败");
            state.rows.push(row);
          },
        },
        async send(text: string, options: { messageId: string; activeTurnBehavior: string }) {
          state.messages.push({ agent, text, options });
          await state.send();
        },
      }),
    },
  } as unknown as PaseoApi;
  const tasks = new Tasks();
  return { state, api, tasks, create: () => tasks.create(api, scope, "原会话", initial) };
}

function latch() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

test("时间线追加失败回滚，重试只能留下一个任务条目", async () => {
  const { api, tasks, state, create } = localHost();
  state.failAppend = true;
  await assert.rejects(create(), /时间线写入失败/);
  await assert.rejects(tasks.read(api, scope), /未找到/);
  state.failAppend = false;
  await create();
  await assert.rejects(create(), /已.*存在/);
  assert.deepEqual(state.rows, [
    { type: "plugin", kind: KIND, id: "iui-" + scope.taskId, version: 1, data: scope },
  ]);
  assert.equal(state.metadata.other, "保留");
});

test("拒绝跨工作区和复制到其他会话的任务，关闭开关后保留只读历史", async () => {
  const { api, tasks, state, create } = localHost();
  const before = await create();
  await assert.rejects(tasks.submit(api, { ...submit, workspaceId: "workspace-2" }), /工作区/);
  await assert.rejects(tasks.submit(api, { ...submit, agentId: "agent-2" }), /归属/);
  await assert.rejects(tasks.read(api, { ...scope, taskId: "missing" }), /未找到/);
  state.archivedAt = "2026-12-31T00:00:00Z";
  await assert.rejects(tasks.submit(api, submit), /原会话/);
  state.archivedAt = null;
  state.metadata[ENABLED] = false;
  await assert.rejects(tasks.submit(api, submit), /开启/);
  assert.deepEqual(await tasks.read(api, scope), before);
  assert.equal(state.messages.length, 0);
});

test("送达记录写入失败或任务数据损坏时不发消息，修复后可以原请求重试", async () => {
  const { api, tasks, state, create } = localHost();
  const before = await create();
  state.failWrite = true;
  await assert.rejects(tasks.submit(api, submit), /元数据不可写/);
  assert.deepEqual(await tasks.read(api, scope), before);
  state.failWrite = false;
  const key = Object.keys(state.metadata).find((k) => k.endsWith(scope.taskId));
  assert.ok(key);
  state.metadata[key] = { ...before, version: "bad" };
  await assert.rejects(tasks.submit(api, submit));
  assert.equal(state.messages.length, 0);
  state.metadata[key] = before;
  assert.equal((await tasks.submit(api, submit)).phase, "sent");
  assert.equal(state.messages.length, 1);
});

test("两端同时写草稿仅一端成功，重建服务恢复已确认选择和版本", async () => {
  const { api, tasks, state, create } = localHost();
  await create();
  const draft = { ...scope, version: 1, revision: 0, selected: ["login.b"] };
  const [first, second] = await Promise.allSettled([
    tasks.draft(api, draft),
    tasks.draft(api, { ...draft, selected: ["cart.c"] }),
  ]);
  assert.equal(first.status, "fulfilled");
  assert.equal(second.status, "rejected");
  assert.match(second.reason.message, /草稿/);
  const restored = await new Tasks().read(api, scope);
  assert.deepEqual(restored.draft, { revision: 1, selected: ["login.b"] });
  assert.equal(restored.version, 1);
  await assert.rejects(tasks.submit(api, submit), /草稿/);
  assert.equal(state.messages.length, 0);
  assert.deepEqual((await tasks.draft(api, { ...draft, revision: 1, selected: [] })).draft.selected, []);
});

test("拒绝空提交、越界、重复、旧版本和其他任务的选择", () => {
  const task = createTask(scope, "原会话", initial);
  assert.throws(() => reserve(task, { ...submit, selected: [] }), /至少/);
  for (const selected of [
    ["login.a", "login.a"],
    ["login.a", "unknown"],
  ]) {
    assert.throws(() => reserve(task, { ...submit, selected }), /选择/);
    assert.throws(() => saveDraft(task, { ...submit, selected, revision: 0 }), /选择/);
  }
  assert.throws(() => reserve(task, { ...submit, version: 2 }), /版本/);
  assert.throws(() => reserve(task, { ...submit, taskId: "other" }), /不匹配/);
});

test(
  "发送前持久化，同号重放只送一次，迟到的发送确认不覆盖更新的执行回执",
  { timeout: 3000 },
  async () => {
    const { api, tasks, state, create } = localHost();
    await create();
    const started = latch(),
      finish = latch();
    state.send = async () => {
      started.release();
      await finish.wait;
    };
    const outgoing = tasks.submit(api, submit);
    await started.wait;
    try {
      const replay = await new Tasks().submit(api, submit);
      assert.equal(replay.phase, "sending");
      assert.equal(replay.history.length, 1);
      await assert.rejects(tasks.submit(api, { ...submit, selected: ["cart.c"] }), /编号/);
      await assert.rejects(tasks.submit(api, { ...submit, requestId: "other" }), /版本/);
      await assert.rejects(tasks.submit(api, { ...submit, requestId: "other", version: 2 }), /等待/);
      assert.equal(state.messages.length, 1);
      const [sent] = state.messages;
      assert.equal(sent?.agent, scope.agentId);
      assert.equal(sent?.text, message(submit));
      assert.equal(sent?.options.activeTurnBehavior, "queue");
      assert.ok(sent?.options.messageId);
      await tasks.receipt(api, scope, running);
      await tasks.receipt(api, scope, completed);
    } finally {
      finish.release();
    }
    const result = await outgoing;
    assert.equal(result.phase, "completed");
    assert.equal(result.version, 4);
    assert.deepEqual(await tasks.submit(api, submit), result);
    assert.equal(state.messages.length, 1);
    assert.equal(state.rows.length, 1);
  },
);

test("并发连点和后续订阅仅产生一轮发送，取消订阅后不再推送", async () => {
  const { api, tasks, state, create } = localHost();
  await create();
  const phases: string[] = [];
  const stop = await tasks.subscribe(api, scope, async (task) => {
    phases.push(task.phase);
  });
  await Promise.all(Array.from({ length: 6 }, () => tasks.submit(api, submit)));
  assert.equal(state.messages.length, 1);
  assert.deepEqual(phases, ["ready", "sending", "sent"]);
  const restored: string[] = [];
  const release = await tasks.subscribe(api, scope, async (task) => {
    restored.push(task.phase);
  });
  stop();
  await tasks.receipt(api, scope, running);
  await tasks.receipt(api, scope, completed);
  assert.deepEqual(restored, ["sent", "running", "completed"]);
  assert.deepEqual(phases, ["ready", "sending", "sent"]);
  release();
});

test("断线订阅被移除，不阻塞其他设备的新状态", async () => {
  const { api, tasks, create } = localHost();
  await assert.rejects(
    tasks.subscribe(api, scope, async () => {}),
    /不存在/,
  );
  await create();
  const offline: string[] = [],
    live: string[] = [];
  const stop = await tasks.subscribe(api, scope, async (task) => {
    offline.push(task.phase);
    if (task.phase === "sending") throw Error("已离线");
  });
  const release = await tasks.subscribe(api, scope, async (task) => {
    live.push(task.phase);
  });
  await tasks.submit(api, submit);
  await tasks.receipt(api, scope, running);
  assert.deepEqual(offline, ["ready", "sending"]);
  assert.deepEqual(live, ["ready", "sending", "sent", "running"]);
  stop();
  release();
});

test("发送超时不代表失败或通过，重连不盲重发，接受迟到的有效回执", async () => {
  const { api, tasks, state, create } = localHost();
  const before = await create();
  state.send = async () => {
    throw Error("timeout");
  };
  const uncertain = await tasks.submit(api, submit);
  assert.equal(uncertain.phase, "uncertain");
  assert.deepEqual(uncertain.tests, before.tests);
  const afterRestart = new Tasks();
  assert.deepEqual(await afterRestart.submit(api, submit), uncertain);
  assert.equal(state.messages.length, 1);
  await afterRestart.receipt(api, scope, running);
  assert.equal((await afterRestart.receipt(api, scope, completed)).phase, "completed");
});

test("错误回执须有原因，恢复选择后显式重试，旧请求不能覆盖新一轮", async () => {
  const { api, tasks, state, create } = localHost();
  const before = await create();
  await tasks.submit(api, submit);
  await assert.rejects(tasks.receipt(api, scope, { ...running, phase: "error" }), /原因/);
  const result = await tasks.receipt(api, scope, {
    ...running,
    phase: "error",
    error: "无法读取测试文件",
  });
  assert.equal(result.phase, "error");
  assert.equal(result.error, "无法读取测试文件");
  assert.deepEqual(result.tests, before.tests);
  assert.deepEqual(result.draft.selected, submit.selected);
  const next = await tasks.submit(api, {
    ...submit,
    requestId: "req-002",
    version: result.version,
    revision: result.draft.revision,
  });
  assert.equal(next.error, null);
  assert.equal(next.history.length, 2);
  assert.notEqual(state.messages[0]?.options.messageId, state.messages[1]?.options.messageId);
  await assert.rejects(tasks.receipt(api, scope, { ...completed, version: next.version }), /过期/);
  assert.deepEqual(await tasks.submit(api, submit), next);
  assert.equal(state.messages.length, 2);
});

test("拒绝错号、旧版、缺证据、部分结果、重复结果和未选项，不改变任务", () => {
  const pending = reserve(createTask(scope, "原会话", initial), submit);
  assert.throws(() => receive(pending, { ...running, source: "not-started.tap" }), /启动/);
  const task = receive(pending, running);
  const invalid: Receipt[] = [
    { ...running, version: task.version },
    { ...completed, taskId: "other" },
    { ...completed, requestId: "other" },
    { ...completed, version: 2 },
    { ...completed, source: " " },
    { ...completed, error: "有错误" },
    { ...completed, results: undefined },
    { ...completed, results: [pass] },
    { ...completed, results: [pass, pass] },
    { ...completed, results: [pass, { ...fail, id: "cart.c" }] },
  ];
  const original = structuredClone(task);
  for (const receipt of invalid) assert.throws(() => receive(task, receipt));
  assert.deepEqual(task, original);
});

test("结果按 ID 更新，已通过项不可再次提交，未选项完整保留首轮来源与时间", () => {
  const before = createTask(scope, "原会话", initial, 100);
  const task = receive(receive(reserve(before, submit, 200), running, 300), completed, 400);
  assert.deepEqual(
    task.tests.map((t) => [t.id, t.status, t.source, t.at, t.round]),
    [
      ["login.a", "passed", "rerun.tap", 400, 1],
      ["login.b", "failed", "rerun.tap", 400, 1],
      ["cart.c", "failed", "initial.tap", 100, 0],
    ],
  );
  assert.equal(task.tests[0]?.log, undefined);
  assert.deepEqual(task.tests[2], before.tests[2]);
  assert.deepEqual(summary(task, []), { passed: 10, failed: 2, selected: 0 });
  assert.throws(() => receive(task, { ...completed, version: task.version }), /过期/);
  assert.throws(() => reserve(task, { ...submit, version: task.version, requestId: "req-002" }), /选择/);
});

test("宿主发送一直无响应时在指定期限内转为送达待核实", { timeout: 1000 }, async () => {
  const { api, state, create } = localHost();
  await create();
  state.send = () => new Promise<void>(() => {});
  const tasks = new Tasks(10);
  const next = await tasks.submit(api, submit);
  assert.equal(next.phase, "uncertain");
  await tasks.submit(api, submit);
  assert.equal(state.messages.length, 1);
});
