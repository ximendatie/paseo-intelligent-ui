import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const manifest = JSON.parse(readFileSync("paseo-plugin.json", "utf8"));
const pkg = JSON.parse(readFileSync("package.json", "utf8"));

function dimensions(file) {
  assert.match(file, /^assets\/[a-zA-Z0-9.-]+\.png$/);
  const png = readFileSync(file);
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(png.toString("ascii", 12, 16), "IHDR");
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

test("English and Simplified Chinese listings ship their own 16:9 previews", () => {
  const [w, h] = dimensions(manifest.icon);
  assert.ok(w === h && w >= 256);
  const seen = new Set();
  for (const [file, listing] of [
    ["OVERVIEW.md", manifest],
    ["OVERVIEW.zh-CN.md", manifest.translations["zh-CN"]],
  ]) {
    assert.ok(listing.name.trim() && listing.description.trim());
    assert.ok(listing.media.length);
    for (const image of listing.media) {
      assert.ok(!seen.has(image), image);
      seen.add(image);
      const [width, height] = dimensions(image);
      assert.ok(width >= 1280 && width * 9 === height * 16, image);
    }
    const overview = readFileSync(file, "utf8");
    assert.doesNotMatch(overview, /\b(?:paseo plugin add|npm i(?:nstall)?)\b/i);
    assert.doesNotMatch(overview, /unpublished|未发布|本地开发版/i);
    for (const command of ["/iui-on", "/iui-off", "/iui-auto", "/iui-refresh"]) assert.ok(overview.includes(command));
  }
});

test("Git install uses host libraries without invoking development scripts", () => {
  assert.equal(manifest.build, undefined);
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), []);
  for (const key of ["preinstall", "install", "postinstall", "prepare"]) {
    assert.equal(pkg.scripts[key], undefined);
  }
  const readme = readFileSync("README.md", "utf8");
  assert.ok(readme.includes("--ref v" + pkg.version), "pin Git installation to the package version");
  assert.doesNotMatch(readme, /unpublished|未发布|本地开发版/i);
});
