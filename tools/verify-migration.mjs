import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { desktopVersion } from "./desktop-version.mjs";

const file = (name) => readFile("artifacts/" + name);
const report = JSON.parse(await file("migration.json"));
const digest = async (path) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
assert.equal(report.clientSha256, await digest("dist/client.js"));
assert.equal(report.serverSha256, await digest("dist/server.js"));
assert.equal(report.plugin, "muzhi-intelligent-ui");
assert.equal(report.loaded, "running");
assert.equal(report.provider, "mock");
assert.equal(report.relay, false);
assert.equal(report.clientBundleMatches, true);
assert.equal(report.version, "0.22.4");
assert.equal(report.webVersion, desktopVersion());
assert.equal(report.advertisedAppVersion, report.webVersion);
const { actions, pageErrors, screenshots, webAsset } = report.web;
assert.deepEqual(pageErrors, []);
assert.ok(webAsset.matchesLocalFile);
assert.match(webAsset.path, /^\/_expo\/static\/js\/web\/index-[a-f0-9]+\.js$/);
assert.equal(
  webAsset.sha256,
  await digest("/Applications/Paseo.app/Contents/Resources/app-dist" + webAsset.path),
);
assert.deepEqual(report.ordinary, { pluginRows: 0, turns: 1, pluginTools: 5 });
for (const prefix of [
  "compatibility off",
  "read-only historical",
  "explicit text",
  "host rich",
  "unchanged source",
])
  assert.ok(
    actions.some((s) => s.startsWith(prefix)),
    prefix,
  );
for (const width of [1380, 390, 320]) {
  for (const view of width === 320 ? ["history", "preferences"] : ["raw", "history", "preferences"]) {
    const path = "migration-" + view + (width < 1000 ? "-" + width : "") + ".png";
    const shot = screenshots.find((r) => r.file === path);
    assert.equal(shot?.width, width, path);
    const png = await file(path);
    assert.equal(png.toString("ascii", 1, 4), "PNG");
    assert.equal(png.readUInt32BE(16), width);
    assert.equal(png.readUInt32BE(20), shot.height);
  }
}
assert.equal(report.originalSessionTurns, 1);
assert.equal(report.pluginRows, 1);
assert.deepEqual(report.delivered.selected, ["login.a", "login.b"]);
assert.deepEqual(
  report.phases.map((p) => p.version),
  [1, 2, 3, 4],
);
const checks = [
  {
    name: "会话、工作区和宿主偏好",
    status: "passed",
    note: "四档切换，纯文字移除工具，恢复继承后重新提供五个工具。",
  },
  {
    name: "同一条旧消息",
    status: "passed",
    note: "两个独立浏览器上下文对照。开启兼容后静态列表可读，旧操作只保留折叠原文。",
  },
  {
    name: "刷新与历史完整性",
    status: "passed",
    note: "每次重载均核对原会话、原消息和用户输入数，无额外发送。",
  },
  {
    name: "桌面与窄屏",
    status: "passed",
    note:
      "1380、390、320 像素检查刷新按钮和历史卡片。桌面前端 " +
      report.webVersion +
      "，临时 daemon " +
      report.version +
      "，模拟 Agent。",
  },
  { name: "日常会话和原生手机", status: "untested", note: "未刷新日常会话或连接手机。" },
];
await writeFile("artifacts/migration-acceptance.json", JSON.stringify(checks, null, 2) + "\n");
console.log("Migration checks match the compiled plugin and local desktop assets.");
