import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const artifacts = fileURLToPath(new URL("../artifacts/", import.meta.url));
const desktop = { width: 1380, height: 920 };
const mobile = { width: 390, height: 900 };
const selection = ["login.a", "login.b"];
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

export async function launchLiveUI({
  origin,
  password,
  distDir,
  webVersion,
  home,
  widgets = false,
  compose = false,
  linked = false,
}) {
  const target = new URL(origin);
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/, "Only an isolated loopback host is allowed");
  assert.equal(target.origin, origin);
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--disable-background-networking"],
  });
  const actions = [],
    screenshots = [],
    pageErrors = [];
  let page, task, chat, webAsset, preview, order, initial, final;

  const button = (name) => task.getByRole("button", { name, exact: true });
  const checks = () => task.getByRole("checkbox");
  const detail = (n) => task.getByRole("button", { name: /^详情 / }).nth(n);

  async function connect() {
    const context = await browser.newContext({
      viewport: desktop,
      locale: "zh-CN",
      colorScheme: "light",
      serviceWorkers: "block",
    });
    context.setDefaultTimeout(45000);
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
    await context.routeWebSocket(
      (url) => url.origin !== "ws://" + target.host,
      (route) => route.close(),
    );
    page = await context.newPage();
    // Error messages may contain URLs or session data. Record only the error class.
    page.on("pageerror", (error) => pageErrors.push(error.name));
    task = page.getByTestId(widgets || compose ? "iui-surface" : "iui-task");
    chat = page.getByTestId("agent-chat-scroll");
    const [response] = await Promise.all([
      page.waitForResponse(/\/_expo\/static\/js\/web\/index-[a-f0-9]+\.js$/),
      page.goto(origin, { waitUntil: "domcontentloaded" }),
    ]);
    const path = new URL(response.url()).pathname;
    const sha256 = digest(await response.body());
    assert.equal(sha256, digest(await readFile(join(distDir, path))));
    webAsset = { path, sha256, matchesLocalFile: true };
    await page.getByText("v" + webVersion, { exact: true }).waitFor();
    await page.getByText("直接连接", { exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "主机" }).fill(target.hostname);
    await dialog.getByRole("textbox", { name: "端口" }).fill(target.port);
    await dialog.getByRole("textbox", { name: "密码" }).fill(password);
    await dialog.getByRole("button", { name: "连接", exact: true }).click();
    await dialog
      .filter({ hasText: "Paseo Intelligent UI (muzhi-intelligent-ui)" })
      .getByRole("button", { name: "允许", exact: true })
      .click();
    await page.getByRole("button", { name: /^iui-live(?:[,，].*)?$/ }).click();
    await page.mouse.move(900, 600);
    await chat.waitFor();
    actions.push("open isolated iui-live workspace");
  }

  // Completed turns can hide a plugin row behind the host's own disclosure button.
  // Search backwards in the virtualized chat without touching tool or model controls.
  async function reveal() {
    await chat.waitFor();
    const summaries = chat.getByTestId("turn-summary").getByRole("button");
    const visited = new Set();
    const end = Date.now() + 12000;
    while (Date.now() < end) {
      if (compose) {
        const consent = page
          .getByRole("dialog")
          .filter({ hasText: "Paseo Intelligent UI (muzhi-intelligent-ui)" })
          .getByRole("button", { name: "允许", exact: true });
        if (await consent.isVisible()) await consent.click();
      }
      if (await task.isVisible()) {
        await task.scrollIntoViewIfNeeded();
        return;
      }
      if (compose) {
        const shortcut = page.getByRole("button", { name: "展开交互界面", exact: true });
        if (await shortcut.isVisible()) {
          await shortcut.click();
          continue;
        }
      }
      for (const disclosure of await summaries.all()) {
        if ((await disclosure.getAttribute("aria-expanded")) === "true") continue;
        const key = await disclosure.evaluate(
          (node) =>
            node.closest("[data-message-id]")?.getAttribute("data-message-id") ?? node.textContent,
        );
        if (visited.has(key)) continue;
        visited.add(key);
        await disclosure.click();
        actions.push("expand collapsed host turn");
        if (
          await task.waitFor({ timeout: 1400 }).then(
            () => true,
            () => false,
          )
        )
          return;
      }
      const moved = await chat.evaluate((node) => {
        const before = node.scrollTop;
        node.scrollBy(0, -Math.max(node.clientHeight * 0.7, 300));
        return node.scrollTop !== before;
      });
      if (moved) actions.push("scroll to earlier chat rows");
      if (
        await task.waitFor({ timeout: 450 }).then(
          () => true,
          () => false,
        )
      )
        return;
    }
    assert.fail("No visible Intelligent UI task in the live agent conversation");
  }

  async function shot(name, target = task) {
    const viewport = page.viewportSize();
    await page.mouse.move(5, 4);
    await target.scrollIntoViewIfNeeded();
    await target.evaluate((node) => {
      const area = node.closest('[data-testid="agent-chat-scroll"]');
      if (area) area.scrollBy(0, node.getBoundingClientRect().top - area.getBoundingClientRect().top - 8);
    });
    const box = await target.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= viewport.width);
    assert.equal(await page.locator('input[type="password"]:visible').count(), 0);
    const file =
      (linked ? "live-linked-" : compose ? "live-compose-" : widgets ? "live-widgets-" : "live-") +
      name +
      ".png";
    await page.screenshot({ path: join(home, file), animations: "disabled" });
    screenshots.push({ file, ...viewport });
  }

  async function header() {
    const line = await task.getByText(/^[\w.:/-]+\s+\/\s+v\d+/).textContent();
    const parts = line.match(/^([\w.:/-]+)\s+\/\s+v(\d+)/);
    assert.ok(parts, "Missing task ID and version in the card");
    return { taskId: parts[1], version: Number(parts[2]) };
  }

  const sceneNode = (id) => task.getByTestId("scene-" + id);
  async function prices(seats, total) {
    for (const [id, number] of [
      ["seats", seats],
      ["total", total],
    ]) {
      await sceneNode(id)
        .filter({ hasText: new RegExp("(^|[^0-9])" + number + "([^0-9]|$)") })
        .waitFor();
    }
    assert.equal(await task.count(), 1);
    return { seats, total };
  }

  return {
    async previewTrip() {
      await connect();
      await reveal();
      await sceneNode("nights")
        .filter({ hasText: /5\s*晚/ })
        .waitFor();
      const start = task.getByTestId("schedule-plan-0-start");
      assert.equal(await start.getAttribute("aria-valuetext"), "2027-03-29");
      initial = { checkin: "2027-03-29", nights: 5 };
      await shot("initial");
      await page.setViewportSize(mobile);
      await reveal();
      await task.getByTestId("date-checkin-2027-03-30").click();
      await sceneNode("nights")
        .filter({ hasText: /4\s*晚/ })
        .waitFor();
      assert.equal(await start.getAttribute("aria-valuetext"), "2027-03-30");
      await shot("edited");
      await button("预览选择").click();
      await button("查看发送原文").click();
      const raw = await task.getByText(/"surfaceId"/).textContent();
      preview = JSON.parse(raw.split("\n")[1]);
      assert.deepEqual(preview.values, { 入住日期: "2027-03-30" });
      await button("收起原文").click();
      await shot("preview", button("确认发送"));
      actions.push("calendar change updated nights and schedule, preview includes the date only");
    },
    async seeTrip() {
      const check = async () => {
        await reveal();
        await sceneNode("confirmed").filter({ hasText: "2027-03-30" }).waitFor();
        await task.getByText("v2", { exact: true }).waitFor();
        await sceneNode("nights")
          .filter({ hasText: /4\s*晚/ })
          .waitFor();
        assert.equal(
          await task.getByTestId("schedule-plan-0-start").getAttribute("aria-valuetext"),
          "2027-03-30",
        );
        assert.equal(await task.count(), 1);
      };
      await check();
      final = { checkin: "2027-03-30", nights: 4 };
      await shot("mobile", sceneNode("plan"));
      await page.context().close();
      await connect();
      await check();
      await shot("updated");
      assert.deepEqual(pageErrors, []);
      actions.push("confirmed date remained on the updated card in a fresh browser context");
    },
    async previewComposition() {
      await connect();
      await reveal();
      initial = await prices(12, 816);
      assert.equal(await sceneNode("confirmed").count(), 0);
      await shot("initial");
      await button("保留对比").click();
      await page.setViewportSize(mobile);
      await reveal();
      await button("增加 团队人数").click();
      await prices(13, 884);
      const row = task.getByTestId("compare-total");
      await row.filter({ hasText: /\+[^0-9]*68/ }).waitFor();
      await button("交换方案").click();
      await prices(12, 816);
      await row.filter({ hasText: /−[^0-9]*68/ }).waitFor();
      await button("交换方案").click();
      await prices(13, 884);
      await shot("edited");
      await button("预览选择").click();
      await button("查看发送原文").click();
      assert.equal(await task.getByTestId("iui-comparison").count(), 0);
      const raw = await task.getByText(/"surfaceId"/).textContent();
      preview = JSON.parse(raw.split("\n")[1]);
      assert.equal(preview.surfaceId, "team-cost");
      assert.equal(preview.kind, "scene");
      assert.equal(preview.expectedVersion, 1);
      assert.deepEqual(preview.values, { 团队人数: 13 });
      await button("收起原文").click();
      await button("确认发送").waitFor();
      await shot("preview");
      actions.push("12 people at 816 yuan", "13 people at 884 yuan", "preview only the input at 390px");
    },
    async confirmComposition() {
      assert.ok(preview, "Missing verified preview");
      await button("确认发送").click();
      actions.push("confirm once on the original conversation");
    },
    async seeComposition(text) {
      await reveal();
      await sceneNode("confirmed").filter({ hasText: text }).waitFor();
      await task.getByText("v2", { exact: true }).waitFor();
      final = { ...(await prices(13, 884)), text };
      await shot("mobile");
      // A new context has no credentials, cached chat rows or client drafts.
      await page.context().close();
      await connect();
      await reveal();
      await prices(13, 884);
      actions.push("verify confirmed values in a fresh browser context");
      await sceneNode("confirmed").filter({ hasText: text }).waitFor();
      await shot("updated");
      actions.push("verify same scene with new confirmation text and retained values at both widths");
      assert.deepEqual(pageErrors, []);
    },
    async chooseSlider(label) {
      await connect();
      await reveal();
      await task.getByTestId("iui-slider").waitFor();
      await shot("slider");
      await page.setViewportSize(mobile);
      await reveal();
      await button("增加 " + label).click();
      await button("预览选择").click();
      await button("查看发送原文").click();
      const text = await task.getByText(/"surfaceId"/).textContent();
      preview = JSON.parse(text.split("\n").find((s) => s.startsWith('{"surfaceId"')));
      assert.equal(preview.values.取值, 13);
      assert.equal(preview.expectedVersion, 1);
      await button("收起原文").click();
      await shot("confirm");
      await button("确认发送").click();
      actions.push("increase slider to 13 and confirm once at 390px");
    },
    async seeBar() {
      await reveal();
      await task.getByTestId("iui-bar").waitFor();
      await task.getByText("v2", { exact: true }).waitFor();
      assert.equal(await task.count(), 1);
      await shot("bar");
      await page.setViewportSize(desktop);
      await reveal();
      await shot("updated");
      actions.push("verified the replacement bar chart on the original surface at both widths");
      assert.deepEqual(pageErrors, []);
    },
    async open() {
      await connect();
      const shortcut = page.getByTestId("iui-shortcut");
      const select = shortcut.getByRole("button", { name: "选择重跑项", exact: true });
      await select.waitFor();
      assert.equal(await task.count(), 0);
      await shot("shortcut", shortcut);
      await select.click();
      actions.push("open task from shortcut without expanding the collapsed host turn");
      await task.waitFor();
      assert.equal(await task.count(), 1);
      assert.ok(await button("请求重跑已选 0 项").isDisabled());
      assert.equal(await checks().count(), 3);
      initial = await header();
      order = [];
      // The model may paraphrase the title, group or assertion. Details always expose the stable ID.
      for (let i = 0; i < 3; i++) {
        await detail(i).click();
        const line = await task.getByText(/^[\w.:/-]+\s+·\s+初次执行\s+·/).textContent();
        order.push(line.split(/\s+/)[0]);
        await detail(i).click();
      }
      assert.deepEqual([...order].sort(), ["cart.c", ...selection]);
      actions.push("inspect three test IDs in row details");
      for (const id of selection) {
        const row = checks().nth(order.indexOf(id));
        await row.click();
        assert.ok(await row.isChecked());
        actions.push("check " + id);
      }
      assert.equal(await checks().nth(order.indexOf("cart.c")).isChecked(), false);
      await task.getByText(/已选 2 项.*已保存/).waitFor();
      actions.push("verify saved selection at 1380px");
      await shot("desktop");
    },

    async confirm() {
      assert.ok(!preview, "Refusing to submit a second request");
      await page.setViewportSize(mobile);
      await reveal();
      await button("请求重跑已选 2 项").click();
      await button("查看发送原文").click();
      const text = await task.getByText(/"selected"/).textContent();
      const json = text.match(/\{[^{}]*"selected"[^{}]*\}/g);
      assert.equal(json?.length, 1, "Expected one JSON payload in the exact preview");
      const payload = JSON.parse(json[0]);
      assert.deepEqual(payload, {
        taskId: initial.taskId,
        requestId: payload.requestId,
        version: initial.version + 1,
        selected: selection,
      });
      assert.match(payload.requestId, /^[\w.-]+$/);
      assert.ok(!text.includes("cart.c"));
      preview = payload;
      actions.push("verify exact preview contains only login.a and login.b at 390px");
      await button("收起原文").click();
      await button("确认发送").waitFor();
      await shot("confirm");
      await button("确认发送").click();
      actions.push("click confirm once at 390px");
    },

    async result() {
      await reveal();
      const summary = task.getByText(/^本轮 2 项，1 项通过，1 项仍失败/);
      await summary.waitFor();
      await task.getByText("未重跑", { exact: true }).waitFor();
      final = await header();
      assert.equal(final.taskId, preview.taskId);
      assert.ok(final.version > preview.version);
      assert.equal(await task.count(), 1);
      assert.equal(await checks().count(), 3);
      assert.match(await checks().nth(order.indexOf("login.a")).innerText(), /✓ 通过/);
      assert.match(await checks().nth(order.indexOf("login.b")).innerText(), /× 失败/);
      assert.match(await checks().nth(order.indexOf("cart.c")).innerText(), /未重跑/);
      actions.push("verify one pass, one failure and untouched cart.c in the same task at 390px");
      await shot("result");
      await page.setViewportSize(desktop);
      await reveal();
      await detail(order.indexOf("login.b")).click();
      await task.getByText(/^login\.b\s+·\s+第 1 轮/).waitFor();
      await task.getByText(/^来源\s+\S+/).waitFor();
      actions.push("open login.b result source at 1380px");
      await shot("evidence");
      const shortcut = page.getByTestId("iui-shortcut");
      await shortcut.getByRole("button", { name: "收起任务", exact: true }).click();
      await shortcut.getByText("已有结果 · 2 项失败", { exact: true }).waitFor();
      await shortcut.getByRole("button", { name: "隐藏本轮入口", exact: true }).click();
      await shortcut.waitFor({ state: "hidden" });
      await reveal();
      assert.deepEqual(await header(), final);
      assert.equal(await task.count(), 1);
      assert.equal(await shortcut.count(), 0);
      actions.push("dismiss completed shortcut and reopen the same version in the original timeline");
      assert.deepEqual(pageErrors, []);
    },

    async evidence() {
      await mkdir(artifacts, { recursive: true });
      for (const { file } of screenshots) await cp(join(home, file), join(artifacts, file));
      return {
        webAsset,
        browser: browser.version(),
        screenshots,
        pageErrors,
        actions,
        ...(compose && !linked
          ? { comparison: { before: initial.seats, current: preview.values.团队人数, swaps: 2 } }
          : {}),
        initial,
        preview,
        final,
      };
    },

    async close() {
      await browser.close();
    },
  };
}
