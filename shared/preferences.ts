import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { ENABLED } from "./task";

export const MODE = "muzhi.iui.mode";
export const modes = ["text", "quiet", "smart", "rich"] as const;
export const modeSchema = z.enum(modes);
export type Mode = z.infer<typeof modeSchema>;
export const labels: Record<Mode, string> = {
  text: "纯文字",
  quiet: "克制",
  smart: "智能",
  rich: "丰富",
};
export const modeHelp: Record<Mode, string> = {
  text: "只用文字回答，停用交互工具。",
  quiet: "明确要求或需要确认时使用。",
  smart: "按需展示，简单问题直接回答。",
  rich: "优先展示图表、对比和试算。",
};
const workspaceKey = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .refine((k) => !Object.hasOwn(Object.prototype, k));
export const settingsSchema = z.object({
  mode: modeSchema.default("smart"),
  workspaces: z.record(workspaceKey, modeSchema).default({}),
  legacy: z.boolean().default(true),
});
export const preferences = defineSettings({
  id: "display",
  scope: "host",
  version: 1,
  schema: settingsSchema,
});
export type Preferences = z.infer<typeof settingsSchema>;
export const defaults = settingsSchema.parse({});
export type Metadata = Readonly<Record<string, unknown>>;

export function sessionMode(data: Metadata): Mode | undefined {
  if (data[ENABLED] === false) return "text";
  const selected = modeSchema.safeParse(data[MODE]);
  if (selected.success) return selected.data;
  // v0.1 stored true for an explicit opt-in, and deleted the key on opt-out.
  if (data[ENABLED] === true) return "smart";
  if (data[ENABLED] != null || data[MODE] != null) return "text";
}
export function resolveMode(data: Metadata, workspace: string, prefs = defaults): Mode {
  if (!workspace) return "text";
  return (
    sessionMode(data) ??
    (Object.hasOwn(prefs.workspaces, workspace) ? prefs.workspaces[workspace]! : prefs.mode)
  );
}
export function modePatch(mode: Mode | "inherit") {
  return {
    [ENABLED]: mode === "inherit" ? null : mode !== "text",
    [MODE]: mode === "inherit" ? null : mode,
  };
}
export type CanInteract = (data: Metadata, workspace: string) => Promise<boolean>;
export const defaultAccess: CanInteract = async (data, workspace) =>
  resolveMode(data, workspace) !== "text";

export const openState = z.object({
  mode: modeSchema,
  tools: z.array(z.string()),
  guided: z.boolean(),
  capable: z.boolean(),
});
export type OpenState = z.infer<typeof openState>;
export const stateRpc = defineRpc({
  name: "iui_open_state",
  input: z.strictObject({ agentId: z.string().min(1).max(256), workspaceId: workspaceKey }),
  output: openState.nullable(),
});
