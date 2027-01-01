import { editable, matches, type Scope, type Draft, type Submit, type Task } from "../shared/task";

export interface Transport {
  read(key: Scope): Promise<Task>;
  save(input: Draft): Promise<Task>;
  submit(input: Submit): Promise<Task>;
}
type State = {
  task?: Task;
  selected: string[];
  preview?: Submit;
  busy: boolean;
  error?: string;
  conflict?: string;
  dirty: boolean;
};
const equal = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => b[i] === id);
const cache = new Map<string, Draft>();
function bounded<T>(job: Promise<T>, timeout = 9000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Error("连接超时")), timeout);
  });
  return Promise.race([job, limit]).finally(() => clearTimeout(timer));
}

// Keep unacknowledged edits across timeline virtualization. Confirmed drafts live with the agent.
export class Session {
  private state: State = { selected: [], busy: false, dirty: false };
  private listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private saving?: Draft;
  private key: string;
  constructor(
    private scope: Scope,
    private rpc: Transport,
    host: string,
  ) {
    this.key = JSON.stringify([host, scope.agentId, scope.workspaceId, scope.taskId]);
  }
  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }
  accept = (next: Task) => {
    if (!matches(next, this.scope)) return;
    const { task, preview, dirty, selected } = this.state;
    const saved = cache.get(this.key);
    if (
      task &&
      (next.version < task.version ||
        (next.version === task.version &&
          (next.draft.revision < task.draft.revision ||
            (next.phase === "sending" && task.phase !== "sending"))))
    )
      return;
    const local = task ? selected : (saved?.selected ?? next.draft.selected);
    const mySave =
      this.saving &&
      this.saving.version === next.version &&
      next.draft.revision === this.saving.revision + 1 &&
      equal(this.saving.selected, next.draft.selected);
    const shifted = (task?.version ?? saved?.version ?? next.version) !== next.version;
    const remote =
      (task?.draft.revision ?? saved?.revision ?? next.draft.revision) !== next.draft.revision && !mySave;
    const mine = preview && next.request?.requestId === preview.requestId;
    const changed = shifted || remote;
    if (
      changed &&
      !mine &&
      (dirty || preview || (!task && saved) || (task && selected.length && editable(task))) &&
      (shifted || !equal(local, next.draft.selected))
    ) {
      clearTimeout(this.timer);
      const from = task?.version ?? saved?.version;
      const diff = next.tests.filter((t) =>
        task?.tests.some((old) => old.id === t.id && old.status !== t.status),
      );
      const info = diff.length
        ? diff.map((t) => t.name + (t.status === "passed" ? " 已通过" : " 仍失败")).join("、")
        : "最新选择 " +
          ((next.request && !editable(next) ? next.request.selected : next.draft.selected).join("、") ||
            "无");
      this.set({
        task: next,
        selected: local,
        preview: undefined,
        dirty: true,
        conflict:
          (shifted ? "任务已更新 v" + from + " → v" + next.version : "其他设备已修改草稿") +
          "。" +
          info +
          "。请重新核对。",
      });
      return;
    }
    if (this.state.conflict && !mine) {
      this.set({ task: next });
      return;
    }
    const keep = !mine && (dirty || (!task && !!saved)) && !equal(local, next.draft.selected);
    if (!keep) cache.delete(this.key);
    this.set({
      task: next,
      selected: keep ? local : next.draft.selected,
      dirty: keep,
      preview:
        mySave && preview ? { ...preview, revision: next.draft.revision } : changed ? undefined : preview,
      error: undefined,
    });
  };
  refresh = async () => {
    try {
      this.accept(await bounded(this.rpc.read(this.scope)));
    } catch {
      this.set({ error: "暂时无法读取原任务。请检查连接、会话权限并刷新。", preview: undefined });
    }
  };
  choose = (ids: string[]) => {
    const { task, busy, conflict } = this.state;
    if (!task || !editable(task) || busy || conflict) return;
    const selected = task.tests
      .filter((t) => t.status === "failed" && ids.includes(t.id))
      .map((t) => t.id);
    cache.set(this.key, {
      ...this.scope,
      version: task.version,
      revision: task.draft.revision,
      selected,
    });
    this.set({ selected, dirty: true, preview: undefined });
    clearTimeout(this.timer);
    this.timer = setTimeout(this.flush, 320);
  };
  private flush = async () => {
    const { task, dirty, conflict, selected, busy } = this.state;
    if (!task || !dirty || !editable(task) || conflict || busy || this.saving) return;
    this.saving = { ...this.scope, version: task.version, revision: task.draft.revision, selected };
    let ok = false;
    try {
      this.accept(await bounded(this.rpc.save(this.saving)));
      ok = true;
    } catch {
      await this.refresh();
      if (this.state.dirty && !this.state.conflict)
        this.set({ error: "草稿在本机，尚未同步。请刷新后确认选择。", preview: undefined });
    } finally {
      this.saving = undefined;
      if (ok && this.state.dirty && !this.state.conflict) void this.flush();
    }
  };
  resolve = (local: boolean) => {
    const { task, selected } = this.state;
    if (!task) return;
    cache.delete(this.key);
    this.set({ conflict: undefined, error: undefined, selected: task.draft.selected, dirty: false });
    if (local && editable(task)) this.choose(selected);
  };
  cancel = () => {
    if (!this.state.busy) this.set({ preview: undefined });
  };
  review = () => {
    const { task, selected, busy, conflict, error } = this.state;
    if (task && editable(task) && selected.length && !busy && !conflict && !error) {
      this.set({
        preview: {
          ...this.scope,
          selected,
          version: task.version,
          revision: task.draft.revision,
          requestId: "r" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12),
        },
      });
      void this.flush();
    }
  };
  confirm = async () => {
    const { preview, busy, task } = this.state;
    if (!preview || busy || this.state.dirty || task?.version !== preview.version) return;
    this.set({ busy: true });
    clearTimeout(this.timer);
    try {
      this.accept(await bounded(this.rpc.submit(preview), 15000));
    } catch {
      await this.refresh();
      if (!this.state.conflict && this.state.task?.version === preview.version)
        this.set({ error: "未确认送达，选择已保留。请先刷新核对，系统不会自动重发。" });
    } finally {
      this.set({ busy: false, preview: undefined });
    }
  };
}
