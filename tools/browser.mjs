import assert from "node:assert/strict";
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({
  headless: true,
  ...(existsSync(chrome) ? { executablePath: chrome } : {}),
});
const folder = "output/playwright";
await mkdir(folder, { recursive: true });
const page = await browser.newPage({ viewport: { width: 1056, height: 840 }, deviceScaleFactor: 1 });
const errors = [];
const records = [];
page.on("pageerror", (err) => errors.push(err.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.setDefaultTimeout(5000);
await page.route(/^https?:/, (r) => r.abort());
const button = (name) => page.getByRole("button", { name, exact: true });
const pick = (name) => page.getByRole("checkbox", { name, exact: true });
const click = (name) => button(name).click();
const wait = (text) => page.getByText(text, { exact: false }).first().waitFor();
const shot = async (name) => {
  await page.waitForTimeout(160);
  const width = await page.evaluate(() => [innerWidth, document.body.scrollWidth]);
  assert.equal(width[0], width[1], "Horizontal overflow: " + name);
  await page.screenshot({ path: folder + "/" + name + ".png", fullPage: true });
  records.push({ name, width: width[0], horizontalOverflow: false });
};
const first = "短信验证码登录",
  second = "登录后返回订单页";
try {
  await page.goto(pathToFileURL(resolve("artifacts/preview.html")).href);
  await wait("商城回归测试");
  assert.ok(await button("请求重跑已选 0 项").isDisabled());
  await shot("desktop");
  assert.ok((await button("请求重跑已选 0 项").boundingBox()).width < 340);
  await click("详情 " + first);
  await wait("expected:");
  await click("详情 " + first);
  await click("登录");
  assert.equal(await page.getByRole("checkbox").count(), 2);
  await pick(first).click();
  await pick(second).click();
  await click("购物车");
  await wait("筛选外 2 项");
  await click("全部");
  await wait("已保存");
  await shot("desktop-selected");
  await click("请求重跑已选 2 项");
  await click("查看发送原文");
  const preview = page.getByText(/请仅重跑以下用例/);
  const ids = JSON.parse((await preview.innerText()).split("\n")[1]).selected;
  assert.deepEqual(ids, ["login.a", "login.b"]);
  await shot("desktop-review");
  await click("收起原文");
  await click("返回修改");
  await pick(first).click();
  await button("请求重跑已选 1 项").waitFor();
  await pick(first).click();
  await click("请求重跑已选 2 项");
  await button("确认发送").dblclick();
  await wait("已发送，等待执行回执");
  await wait("执行中");
  await wait("本轮 2 项");
  await wait("未重跑");
  await wait("v4");
  assert.ok(await pick(first).isDisabled());
  await click("详情 " + first);
  await wait("rerun.tap");
  await shot("desktop-result");
  records.push({
    flow: "desktop",
    ids,
    unselected: "cart.c",
    checks: [
      "empty disabled",
      "filter",
      "log",
      "cancel",
      "edit",
      "double click",
      "sent",
      "running",
      "result v4",
      "evidence",
    ],
  });
  await click("重置");
  await page.setViewportSize({ width: 375, height: 812 });
  await click("深色");
  await shot("narrow");
  await click("登录");
  await pick(first).click();
  await pick(second).click();
  await wait("已保存");
  await shot("narrow-selected");
  await click("请求重跑已选 2 项");
  await shot("narrow-review");
  await click("确认发送");
  await wait("已发送，等待执行回执");
  await wait("执行中");
  await wait("本轮 2 项");
  await wait("未重跑");
  await shot("narrow-result");
  await click("重置");
  await click("浅色");
  await pick(first).click();
  await click("请求重跑已选 1 项");
  await click("新版本");
  await wait("任务已更新");
  assert.equal(await button("确认发送").count(), 0);
  await shot("version-conflict");
  await click("保留仍失败的选择");
  await button("请求重跑已选 0 项").waitFor();
  await click("重置");
  await pick(first).click();
  await wait("已保存");
  await click("异端改选");
  await wait("其他设备已修改草稿");
  await click("使用最新记录");
  assert.equal(await pick(second).getAttribute("aria-checked"), "true");
  await click("重置");
  await click("断开连接");
  await pick(first).click();
  await wait("草稿在本机");
  assert.ok(await button("请求重跑已选 1 项").isDisabled());
  await click("重新连接");
  await click("超时");
  await click("请求重跑已选 1 项");
  await click("确认发送");
  await wait("送达待核实");
  await click("↻ 刷新");
  assert.equal(await button("确认发送").count(), 0);
  await click("确认未执行");
  await wait("可重新选择并发送");
  await click("失败");
  await click("请求重跑已选 1 项");
  await click("确认发送");
  await wait("演示环境无法读取测试文件");
  await button("请求重跑已选 1 项").waitFor();
  await shot("narrow-error");
  await click("重置");
  await page.setViewportSize({ width: 320, height: 690 });
  await click("大字号");
  await pick(second).click();
  await click("详情 " + second);
  await shot("large-text");
  records.push({
    flow: "mobile",
    ids,
    checks: [
      "filter",
      "confirmation",
      "sent",
      "running",
      "result",
      "conflict v1 to v3",
      "draft conflict",
      "offline",
      "reconnect",
      "timeout",
      "explicit recovery",
      "error retry",
      "large type",
    ],
  });
  assert.deepEqual(errors, []);
  await writeFile(
    "artifacts/browser.json",
    JSON.stringify(
      { environment: "Chromium, React Native Web preview, simulated receipts", records, errors },
      null,
      2,
    ) + "\n",
  );
  console.log("Desktop and mobile preview flows passed");
} catch (err) {
  console.error(errors, await page.locator("body").ariaSnapshot());
  throw err;
} finally {
  await browser.close();
}
