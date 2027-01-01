// Portable offline demo only. Do not include daemon logs, model transcripts or machine identifiers.
import { execFileSync } from "node:child_process";
import { readFile, rename, mkdtemp, rm, writeFile, mkdir, copyFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const shots = JSON.parse(await readFile("artifacts/gallery-images.json", "utf8"));
const { sha256 } = JSON.parse(await readFile("artifacts/gallery-check.json", "utf8"));
assert.equal(
  sha256,
  createHash("sha256")
    .update(await readFile("artifacts/gallery.html"))
    .digest("hex"),
);
const { htmlSha256, checks, errors } = JSON.parse(
  await readFile("artifacts/compose-browser.json", "utf8"),
);
assert.equal(
  htmlSha256,
  createHash("sha256")
    .update(await readFile("artifacts/composition.html"))
    .digest("hex"),
);
assert.deepEqual(errors, []);
assert.equal(checks.length, 30);
const files = [
  "artifacts/linked.html",
  "artifacts/gallery.html",
  "artifacts/composition.html",
  "artifacts/组件截图.md",
];
const index = [
  "# 联动试算",
  "[行程与门店联动](linked.html) · [打开交互界面](composition.html) · [查看全部组件](gallery.html)",
  "离线确认只在页面内模拟。",
];
const hash = async (file) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
if (process.argv.includes("--linked")) {
  const report = JSON.parse(await readFile("artifacts/linked-browser.json", "utf8"));
  assert.equal(report.htmlSha256, await hash("artifacts/linked.html"));
  assert.deepEqual(report.errors, []);
  assert.equal(report.checks.length, 12);
  index.push(
    "## 日期和图表联动",
    "[打开行程预算与门店分析](linked.html)。行程页可拖动住宿条，门店页可拖选折线区间和点选门店。",
  );
  for (const scene of ["stay", "changed", "filter", "error"]) {
    const group = report.checks.filter((c) => c.name === scene);
    assert.deepEqual(
      group.map((c) => c.variant),
      ["desk", "phone", "small"],
    );
    const links = [];
    for (const c of group) {
      assert.equal(c.shot, "output/playwright/linked/" + c.variant + "-" + scene + ".png");
      assert.equal(c.fits, true);
      assert.equal(await hash(c.shot), c.sha256);
      files.push(c.shot);
      links.push("[" + c.width + " 像素](../" + c.shot + ")");
    }
    index.push(group[0].detail + "。" + links.join(" · "));
  }
}
if (process.argv.includes("--comparison")) {
  const results = JSON.parse(await readFile("artifacts/comparison-check.json", "utf8"));
  assert.equal(results.htmlSha256, htmlSha256);
  assert.deepEqual(results.errors, []);
  assert.equal(results.checks.length, 9);
  index.push("## 方案对比", "点「保留对比」，调整人数、房型或单价。点「交换方案」即可恢复。");
  for (const example of ["subscription", "travel", "complete"]) {
    const group = results.checks.filter((row) => row.name === example);
    assert.deepEqual(
      group.map((row) => row.variant),
      ["desk", "phone", "small"],
    );
    const links = [];
    for (const row of group) {
      assert.equal(row.shot, "output/playwright/comparison/" + row.variant + "-" + example + ".png");
      assert.equal(row.fits, true);
      assert.equal(await hash(row.shot), row.sha256);
      files.push(row.shot);
      links.push("[" + row.width + " 像素](../" + row.shot + ")");
    }
    index.push(group[0].detail + "。" + links.join(" · "));
  }
}
if (process.argv.includes("--generated")) {
  const { pages, htmlSha256, errors } = JSON.parse(
    await readFile("artifacts/workshop-check.json", "utf8"),
  );
  assert.equal(await hash("artifacts/workshop.html"), htmlSha256);
  assert.deepEqual(errors, []);
  assert.equal(pages.length, 3);
  files.push("artifacts/workshop.html");
  index.push("## 模型生成的工作坊排期", "[打开工作坊排期](workshop.html)");
  for (const { shot, width, sha256 } of pages) {
    assert.match(shot, /^output\/playwright\/composition\/(desk|phone|small)-workshop\.png$/);
    assert.equal(await hash(shot), sha256);
    files.push(shot);
    index.push("[" + width + " 像素](../" + shot + ")");
  }
}
for (const row of checks.filter((c) => c.variant === "desk")) {
  const links = checks
    .filter((c) => c.name === row.name)
    .map((c) => "[" + c.width + " 像素](../" + c.shot + ")");
  index.push("## " + row.detail, links.join(" · "));
}
await writeFile("artifacts/联动截图.md", index.join("\n\n") + "\n");
files.push("artifacts/联动截图.md");
for (const { shot } of checks) {
  assert.match(shot, /^output\/playwright\/composition\/(desk|phone|small)-[a-z]+\.png$/);
  files.push(shot);
}
for (const tag of ["desk", "phone", "small"]) {
  assert.equal(shots[tag].length, 23);
  for (const { src } of shots[tag]) {
    assert.match(src, /^output\/playwright\/gallery\/(desk|phone|small)-[a-z]+\.png$/);
    files.push(src);
  }
}
assert.equal(new Set(files).size, files.length);
const tmp = await mkdtemp("artifacts/.gallery-");
try {
  const zip = resolve(tmp, "Paseo-Intelligent-UI.zip");
  const content = files.filter((f) => !f.endsWith(".md"));
  // Some macOS unzip readers transcode unflagged UTF-8 names. Keep Chinese
  // labels inside the documents and use portable archive entry names.
  const indexes = ["artifacts/gallery-index.md", "artifacts/composition-index.md"];
  await mkdir(join(tmp, "artifacts"));
  await copyFile("artifacts/组件截图.md", join(tmp, indexes[0]));
  await copyFile("artifacts/联动截图.md", join(tmp, indexes[1]));
  execFileSync("zip", ["-Xq", zip, ...content]);
  execFileSync("zip", ["-Xq", zip, ...indexes], { cwd: tmp });
  execFileSync("unzip", ["-tq", zip]);
  const names = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(names.sort(), [...content, ...indexes].sort());
  await rename(zip, "artifacts/Paseo-Intelligent-UI.zip");
  console.log(
    "Verified HTML pages, screenshot indexes and",
    files.filter((p) => p.endsWith(".png")).length,
    "screenshots.",
  );
} finally {
  await rm(tmp, { recursive: true, force: true });
}
