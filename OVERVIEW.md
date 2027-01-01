Ask your agent to turn a question into a card you can change in the conversation. Drag a stay on a schedule to recalculate the cost, select a date range on a line chart, or choose a store on a bar chart to see its numbers.

## Try it in one conversation

With an idle agent in a workspace, run `/iui-on`. This reloads that agent's session with the plugin tools. Try asking:

> Compare a plan that costs $360 plus $38 per seat each month with one that costs $68 per seat. Use iui_compose to give me a seat slider and show how much I save per year.

Keep one set of values for comparison while you adjust another. Preview your choices before sending them back to the agent. The agent can update the same card. For a failed test report, ask to select individual tests for a rerun. The agent needs access to your test runner and must report the outcome.

Run `/iui-off` when the agent is idle to reload without these tools. Other conversations stay unchanged.

## Requirements and limitations

- Requires a workspace agent that accepts Paseo tools. Use daemon 0.22.x from 0.22.4 and app 0.22.x from 0.22.4 or 0.23.x from 0.23.2. No additional account, key or software is required by the plugin.
- Tested with macOS desktop web assets and narrow browser layouts. Native mobile behavior is unverified. Built-in controls and tool guidance are primarily in Simplified Chinese. Agents can supply labels and content in other languages.
- Allow the plugin on the host and client if prompted. Submitting answers requires permission to use plugin RPCs and send messages in that session. A test request does not run shell commands through this plugin.

## Data and permissions

The plugin reads and updates agent metadata and adds timeline entries. Card definitions, confirmed values, test details, test selections and results can persist with the session. Turning the tools off leaves existing records in place. Prompts, tool inputs and results, and confirmed messages can reach your configured agent provider. Remove secrets from reports and avoid sensitive inputs.

An optional HTML card can contain agent-generated JavaScript. Review its source before starting it. It runs only on request in a Paseo frame with empty resource and connection allowlists and no answer channel.
