import { desktopVersion } from "./desktop-version.mjs";
// Check that existing evidence belongs to this build before declaring the run complete.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const hash = async (path) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
const client = await hash("dist/client.js"),
  server = await hash("dist/server.js");
const extended = process.argv.includes("--live");
const unit = await readFile("dist/unit.xml", "utf8");
assert.match(unit, /<!-- fail 0 -->/);
assert.match(unit, /<!-- skipped 0 -->/);
assert.match(unit, /官方兼容检查/);
assert.match(unit, /拒绝伪造来源/);
const count = (unit.match(/<testcase /g) ?? []).length;
assert.ok(count > 0 && unit.includes("<!-- pass " + count + " -->"));

function checkBundles(name, r) {
  assert.equal(r.version, "0.22.4");
  assert.equal(r.plugin, "muzhi-intelligent-ui");
  assert.equal(r.clientSha256, client, "客户端已改动，请重跑 " + name);
  assert.equal(r.serverSha256, server, "服务端已改动，请重跑 " + name);
  assert.equal(r.relay, false);
  assert.equal(r.pluginRows, 1);
}

async function checkWeb(r, version) {
  assert.equal(r.webVersion, version);
  assert.equal(r.web.webAsset.matchesLocalFile, true);
  assert.deepEqual(r.web.pageErrors, []);
  for (const width of [1380, 390]) assert.ok(r.web.screenshots.some((shot) => shot.width === width));
  for (const shot of r.web.screenshots) {
    assert.match(shot.file, /^[a-z-]+\.png$/);
    const png = await readFile("artifacts/" + shot.file);
    assert.equal(png.readUInt32BE(16), shot.width);
    assert.equal(png.readUInt32BE(20), shot.height);
  }
}

async function checkRerun(source) {
  const tap = await readFile(source, "utf8");
  assert.match(tap, /^# tests 2$/m);
  assert.match(tap, /^# pass 1$/m);
  assert.match(tap, /^# fail 1$/m);
  assert.match(tap, /^ok 1 - login\.a /m);
  assert.match(tap, /^not ok 2 - login\.b /m);
  assert.doesNotMatch(tap, /cart\.c/);
}
const inputs = ["host", "host-web", "host-app"];
if (extended) inputs.push("coexist");
const reports = [];
for (const name of inputs) {
  const r = await readJson("artifacts/" + name + ".json");
  checkBundles(name, r);
  assert.equal(r.provider, "mock");
  assert.equal(r.loaded, "running");
  assert.equal(r.clientBundleMatches, true);
  assert.equal(r.ordinary.pluginRows, 0);
  assert.equal(name === "coexist" ? r.ordinary.intelligentUiTools : r.ordinary.pluginTools, 5);
  for (const check of [
    "wrong workspace",
    "outdated draft",
    "submit with stale draft",
    "stale submission",
    "outdated receipt",
  ])
    assert.ok(r.denied.includes(check));
  assert.equal(r.originalSessionTurns, 1);
  assert.deepEqual(r.delivered.selected, ["login.a", "login.b"]);
  assert.equal(r.untouchedTest, "cart.c");
  assert.deepEqual(
    r.phases.map((x) => [x.version, x.phase]),
    [
      [1, "ready"],
      [2, "sent"],
      [3, "running"],
      [4, "completed"],
    ],
  );
  assert.deepEqual(
    r.fixture.results.map((t) => [t.id, t.status]),
    [
      ["login.a", "passed"],
      ["login.b", "failed"],
    ],
  );
  await checkRerun(r.fixture.source);
  if (name !== "host") await checkWeb(r, name === "host-web" ? "0.22.4" : desktopVersion());
  reports.push(r);
}
const preview = await readJson("artifacts/browser.json");
assert.deepEqual(preview.errors, []);
for (const width of [320, 375, 1056])
  assert.ok(preview.records.some((row) => row.width === width && row.horizontalOverflow === false));
for (const flow of ["desktop", "mobile"]) assert.ok(preview.records.some((row) => row.flow === flow));
const app = reports[2];
const acceptance = [
  {
    name: "单元测试与官方版本检查",
    status: "passed",
    note: count + " 项通过，包含草稿竞态、重复提交和错误恢复",
  },
  {
    name: "普通文字对照",
    status: "passed",
    note: app.ordinary.pluginRows + " 条插件消息，" + app.ordinary.pluginTools + " 个附加工具",
  },
  {
    name: "原测试会话回传",
    status: "passed",
    note: app.delivered.selected.join("、") + "，送达 " + app.originalSessionTurns + " 次",
  },
  {
    name: "同一任务更新",
    status: "passed",
    note: app.pluginRows + " 条任务记录，" + app.phases.map((p) => "v" + p.version).join(" → "),
  },
  { name: "并发、草稿和旧回执", status: "passed", note: "拒绝错误工作区、旧草稿、过期提交和旧回执" },
  {
    name: "宿主界面与草稿恢复",
    status: "passed",
    note:
      "隔离 daemon " +
      app.version +
      "，浏览器加载 " +
      reports[1].webVersion +
      "、" +
      app.webVersion +
      " 资源",
  },
];

if (extended) {
  const co = reports[3];
  const { packages, guardedWorkers, settings } = co.coexistence;
  for (const id of ["genui", "better-paseo", "a2ui-for-paseo"])
    assert.equal(packages[id].status, "running");
  assert.equal(guardedWorkers, 4);
  for (const key of ["chatEnabled", "assistantMarkdown", "liveUiReplies"])
    assert.equal(settings["better-paseo"][key], true);
  assert.deepEqual(co.web.consoleErrors, []);
  for (const feature of ["Better Paseo Tasks", "GenUI Set", "restore A2UI", "restore draft"])
    assert.ok(
      co.web.actions.some((action) => action.includes(feature)),
      feature,
    );
  assert.equal(co.web.webAsset.sha256, app.web.webAsset.sha256);
  acceptance.push({
    name: "四插件共存 · 模拟 Agent",
    status: "passed",
    note: "GenUI 交互、Better Paseo 任务栏、A2UI 与本插件草稿恢复",
  });

  const live = await readJson("artifacts/live.json");
  checkBundles("live", live);
  await checkWeb(live, app.webVersion);
  assert.equal(live.web.webAsset.sha256, app.web.webAsset.sha256);
  assert.equal(live.provider, "iui-local");
  assert.equal(live.cloud, false);
  assert.ok(live.web.actions.some((action) => action.startsWith("open task from shortcut")));
  assert.ok(live.web.actions.some((action) => action.startsWith("dismiss completed shortcut")));
  for (const shot of ["shortcut", "desktop", "confirm", "result", "evidence"])
    assert.ok(live.web.screenshots.some((row) => row.file === "live-" + shot + ".png"));
  assert.equal(live.turns.length, 2);
  const [first, second] = live.turns;
  for (const turn of live.turns) {
    assert.equal(turn.agentId, live.agentId);
    assert.ok(turn.sessionId && turn.done && !turn.error);
    assert.ok(turn.inferences.length >= 3 && turn.inferences.every((x) => x.output > 0));
  }
  assert.equal(first.sessionId, second.sessionId);
  assert.notEqual(first.id, second.id);
  const successful = (turn) => turn.calls.filter((c) => !c.error);
  const [suite, card] = successful(first);
  const [run, receipt] = successful(second);
  assert.deepEqual(
    successful(first).map((c) => c.name),
    ["store_suite", "iui_failures"],
  );
  assert.deepEqual(
    successful(second).map((c) => c.name),
    ["store_rerun", "iui_receipt"],
  );
  const initial = await readJson("artifacts/live-fixture/initial.json");
  const report = await readJson("artifacts/live-fixture/rerun.json");
  assert.deepEqual(suite.output, initial);
  assert.deepEqual(card.input, initial);
  assert.equal(initial.source, "artifacts/live-fixture/initial.tap");
  const firstTap = await readFile(initial.source, "utf8");
  assert.match(firstTap, /^# tests 12$/m);
  assert.match(firstTap, /^# fail 3$/m);
  assert.deepEqual(live.web.initial, { taskId: initial.taskId, version: 1 });
  assert.deepEqual(live.web.preview, live.submitted);
  assert.deepEqual(JSON.parse(second.prompt.split("\n")[1]), live.submitted);
  assert.deepEqual(live.submitted.selected, ["login.a", "login.b"]);
  assert.equal(live.submitted.taskId, initial.taskId);
  assert.equal(live.submitted.version, 2);
  assert.deepEqual(run.input, { selected: live.submitted.selected });
  assert.deepEqual(run.output, report);
  assert.deepEqual(receipt.input, {
    taskId: initial.taskId,
    requestId: live.submitted.requestId,
    version: 2,
    phase: "completed",
    ...report,
  });
  assert.equal(report.source, "artifacts/live-fixture/rerun.tap");
  await checkRerun(report.source);
  assert.equal(live.reportSha256, await hash(report.source));
  assert.deepEqual(live.web.final, { taskId: initial.taskId, version: 3 });
  assert.equal(live.phase, "completed");
  assert.equal(live.unselectedPreserved, true);
  assert.deepEqual(
    live.execution.map((item) => [item.id, item.status, item.round]),
    [
      ["login.a", "passed", 1],
      ["login.b", "failed", 1],
      ["cart.c", "failed", 0],
    ],
  );
  const corrections = live.turns.filter((t) => t.correction).length;
  acceptance.push(
    {
      name: "轮次折叠后的入口",
      status: "passed",
      note: "从回复下方打开，隐藏入口后在原始时间线核对同一份 v" + live.web.final.version + " 结果",
    },
    {
      name: "本地模型与真实样例执行",
      status: "passed",
      note: live.model + "，专用测试提供方，轮内纠正 " + corrections + " 次",
    },
    {
      name: "同一模型会话与任务",
      status: "passed",
      note: initial.taskId + "，两轮对话，一条卡片。登录两项一过一败，购物车未重跑",
    },
  );
} else {
  acceptance.push({
    name: "本地模型与插件共存",
    status: "untested",
    note: "基础验证使用模拟 Agent。扩展验证另见 npm run check:live",
  });
}
acceptance.push({
  name: "日常桌面应用、Codex / Claude 及 iPhone",
  status: "untested",
  note: "未连接日常环境或真机",
});
const file = extended ? "artifacts/acceptance-live.json" : "artifacts/acceptance.json";
await writeFile(file, JSON.stringify(acceptance, null, 2) + "\n");
console.log("Verified current bundles, session evidence and fixture results.", file);
