import { settingsRpc } from "@getpaseo/plugin";
import { desktopVersion } from "./desktop-version.mjs";
// Host integration smoke test. Requires the CLI's matching 0.22.4 server, not a running daemon.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { promisify } from "node:util";
import { runFixture } from "./fixture.mjs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
const coexist = process.argv.includes("--coexist");
const widgets = process.argv.includes("--widgets");
const reload = process.argv.includes("--reload");
const linked = process.argv.includes("--linked");
assert.ok(!linked || (!reload && !process.argv.includes("--compose")), "Use --linked on its own");
const compose = linked || reload || process.argv.includes("--compose");
assert.ok(!compose || (!widgets && !coexist), "Run --compose separately from --widgets and --coexist");
const migration = process.argv.includes("--migration");
const app = migration || compose || widgets || coexist || process.argv.includes("--app-web");
const web = app || process.argv.includes("--web");
const reportName = migration
  ? "migration"
  : linked
    ? "linked-host"
    : reload
      ? "reload-host"
      : compose
        ? "compose-host"
        : widgets
          ? "widgets-host"
          : coexist
            ? "coexist"
            : app
              ? "host-app"
              : web
                ? "host-web"
                : "host";
const webPassword = randomUUID();
const fromCli = createRequire(
  join(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(), "@getpaseo/cli/package.json"),
);
const serverPath = dirname(fromCli.resolve("@getpaseo/server"));
const fromServer = (file) => import(pathToFileURL(join(serverPath, file)).href);
const version = JSON.parse(await readFile(resolve(serverPath, "../../../package.json"), "utf8")).version;
assert.equal(version, "0.22.4", "Use @getpaseo/cli@0.22.4 for this test harness");
const sha = (value) => createHash("sha256").update(value).digest("hex");
const { compileDirectoryPlugin } = await fromServer("plugins/compiler-build.js");
const { manifest, clientBundle, serverBundle } = await compileDirectoryPlugin(root, version);
assert.ok(clientBundle && serverBundle, "Expected a client and server plugin");
const { id } = manifest;
assert.equal(id, "muzhi-intelligent-ui");
if (process.argv.includes("--build-only")) {
  // Paseo checks type imports too. A checkout inside the project would inherit
  // development dependencies from its parent and hide installation failures.
  const clean = await mkdtemp(join(tmpdir(), "iui-clean-"));
  try {
    for (const file of [
      "paseo-plugin.json",
      "package.json",
      "tsconfig.json",
      "assets",
      "index.client.tsx",
      "index.server.ts",
      "client",
      "server",
      "shared",
    ]) {
      await cp(join(root, file), join(clean, file), { recursive: true });
    }
    const fromCheckout = await compileDirectoryPlugin(clean, version);
    assert.equal(sha(fromCheckout.clientBundle), sha(clientBundle));
    assert.equal(sha(fromCheckout.serverBundle), sha(serverBundle));
    console.log("Clean compilation without development dependencies matches both bundles");
  } finally {
    await rm(clean, { recursive: true, force: true });
  }
}
if (!coexist && !compose) {
  const dist = join(root, "dist");
  await mkdir(dist, { recursive: true });
  for (const [name, value] of Object.entries({ client: clientBundle, server: serverBundle })) {
    await writeFile(join(dist, name + ".js"), value);
  }
}
console.log("Compiled both plugin entries using Paseo " + version);
if (!process.argv.includes("--build-only")) {
  const home = await mkdtemp("/tmp/iui-host-");
  try {
    // Strip the parent agent context, credentials, user settings and daemon endpoint.
    const { PATH, HOME } = process.env;
    for (const name of Object.keys(process.env)) delete process.env[name];
    Object.assign(process.env, {
      HOME: home,
      TMPDIR: home,
      PATH,
      XDG_RUNTIME_DIR: home,
      PASEO_HOME: join(home, "paseo"),
      LANG: "en_US.UTF-8",
    });
    const compatibility = coexist
      ? (await import("./coexist.mjs")).prepare({
          installed: join(HOME, ".paseo/plugins"),
          home,
          serverPath,
          root,
        })
      : undefined;
    const report = await verify(home, compatibility);
    const out = join(root, "artifacts");
    await mkdir(out, { recursive: true });
    const file = reportName + ".json";
    await writeFile(join(out, file), JSON.stringify(report, null, 2) + "\n");
    console.log("Isolated host and mock provider checks passed. See artifacts/" + file);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

async function verify(home, compatibility) {
  const { createPaseoDaemon, createRootLogger, BUILTIN_PROVIDER_IDS, hashDaemonPassword } =
    await fromServer("exports.js");
  const { createHostClient } = await import(pathToFileURL(fromCli.resolve("@getpaseo/client/node")).href);
  const { BuiltinPluginLoader } = await fromServer("plugins/builtin/index.js");
  const { MockLoadTestAgentClient } = await fromServer("agent/providers/mock-load-test-agent.js");
  const mock = new MockLoadTestAgentClient();
  const sessions = new Map();
  mock.capabilities = { ...mock.capabilities, supportsNativePaseoTools: true };
  const create = mock.createSession.bind(mock);
  mock.createSession = async (config, context) => {
    const session = await create(
      { ...config, providerOptions: { mockAssistantResponse: "Local fixture" } },
      context,
    );
    const turns = [];
    sessions.set(context.agentId, { turns, catalog: context.paseoTools });
    const start = session.startTurn.bind(session);
    session.startTurn = (prompt, options) => {
      turns.push(prompt);
      return start(prompt, options);
    };
    return session;
  };
  const paseoHome = process.env.PASEO_HOME;
  const cwd = join(home, "iui-lab");
  await mkdir(cwd);
  await mkdir(join(home, "plain"));
  const logger = createRootLogger({ level: "fatal", format: "json" }, { paseoHome, file: false });
  const providerOverrides = Object.fromEntries(
    [...BUILTIN_PROVIDER_IDS, "mock-slow"].map((key) => [key, { enabled: false }]),
  );
  providerOverrides.mock = { enabled: true };
  const contents = "/Applications/Paseo.app/Contents";
  const distDir = app ? join(contents, "Resources/app-dist") : resolve(serverPath, "../web-ui");
  const webVersion = app ? desktopVersion() : version;
  const advertisedAppVersion = webVersion;
  const host = await createPaseoDaemon(
    {
      paseoHome,
      listen: web ? "127.0.0.1:0" : join(home, "test.sock"),
      daemonVersion: version,
      ...(web
        ? {
            webUi: { enabled: true, distDir },
            auth: { password: hashDaemonPassword(webPassword) },
          }
        : {}),
      agentStoragePath: join(paseoHome, "agents"),
      corsAllowedOrigins: [],
      relayEnabled: false,
      usageEnabled: false,
      browserToolsEnabled: false,
      mcpEnabled: true,
      mcpInjectIntoAgents: true,
      mcpDebug: false,
      pluginsEnabled: true,
      plugins: {
        ...compatibility?.plugins,
        [id]: { source: "directory", path: root, enabled: true, required: true },
      },
      isDev: true,
      agentClients: { mock },
      providerOverrides,
      metadataGeneration: { providers: [{ provider: "mock" }] },
    },
    logger,
    { builtinPlugins: new BuiltinPluginLoader(home, []), lazyTerminalWorker: true },
  );
  let client, ui;
  try {
    await host.start();
    const endpoint = host.getOwnerEndpoint();
    assert.ok(endpoint?.startsWith(home + "/"), "No private test socket");
    client = createHostClient(endpoint, {
      clientId: "iui-fixture",
      clientType: "cli",
      appVersion: advertisedAppVersion,
      reconnect: { enabled: false },
    });
    await client.connect();
    const entries = await client.listPlugins();
    const catalog = await client.getPluginCatalog();
    await compatibility?.verify(entries, catalog, client);
    const plugin = entries.find((entry) => entry.id === id);
    assert.equal(plugin?.status, "running", plugin?.error);
    const record = catalog.find((entry) => entry.id === id);
    assert.equal(sha(record.clientBundle), sha(clientBundle));
    console.log("Loaded isolated Paseo plugin and verified the delivered client bundle");
    const base = {
      cwd,
      provider: "mock",
      title: linked ? "行程联动 · 模拟 Agent" : compose ? "费用对比 · 模拟 Agent" : "商城回归 · 模拟 Agent",
      model: "e2e-fast-stream",
    };
    const plain = await client.createAgent({ ...base, cwd: join(home, "plain"), title: "Plain fixture" });
    const ordinary = sessions.get(plain.id);
    assert.ok(ordinary?.catalog);
    assert.equal([...ordinary.catalog.tools.keys()].filter((name) => name.startsWith("iui_")).length, 5);
    await client.sendAgentMessage(plain.id, "Plain question");
    await eventually(
      async () =>
        (await host.agentManager.getTimeline(plain.id)).some(
          (item) => item.type === "assistant_message" && item.text === "Local fixture",
        ),
      "ordinary reply",
    );
    const checkPlain = async () => {
      const rows = await host.agentManager.getTimeline(plain.id);
      assert.equal(
        rows.some((row) => row.type === "plugin"),
        false,
      );
      assert.equal(ordinary.turns.length, 1);
    };
    await checkPlain();
    const migrationChecks = migration
      ? await (await import("./migration.mjs")).setupMigration({ host, plain, client, id, settingsRpc })
      : undefined;
    const agent = await client.createAgent(base);
    assert.equal(agent.provider, "mock");
    const context = sessions.get(agent.id);
    assert.ok(context?.catalog, "Mock session did not receive Paseo tools");
    if (web) {
      const endpoint = host.getListenTarget();
      assert.equal(endpoint.host, "127.0.0.1");
      const { launch } = await import("./host-web.mjs");
      const prefix = (web && !app ? "host" : reportName) + "-";
      ui = await launch({
        origin: "http://127.0.0.1:" + endpoint.port,
        password: webPassword,
        distDir,
        webVersion,
        prefix,
        migrationChecks,
        home,
        coexist,
        widgets,
        compose,
        linked,
        reload,
      });
    }
    const result = linked
      ? await inspectLinked({ client, host, context, ui, agent })
      : compose
        ? await inspectComposition(context, ui, host, agent)
        : widgets
          ? await inspectWidgets(context, ui, host, agent)
          : await scenario({ client, host, agent, context, ui });
    if (!web) result.toggle = await toggleTools(client, host, agent, result.taskId);
    await checkPlain();
    return {
      version,
      plugin: id,
      provider: "mock",
      relay: false,
      transport: "private Unix socket",
      advertisedAppVersion,
      ...(ui ? { webVersion, webTransport: "password-protected loopback", web: await ui.evidence() } : {}),
      loaded: plugin.status,
      clientBundleMatches: true,
      ordinary: {
        [coexist ? "intelligentUiTools" : "pluginTools"]: [...ordinary.catalog.tools.keys()].filter((n) =>
          n.startsWith("iui_"),
        ).length,
        pluginRows: 0,
        turns: 1,
      },
      ...(compatibility ? { coexistence: compatibility.report } : {}),
      clientSha256: sha(clientBundle),
      serverSha256: sha(serverBundle),
      ...result,
    };
  } finally {
    try {
      await ui?.close();
    } finally {
      try {
        await client?.close();
      } finally {
        await host.stop();
      }
    }
  }
}

async function inspectLinked({ client, ...fixture }) {
  const { createPaseoApi } = await import(pathToFileURL(fromCli.resolve("@getpaseo/client")).href);
  const { linkedScenario } = await import("./linked-host.mjs");
  const api = createPaseoApi(client);
  try {
    return await linkedScenario({ ...fixture, api, eventually, id });
  } finally {
    await api.dispose();
  }
}

// Exercise the same SDK calls as /iui-off and /iui-on on the disposable agent only.
async function toggleTools(client, host, agent, taskId) {
  const { createPaseoApi } = await import(pathToFileURL(fromCli.resolve("@getpaseo/client")).href);
  const api = createPaseoApi(client);
  try {
    const ref = api.agents.ref(agent.id);
    const scope = { agentId: agent.id, workspaceId: agent.workspaceId, taskId };
    const read = () => client.invokePluginRpc(id, "iui_read", scope);
    const before = await read();
    const rows = async () =>
      (await host.agentManager.getTimeline(agent.id)).filter((row) => row.type === "plugin");
    const initialRows = await rows();
    const tools = () =>
      host.agentManager
        .getPluginTools(agent.id)
        .map((t) => t.name)
        .sort();
    const enabled = tools();
    assert.deepEqual(enabled, ["iui_catalog", "iui_compose", "iui_failures", "iui_receipt", "iui_render"]);
    const transitions = [];
    for (const on of [false, true]) {
      await eventually(
        async () => (await ref.refresh()) && ref.status === "idle" && !ref.activeTurn,
        "idle mock session",
      );
      await ref.setMetadata({ "muzhi.iui.enabled": on });
      const reloaded = await ref.reload();
      assert.equal(reloaded.agent.id, agent.id);
      assert.deepEqual(tools(), on ? enabled : []);
      assert.deepEqual(await read(), before);
      assert.deepEqual(await rows(), initialRows);
      transitions.push({ enabled: on, tools: tools(), sameAgent: true, taskRetained: true });
    }
    console.log("Verified SDK disable and re-enable on the idle mock session.");
    return transitions;
  } finally {
    await api.dispose();
  }
}

async function eventually(check, label) {
  const end = Date.now() + 5000;
  do {
    if (await check()) return;
    await delay(50);
  } while (Date.now() < end);
  assert.fail("Timed out waiting for " + label);
}

async function scenario({ client, host, agent, context, ui }) {
  const toolNames = [...context.catalog.tools.keys()].filter((name) => name.startsWith("iui_"));
  console.log("Mock agent tools:", toolNames);
  const call = async (name, input) => {
    const receipt = await context.catalog.executeTool(name, input);
    assert.ok(!receipt.isError, JSON.stringify(receipt.content));
  };
  const fixture = { cwd: agent.cwd, outDir: "artifacts/" + reportName + "-fixture" };
  const initial = runFixture(undefined, fixture);
  const scope = { agentId: agent.id, workspaceId: agent.workspaceId, taskId: initial.taskId };
  if (coexist) {
    const { seedLegacyCards } = await import("./coexist.mjs");
    await seedLegacyCards({ host, agent, call });
  }
  await call("iui_failures", initial);
  const pluginRows = async () =>
    (await host.agentManager.getTimeline(agent.id)).filter(
      (row) => row.type === "plugin" && row.pluginId === id,
    );
  const rows = await pluginRows();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "iui-failures");
  assert.equal(rows[0].version, 1);
  assert.deepEqual(rows[0].data, scope);
  console.log("Ordinary reply and creation of a single scoped timeline row verified.");
  assert.ok(toolNames.includes("iui_failures") && toolNames.includes("iui_receipt"));
  const rpc = (method, input) => client.invokePluginRpc(id, method, input);
  const read = () => rpc("iui_read", scope);
  const selected = ["login.a", "login.b"];
  const states = [];
  async function checkpoint(version, phase) {
    const current = await read();
    assert.equal(current.version, version);
    assert.equal(current.phase, phase);
    states.push({ version, phase });
    return current;
  }
  const ready = await checkpoint(1, "ready");
  assert.equal(ready.tests.length, 3);
  assert.equal(ready.total, 12);
  await assert.rejects(rpc("iui_read", { ...scope, workspaceId: "other-workspace" }), /工作区/);
  const draft = { ...scope, version: 1, revision: 0, selected };
  if (ui) {
    await ui.open();
    await ui.select();
    await eventually(async () => (await read()).draft.selected.length === 2, "saved browser draft");
  } else {
    await rpc("iui_draft", draft);
  }
  assert.deepEqual((await read()).draft.selected, selected);
  await assert.rejects(rpc("iui_draft", { ...draft, selected: [] }), /草稿/);
  const request = { ...scope, requestId: "req-run42-001", version: 1, revision: 1, selected };
  await assert.rejects(rpc("iui_submit", { ...request, revision: 0 }), /草稿/);
  if (ui) {
    await ui.confirm();
    await eventually(async () => (await read()).phase === "sent", "browser confirmation");
  } else {
    await Promise.all([rpc("iui_submit", request), rpc("iui_submit", request)]);
  }
  const sent = await checkpoint(2, "sent");
  assert.equal(sent.history.length, 1);
  await assert.rejects(rpc("iui_submit", { ...request, requestId: "stale-request" }), /版本/);
  await eventually(() => context.turns.length > 0, "mock session delivery");
  const prompt = context.turns[0];
  const text =
    typeof prompt === "string"
      ? prompt
      : prompt
          .filter((b) => b.type === "text")
          .map((b) => b.text)
          .join("\n");
  const payload = JSON.parse(text.split("\n").find((line) => line.startsWith('{"taskId"')));
  const { taskId, requestId } = payload;
  assert.deepEqual(payload, {
    taskId: initial.taskId,
    requestId: sent.request.requestId,
    version: 2,
    selected,
  });
  assert.ok(!text.includes("cart.c"));
  console.log("Verified one delivery of the two selected IDs to the original mock session.");
  // The fixture path is fixed. No model output or prompt text is executed.
  const run = promisify(execFile)(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "import { runFixture } from './tools/fixture.mjs'; console.log(JSON.stringify(runFixture(...JSON.parse(process.argv[1]))));",
      JSON.stringify([payload.selected, fixture]),
    ],
    { cwd: root, timeout: 12000 },
  );
  await once(run.child, "spawn");
  await call("iui_receipt", { taskId, requestId, version: payload.version, phase: "running" });
  const running = await checkpoint(3, "running");
  const report = JSON.parse((await run).stdout);
  const completed = { taskId, requestId, version: running.version, phase: "completed", ...report };
  await call("iui_receipt", completed);
  const result = await checkpoint(4, "completed");
  assert.deepEqual(
    result.tests.map((t) => t.status),
    ["passed", "failed", "failed"],
  );
  assert.deepEqual(result.tests[2], ready.tests[2]);
  assert.deepEqual(
    result.tests.slice(0, 2).map((t) => t.source),
    [report.source, report.source],
  );
  const outdated = await context.catalog.executeTool("iui_receipt", completed);
  assert.ok(outdated.isError);
  assert.deepEqual(await read(), result);
  assert.deepEqual(await pluginRows(), rows);
  assert.equal(context.turns.length, 1);
  if (ui) await ui.result();
  await cp(join(fixture.cwd, fixture.outDir), join(root, fixture.outDir), { recursive: true });
  return {
    tools: toolNames,
    taskId,
    phases: states,
    pluginRows: rows.length,
    originalSessionTurns: context.turns.length,
    delivered: payload,
    denied: [
      "wrong workspace",
      "outdated draft",
      "submit with stale draft",
      "stale submission",
      "outdated receipt",
    ],
    fixture: { initial: initial.source, ...report },
    untouchedTest: result.tests[2].id,
  };
}

// One real plugin row, updated with a new typed payload on every iteration.
async function inspectComposition(context, ui, host, agent) {
  assert.ok(context.catalog.tools.has("iui_compose"), "Missing iui_compose on the enabled session");
  const surfaceId = "offer";
  const submit = (input) => context.catalog.executeTool("iui_compose", { surfaceId, ...input });
  const versions = [];
  async function apply(input, version) {
    const reply = await submit(input);
    assert.ok(!reply.isError, JSON.stringify(reply.content).slice(0, 500));
    const result = JSON.parse(reply.content[0].text);
    assert.equal(result.surfaceId, surfaceId);
    assert.equal(result.version, version);
    assert.equal(result.complete, input.complete);
    versions.push({ version, complete: result.complete, mode: input.mode ?? "replace" });
  }
  const rows = async () =>
    (await host.agentManager.getTimeline(agent.id)).filter(
      (item) => item.type === "plugin" && item.pluginId === id,
    );
  await apply(
    {
      title: "团队费用对比",
      complete: false,
      nodes: [
        { kind: "stack", id: "root", children: ["seats", "a"] },
        {
          kind: "slider",
          id: "seats",
          label: "团队人数",
          min: 1,
          max: 40,
          step: 1,
          value: 10,
          unit: "人",
        },
        { kind: "metric", id: "a", label: "按人付费", expr: "seats*68", unit: "元" },
      ],
    },
    1,
  );
  const initialRows = await rows();
  assert.equal(initialRows.length, 1);
  await ui.composeStart();
  assert.equal(context.turns.length, 0, "Editing must be local");
  const patch = {
    expectedVersion: 1,
    mode: "patch",
    complete: true,
    nodes: [
      { kind: "stack", id: "root", children: ["seats", "prices", "bars"] },
      { kind: "row", id: "prices", children: ["a", "b"] },
      { kind: "metric", id: "b", label: "团队套餐", expr: "360+seats*38", unit: "元" },
      {
        kind: "bar",
        id: "bars",
        labels: ["按人付费", "团队套餐"],
        series: [{ name: "月费", values: ["a", "b"] }],
        unit: "元",
      },
    ],
  };
  await apply(patch, 2);
  const stale = await submit(patch);
  assert.equal(stale.isError, true, "A patch against version 1 must fail after version 2");
  await ui.composePreview();
  assert.equal(context.turns.length, 0, "Preview must not send");
  await ui.composeConfirm();
  await eventually(() => context.turns.length === 1, "one confirmed return to the same mock session");
  const prompt = context.turns[0];
  const body =
    typeof prompt === "string"
      ? prompt
      : prompt
          .filter((block) => block.type === "text")
          .map((block) => block.text)
          .join("\n");
  const answer = JSON.parse(body.split("\n")[1]);
  assert.equal(answer.surfaceId, surfaceId);
  assert.equal(answer.kind, "scene");
  assert.equal(answer.expectedVersion, 2);
  assert.deepEqual(answer.values, { 团队人数: 13 });
  assert.deepEqual(await rows(), initialRows);
  assert.equal(context.turns.length, 1);
  return {
    surfaceId,
    versions,
    versionAfter: 2,
    staleRejected: true,
    pluginRows: initialRows.length,
    originalSessionTurns: context.turns.length,
    previewTurns: 0,
    answer,
  };
}

async function inspectWidgets(context, ui, host, agent) {
  const call = async (name, input) => {
    const response = await context.catalog.executeTool(name, input);
    assert.ok(!response.isError, JSON.stringify(response.content).slice(0, 500));
    return JSON.parse(response.content[0].text);
  };
  const listed = (await call("iui_catalog", {})).kinds;
  assert.equal(Object.keys(listed).length, 29);
  const surfaceId = "widget-demo";
  const types = [...Object.keys(listed).filter((k) => k !== "slider"), "slider"];
  let version = 0;
  for (const kind of types) {
    const { example } = await call("iui_catalog", { kind });
    const summary = await call("iui_render", {
      surfaceId,
      ...(version ? { expectedVersion: version } : {}),
      widgets: [example],
    });
    assert.equal(summary.version, ++version);
    console.log("Checking host renderer", kind);
    await ui.inspect(kind, version === 1);
  }
  await eventually(() => context.turns.length === 1, "one confirmed return");
  const prompt = context.turns[0];
  const body =
    typeof prompt === "string"
      ? prompt
      : prompt
          .filter((x) => x.type === "text")
          .map((x) => x.text)
          .join("\n");
  const answer = JSON.parse(body.split("\n").find((l) => l.startsWith('{"surfaceId"')));
  assert.equal(answer.surfaceId, surfaceId);
  assert.equal(answer.expectedVersion, version);
  assert.equal(answer.kind, "slider");
  assert.ok(Object.keys(answer.values).length);
  const rows = (await host.agentManager.getTimeline(agent.id)).filter(
    (r) => r.type === "plugin" && r.pluginId === id,
  );
  assert.equal(rows.length, 1);
  const { example } = await call("iui_catalog", { kind: "line" });
  const stale = await context.catalog.executeTool("iui_render", {
    surfaceId,
    expectedVersion: 1,
    widgets: [example],
  });
  assert.equal(stale.isError, true);
  return {
    versionAfter: version,
    kinds: types,
    pluginRows: rows.length,
    originalSessionTurns: context.turns.length,
    staleRejected: true,
    answer,
  };
}
