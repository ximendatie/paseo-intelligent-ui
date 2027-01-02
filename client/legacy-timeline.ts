import type { PluginTimelineTransformerContribution } from "@getpaseo/plugin/client";
import { z } from "zod";
import { isLegacyCandidate } from "../shared/legacy";

export const legacyKind = "iui-legacy-message";
export const legacyData = z.strictObject({
  text: z.string(),
  phase: z.enum(["streaming", "complete"]),
});

// Paseo uses the first matching transformer. Keep this a fallback for explicit
// assistant fences only. No mutation of the source message or agent metadata.
export const legacyTransformer: PluginTimelineTransformerContribution<"assistant_message"> = {
  id: "iui-legacy-assistant",
  query: { itemType: "assistant_message" },
  transform({ item, phase }) {
    if (item.type !== "assistant_message" || !isLegacyCandidate(item.text, phase)) return;
    // Store only source text, not an untrusted precomputed render tree.
    return {
      items: [{ type: "plugin", kind: legacyKind, version: 1, data: { text: item.text, phase } }],
    };
  },
};
