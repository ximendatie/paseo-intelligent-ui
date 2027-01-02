import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { readFile, mkdir, cp } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

const artifacts = fileURLToPath(new URL("../artifacts/", import.meta.url));
const sha = (value) => createHash("sha256").update(value).digest("hex");
const desktop = { width: 1380, height: 920 };
const mobile = { width: 390, height: 900 };
const login = "短信验证码登录",
  orders = "登录后返回订单页";

export async function launch({
  origin,
  password,
  distDir,
  webVersion,
  prefix,
  migrationChecks,
  home,
  widgets = false,
  compose = false,
  linked = false,
  reload = false,
  coexist = false,
}) {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--host-resolver-rules=" +
        (reload ? "MAP localhost 127.0.0.1, " : "") +
        "MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      "--disable-background-networking",
    ],
  });
  let page, task, webAsset;
  const probe = reload ? (await import("./reload-probe.mjs")).probe(origin) : undefined;
  const checks = [];
  const comparison = {};
  const comparisonRow = async (key, expected) => {
    const row = task.getByTestId("compare-" + key);
    await row.waitFor();
    const line = (await row.textContent()).replace(/\s/g, "");
    assert.equal(line, expected);
    return line;
  };
  const pageErrors = [],
    screenshots = [];
  const consoleErrors = [];
  const button = (name) => task.getByRole("button", { name, exact: true });
  const check = (name) => task.getByRole("checkbox", { name, exact: true });
  async function shot(name, panel = true) {
    await page.mouse.move(550, 4);
    if (panel) {
      await task.scrollIntoViewIfNeeded();
      const box = await task.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= page.viewportSize().width);
    }
    const file = prefix + name + ".png";
    await page.screenshot({ path: join(home, file), animations: "disabled" });
    screenshots.push({ file, ...page.viewportSize() });
  }
  // New browser contexts do not share cookies, local storage or the plugin's in-memory drafts.
  async function connect(colorScheme, plain = false, rawHistory = false) {
    const context = await browser.newContext({
      viewport: desktop,
      locale: "zh-CN",
      colorScheme,
      serviceWorkers: "block",
    });
    context.setDefaultTimeout(10000);
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
    const ws = origin.replace("http:", "ws:");
    await context.routeWebSocket(
      (url) => url.origin !== ws && !probe?.allowsAlias(url),
      (route) => route.close(),
    );
    page = await context.newPage();
    if (probe) await probe.observe(page);
    page.on("pageerror", (error) => pageErrors.push(error.message));
    if (coexist || compose)
      page.on("console", (message) => {
        if (message.type() === "error")
          consoleErrors.push(message.text().slice(0, 200).replaceAll(password, "***"));
      });
    task = page.getByTestId(widgets || compose ? "iui-surface" : "iui-task");
    const script = page.waitForResponse(/\/_expo\/static\/js\/web\/index-[a-f0-9]+\.js$/);
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    const response = await script;
    const path = new URL(response.url()).pathname;
    const digest = sha(await response.body());
    assert.equal(digest, sha(await readFile(join(distDir, path))));
    webAsset = { path, sha256: digest, matchesLocalFile: true };
    await page.getByText("v" + webVersion, { exact: true }).waitFor();
    await page.getByText("直接连接", { exact: true }).click();
    const dialog = page.getByRole("dialog");
    const target = new URL(origin);
    await dialog.getByRole("textbox", { name: "主机" }).fill(target.hostname);
    await dialog.getByRole("textbox", { name: "端口" }).fill(target.port);
    await dialog.getByRole("textbox", { name: "密码" }).fill(password);
    await dialog.getByRole("button", { name: "连接", exact: true }).click();
    if (coexist) {
      const pending = new Set(["genui", "a2ui-for-paseo", "better-paseo", "muzhi-intelligent-ui"]);
      while (pending.size) {
        const pattern = new RegExp("[(](" + [...pending].join("|") + ")[)]");
        const approval = dialog.filter({ hasText: pattern }).first();
        const name = (await approval.innerText()).match(pattern)[1];
        await approval.getByRole("button", { name: "允许", exact: true }).click();
        pending.delete(name);
      }
    } else {
      await dialog
        .filter({ hasText: "Paseo Intelligent UI (muzhi-intelligent-ui)" })
        .getByRole("button", { name: "允许", exact: true })
        .click();
    }
    if (plain) {
      await page.getByRole("button", { name: /^plain(, 待查看)?$/ }).click();
      await page.mouse.move(900, 600);
      await page.getByText("Local fixture", { exact: true }).waitFor();
      assert.equal(await task.count(), 0);
      // Wait for the workspace hover card to leave the reply fully visible.
      await page.getByText("Local fixture", { exact: true }).click({ trial: true });
      await page.getByText(/iui-host-.*\/plain$/).waitFor({ state: "hidden" });
      assert.equal(await page.getByTestId("iui-shortcut").count(), 0);
      if (rawHistory) {
        await page
          .getByText(/Card\s*\(/)
          .last()
          .waitFor();
        assert.equal(await page.getByTestId("iui-legacy").count(), 0);
        await shot("raw", false);
        await page.setViewportSize(mobile);
        await page.getByText("执行操作前请再次确认。", { exact: true }).first().click({ trial: true });
        await shot("raw-390", false);
        checks.push("compatibility off shows the original Markdown code");
        await context.close();
        return;
      }
      await shot("plain", false);
      if (migrationChecks) {
        const { exerciseModes } = await import("./migration.mjs");
        try {
          await exerciseModes({
            page,
            shot,
            checks,
            desktop,
            mobile,
            verifyMode: migrationChecks.verifyMode,
          });
        } catch (error) {
          await page.screenshot({ path: join(artifacts, "migration-diagnostic.png") });
          console.error((await page.locator("body").innerText()).slice(-640));
          throw error;
        }
      }
      if (coexist) {
        await page.setViewportSize({ width: 2100, height: 920 });
        await page.getByTestId("plugin-sidebar-better-paseo-tasks").click();
        for (const title of ["商城回归 · 模拟 Agent", "Plain fixture"]) {
          await page
            .getByText(title, { exact: true })
            .filter({ visible: true })
            .first()
            .scrollIntoViewIfNeeded();
        }
        await shot("tasks", false);
        await page.setViewportSize(desktop);
      }
    }
    await page.getByRole("button", { name: /^iui-lab(, 待查看)?$/ }).click();
    await page.mouse.move(900, 600);
    await task.waitFor();
    await page.getByTestId("iui-shortcut").waitFor({ state: "hidden" });
    const option = page.getByRole("checkbox", { name: "保留历史选项" });
    if (coexist && plain) {
      await page.setViewportSize({ ...desktop, height: 1220 });
      await page.getByText("验证旧交互", { exact: true }).click();
      await page.getByText("旧交互已响应", { exact: true }).waitFor();
      await page.getByText("A2UI 旧表单", { exact: true }).waitFor();
      // The pinned A2UI client renders its checkmark icon only when checked.
      assert.equal(await option.locator("svg").count(), 0);
      await option.click();
      await option.locator("svg").waitFor();
      await page.getByText("Draft saved", { exact: true }).waitFor();
      await page.getByText(/iui-host-.*\/iui-lab$/).waitFor({ state: "hidden" });
      await page.getByText("旧交互已响应", { exact: true }).scrollIntoViewIfNeeded();
      await shot("legacy", false);
      await page.setViewportSize(desktop);
    } else if (coexist) {
      await option.locator("svg").waitFor();
    }
  }
  const node = (name) => task.getByTestId("scene-" + name);
  async function expectValue(name, number) {
    await node(name)
      .filter({ hasText: new RegExp("(^|[^0-9])" + number + "([^0-9]|$)") })
      .waitFor();
  }
  async function expectPrices() {
    await node("bars").waitFor();
    await expectValue("seats", 13);
    await expectValue("a", 884);
    await expectValue("b", 854);
    assert.equal(await task.count(), 1);
    // A native-web onLayout callback follows the host's sidebar collapse on resize.
    // Require stable in-bounds frames, then check the measured chart itself.
    await node("bars").evaluate(async (el) => {
      let pass = 0,
        last = -1;
      for (let frame = 0; frame < 70; frame++) {
        await new Promise(requestAnimationFrame);
        const { width, left, right } = el.getBoundingClientRect();
        pass = width === last && left >= 0 && right <= window.innerWidth + 1 ? pass + 1 : 0;
        if (pass >= 3) return;
        last = width;
      }
      throw Error(
        "Chart did not settle inside " +
          window.innerWidth +
          "px " +
          JSON.stringify(el.getBoundingClientRect()),
      );
    });
    const chart = await node("bars").boundingBox();
    assert.ok(chart && chart.width > 0 && chart.height > 0, "Bar chart is not visible");
    assert.ok(chart.x >= 0 && chart.x + chart.width <= page.viewportSize().width + 1);
  }
  async function expectStay({ date, nights, total }) {
    const day = task.getByTestId("date-checkin-" + date);
    await day.waitFor();
    assert.equal(await day.getAttribute("aria-pressed"), "true");
    await expectValue("nights", nights);
    assert.match((await node("nights").innerText()).replace(/\s/g, ""), new RegExp(nights + "晚"));
    const amount = (await node("total").innerText()).replace(/[\s,，]/g, "");
    assert.ok(amount.includes(String(total)), "Expected stay total " + total + ", got " + amount);
    assert.equal(await task.count(), 1);
  }
  return {
    async linkedStart(initial) {
      await connect("light", true);
      await expectStay(initial);
      await page.getByText(/iui-host-.*\/iui-lab$/).waitFor({ state: "hidden" });
      await page.evaluate(() => document.fonts.ready);
      await task.evaluate((el) => el.scrollIntoView({ block: "start" }));
      await shot("initial", false);
      checks.push("plain reply", "linked stay at initial date");
    },
    async linkedPreview(initial, edited) {
      await expectStay(initial);
      await task.getByTestId("date-checkin-" + edited.date).click();
      await expectStay(edited);
      await task.evaluate((el) => el.scrollIntoView({ block: "start" }));
      await shot("edited", false);
      checks.push(
        "rejected patch preserved initial date and amount",
        "calendar selection updated nights and total",
      );
      await page.setViewportSize(mobile);
      await button("预览选择").waitFor();
      await expectStay(edited);
      await task.evaluate(async (el) => {
        el.scrollIntoView({ block: "start" });
        for (let ticks = 0, stable = 0; ticks < 90; ticks++) {
          await new Promise(requestAnimationFrame);
          const { left, right } = el.getBoundingClientRect();
          stable =
            left >= -1 && right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1 ? stable + 1 : 0;
          if (stable >= 4) return;
        }
        throw Error("Stay did not fit the narrow viewport");
      });
      await shot("mobile", false);
      await button("预览选择").click();
      await button("查看发送原文").click();
      const raw = await task.getByText(/"surfaceId"/).textContent();
      const preview = JSON.parse(raw.split("\n")[1]);
      await button("收起原文").click();
      await button("确认发送").scrollIntoViewIfNeeded();
      await shot("preview", false);
      checks.push("390px preview of current inputs only");
      return preview;
    },
    async composeStart() {
      await connect("light", true);
      await expectValue("seats", 10);
      await expectValue("a", 680);
      assert.equal(await node("bars").count(), 0);
      await page.getByText(/iui-host-.*\/iui-lab$/).waitFor({ state: "hidden" });
      await shot("initial");
      await button("保留对比").click();
      for (const count of [11, 12, 13]) {
        await button("增加 团队人数").click();
        await expectValue("seats", count);
      }
      await expectValue("a", 884);
      comparison.first = await comparisonRow("a", "按人付费680元884元+204元");
      await shot("edited");
      checks.push("plain reply", "incomplete v1 at 10 people and 680 yuan", "local edit to 13 and 884");
    },
    async composePreview() {
      await expectPrices();
      comparison.patched = await comparisonRow("b", "团队套餐740元854元+114元");
      await page.evaluate(() => document.fonts.ready);
      await shot("patched");
      await page.setViewportSize(mobile);
      await button("预览选择").waitFor();
      await expectPrices();
      await button("交换方案").click();
      await expectValue("seats", 10);
      await expectValue("a", 680);
      comparison.reverse = await comparisonRow("b", "团队套餐854元740元−114元");
      await button("交换方案").click();
      await expectPrices();
      comparison.restored = await comparisonRow("b", comparison.patched);
      await shot("mobile");
      await button("预览选择").click();
      await button("确认发送").waitFor();
      assert.equal(await task.getByTestId("iui-comparison").count(), 0);
      await button("确认发送").scrollIntoViewIfNeeded();
      await shot("preview", false);
      checks.push("v2 retained 13 people", "884 and 854 with bar chart", "390px preview without sending");
    },
    async composeConfirm() {
      await button("确认发送").click();
      const sent = task.getByText("本版已发回原会话", { exact: true });
      await sent.waitFor();
      await sent.scrollIntoViewIfNeeded();
      await shot("sent", false);
      assert.equal(await task.count(), 1);
      assert.deepEqual(pageErrors, []);
      assert.deepEqual(consoleErrors, []);
      checks.push("confirm once and observe delivery to original mock session");
      if (probe) {
        await probe.exercise({ page, task, expectPrices, shot });
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(consoleErrors, []);
        checks.push("same-page reload, blocked alias control, desktop and phone confirmation restored");
      }
    },
    async inspect(kind, first) {
      if (first) await connect("light", true);
      const current = task.getByTestId("iui-" + kind);
      await current.waitFor();
      await current.scrollIntoViewIfNeeded();
      if (
        ["card", "list", "table", "comparison", "flow", "snippet", "file"].includes(kind) ||
        kind === "line" ||
        kind === "gantt" ||
        kind === "article" ||
        kind === "calendar" ||
        kind === "route"
      ) {
        await page.mouse.move(0, 0);
        await page.evaluate(() => document.fonts.ready);
        await shot(kind);
      }
      if (kind === "app") {
        await button("运行应用").click();
        const inside = task.frameLocator("iframe").getByRole("button", { name: "0", exact: true });
        await inside.click();
        await task.frameLocator("iframe").getByRole("button", { name: "1", exact: true }).waitFor();
      }
      if (kind === "slider") {
        await page.setViewportSize(mobile);
        await button("增加 成员人数").click();
        await button("预览选择").click();
        await button("确认发送").waitFor();
        await shot("answer");
        await button("确认发送").click();
        await task.getByText("本版已发回原会话", { exact: true }).waitFor();
      }
      assert.equal(await task.count(), 1);
      assert.deepEqual(pageErrors, []);
      checks.push(kind);
    },
    close: () => browser.close(),
    async open() {
      if (migrationChecks) {
        await migrationChecks.setLegacy(false);
        await connect("light", true, true);
        await migrationChecks.setLegacy(true);
        await migrationChecks.verifyMode("smart");
      }
      await connect("light", true);
      assert.ok(await button("请求重跑已选 0 项").isDisabled());
      assert.equal(await task.getByRole("checkbox").count(), 3);
      await button("详情 " + login).click();
      await task.getByText(/expected:/).waitFor();
      await button("详情 " + login).click();
    },
    async select() {
      await button("登录").click();
      assert.equal(await task.getByRole("checkbox").count(), 2);
      await check(login).click();
      await check(orders).click();
      await button("全部").click();
      await task.getByText(/已保存/).waitFor();
      await shot("desktop");
      assert.ok(await check(login).isChecked());
      assert.ok(await check(orders).isChecked());
      await button("请求重跑已选 2 项").click();
      await button("查看发送原文").click();
      await task.getByText(/"selected"/).waitFor();
      await button("返回修改").click();
      await page.setViewportSize(mobile);
      await button("请求重跑已选 2 项").waitFor();
      await button("购物车").click();
      await task.getByText(/筛选外 2 项/).waitFor();
      await button("全部").click();
      await shot("mobile");
      await page.context().close();
      await connect("dark");
      await button("请求重跑已选 2 项").waitFor();
      assert.ok(await check(login).isChecked());
      assert.ok(await check(orders).isChecked());
      await page.setViewportSize(mobile);
      await button("请求重跑已选 2 项").waitFor();
      await shot("dark");
      console.log("Second browser context restored both selections.");
    },
    async confirm() {
      await button("请求重跑已选 2 项").click();
      await button("查看发送原文").click();
      const preview = await task.getByText(/"selected"/).innerText();
      assert.ok(preview.includes("login.a") && preview.includes("login.b") && !preview.includes("cart.c"));
      await button("收起原文").click();
      await button("返回修改").click();
      await button("请求重跑已选 2 项").click();
      await button("确认发送").waitFor();
      await shot("confirm");
      await button("确认发送").click();
    },
    async result() {
      await task.getByText(/本轮 2 项/).waitFor();
      await task.getByText("未重跑").waitFor();
      await shot("result");
      await page.setViewportSize(desktop);
      await button("详情 " + orders).click();
      await task.getByText(/rerun.tap/).waitFor();
      await shot("evidence");
      assert.deepEqual(pageErrors, []);
      if (coexist) assert.deepEqual(consoleErrors, []);
    },
    async evidence() {
      await mkdir(artifacts, { recursive: true });
      for (const { file } of screenshots) await cp(join(home, file), join(artifacts, file));
      return {
        webAsset,
        ...(compose && !linked ? { comparison } : {}),
        ...(probe ? { reload: probe.report } : {}),
        browser: browser.version(),
        screenshots,
        pageErrors,
        ...(coexist || compose ? { consoleErrors } : {}),
        actions:
          widgets || compose
            ? checks
            : [
                "plain reply",
                ...checks,
                ...(coexist
                  ? [
                      "approve four plugin clients",
                      "view both mock sessions in Better Paseo Tasks",
                      "click GenUI Set and observe changed text",
                      "check A2UI option beside Intelligent UI and verify draft saved",
                      "restore A2UI checkmark in a fresh browser context",
                    ]
                  : []),
                "empty disabled",
                "expand assertion",
                "filter login",
                "check two",
                "restore all",
                "preview and cancel",
                "filter cart",
                "restore draft in a fresh browser context",
                "open and collapse exact message",
                "cancel and confirm at 390px",
                "live results",
                "reveal TAP source path",
              ],
      };
    },
  };
}
