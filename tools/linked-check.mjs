// Exercise the actual plugin view tree in a standalone, offline React Native Web bridge.
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { chromium } from "playwright";

const html = "artifacts/linked.html",
  dir = "output/playwright/linked";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const htmlSha256 = digest(await readFile(html));
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const checks = [],
  errors = [],
  actions = [];
const compact = (s) => s.replace(/[\s,，]/g, "");
let step = "";
try {
  for (const [variant, width, dark] of [
    ["desk", 1280, false],
    ["phone", 390, true],
    ["small", 320, false],
  ]) {
    const touch = width < 500;
    const page = await browser.newPage({
      viewport: { width, height: touch ? 850 : 960 },
      locale: "zh-CN",
      hasTouch: touch,
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(5500);
    const cdp = touch ? await page.context().newCDPSession(page) : null;
    const button = (name) => page.getByRole("button", { name, exact: true });
    const id = (name) => page.getByTestId(name),
      node = (name) => id("scene-" + name);
    const text = async (name) => compact(await node(name).innerText());
    const wait = async () =>
      page.evaluate(
        () =>
          new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
    const click = async (loc) => (touch ? loc.tap() : loc.click());
    const hit = async (name) => click(button(name));
    page.on("pageerror", (e) => errors.push([step, e.message]));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push([step, m.text().slice(0, 220)]);
    });
    await page.route(/^https?:/, (r) => {
      errors.push([step, "external request"]);
      return r.abort();
    });
    const stage = (name) => {
      step = variant + "/" + name;
      console.log(step);
    };
    const shot = async (name, detail) => {
      await page.mouse.move(2, 2);
      await wait();
      const overflow = await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(
            "main, nav, footer, [data-testid^=scene-], [data-testid^=date-], [data-testid^=schedule-], [role=alert], [data-testid=chart-interval], [data-testid=iui-surface]",
          ),
        ]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.width > 0 &&
              (r.left < -1 ||
                r.right > innerWidth + 1 ||
                (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1))
            );
          })
          .map((el) => [el.dataset.testid || el.tagName, el.clientWidth, el.scrollWidth]),
      );
      assert.deepEqual(overflow, [], step + " overflow " + JSON.stringify(overflow));
      const shot = dir + "/" + variant + "-" + name + ".png";
      const bytes = await page.screenshot({ path: shot, fullPage: true, animations: "disabled" });
      assert.equal(bytes.readUInt32BE(16), width);
      checks.push({ variant, width, dark, name, detail, shot, sha256: digest(bytes), fits: true });
    };
    const drag = async (loc, coords, cancel = false) => {
      await loc.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await wait();
      const box = await loc.boundingBox();
      const [x0, x1] = coords(box),
        y = box.y + box.height * 0.46;
      const steps = 8;
      if (cdp) {
        const send = (type, x, y) =>
          cdp.send("Input.dispatchTouchEvent", {
            type,
            touchPoints: type === "touchCancel" || type === "touchEnd" ? [] : [{ x, y, id: 1 }],
          });
        await send("touchStart", x0, y);
        for (let i = 1; i <= steps; i++) await send("touchMove", x0 + ((x1 - x0) * i) / steps, y);
        await send(cancel ? "touchCancel" : "touchEnd", x1, y);
      } else {
        await page.mouse.move(x0, y);
        await page.mouse.down();
        await page.mouse.move(x1, y, { steps });
        if (cancel) await page.keyboard.press("Escape");
        await page.mouse.up();
      }
      await wait();
    };
    const payload = async (values) => {
      await hit("预览选择");
      await hit("查看发送原文");
      const raw = await page.getByText(/"surfaceId"/).textContent();
      const body = JSON.parse(raw.split("\n")[1]);
      assert.deepEqual(body.values, values);
      assert.equal(body.expectedVersion, 1);
      await hit("返回修改");
    };
    const verify = async (date, nights, total) => {
      assert.equal(await id("date-checkin-" + date).getAttribute("aria-pressed"), "true");
      assert.equal(await id("schedule-itinerary-0-start").getAttribute("aria-valuetext"), date);
      assert.ok((await text("nights")).includes(nights + "晚"));
      assert.ok((await text("total")).includes("¥" + total), await text("total"));
      assert.ok((await text("pricing")).includes(total + "元"), await text("pricing"));
    };
    stage("stay");
    await page.goto(pathToFileURL(process.cwd() + "/" + html).href);
    await node("checkin").waitFor();
    if (dark) await hit("深色");
    await wait();
    await verify("2027-03-29", 5, 3600);
    const summary = await Promise.all(["nights", "total", "each"].map((n) => node(n).boundingBox()));
    assert.equal(new Set(summary.map((b) => b.y)).size, 1);
    const left = await node("checkin").boundingBox(),
      right = await node("itinerary").boundingBox();
    assert.ok(touch ? left.y + left.height <= right.y : left.x + left.width <= right.x);
    await shot("stay", "跨月住宿，日历与甘特图共享入住日");
    stage("drag");
    const grip = id("schedule-itinerary-0-start"),
      track = id("schedule-itinerary-0-track");
    const shift = async (days, cancel = false) => {
      const w = (await track.boundingBox()).width;
      await drag(grip, (b) => [b.x + b.width / 2, b.x + b.width / 2 + (days * w) / 8], cancel);
    };
    await shift(1, true);
    await verify("2027-03-29", 5, 3600);
    await shift(1);
    await verify("2027-03-30", 4, 2880);
    await grip.press("ArrowLeft");
    await verify("2027-03-29", 5, 3600);
    await click(id("schedule-itinerary-0-start-plus"));
    await verify("2027-03-30", 4, 2880);
    await click(id("date-checkin-2027-04-01"));
    await verify("2027-04-01", 2, 1440);
    await click(id("date-checkin-prev"));
    await click(id("date-checkin-2027-03-27"));
    await verify("2027-03-27", 7, 5280);
    await hit("查看 标准房");
    await verify("2027-03-27", 7, 4160);
    await shot("changed", "更改入住日与房型，周末两晚加价，房费同步重算");
    await payload({ 入住日期: "2027-03-27", 房型: "标准房" });
    stage("preflight");
    await hit("编辑界面");
    const editor = page.locator("textarea");
    const before = await editor.inputValue();
    await hit("检查定义");
    assert.match(await page.getByRole("status").innerText(), /遍历全部 21/);
    const invalid = JSON.parse(before);
    const ix = invalid.nodes.findIndex((n) => n.id === "total");
    invalid.nodes[ix].expr = "1/(nights-2)";
    await editor.fill(JSON.stringify(invalid, null, 2));
    await hit("应用更改");
    const error = await page.getByRole("alert").innerText();
    assert.ok(error.includes("nodes[" + ix + "].expr") && error.includes("除数为零"), error);
    await verify("2027-03-27", 7, 4160);
    await shot("error", "最晚入住会导致除零，拒绝应用并保留原选择");
    await hit("取消");
    stage("brush");
    await hit("门店分析");
    await id("chart-brush").waitFor();
    const brush = async (a, b, cancel = false) =>
      drag(
        id("chart-brush"),
        (box) => [a, b].map((i) => box.x + 7 + ((i - 1) * (box.width - 14)) / 6),
        cancel,
      );
    const region = async (store, total, days) => {
      assert.equal(await text("sum"), "所选门店营收¥" + total);
      assert.equal(await text("heading"), store + "明细");
      for (let i = 1; i <= 7; i++) assert.equal(await node("day" + i).count(), days.includes(i) ? 1 : 0);
      assert.equal(await button("查看 " + store).getAttribute("aria-pressed"), "true");
    };
    const all = [1, 2, 3, 4, 5, 6, 7];
    await region("湖滨店", 13590, all);
    await brush(2, 5, true);
    await region("湖滨店", 13590, all);
    await brush(5, 2);
    await region("湖滨店", 7180, [2, 3, 4, 5]);
    await hit("查看 运河店");
    await region("运河店", 6350, [2, 3, 4, 5]);
    assert.equal(await text("day2"), "5月2日¥1520");
    assert.ok((await text("regions")).includes("6350元"));
    await shot("filter", "反向框选 2 至 5 日并切换运河店，只显示四条匹配明细");
    await payload({ 门店: "运河店", 区间端点一: 2, 区间端点二: 5 });
    stage("keyboard");
    await hit("清空区间");
    await region("运河店", 12320, all);
    await hit("点选区间");
    await button("查看 3 日").press("Enter");
    await button("查看 4 日").press("Space");
    await region("运河店", 3140, [3, 4]);
    await button("查看 西溪店").press("Enter");
    await region("西溪店", 3600, [3, 4]);
    await hit("查看 5 日");
    await region("西溪店", 2410, [5]);
    await hit("清空区间");
    await hit("编辑界面");
    await hit("检查定义");
    assert.match(await page.getByRole("status").innerText(), /已抽检/);
    await hit("取消");
    actions.push({
      variant,
      touch,
      drag: true,
      cancel: true,
      crossMonth: true,
      keyboard: true,
      preview: true,
      preflight: true,
      range: true,
      filter: true,
    });
    await page.close();
  }
  assert.deepEqual(errors, []);
  assert.equal(digest(await readFile(html)), htmlSha256);
  await writeFile(
    "artifacts/linked-browser.json",
    JSON.stringify({ type: "offline linked UI", htmlSha256, actions, checks, errors }, null, 2) + "\n",
  );
} finally {
  await browser.close();
}
