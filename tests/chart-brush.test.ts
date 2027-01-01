import test from "node:test";
import assert from "node:assert/strict";
import { axis, sampleAt, sampleCell, sampleX, span } from "../client/chart-brush";

test("chart brush hit targets follow every point and cover the full width", () => {
  for (const count of [2, 3, 8, 14, 48]) {
    for (const width of [30, 212.5, 366, 784]) {
      let edge = 0;
      for (let i = 0; i < count; ++i) {
        const x = sampleX(i, width, count);
        const cell = sampleCell(i, width, count);
        assert.equal(sampleAt(x, width, count), i);
        assert.ok(Math.abs(edge - cell.left) < 1e-9);
        assert.ok(cell.left < x && x < cell.left + cell.width);
        edge = cell.left + cell.width;
      }
      assert.equal(edge, width);
    }
  }
});

test("chart brush clamps outside drags, and normalizes reversed and single-point selections", () => {
  assert.equal(sampleAt(-100, 240, 8), 0);
  assert.equal(sampleAt(440, 240, 8), 7);
  assert.deepEqual(span(5, 2), { from: 2, to: 5 });
  assert.deepEqual(span(1, 1), { from: 1, to: 1 });
  assert.deepEqual(span(0, 7), { from: 0, to: 7 });
});

test("horizontal brushing and vertical scrolling cannot turn into each other", () => {
  assert.equal(axis("pending", 4, 3), "pending");
  assert.equal(axis("pending", -5, -2), "brush");
  assert.equal(axis("pending", 5, 5), "scroll");
  assert.equal(axis("pending", 0, -6), "scroll");
  assert.equal(axis("scroll", 300, 3), "scroll");
  assert.equal(axis("brush", 0, 140), "brush");
});
