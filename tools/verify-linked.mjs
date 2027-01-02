import { desktopVersion } from "./desktop-version.mjs";
// Only read saved test artifacts. Never report historical model runs as a new build.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { assemble, compute, composeInput, validateSceneAnswer, byId, describe } from "../shared/scene.ts";
import { stay, sales } from "./linked-scenes.ts";
import { preflight } from "../shared/preflight.ts";
const json = async (file) => JSON.parse(await readFile("artifacts/" + file + ".json", "utf8"));
const hash = (b) => createHash("sha256").update(b).digest("hex");
const digest = async (f) => hash(await readFile(f));
const unit = await readFile("dist/unit.xml", "utf8");
assert.match(unit, /<!-- fail 0 -->/);
assert.match(unit, /<!-- skipped 0 -->/);
for (const name of [
  "all 21 travel combinations",
  "all 147 store and range",
  "layout uses actual width",
  "invalid date, filter and brush",
])
  assert.ok(unit.includes(name));
const report = await json("linked-browser");
assert.equal(report.htmlSha256, await digest("artifacts/linked.html"));
assert.deepEqual(report.errors, []);
assert.equal(report.checks.length, 12);
assert.equal(report.actions.length, 3);
const hashes = new Set();
async function png(path, width, height) {
  const bytes = await readFile(path);
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(bytes.readUInt32BE(16), width);
  if (height !== undefined) assert.equal(bytes.readUInt32BE(20), height);
  else assert.ok(bytes.readUInt32BE(20) >= 850);
  return hash(bytes);
}
for (const [variant, width, dark] of [
  ["desk", 1280, false],
  ["phone", 390, true],
  ["small", 320, false],
]) {
  const rows = report.checks.filter((c) => c.variant === variant);
  assert.deepEqual(
    rows.map((c) => c.name),
    ["stay", "changed", "error", "filter"],
  );
  for (const c of rows) {
    const path = "output/playwright/linked/" + variant + "-" + c.name + ".png";
    assert.equal(c.shot, path);
    assert.equal(c.width, width);
    assert.equal(c.dark, dark);
    assert.equal(c.fits, true);
    assert.equal(c.sha256, await png(path, width));
    hashes.add(c.sha256);
  }
  assert.deepEqual(
    report.actions.find((c) => c.variant === variant),
    {
      variant,
      touch: width < 500,
      drag: true,
      cancel: true,
      crossMonth: true,
      keyboard: true,
      preview: true,
      preflight: true,
      range: true,
      filter: true,
    },
  );
}
assert.equal(hashes.size, 12);
const client = await digest("dist/client.js"),
  server = await digest("dist/server.js");
async function host(data, prefix, shots) {
  assert.equal(data.plugin, "muzhi-intelligent-ui");
  assert.equal(data.version, "0.22.4");
  assert.equal(data.webVersion, desktopVersion());
  assert.equal(data.clientSha256, client);
  assert.equal(data.serverSha256, server);
  assert.equal(data.relay, false);
  assert.equal(data.pluginRows, 1);
  assert.deepEqual(data.web.pageErrors, []);
  const asset = data.web.webAsset;
  assert.equal(asset.matchesLocalFile, true);
  assert.match(asset.path, /^\/_expo\/static\/js\/web\/index-[a-f0-9]+\.js$/);
  assert.equal(
    asset.sha256,
    await digest("/Applications/Paseo.app/Contents/Resources/app-dist" + asset.path),
  );
  assert.equal(data.web.screenshots.length, shots.length);
  for (const [i, name] of shots.entries()) {
    const { file, width, height } = data.web.screenshots[i];
    assert.equal(file, prefix + "-" + name + ".png");
    assert.equal(
      width,
      ["mobile", "preview", "sent"].includes(name) || (prefix === "live-linked" && name === "edited")
        ? 390
        : 1380,
    );
    await png("artifacts/" + file, width, height);
  }
}
const mock = await json("linked-host");
await host(mock, "linked-host", ["plain", "initial", "edited", "mobile", "preview", "sent"]);
assert.equal(mock.provider, "mock");
assert.deepEqual(mock.ordinary, { turns: 1, pluginTools: 5, pluginRows: 0 });
assert.equal(mock.preflight.rejected, true);
assert.equal(mock.preflight.unchanged, true);
assert.match(mock.preflight.diagnostic, /nodes\[0\]\.expr .*除数为零/);
assert.equal(mock.versionAfter, 1);
assert.equal(mock.previewTurns, 0);
assert.equal(mock.originalSessionTurns, 1);
assert.deepEqual(mock.preview, mock.answer);
assert.deepEqual(mock.answer.values, { 入住日期: "2027-03-30", 房型: "庭院房" });
const trip = assemble(undefined, stay, 1),
  week = assemble(undefined, sales, 1);
const cases = preflight(trip),
  sample = preflight(week);
assert.equal(cases.exhaustive, true);
assert.equal(cases.checked, 21);
assert.equal(sample.exhaustive, false);
assert.equal(compute(trip, validateSceneAnswer(trip, mock.answer.values)).env.total, 2880);
const checks = [
  {
    name: "日历、甘特图和预算联动",
    status: "passed",
    note: "覆盖 21 种住宿组合，含跨月与周末计费。日期与房型改变后，同步重算晚数、费用和柱图。",
  },
  {
    name: "发布前自动检查",
    status: "passed",
    note: "小范围穷举，大范围按预算抽检。隔离宿主拒绝只在最晚入住日除零的更新，原卡和版本保持不变。",
  },
  {
    name: "拖动、框选和明细筛选",
    status: "passed",
    note: "核对 147 种门店和区间组合。验证鼠标、模拟触摸、取消与键盘替代操作。",
  },
  {
    name: "自适应布局",
    status: "passed",
    note: "1280、390 深色、320 浅色共 12 张实测截图，检查分栏、指标行和横向溢出。",
  },
  {
    name: "真实宿主与模拟 Agent",
    status: "passed",
    note: "临时 daemon 0.22.4，Chrome 运行实装 " + mock.webVersion + " Web 资源。预览无投递，确认只发回日期和房型，普通回复未受影响。",
  },
];
if (process.argv.includes("--live")) {
  const live = await json("live-linked");
  await host(live, "live-linked", ["initial", "edited", "preview", "mobile", "updated"]);
  assert.equal(live.provider, "iui-local");
  assert.equal(live.transport, "ollama-json");
  assert.deepEqual(live.allowedTools, ["iui_compose"]);
  assert.equal(live.cloud, false);
  assert.equal(live.sameSession, true);
  assert.equal(live.sameAgent, true);
  assert.equal(live.turns.length, 2);
  const [a, b] = live.turns;
  assert.equal(a.agentId, b.agentId);
  assert.equal(a.sessionId, b.sessionId);
  assert.notEqual(a.id, b.id);
  const [first, patch] = live.turns.map((t, i) => {
    assert.ok(t.done && !t.error && t.inferences.length >= 2 && t.inferences.every((x) => x.output > 0));
    const calls = t.calls.filter((c) => !c.error);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].name, "iui_compose");
    assert.deepEqual(calls[0].output, { surfaceId: "stay-date", version: i + 1, complete: true });
    return composeInput.parse(calls[0].input);
  });
  assert.equal(first.surfaceId, "stay-date");
  assert.equal(first.expectedVersion, undefined);
  assert.equal(patch.surfaceId, first.surfaceId);
  assert.equal(live.versionAfter, 2);
  assert.deepEqual(live.web.webAsset, mock.web.webAsset);
  assert.deepEqual(live.web.initial, { checkin: "2027-03-29", nights: 5 });
  assert.match(live.submitted.requestId, /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,95}$/);
  assert.equal(
    b.clientMessageId,
    "iui-answer-" + first.surfaceId.length + "-" + first.surfaceId + "-1-" + live.submitted.requestId,
  );
  assert.deepEqual(live.submitted, {
    surfaceId: first.surfaceId,
    expectedVersion: 1,
    requestId: live.submitted.requestId,
    index: 0,
    kind: "scene",
    title: first.title,
    values: { 入住日期: "2027-03-30" },
  });
  assert.equal(patch.mode, "patch");
  assert.equal(patch.expectedVersion, 1);
  const original = assemble(undefined, first, 1);
  assert.deepEqual(original, live.original);
  assert.equal(compute(original).env.nights, 5);
  const initialNodes = byId(original);
  assert.equal(initialNodes.get("checkin").kind, "date");
  const plan = initialNodes.get("plan");
  assert.equal(plan.kind, "schedule");
  assert.equal(plan.rows[0].start, "checkin");
  assert.equal(plan.rows[0].end, "2027-04-03");
  assert.deepEqual(JSON.parse(b.prompt.split("\n")[1]), live.submitted);
  assert.deepEqual(live.web.preview, live.submitted);
  const final = assemble(original, patch, 2, validateSceneAnswer(original, live.submitted.values));
  assert.deepEqual(final, live.final);
  assert.deepEqual(final.saved, { checkin: "2027-03-30" });
  for (const id of ["nights", "checkin", "plan"])
    assert.deepEqual(byId(final).get(id), initialNodes.get(id));
  const rendered = compute(final);
  assert.equal(rendered.env.nights, 4);
  assert.match(describe(byId(final).get("confirmed").text, rendered.env), /2027-03-30/);
  assert.deepEqual(live.web.final, { checkin: "2027-03-30", nights: 4 });
  checks.push({
    name: "本地模型两轮联调",
    status: "passed",
    note:
      live.model +
      " 在受限 JSON 适配器内生成京都住宿卡。改期后 5 晚变 4 晚，原会话只收到入住日，补丁更新同一卡片。",
  });
} else checks.push({ name: "本地模型两轮联调", status: "untested", note: "当前命令仅复核模拟 Agent。" });
checks.push({
  name: "原生设备与日常环境",
  status: "untested",
  note: "未连接真机、日常客户端或外部 Agent。",
});
await writeFile("artifacts/linked-acceptance.json", JSON.stringify(checks, null, 2) + "\n");
console.log("Verified linked UI, interaction checks and host reports for the same plugin build.");
