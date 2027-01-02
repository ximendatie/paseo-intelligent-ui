Drag dates on a schedule to recalculate your budget, select a range on a chart or choose failed tests to rerun. Preview your selection and confirm to send it to the original conversation. The agent can update the same card.

## Try it in one conversation

Allow the plugin on the host and client. Open a workspace conversation with an agent that supports Paseo tools. Smart mode is on by default. Try asking the agent a question like this.

> Compare two monthly plans. One costs $360 plus $38 per person and the other costs $68 per person. Give me a slider for team size and show how much I save per year.

## Choose when to show cards

Open **UI · 智能** above the composer to choose a display mode. **Smart** (智能) is the default and favors text for simple questions. **Quiet** (克制) reserves visuals for explicit requests and confirmations. **Rich** (丰富) favors a compact card for data and plans. **Text** (纯文字) disables this plugin’s tools and submissions.

Session settings override workspace settings, which override the host default. Use `/iui-on` for Smart, `/iui-off` for Text or `/iui-auto` to inherit. Session changes trigger a reload. Workspace and host changes apply at the next load. When the session and background tasks are idle, use `/iui-refresh` to apply them now.

**Upgrading from v0.1.0** keeps previous opt-ins in Smart mode. The old `/iui-off` erased the preference, so those sessions inherit defaults along with previously unconfigured sessions. Run `/iui-off` again to keep a session in Text mode.

The agent can combine 29 types of widgets. Read-only views let you sort a table, compare differences, explore a flowchart or expand a code snippet. The separate **兼容旧版消息** setting defaults to on. It previews supported static content from GenUI-style assistant `ui` blocks, with folded source for unsupported content and old `app` blocks. Previews never run code, read files, fetch URLs or send answers. Turn this setting off to show original Markdown.

## Requirements and privacy

- Use a 0.22.x daemon from 0.22.4 with a 0.22.x app from 0.22.4 or a 0.23.x app from 0.23.2. Built-in controls are mainly in Simplified Chinese. Native mobile behavior is unverified.
- Providers may decline session guidance or tools. The agent decides when to show a card and needs its own permission to run tests.
- Submitting requires plugin RPC and session messaging permissions. Cards, test drafts, selections and results can remain in session metadata after disabling the tools. Prompts, tool data and confirmed messages may reach the configured provider. Remove secrets before sharing.
- New HTML cards can include agent-generated JavaScript. Review the source before manually launching one in a Paseo frame with empty resource and connection allowlists and no answer channel.
