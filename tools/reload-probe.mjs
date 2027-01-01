// One real browser page and one temporary host. Keep HTTP same-origin, and
// allow only the exact loopback WebSocket alias used by Paseo during restore.
import assert from "node:assert/strict";

export function probe(origin) {
  const target = new URL(origin);
  assert.equal(target.hostname, "127.0.0.1");
  assert.ok(target.port && target.port !== "6767");
  const report = { ws: [], states: [] };
  let stage = "connect";
  function record(action, url) {
    const u = new URL(url);
    const hostname = ["127.0.0.1", "localhost"].includes(u.hostname) ? u.hostname : "other";
    report.ws.push({
      stage,
      action,
      hostname,
      samePort: u.port === target.port,
      appSocket: u.pathname === "/ws",
    });
  }
  return {
    report,
    allowsAlias(url) {
      const allow =
        stage.startsWith("restored") &&
        url.origin === "ws://localhost:" + target.port &&
        url.pathname === "/ws";
      if (!allow) record("blocked", url);
      return allow;
    },
    observe(page) {
      page.on("websocket", (ws) => record("created", ws.url()));
    },
    async exercise({ page, task, expectPrices, shot }) {
      const sent = task.getByText("本版已发回原会话", { exact: true });
      const reconnect = page.getByText(/正在重新连接/).first();
      const unavailable = page.getByText(/Plugin timeline item unavailable/).first();
      async function snapshot(connected) {
        const state = await page.evaluate(() => ({
          pending: document.body.innerText.includes("正在重新连接"),
          unavailable: document.body.innerText.includes("Plugin timeline item unavailable"),
          dialogs: document.querySelectorAll("[role=dialog]").length,
          cards: document.querySelectorAll("[data-testid=iui-surface]").length,
          width: window.innerWidth,
          navigation: performance.getEntriesByType("navigation")[0].type,
        }));
        assert.equal(state.navigation, stage === "connect" ? "navigate" : "reload");
        assert.equal(state.pending, !connected);
        assert.equal(state.unavailable, !connected);
        assert.equal(state.dialogs, 0);
        assert.equal(state.cards, connected ? 1 : 0);
        const action = connected ? "created" : "blocked";
        const hostname = stage === "connect" ? "127.0.0.1" : "localhost";
        assert.ok(
          report.ws.some(
            (s) =>
              s.stage === stage &&
              s.action === action &&
              s.hostname === hostname &&
              s.appSocket &&
              s.samePort,
          ),
          JSON.stringify(report.ws),
        );
        if (connected) {
          await expectPrices();
          await sent.waitFor();
          assert.equal(await task.getByRole("button", { name: "确认发送" }).count(), 0);
          state.confirmed = { seats: 13, a: 884, b: 854 };
        }
        report.states.push({ stage, ...state });
      }
      await page.setViewportSize({ width: 1380, height: 920 });
      await snapshot(true);
      stage = "literal-only";
      await page.reload({ waitUntil: "domcontentloaded" });
      await unavailable.waitFor();
      await reconnect.waitFor();
      await snapshot(false);
      await shot("diagnostic", false);
      for (const [name, width, height] of [
        ["desktop", 1380, 920],
        ["phone", 390, 900],
      ]) {
        stage = "restored-" + name;
        await page.setViewportSize({ width, height });
        await page.reload({ waitUntil: "domcontentloaded" });
        await sent.waitFor();
        await reconnect.waitFor({ state: "hidden" });
        await snapshot(true);
        await task.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await shot(stage);
      }
    },
  };
}
