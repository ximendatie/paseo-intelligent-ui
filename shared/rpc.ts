import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { scopeSchema, submitSchema, draftSchema, taskSchema } from "./task";
export const readRpc = defineRpc({ name: "iui_read", input: scopeSchema, output: taskSchema });
export const submitRpc = defineRpc({ name: "iui_submit", input: submitSchema, output: taskSchema });
export const draftRpc = defineRpc({ name: "iui_draft", input: draftSchema, output: taskSchema });
export const events = defineSubscription({ name: "iui_changes", input: scopeSchema, event: taskSchema });
