# Paseo Intelligent UI

[English overview](OVERVIEW.md) · [简体中文介绍](OVERVIEW.zh-CN.md)

Move dates on a schedule, explore a chart or compare prices inside a Paseo conversation. Confirm a choice and the agent can update the same card.

**v0.2.0 starts in Smart mode.** Interactive workspace agents can offer a card when it helps. For text only, select **纯文字** above the composer or run `/iui-off` while idle.

![Interactive sales charts for an example store](assets/weekly.png)

## Install v0.2.0

Use a Paseo 0.22.x daemon from 0.22.4 and a 0.22.x app from 0.22.4 or 0.23.x app from 0.23.2. Choose a workspace agent that accepts Paseo tools. The [marketplace](https://paseo.sh/plugins/ximendatie/muzhi-intelligent-ui) follows the reviewed commit. To install this exact release from Git, run the command below.

```sh
paseo plugin add git:ximendatie/paseo-intelligent-ui --ref v0.2.0
```

Allow the plugin on the host and client when prompted. Open an interactive workspace conversation and ask the agent to compare two monthly plans with a team-size slider. In an existing session, wait until it is idle and use `/iui-refresh` to refresh the tools.

Built-in instructions and controls are primarily in Simplified Chinese. The English chart above uses agent-supplied labels. All screenshots show sample data in the plugin's local component preview. The preview simulates submission. In a live session, a confirmed choice goes to the original agent.

## Display preferences in v0.2.0

Open the **UI** control above the composer. Its label shows the current preference, initially **UI · 智能**. A session choice overrides the workspace choice, which overrides the host default. Choose **跟随默认** to inherit from the next level.

- **Smart · 智能** is the default. Simple questions get a text response. The agent can offer a chart, schedule or calculator when it helps.
- **Quiet · 克制** favors text unless you ask for a visual or need to confirm a choice.
- **Rich · 丰富** favors a compact interactive view for comparisons, plans and data.
- **Text · 纯文字** removes this plugin’s tools on reload and blocks new submissions. Existing records remain visible.

Session changes reload the current agent. Wait for the session and its background work to finish. Use `/iui-on` for Smart, `/iui-off` for Text or `/iui-auto` to inherit. Host and workspace defaults take effect on the next session load. Run `/iui-refresh` or select **刷新当前会话工具** to reload without changing preferences.

**Upgrading from v0.1.0** preserves an explicit opt-in as Smart. The old `/iui-off` deleted the setting, so those sessions inherit defaults just like sessions with no previous choice. Run `/iui-off` again after upgrading to keep a specific session in Text mode.

Only interactive workspace sessions receive the available tools. When a session opens, the plugin adds brief guidance if the provider supports it. Providers may reject tools or guidance, and the agent decides when to use a tool. The panel reports what the plugin offered the last time the session opened.

## 在会话中试用

v0.2.0 默认「智能」，可以直接提问。点输入框上方的 UI 按钮切换展示方式。已有会话可在空闲时用 `/iui-refresh` 刷新工具。旧版 `/iui-off` 未留下停用记录，升级后要保持纯文字，请再执行一次。详见[中文介绍](OVERVIEW.zh-CN.md)。

- 用 `iui_compose` 设计京都住宿计划，按每晚 720 元试算。让我拖动甘特条调整日期，让日历、晚数和预算联动。
- 用 `iui_compose` 把我提供的门店周报做成折线图和柱状图。框选日期、点选门店时，更新销售额和日均值。
- 根据这份测试报告，用 `iui_failures` 让我勾选用例。等我确认后只重跑选中的测试，再用 `iui_receipt` 把实际结果写回原卡片。

![行程和预算联动](assets/planner.png)

<details>
<summary>门店营收与失败测试示例</summary>

![选取日期范围和门店](assets/analytics.png)
![只请求重跑选中的用例](assets/failures.png)

</details>

## Tools and data in v0.2.0

- `iui_catalog` provides the supported types, schemas and examples. Use `kind: "scene"` to discover the layout, input, formula and chart nodes.
- `iui_compose` assembles a card from nodes and can patch a previous version. `iui_render` handles one to six widgets from the [29 built-in types](shared/surfaces.ts). The seven new read-only types are information cards, lists, tables, comparison tables, flowcharts, code snippets and file references.
- `iui_failures` accepts a report with up to 30 failed cases. `iui_receipt` records the agent's result against the original task and request. The agent needs its own permission to run tests.

New cards use validated tool data and dedicated timeline entries. Older GenUI replies can contain literal `Card(...)` calls. **兼容旧版消息** is enabled by default and independent of display mode. It previews supported static content inside explicit assistant `ui` fences. Unsupported content and old `app` blocks get a folded source preview. This preview never runs code, opens files, loads URLs or sends answers. Turn it off in plugin settings to show the original Markdown. The stored message stays intact. Another active renderer can take precedence for these messages.

The daemon checks the agent, workspace and version before saving. It records a request before sending a message. If delivery is uncertain, check the conversation before taking another action. Comparison values are local to the client. Session metadata can retain card contents, test drafts, confirmed values and results after the tools are disabled.

Prompts, tool data and confirmed answers may reach the configured agent provider. Redact logs before use. Optional generated HTML runs only after manual launch in a Paseo frame with empty resource and connection allowlists and no submission bridge. Review the source first.

## Development

Paseo loads TypeScript from the repository root and supplies the runtime libraries. Development was tested with Node 26, npm 11 and a global `@getpaseo/cli@0.22.4` on macOS.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
npm run gallery
npm run preview
```

Open `artifacts/linked.html`, `artifacts/composition.html`, `artifacts/gallery.html` or `artifacts/preview.html` for offline examples. Browser tests use Chrome. The optional `npm run test:migration` checks preference changes, refresh and historical messages with a simulated agent in a temporary home and the web assets of the installed Paseo app on macOS. Narrow viewport checks leave native phone behavior unverified.

The optional `test:coexist` harness reads specific locally installed plugin snapshots for isolated testing. The optional `test:live` family starts a separate local Ollama process with existing Qwen weights and a constrained test provider. Neither is required to build, install or use this plugin.

## Sample assets

The offline map uses simplified [Natural Earth data](https://www.naturalearthdata.com/about/terms-of-use/). The four embedded sample photos are from [Unsplash](https://unsplash.com/license). Their source URLs are listed in [client/photos.ts](client/photos.ts).
