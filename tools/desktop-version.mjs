import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { assertPluginCompatibility } from "@getpaseo/protocol/plugin-requirements";

export function desktopVersion() {
  const version = execFileSync(
    "/usr/bin/plutil",
    ["-extract", "CFBundleShortVersionString", "raw", "/Applications/Paseo.app/Contents/Info.plist"],
    { encoding: "utf8" },
  ).trim();
  const manifest = JSON.parse(readFileSync(new URL("../paseo-plugin.json", import.meta.url), "utf8"));
  assertPluginCompatibility({ ...manifest, runtime: "app", version });
  return version;
}
