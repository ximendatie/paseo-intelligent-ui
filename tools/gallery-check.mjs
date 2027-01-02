import { createHash } from "node:crypto";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const dir = "output/playwright/gallery";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--disable-background-networking"],
});
const reading = {
  card: ["查看详情", "从书店东门进入"],
  list: ["场地预订", "含投影和 4 张长桌"],
  table: ["按订单量排序", "西山店"],
  comparison: ["仅看差异", "3 个方案 · 5 项"],
  flow: ["核对库存", "可售库存"],
  snippet: ["展开全部 10 行", "return available"],
  file: ["查看文件路径", "src/workshops/registration/capacity.ts"],
};
const actions = {
  ...Object.fromEntries(Object.entries(reading).map(([kind, [label]]) => [kind, [label]])),
  gantt: ["推迟一天"],
  calendar: ["2027-01-12"],
  board: ["移动 离线草稿恢复", "移至 进行中"],
  timeline: ["标为完成"],
  line: ["查看 6 月"],
  bar: ["堆叠", "查看 门店"],
  pie: ["选择 交通"],
  gauge: ["增加 调整目标"],
  slider: ["增加 成员人数"],
  calculator: ["7", "×", "8", "="],
  simulation: ["增加 年增长率"],
  form: ["常用设备", "iPhone"],
  decision: ["提高 数据控制 权重"],
  article: ["阅读全文"],
  carousel: ["下一张"],
  compare: ["并排"],
  map: ["放大地图"],
  route: ["定位 京都"],
  diff: [],
  tree: ["src/index.ts"],
  logs: ["错误", "缺少应用入口"],
  app: ["运行应用"],
};
const url = pathToFileURL(resolve("artifacts/gallery.html")).href;
const errors = [],
  checks = [],
  combinations = [];
try {
  const page = await browser.newPage({
    reducedMotion: "reduce",
    locale: "zh-CN",
    viewport: { width: 1280, height: 920 },
  });
  page.setDefaultTimeout(4100);
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 190));
  });
  await page.route(/^https?:/, (r) => r.abort());
  const button = (name) => page.getByRole("button", { name, exact: true });
  const shot = (element, name) =>
    element.screenshot({
      path: dir + "/" + name + ".png",
      animations: "disabled",
      style: ".gallery-bar { visibility: hidden !important }",
    });
  const ensureFits = async (stage) => {
    const problem = await page.evaluate(() => [
      document.body.scrollWidth - innerWidth,
      ...Array.from(document.querySelectorAll('[data-testid="iui-surface"]')).map(
        (el) => el.scrollWidth - el.clientWidth,
      ),
    ]);
    assert.ok(Math.max(...problem) <= 1, stage + ": " + problem);
  };
  for (const [variant, width, dark] of [
    ["desk", 1280, false],
    ["phone", 390, true],
    ["small", 320, false],
  ]) {
    await page.setViewportSize({ width, height: width > 400 ? 950 : 860 });
    await page.goto(url);
    if (dark) await button("深色").click();
    const kinds = await page
      .locator("nav button[data-kind]")
      .evaluateAll((nodes) => nodes.map((n) => n.dataset.kind));
    assert.deepEqual(kinds, Object.keys(actions));
    for (const kind of kinds) {
      console.log(variant, kind);
      if (width < 850) await button("组件目录").click();
      await page.locator('nav [data-kind="' + kind + '"]').click();
      const card = page.getByTestId("iui-surface");
      await page.getByTestId("iui-" + kind).waitFor();
      if (kind === "app") await button("运行应用").click();
      if (kind === "app") await page.frameLocator("iframe").getByText("夜潮").waitFor();
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      await ensureFits(kind);
      if (kind === "line" || kind === "bar") {
        const hit = button(kind === "line" ? "查看 6 月" : "查看 搜索");
        await hit.hover();
        assert.equal(await hit.evaluate((n) => getComputedStyle(n).backgroundColor), "rgba(0, 0, 0, 0)");
      }
      await shot(card, variant + "-" + kind);
      if (kind === "gantt" || kind === "article")
        await page.screenshot({
          path: dir + "/" + variant + "-gallery-" + kind + ".png",
          fullPage: true,
        });
      if (kind === "app") {
        const frame = page.frameLocator("iframe");
        await frame.getByRole("button", { name: "换色" }).click();
        await frame.getByText("霞光").waitFor();
        await frame.getByRole("slider").press("ArrowRight");
        assert.equal(await frame.locator("output").innerText(), "49");
        await button("关闭应用").click();
        assert.equal(await page.locator("iframe").count(), 0);
      } else if (reading[kind]) {
        const [label, expected] = reading[kind];
        const before = await card.innerText();
        await button(label).click();
        await ensureFits(kind + " changed");
        const changed = await card.innerText();
        assert.notEqual(before, changed, kind);
        assert.ok(changed.includes(expected), kind);
        if (kind === "table") {
          assert.ok(changed.indexOf("西山店") < changed.indexOf("书院店"));
          await button(label).click();
          const reversed = await card.innerText();
          assert.ok(reversed.indexOf("城南店") < reversed.indexOf("湖滨店"));
        }
        assert.equal(await button("预览选择").count(), 0);
        assert.equal(await button("确认发送").count(), 0);
      } else {
        if (kind === "diff") await page.getByRole("checkbox").first().click();
        for (const label of actions[kind]) await button(label).click();
        const review = button("预览选择");
        await review.waitFor();
        await ensureFits(kind + " changed");
        if (kind === "form") {
          assert.ok(await review.isDisabled());
          await page.getByRole("textbox", { name: "称呼", exact: true }).fill("小叶");
          await page.getByRole("textbox", { name: "方便参加的日期", exact: true }).fill("2027-01-12");
          await button("对现有体验的满意度 4 星").click();
        }
        {
          assert.ok(await review.isEnabled(), kind);
          await review.click();
          await button("查看发送原文").click();
          await ensureFits(kind + " preview");
          await button("返回修改").click();
          {
            await review.click();
            await button("模拟确认").click();
            await page.getByText("模拟完成，未发送消息").waitFor();
          }
        }
      }
      checks.push({
        kind,
        width,
        dark,
        action:
          kind === "app" ? "run and adjust" : kind === "diff" ? "select line" : actions[kind].join(" / "),
        fits: true,
        shot: dir + "/" + variant + "-" + kind + ".png",
      });
    }
    if (width < 850) await button("组件目录").click();
    await button("旅行组合示例").click();
    const card = page.getByTestId("iui-surface");
    await button("定位 京都").click();
    await card.getByRole("button", { name: "饼图", exact: true }).click();
    await button("选择 交通").click();
    await card.getByRole("button", { name: "路线", exact: true }).click();
    await button("预览选择").click();
    assert.ok((await card.innerText()).includes("当前站点"));
    await button("返回修改").click();
    await ensureFits("trip");
    await shot(card, variant + "-trip");
    await card.getByRole("button", { name: "饼图", exact: true }).click();
    await button("预览选择").click();
    assert.ok(!(await card.innerText()).includes("当前站点"));
    await button("模拟确认").click();
    await page.getByText("模拟完成，未发送消息").waitFor();
    combinations.push(width);
  }
  for (const width of [528, 534, 540, 528]) {
    await page.setViewportSize({ width, height: 900 });
    const pads = await page.getByTestId("iui-surface").evaluate(async (el) => {
      const widths = [];
      for (let i = 0; i < 10; i++) {
        await new Promise(requestAnimationFrame);
        widths.push(getComputedStyle(el).paddingLeft);
      }
      return widths.slice(-6);
    });
    assert.equal(new Set(pads).size, 1);
    await ensureFits("breakpoint");
  }
  const sha256 = createHash("sha256")
    .update(await readFile("artifacts/gallery.html"))
    .digest("hex");
  assert.deepEqual(errors, []);
  await writeFile(
    "artifacts/gallery-check.json",
    JSON.stringify(
      { type: "Offline rendering and simulated submissions", sha256, checks, combinations, errors },
      null,
      2,
    ),
  );
  console.log(checks.length, "browser checks passed");
} finally {
  await browser.close();
}
