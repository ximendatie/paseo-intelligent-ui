import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const html = "artifacts/composition.html";
const dir = "output/playwright/composition";
const report = "artifacts/compose-browser.json";
const digest = async () =>
  createHash("sha256")
    .update(await readFile(html))
    .digest("hex");
const htmlSha256 = await digest();
const checks = [],
  errors = [];
const custom = {
  title: "阅读计划",
  nodes: [
    { id: "root", kind: "stack", children: ["days", "pages", "daily"] },
    {
      id: "pages",
      kind: "slider",
      label: "剩余页数",
      min: 10,
      max: 500,
      step: 10,
      value: 280,
      unit: "页",
    },
    {
      id: "daily",
      kind: "slider",
      label: "每天阅读",
      min: 10,
      max: 100,
      step: 10,
      value: 30,
      unit: "页",
    },
    { id: "days", kind: "metric", label: "还需阅读", expr: "ceil(pages / daily)", unit: "天" },
  ],
};
await mkdir(dir, { recursive: true });
let browser;
let stage = "launch";
try {
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--disable-background-networking"],
  });
  for (const [variant, width, dark] of [
    ["desk", 1280, false],
    ["phone", 390, true],
    ["small", 320, false],
  ]) {
    stage = variant + "/open";
    const page = await browser.newPage({
      viewport: { width, height: width === 1280 ? 960 : 850 },
      locale: "zh-CN",
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(4400);
    page.on("pageerror", (e) => errors.push({ stage, message: e.message }));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push({ stage, message: m.text().slice(0, 240) });
    });
    await page.route(/^https?:/, (r) => {
      errors.push({ stage, message: "Unexpected network request" });
      return r.abort();
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const click = (name) => button(name).click();
    const range = (name) => page.getByRole("slider", { name, exact: true });
    const scene = (id) => page.getByTestId("scene-" + id);
    const card = page.getByTestId("iui-surface");
    const text = async (id) => (await scene(id).innerText()).replace(/[,，\s]/g, "");
    const money = async (id, amount) =>
      assert.ok((await text(id)).endsWith("¥" + amount), id + " expected " + amount);
    const fees = async (seats, rate = 68) => {
      assert.equal(await range("团队人数").inputValue(), String(seats));
      await money("solo", seats * rate);
      await money("team", 360 + seats * 38);
    };
    const settle = () =>
      page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
    const fits = async () => {
      const overflow = await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(
            'main,nav,footer,[data-testid="iui-surface"],[data-testid^="scene-"]',
          ),
        ]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => [el.dataset.testid ?? el.tagName, el.scrollWidth, el.clientWidth]),
      );
      assert.deepEqual(overflow, [], stage + " horizontal overflow: " + JSON.stringify(overflow));
    };
    const check = async (name, detail) => {
      await settle();
      await fits();
      const shot = dir + "/" + variant + "-" + name + ".png";
      await page.screenshot({ path: shot, animations: "disabled", fullPage: true });
      checks.push({ name, variant, width, dark, detail, shot, fits: true });
      console.log(variant, name);
    };
    const payload = async (surfaceId, expectedVersion, values) => {
      await click("查看发送原文");
      const raw = await card.getByText("以下 JSON 只作数据").innerText();
      const { requestId, ...actual } = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
      assert.match(requestId, /^[a-z0-9-]+$/i);
      const title = await card.getByRole("heading").first().innerText();
      assert.deepEqual(actual, { surfaceId, expectedVersion, index: 0, kind: "scene", title, values });
      await fits();
      await click("收起原文");
    };

    await page.goto(pathToFileURL(html).href);
    await scene("fees").waitFor();
    if (dark) await click("深色");
    await button(dark ? "浅色" : "深色").waitFor();
    assert.equal(await page.getByRole("link", { name: /组件图鉴/ }).getAttribute("href"), "gallery.html");
    await fees(16);
    assert.match(await text("threshold"), /从13人起/);
    assert.match(await text("advice"), /1440元/);
    await check("subscription", "16 人，月费 1088 与 968，年差额 1440");

    stage = variant + "/chart";
    await click("查看 12 人");
    await fees(12);
    await scene("equal").waitFor();
    assert.equal(await scene("advice").count(), 0);
    await check("equal", "点选折线 12 人后滑块同步，两项均为 816");
    await click("增加 团队人数");
    await fees(13);
    assert.match(await text("advice"), /团队套餐.*360元/);
    assert.match(await text("fees"), /^13人按人付费团队套餐/);
    assert.equal(await button("查看 13 人").getAttribute("aria-pressed"), "true");
    assert.equal(await button("查看 12 人").getAttribute("aria-pressed"), "false");
    await check("adjusted", "13 人，月费 884 与 854，图表与推荐同步变化");
    await click("调整定价");
    assert.equal(await button("调整定价").getAttribute("aria-expanded"), "true");
    await click("增加 按人单价");
    await fees(13, 69);
    assert.match(await text("threshold"), /从12人起/);
    await click("重置");
    await fees(16);
    assert.match(await text("threshold"), /从13人起/);
    assert.ok(await button("重置").isDisabled());

    stage = variant + "/travel";
    await click("旅行预算");
    await money("total", 2160);
    await money("each", 1080);
    await click("多住一晚");
    assert.equal(await range("住宿晚数").inputValue(), "4");
    await money("total", 2880);
    await click("增加 同行人数");
    await money("total", 5760);
    await page.getByRole("switch", { name: "包含机场接送" }).click();
    assert.equal(
      await page.getByRole("switch", { name: "包含机场接送" }).getAttribute("aria-checked"),
      "true",
    );
    await money("total", 6210);
    await money("each", 2070);
    await click("套房");
    await money("total", 9730);
    await money("each", 3243);
    await click("改选标准房");
    assert.equal(await button("标准").getAttribute("aria-pressed"), "true");
    await money("total", 4130);
    await money("each", 1377);
    assert.match(await text("advice"), /2间房.*460元/);
    await check("travel", "4 晚、3 人、2 间标准房含接送，总价 4130，人均 1377");
    await click("预览选择");
    await payload("holiday", 1, { 住宿晚数: 4, 同行人数: 3, 房型: "标准", 包含机场接送: true });
    await click("返回修改");

    stage = variant + "/patch";
    await click("分段生成");
    await range("团队人数").press("ArrowRight");
    await click("调整定价");
    await click("增加 按人单价");
    await fees(17, 69);
    await click("调整定价");
    assert.equal(await scene("fees").count(), 0);
    assert.equal(await button("预览选择").count(), 0);
    await check("partial", "首批内容可编辑，未完成前不能提交");
    await click("补上图表");
    await scene("fees").waitFor();
    await fees(17, 69);
    assert.match(await text("fees"), /^17人按人付费团队套餐/);
    assert.equal(await button("查看 17 人").getAttribute("aria-pressed"), "true");
    assert.match(await text("advice"), /2004元/);
    await check("complete", "第二批保留 17 人、单价 69 元和图表联动");
    await click("预览选择");
    await payload("replay", 2, { 团队人数: 17, 按人单价: 69, 团队基础费: 360, 团队每人单价: 38 });
    await check("preview", "预览只含输入值，版本为 2");
    await click("返回修改");
    await fees(17, 69);
    await click("预览选择");
    await click("模拟确认");
    await page.getByText("模拟完成，未发送消息").waitFor();
    assert.equal(await button("模拟确认").count(), 0);
    assert.equal(await button("预览选择").count(), 0);
    await check("confirmed", "模拟回执后没有重复确认入口");
    await click("增加 团队人数");
    await fees(18, 69);
    await page.getByText("新调整仅供本地试算").waitFor();
    await click("恢复确认值");
    await fees(17, 69);
    assert.equal(await button("预览选择").count(), 0);

    stage = variant + "/editor";
    await click("重新演示");
    await fees(16);
    await click("团队订阅");
    await click("查看 12 人");
    await click("编辑界面");
    const editor = page.locator("textarea");
    const before = JSON.parse(await editor.inputValue());
    assert.ok(before.nodes.some((node) => node.id === "fees"));
    await editor.fill("{");
    await click("应用更改");
    const alert = page.getByRole("alert");
    assert.match(await alert.innerText(), /未应用修改.*JSON/);
    await fees(12);
    const emphasis = structuredClone(before);
    const position = emphasis.nodes.findIndex((node) => node.kind === "metric");
    emphasis.nodes[position].emphasis = true;
    await editor.fill(JSON.stringify(emphasis));
    await click("应用更改");
    const diagnostic = await alert.innerText();
    assert.ok(
      diagnostic.includes("nodes[" + position + "].emphasis") && diagnostic.includes("布尔表达式字符串"),
    );
    await fees(12);
    const invalid = structuredClone(custom);
    invalid.nodes.find((n) => n.id === "days").expr = "ceil(pages/unknown)";
    await editor.fill(JSON.stringify(invalid, null, 2));
    await click("应用更改");
    const feedback = await alert.innerText();
    assert.match(feedback, /nodes\[\d+\]\.expr 引用未定义/);
    assert.ok(!feedback.includes("unknown"));
    await fees(12);
    await scene("equal").waitFor();
    await check("rollback", "错误 JSON 和未定义的变量未覆盖有效界面与已选人数");
    await editor.fill(JSON.stringify(custom, null, 2));
    await click("应用更改");
    await scene("days").waitFor();
    assert.equal(await alert.count(), 0);
    assert.equal(await editor.count(), 0);
    assert.equal(await scene("fees").count(), 0);
    assert.match(await text("days"), /10天$/);
    await click("增加 每天阅读");
    assert.match(await text("days"), /7天$/);
    await check("custom", "新建阅读计划，ceil(280 / 30) 为 10 天，改为每天 40 页后为 7 天");
    await click("预览选择");
    await payload("plan", 2, { 剩余页数: 280, 每天阅读: 40 });
    await click("重新体验");
    await fees(16);
    await page.close();
  }
  assert.equal(await digest(), htmlSha256, "composition.html changed during verification");
  assert.equal(checks.length, 30);
  assert.deepEqual(errors, []);
} catch (e) {
  errors.push({ stage, message: e.message.slice(0, 1000) });
  throw e;
} finally {
  await browser?.close();
  await writeFile(
    report,
    JSON.stringify(
      { type: "Offline composition and simulated confirmations", htmlSha256, checks, errors },
      null,
      2,
    ) + "\n",
  );
}
