import assert from "node:assert/strict";
import test from "node:test";
import { applySession } from "../client/apply-mode";
import { modePatch } from "../shared/preferences";

function simulated(patch: Record<string, unknown> = {}) {
  const target = { hostId: "local", id: "a", workspaceId: "w", ref: "ref" };
  const current: Record<string, unknown> = { ...target, ...patch };
  const ops: unknown[] = [];
  const handle = {
    refresh: async () => ({ agent: current }),
    setMetadata: async (input: unknown) => {
      ops.push(input);
    },
    reload: async () => {
      ops.push("reload");
      return { agent: current };
    },
    status: "idle",
    activeTurn: null as null | string,
    pendingPermissions: [] as string[],
  };
  const context = { agent: target, paseo: { agents: { ref: () => handle } } } as unknown as Parameters<
    typeof applySession
  >[0];
  return { context, current, handle, ops };
}
test("刷新只重载当前会话，关闭与恢复继承先保存再重载", async () => {
  const { context, ops } = simulated();
  await applySession(context);
  await applySession(context, "text");
  await applySession(context, "inherit");
  assert.deepEqual(ops, ["reload", modePatch("text"), "reload", modePatch("inherit"), "reload"]);
});
test("拒绝后台、身份变更、归档、授权待决、排队与运行中的会话", async () => {
  for (const patch of [
    { background: true },
    { backgroundWork: { count: 1 } },
    { nextTurnPending: true },
    { archivedAt: "date" },
    { id: "b" },
    { workspaceId: "x" },
  ]) {
    const { context, ops } = simulated(patch);
    await assert.rejects(applySession(context, "rich"), /空闲/);
    assert.deepEqual(ops, []);
  }
  for (const patch of [
    { pendingPermissions: ["approval"] },
    { activeTurn: "turn" },
    { status: "running" },
  ]) {
    const { context, handle, ops } = simulated();
    Object.assign(handle, patch);
    await assert.rejects(applySession(context), /空闲/);
    assert.deepEqual(ops, []);
  }
});
test("偏好落盘期间会话开始工作，禁止重载。重复点击不会插队", async () => {
  const { context, handle, ops } = simulated();
  handle.setMetadata = async (input) => {
    ops.push(input);
    handle.activeTurn = "new";
  };
  const first = applySession(context, "quiet");
  await assert.rejects(applySession(context), /正在刷新/);
  await assert.rejects(first, /已保存/);
  assert.deepEqual(ops, [modePatch("quiet")]);
  handle.activeTurn = null;
  await applySession(context);
  assert.deepEqual(ops, [modePatch("quiet"), "reload"]);
});
