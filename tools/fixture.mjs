import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const project = dirname(dirname(fileURLToPath(import.meta.url)));
const failures = new Map([
  ["login.a", { group: "登录", reason: "验证码已过期 5 秒" }],
  ["login.b", { group: "登录", reason: "跳到了 /home，预期是 /orders" }],
  ["cart.c", { group: "购物车", reason: "实付 100 元，预期是 90 元" }],
]);

// This parser only consumes our own flat node:test TAP suite, never a user-supplied test file.
export function runFixture(ids, { cwd = project, outDir = "artifacts/fixture" } = {}) {
  const rerun = ids !== undefined;
  if (
    rerun &&
    (!Array.isArray(ids) ||
      !ids.length ||
      ids.length > failures.size ||
      new Set(ids).size !== ids.length ||
      !ids.every((id) => failures.has(id)))
  ) {
    throw Error("重跑只接受不重复的失败用例 ID");
  }
  const dir = relative(cwd, resolve(cwd, outDir));
  if (!dir || dir.startsWith("..") || isAbsolute(dir)) throw Error("报告必须保存在工作区子目录中");

  const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "tests/fixtures/store.mjs"], {
    cwd: project,
    env: rerun ? { IUI_FIXTURE_SELECTION: JSON.stringify(ids) } : {},
    encoding: "utf8",
    timeout: 10000,
  });
  if (run.error) throw run.error;
  const tap = run.stdout.replaceAll(pathToFileURL(project).href + "/", "").replaceAll(project + "/", "");
  const checks = [...tap.matchAll(/^(not )?ok \d+ - ([\w.]+) (.+)$/gm)].map(([, failed, id, name]) => ({
    id,
    name,
    status: failed ? "failed" : "passed",
  }));
  const failed = checks.filter((t) => t.status === "failed");
  assert.equal(run.status, failed.length ? 1 : 0, run.stderr || tap);
  assert.equal(checks.length, rerun ? ids.length : 12);
  assert.match(tap, new RegExp("^# fail " + failed.length + "$", "m"));
  assert.match(tap, new RegExp("^# pass " + (checks.length - failed.length) + "$", "m"));
  if (rerun) assert.deepEqual(checks.map((t) => t.id).sort(), [...ids].sort());
  else
    assert.deepEqual(
      failed.map((t) => t.id),
      [...failures.keys()],
    );
  const logs = new Map(
    failed.map(({ id }) => {
      const block = tap.split("# Subtest: " + id + " ")[1]?.split("# Subtest:")[0];
      const log = block
        ?.match(/^  expected: .+\n  actual: .+$/m)?.[0]
        .trim()
        .replace("\n  ", "\n");
      assert.ok(log, "未找到预期断言，不能生成回执 " + id);
      return [id, log];
    }),
  );

  const stem = !rerun
    ? "initial"
    : ids.length === 2 && !ids.includes("cart.c")
      ? "rerun"
      : "rerun-" + checks.map((t) => t.id).join("-");
  const source = join(dir, stem + ".tap");
  const report = rerun
    ? {
        source,
        results: checks.map(({ id, status }) => ({
          id,
          status,
          reason:
            status === "failed"
              ? failures.get(id).reason
              : id === "login.a"
                ? "换用签发 30 秒的验证码后通过"
                : "断言通过",
        })),
      }
    : {
        taskId: "run-42",
        title: "商城回归测试",
        total: checks.length,
        source,
        failures: failed.map(({ id, name }) => ({ id, name, ...failures.get(id), log: logs.get(id) })),
      };
  mkdirSync(join(cwd, dir), { recursive: true });
  writeFileSync(join(cwd, source), tap);
  writeFileSync(join(cwd, dir, stem + ".json"), JSON.stringify(report, null, 2) + "\n");
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const initial = runFixture();
  const selected = initial.failures.filter((t) => t.group === "登录").map((t) => t.id);
  const rerun = runFixture(selected);
  assert.deepEqual(
    rerun.results.map((t) => t.status),
    ["passed", "failed"],
  );
  for (const ids of [[], ["cart.over"], ["login.a", "login.a"], ["login.a", "--version"]]) {
    assert.throws(() => runFixture(ids), /重跑/);
  }
  console.log("本地演示夹具已核验", initial.source, rerun.source);
}
