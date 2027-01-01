// The integration runs a reviewed snapshot of the installed plugins only.
// No package install, managed plugin build, plugin tree mutation or daemon discovery.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, realpathSync, writeFileSync, readFileSync, readdirSync, lstatSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { settingsRpc } from "@getpaseo/plugin";

// Hash the exact bytes that will be written into the isolated HOME. Unknown
// files, changed builds or symlinks require a fresh review of the local install.
function snapshot(source, id) {
  const files = new Map();
  function visit(path) {
    const absolute = join(source, path);
    const stat = lstatSync(absolute);
    if (stat.isDirectory()) {
      for (const child of readdirSync(absolute).sort()) visit(join(path, child));
    } else {
      if (!stat.isFile()) throw new Error("Refusing non-regular entry: " + path);
      files.set(path, readFileSync(absolute));
    }
  }
  const common = ["package.json", "paseo-plugin.json", "assets", "index.server.ts", "server", "shared"];
  const ui = id === "better-paseo" ? ["index.client.ts"] : ["index.client.tsx", "client"];
  for (const path of [...common, ...ui]) visit(path);
  if (id === "a2ui-for-paseo") visit("node_modules");
  const hash = createHash("sha256");
  for (const [name, data] of files) hash.update(JSON.stringify([name, data.length])).update(data);
  return { hash: hash.digest("hex"), files };
}

const pins = {
  genui: {
    source: "git+https://github.com/anh-chu/paseo-plugin-genui.git",
    version: "0.4.1",
    hash: "d108a25651c62746c0317eb8f3acc59826b7b54867cf8cd0395e6632b6953893",
  },
  "better-paseo": {
    source: "https://github.com/RoundRedDot/better-paseo.git",
    version: "1.12.0",
    commit: "85f2cca528d281c00c7e39e11c1b0c07668a0817",
    hash: "3feb835cf949b61aff4712e8866734afc8d6bae29f4968cda7373dacb6a3d82f",
  },
  "a2ui-for-paseo": {
    source: "https://github.com/avocadosmasher/a2ui-for-paseo.git",
    version: "0.0.0",
    commit: "d1c98fbe3e0aacbd585d6c1c7d357f1990037413",
    hash: "31eab20584821ada2c2bf149f4ee736a6380fd8353fec2129ecc8ee95aea8e51",
  },
};

const preferences = [
  ["genui", "preferences", { autoRepair: false, webLookups: false }],
  [
    "better-paseo",
    "presentation",
    {
      autoUpdateCheck: false,
      googleFavicons: false,
      linkTitles: false,
      chatEnabled: true,
      assistantMarkdown: true,
      liveUiReplies: true,
    },
  ],
];

export function prepare({ installed, home, serverPath, root }) {
  const plugins = {};
  const report = {
    packages: {},
    interaction:
      "GenUI fence inserted as an assistant timeline item. A2UI and Intelligent UI via the mock provider's real tool catalog.",
  };
  assert.ok(
    Number(process.versions.node.split(".")[0]) >= 26,
    "The coexistence test needs Node 26 with permission.drop",
  );
  const write = (path, value) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, value);
  };
  for (const [id, pin] of Object.entries(pins)) {
    const base = join(installed, id);
    const candidates = readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory());
    assert.equal(candidates.length, 1, "Expected exactly one local install for " + id);
    const source = join(
      base,
      candidates[0].name,
      pin.commit ? "checkout" : "node_modules/paseo-plugin-genui",
    );
    assert.equal(realpathSync(source), source, "Unexpected install symlink");
    const { files, hash } = snapshot(source, id);
    assert.equal(hash, pin.hash, "Stop and review changed plugin snapshot before loading " + id);
    const manifest = JSON.parse(files.get("paseo-plugin.json"));
    const pkg = JSON.parse(files.get("package.json"));
    assert.equal(manifest.id, id);
    assert.equal(pkg.version, pin.version);
    if (pin.commit) {
      const git = (...args) =>
        execFileSync("git", ["-C", source, ...args], {
          encoding: "utf8",
          env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
        }).trim();
      assert.equal(git("rev-parse", "HEAD"), pin.commit);
      assert.equal(git("config", "--local", "--get", "remote.origin.url"), pin.source);
    } else {
      assert.equal(pkg.repository.url, pin.source);
    }
    const path = join(home, "copies", id);
    for (const [name, data] of files) write(join(path, name), data);
    plugins[id] = { source: "directory", path, enabled: true, required: true };
    report.packages[id] = { name: manifest.name, ...pin };
  }
  for (const [id, name, values] of preferences) {
    write(
      join(process.env.PASEO_HOME, "plugin-settings", id, name + ".json"),
      JSON.stringify({ version: 1, values }),
    );
  }
  const dirs = [home, realpathSync(home)];
  const read = [...dirs, root, resolve(serverPath, "../../../../../..")];
  // Scoped to the disposable harness. Compiler workers spawn esbuild. Plugin
  // workers lose process creation rights in the preload, before evaluation.
  process.env.NODE_OPTIONS = [
    "--permission",
    "--allow-child-process",
    "--allow-worker",
    ...read.map((path) => "--allow-fs-read=" + JSON.stringify(path)),
    ...dirs.map((path) => "--allow-fs-write=" + JSON.stringify(path)),
    "--import=" + new URL("./coexist-guard.mjs", import.meta.url).href,
  ].join(" ");
  return {
    plugins,
    report,
    async verify(entries, catalog, client) {
      const workers = readdirSync(home).filter((name) => /^worker-\d+$/.test(name)).length;
      assert.equal(workers, 4, "Expected four guarded plugin processes");
      report.guardedWorkers = workers;
      report.workerPermissions = { network: false, spawn: false, worker: false, writes: "temporary HOME" };
      report.settings = {};
      for (const [id, key, fields] of preferences) {
        const current = await client.invokePluginRpc(id, settingsRpc(key).read.name, {});
        assert.equal(current.status, "ready");
        for (const [field, value] of Object.entries(fields))
          assert.equal(current.values[field], value, field);
        report.settings[id] = fields;
      }
      for (const id in plugins) {
        const loaded = entries.find((e) => e.id === id);
        assert.equal(loaded?.status, "running", loaded?.error || id);
        const record = catalog.find((e) => e.id === id);
        assert.ok(record?.clientBundle?.length, "No client bundle for " + id);
        Object.assign(report.packages[id], {
          status: loaded.status,
          clientSha256: createHash("sha256").update(record.clientBundle).digest("hex"),
        });
      }
    },
  };
}

export async function seedLegacyCards({ host, agent, call }) {
  const legacyText = [
    "兼容性验证",
    "```ui",
    "$on = false",
    'Card("旧版 GenUI", [Button("验证旧交互", Set($on, true)), Text($on ? "旧交互已响应" : "等待验证")])',
    "```",
  ].join("\n");

  const form = {
    messages: [
      {
        version: "1.0",
        createSurface: {
          surfaceId: "demo",
          catalogId: "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
          components: [
            { id: "root", component: "Column", children: ["title", "switch"] },
            { id: "title", component: "Text", text: "A2UI 旧表单" },
            { id: "switch", component: "CheckBox", label: "保留历史选项", value: { "@path": "/flag" } },
          ],
          dataModel: { flag: false },
        },
      },
    ],
  };
  await host.agentManager.appendTimelineItem(agent.id, { type: "assistant_message", text: legacyText });
  await call("a2ui_render", form);
  const timeline = await host.agentManager.getTimeline(agent.id);
  assert.ok(timeline.some((item) => item.type === "plugin" && item.pluginId === "a2ui-for-paseo"));
  assert.ok(timeline.some((item) => item.type === "assistant_message" && item.text === legacyText));
}
