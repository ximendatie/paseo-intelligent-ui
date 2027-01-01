import { editable, matches, type Draft, type Receipt, type Submit, type Task } from "./task";

function checkSelection(task: Task, input: Submit | Draft) {
  if (!matches(task, input)) throw Error("任务与会话不匹配，请回原会话刷新");
  if (input.version !== task.version) throw Error("版本已变化，请刷新并核对最新结果");
  if (!editable(task)) throw Error("已有请求等待回执，请刷新进度");
  const ids = new Set(task.tests.filter((t) => t.status === "failed").map((t) => t.id));
  if (input.selected.some((id) => !ids.has(id)) || new Set(input.selected).size !== input.selected.length)
    throw Error("请重新选择仍失败且不重复的测试");
}

export function saveDraft(task: Task, input: Draft): Task {
  checkSelection(task, input);
  if (input.revision !== task.draft.revision) throw Error("其他设备已修改草稿，请核对选择");
  return { ...task, draft: { revision: input.revision + 1, selected: input.selected } };
}

// The original object is an acknowledged replay. Never send the message again.
export function reserve(task: Task, input: Submit, now = Date.now()): Task {
  const prior = task.history.find((r) => r.requestId === input.requestId);
  if (prior) {
    if (
      matches(task, input) &&
      prior.base === input.version &&
      prior.selected.length === input.selected.length &&
      prior.selected.every((id, i) => id === input.selected[i])
    )
      return task;
    throw Error("请求编号已用于其他选择，请重新预览");
  }
  checkSelection(task, input);
  if (task.draft.revision !== input.revision) throw Error("草稿已变化，请核对最新选择");
  if (!input.selected.length) throw Error("请至少选择一项");
  const request = { requestId: input.requestId, at: now, base: input.version, selected: input.selected };
  return {
    ...task,
    phase: "sending",
    error: null,
    request,
    history: [...task.history, request],
    version: task.version + 1,
    draft: { revision: task.draft.revision + 1, selected: [] },
  };
}

export function receive(task: Task, receipt: Receipt, now = Date.now()): Task {
  const { phase, results, source, error } = receipt;
  if (
    !task.request ||
    task.taskId !== receipt.taskId ||
    task.request.requestId !== receipt.requestId ||
    task.version !== receipt.version ||
    editable(task)
  )
    throw Error("回执中的任务号、请求号或版本已过期，已保留当前结果");
  const next = { ...task, version: task.version + 1, phase };
  if (phase === "running") {
    if (results || source || error || task.phase === "running") throw Error("启动回执无效");
    return next;
  }
  if (phase === "error") {
    if (!error || results || source) throw Error("请说明未能重跑的原因");
    return {
      ...next,
      error,
      draft: { revision: task.draft.revision + 1, selected: task.request.selected },
    };
  }
  const ids = task.request.selected;
  const byId = new Map(results?.map((t) => [t.id, t]));
  if (
    error ||
    !source?.trim() ||
    !results ||
    results.length !== ids.length ||
    byId.size !== ids.length ||
    ids.some((id) => !byId.has(id))
  )
    throw Error("需要结果来源，每个已选用例须有且仅有一条结果");
  return {
    ...next,
    tests: task.tests.map((test) => {
      const update = byId.get(test.id);
      if (!update) return test;
      const { log: _old, ...base } = test;
      return { ...base, ...update, source, at: now, round: task.history.length };
    }),
  };
}
