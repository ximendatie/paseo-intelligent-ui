import {
  byId,
  compute,
  isControl,
  reconcile,
  type Computed,
  type Inputs,
  type Part,
  type Scene,
} from "../shared/scene";
import { metricNumber } from "../shared/metrics";
import type { Scalar } from "../shared/formula";

// Local to one scene draft. Only input nodes can be restored or sent.
export type Baseline = { inputs: Inputs; result: Computed };
export type ComparisonRow = {
  id: string;
  label: string;
  before: string;
  after: string;
  delta?: string;
};

export function capture(scene: Scene, result: Computed): Baseline {
  const inputs = Object.fromEntries(scene.nodes.filter(isControl).map((n) => [n.id, result.env[n.id]!]));
  return { inputs, result };
}

// A display-only patch may change prices. Recompute both sides with identical
// rules. Never guess a missing value or reinterpret a renamed control.
export function carryBaseline(prev: Scene, next: Scene, baseline: Baseline): Baseline | undefined {
  const inputs = reconcile(prev, next, baseline.inputs);
  const count = Object.keys(inputs).length;
  if (
    !count ||
    count !== Object.keys(baseline.inputs).length ||
    count !== next.nodes.filter(isControl).length
  )
    return;
  try {
    return { inputs, result: compute(next, inputs) };
  } catch {
    return;
  }
}

type Field = Extract<Part, { kind: "date" | "slider" | "toggle" | "choice" | "metric" }>;
function present(n: Field, v: Scalar | undefined) {
  if (v === undefined) return "—";
  if (typeof v === "boolean") return v ? "是" : "否";
  if (typeof v === "string") return v;
  const suffix = n.kind === "slider" || n.kind === "metric" ? (n.unit ?? "") : "";
  return (
    (n.kind === "metric" ? (n.prefix ?? "") : "") +
    metricNumber(v, n.kind === "metric" ? (n.digits ?? 2) : 8) +
    suffix
  );
}

function difference(n: Field, a: Scalar | undefined, b: Scalar | undefined) {
  if (n.kind !== "metric" || typeof a !== "number" || typeof b !== "number") return;
  // Subtract the amounts people actually see. Avoid +0 and floating-point dust.
  const digits = n.digits ?? 2;
  const displayed = (x: number) => Number(metricNumber(x, digits).replaceAll(",", ""));
  const delta = displayed(b) - displayed(a);
  if (!Number.isFinite(delta) || delta === 0) return;
  return (delta > 0 ? "+" : "−") + present(n, Math.abs(delta));
}

export function compare(scene: Scene, baseline: Baseline, current: Computed) {
  const changes: ComparisonRow[] = [],
    metrics: ComparisonRow[] = [];
  const before = baseline.result;
  const parts = byId(scene);
  function visit(n: Part, showBefore: boolean, showAfter: boolean) {
    const left = showBefore && !before.hidden.has(n.id);
    const right = showAfter && !current.hidden.has(n.id);
    if (!left && !right) return;
    if ("children" in n) {
      for (const id of n.children) visit(parts.get(id)!, left, right);
      return;
    }
    if (n.kind !== "metric" && !isControl(n)) return;
    const a = left ? before.env[n.id] : undefined;
    const b = right ? current.env[n.id] : undefined;
    if (n.kind !== "metric" && a === b) return;
    const row = {
      id: n.id,
      label: n.label,
      before: present(n, a),
      after: present(n, b),
      delta: difference(n, a, b),
    };
    (n.kind === "metric" ? metrics : changes).push(row);
  }
  visit(parts.get("root")!, true, true);
  return { changes, metrics };
}
