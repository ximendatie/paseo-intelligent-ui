// Node preload inherited by the isolated host's workers.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
if (process.argv[1]?.endsWith("/plugins/plugin-process.js")) {
  process.permission.drop("child");
  process.permission.drop("worker");
  assert.equal(process.permission.has("child"), false);
  assert.equal(process.permission.has("worker"), false);
  assert.equal(process.permission.has("net"), false);
  assert.equal(process.permission.has("fs.write", "/tmp/opencode/genui-storage"), false);
  const marker = join(process.env.HOME, "worker-" + process.pid);
  writeFileSync(marker, "temporary files only");
}
