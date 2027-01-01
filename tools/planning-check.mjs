// Offline component checks. Renders the production planning components in memory with react-native-web.
// Use node tools/planning-check.mjs [--capture=kind] for visual diagnosis. No files are written.
import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const { outputFiles } = await build({
  stdin: {
    contents: `
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { planningExamples, validatePlanningAnswer } from "./shared/planning";
import { PlanningView } from "./client/planning";
import { palette } from "./client/kit";
const root=createRoot(document.getElementById("root"));
function Test({data,dark}){
 const [value,set]=useState({});
 const c=palette(dark);
 const width=window.innerWidth-40;
 return <main style={{backgroundColor:c.bg,color:c.ink,padding:20,fontFamily:"system-ui"}}>
  <h3 style={{marginTop:0}}>{data.title}</h3>
  <PlanningView data={data} c={c} width={width} narrow={width<470} value={value} change={patch=>set(v=>({...v,...patch}))}/>
  <output hidden>{JSON.stringify(value)}</output>
 </main>
}
window.show=(kind,dark)=>root.render(<Test key={kind+dark} dark={dark} data={planningExamples.find(d=>d.kind===kind)}/>);
window.validate=kind=>{
  const {__invalid,...fields}=JSON.parse(document.querySelector("output").textContent);
  if(__invalid) throw new Error(__invalid);
  validatePlanningAnswer(planningExamples.find(d=>d.kind===kind),fields);
};
`,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: "browser",
  jsx: "automatic",
  alias: { "react-native": "react-native-web" },
  define: { "process.env.NODE_ENV": '"production"' },
});
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"],
});
const capture = process.argv.find((a) => a.startsWith("--capture="))?.slice(10);
const images = [];
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  await page.route("**/*", (route) => route.abort());
  await page.routeWebSocket("**/*", (socket) => socket.close());
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.setDefaultTimeout(2500);
  await page.setContent('<!doctype html><body style="margin:0"><div id="root"></div></body>');
  await page.addScriptTag({ content: outputFiles[0].text });
  const tap = (name) => page.getByRole("button", { name, exact: true }).click();
  const input = (name, text) => page.getByRole("textbox", { name, exact: true }).fill(text);
  const values = async () => JSON.parse(await page.locator("output").textContent());
  const flows = {
    async gantt() {
      await tap("调整排期 交互设计");
      await tap("推迟一天");
      assert.equal((await values())["交互设计 · 平移天数"], 1);
      await tap("提前一天");
      assert.equal((await values())["交互设计 · 平移天数"], 0);
    },
    async calendar() {
      await tap("2027-01-12");
      assert.equal((await values()).日程.length, 2);
      await tap("下个月");
      assert.equal((await values()).所选日期, "2027-01-12");
      await tap("2027-02-02");
      assert.deepEqual((await values()).日程, ["11:00 回访问卷"]);
      await tap("上个月");
    },
    async board() {
      await tap("移动 离线草稿恢复");
      await tap("移至 进行中");
      assert.equal((await values()).离线草稿恢复, "进行中");
      await tap("移动 离线草稿恢复");
      await tap("移至 已完成");
      assert.equal((await values()).离线草稿恢复, "已完成");
    },
    async timeline() {
      await tap("标为完成");
      assert.equal((await values()).开展一对一访谈, "已完成");
      await tap("只看未完成");
      assert.equal(await page.getByText("开展一对一访谈", { exact: true }).count(), 0);
      await tap("显示全部");
      await tap("重新打开");
      assert.equal((await values()).开展一对一访谈, "进行中");
    },
    async form() {
      await input("称呼", "小叶");
      assert.ok((await values()).__invalid);
      await tap("常用设备");
      await tap("iPhone");
      await input("方便参加的日期", "2027-02-29");
      await tap("对现有体验的满意度 4 星");
      assert.equal((await values()).对现有体验的满意度, 4);
      assert.ok((await values()).__invalid);
      await input("方便参加的日期", "2028-02-20");
      await tap("打开日历 方便参加的日期");
      await tap("2028-02-29");
      await input("想重点体验的功能", "编辑草稿");
      assert.deepEqual(await values(), {
        称呼: "小叶",
        常用设备: "iPhone",
        方便参加的日期: "2028-02-29",
        对现有体验的满意度: 4,
        想重点体验的功能: "编辑草稿",
        __invalid: "",
      });
    },
    async decision() {
      await tap("选择 混合方案");
      assert.deepEqual((await values()).推荐方案, ["云端协作"]);
      for (let i = 0; i < 6; i++) await tap("提高 数据控制 权重");
      assert.deepEqual((await values()).推荐方案, ["本地部署"]);
      assert.equal((await values()).我的选择, "混合方案");
    },
  };
  for (const width of [752, 344, 290]) {
    await page.setViewportSize({ width, height: 1200 });
    const dark = width === 344;
    for (const [kind, flow] of Object.entries(flows)) {
      await page.evaluate(([kind, dark]) => window.show(kind, dark), [kind, dark]);
      await page.waitForFunction(() => document.querySelector("output")?.textContent === "{}");
      const overflow = () => page.evaluate(() => document.body.scrollWidth - innerWidth);
      assert.ok((await overflow()) <= 0, kind + " initially overflows " + width);
      if ((capture === kind || capture === "all") && width !== 290)
        images.push(
          (await page.locator("main").screenshot({ type: "jpeg", quality: 77 })).toString("base64"),
        );
      await flow();
      await page.evaluate((kind) => window.validate(kind), kind);
      assert.ok((await overflow()) <= 0, kind + " overflows after edits at " + width);
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    capture ? JSON.stringify(images) : "Planning: 6 interactions × 3 viewports passed (React Native Web).",
  );
} finally {
  await browser.close();
}
