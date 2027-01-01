// Verify the untouched model output in the offline workspace. Locate controls
// by their generated IDs so the test never selects an application template.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { assemble, byId, composeInput } from "../shared/scene.ts";

const base = "artifacts/workshop.html";
const data = JSON.parse(await readFile("artifacts/generated-scene.json", "utf8"));
const { input, controls, output, attempts } = data;
assert.deepEqual(JSON.parse(attempts.at(-1).raw), input);
const parts = byId(assemble(undefined, composeInput.parse(input), 1));
const digest = async (file) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
const pages = [],
  errors = [];
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--disable-background-networking"],
});
try {
  const dir = "output/playwright/composition";
  await mkdir(dir, { recursive: true });
  for (const [which, width] of [
    ["desk", 1280],
    ["phone", 390],
    ["small", 320],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      locale: "zh-CN",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(4000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(/^https?:/, (r) => {
      errors.push("external request");
      return r.abort();
    });
    await page.goto(pathToFileURL(base).href);
    const node = (id) => page.getByTestId("scene-" + id);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const advance = async (id, next) => {
      const n = parts.get(id);
      if (n.kind === "slider") await node(id).getByRole("slider").press("ArrowRight");
      else
        await node(id)
          .getByRole("button", { name: String(next), exact: true })
          .click();
    };
    const observed = [];
    const expect = async (n) => {
      await node(output)
        .filter({ hasText: new RegExp("(^|[^0-9])" + n + "([^0-9]|$)") })
        .waitFor();
      observed.push(n);
    };
    if (which === "phone") await button("深色").click();
    await expect(20);
    await advance(controls.count, 5);
    await expect(16);
    await advance(controls.time, 105);
    await expect(19);
    await page.mouse.move(1, 1);
    const overflow = await page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll('[data-testid^="scene-"]')].some(
        (el) => el.scrollWidth > el.clientWidth + 1,
      ),
    );
    assert.equal(overflow, false);
    const shot = dir + "/" + which + "-workshop.png";
    await page.screenshot({ path: shot, animations: "disabled", fullPage: true });
    await button("编辑界面").click();
    assert.deepEqual(JSON.parse(await page.locator("textarea").inputValue()).nodes, input.nodes);
    pages.push({ width, observed, shot, sha256: await digest(shot) });
    await page.close();
  }
  assert.deepEqual(errors, []);
  await writeFile(
    "artifacts/workshop-check.json",
    JSON.stringify(
      {
        htmlSha256: await digest(base),
        sceneSha256: await digest("artifacts/generated-scene.json"),
        pages,
        errors,
      },
      null,
      2,
    ) + "\n",
  );
  console.log("Checked the generated UI at three widths; observed 20, 16 and 19 minutes.");
} finally {
  await browser.close();
}
