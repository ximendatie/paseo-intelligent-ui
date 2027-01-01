import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { Script } from "node:vm";
export async function bundle(entry, constants = {}) {
  const { outputFiles } = await build({
    entryPoints: [entry],
    bundle: true,
    platform: "browser",
    minify: true,
    jsx: "automatic",
    write: false,
    alias: {
      "react-native": "react-native-web",
      "@getpaseo/plugin/client/ui": resolve("tools/html-frame.tsx"),
    },
    define: { "process.env.NODE_ENV": '"production"', ...constants },
  });
  const source = outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  new Script(source);
  await mkdir("artifacts", { recursive: true });
  return source;
}
