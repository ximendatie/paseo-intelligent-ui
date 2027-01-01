// This lab deliberately supplies no example, node IDs, formula, controls or layout.
// Only accept domain-correct, script-free output. Never repair the model's JSON.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { composeFailure } from "../shared/scene-errors.ts";
import { withModel } from "./local-model.mjs";
import { assemble, composeInput, compute, sceneCatalog, isControl } from "../shared/scene.ts";

const prompt =
  "请做一个工作坊排期小工具。总时长先按 90 分钟，可以从 45 到 120 分钟，每次调 15 分钟。先按 4 个小组，可以改为 3 到 8 组。固定留 10 分钟休息，算一算每组最多能分享多少个完整的分钟。零头舍去，不能四舍五入导致分享超时。让我调这两个数，只看每组时长。界面用中文，简洁清楚。";
const { usage, nodes, formulas } = sceneCatalog();
// For a small arithmetic task, advertise only layout, input and calculation
// primitives. The client owns their styling. No scene-specific template.
const catalog = nodes.filter(
  (s) => s.startsWith("stack") || s.startsWith("slider") || s.startsWith("let:"),
);
const system = [
  "根据需求设计简洁的中文试算工具，只输出紧凑 JSON 对象，最外层字段恰为 surfaceId、title、nodes。禁止示例数据和多余指标。此客户端支持布局、输入和数值计算。所有 id 含 surfaceId、children 和变量都用单个英文小写单词，不含任何符号。",
  JSON.stringify({ usage, nodes: catalog, formulas }),
  "使用目录里的 kind。数字计算结果用 metric 的 expr 输出，相同 id 只定义一次，所有 id 和变量名只能用 a 至 z 字母。",
].join("\n");
const checks = (raw) => {
  const input = composeInput.parse(JSON.parse(raw));
  const scene = assemble(undefined, input, 1);
  assert.ok(scene.complete && scene.nodes.every((n) => n.kind !== "widget"), "必须是完整的动态界面");
  const controls = scene.nodes.filter(isControl);
  assert.equal(controls.length, 2, "仅需两个输入");
  const values = (n) =>
    n.kind === "slider"
      ? [n.min, n.max, n.step, n.value]
      : n.kind === "choice"
        ? [
            Number(n.options[0]),
            Number(n.options.at(-1)),
            Number(n.options[1]) - Number(n.options[0]),
            Number(n.value),
          ]
        : [];
  const time = controls.find((n) => values(n)[0] === 45),
    count = controls.find((n) => values(n)[0] === 3);
  assert.ok(time && count, "请核对时长和组数的可选范围");
  assert.deepEqual(values(time), [45, 120, 15, 90], "时长范围、步长或初值不符");
  assert.deepEqual(values(count), [3, 8, 1, 4], "小组范围、步长或初值不符");
  const inputValue = (n, v) => (n.kind === "choice" ? String(v) : v);
  const cases = [];
  let outputs = scene.nodes.filter((n) => n.kind === "metric");
  for (let duration = 45; duration <= 120; duration += 15)
    for (let groups = 3; groups <= 8; groups++) {
      const result = compute(scene, {
        [time.id]: inputValue(time, duration),
        [count.id]: inputValue(count, groups),
      });
      const expected = Math.floor((duration - 10) / groups);
      outputs = outputs.filter((n) => !result.hidden.has(n.id) && result.env[n.id] === expected);
      cases.push({ duration, groups, expected });
    }
  assert.equal(
    outputs.length,
    1,
    "请检查输入是否正确关联到可见 metric。零头一律舍去，四舍五入会导致超时。不要输出无关指标。",
  );
  return { input, controls: { time: time.id, count: count.id }, output: outputs[0].id, cases };
};
const messages = [
  { role: "system", content: system },
  { role: "user", content: prompt },
];
const attempts = [];
await mkdir("artifacts", { recursive: true });
await withModel(async ({ chat, signal, model, version, weights }) => {
  for (let i = 0; i < 3; i++) {
    const reply = await chat(messages, undefined, signal, "json");
    const raw = reply.message.content;
    const attempt = { raw, generated: reply.eval_count };
    attempts.push(attempt);
    let accepted;
    try {
      accepted = checks(raw);
    } catch (e) {
      const reason =
        e instanceof SyntaxError
          ? "请检查 JSON 格式。"
          : e instanceof assert.AssertionError
            ? e.message.split("\n")[0].slice(0, 180)
            : composeFailure(e);
      attempt.feedback = "定义未通过校验。" + reason + "。请根据需求重新输出合法完整 JSON。";
      console.log("Rejected", reason);
      await writeFile("artifacts/generation-rejections.json", JSON.stringify(attempts, null, 2) + "\n");
      messages.push({ role: "assistant", content: raw }, { role: "user", content: attempt.feedback });
      continue;
    }
    await writeFile(
      "artifacts/generated-scene.json",
      JSON.stringify({ model, version, weights, system, prompt, attempts, ...accepted }, null, 2) + "\n",
    );
    console.log(
      "Validated all",
      accepted.cases.length,
      "combinations after",
      attempts.length,
      "attempts.",
    );
    return;
  }
  throw Error("本地模型未生成可验证的界面");
});
