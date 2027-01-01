import { bundle } from "./web-bundle.mjs";
import { readFile, writeFile } from "node:fs/promises";
const generated = process.argv.includes("--generated");
const data = generated ? JSON.parse(await readFile("artifacts/generated-scene.json", "utf8")) : null;
const linked = process.argv.includes("--linked");
if (linked && generated) throw Error("请分别生成工作坊与联动示例");
const source = await bundle("tools/composition.tsx", {
  LINKED: JSON.stringify(linked),
  GENERATED: JSON.stringify(data ? { input: data.input, model: data.model } : null),
});
await writeFile(
  generated ? "artifacts/workshop.html" : linked ? "artifacts/linked.html" : "artifacts/composition.html",
  `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Intelligent UI · 联动试算</title><style>
body{margin:0}
.lab{font:14px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft Yahei",sans-serif;color:var(--ink);background:var(--bg);min-height:100vh}
.lab :is(header,footer,.actions,.replay,.brand,nav){display:flex;align-items:center;gap:10px;justify-content:space-between}
.lab header{border-bottom:1px solid var(--line);height:60px;padding:0 3%}
.lab .brand{font-size:17px;letter-spacing:-.55px;font-weight:620}
.lab main{margin:auto;max-width:840px;padding:28px 24px 60px}
.lab :is(header,footer,nav,.replay,.edit) button,.lab a{font:inherit;color:inherit;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;min-height:38px;padding:0 10px;text-decoration:none;background:none;border:none;border-radius:10px}
.lab :is(header,footer,.edit) button:hover,.lab a:hover{color:var(--accent);background:var(--soft)}
.lab nav{justify-content:center;gap:3px;padding:4px;margin:0 auto 22px;width:max-content;max-width:100%;background:var(--soft);border-radius:14px}
.lab nav button{color:var(--muted);padding:0 20px;font-size:14px;font-weight:500}
.lab nav button[aria-pressed=true]{color:var(--ink);background:var(--bg);box-shadow:0 1px 4px #14322613}
.lab :is(footer,.edit){font-size:13px;color:var(--muted);margin-top:10px}
.lab footer{padding:0 5px;flex-wrap:wrap}
.lab :is(.replay,.edit) .solid{color:var(--bg);background:var(--accent);white-space:nowrap;padding:0 14px}
.lab .replay{padding:0 4px 18px;color:var(--muted)}
.lab .edit textarea{display:block;resize:vertical;font:13px/1.65 ui-monospace,monospace;background:var(--soft);color:var(--ink);border:1px solid var(--line);width:100%;box-sizing:border-box;min-height:320px;border-radius:14px;padding:16px;margin:10px 0}
.lab .edit .actions{justify-content:flex-end}
.lab .edit p{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ink)}
.lab :focus-visible{outline:2px solid var(--accent);outline-offset:3px}
@media(max-width:550px){.lab header{height:50px;padding:0 10px}.lab .brand{font-size:15px;gap:6px}.lab .brand svg{width:21px}.lab .actions{gap:0}.lab main{padding:16px 10px 36px}.lab nav{margin-bottom:15px}.lab nav button{font-size:13px;padding:0 14px;min-height:36px}.lab :is(.replay,footer,header){font-size:12px;gap:4px}.lab footer{justify-content:space-between;padding:0;flex-wrap:wrap}.lab footer:has(.actions){row-gap:0}@media(max-width:365px){.lab footer{flex-direction:column;align-items:center}}.lab footer button{padding:0 7px}}
.lab .more{display:none}
.lab .edit p[role="status"]{color:var(--accent)}
.lab .edit .actions{flex-wrap:wrap}
@media(max-width:550px){.lab .actions .all{display:none}.lab a.more{display:flex;font-size:13px;margin:0 auto;color:var(--muted)}.lab .edit .actions{gap:2px}.lab .edit button{padding:0 7px}}
@media(prefers-reduced-motion:no-preference){.lab button,.lab a,.lab [role="button"]{transition:background-color .16s ease,color .16s ease,opacity .16s ease}.lab [role="button"]:active,.lab button:active{opacity:.76}}
</style></head><body><div id="root"></div><script>${source}</script></body></html>`,
);
