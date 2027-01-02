import { useSettings, type PluginClientContext } from "@getpaseo/plugin/client";
import { Markdown } from "@getpaseo/plugin/client/ui";
import { preferences } from "../shared/preferences";
import { fromTheme } from "./kit";
import { legacyData, legacyKind, legacyTransformer } from "./legacy-timeline";
import { LegacyMessage } from "./legacy-view";

export function registerLegacy(client: PluginClientContext) {
  const removeRenderer = client.addTimelineRenderer({
    kind: legacyKind,
    version: 1,
    schema: legacyData,
    Component({ item, theme }) {
      const settings = useSettings(preferences);
      if (settings.status === "ready" && !settings.values.legacy) {
        return <Markdown>{item.data.text}</Markdown>;
      }
      return (
        <LegacyMessage
          {...item.data}
          c={fromTheme(theme)}
          markdown={(text) => <Markdown>{text}</Markdown>}
        />
      );
    },
  });
  const removeTransformer = client.addTimelineTransformer(legacyTransformer);
  return () => {
    void removeTransformer();
    void removeRenderer();
  };
}
