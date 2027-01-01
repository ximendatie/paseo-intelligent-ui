// Called only on a new definition, after the schema validates the layout and
// defaults. Loading an existing card or changing an input stays a single compute.
import { z } from "zod";
import { compileFormula, type Scalar } from "./formula";
import { dayIndex, isoDate } from "./dates";
import { snap } from "./metrics";
import { probeHints } from "./scene-errors";
import {
  allowed,
  byId,
  compute,
  isControl,
  LocatedError,
  type Control,
  type Inputs,
  type Part,
  type Scene,
} from "./scene";

type Domain = { samples: Scalar[]; all?: Scalar[] };

function domain(n: Control, limit: number): Domain {
  if (n.kind === "choice" || n.kind === "toggle") {
    const all = n.kind === "choice" ? n.options : [false, true];
    return { samples: all, all };
  }
  const start = n.kind === "date" ? dayIndex(n.min) : n.min;
  const end = n.kind === "date" ? dayIndex(n.max) : n.max;
  const step = n.kind === "date" ? 1 : n.step;
  const point = (x: number) =>
    n.kind === "date" ? isoDate(Math.min(end, Math.max(start, Math.round(x)))) : snap(x, n);
  const samples: Scalar[] = [n.min, n.max, point((start + end) / 2)];
  if (start < 0 && end > 0 && n.kind === "slider") samples.push(snap(0, n));
  samples.push(
    point(start + step),
    point(end - step),
    point(start + (end - start) / 4),
    point(end - (end - start) / 4),
  );
  const count = Math.floor((end - start) / step);
  // A max that does not align with the step is still a legal endpoint.
  const all =
    count < limit
      ? Array.from({ length: count + 1 }, (_, i) => point(start + i * step)).concat(n.max)
      : undefined;
  const unique = (values: Scalar[]) => [...new Set(values.filter((v) => allowed(n, v)))];
  return { samples: unique(samples), all: all && unique(all) };
}

function probes(scene: Scene, limit: number) {
  const controls = scene.nodes.filter(isControl);
  const domains = controls.map((n) => domain(n, limit));
  const base = Object.fromEntries(controls.map((n) => [n.id, scene.saved?.[n.id] ?? n.value]));
  const cases = new Map<string, Inputs>();
  const key = (inputs: Inputs) => JSON.stringify(controls.map((n) => inputs[n.id]));
  const add = (inputs: Inputs) => cases.set(key(inputs), inputs);
  const combine = (pick: (d: Domain, i: number) => Scalar) =>
    add(Object.fromEntries(controls.map((n, i) => [n.id, pick(domains[i]!, i)])));
  const count = domains.reduce((size, d) => size * (d.all?.length ?? Infinity), 1);
  if (count <= limit) {
    // Mixed-radix indexing visits every combination exactly once.
    for (let i = 0; i < count; i++) {
      let rest = i;
      combine((d) => {
        const values = d.all!;
        const value = values[rest % values.length]!;
        rest = Math.floor(rest / values.length);
        return value;
      });
    }
    return { cases, key, exhaustive: true };
  }
  add(base);
  combine((_, i) => controls[i]!.value);
  // Sweep all axes together first, including the last control on large forms.
  const depth = Math.max(...domains.map((d) => d.samples.length));
  for (let i = 0; i < depth; i++) combine((d) => d.samples[i % d.samples.length]!);
  // Opposite corners catch interactions between controls of the same kind.
  for (let bit = 1; bit < controls.length && cases.size + 2 <= limit; bit *= 2) {
    for (const flip of [false, true]) {
      combine((d, j) => {
        const n = controls[j]!;
        if (!!(j & bit) === flip) return d.samples[0]!;
        return n.kind === "slider" || n.kind === "date" ? n.max : d.samples.at(-1)!;
      });
    }
  }
  // Isolate inputs against their saved or default siblings.
  for (let i = 0; i < limit && cases.size < limit; i++) {
    for (const [j, d] of domains.entries()) {
      const value = i < depth ? d.samples[i] : d.all?.[i - depth];
      if (value !== undefined) add({ ...base, [controls[j]!.id]: value });
      if (cases.size >= limit) break;
    }
  }
  return { cases, key, exhaustive: false };
}

function failure(message: string) {
  if (message.includes("公式除数")) return probeHints.divide;
  if (message.startsWith("结束日期早于开始日期")) return probeHints.order;
  if (message.includes("日期")) return probeHints.date;
  if (message.startsWith("条件应返回")) return probeHints.flag;
  if (message.startsWith("图表需要")) return probeHints.numeric;
  return probeHints.formula;
}

export function preflight(scene: Scene) {
  const parts = byId(scene);
  const reject = (id: string, path: (string | number)[], message: string): never => {
    throw new z.ZodRealError([
      { code: "custom", path: ["nodes", scene.nodes.findIndex((n) => n.id === id), ...path], message },
    ]);
  };
  const cells = scene.nodes.reduce(
    (sum, n) => sum + (n.kind === "line" || n.kind === "bar" ? n.labels.length * n.series.length : 0),
    0,
  );
  // Bound formula work even for a chart with hundreds of cells. Allow at most
  // 16 additional states reached through visible actions, never unbounded loops.
  const limit = Math.max(12, Math.min(64, Math.floor(4096 / (cells + scene.nodes.length))));
  const { cases, key, exhaustive } = probes(scene, limit);
  const cap = cases.size + Math.floor(limit / 4);
  let actions = 0;
  function realContent(node: Part): boolean {
    if ("children" in node) return node.children.some((k) => realContent(parts.get(k)!));
    return node.kind !== "divider" && node.kind !== "let";
  }
  for (const node of scene.nodes) {
    if (node.kind === "details" && !realContent(node)) reject(node.id, ["children"], probeHints.details);
  }
  for (const inputs of cases.values()) {
    const result = (() => {
      try {
        return compute(scene, inputs);
      } catch (error) {
        if (error instanceof LocatedError) return reject(error.node, error.path, failure(error.message));
        return reject("root", ["children"], probeHints.formula);
      }
    })();
    let visible = false;
    function visit(node: Part) {
      if (result.hidden.has(node.id)) return;
      if ("children" in node) {
        for (const id of node.children) visit(parts.get(id)!);
        return;
      }
      if (node.kind === "let" || node.kind === "divider") return;
      visible = true;
      if (node.kind !== "button") return;
      const target = parts.get(node.target)!;
      let next: Scalar;
      try {
        next = compileFormula(node.expr).run(result.env);
      } catch (error) {
        return reject(node.id, ["expr"], failure(error instanceof Error ? error.message : ""));
      }
      if (!isControl(target) || !allowed(target, next)) reject(node.id, ["expr"], probeHints.button);
      actions++;
      if (!exhaustive && cases.size < cap && inputs[node.target] !== next) {
        const changed = { ...inputs, [node.target]: next };
        cases.set(key(changed), changed);
      }
    }
    visit(parts.get("root")!);
    if (!visible) reject("root", ["children"], probeHints.empty);
  }
  return { checked: cases.size, exhaustive, actions };
}
