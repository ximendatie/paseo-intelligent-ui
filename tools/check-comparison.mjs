// Recheck saved evidence against the build. No browser, model or network access.
import assert from "node:assert/strict";

export async function checkComparison({
  load,
  read,
  html,
  png,
  screens,
  mock,
  live,
  checkHost,
  checkAnswer,
}) {
  const offline = await load("comparison-check");
  assert.equal(offline.type, "Offline comparison with simulated confirmations");
  assert.equal(offline.htmlSha256, html);
  assert.deepEqual(offline.errors, []);
  assert.equal(offline.checks.length, 9);
  const hashes = new Set();
  for (const [variant, width, dark] of screens) {
    const rows = offline.checks.filter((r) => r.variant === variant);
    assert.deepEqual(
      rows.map((r) => r.name),
      ["subscription", "travel", "complete"],
    );
    for (const r of rows) {
      assert.equal(r.width, width);
      assert.equal(r.dark, dark);
      assert.equal(r.fits, true);
      const file = "output/playwright/comparison/" + variant + "-" + r.name + ".png";
      assert.equal(r.shot, file);
      const image = await png(file);
      assert.equal(image.width, width);
      assert.ok(image.height >= 850);
      assert.equal(image.digest, r.sha256);
      hashes.add(image.digest);
    }
  }
  assert.equal(hashes.size, offline.checks.length);
  assert.deepEqual(mock.web.comparison, {
    first: "按人付费680元884元+204元",
    patched: "团队套餐740元854元+114元",
    reverse: "团队套餐854元740元−114元",
    restored: "团队套餐740元854元+114元",
  });
  if (live) assert.deepEqual(live.web.comparison, { before: 12, current: 13, swaps: 2 });

  const host = await load("reload-host");
  await checkHost(host, "reload-host", [
    ["plain", 1380],
    ["initial", 1380],
    ["edited", 1380],
    ["patched", 1380],
    ["mobile", 390],
    ["preview", 390],
    ["sent", 390],
    ["diagnostic", 1380],
    ["restored-desktop", 1380],
    ["restored-phone", 390],
  ]);
  assert.equal(host.provider, "mock");
  assert.deepEqual(host.web.webAsset, mock.web.webAsset);
  assert.deepEqual(host.web.comparison, mock.web.comparison);
  assert.equal(host.originalSessionTurns, 1);
  assert.equal(host.previewTurns, 0);
  assert.equal(host.staleRejected, true);
  checkAnswer(host.answer, "offer", 2, "团队费用对比");
  const { states, ws } = host.web.reload;
  assert.deepEqual(
    states.map((s) => s.stage),
    ["connect", "literal-only", "restored-desktop", "restored-phone"],
  );
  for (const s of states) {
    const failed = s.stage === "literal-only",
      start = s.stage === "connect";
    assert.equal(s.width, s.stage === "restored-phone" ? 390 : 1380);
    assert.equal(s.navigation, start ? "navigate" : "reload");
    assert.equal(s.pending, failed);
    assert.equal(s.unavailable, failed);
    assert.equal(s.dialogs, 0);
    assert.equal(s.cards, failed ? 0 : 1);
    assert.deepEqual(s.confirmed, failed ? undefined : { seats: 13, a: 884, b: 854 });
    assert.ok(
      ws.some(
        (w) =>
          w.stage === s.stage &&
          w.hostname === (start ? "127.0.0.1" : "localhost") &&
          w.action === (failed ? "blocked" : "created") &&
          w.samePort &&
          w.appSocket,
      ),
    );
  }
  assert.ok(
    ws.every(
      (w) =>
        w.action === "blocked" ||
        (w.samePort && w.appSocket && ["127.0.0.1", "localhost"].includes(w.hostname)),
    ),
  );
  const unit = (await read("dist/unit.xml")).toString();
  assert.match(unit, /<!-- fail 0 -->/);
  assert.match(unit, /<!-- skipped 0 -->/);
  assert.match(unit, /comparison recomputes both prices/);
  assert.match(unit, /comparison uses displayed precision/);
  assert.match(unit, /字段错误一次定位多个节点/);
  assert.match(unit, /不写入 metadata/);
  const reload = {
    name: "同页刷新恢复已确认数据",
    status: "passed",
    note: "先复现拦截 localhost 后重连失败。仅允许同一临时端口与 /ws 路径的本机别名后，桌面与 390 像素各刷新一次，均恢复 13 人、884 元和 854 元。",
    evidence: "artifacts/reload-host.json",
  };
  const checks = [
    {
      name: "本地方案对比",
      status: "passed",
      note: "桌面、390 深色、320 浅色共 9 组。验证费用差额、房型与接送、分段补图、方案交换和模拟确认。",
      evidence: "artifacts/comparison-check.json",
    },
    {
      name: "错误定位与原值保护",
      status: "passed",
      note: "节点类型、变量、公式和更新冲突均有检查。编辑失败时，原界面和已选人数保留。",
      evidence: "dist/unit.xml",
    },
    {
      name: "隔离宿主与模拟 Agent",
      status: "passed",
      note: "先保留 10 人，再改为 13 人。补图后交换两次，差额随之反向。预览零投递，确认仅回传一次 13 人。",
      evidence: "artifacts/compose-host.json",
    },
    reload,
    live
      ? {
          name: "本地模型与原会话",
          status: "passed",
          note: live.model + " 经受限 JSON 适配器生成卡片。两次交换后只提交 13 人，原会话更新同一张卡。",
          evidence: "artifacts/live-compose.json",
        }
      : { name: "本地模型与原会话", status: "untested", note: "此命令未校验模型联调。" },
    {
      name: "原生手机与日常客户端",
      status: "untested",
      note: "窄屏使用浏览器。未安装到日常环境，未向外部 Agent 发送。",
    },
  ];
  return { checks, reload };
}
