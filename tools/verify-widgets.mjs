import { desktopVersion } from "./desktop-version.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { kinds, names } from "../shared/surfaces.ts";
const load = async (file) => JSON.parse(await readFile("artifacts/" + file + ".json", "utf8"));
const digest = async (path) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
const host = await load("widgets-host");
const gallery = await load("gallery-check");
assert.equal(host.clientSha256, await digest("dist/client.js"));
assert.equal(host.serverSha256, await digest("dist/server.js"));
assert.equal(host.clientBundleMatches, true);
assert.equal(host.plugin, "muzhi-intelligent-ui");
assert.equal(host.version, "0.22.4");
assert.equal(host.webVersion, desktopVersion());
assert.equal(host.web.webAsset.matchesLocalFile, true);
assert.equal(host.provider, "mock");
assert.equal(host.loaded, "running");
assert.equal(host.relay, false);
assert.deepEqual(host.web.pageErrors, []);
assert.deepEqual(host.ordinary, { pluginTools: 5, pluginRows: 0, turns: 1 });
assert.equal(host.pluginRows, 1);
assert.equal(host.originalSessionTurns, 1);
assert.equal(host.versionAfter, kinds.length);
assert.equal(host.staleRejected, true);
assert.equal(host.answer.expectedVersion, kinds.length);
assert.equal(host.answer.kind, "slider");
assert.deepEqual(host.answer.values, { 参数: "成员人数", 取值: 13, 单位: "人", 结果: "1,004 元" });
assert.deepEqual(host.web.actions, host.kinds);
assert.deepEqual([...host.kinds].sort(), [...kinds].sort());
assert.deepEqual(gallery.errors, []);
assert.equal(gallery.sha256, await digest("artifacts/gallery.html"));
assert.deepEqual(gallery.combinations, [1280, 390, 320]);
const checkPng = async (path) => {
  const png = await readFile(path);
  assert.equal(png.toString("ascii", 1, 4), "PNG");
  assert.ok(png.readUInt32BE(16) >= 200 && png.readUInt32BE(20) >= 100);
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
};
for (const { file, width, height } of host.web.screenshots) {
  assert.match(file, /^widgets-host-[a-z]+\.png$/);
  assert.deepEqual(await checkPng("artifacts/" + file), { width, height });
}
const shots = {};
for (const [tag, width] of [
  ["desk", 1280],
  ["phone", 390],
  ["small", 320],
]) {
  const entries = gallery.checks.filter((s) => s.width === width);
  assert.deepEqual(entries.map((e) => e.kind).sort(), [...kinds].sort());
  for (const row of entries) {
    assert.ok(row.fits && row.action);
    assert.equal(row.dark, width === 390);
    assert.equal(row.shot, "output/playwright/gallery/" + tag + "-" + row.kind + ".png");
    const box = await checkPng(row.shot);
    assert.ok(box.width <= width);
  }
  const trip = "output/playwright/gallery/" + tag + "-trip.png";
  await checkPng(trip);
  shots[tag] = [
    ...entries.map((r) => ({ src: r.shot, caption: names[r.kind] })),
    { src: trip, caption: "旅行组合示例" },
  ];
}
await writeFile("artifacts/gallery-images.json", JSON.stringify(shots, null, 2) + "\n");
const index = [
  "# 组件截图索引",
  "所有图片都来自本次浏览器操作。图鉴以本地示例数据渲染，确认操作为模拟发送。",
  "[打开交互图鉴](gallery.html) · [联动试算](composition.html)",
  ...shots.desk.map(
    ({ caption, src }, i) =>
      "## " +
      caption +
      "\n\n[桌面原图](../" +
      src +
      ") · [390 深色](../" +
      shots.phone[i].src +
      ") · [320 浅色](../" +
      shots.small[i].src +
      ")\n\n![" +
      caption +
      "](../" +
      src +
      ")",
  ),
];
await writeFile("artifacts/组件截图.md", index.join("\n\n") + "\n");
const checks = [
  {
    name: kinds.length + " 种组件与旅行组合",
    status: "passed",
    note: "1280、390 深色、320 像素，共 " + gallery.checks.length + " 组浏览器操作，另验 3 次组合切换。离线确认只做模拟。",
  },
  {
    name: "Paseo 中逐个渲染",
    status: "passed",
    note: "0.22.4 临时 daemon，" + host.webVersion + " 实装前端资源在 Chrome 运行，模拟 Agent。双端构建摘要一致。",
  },
  {
    name: "原会话回传与版本冲突",
    status: "passed",
    note: "同一条目更新到 v" + host.versionAfter + "，滑块在窄屏确认后只投递一次，旧版更新被拒绝。",
  },
  { name: "普通会话", status: "passed", note: "默认可用五个工具，普通问答没有插入专属条目。" },
  {
    name: "日常桌面、手机真机与外部 Agent",
    status: "untested",
    note: "没有在日常客户端、原生手机或外部模型上执行。",
  },
];
if (process.argv.includes("--live")) {
  const live = await load("live-widgets");
  for (const key of [
    "version",
    "webVersion",
    "plugin",
    "clientSha256",
    "serverSha256",
    "pluginRows",
    "relay",
  ])
    assert.equal(live[key], host[key], key);
  assert.equal(live.web.webAsset.sha256, host.web.webAsset.sha256);
  assert.equal(live.cloud, false);
  assert.equal(live.provider, "iui-local");
  assert.equal(live.sameAgent && live.sameSession, true);
  assert.deepEqual(live.web.pageErrors, []);
  assert.equal(live.turns.length, 2);
  const [a, b] = live.turns;
  assert.equal(a.agentId, b.agentId);
  assert.equal(a.sessionId, b.sessionId);
  assert.deepEqual(live.web.preview, live.submitted);
  assert.deepEqual(JSON.parse(b.prompt.split("\n")[1]), live.submitted);
  const [first, second] = live.turns.map((t) => {
    const renders = t.calls.filter((c) => c.name === "iui_render" && !c.error);
    assert.equal(renders.length, 1);
    assert.equal(renders[0].input.surfaceId, live.submitted.surfaceId);
    return renders[0];
  });
  assert.equal(first.input.widgets[0].kind, "slider");
  assert.equal(first.input.widgets[0].value, 12);
  assert.equal(first.input.expectedVersion, undefined);
  assert.equal(live.submitted.values.取值, 13);
  assert.equal(live.submitted.expectedVersion, 1);
  assert.equal(first.output.version, 1);
  assert.equal(second.input.expectedVersion, 1);
  assert.equal(second.output.version, 2);
  assert.equal(second.input.widgets[0].kind, "bar");
  assert.deepEqual(second.input.widgets[0].series[0].values, [12, 13]);
  assert.equal(live.web.screenshots.length, 4);
  for (const { file, width, height } of live.web.screenshots) {
    assert.match(file, /^live-widgets-[a-z]+\.png$/);
    assert.deepEqual(await checkPng("artifacts/" + file), { width, height });
  }
  checks.splice(-1, 0, {
    name: "本地模型联调",
    status: "passed",
    note:
      live.model +
      " 在受限测试提供方生成滑块，390 像素确认 13 人后，原会话将同一条目更新为 12 与 13 人的柱状图。工具拒绝了 " +
      live.turns.flatMap((t) => t.calls).filter((c) => c.error).length +
      " 次调用，适配器提醒 " +
      live.turns.filter((t) => t.correction).length +
      " 次。",
  });
}
await writeFile("artifacts/widgets-acceptance.json", JSON.stringify(checks, null, 2) + "\n");
console.log("Verified current bundles, host, gallery and screenshot evidence.");
