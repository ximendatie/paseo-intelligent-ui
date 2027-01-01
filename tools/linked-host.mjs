// Runs only from the disposable host. The agent is a mock, the plugin and web assets are real.
import assert from "node:assert/strict";
import { tsImport } from "tsx/esm/api";

export async function linkedScenario({ context, host, ui, agent, api, eventually, id }) {
  const { stay } = await tsImport("./linked-scenes.ts", import.meta.url);
  const { surfaceId } = stay;
  const initial = { date: "2027-03-29", nights: 5, total: 3600 };
  const edited = { date: "2027-03-30", nights: 4, total: 2880 };
  const submit = (input) => context.catalog.executeTool("iui_compose", input);
  const rows = async () =>
    (await host.agentManager.getTimeline(agent.id)).filter(
      (item) => item.type === "plugin" && item.pluginId === id,
    );
  const stored = async () => {
    const snapshot = await api.agents.ref(agent.id).refresh();
    const state = snapshot?.agent.metadata?.["muzhi.iui.surface." + surfaceId];
    assert.equal(state?.agentId, agent.id);
    assert.equal(state.workspaceId, agent.workspaceId);
    assert.equal(state.taskId, surfaceId);
    return state;
  };
  const first = await submit(stay);
  assert.ok(!first.isError, JSON.stringify(first.content).slice(0, 500));
  assert.deepEqual(JSON.parse(first.content[0].text), { surfaceId, version: 1, complete: true });
  const before = await stored();
  assert.equal(before.version, 1);
  assert.equal(before.delivery, null);
  const originalRows = await rows();
  assert.equal(originalRows.length, 1);
  await ui.linkedStart(initial);

  // At the default 5 nights the expression works. The last selectable
  // check-in leaves only 2 nights, which must fail before persisting a patch.
  const metric = stay.nodes.find((n) => n.id === "total");
  assert.equal(metric.kind, "metric");
  const rejected = await submit({
    surfaceId,
    mode: "patch",
    expectedVersion: 1,
    nodes: [{ ...metric, expr: "1/(nights-2)" }],
  });
  assert.equal(rejected.isError, true, "Preflight must reject the divide-by-zero patch");
  const diagnostic = rejected.content[0].text;
  assert.match(diagnostic, /nodes\[0\]\.expr .*试算.*除数为零/);
  assert.deepEqual(await stored(), before);
  assert.deepEqual(await rows(), originalRows);
  const preview = await ui.linkedPreview(initial, edited);
  assert.equal(context.turns.length, 0);
  assert.deepEqual(await stored(), before);
  assert.match(preview.requestId, /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}$/);
  assert.deepEqual(preview, {
    surfaceId,
    expectedVersion: 1,
    requestId: preview.requestId,
    index: 0,
    kind: "scene",
    title: stay.title,
    values: { 入住日期: edited.date, 房型: "庭院房" },
  });
  await ui.composeConfirm();
  await eventually(() => context.turns.length === 1, "stay delivered to original mock session");
  const prompt = context.turns[0];
  const body =
    typeof prompt === "string"
      ? prompt
      : prompt
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n");
  const answer = JSON.parse(body.split("\n")[1]);
  assert.deepEqual(answer, preview);
  const after = await stored();
  assert.equal(after.version, 1);
  assert.equal(after.delivery.phase, "sent");
  assert.equal(after.delivery.requestId, answer.requestId);
  assert.deepEqual(after.delivery.values, answer.values);
  assert.deepEqual(await rows(), originalRows);
  assert.equal(context.turns.length, 1);
  return {
    surfaceId,
    versionAfter: after.version,
    pluginRows: originalRows.length,
    originalSessionTurns: context.turns.length,
    previewTurns: 0,
    preflight: { rejected: true, diagnostic, unchanged: true },
    initial,
    edited,
    preview,
    answer,
  };
}
