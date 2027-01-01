import assert from "node:assert/strict";
import test from "node:test";
import { dayIndex, isoDate, isDate, weekendDays } from "../shared/dates";
import { compileFormula } from "../shared/formula";
import {
  assemble,
  byId,
  compute,
  validateSceneAnswer,
  type Compose,
  type Part,
  type Scene,
} from "../shared/scene";
import { figureSize, groupLayout, intentFor, plotHeight } from "../shared/layout";
import { preflight } from "../shared/preflight";
import { capture, carryBaseline, compare } from "../client/comparison";
import { stay, sales } from "../tools/linked-scenes";

const trip = assemble(undefined, stay, 1),
  week = assemble(undefined, sales, 1);
function patch(scene: Scene, nodes: Compose["nodes"]) {
  return assemble(scene, { mode: "patch", surfaceId: "demo", nodes }, 2);
}
test("civil dates reject rollover and handle leap years, weekends and DST without local time", () => {
  for (const bad of [
    "2027-02-29",
    "2027-04-31",
    "2027-02-00",
    "2027-1-1",
    "2024-02-01Z",
    "2027-03-30T20:00:00Z",
    null,
    1,
  ]) {
    assert.equal(isDate(bad), false);
  }
  const run = (expr: string) => compileFormula(expr).run({});
  assert.equal(run("daysBetween('2024-03-09','2024-03-11')"), 2);
  assert.equal(run("daysBetween('2024-11-02','2024-11-04')"), 2);
  assert.equal(run("addDays('2024-03-01',-1)"), "2024-02-29");
  assert.equal(run("addDays('2026-12-31',1)"), "2027-01-01");
  assert.equal(run("weekendDays('1969-12-27','1970-01-05')"), 4);
  for (const expr of [
    "addDays('2027-04-03',0.5)",
    "addDays('9999-12-31',1)",
    "daysBetween('2024-02-30','2024-04-01')",
    "weekendDays('2027-01-03','2027-01-02')",
    "addDays(3,1)",
  ])
    assert.throws(() => run(expr));
  for (const date of ["1000-01-01", "9999-12-31", "2024-02-29"])
    assert.equal(isoDate(dayIndex(date)), date);
  assert.equal(weekendDays("2027-03-26", "2027-04-03"), 2);
});
test("all 21 travel combinations match the date, Gantt, room prices and confirmed inputs", () => {
  const audit = preflight(trip);
  assert.equal(audit.exhaustive, true);
  assert.equal(audit.checked, 21);
  for (const [i, checkin] of [
    "2027-03-26",
    "2027-03-27",
    "2027-03-28",
    "2027-03-29",
    "2027-03-30",
    "2027-03-31",
    "2027-04-01",
  ].entries()) {
    const expected = [560, 720, 980].map((v) => v * (8 - i) + [240, 240, 120, 0, 0, 0, 0][i]!);
    for (const [j, room] of ["标准房", "庭院房", "套房"].entries()) {
      const r = compute(trip, { checkin, room });
      assert.equal(r.env.nights, 8 - i);
      assert.equal(r.env.total, expected[j]);
      assert.equal(r.env.each, expected[j]! / 2);
      assert.deepEqual(r.plots.get("pricing")![0]!.values, expected);
      assert.deepEqual({ ...r.answer }, { 入住日期: checkin, 房型: room });
      assert.deepEqual(validateSceneAnswer(trip, r.answer), { checkin, room });
    }
  }
  for (const date of ["2027-03-25", "2027-03-32", "2027-04-02"])
    assert.throws(() => validateSceneAnswer(trip, { 入住日期: date, 房型: "庭院房" }));
  const pinned = capture(trip, compute(trip));
  const changed = compare(trip, pinned, compute(trip, { checkin: "2027-03-30" }));
  assert.equal(changed.metrics.find((m) => m.id === "total")?.delta, "−¥720");
  const checkin = byId(trip).get("checkin")!;
  const moved = patch(trip, [{ ...checkin, min: "2027-03-30", value: "2027-03-30" }]);
  assert.equal(carryBaseline(trip, moved, pinned), undefined);
});
test("all 147 store and range combinations match the source rows including reverse and single-day ranges", () => {
  const stores = ["湖滨店", "运河店", "西溪店"];
  const raw = [
    [1280, 1660, 1420, 2210, 1890, 2680, 2450],
    [970, 1520, 1260, 1880, 1690, 2190, 2810],
    [1440, 1330, 1910, 1690, 2410, 2050, 2320],
  ];
  assert.equal(preflight(week).exhaustive, false);
  for (let begin = 1; begin <= 7; begin++)
    for (let finish = 1; finish <= 7; finish++)
      for (const [j, branch] of stores.entries()) {
        const r = compute(week, { begin, finish, branch }),
          lo = Math.min(begin, finish),
          hi = Math.max(begin, finish);
        const sums = raw.map((row) => row.slice(lo - 1, hi).reduce((a, b) => a + b, 0));
        assert.deepEqual(r.plots.get("regions")![0]!.values, sums);
        assert.deepEqual(r.plots.get("trend")![0]!.values, raw[j]);
        assert.equal(r.env.sum, sums[j]);
        assert.equal(r.env.average, Math.round(sums[j]! / (hi - lo + 1)));
        for (let i = 1; i <= 7; i++) assert.equal(r.hidden.has("day" + i), i < lo || i > hi);
        assert.deepEqual(validateSceneAnswer(week, r.answer), { begin, finish, branch });
      }
});
test("invalid date, filter and brush bindings cannot replace a valid scene", () => {
  const plan = byId(trip).get("itinerary")!,
    trend = byId(week).get("trend")!,
    bars = byId(week).get("regions")!;
  for (const [start, end] of [
    ["room", "2027-04-03"],
    ["checkin", "2027-04-01"],
    ["checkin", "2028-01-01"],
    ["2027-02-30", "checkin"],
  ]) {
    assert.throws(() => patch(trip, [{ ...plan, rows: [{ label: "错误", start, end }] }]));
  }
  for (const brush of [
    { from: "begin", to: "begin" },
    { from: "begin", to: "branch" },
    { from: "begin", to: "noSuch" },
  ])
    assert.throws(() => patch(week, [{ ...trend, brush }]));
  assert.throws(() => patch(week, [{ ...bars, filter: "begin" }]));
  assert.throws(() => patch(week, [{ ...bars, labels: ["运河店", "湖滨店", "西溪店"] }]));
  assert.throws(() => patch(week, [{ id: "day1", kind: "text", text: "明细", value: "{bad}" }]));
});
test("layout uses actual width and intent, preserves metric hierarchy, and fits 240–1200 px", () => {
  assert.equal(intentFor(trip.nodes), "schedule");
  assert.equal(intentFor(week.nodes), "explore");
  assert.equal(intentFor([{ kind: "metric", id: "v", label: "费用", expr: "10" }]), "estimate");
  const check = (scene: Scene, id: string, w: number) => {
    const nodes = byId(scene),
      row = nodes.get(id)!;
    assert.ok("children" in row);
    const children: Part[] = row.children.map((k) => nodes.get(k)!);
    const { gap, widths, columns } = groupLayout(row, children, w);
    for (let i = 0; i < children.length; i += columns) {
      const line = widths.slice(i, i + columns);
      assert.ok(line.every((v) => v > 0));
      assert.ok(line.reduce((a, b) => a + b, 0) + gap * (line.length - 1) <= w);
    }
    return columns;
  };
  for (let w = 240; w <= 1200; w += 7)
    for (const [s, id] of [
      [trip, "plan"],
      [week, "charts"],
      [trip, "summary"],
      [week, "records"],
    ] as const)
      check(s, id, w);
  assert.equal(check(trip, "summary", 268), 3);
  assert.equal(check(trip, "plan", 338), 1);
  assert.equal(check(week, "charts", 790), 2);
  assert.ok(figureSize(80, "¥1,800") < figureSize(300, "¥1,800"));
  assert.ok(plotHeight(320, 30, 2, false) > plotHeight(320, 5, 1, false));
});
