import assert from "node:assert/strict";
import test from "node:test";
import { capture, carryBaseline, compare } from "../client/comparison";
import { sceneSchema, assemble, byId, composeInput, compute, type Compose } from "../shared/scene";
import { firstBatch, nextBatch, holiday, subscription } from "../tools/scenes";

const build = (input: Compose) => assemble(undefined, composeInput.parse(input), 1);
const fee = build(subscription);
const original = capture(fee, compute(fee, { seats: 12 }));

test("comparison keeps input IDs locally and never adds a baseline to the reply", () => {
  const current = compute(fee);
  assert.deepEqual(original.inputs, { seats: 12, rate: 68, base: 360, extra: 38 });
  const { changes, metrics } = compare(fee, original, current);
  assert.deepEqual(
    changes.map((r) => [r.id, r.before, r.after]),
    [["seats", "12人", "16人"]],
  );
  assert.deepEqual(
    metrics.map((r) => [r.before, r.after, r.delta]),
    [
      ["¥816", "¥1,088", "+¥272"],
      ["¥816", "¥968", "+¥152"],
    ],
  );
  const reverse = compare(fee, capture(fee, current), compute(fee, original.inputs));
  assert.deepEqual(
    reverse.metrics.map((r) => r.delta),
    ["−¥272", "−¥152"],
  );
  assert.deepEqual(
    { ...original.result.answer },
    { 团队人数: 12, 按人单价: 68, 团队基础费: 360, 团队每人单价: 38 },
  );
  assert.deepEqual(compare(fee, original, original.result).changes, []);
});

test("comparison retains false and displays changed inputs in layout order", () => {
  const travel = build(holiday);
  const baseline = capture(travel, compute(travel));
  assert.equal(baseline.inputs.transfer, false);
  const change = compare(travel, baseline, compute(travel, { transfer: true, stay: "标准" }));
  assert.deepEqual(
    change.changes.map((r) => [r.id, r.before, r.after]),
    [
      ["stay", "庭院", "标准"],
      ["transfer", "否", "是"],
    ],
  );
  assert.deepEqual(
    change.metrics.map((r) => r.delta),
    ["−¥330", "−¥165"],
  );
});

const patchFee = (nodes: Compose["nodes"]) =>
  assemble(fee, { surfaceId: "plan", mode: "patch", expectedVersion: 1, nodes }, 2);
const solo = byId(fee).get("solo")!;
const seats = byId(fee).get("seats")!;

test("comparison recomputes both prices after a compatible patch, including a partial first render", () => {
  const partial = build(firstBatch);
  const saved = capture(partial, compute(partial, { seats: 12 }));
  const complete = assemble(partial, nextBatch, 2);
  assert.equal(carryBaseline(partial, complete, saved)?.result.env.solo, 816);
  const repriced = patchFee([{ ...solo, expr: "seats*80" }]);
  const baseline = carryBaseline(fee, repriced, original)!;
  assert.equal(baseline.result.env.solo, 960);
  assert.equal(compare(repriced, baseline, compute(repriced)).metrics[0]?.delta, "+¥320");
  assert.equal(original.result.env.solo, 816);
});

test("comparison stops on replacement, changed units or constraints, a new field, or an invalid old calculation", () => {
  const cases = [
    assemble(fee, subscription, 2),
    patchFee([{ ...seats, unit: "位" }]),
    patchFee([{ ...seats, label: "测试人数" }]),
    patchFee([{ ...seats, min: 13, max: 52 }]),
    sceneSchema.parse({
      ...fee,
      nodes: fee.nodes.map((n) => (n.id === "solo" ? { ...n, expr: "12/(seats-12)" } : n)),
    }),
    patchFee([
      { id: "root", kind: "stack", children: ["prices", "fees", "seats", "hints", "adjust", "newOpt"] },
      { id: "newOpt", kind: "toggle", label: "自动续费", value: false },
    ]),
  ];
  for (const next of cases) assert.equal(carryBaseline(fee, next, original), undefined);
});

test("comparison ignores metrics inside a hidden group and never subtracts a missing amount", () => {
  const scene = patchFee([{ id: "prices", kind: "row", children: ["solo", "team"], when: "seats>12" }]);
  const baseline = capture(scene, compute(scene, { seats: 12 }));
  const single = compare(scene, baseline, compute(scene));
  assert.deepEqual(
    single.metrics.map((r) => [r.before, r.delta]),
    [
      ["—", undefined],
      ["—", undefined],
    ],
  );
  assert.equal(compare(scene, baseline, compute(scene, { seats: 11 })).metrics.length, 0);
});

test("comparison uses displayed precision and does not report floating-point noise", () => {
  const scene = patchFee([
    { ...solo, expr: "seats==12 ? 1.004 : 1.006", digits: 2 },
    { id: "team", kind: "metric", label: "小数", expr: "seats==12 ? 0.1+0.2 : 0.3" },
  ]);
  const baseline = capture(scene, compute(scene, { seats: 12 }));
  assert.deepEqual(
    compare(scene, baseline, compute(scene)).metrics.map((r) => r.delta),
    ["+¥0.01", undefined],
  );
});
