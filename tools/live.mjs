// Standalone lab for a real local model. No API key, daily daemon, or simulated provider.
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { withModel } from "./local-model.mjs";
import { provider, createLocalAgent } from "./local-agent.mjs";
import { launchLiveUI } from "./live-ui.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const widgets = process.argv.includes("--widgets");
import { tripPrompt } from "./linked-agent.mjs";
const linked = process.argv.includes("--linked");
const compose = linked || process.argv.includes("--compose");
assert.ok(!compose || !widgets, "Run --compose separately from --widgets");
const out = join(root, "artifacts");
const cli = createRequire(
  join(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(), "@getpaseo/cli/package.json"),
);
const serverPath = dirname(cli.resolve("@getpaseo/server"));
const sdk = (file) => import(pathToFileURL(join(serverPath, file)).href);
const version = JSON.parse(await readFile(resolve(serverPath, "../../../package.json"), "utf8")).version;
assert.equal(version, "0.22.4");
const app = "/Applications/Paseo.app/Contents";
const webVersion = execFileSync(
  "/usr/bin/plutil",
  ["-extract", "CFBundleShortVersionString", "raw", join(app, "Info.plist")],
  { encoding: "utf8" },
).trim();
const distDir = join(app, "Resources/app-dist");
const hash = (x) => createHash("sha256").update(x).digest("hex");
const selected = ["login.a", "login.b"];
const { compileDirectoryPlugin } = await sdk("plugins/compiler-build.js");
const { manifest, clientBundle, serverBundle } = await compileDirectoryPlugin(root, version);
const id = manifest.id;
assert.equal(id, "muzhi-intelligent-ui");
const home = await mkdtemp("/tmp/iui-live-");
const cwd = join(home, "iui-live");
await mkdir(cwd);
await mkdir(out, { recursive: true });
const fixture = { cwd, outDir: "artifacts/live-fixture" };
const initialPrompt = linked
  ? tripPrompt
  : compose
    ? [
        "请用 iui_compose 做一张团队月费测算卡。surfaceId 用 team-cost，标题为团队月费。每人每月 68 元。",
        "首轮只建三个节点。根容器是 id 为 root 的 stack，children 按顺序是 seats 和 total。",
        "seats 是 slider，label 为团队人数，单位人，范围 1 到 40，步长 1，初值 12。",
        "total 是 metric，label 为每月合计，单位元。用 expr 写人数乘单价的公式 seats*68，人数变化时立即重算。",
        "本轮先交付完整可确认的卡片，等待我的确认。收到我确认的人数后，才对原卡调用 mode 为 patch 的更新。",
        "第二轮 nodes 只传两个节点。更新 root 的 children 为 seats、total、confirmed，在末尾添加 id 为 confirmed 的 text，写明已确认的人数和单位人。",
        "两轮都让 complete 为 true。只用这个工具，不使用其他组件或代码。",
      ].join("\n")
    : widgets
      ? "我想调整团队人数。请先展示滑块 slider，单位人，范围 1 到 50，步长 1，初始值 12，不需要算价格。等我确认后，请把这同一张卡更新成柱状图 bar，横轴为原人数、调整后，单个序列依次对比初始值和我确认的人数。"
      : "请运行商城回归测试，把失败项列出来让我勾选。等我确认以后再重跑。";
const password = randomUUID();
let agentClient, ui, client, agent, host;

async function waitForTurn(i, signal) {
  const end = Date.now() + 260000;
  while (Date.now() < end) {
    signal.throwIfAborted();
    const turn = agentClient.turns[i];
    if (turn?.error) throw Error(turn.error);
    if (turn?.done) return turn;
    await sleep(120);
  }
  throw Error("本地模型轮次超时");
}

function successfulCompose(turn, version) {
  const successful = turn.calls.filter((call) => !call.error);
  assert.equal(successful.length, 1, "One successful composition per turn is required");
  const call = successful[0];
  assert.equal(call.name, "iui_compose");
  assert.equal(call.input.surfaceId, linked ? "stay-date" : "team-cost");
  assert.equal(call.output.surfaceId, call.input.surfaceId);
  assert.equal(call.output.version, version);
  assert.equal(call.output.complete, true);
  return call;
}

async function storedScene(api, surfaceId, version) {
  const snapshot = await api.agents.ref(agent.id).refresh();
  const surface = snapshot?.agent?.metadata?.["muzhi.iui.surface." + surfaceId];
  assert.equal(surface?.agentId, agent.id);
  assert.equal(surface.workspaceId, agent.workspaceId);
  assert.equal(surface.taskId, surfaceId);
  assert.equal(surface.version, version);
  assert.equal(surface.widgets.length, 1);
  const scene = surface.widgets[0];
  assert.equal(scene.kind, "scene");
  assert.equal(scene.generation, 1);
  assert.equal(scene.complete, true);
  return scene;
}

async function verifyComposition(runtime, first, before, rows) {
  const initial = successfulCompose(first, 1);
  const { surfaceId } = initial.input;
  assert.equal(initial.input.expectedVersion, undefined);
  assert.equal(before[0].data.taskId, surfaceId);
  const { createPaseoApi } = await import(pathToFileURL(cli.resolve("@getpaseo/client")).href);
  const api = createPaseoApi(client);
  try {
    const original = await storedScene(api, surfaceId, 1);
    const nodes = new Map(original.nodes.map((node) => [node.id, node]));
    if (linked) {
      assert.equal(nodes.size, 4);
      assert.deepEqual(nodes.get("root").children, ["nights", "checkin", "plan"]);
    } else {
      assert.equal(nodes.size, 3);
      assert.deepEqual(nodes.get("root").children, ["seats", "total"]);
      assert.equal(nodes.get("seats").kind, "slider");
      assert.equal(nodes.get("total").kind, "metric");
      assert.equal(nodes.get("total").expr.replace(/\s/g, ""), "seats*68");
    }
    const endpoint = host.getListenTarget();
    assert.equal(endpoint.host, "127.0.0.1");
    ui = await launchLiveUI({
      origin: "http://127.0.0.1:" + endpoint.port,
      password,
      distDir,
      webVersion,
      home,
      compose,
      linked,
    });
    if (linked) await ui.previewTrip();
    else await ui.previewComposition();
    assert.equal(agentClient.turns.length, 1, "Editing and preview must remain local");
    await ui.confirmComposition();
    const second = await waitForTurn(1, runtime.signal);
    assert.equal(first.agentId, agent.id);
    assert.equal(second.agentId, agent.id);
    assert.equal(first.sessionId, second.sessionId);
    const submitted = JSON.parse(second.prompt.split("\n")[1]);
    assert.equal(submitted.surfaceId, surfaceId);
    assert.equal(submitted.kind, "scene");
    assert.equal(submitted.expectedVersion, 1);
    assert.deepEqual(submitted.values, linked ? { 入住日期: "2027-03-30" } : { 团队人数: 13 });
    const update = successfulCompose(second, 2);
    assert.equal(update.input.mode, "patch");
    assert.equal(update.input.expectedVersion, submitted.expectedVersion);
    const final = await storedScene(api, surfaceId, 2);
    assert.deepEqual(final.saved, linked ? { checkin: "2027-03-30" } : { seats: 13 });
    const parts = new Map(final.nodes.map((node) => [node.id, node]));
    if (linked) {
      assert.equal(parts.size, 5);
      assert.deepEqual(parts.get("root").children, ["nights", "checkin", "plan", "confirmed"]);
      for (const id of ["nights", "checkin", "plan"]) assert.deepEqual(parts.get(id), nodes.get(id));
    } else {
      assert.equal(parts.size, 4);
      assert.deepEqual(parts.get("root").children, ["seats", "total", "confirmed"]);
      for (const key of ["seats", "total"]) assert.deepEqual(parts.get(key), nodes.get(key));
    }
    const note = parts.get("confirmed");
    assert.equal(note.kind, "text");
    assert.equal(note.text, update.input.nodes.find((node) => node.id === "confirmed").text.trim());
    await runtime.release();
    if (linked) await ui.seeTrip();
    else await ui.seeComposition(note.text.replaceAll("{seats}", "13").replaceAll("{total}", "884"));
    assert.deepEqual(await rows(), before);
    assert.equal(agentClient.turns.length, 2);
    const web = await ui.evidence();
    assert.deepEqual(web.preview, submitted);
    const turns = agentClient.turns;
    const report = {
      version,
      webVersion,
      plugin: id,
      provider,
      model: runtime.model,
      cloud: false,
      relay: false,
      clientSha256: hash(clientBundle),
      serverSha256: hash(serverBundle),
      pluginRows: before.length,
      sameAgent: true,
      sameSession: true,
      versionAfter: 2,
      allowedTools: ["iui_compose"],
      transport: "ollama-json",
      turns,
      submitted,
      web,
      original,
      final,
      toolErrors: turns.flatMap((turn) => turn.calls.filter((call) => call.error)),
      corrections: turns.filter((turn) => turn.correction).length,
    };
    await writeFile(
      join(out, linked ? "live-linked.json" : "live-compose.json"),
      JSON.stringify(report, null, 2) + "\n",
    );
    console.log("Verified local model composition, confirmation and same-row scene patch.");
  } finally {
    await api.dispose();
  }
}

async function run(runtime) {
  const { PATH } = process.env;
  for (const name of Object.keys(process.env)) delete process.env[name];
  Object.assign(process.env, {
    HOME: home,
    TMPDIR: home,
    XDG_RUNTIME_DIR: home,
    PASEO_HOME: join(home, "paseo"),
    PATH,
    LANG: "en_US.UTF-8",
  });
  const { createPaseoDaemon, createRootLogger, BUILTIN_PROVIDER_IDS, hashDaemonPassword } =
    await sdk("exports.js");
  const { BuiltinPluginLoader } = await sdk("plugins/builtin/index.js");
  const { serializePaseoToolInputParameters } = await sdk("agent/tools/paseo-tool-serialization.js");
  const { createHostClient } = await import(pathToFileURL(cli.resolve("@getpaseo/client/node")).href);
  const paseoHome = process.env.PASEO_HOME;
  const readTask = (agentId, taskId) =>
    client.invokePluginRpc(id, "iui_read", { agentId, workspaceId: agent.workspaceId, taskId });
  agentClient = createLocalAgent({
    widgets,
    compose,
    linked,
    runtime,
    fixture,
    serialize: serializePaseoToolInputParameters,
    readTask,
  });
  const providerOverrides = Object.fromEntries(
    [...BUILTIN_PROVIDER_IDS, "mock", "mock-slow"].map((k) => [k, { enabled: false }]),
  );
  // The derived profile gives Paseo a native-tools-capable provider definition.
  // Its in-process client is our Ollama loop, not an external Pi process.
  providerOverrides[provider] = { enabled: true, extends: "pi", label: "本地 Qwen" };
  const log = createRootLogger({ level: "fatal", format: "json" }, { paseoHome, file: false });
  host = await createPaseoDaemon(
    {
      paseoHome,
      listen: "127.0.0.1:0",
      daemonVersion: version,
      agentStoragePath: join(paseoHome, "agents"),
      webUi: { enabled: true, distDir },
      auth: { password: hashDaemonPassword(password) },
      corsAllowedOrigins: [],
      relayEnabled: false,
      usageEnabled: false,
      browserToolsEnabled: false,
      mcpEnabled: true,
      mcpInjectIntoAgents: true,
      mcpDebug: false,
      pluginsEnabled: true,
      plugins: { [id]: { source: "directory", path: root, enabled: true, required: true } },
      agentClients: { [provider]: agentClient },
      providerOverrides,
      metadataGeneration: { providers: [] },
    },
    log,
    { builtinPlugins: new BuiltinPluginLoader(home, []), lazyTerminalWorker: true },
  );
  await host.start();
  const socket = host.getOwnerEndpoint();
  assert.ok(socket?.startsWith(home + "/"));
  client = createHostClient(socket, {
    clientId: "iui-local-model",
    clientType: "cli",
    appVersion: webVersion,
    reconnect: { enabled: false },
  });
  await client.connect();
  const plugin = (await client.listPlugins()).find((p) => p.id === id);
  assert.equal(plugin?.status, "running", plugin?.error);
  assert.equal(
    hash((await client.getPluginCatalog()).find((p) => p.id === id).clientBundle),
    hash(clientBundle),
  );
  agent = await client.createAgent({
    cwd,
    provider,
    model: runtime.model,
    title: linked
      ? "京都住宿 · 本地 Qwen"
      : compose
        ? "团队月费 · 本地 Qwen"
        : widgets
          ? "团队人数 · 本地 Qwen"
          : "商城回归 · 本地 Qwen",
    metadata: { "muzhi.iui.enabled": true },
  });
  assert.equal(agent.provider, provider);
  console.log("Private Paseo session created", version, webVersion, provider, runtime.model);
  const rows = async () =>
    (await host.agentManager.getTimeline(agent.id)).filter(
      (t) => t.type === "plugin" && t.pluginId === id,
    );
  await client.sendAgentMessage(agent.id, initialPrompt);
  const first = await waitForTurn(0, runtime.signal);
  const before = await rows();
  assert.equal(before.length, 1, "模型没有成功发布唯一交互界面");
  if (compose) return verifyComposition(runtime, first, before, rows);
  if (widgets) {
    const render = (turn) => {
      const calls = turn.calls.filter((c) => c.name === "iui_render" && !c.error);
      assert.equal(calls.length, 1);
      return calls[0];
    };
    const initial = render(first);
    const slider = initial.input.widgets[0];
    assert.equal(slider.kind, "slider");
    assert.deepEqual([slider.min, slider.max, slider.step, slider.value], [1, 50, 1, 12]);
    assert.equal(initial.output.version, 1);
    assert.equal(initial.input.surfaceId, before[0].data.taskId);
    const endpoint = host.getListenTarget();
    assert.equal(endpoint.host, "127.0.0.1");
    ui = await launchLiveUI({
      origin: "http://127.0.0.1:" + endpoint.port,
      password,
      distDir,
      webVersion,
      home,
      widgets,
    });
    await ui.chooseSlider(slider.label);
    const second = await waitForTurn(1, runtime.signal);
    assert.equal(agentClient.turns.length, 2);
    assert.equal(first.sessionId, second.sessionId);
    assert.equal(first.agentId, agent.id);
    assert.equal(second.agentId, agent.id);
    const submitted = JSON.parse(second.prompt.split("\n").find((l) => l.startsWith('{"surfaceId"')));
    const updated = render(second);
    assert.equal(updated.input.surfaceId, submitted.surfaceId);
    assert.equal(updated.input.expectedVersion, 1);
    assert.equal(submitted.surfaceId, initial.input.surfaceId);
    assert.equal(updated.output.version, 2);
    const bar = updated.input.widgets[0];
    assert.equal(bar.kind, "bar");
    assert.equal(bar.series.length, 1);
    assert.deepEqual(bar.series[0].values, [slider.value, submitted.values.取值]);
    assert.deepEqual(await rows(), before);
    await ui.seeBar();
    const web = await ui.evidence();
    assert.deepEqual(web.preview, submitted);
    const report = {
      version,
      webVersion,
      plugin: id,
      provider,
      model: runtime.model,
      cloud: false,
      relay: false,
      clientSha256: hash(clientBundle),
      serverSha256: hash(serverBundle),
      pluginRows: before.length,
      sameAgent: true,
      sameSession: true,
      turns: agentClient.turns,
      submitted,
      web,
    };
    await writeFile(join(out, "live-widgets.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(
      "Verified a real model slider selection and replacement bar chart on the original timeline row.",
    );
    return;
  }
  const { taskId } = before[0].data;
  const read = () => readTask(agent.id, taskId);
  const task = await read();
  assert.deepEqual(
    task.tests.map((t) => t.id),
    [...selected, "cart.c"],
  );
  assert.equal(task.phase, "ready");
  assert.equal(agentClient.turns.length, 1);
  assert.ok(first.calls.some((c) => c.name === "iui_failures" && !c.error));
  const endpoint = host.getListenTarget();
  assert.equal(endpoint.host, "127.0.0.1");
  ui = await launchLiveUI({
    origin: "http://127.0.0.1:" + endpoint.port,
    password,
    distDir,
    webVersion,
    home,
  });
  await ui.open();
  assert.deepEqual((await read()).draft.selected, selected);
  assert.equal(agentClient.turns.length, 1);
  await ui.confirm();
  console.log("Browser confirmed; waiting for model response");
  const second = await waitForTurn(1, runtime.signal);
  await runtime.release();
  assert.equal(agentClient.turns.length, 2);
  assert.equal(first.agentId, agent.id);
  assert.equal(first.sessionId, second.sessionId);
  assert.equal(second.agentId, agent.id);
  const delivered = JSON.parse(second.prompt.split("\n").find((l) => l.startsWith('{"taskId"')));
  assert.deepEqual(delivered.selected, selected);
  assert.ok(!second.prompt.includes("cart.c"));
  const result = await read();
  assert.equal(result.history.length, 1);
  assert.equal(result.request.requestId, delivered.requestId);
  assert.equal(result.phase, "completed");
  assert.deepEqual(
    result.tests.map((t) => t.status),
    ["passed", "failed", "failed"],
  );
  assert.deepEqual(result.tests[2], task.tests[2]);
  assert.deepEqual(await rows(), before);
  assert.equal(second.calls.filter((c) => c.name === "store_rerun" && !c.error).length, 1);
  assert.equal(second.calls.filter((c) => c.name === "iui_receipt" && !c.error).length, 1);
  await ui.result();
  const web = await ui.evidence();
  assert.deepEqual(web.preview, delivered);
  const destination = join(root, fixture.outDir);
  await cp(join(cwd, fixture.outDir), destination, { recursive: true });
  const tap = await readFile(join(destination, "rerun.tap"), "utf8");
  assert.match(tap, /^# tests 2$/m);
  assert.doesNotMatch(tap, /cart\.c/);
  const evidence = {
    version,
    webVersion,
    plugin: id,
    clientSha256: hash(clientBundle),
    serverSha256: hash(serverBundle),
    provider,
    model: runtime.model,
    modelBlob: runtime.weights,
    ollama: runtime.version,
    cloud: false,
    relay: false,
    agentId: agent.id,
    taskId,
    sameAgent: true,
    sameSession: true,
    pluginRows: before.length,
    submitted: delivered,
    turns: agentClient.turns,
    web,
    phase: result.phase,
    versionAfter: result.version,
    execution: result.tests,
    unselectedPreserved: true,
    reportSha256: hash(tap),
  };
  await writeFile(join(out, "live.json"), JSON.stringify(evidence, null, 2) + "\n");
  console.log(
    "Verified two turns, one session, one card and actual test results. See artifacts/live.json",
  );
}

try {
  await withModel(async (runtime) => {
    try {
      await run(runtime);
    } catch (error) {
      console.error("Integration failed", error.message);
      for (const turn of agentClient?.turns ?? [])
        console.error(JSON.stringify({ calls: turn.calls, text: turn.text }, null, 2).slice(-3000));
      throw error;
    } finally {
      try {
        await ui?.close();
      } finally {
        try {
          await client?.close();
        } finally {
          await host?.stop();
        }
      }
    }
  });
} finally {
  await rm(home, { recursive: true, force: true });
}
