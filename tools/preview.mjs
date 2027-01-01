import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
import { Script } from "node:vm";
import { runFixture } from "./fixture.mjs";

const initial = runFixture();
const rerun = runFixture(["login.a", "login.b"]);
const { outputFiles } = await build({
  stdin: {
    contents: `import { createRoot } from "react-dom/client";
  import { Demo } from "./tools/demo";
  createRoot(document.getElementById("root")).render(<Demo />);`,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  minify: true,
  platform: "browser",
  jsx: "automatic",
  alias: { "react-native": "react-native-web" },
  define: {
    "process.env.NODE_ENV": '"production"',
    initial: JSON.stringify(initial),
    rerun: JSON.stringify(rerun),
  },
});
const js = outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
new Script(js);
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Paseo Intelligent UI · 交互预览</title>
<style>body{margin:0}#root{display:flex;flex-direction:column;min-height:100vh}*:focus-visible{outline:2px solid #6395ee;outline-offset:-2px}</style>
</head><body><div id="root"></div><script>${js}</script></body></html>`;
await mkdir("artifacts", { recursive: true });
await writeFile("artifacts/preview.html", html);
console.log("Interactive local replay: artifacts/preview.html");
