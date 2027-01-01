// Exercise the same React Native components as the plugin. No daemon or network.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

const { outputFiles } = await build({
  stdin: {
    contents: `
      import {createRoot} from "react-dom/client";
      import {useState} from "react";
      import {visualExamples} from "./shared/visual";
      import {VisualView} from "./client/visual";
      import {palette} from "./client/kit";
      const root=createRoot(document.getElementById("root"));
      function Screen({data,dark}){
        const [value,set]=useState({});
        const c=palette(dark);
        const width=window.innerWidth-40;
        return <main style={{background:c.bg,color:c.ink,padding:20,fontFamily:"system-ui"}}>
          <h3 style={{marginTop:0}}>{data.title}</h3>
          <VisualView data={data} c={c} value={value} width={width} narrow={width<470} change={patch=>set(v=>({...v,...patch}))}/>
          <output hidden>{JSON.stringify(value)}</output>
        </main>
      }
      window.show=(kind,dark)=>root.render(<Screen key={kind+dark} data={visualExamples.find(d=>d.kind===kind)} dark={dark}/>);
    `,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  plugins: [
    {
      name: "web-only",
      setup(b) {
        b.onResolve({ filter: /^@getpaseo\/plugin\/client\/ui$/ }, () => ({
          namespace: "test",
          path: "ui",
        }));
        b.onLoad({ filter: /.*/, namespace: "test" }, () => ({
          contents: 'export function HtmlFrame(){throw Error("unexpected native frame")}',
        }));
      },
    },
  ],
  alias: { "react-native": "react-native-web" },
  bundle: true,
  write: false,
  platform: "browser",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
const out = "output/playwright/visual";
if (process.argv.includes("--capture")) await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"],
});
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const errors = [];
  await page.route("**/*", (r) => r.abort());
  await page.routeWebSocket("**/*", (ws) => ws.close());
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.setDefaultTimeout(4000);
  await page.setContent('<!doctype html><body style="margin:0"><div id="root"></div></body>');
  await page.addScriptTag({ content: outputFiles[0].text });
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  const values = async () => JSON.parse(await page.locator("output").textContent());
  const shot = async (name) => {
    await page.waitForFunction(() =>
      Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0),
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      0,
      name + " overflow",
    );
    if (process.argv.includes("--capture"))
      await page.locator("main").screenshot({ path: out + "/" + name + ".png", animations: "disabled" });
  };
  for (const width of [724, 320, 390]) {
    await page.setViewportSize({ width, height: 850 });
    for (const kind of ["article", "carousel", "compare", "map", "route"]) {
      const name = kind + "-" + width;
      await page.evaluate(([k, dark]) => window.show(k, dark), [kind, width === 390]);
      await page.locator("output").filter({ hasText: "{}" }).waitFor({ state: "attached" });
      await shot(name);
      if (kind === "article") {
        await click("阅读全文");
        await click("查看全图");
        assert.deepEqual(await values(), { 全文: true, 显示全图: true });
        await click("恢复裁切");
        await click("收起正文");
      }
      if (kind === "carousel") {
        assert.ok(
          await page
            .locator("img")
            .evaluateAll(
              (imgs) =>
                imgs.length >= 4 &&
                imgs.every((img) => img.parentElement.getBoundingClientRect().height >= 36),
            ),
          "carousel thumbnails",
        );
        await click("下一张");
        assert.equal((await values()).当前照片, "东京的蓝调时刻");
        await click("上一张");
        await click("上一张");
        assert.equal((await values()).当前照片, "京都的暮色");
        await click("切换至 富士山的春天");
      }
      if (kind === "compare") {
        const range = page.getByRole("slider");
        const box = await range.boundingBox();
        await range.click({ position: { x: box.width * 0.75, y: box.height * 0.5 } });
        assert.ok((await values()).分割位置 >= 73);
        await click("居中");
        await click("并排");
        assert.deepEqual(await values(), { 分割位置: 50, 对比方式: "并排" });
      }
      if (kind === "map" || kind === "route") {
        assert.ok((await page.locator("svg path").nth(1).getAttribute("d")).length > 400);
        await click("定位 京都");
        assert.equal((await values())[kind === "map" ? "当前地点" : "当前站点"], "京都");
        await click("放大地图");
        assert.equal((await values()).放大倍率, 2);
        await shot(name + "-zoom");
        await click("全览");
        assert.equal((await values()).放大倍率, 1);
      }
      assert.deepEqual(errors, []);
    }
  }
  console.log("Article, carousel, image comparison, map, route passed at 724, 320 and 390 pixels.");
} finally {
  await browser.close();
}
