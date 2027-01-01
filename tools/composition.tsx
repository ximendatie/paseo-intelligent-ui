import { useState, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { ZodError } from "zod";
import { composeFailure } from "../shared/scene-errors";
import { Workspace } from "../client/workspace";
import { palette } from "../client/kit";
import { assemble, composeInput, validateSceneAnswer, type Compose, type Scene } from "../shared/scene";
import { type Surface } from "../shared/surfaces";
import { preflight } from "../shared/preflight";
import { linked } from "./linked-scenes";
import { demos, nextBatch } from "./scenes";
declare const LINKED: boolean;
const tabs = LINKED ? ["行程预算", "门店分析"] : ["团队订阅", "旅行预算", "分段生成"];
declare const GENERATED: { input: Compose; model: string } | null;
function Preview({ input, dark }: { input: Compose; dark: boolean }) {
  const [rev, setRev] = useState(0);
  const [scene, setScene] = useState<Scene>(() => assemble(undefined, composeInput.parse(input), 1));
  const [version, setVersion] = useState(1);
  const [delivery, sent] = useState<Surface["delivery"]>(null);
  const [source, show] = useState(false);
  const [draft, write] = useState("");
  const [error, fail] = useState("");
  const [diagnostic, comment] = useState("");
  function load(s: Scene, v: number) {
    setScene(s);
    setVersion(v);
    sent(null);
    fail("");
    show(false);
  }
  function reset() {
    load(assemble(undefined, composeInput.parse(input), 1), 1);
    setRev((r) => r + 1);
  }
  function save(checkOnly = false) {
    comment("");
    try {
      if (draft.length > 98000) throw Error("定义超过 98,000 字符");
      const parsed = composeInput.parse({ ...JSON.parse(draft), surfaceId: input.surfaceId });
      const next = assemble(undefined, parsed, version + 1);
      if (checkOnly) {
        const { checked, exhaustive } = preflight(next);
        comment(
          (exhaustive ? "已遍历全部 " : "已抽检 ") +
            checked +
            " 组输入。未发现计算或结构错误，原界面未改动。",
        );
        fail("");
        return;
      }
      load(next, version + 1);
    } catch (e) {
      if (e instanceof ZodError) {
        fail(composeFailure(e));
      } else {
        fail(
          "未应用修改。" +
            (e instanceof SyntaxError
              ? "请检查 JSON 格式。"
              : draft.length > 98000
                ? "定义超过 98,000 字符。"
                : composeFailure(e)),
        );
      }
    }
  }
  function inspect() {
    comment("");
    write(JSON.stringify({ title: scene.title, nodes: scene.nodes }, null, 2));
    fail("");
    show(!source);
  }
  const surface: Surface = {
    agentId: "preview",
    taskId: input.surfaceId,
    workspaceId: "examples",
    version,
    widgets: [scene],
    delivery,
    at: 1,
  };
  return (
    <>
      {input === demos[2] && (
        <div className="replay">
          <span>{scene.complete ? "内容已补齐，人数保持不变。" : "先调整人数，再补上图表与建议。"}</span>
          <button
            type="button"
            className="solid"
            onClick={() => (scene.complete ? reset() : load(assemble(scene, nextBatch, 2), 2))}
          >
            {scene.complete ? "重新演示" : "补上图表"}
          </button>
        </div>
      )}
      <Workspace
        preview
        host={"composition-" + rev}
        surface={surface}
        c={palette(dark)}
        send={async (input) => {
          validateSceneAnswer(scene, input.values);
          const message = {
            requestId: input.requestId,
            index: 0,
            values: input.values,
            phase: "sent" as const,
          };
          sent(message);
          return { ...surface, delivery: message };
        }}
      />
      <footer>
        <span>示例数据 · 确认仅在本页模拟</span>
        <div className="actions">
          <button type="button" onClick={inspect}>
            {source ? "收起定义" : "编辑界面"}
          </button>
          <button type="button" onClick={reset}>
            重新体验
          </button>
        </div>
      </footer>
      {source && (
        <section className="edit">
          <label htmlFor="def">修改布局或计算公式，应用后会从初始值开始。</label>
          <textarea
            id="def"
            spellCheck={false}
            value={draft}
            onChange={(e) => {
              write(e.currentTarget.value);
              comment("");
              fail("");
            }}
          />
          {error && <p role="alert">{error}</p>}
          {diagnostic && <p role="status">{diagnostic}</p>}
          <div className="actions">
            <button type="button" onClick={inspect}>
              取消
            </button>
            <button type="button" onClick={() => save(true)}>
              检查定义
            </button>
            <button type="button" className="solid" onClick={() => save()}>
              应用更改
            </button>
          </div>
        </section>
      )}
    </>
  );
}
function App() {
  const [idx, pick] = useState(0),
    [dark, set] = useState(false);
  const c = palette(dark);
  return (
    <div
      className="lab"
      style={
        {
          "--bg": c.bg,
          "--ink": c.ink,
          "--soft": c.soft,
          "--muted": c.muted,
          "--line": c.line,
          "--accent": c.accent,
          "--tint": c.tint,
          colorScheme: dark ? "dark" : "light",
        } as CSSProperties
      }
    >
      <header>
        <div className="brand">
          <svg width="26" height="26" viewBox="0 0 32 32" fill="var(--accent)" aria-hidden="true">
            <path d="M2 13a11 11 0 0 1 11-11h6v6A11 11 0 0 1 8 19H2z" />
            <path d="M13 24a11 11 0 0 1 11-11h6v6a11 11 0 0 1-11 11h-6z" opacity=".72" />
          </svg>
          Intelligent UI
        </div>
        <div className="actions">
          <a href={LINKED ? "composition.html" : "linked.html"}>{LINKED ? "更多试算" : "跨组件联动"} ↗</a>
          <a className="all" href="gallery.html">
            组件图鉴 ↗
          </a>
          <button type="button" aria-label={dark ? "浅色" : "深色"} onClick={() => set(!dark)}>
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="1.6"
            >
              <path
                d={
                  dark
                    ? "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"
                    : "M20 15a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z"
                }
              />
            </svg>
          </button>
        </div>
      </header>
      <main>
        {GENERATED ? (
          <div style={{ color: c.muted, fontSize: 13, textAlign: "center", marginBottom: 18 }}>
            {GENERATED.model} 生成 · 离线体验
          </div>
        ) : (
          <nav aria-label="交互示例">
            {tabs.map((name, i) => (
              <button key={name} type="button" aria-pressed={idx === i} onClick={() => pick(i)}>
                {name}
              </button>
            ))}
          </nav>
        )}
        <Preview key={idx} input={GENERATED?.input ?? (LINKED ? linked : demos)[idx]!} dark={dark} />
        <a className="more" href="gallery.html">
          组件图鉴 ↗
        </a>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
