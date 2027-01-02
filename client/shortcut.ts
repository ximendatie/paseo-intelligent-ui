import { defaults, resolveMode } from "../shared/preferences";
import { taskKey, taskSchema, type Scope, type Task } from "../shared/task";

// Only consider the current agent's own task data, without querying the daemon.
export function latestTask(
  metadata: Readonly<Record<string, unknown>>,
  agentId: string,
  workspaceId: string,
  prefs = defaults,
) {
  if (resolveMode(metadata, workspaceId, prefs) === "text") return;
  let latest: Task | undefined;
  let timestamp = -1;
  for (const key of Object.keys(metadata)) {
    if (!key.startsWith("muzhi.iui.v1.")) continue;
    const parsed = taskSchema.safeParse(metadata[key]);
    if (!parsed.success) continue;
    const task = parsed.data;
    if (key !== taskKey(task) || task.agentId !== agentId || task.workspaceId !== workspaceId) continue;
    const changed = Math.max(task.request?.at ?? 0, ...task.tests.map((t) => t.at));
    if (changed >= timestamp) {
      latest = task;
      timestamp = changed;
    }
  }
  return latest;
}

export function viewKey(host: string, scope: Scope) {
  return JSON.stringify([host, scope.workspaceId, scope.agentId, scope.taskId]);
}

// Paseo may fold tool output or virtualize old chat rows. Suppress the shortcut
// whenever the actual timeline renderer is mounted. No access to host DOM required.
const mounted = new Map<string, number>();
const listeners = new Set<() => void>();
export const hasRow = (key: string) => mounted.has(key);
export function watchRows(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function mountRow(key: string) {
  mounted.set(key, (mounted.get(key) ?? 0) + 1);
  listeners.forEach((fn) => fn());
  return () => {
    const remaining = (mounted.get(key) ?? 1) - 1;
    if (remaining) mounted.set(key, remaining);
    else mounted.delete(key);
    listeners.forEach((fn) => fn());
  };
}
