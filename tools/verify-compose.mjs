import { desktopVersion } from "./desktop-version.mjs";
// Read existing evidence only. Never launch Paseo, a browser or a model from the verifier.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { checkComparison } from "./check-comparison.mjs";
import { tsImport } from "tsx/esm/api";

const { assemble, byId, composeInput, compute, describe, validateSceneAnswer } = await tsImport(
  "../shared/scene.ts",
  import.meta.url,
);
const read = (path) => readFile(new URL("../" + path, import.meta.url));
const load = async (name) => JSON.parse((await read("artifacts/" + name + ".json")).toString("utf8"));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const client = sha(await read("dist/client.js"));
const server = sha(await read("dist/server.js"));
const html = sha(await read("artifacts/composition.html"));

async function png(path) {
  const bytes = await read(path);
  assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a", path);
  assert.equal(bytes.toString("ascii", 12, 16), "IHDR", path);
  assert.equal(bytes.subarray(-12).toString("hex"), "0000000049454e44ae426082", path);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), digest: sha(bytes) };
}

const browser = await load("compose-browser");
assert.equal(browser.type, "Offline composition and simulated confirmations");
assert.deepEqual(browser.errors, []);
assert.equal(browser.htmlSha256, html, "离线页面已变化，请重跑浏览器检查");
const scenarios = [
  ["subscription", /16 人.*1088.*968.*1440/],
  ["equal", /12 人.*816/],
  ["adjusted", /13 人.*884.*854/],
  ["travel", /4 晚.*3 人.*4130.*1377/],
  ["partial", /未完成前不能提交/],
  ["complete", /保留 17 人.*69 元/],
  ["preview", /只含输入值.*2/],
  ["confirmed", /模拟回执.*没有重复确认/],
  ["rollback", /错误 JSON.*未定义.*未覆盖/],
  ["custom", /280.*30.*10 天.*40 页.*7 天/],
];
const screens = [
  ["desk", 1280, false],
  ["phone", 390, true],
  ["small", 320, false],
];
assert.equal(browser.checks.length, scenarios.length * screens.length);
for (const [variant, width, dark] of screens) {
  const rows = browser.checks.filter((row) => row.variant === variant);
  assert.deepEqual(
    rows.map((row) => row.name),
    scenarios.map(([name]) => name),
  );
  const hashes = new Set();
  for (const [index, [name, expected]] of scenarios.entries()) {
    const row = rows[index];
    const path = "output/playwright/composition/" + variant + "-" + name + ".png";
    assert.equal(row.width, width, path);
    assert.equal(row.dark, dark, path);
    assert.equal(row.fits, true, path);
    assert.equal(row.shot, path);
    assert.match(row.detail, expected, path);
    const image = await png(path);
    assert.equal(image.width, width, path);
    assert.ok(image.height >= (width === 1280 ? 960 : 850), path);
    hashes.add(image.digest);
  }
  assert.equal(hashes.size, rows.length, variant + " 存在重复截图");
}

async function checkHost(report, name, shots) {
  assert.equal(report.plugin, "muzhi-intelligent-ui");
  assert.equal(report.version, "0.22.4");
  assert.equal(report.webVersion, desktopVersion());
  assert.equal(report.relay, false);
  assert.equal(report.clientSha256, client, name + " 客户端与当前构建不一致");
  assert.equal(report.serverSha256, server, name + " 服务端与当前构建不一致");
  assert.equal(report.pluginRows, 1);
  assert.equal(report.versionAfter, 2);
  const { webAsset, screenshots, pageErrors, consoleErrors } = report.web;
  assert.deepEqual(pageErrors, []);
  if (consoleErrors !== undefined) assert.deepEqual(consoleErrors, []);
  assert.equal(webAsset.matchesLocalFile, true);
  assert.match(webAsset.path, /^\/_expo\/static\/js\/web\/index-[a-f0-9]+\.js$/);
  const asset = await readFile("/Applications/Paseo.app/Contents/Resources/app-dist" + webAsset.path);
  assert.equal(webAsset.sha256, sha(asset), name + " 前端资源与本机 Paseo.app 不一致");
  const distinct = new Set();
  assert.equal(screenshots.length, shots.length);
  for (const [i, [step, width]] of shots.entries()) {
    const file = name + "-" + step + ".png";
    const shot = screenshots[i];
    assert.equal(shot.file, file);
    const image = await png("artifacts/" + file);
    assert.equal(shot.width, width, file);
    assert.equal(image.width, width, file);
    assert.equal(image.height, shot.height, file);
    assert.ok(image.height >= 600, file);
    distinct.add(image.digest);
  }
  assert.equal(distinct.size, shots.length, name + " 存在重复截图");
}

function checkAnswer(answer, surfaceId, expectedVersion, title) {
  assert.match(answer.requestId, /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,95}$/);
  assert.deepEqual(answer, {
    surfaceId,
    expectedVersion,
    requestId: answer.requestId,
    index: 0,
    kind: "scene",
    title,
    values: { 团队人数: 13 },
  });
}

const mock = await load("compose-host");
await checkHost(mock, "compose-host", [
  ["plain", 1380],
  ["initial", 1380],
  ["edited", 1380],
  ["patched", 1380],
  ["mobile", 390],
  ["preview", 390],
  ["sent", 390],
]);
assert.equal(mock.provider, "mock");
assert.equal(mock.loaded, "running");
assert.equal(mock.clientBundleMatches, true);
assert.equal(mock.advertisedAppVersion, mock.webVersion);
assert.equal(mock.transport, "private Unix socket");
assert.equal(mock.webTransport, "password-protected loopback");
assert.deepEqual(mock.ordinary, { pluginTools: 5, pluginRows: 0, turns: 1 });
assert.deepEqual(mock.web.consoleErrors, []);
assert.deepEqual(mock.web.actions, [
  "plain reply",
  "incomplete v1 at 10 people and 680 yuan",
  "local edit to 13 and 884",
  "v2 retained 13 people",
  "884 and 854 with bar chart",
  "390px preview without sending",
  "confirm once and observe delivery to original mock session",
]);
assert.equal(mock.surfaceId, "offer");
assert.deepEqual(mock.versions, [
  { version: 1, complete: false, mode: "replace" },
  { version: 2, complete: true, mode: "patch" },
]);
assert.equal(mock.staleRejected, true);
assert.equal(mock.previewTurns, 0);
assert.equal(mock.originalSessionTurns, 1);
checkAnswer(mock.answer, mock.surfaceId, mock.versionAfter, "团队费用对比");

const compare = process.argv.includes("--comparison");
const live = compare && process.argv.includes("--without-model") ? null : await load("live-compose");
if (live) {
  await checkHost(live, "live-compose", [
    ["initial", 1380],
    ["edited", 390],
    ["preview", 390],
    ["mobile", 390],
    ["updated", 1380],
  ]);
  assert.deepEqual(live.web.webAsset, mock.web.webAsset);
  assert.equal(live.provider, "iui-local");
  assert.equal(live.cloud, false);
  assert.equal(live.transport, "ollama-json");
  assert.match(live.model, /\S/);
  assert.deepEqual(live.allowedTools, ["iui_compose"]);
  assert.equal(live.sameAgent, true);
  assert.equal(live.sameSession, true);
  assert.equal(live.turns.length, 2);
  const [first, second] = live.turns;
  assert.equal(first.agentId, second.agentId);
  assert.equal(first.sessionId, second.sessionId);
  assert.notEqual(first.id, second.id);
  const surfaceId = "team-cost";
  const [initial, patch] = live.turns.map((turn, index) => {
    for (const key of ["id", "agentId", "sessionId", "text"]) assert.match(turn[key], /\S/, key);
    assert.equal(turn.done, true);
    assert.ok(!turn.error);
    assert.ok(turn.inferences.length >= 2);
    for (const result of turn.inferences) assert.ok(result.output > 0, "模型推理没有输出");
    const success = turn.calls.filter((call) => !call.error);
    assert.equal(success.length, 1, "每轮应仅成功发布一次");
    const call = success[0];
    assert.equal(call.name, "iui_compose");
    assert.equal(call.input.surfaceId, surfaceId);
    assert.deepEqual(call.output, { surfaceId, version: index + 1, complete: true });
    return composeInput.parse(call.input);
  });
  assert.deepEqual(
    live.toolErrors,
    live.turns.flatMap((turn) => turn.calls.filter((call) => call.error)),
  );
  assert.equal(live.corrections, live.turns.filter((turn) => turn.correction).length);
  assert.equal(initial.expectedVersion, undefined);
  assert.equal(initial.nodes.length, 3);
  assert.equal(patch.mode, "patch");
  assert.equal(patch.expectedVersion, 1);
  assert.deepEqual(patch.nodes.map((node) => node.id).sort(), ["confirmed", "root"]);
  assert.equal(patch.remove, undefined);

  // Reconstruct both revisions from the actual tool calls and re-evaluate the displayed formula.
  const original = assemble(undefined, initial, 1);
  assert.deepEqual(live.original, original);
  const before = byId(original);
  assert.deepEqual(before.get("root").children, ["seats", "total"]);
  const seats = before.get("seats");
  assert.deepEqual(
    [seats.kind, seats.label, seats.min, seats.max, seats.step, seats.value, seats.unit],
    ["slider", "团队人数", 1, 40, 1, 12, "人"],
  );
  assert.equal(before.get("total").kind, "metric");
  assert.equal(before.get("total").unit, "元");
  assert.equal(before.get("total").expr.replace(/\s/g, ""), "seats*68");
  assert.deepEqual({ ...compute(original).env }, { seats: 12, total: 816 });
  assert.deepEqual(live.web.initial, { seats: 12, total: 816 });
  checkAnswer(live.submitted, surfaceId, 1, original.title);
  assert.deepEqual(live.web.preview, live.submitted);
  assert.deepEqual(JSON.parse(second.prompt.split("\n")[1]), live.submitted);
  assert.equal(
    second.clientMessageId,
    "iui-answer-" + surfaceId.length + "-" + surfaceId + "-1-" + live.submitted.requestId,
  );
  const edits = validateSceneAnswer(original, live.submitted.values);
  assert.deepEqual(edits, { seats: 13 });
  const edited = compute(original, edits);
  assert.deepEqual({ ...edited.env }, { seats: 13, total: 884 });
  const final = assemble(original, patch, 2, edits);
  assert.deepEqual(live.final, final);
  assert.deepEqual(live.final.saved, { seats: 13 });
  assert.deepEqual({ ...compute(live.final).env }, { seats: 13, total: 884 });
  const after = byId(final);
  assert.deepEqual(after.get("root").children, ["seats", "total", "confirmed"]);
  for (const id of ["seats", "total"]) assert.deepEqual(after.get(id), before.get(id));
  const confirmation = after.get("confirmed");
  assert.equal(confirmation.kind, "text");
  const text = describe(confirmation.text, edited.env);
  assert.match(text, /(?:^|\D)13\s*人/);
  assert.deepEqual(live.web.final, { ...edited.env, text });
  assert.deepEqual(
    live.web.actions.filter(
      (action) => !["expand collapsed host turn", "scroll to earlier chat rows"].includes(action),
    ),
    [
      "open isolated iui-live workspace",
      "12 people at 816 yuan",
      "13 people at 884 yuan",
      "preview only the input at 390px",
      "confirm once on the original conversation",
      "open isolated iui-live workspace",
      "verify confirmed values in a fresh browser context",
      "verify same scene with new confirmation text and retained values at both widths",
    ],
  );
}
const comparison = compare
  ? await checkComparison({ load, read, html, png, screens, mock, live, checkHost, checkAnswer })
  : null;
const reload = comparison?.reload ?? {
  name: "隔离网页原地刷新",
  status: "untested",
  note: "使用 --comparison 复核刷新证据。",
};
const checks = [
  {
    name: "构建与宿主资源",
    status: "passed",
    note: "隔离联调的插件与当前构建一致。daemon 0.22.4，Chrome 加载 Paseo " + mock.webVersion + " 实装前端资源。",
  },
  {
    name: "离线页面与模拟确认",
    status: "passed",
    note: "1280、390 深色和 320 像素各 10 项，含图表联动、旅行预算、分段生成和编辑回滚。确认只在页面内模拟。",
  },
  {
    name: "普通文字对照",
    status: "passed",
    note: "隔离宿主中模拟会话默认获得五个工具，普通问答没有插入插件条目。",
  },
  {
    name: "模拟 Agent 与分段更新",
    status: "passed",
    note: "v1 调到 13 人，v2 保留输入并补上图表，拒绝旧版更新。390 像素预览未发送，确认后原会话收到一次。",
  },
  ...(live
    ? [
        {
          name: "真实本地模型与原会话",
          status: "passed",
          note:
            live.model +
            " 通过受限 Ollama JSON 适配器生成界面。两轮同一会话，工具拒绝 " +
            live.toolErrors.length +
            " 次，适配器提醒 " +
            live.corrections +
            " 次。",
        },
        {
          name: "真实模型同卡更新",
          status: "passed",
          note: "12 人 816 元，390 像素确认 13 人后，同一条目更新至 v2。全新浏览器环境重连后仍显示 13 人 884 元。",
        },
      ]
    : []),
  reload,
  {
    name: "原生手机、日常桌面与外部 Agent",
    status: "untested",
    note: "窄屏来自浏览器视口。未连接真机、日常会话或外部模型。",
  },
];
const output = new URL("../artifacts/compose-acceptance.json", import.meta.url);
if (process.argv.includes("--generated")) {
  const data = await load("generated-scene"),
    browser = await load("workshop-check");
  assert.deepEqual(JSON.parse(data.attempts.at(-1).raw), data.input);
  assert.equal(browser.htmlSha256, sha(await read("artifacts/workshop.html")));
  assert.equal(browser.sceneSha256, sha(await read("artifacts/generated-scene.json")));
  assert.deepEqual(browser.errors, []);
  assert.deepEqual(
    browser.pages.map((p) => p.width),
    [1280, 390, 320],
  );
  for (const page of browser.pages) {
    assert.match(page.shot, /^output\/playwright\/composition\/(desk|phone|small)-workshop\.png$/);
    assert.equal((await png(page.shot)).digest, page.sha256);
    assert.deepEqual(page.observed, [20, 16, 19]);
  }
  const scene = assemble(undefined, composeInput.parse(data.input), 1);
  const { time, count } = data.controls;
  assert.equal(data.cases.length, 36);
  assert.equal(new Set(data.cases.map((c) => [c.duration, c.groups].join("/"))).size, 36);
  for (const { duration, groups, expected } of data.cases) {
    assert.ok([45, 60, 75, 90, 105, 120].includes(duration) && [3, 4, 5, 6, 7, 8].includes(groups));
    assert.equal(expected, Math.floor((duration - 10) / groups));
    const val = (id, n) => (byId(scene).get(id).kind === "slider" ? n : String(n));
    const result = compute(scene, { [time]: val(time, duration), [count]: val(count, groups) });
    assert.equal(result.env[data.output], expected);
  }
  checks.splice(2, 0, {
    name: "自然语言生成工作坊排期",
    status: "passed",
    note:
      data.model +
      " 的已存生成记录包含节点目录和需求，共 " +
      data.attempts.length +
      " 次输出。复核 36 种组合与 3 种浏览器宽度。此检查不调用模型。",
  });
}
if (comparison) {
  const save = async (name, data) =>
    writeFile(
      new URL("../artifacts/" + name + ".json", import.meta.url),
      JSON.stringify(data, null, 2) + "\n",
    );
  await save("compose-reload", comparison.reload);
  await save("comparison-acceptance", comparison.checks);
  checks.splice(1, 0, ...comparison.checks.slice(0, 2));
}
if (live) await writeFile(output, JSON.stringify(checks, null, 2) + "\n");
console.log(
  "Verified composition bundles, screenshots and isolated host evidence.",
  live ? "Local model checked." : "Local model excluded.",
);
