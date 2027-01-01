import { bundle } from "./web-bundle.mjs";
import { writeFile } from "node:fs/promises";
const source = await bundle("tools/gallery.tsx");
const output = process.argv.includes("--style-test")
  ? "artifacts/style-test.html"
  : "artifacts/gallery.html";
await writeFile(
  output,
  `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Intelligent UI · 组件体验</title>
<style>
body { margin:0 }
.gallery {
  --rail:216px;
  --bar:58px;
  --type:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;
  background:var(--gallery-bg);
  min-height:100vh;
  min-height:100dvh;
}
.gallery :is(.gallery-sidebar,.gallery-bar,.note,.prompt) {
  color:var(--gallery-ink);
  font: 14px/1.5 var(--type);
  box-sizing:border-box;
}
.gallery :is(.gallery-sidebar,.gallery-bar,.note) :is(button,a),
.gallery > .scrim {
  appearance:none;
  box-sizing:border-box;
  font:inherit;
  background:transparent;
  color:inherit;
  border:0;
  text-decoration:none;
  display:flex;
  align-items:center;
  justify-content:center;
  gap:8px;
  cursor:pointer;
  padding:0;
}
.gallery :is(.gallery-sidebar,.gallery-bar,.note) :is(button,a):focus-visible,
.gallery > .scrim:focus-visible {
  outline:2px solid var(--gallery-accent);
  outline-offset:2px;
}
.gallery .gallery-sidebar {
  position:fixed;
  inset:0 auto 0 0;
  width:var(--rail);
  display:flex;
  flex-direction:column;
  background:var(--gallery-panel);
  z-index:5;
  border-right:1px solid var(--gallery-line);
}
.gallery-sidebar .brand {
  display:flex;
  align-items:center;
  flex-shrink:0;
  gap:10px;
  height:var(--bar);
  padding:0 21px;
  font-size:17px;
  font-weight:650;
  letter-spacing:-.45px;
}
.gallery-sidebar nav {
  overflow:auto;
  padding:6px 11px 24px;
  scrollbar-width:thin;
  scrollbar-color:var(--gallery-line) transparent;
  overscroll-behavior:contain;
}
.gallery-sidebar h2 {
  color:var(--gallery-muted);
  font-size:12px;
  line-height:18px;
  font-weight:500;
  margin:17px 11px 5px;
}
.gallery .gallery-sidebar nav :is(button,a) {
  width:100%;
  justify-content:flex-start;
  gap:11px;
  border-radius:9px;
  padding:0 11px;
  height:35px;
  margin:1px 0;
}
.gallery-sidebar nav svg {width:17px;height:17px;color:var(--gallery-muted)}
.gallery .gallery-sidebar nav .composition svg:last-child {margin-left:auto;width:14px;height:14px}
.gallery .gallery-sidebar nav section:first-of-type {
  margin-top:12px;
  border-top:1px solid var(--gallery-line);
}
.gallery .gallery-sidebar nav section:first-of-type h2 {margin-top:14px}
@media (hover:hover) {
  .gallery :is(.gallery-sidebar,.gallery-bar,.note) :is(button,a):hover {background:var(--gallery-hover)}
}
.gallery .gallery-sidebar nav button[aria-current=true] {
  color:var(--gallery-accent);
  background:var(--gallery-tint);
  font-weight:600;
}
.gallery-sidebar nav button[aria-current=true] svg {color:inherit;stroke-width:1.9}
.gallery-main {margin-left:var(--rail)}
.gallery .gallery-bar {
  display:flex;
  align-items:center;
  padding:0 22px 0 31px;
  min-height:var(--bar);
  gap:5px;
  position:sticky;
  top:0;
  z-index:3;
  background:var(--gallery-bg);
  border-bottom:1px solid var(--gallery-line);
}
.gallery-bar .crumb, .gallery-bar small {color:var(--gallery-muted)}
.gallery-bar .slash {display:flex;color:var(--gallery-muted);opacity:.68;margin:0 1px}
.gallery-bar .slash svg {width:15px;height:15px}
.gallery-bar strong {font-weight:600;white-space:nowrap}
.gallery-bar :is(.icon,.hamburger),.gallery-sidebar .close {
  height:36px;
  width:36px;
  border-radius:50%;
  flex-shrink:0;
}
.gallery-bar .spacer {flex:1}
.gallery-bar .divider {width:1px;height:16px;margin:0 9px;background:var(--gallery-line)}
.gallery-bar small {font-size:13px;font-variant-numeric:tabular-nums;min-width:45px;text-align:center}
.gallery .gallery-stage {
  box-sizing:border-box;
  margin:0 auto;
  max-width:900px;
  padding:clamp(28px,4.2vh,56px) 30px 64px;
  display:flex;
  flex-direction:column;
  gap:24px;
}
.gallery .gallery-stage > .prompt {
  background:var(--gallery-bubble);
  padding:12px 19px;
  border-radius:22px;
  align-self:flex-end;
  max-width:88%;
  font-size:16px;
  line-height:1.6;
  overflow-wrap:anywhere;
  text-wrap:pretty;
}
.gallery .gallery-stage > .note {
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:10px;
  color:var(--gallery-muted);
  font-size:13px;
  flex-wrap:wrap;
  margin-top:-13px;
  padding:0 3px 0 6px;
}
.gallery .gallery-stage > .note button {border-radius:10px;padding:8px}
.gallery .gallery-stage > .note svg {width:15px;height:15px}
.gallery-stage > .work {display:flex;flex-direction:column;min-width:0}
.gallery > .scrim,.gallery .gallery-bar .hamburger,.gallery .gallery-sidebar .close {display:none}
@media(max-width:850px) {
  .gallery {--rail:min(284px,84vw);--bar:54px}
  .gallery .gallery-sidebar {display:none}
  .gallery.menu .gallery-sidebar {display:flex}
  .gallery .gallery-bar .hamburger,.gallery .gallery-sidebar .close {display:flex}
  .gallery .gallery-bar .hamburger {margin-right:3px}
  .gallery .gallery-sidebar .close {margin-left:auto}
  .gallery .gallery-sidebar .brand {padding:0 13px 0 20px}
  .gallery .gallery-sidebar nav :is(button,a) {height:43px}
  .gallery > .scrim {display:block;position:fixed;inset:0;z-index:4;background:#0d1e194d}
  .gallery-main {margin:0}
  .gallery .gallery-bar {padding:0 9px;gap:1px}
  .gallery .gallery-bar :is(.icon,.hamburger) {width:41px;height:41px}
  .gallery .gallery-stage {padding:26px 20px 44px;gap:19px}
  .gallery .gallery-stage > .note {margin-top:-10px}
}
@media(max-width:520px) {
  .gallery .gallery-stage {padding:22px 12px calc(42px + env(safe-area-inset-bottom))}
  .gallery .gallery-stage > .prompt {font-size:15px;line-height:1.55;padding:11px 16px}
  .gallery-bar :is(.crumb,.slash,.divider) {display:none}
  .gallery .gallery-stage > .note {font-size:12px;gap:4px}
  .gallery .gallery-stage > .note button {padding:9px 4px}
}
@media(max-width:355px) {
  .gallery .gallery-bar {gap:0;padding:0 5px}
  .gallery .gallery-bar :is(.icon,.hamburger) {width:37px}
  .gallery .gallery-stage > .note {padding:0 1px}
}
@media(prefers-reduced-motion:no-preference) {
  .gallery :is(.gallery-sidebar,.gallery-bar,.note) :is(button,a) {transition:background-color 120ms ease,color 120ms ease}
}
</style></head><body><div id="root"></div><script>${source}</script></body></html>`,
);
console.log("Interactive gallery ready: " + output);
