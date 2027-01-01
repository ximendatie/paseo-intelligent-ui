// Exercise the same React Native views via react-native-web. Entirely in-memory, no external resources.
import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const { outputFiles } = await build({
  stdin: {
    contents: `
      import { createRoot } from "react-dom/client";
      import { useState } from "react";
      import { metricsExamples } from "./shared/metrics";
      import { MetricsView } from "./client/metrics";
      import { palette } from "./client/kit";
      const root = createRoot(document.getElementById("root"));
      function Test({data,dark}) {
        const [value,set] = useState({});
        const width = window.innerWidth-40;
        const c = palette(dark);
        return <main data-kind={data.kind} style={{padding:20,background:c.bg,color:c.ink,fontFamily:"system-ui"}}>
          <h3 style={{marginTop:0}}>{data.title}</h3>
          <MetricsView data={data} c={c} width={width} narrow={width<470}
            value={value} change={patch=>set(v=>({...v,...patch}))}/>
          <output hidden>{JSON.stringify(value)}</output>
        </main>;
      }
      window.show = (kind,dark) => root.render(<Test data={metricsExamples.find(v=>v.kind===kind)}
        key={kind+dark+innerWidth} dark={dark}/>);
    `,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  alias: { "react-native": "react-native-web" },
  jsx: "automatic",
  bundle: true,
  write: false,
  platform: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
});
const capture = process.argv.find((s) => s.startsWith("--capture="))?.slice(10);
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"],
});
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  await page.route("**/*", (route) => route.abort());
  await page.routeWebSocket("**/*", (ws) => ws.close());
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.setDefaultTimeout(2500);
  await page.setContent('<!doctype html><body style="margin:0"><div id="root"></div></body>');
  await page.addScriptTag({ content: outputFiles[0].text });
  const tap = (name) => page.getByRole("button", { name, exact: true }).click();
  const values = async () => JSON.parse(await page.locator("output").textContent());
  const flows = {
    async line() {
      await tap("查看 6 月");
      assert.deepEqual((await values()).数值, ["今年 46 万人", "去年 31 万人"]);
      await tap("切换 去年");
      assert.deepEqual((await values()).显示序列, ["今年"]);
      await tap("切换 去年");
    },
    async bar() {
      await tap("堆叠");
      await tap("查看 门店");
      assert.equal((await values()).排列, "堆叠");
      assert.deepEqual((await values()).数值, ["本月 410 单", "上月 280 单"]);
    },
    async pie() {
      await tap("选择 交通");
      assert.equal((await values()).占比, "30%");
      const chart = page.locator('[aria-label="选择环形图分项"]');
      const box = await chart.boundingBox();
      await chart.click({ position: { x: box.width * 0.9, y: box.height / 2 } });
      assert.equal((await values()).分类, "住宿");
    },
    async gauge() {
      await tap("增加 调整目标");
      assert.equal((await values()).目标值, 91);
      await page.getByRole("slider").press("ArrowLeft");
      assert.equal((await values()).目标值, 90);
    },
    async slider() {
      await tap("增加 成员人数");
      assert.equal((await values()).结果, "1,004 元");
      const box = await page.getByRole("slider").boundingBox();
      await page.mouse.move(box.x + box.width / 4, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 5 });
      await page.mouse.up();
      assert.ok((await values()).取值 >= 37);
    },
    async calculator() {
      for (const key of ["7", "×", "8", "="]) await tap(key);
      assert.equal((await values()).结果, "56 元");
      for (const key of ["÷", "0"]) await tap(key);
      assert.equal((await values()).结果, "不能除以零");
      await tap("C");
      assert.equal((await values()).结果, "0 元");
    },
    async simulation() {
      await tap("增加 年增长率");
      await tap("查看 5 年");
      const v = await values();
      assert.equal(v.年增长率, 5);
      assert.equal(v.累计投入, "110,000 元");
      await tap("增加 每月追加");
      assert.equal((await values()).累计投入, "212,000 元");
    },
  };
  for (const width of [752, 350, 288]) {
    await page.setViewportSize({ width, height: 1120 });
    for (const [kind, run] of Object.entries(flows)) {
      await page.evaluate(([kind, dark]) => window.show(kind, dark), [kind, width === 350]);
      const panel = page.locator('main[data-kind="' + kind + '"]');
      await panel.waitFor();
      if (capture === String(width) || capture === kind) {
        console.log("image " + (await panel.screenshot({ animations: "disabled" })).toString("base64"));
      }
      await run();
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
        kind + " horizontal overflow",
      );
    }
  }
  assert.deepEqual(errors, []);
  console.log("Seven metric widgets passed at 752, 350 and 288 px.");
} finally {
  await browser.close();
}
