import { defaultAccess, type CanInteract } from "../shared/preferences";
import {
  createTask,
  KIND,
  matches,
  message,
  taskKey,
  taskSchema,
  type Initial,
  type Receipt,
  type Scope,
  type Submit,
  type Task,
  type Draft,
} from "../shared/task";
import { receive, reserve, saveDraft } from "../shared/flow";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";

type PaseoApi = PluginHandlerContext["paseo"];
type Sink = (task: Task) => Promise<void>;

export class Tasks {
  constructor(
    private timeoutMs = 10000,
    private allowed: CanInteract = defaultAccess,
  ) {}
  private locks = new Map<string, Promise<void>>();
  private subscribers = new Map<string, Set<Sink>>();

  // Serialize read-modify-write per task, without holding a lock during model work.
  private async serial<T>(scope: Scope, work: () => Promise<T>) {
    const key = JSON.stringify([scope.agentId, scope.workspaceId, scope.taskId]);
    const before = this.locks.get(key) ?? Promise.resolve();
    const job = before.then(work);
    const after = job.then(
      () => {},
      () => {},
    );
    this.locks.set(key, after);
    try {
      return await job;
    } finally {
      if (this.locks.get(key) === after) this.locks.delete(key);
    }
  }

  private async open(paseo: PaseoApi, scope: Scope, writing = false) {
    const agent = paseo.agents.ref(scope.agentId);
    const snapshot = (await agent.refresh())?.agent;
    if (
      !snapshot ||
      snapshot.id !== scope.agentId ||
      snapshot.workspaceId !== scope.workspaceId ||
      snapshot.archivedAt
    )
      throw Error("原会话不可用或工作区不匹配");
    if (writing && !(await this.allowed(snapshot.metadata ?? {}, scope.workspaceId)))
      throw Error("请先在原会话开启 Intelligent UI");
    const key = taskKey(scope);
    const raw = snapshot.metadata?.[key];
    const task = raw === undefined ? null : taskSchema.parse(raw);
    if (task && !matches(task, scope)) throw Error("任务归属已变化");
    const save = async (next: Task) => {
      const checked = taskSchema.parse(next);
      await agent.setMetadata({ [key]: checked });
      const sinks = this.subscribers.get(JSON.stringify([scope.agentId, scope.workspaceId, scope.taskId]));
      for (const push of sinks ?? []) void push(checked).catch(() => sinks?.delete(push));
      return checked;
    };
    return { agent, task, save };
  }

  create(paseo: PaseoApi, scope: Scope, title: string, input: Initial) {
    return this.serial(scope, async () => {
      const { task, agent, save } = await this.open(paseo, scope, true);
      if (task) throw Error("任务号已经存在。请使用原任务回传结果，或为新的测试使用新编号");
      const next = createTask(scope, title, input);
      await save(next);
      try {
        await agent.timeline.append({
          type: "plugin",
          kind: KIND,
          version: 1,
          id: "iui-" + scope.taskId,
          data: { agentId: scope.agentId, workspaceId: scope.workspaceId, taskId: scope.taskId },
        });
      } catch (cause) {
        await agent.setMetadata({ [taskKey(scope)]: null });
        throw cause;
      }
      return next;
    });
  }

  private change(paseo: PaseoApi, scope: Scope, update?: (task: Task) => Task) {
    return this.serial(scope, async () => {
      const { task, save } = await this.open(paseo, scope, !!update);
      if (!task) throw Error("未找到该任务，请在原会话检查任务编号");
      const next = update?.(task) ?? task;
      return task === next ? task : save(next);
    });
  }
  read = (paseo: PaseoApi, scope: Scope) => this.change(paseo, scope);
  draft = (paseo: PaseoApi, input: Draft) => this.change(paseo, input, (t) => saveDraft(t, input));
  receipt = (paseo: PaseoApi, scope: Scope, input: Receipt) =>
    this.change(paseo, scope, (t) => receive(t, input));

  async submit(paseo: PaseoApi, input: Submit) {
    let first = false;
    const reserved = await this.change(paseo, input, (task) => {
      const next = reserve(task, input);
      first = next !== task;
      return next;
    });
    if (!first) return reserved;
    // Persist before calling send. A timeout can mean the message was already accepted.
    let phase: "sent" | "uncertain" = "sent";
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        paseo.agents.ref(reserved.agentId).send(message(input), {
          messageId: "iui-" + input.taskId.length + "-" + input.taskId + "-" + input.requestId,
          activeTurnBehavior: "queue",
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(Error("等待送达超时")), this.timeoutMs);
        }),
      ]);
    } catch {
      phase = "uncertain";
    } finally {
      clearTimeout(timer);
    }
    return this.change(paseo, input, (task) =>
      task.request?.requestId === input.requestId && task.phase === "sending" ? { ...task, phase } : task,
    );
  }

  async subscribe(paseo: PaseoApi, scope: Scope, push: Sink) {
    const key = JSON.stringify([scope.agentId, scope.workspaceId, scope.taskId]);
    return this.serial(scope, async () => {
      const { task } = await this.open(paseo, scope);
      if (!task) throw Error("任务不存在");
      await push(task);
      const sinks = this.subscribers.get(key) ?? new Set<Sink>();
      sinks.add(push);
      this.subscribers.set(key, sinks);
      return () => {
        sinks.delete(push);
        if (!sinks.size) this.subscribers.delete(key);
      };
    });
  }
}
