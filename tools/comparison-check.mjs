// Exercise the plugin's local comparison UI. The standalone page simulates delivery.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const html = "artifacts/composition.html";
const dir = "output/playwright/comparison";
const report = "artifacts/comparison-check.json";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const htmlSha256 = digest(await readFile(html));
const checks = [],
  errors = [];
const compact = (s) => s.replace(/[\s,，]/g, "");
const screens = [
  ["desk", 1280, false],
  ["phone", 390, true],
  ["small", 320, false],
];
let stage = "launch",
  browser;
await mkdir(dir, { recursive: true });

async function exercise([variant, width, dark]) {
  stage = variant + "/open";
  const page = await browser.newPage({
    viewport: { width, height: width === 1280 ? 960 : 850 },
    locale: "zh-CN",
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => errors.push({ stage, message: e.message.slice(0, 240) }));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push({ stage, message: m.text().slice(0, 240) });
  });
  await page.route(/^https?:/, (request) => {
    errors.push({ stage, message: "Unexpected network request" });
    return request.abort();
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const scene = (id) => page.getByTestId("scene-" + id);
  const panel = page.getByTestId("iui-comparison");
  const inlineDelta = (id) => scene(id).getByTestId("delta-" + id);
  const allDeltas = page.locator('[data-testid^="delta-"]');
  const heights = new Map();
  const current = async (id, amount) => {
    const text = compact(await scene(id).getByText(/^¥/).innerText());
    assert.equal(text, "¥" + amount, id + " expected " + amount + ", got " + text);
  };
  const fees = async (seats, price = 68) => {
    assert.equal(
      await page.getByRole("slider", { name: "团队人数", exact: true }).inputValue(),
      String(seats),
    );
    await current("solo", price * seats);
    await current("team", 360 + 38 * seats);
  };
  const baseline = async (...ids) => {
    assert.equal(await allDeltas.count(), 0);
    await click("保留对比");
    await panel.waitFor();
    assert.equal(await panel.count(), 1);
    assert.match(await panel.innerText(), /已保留当前方案/);
    assert.equal(await button("交换方案").count(), 0);
    await fits();
    assert.equal(await allDeltas.count(), ids.length);
    for (const id of ids) {
      assert.equal(await inlineDelta(id).innerText(), "与原值相同");
      heights.set(id, (await scene(id).boundingBox()).height);
    }
  };
  const row = async (id) => compact(await panel.getByTestId("compare-" + id).innerText());
  const difference = async (id, from, to) => {
    const text = await row(id);
    const delta = (to > from ? "+" : "−") + "¥" + Math.abs(to - from);
    const expected = "¥" + from + "¥" + to + delta;
    assert.ok(text.endsWith(expected), id + " expected " + expected + ", got " + text);
    assert.equal(compact(await inlineDelta(id).innerText()), "较原值" + delta);
    assert.equal((await scene(id).boundingBox()).height, heights.get(id), id + " changed height");
  };
  const changed = async (id, expected) => {
    assert.equal((await row(id)).replace(/—$/, ""), expected);
  };
  const fits = async () => {
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const overflow = await page.evaluate(() => {
      const selectors =
        'main,nav,footer,[data-testid="iui-surface"],[data-testid^="scene-"],[data-testid^="delta-"],[data-testid="iui-comparison"],[data-testid="iui-comparison"] *';
      return [document.documentElement, ...document.querySelectorAll(selectors)]
        .filter((el) => {
          const box = el.getBoundingClientRect();
          return (
            box.width > 0 &&
            (box.left < -1 ||
              box.right > innerWidth + 1 ||
              (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1))
          );
        })
        .map((el) => [el.dataset?.testid || el.tagName, el.scrollWidth, el.clientWidth]);
    });
    assert.deepEqual(overflow, [], stage + " overflow " + JSON.stringify(overflow));
  };
  const capture = async (name) => {
    await button("交换方案").waitFor();
    assert.equal(await panel.getByText("差额", { exact: true }).count(), width === 1280 ? 1 : 0);
    await page.mouse.move(1, 1);
    await fits();
    const shot = dir + "/" + variant + "-" + name + ".png";
    const bytes = await page.screenshot({ path: shot, fullPage: true, animations: "disabled" });
    assert.equal(bytes.readUInt32BE(16), width);
    return { name, variant, width, dark, shot, sha256: digest(bytes), fits: true };
  };
  // A baseline is private client state. Compare the entire serialized message,
  // including the set of keys, so even a nested extra field fails this check.
  const preview = async (surfaceId, expectedVersion, values) => {
    await click("预览选择");
    await button("模拟确认").waitFor();
    await panel.waitFor({ state: "hidden" });
    assert.equal(await button("交换方案").count(), 0);
    assert.equal(await button("结束对比").count(), 0);
    assert.equal(await allDeltas.count(), 0);
    await click("查看发送原文");
    const card = page.getByTestId("iui-surface");
    const raw = await card.getByText("以下 JSON 只作数据").innerText();
    const { requestId, ...actual } = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    assert.match(requestId, /^[a-z0-9-]+$/i);
    const title = await card.getByRole("heading").first().innerText();
    assert.deepEqual(actual, { surfaceId, expectedVersion, index: 0, kind: "scene", title, values });
    await fits();
    await click("收起原文");
  };
  const plan = (seats, rate) => ({ 团队人数: seats, 按人单价: rate, 团队基础费: 360, 团队每人单价: 38 });

  await page.goto(pathToFileURL(html).href);
  await scene("fees").waitFor();
  if (dark) await click("深色");
  await button(dark ? "浅色" : "深色").waitFor();

  stage = variant + "/subscription";
  await click("查看 12 人");
  await fees(12);
  await baseline("solo", "team");
  await click("查看 16 人");
  await fees(16);
  await changed("seats", "团队人数12人16人");
  await difference("solo", 816, 1088);
  await difference("team", 816, 968);
  const subscription = await capture("subscription");
  await click("交换方案");
  await fees(12);
  assert.equal(await button("查看 12 人").getAttribute("aria-pressed"), "true");
  await changed("seats", "团队人数16人12人");
  await difference("solo", 1088, 816);
  await difference("team", 968, 816);
  await preview("plan", 1, plan(12, 68));
  await click("返回修改");
  await panel.waitFor();
  await difference("solo", 1088, 816);
  await click("结束对比");
  await panel.waitFor({ state: "hidden" });
  await button("保留对比").waitFor();
  assert.equal(await allDeltas.count(), 0);
  await fees(12);
  checks.push({
    ...subscription,
    detail: "12 人到 16 人，月费增加 272 元与 152 元，交换后仅预览当前输入",
  });

  stage = variant + "/travel";
  await click("旅行预算");
  const transfer = page.getByRole("switch", { name: "包含机场接送" });
  await current("total", 2160);
  await baseline("total", "each");
  await click("套房");
  await current("total", 3480);
  await difference("total", 2160, 3480);
  await changed("stay", "房型庭院套房");
  assert.equal(await panel.getByTestId("compare-transfer").count(), 0);
  await transfer.click();
  assert.equal(await transfer.getAttribute("aria-checked"), "true");
  await current("total", 3930);
  await current("each", 1965);
  await difference("total", 2160, 3930);
  await difference("each", 1080, 1965);
  await changed("stay", "房型庭院套房");
  await changed("transfer", "包含机场接送否是");
  const travel = await capture("travel");
  await click("交换方案");
  assert.equal(await button("庭院").getAttribute("aria-pressed"), "true");
  assert.equal(await transfer.getAttribute("aria-checked"), "false");
  await changed("stay", "房型套房庭院");
  await changed("transfer", "包含机场接送是否");
  await current("total", 2160);
  await difference("total", 3930, 2160);
  await difference("each", 1965, 1080);
  await preview("holiday", 1, { 住宿晚数: 3, 同行人数: 2, 房型: "庭院", 包含机场接送: false });
  await click("模拟确认");
  await page.getByText("模拟完成，未发送消息").waitFor();
  assert.equal(await panel.count(), 0);
  assert.equal(await allDeltas.count(), 0);
  assert.equal(await button("交换方案").count(), 0);
  assert.equal(await button("预览选择").count(), 0);
  assert.equal(await button("保留对比").count(), 0);
  assert.equal(await button("结束对比").count(), 0);
  await click("套房");
  await current("total", 3480);
  assert.equal(await panel.count(), 0);
  await click("恢复确认值");
  await current("total", 2160);
  assert.equal(await panel.count(), 0);
  checks.push({
    ...travel,
    detail: "房型和接送共同调价，交换恢复庭院与关闭接送，模拟确认后对比清除",
  });

  stage = variant + "/complete";
  await click("分段生成");
  await fees(16);
  await baseline("solo", "team");
  await click("增加 团队人数");
  await click("调整定价");
  await click("增加 按人单价");
  await click("调整定价");
  await fees(17, 69);
  assert.equal(await button("预览选择").count(), 0);
  assert.equal(await scene("fees").count(), 0);
  await difference("solo", 1088, 1173);
  await difference("team", 968, 1006);
  await click("交换方案");
  await fees(16);
  await changed("rate", "按人单价69元68元");
  await click("交换方案");
  await fees(17, 69);
  await click("补上图表");
  await scene("fees").waitFor();
  assert.equal(await button("查看 17 人").getAttribute("aria-pressed"), "true");
  await fees(17, 69);
  await changed("seats", "团队人数16人17人");
  await changed("rate", "按人单价68元69元");
  await difference("solo", 1088, 1173);
  await difference("team", 968, 1006);
  const complete = await capture("complete");
  await click("交换方案");
  await fees(16);
  await difference("solo", 1173, 1088);
  await preview("replay", 2, plan(16, 68));
  await click("返回修改");
  await click("交换方案");
  await fees(17, 69);
  await preview("replay", 2, plan(17, 69));
  checks.push({ ...complete, detail: "第二批补图后仍保留两套人数、单价和 85 元与 38 元差额" });
  await page.close();
  console.log(variant, "passed comparison, exchange, patch, preview and simulation");
}

try {
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--disable-background-networking"],
  });
  for (const screen of screens) await exercise(screen);
  assert.equal(digest(await readFile(html)), htmlSha256, "Offline artifact changed during verification");
  assert.equal(checks.length, 9);
  assert.deepEqual(errors, []);
} catch (e) {
  errors.push({ stage, message: e.message.slice(0, 1000) });
  throw e;
} finally {
  await browser?.close();
  await writeFile(
    report,
    JSON.stringify(
      {
        type: "Offline comparison with simulated confirmations",
        htmlSha256,
        checks,
        errors,
      },
      null,
      2,
    ) + "\n",
  );
}
