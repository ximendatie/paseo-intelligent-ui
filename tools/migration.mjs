import assert from "node:assert/strict";
// Exercise the same persisted assistant message in two isolated browser contexts.
export async function setupMigration({ host, plain, client, id, settingsRpc }) {
  const fence = String.fromCharCode(96).repeat(3);
  const history = [
    "上次讨论的排期如下。",
    fence + "ui",
    'Card("发布准备", [',
    '  List([{title:"页面检查",detail:"桌面和手机布局已确认"},',
    '        {title:"回归测试",detail:"待运行最后一轮"}]),',
    '  Snippet("src/release.ts", 18, 32)',
    "])",
    fence,
    "执行操作前请再次确认。",
    fence + "ui",
    'Button("旧操作", Send("不要发出"))',
    fence,
  ].join("\n");
  await host.agentManager.appendTimelineItem(plain.id, { type: "assistant_message", text: history });
  const rpc = settingsRpc("display");
  return {
    async setLegacy(legacy) {
      const before = await client.invokePluginRpc(id, rpc.read.name, {});
      assert.equal(before.status, "ready");
      assert.equal(before.values.legacy, !legacy);
      const result = await client.invokePluginRpc(id, rpc.write.name, {
        revision: before.revision,
        values: { ...before.values, legacy },
      });
      assert.equal(result.status, "saved");
    },
    async verifyMode(mode) {
      const state = await client.invokePluginRpc(id, "iui_open_state", {
        agentId: plain.id,
        workspaceId: plain.workspaceId,
      });
      assert.equal(state.mode, mode);
      assert.equal(host.agentManager.getPluginTools(plain.id).length, mode === "text" ? 0 : 5);
      const rows = await host.agentManager.getTimeline(plain.id);
      assert.equal(
        rows.filter((row) => row.type === "assistant_message" && row.text === history).length,
        1,
      );
      assert.equal(rows.filter((row) => row.type === "user_message").length, 1);
    },
  };
}
export async function exerciseModes({ page, shot, checks, desktop, mobile, verifyMode }) {
  const exact = { exact: true };
  const label = (text) => page.getByText(text, exact);
  const panel = page.getByTestId("iui-mode-panel");
  const choose = (name) => panel.getByRole("radio", { name, ...exact }).click();
  const settled = async () => {
    const refresh = panel.getByRole("button", { name: "刷新当前会话工具" });
    await refresh.waitFor();
    await page.waitForFunction(
      () => {
        const rect = document.querySelector('[data-testid="iui-mode-panel"]')?.getBoundingClientRect();
        return rect && rect.bottom <= window.innerHeight + 1 && rect.top >= 0;
      },
      undefined,
      { timeout: 3000 },
    );
    await panel.getByText("完成", exact).click({ trial: true });
    const box = await refresh.boundingBox();
    const bounds = await panel.boundingBox();
    assert.ok(
      bounds && box && box.y + box.height <= bounds.y + bounds.height + 1,
      JSON.stringify({ box, bounds }),
    );
  };
  const pill = async (mode) => {
    await label("UI · " + mode).click();
    await panel.waitFor();
  };
  const history = page.getByTestId("iui-legacy");
  await history.getByText("页面检查", exact).waitFor();
  assert.equal(await history.getByTestId("iui-legacy-card").count(), 2);
  assert.equal(await history.getByTestId("iui-legacy-source").count(), 0);
  assert.equal(await history.getByRole("button", { name: "旧操作" }).count(), 0);
  await shot("history", false);
  const toggle = history.getByTestId("iui-legacy-source-toggle").last();
  await toggle.click();
  await history
    .getByTestId("iui-legacy-source")
    .getByText(/不要发出/)
    .waitFor();
  await toggle.click();
  checks.push("read-only historical card and collapsed action source");
  await pill("智能");
  await panel.getByText(/上次提供了/).waitFor();
  await settled();
  await shot("preferences", false);
  await choose("纯文字");
  await panel.waitFor({ state: "hidden" });
  await label("UI · 纯文字").waitFor();
  await verifyMode("text");
  await pill("纯文字");
  await panel.getByText(/本次会话未添加交互工具/).waitFor();
  await panel.getByText("工作区", exact).click();
  await choose("克制");
  await panel.getByText(/已保存/).waitFor();
  await panel.getByText("会话", exact).click();
  await choose("跟随默认");
  await panel.waitFor({ state: "hidden" });
  await label("UI · 克制").waitFor();
  await verifyMode("quiet");
  checks.push("explicit text removes all tools and inherited workspace restores five in the same session");
  for (const width of [390, 320]) {
    await page.setViewportSize({ ...mobile, width });
    await history.getByText("页面检查", exact).waitFor();
    await shot("history-" + width, false);
    await pill("克制");
    await panel.getByText(/上次提供了/).waitFor();
    await settled();
    const box = await panel.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, JSON.stringify(box));
    await shot("preferences-" + width, false);
    await panel.getByText("完成", exact).click();
    await panel.waitFor({ state: "hidden" });
  }
  await page.setViewportSize(desktop);
  await pill("克制");
  await panel.getByText("工作区", exact).click();
  await choose("跟随默认");
  await panel.getByText(/已保存/).waitFor();
  await panel.getByText("宿主", exact).click();
  await choose("丰富");
  await panel.getByText(/已保存/).waitFor();
  await panel.getByText("会话", exact).click();
  await panel.getByText(/偏好已更改/).waitFor();
  await panel.getByText("刷新当前会话工具", exact).click();
  await panel.waitFor({ state: "hidden" });
  await label("UI · 丰富").waitFor();
  await verifyMode("rich");
  await pill("丰富");
  await panel.getByText("宿主", exact).click();
  await choose("智能");
  await panel.getByText(/已保存/).waitFor();
  await panel.getByText("刷新当前会话工具", exact).click();
  await panel.waitFor({ state: "hidden" });
  await label("UI · 智能").waitFor();
  await verifyMode("smart");
  checks.push(
    "host rich and smart applied with explicit idle refresh",
    "unchanged source and no extra user turns after reload",
  );
}
