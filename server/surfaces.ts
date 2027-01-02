import { defaultAccess, type CanInteract } from "../shared/preferences";
import { assemble, composeInput, validateSceneAnswer, type Compose } from "../shared/scene";
import { validateAnswer } from "../shared/answers";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { matches, type Scope } from "../shared/task";
import {
  SURFACE,
  PREFIX,
  answerBody,
  answerSchema,
  surfaceSchema,
  renderInput,
  type Answer,
  type Surface,
  type Render,
} from "../shared/surfaces";

type PaseoApi = PluginHandlerContext["paseo"];

export class Surfaces {
  private locks = new Map<string, Promise<void>>();
  constructor(
    private timeout = 10000,
    private allowed: CanInteract = defaultAccess,
  ) {}
  private async serial<T>(scope: Scope, fn: () => Promise<T>) {
    const key = JSON.stringify([scope.workspaceId, scope.agentId, scope.taskId]);
    const work = (this.locks.get(key) ?? Promise.resolve()).then(fn);
    const after = work.then(
      () => {},
      () => {},
    );
    this.locks.set(key, after);
    try {
      return await work;
    } finally {
      if (this.locks.get(key) === after) this.locks.delete(key);
    }
  }
  private async open(paseo: PaseoApi, scope: Scope) {
    const ref = paseo.agents.ref(scope.agentId);
    const agent = (await ref.refresh())?.agent;
    if (
      !agent ||
      agent.id !== scope.agentId ||
      agent.workspaceId !== scope.workspaceId ||
      agent.archivedAt ||
      !(await this.allowed(agent.metadata ?? {}, scope.workspaceId))
    )
      throw Error("请回到已启用的原会话");
    const key = PREFIX + scope.taskId;
    const raw = agent.metadata?.[key];
    const current = raw == null ? null : surfaceSchema.parse(raw);
    if (current && !matches(current, scope)) throw Error("界面归属不匹配");
    async function save(next: Surface | null) {
      await ref.setMetadata({ [key]: next });
    }
    return { ref, current, save };
  }
  async render(paseo: PaseoApi, scope: Scope, raw: Render) {
    return this.write(paseo, scope, renderInput.parse(raw));
  }
  async compose(paseo: PaseoApi, scope: Scope, raw: Compose) {
    return this.write(paseo, scope, composeInput.parse(raw));
  }
  private write(paseo: PaseoApi, scope: Scope, input: Compose | Render) {
    return this.serial(scope, async () => {
      if (input.surfaceId !== scope.taskId || JSON.stringify(input).length > 98000)
        throw Error("界面标识不匹配或内容超过 98,000 字符");
      const { ref, current, save } = await this.open(paseo, scope);
      if (input.expectedVersion !== current?.version)
        throw Error(
          current
            ? "界面已更新。当前版本 " + current.version
            : "没有对应版本，界面尚未创建。首次创建请删除 expectedVersion 字段后重试。",
        );
      const prior = current?.widgets[0];
      const scene = prior?.kind === "scene" ? prior : undefined;
      const confirmed =
        scene && current?.delivery ? validateSceneAnswer(scene, current.delivery.values) : undefined;
      const version = (current?.version ?? 0) + 1;
      const content = "nodes" in input ? [assemble(scene, input, version, confirmed)] : input.widgets;
      const next = surfaceSchema.parse({
        agentId: scope.agentId,
        workspaceId: scope.workspaceId,
        taskId: scope.taskId,
        version,
        widgets: content,
        delivery: null,
        at: Date.now(),
      });
      await save(next);
      if (!current)
        try {
          await ref.timeline.append({
            type: "plugin",
            id: "iui-surface-" + scope.taskId,
            kind: SURFACE,
            version: 1,
            data: { ...scope },
          });
        } catch (e) {
          await save(null);
          throw e;
        }
      return next;
    });
  }
  async answer(paseo: PaseoApi, raw: Answer) {
    const input = answerSchema.parse(raw);
    const { first, reserved } = await this.serial(input, async () => {
      const { current, save } = await this.open(paseo, input);
      const widget = current?.widgets[input.index];
      if (!current || current.version !== input.version || !widget || widget.kind === "app")
        throw Error("当前版本不可提交，请核对最新内容");
      validateAnswer(widget, input.values);
      if (current.delivery) {
        const previous = current.delivery;
        if (
          previous.requestId !== input.requestId ||
          previous.index !== input.index ||
          Object.keys(previous.values).length !== Object.keys(input.values).length ||
          Object.entries(input.values).some(
            ([key, value]) => JSON.stringify(previous.values[key]) !== JSON.stringify(value),
          )
        )
          throw Error("本版已提交，请等待原会话更新");
        return { first: false, reserved: current };
      }
      const reserved: Surface = {
        ...current,
        delivery: {
          requestId: input.requestId,
          index: input.index,
          values: input.values,
          phase: "sending",
        },
      };
      await save(reserved);
      return { first: true, reserved };
    });
    if (!first) return reserved;
    let phase: "sent" | "uncertain" = "sent";
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        paseo.agents.ref(input.agentId).send(answerBody(reserved, input), {
          messageId:
            "iui-answer-" +
            input.taskId.length +
            "-" +
            input.taskId +
            "-" +
            input.version +
            "-" +
            input.requestId,
          activeTurnBehavior: "queue",
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(Error("等待超时")), this.timeout);
        }),
      ]);
    } catch {
      phase = "uncertain";
    } finally {
      clearTimeout(timer);
    }
    return this.serial(input, async () => {
      const { current, save } = await this.open(paseo, input);
      if (!current) throw Error("未找到界面");
      if (current.version !== input.version || current.delivery?.requestId !== input.requestId)
        return current;
      const next = { ...current, delivery: { ...current.delivery, phase } };
      await save(next);
      return next;
    });
  }
}
