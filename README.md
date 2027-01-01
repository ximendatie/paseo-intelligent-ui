# Paseo Intelligent UI

[English overview](OVERVIEW.md) · [简体中文介绍](OVERVIEW.zh-CN.md)

Build a chart, move dates on a schedule or compare two prices inside a Paseo conversation. The agent can revise the card after you confirm a choice.

![Interactive sales charts for an example store](assets/weekly.png)

## Try the first release

Use a Paseo 0.22.x daemon starting at 0.22.4 and a 0.22.x app starting at 0.22.4 or a 0.23.x app starting at 0.23.2. The agent must support Paseo tools. To install the tagged Git source directly on a test host, run:

```sh
paseo plugin add git:ximendatie/paseo-intelligent-ui --ref v0.1.0
```

Allow the plugin when prompted. In an idle workspace conversation, run `/iui-on` and ask the agent to compare two monthly plans using `iui_compose`. Use `/iui-off` to stop adding the tools. Both commands reload the current agent session. No global Markdown renderer or system prompt is added.

Built-in instructions and controls are primarily in Simplified Chinese. The English chart above uses agent-supplied labels. All screenshots show sample data in the plugin's local component preview. The preview simulates submission. In a live session, a confirmed choice goes to the original agent.

## 在会话中试用

等会话空闲时输入 `/iui-on`，再把下面任意一句发给支持工具的 Agent。输入 `/iui-off` 可停用。开关只重新加载当前会话。

- 用 `iui_compose` 设计京都住宿计划，按每晚 720 元试算。让我拖动甘特条调整日期，让日历、晚数和预算联动。
- 用 `iui_compose` 把我提供的门店周报做成折线图和柱状图。框选日期、点选门店时，更新销售额和日均值。
- 根据这份测试报告，用 `iui_failures` 让我勾选用例。等我确认后只重跑选中的测试，再用 `iui_receipt` 把实际结果写回原卡片。

![行程和预算联动](assets/planner.png)

<details>
<summary>门店营收与失败测试示例</summary>

![选取日期范围和门店](assets/analytics.png)
![只请求重跑选中的用例](assets/failures.png)

</details>

## Tools and data

- `iui_catalog` provides the supported types, schemas and examples. Use `kind: "scene"` to discover the layout, input, formula and chart nodes.
- `iui_compose` assembles a card from nodes and can patch a previous version. `iui_render` handles one to six widgets from the [22 built-in types](shared/surfaces.ts).
- `iui_failures` accepts a report with up to 30 failed cases. `iui_receipt` records the agent's result against the original task and request. The agent needs its own permission to run tests.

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

Open `artifacts/linked.html`, `artifacts/composition.html`, `artifacts/gallery.html` or `artifacts/preview.html` for offline examples. Browser tests use Chrome. The optional host checks use temporary homes. The desktop checks use the web assets of Paseo 0.23.2 on macOS. Narrow viewport tests do not cover physical phones.

The optional `test:coexist` harness reads specific locally installed plugin snapshots for isolated testing. The optional `test:live` family starts a separate local Ollama process with existing Qwen weights and a constrained test provider. Neither is required to build, install or use this plugin.

## Sample assets

The offline map uses simplified [Natural Earth data](https://www.naturalearthdata.com/about/terms-of-use/). The four embedded sample photos are from [Unsplash](https://unsplash.com/license). Their source URLs are listed in [client/photos.ts](client/photos.ts).
