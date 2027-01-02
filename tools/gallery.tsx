import { useState, useEffect, useRef, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { Workspace } from "../client/workspace";
import { palette } from "../client/kit";
import { examples, names, type Widget, type Surface } from "../shared/surfaces";
import { validateAnswer } from "../shared/answers";
type Kind = Widget["kind"];
const sections: [string, Kind[]][] = [
  ["信息阅读", ["card", "list", "table", "comparison", "flow", "snippet", "file"]],
  ["项目管理", ["gantt", "calendar", "board", "timeline"]],
  ["数据可视化", ["line", "bar", "pie", "gauge"]],
  ["参数联动", ["slider", "calculator", "simulation"]],
  ["信息采集", ["form"]],
  ["决策支持", ["decision"]],
  ["内容展示", ["article", "carousel", "compare"]],
  ["空间信息", ["map", "route"]],
  ["开发工具", ["diff", "tree", "logs"]],
  ["自由应用", ["app"]],
];
const paths: Record<Kind, string> = {
  card: "M3 5h18v14H3zM7 10h6M7 14h10",
  list: "M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13",
  table: "M3 4h18v16H3zM3 9h18M3 14h18M9 9v11",
  comparison: "M3 4h7v16H3zM14 4h7v16h-7zM3 9h7m4 0h7",
  flow: "M9 3h6v5H9zM12 8v4m-6 4v-4h12v4M3 16h6v5H3zM15 16h6v5h-6z",
  snippet: "M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16",
  file: "M5 3h9l5 5v13H5zM14 3v5h5M8 12h8m-8 4h5",
  gantt: "M3 4h10v3H3zM9 11h11v3H9zM5 18h10v3H5z",
  calendar: "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16m-12 4h2m4 0h2m-8 3h2",
  board: "M3 4h4v16H3zM10 4h4v9h-4zM17 4h4v13h-4z",
  timeline: "M6 3v18m4-15h10m-10 6h7m-7 6h10M4 6h3m-3 6h3m-3 6h3",
  line: "M3 4v16h18M6 15l5-6 4 3 6-8",
  bar: "M4 20V11h3v9H4zm7 0V4h3v16h-3zm7 0V8h3v12h-3z",
  pie: "M10 3A9 9 0 1 0 21 14H10ZM14 3a8 8 0 0 1 7 7h-7Z",
  gauge: "M3 17a10 10 0 1 1 18 0M12 15l5-6M6 12h1m5-6v1m5 5h1",
  slider: "M3 7h7m4 0h7M3 17h3m4 0h11M10 5h4v4h-4zM6 15h4v4H6z",
  calculator: "M5 3h14v18H5zM8 6h8v3H8zm0 7h1m3 0h1m3 0v4m-8 0h1m3 0h1",
  simulation: "M2 12h5l3-8 4 16 3-8h5",
  form: "M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h3",
  decision: "M12 3v18M3 5h18M8 21h8M6 5l-4 9a5 5 0 0 0 8 0ZM18 5l-4 9a5 5 0 0 0 8 0Z",
  article: "M3 4h18v12H3zM3 20h14M3 13l6-5 6 7 3-3 3 2",
  carousel: "M6 4h12v16H6zM2 7v10m20-10v10",
  compare: "M12 2v20M8 5H3v14h5m8-14h5v14h-5",
  map: "M2 6l7-3 6 3 7-3v15l-7 3-6-3-7 3ZM9 3v15m6-12v15",
  route:
    "M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM9 6h8a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h8",
  diff: "M12 2v20M3 12h6m-3-3v6m9-3h6",
  tree: "M4 3h6l3 3h8v14H3V3ZM3 10h18",
  logs: "M3 4h18v16H3zM7 9l3 3-3 3m6 0h4",
  app: "M3 4h18v16H3zM3 9h18M7 6.5h.5m3 0h.5m-4 8h10",
};
const prompts: Record<Kind, string> = {
  card: "下次设计共创会在什么时候？",
  list: "看看工作坊还有什么要准备。",
  table: "汇总五家店的销售情况，我想按订单量排序。",
  comparison: "上下班坐公交、骑行还是坐地铁？",
  flow: "下单后，是怎么根据库存安排发货的？",
  snippet: "给我看判断是否满员的代码。",
  file: "标出负责处理候补报名的文件和行号。",
  gantt: "安排一次春季版本发布，哪些工作可以并行？",
  calendar: "一月有哪些日程？我想按天查看。",
  board: "把移动端的改进任务按进度整理一下。",
  timeline: "这次用户研究进行到哪一步了？",
  line: "今年的活跃用户走势和去年相比如何？",
  bar: "哪些渠道带来的新订单最多？",
  pie: "这趟旅行的钱主要花在哪儿？",
  gauge: "本月交付离目标还有多远？",
  slider: "如果再加入几位同事，每月订阅要多少钱？",
  calculator: "给我一个能继续算下去的计算器。",
  simulation: "每月存一笔钱，试试不同年限和增长率。",
  form: "帮我收集下一轮产品内测的报名信息。",
  decision: "我们该选哪种团队协作方案？我想自己调权重。",
  article: "京都傍晚，有哪条适合散步的街？",
  carousel: "用三张照片带我看看日本。",
  compare: "把京都的街巷和远景放在一起比较。",
  map: "在地图上看一下这几个地方的位置。",
  route: "从东京出发经富士山去京都，怎么串起来？",
  diff: "看看这次筛选逻辑改了哪些行。",
  tree: "展开项目结构，让我看看入口文件。",
  logs: "查一下构建为什么失败。",
  app: "做一张可以调色和改变波形的海报。",
};
const all = sections.flatMap((s) => s[1]);
function Stroke({ d }: { d: string }) {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      <path d={d} />
    </svg>
  );
}
const trip: Kind[] = ["route", "carousel", "article", "pie"];
function colors(dark: boolean): CSSProperties {
  const c = palette(dark);
  return {
    "--gallery-bg": c.bg,
    "--gallery-ink": c.ink,
    "--gallery-muted": c.muted,
    "--gallery-accent": c.accent,
    "--gallery-line": c.line,
    "--gallery-panel": dark ? "#141816" : "#f8f8f5",
    "--gallery-tint": c.tint,
    "--gallery-bubble": c.soft,
    "--gallery-hover": dark ? "#28312d" : "#eeefea",
  } as CSSProperties;
}
function Example({ kind, dark, bundle }: { kind: Kind; dark: boolean; bundle: boolean }) {
  const [surface, set] = useState<Surface>(() => ({
    agentId: "preview",
    workspaceId: "demo",
    taskId: bundle ? "trip" : kind,
    version: 1,
    at: Date.now(),
    widgets: (bundle ? trip : [kind]).map((k) => examples.find((w) => w.kind === k)!),
    delivery: null,
  }));
  const [revision, reset] = useState(0);
  return (
    <>
      <div className="prompt">
        {bundle ? "安排一次日本旅行，我想一起看路线、沿途风景和预算。" : prompts[kind]}
      </div>
      <div className="work">
        <Workspace
          key={revision}
          surface={surface}
          c={palette(dark)}
          host={"preview-" + revision}
          preview
          send={async (input) => {
            validateAnswer(surface.widgets[input.index]!, input.values);
            const next = {
              ...surface,
              delivery: {
                requestId: input.requestId,
                index: input.index,
                values: input.values,
                phase: "sent" as const,
              },
            };
            set(next);
            return next;
          }}
        />
      </div>
      <div className="note">
        <span>示例数据，操作仅在本页生效</span>
        <button
          onClick={() => {
            set({ ...surface, delivery: null });
            reset((r) => r + 1);
          }}
        >
          <Stroke d="M4 4v6h6M4 10a8 8 0 1 1 1 6" />
          重新体验
        </button>
      </div>
    </>
  );
}
function Gallery() {
  const [kind, pick] = useState<Kind>(() => all.find((k) => location.hash === "#" + k) ?? "gantt");
  const [bundle, combine] = useState(location.hash === "#trip");
  const [menu, nav] = useState(false);
  const [dark, theme] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const contents = useRef<HTMLElement>(null);
  const section = sections.find((s) => s[1].includes(kind))!;
  const index = all.indexOf(kind);
  function go(k: Kind, group = false) {
    pick(k);
    combine(group);
    nav(false);
    window.scrollTo(0, 0);
  }
  function hideMenu() {
    nav(false);
    requestAnimationFrame(() => menuTrigger.current?.focus({ preventScroll: true }));
  }
  useEffect(() => {
    if (!menu) return;
    const wide = window.matchMedia("(min-width: 851px)");
    const resize = () => {
      if (wide.matches) nav(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") hideMenu();
    };
    document.addEventListener("keydown", key);
    wide.addEventListener("change", resize);
    return () => {
      document.removeEventListener("keydown", key);
      wide.removeEventListener("change", resize);
    };
  }, [menu]);
  useEffect(() => {
    const selected = contents.current?.querySelector<HTMLButtonElement>('[aria-current="true"]');
    selected?.scrollIntoView({ block: "nearest" });
    if (menu) selected?.focus({ preventScroll: true });
  }, [kind, menu, bundle]);
  return (
    <div className={"gallery" + (dark ? " dark" : "") + (menu ? " menu" : "")} style={colors(dark)}>
      {menu && <button className="scrim" aria-label="关闭目录" onClick={hideMenu} />}
      <aside className="gallery-sidebar" id="gallery-sidebar">
        <div className="brand">
          <svg width="26" height="26" viewBox="0 0 32 32" fill="var(--gallery-accent)" aria-hidden="true">
            <path d="M2 13a11 11 0 0 1 11-11h6v6A11 11 0 0 1 8 19H2z" />
            <path d="M13 24a11 11 0 0 1 11-11h6v6a11 11 0 0 1-11 11h-6z" opacity=".72" />
          </svg>
          Intelligent UI
          <button className="close" aria-label="收起目录" onClick={hideMenu}>
            <Stroke d="M6 6l12 12M6 18L18 6" />
          </button>
        </div>
        <nav aria-label="示例列表" ref={contents}>
          <a className="composition" href="composition.html">
            <Stroke d="M4 7h7m5 0h4M4 17h4m5 0h7M11 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M8 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0" />
            联动试算
            <Stroke d="M6 18 18 6M7 6h11v11" />
          </a>
          <button className="trip" onClick={() => go("gantt", true)} aria-current={bundle}>
            <Stroke d="M12 3l10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5" />
            旅行组合示例
          </button>
          {sections.map(([label, items]) => (
            <section key={label}>
              <h2>{label}</h2>
              {items.map((k) => (
                <button key={k} data-kind={k} onClick={() => go(k)} aria-current={!bundle && kind === k}>
                  <Stroke d={paths[k]} />
                  {names[k]}
                </button>
              ))}
            </section>
          ))}
        </nav>
      </aside>
      <main className="gallery-main" inert={menu}>
        <header className="gallery-bar">
          <button
            ref={menuTrigger}
            className="hamburger"
            aria-label="组件目录"
            aria-expanded={menu}
            aria-controls="gallery-sidebar"
            onClick={() => nav(true)}
          >
            <Stroke d="M3 6h18M3 12h18M3 18h18" />
          </button>
          <span className="crumb">{bundle ? "组合示例" : section[0]}</span>
          <span className="slash">
            <Stroke d="M9 5l7 7-7 7" />
          </span>
          <strong>{bundle ? "日本旅行" : names[kind]}</strong>
          <div className="spacer" />
          <button className="icon" aria-label={dark ? "浅色" : "深色"} onClick={() => theme(!dark)}>
            <Stroke
              d={
                dark
                  ? "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12l2 2M4 20l2-2M18 6l2-2"
                  : "M20 15a9 9 0 0 1-11-11A9 9 0 1 0 20 15Z"
              }
            />
          </button>
          <div className="divider" />
          <button
            className="icon"
            aria-label="上一个"
            onClick={() => go(all[(index + all.length - 1) % all.length]!)}
          >
            <Stroke d="M15 6l-6 6 6 6" />
          </button>
          <small>{bundle ? "组合" : index + 1 + " / " + all.length}</small>
          <button
            className="icon"
            aria-label="下一个"
            onClick={() => go(all[bundle ? 0 : (index + 1) % all.length]!)}
          >
            <Stroke d="M9 6l6 6-6 6" />
          </button>
        </header>
        <article className="gallery-stage">
          <Example key={bundle ? "trip" : kind} bundle={bundle} kind={kind} dark={dark} />
        </article>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Gallery />);
