// The integration lab uses a private Ollama instance. Never connect to an existing model server.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, symlink } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

export const model = "qwen3.5:9b";
const manifest = "manifests/registry.ollama.ai/library/qwen3.5/9b";

async function modelFiles(source, dest) {
  const data = JSON.parse(await readFile(join(source, manifest), "utf8"));
  await mkdir(dirname(join(dest, manifest)), { recursive: true });
  await mkdir(join(dest, "blobs"), { recursive: true });
  // Only this model is discoverable. Ollama receives a private model directory and never prunes it.
  for (const { digest, size } of [data.config, ...data.layers]) {
    if (!/^sha256:[a-f0-9]{64}$/.test(digest)) throw Error("模型清单格式异常");
    const blob = join("blobs", digest.replace(":", "-"));
    if ((await stat(join(source, blob))).size !== size) throw Error("本地模型文件不完整");
    await symlink(join(source, blob), join(dest, blob));
  }
  await copyFile(join(source, manifest), join(dest, manifest));
  return data.layers[0].digest;
}

async function localPort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

export async function withModel(callback) {
  const dir = await mkdtemp("/tmp/iui-model-");
  const source = resolve(process.env.IUI_MODELS || join(homedir(), ".ollama/models"));
  const binary = process.env.IUI_OLLAMA || "/usr/local/bin/ollama";
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  const timeout = setTimeout(stop, 540000);
  let child,
    exited,
    tail = "";
  try {
    const weights = await modelFiles(source, join(dir, "models"));
    const addr = "127.0.0.1:" + (await localPort());
    child = spawn(binary, ["serve"], {
      cwd: dir,
      stdio: ["ignore", "ignore", "pipe"],
      env: {
        PATH: "/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin",
        HOME: dir,
        TMPDIR: dir,
        OLLAMA_MODELS: join(dir, "models"),
        OLLAMA_NO_CLOUD: "1",
        OLLAMA_NOPRUNE: "1",
        OLLAMA_HOST: addr,
        OLLAMA_MAX_LOADED_MODELS: "1",
        OLLAMA_NUM_PARALLEL: "1",
        OLLAMA_CONTEXT_LENGTH: "6144",
        OLLAMA_KEEP_ALIVE: "2m",
        OLLAMA_LOAD_TIMEOUT: "2m",
      },
    });
    child.stderr.on("data", (bytes) => {
      tail = (tail + bytes).slice(-2400);
    });
    exited = new Promise((resolve) => {
      child.once("exit", resolve);
      child.once("error", resolve);
    });
    await once(child, "spawn");
    async function api(path, body, ms = 60000) {
      const response = await fetch("http://" + addr + "/api/" + path, {
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
        headers: { "Content-Type": "application/json" },
        redirect: "error",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(ms)]),
      });
      const value = await response.json();
      if (!response.ok || value.error) throw Error(value.error || "本地模型服务不可用");
      return value;
    }
    let version;
    for (let i = 0; i < 80 && !version; i++) {
      controller.signal.throwIfAborted();
      if (child.exitCode !== null) break;
      try {
        version = (await api("version", null, 1000)).version;
      } catch {
        await sleep(150);
      }
    }
    if (!version || child.exitCode !== null) throw Error("无法启动隔离 Ollama 服务 " + tail);
    const info = await api("show", { model });
    if (!info.capabilities?.includes("tools")) throw Error("该模型缺少工具支持");
    const chat = async (messages, tools, signal, format) => {
      signal?.throwIfAborted();
      const reply = await api(
        "chat",
        {
          model,
          messages,
          tools,
          format,
          stream: false,
          think: false,
          options: {
            temperature: 0,
            seed: 42,
            presence_penalty: 0,
            repeat_penalty: 1,
            num_predict: 1024,
            num_ctx: 6144,
          },
        },
        180000,
      );
      signal?.throwIfAborted();
      if (!reply.done || reply.done_reason === "length" || !reply.message) throw Error("模型输出未完成");
      return reply;
    };
    // Only the temporary loopback server created above is addressed. Release its
    // weights before a new browser context needs to bootstrap the host UI.
    const release = () => api("generate", { model, keep_alive: 0 }, 30000);
    return await callback({ model, weights, version, chat, release, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
    if (child?.pid && child.exitCode === null) {
      child.kill("SIGTERM");
      await Promise.race([exited, sleep(4000, null, { ref: false })]);
      if (child.exitCode === null && !child.signalCode) {
        child.kill("SIGKILL");
        await exited;
      }
    }
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    await rm(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await withModel(async ({ chat, model, version }) => {
    console.log("Isolated runtime available", model, version);
    const response = await chat(
      [{ role: "user", content: "调用 count_failures 查看编号 run-42 的测试。" }],
      [
        {
          type: "function",
          function: {
            name: "count_failures",
            description: "读取测试数量",
            parameters: {
              type: "object",
              properties: { taskId: { type: "string" } },
              required: ["taskId"],
            },
          },
        },
      ],
    );
    const call = response.message.tool_calls?.[0]?.function;
    if (call?.name !== "count_failures" || call.arguments.taskId !== "run-42")
      throw Error("模型未按要求调用工具");
    console.log("Tool choice verified", call);
  });
}
