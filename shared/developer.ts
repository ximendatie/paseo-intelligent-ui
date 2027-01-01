import { z } from "zod";

const line = (length: number) => z.string().trim().min(1).max(length);
const title = line(90);
const path = line(180).refine(
  (p) =>
    !p.startsWith("/") &&
    p.split("/").every((part) => part && part !== "." && part !== "..") &&
    p.split("/").length <= 10,
  "使用相对路径，不含空目录或上级目录",
);
const diff = z
  .strictObject({
    kind: z.literal("diff"),
    title,
    path,
    before: z.string().max(10000),
    after: z.string().max(10000),
  })
  .refine(
    (d) => [d.before, d.after].every((content) => content.split("\n").length <= 260),
    "每边最多 260 行",
  );
const tree = z
  .strictObject({
    kind: z.literal("tree"),
    title,
    files: z
      .array(
        z.strictObject({ path, content: z.string().max(4000).optional(), note: line(160).optional() }),
      )
      .min(1)
      .max(80),
  })
  .refine(
    ({ files }) =>
      files.every(
        ({ path }, i) =>
          !files.some((f, j) => i !== j && (f.path === path || f.path.startsWith(path + "/"))),
      ),
    "路径不能重复或同时用作文件和目录",
  );
const logs = z.strictObject({
  kind: z.literal("logs"),
  title,
  entries: z
    .array(
      z.strictObject({
        time: line(32),
        level: z.enum(["info", "warn", "error"]),
        message: line(600),
        detail: line(1000).optional(),
      }),
    )
    .min(1)
    .max(150),
});
const app = z.strictObject({
  kind: z.literal("app"),
  title,
  html: line(48000),
  height: z.number().int().min(190).max(760).optional(),
});
export const developerSchema = z.discriminatedUnion("kind", [diff, tree, logs, app]);
export type Developer = z.infer<typeof developerSchema>;

// A bounded longest common subsequence avoids pairing unrelated lines after insertions.
export function compareLines(before: string, after: string) {
  const lines = (s: string) => (s === "" ? [] : s.replace(/\r\n/g, "\n").split("\n"));
  const a = lines(before),
    b = lines(after);
  if (a.length > 260 || b.length > 260) throw Error("差异视图最多比较 260 行");
  const len = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) {
      len[i]![j] = a[i] === b[j] ? 1 + len[i + 1]![j + 1]! : Math.max(len[i + 1]![j]!, len[i]![j + 1]!);
    }
  const result: { op: string; left: number | null; right: number | null; text: string }[] = [];
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j])
      result.push({ op: " ", text: a[i]!, left: ++i, right: ++j });
    else if (i < a.length && (j === b.length || len[i + 1]![j]! >= len[i]![j + 1]!))
      result.push({ op: "-", text: a[i]!, left: ++i, right: null });
    else result.push({ op: "+", text: b[j]!, left: null, right: ++j });
  }
  return result;
}

export function diffLineLabel({ op, left, right }: ReturnType<typeof compareLines>[number]) {
  return (op === "-" ? "旧版 " : "新版 ") + (right ?? left) + " 行";
}

const poster = `<style>
*{box-sizing:border-box}body{margin:0;color:#fff;font:14px system-ui,sans-serif}
main{padding:20px;min-height:100vh;border-radius:14px;background:#152251;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between}
header,footer{display:flex;align-items:center;justify-content:space-between;gap:12px}
h1{font-size:24px;margin:0;font-weight:550;letter-spacing:.04em}
svg{display:block;width:100%;height:186px;overflow:visible}
label{display:flex;align-items:center;gap:10px;flex:1}
input{width:100%;min-width:48px;flex:1;accent-color:#f2d6ad}
button{background:#ffffff1c;color:white;border:1px solid #ffffff50;border-radius:22px;padding:9px 15px;font:inherit}
</style>
<main><header><h1>山海之间</h1><span id="mode">夜潮</span></header>
<svg viewBox="0 0 560 195" preserveAspectRatio="none" role="img" aria-label="随振幅变化的等高线"></svg>
<footer><label>振幅 <input type="range" aria-label="振幅" min="2" max="80" value="48"><output>48</output></label><button>换色</button></footer></main>
<script>
const root=document.querySelector('main'),slider=document.querySelector('input'),svg=document.querySelector('svg');
let warm=false;
function draw(){
const amp=+slider.value;
document.querySelector('output').textContent=amp;
document.querySelector('#mode').textContent=warm?'霞光':'夜潮';
root.style.background=warm?'#562643':'#152251';
svg.textContent='';
for(let i=0;i<29;i++){
 const p=document.createElementNS('http://www.w3.org/2000/svg','path');
 let line='';
 for(let x=-80;x<=640;x+=3){
 const t=x/560;
 const y=83+i*3.2+amp*Math.sin(t*8+i*.125)*Math.sin(t*3.14159)-i;
 line+=(line?' L':'M')+x+' '+y.toFixed(2)
 }
 p.setAttribute('d',line);p.setAttribute('fill','none');
 p.setAttribute('stroke',warm?'hsl('+(10+i*1.3)+' 95% 77%)':'hsl('+(210-i*2)+' 88% 73%)');
 p.setAttribute('stroke-width','1.3');svg.append(p)
}}
slider.addEventListener('input',draw);
document.querySelector('button').onclick=()=>{warm=!warm;draw()};draw();
</script>`;
const before =
  "export function active(items: Item[]) {\n  const list = items.filter(i => i.visible)\n  return list.sort(byName)\n}";
const after =
  "export function active(items: Item[]) {\n  const list = items.filter(i => i.visible)\n  const sorted = list.sort(byPriority)\n  return sorted.slice(0, 12)\n}";
export const developerExamples: Developer[] = [
  { kind: "diff", title: "优先展示重要任务", path: "src/tasks/active.ts", before, after },
  {
    kind: "tree",
    title: "项目文件",
    files: [
      { path: "src/tasks/active.ts", note: "筛选可见任务并按优先级排序", content: after },
      {
        path: "src/tasks/types.ts",
        content: "export type Item = {\n  name: string\n  visible: boolean\n  priority: number\n}",
      },
      { path: "src/index.ts", content: 'export { active } from "./tasks/active"' },
      { path: "tests/active.test.ts", content: "assert.equal(active([]).length, 0)" },
      { path: "README.md", note: "项目介绍", content: "一个仅展示优先事项的任务列表。" },
    ],
  },
  {
    kind: "logs",
    title: "构建日志",
    entries: [
      { time: "10:26:01", level: "info", message: "准备生产构建", detail: "读取 12 个工作区包。" },
      { time: "10:26:02", level: "info", message: "类型检查完成", detail: "52 个源文件，无类型错误。" },
      { time: "10:26:03", level: "warn", message: "未命中图标缓存", detail: "使用内置图标继续。" },
      {
        time: "10:26:05",
        level: "error",
        message: "缺少应用入口",
        detail: "src/index.ts 未导出 createApp。请检查入口配置。",
      },
      { time: "10:26:05", level: "info", message: "已停止打包" },
    ],
  },
  { kind: "app", title: "生成一张波形海报", height: 320, html: poster },
];
