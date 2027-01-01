import assert from "node:assert/strict";
import test from "node:test";
import { allowedPhoto, distanceKm, projection, visualExamples, visualSchema } from "../shared/visual";

test("五类图像和地图示例可直接通过通用组件校验", () => {
  assert.deepEqual(
    visualExamples.map((d) => d.kind),
    ["article", "carousel", "compare", "map", "route"],
  );
  for (const sample of visualExamples) {
    assert.deepEqual(visualSchema.parse(sample), sample);
    assert.equal(visualSchema.safeParse({ ...sample, onPress: "shell" }).success, false);
  }
});

test("仅允许内置图片和小型栅格图像，拒绝外链、文件、主动内容和异常尺寸", () => {
  const tiny =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgQIAKquxNgAAAABJRU5ErkJggg==";
  assert.ok(allowedPhoto(tiny));
  for (const uri of [
    "file:///private/path",
    "https://image.invalid/photo.jpg",
    "data:image/svg+xml,<svg/>",
    "constructor",
    "data:image/png;base64,AAAA",
    "data:image/jpeg;base64," + "A".repeat(75001),
    tiny.replace("UgAAAAE", "Ug////8"),
  ])
    assert.ok(!allowedPhoto(uri));
});

test("路线必须有至少两个有效地点，名称不可重复，禁止越界坐标", () => {
  const base = { kind: "route", title: "路线" };
  const stop = { name: "甲", lat: 35, lng: 137 };
  for (const places of [
    [],
    [stop],
    [stop, stop],
    [stop, { name: "乙", lat: 91, lng: 0 }],
    [stop, { name: "乙", lat: 0, lng: 181 }],
    [stop, { name: "乙", lat: 0, lng: 0, image: "http://x" }],
  ])
    assert.ok(!visualSchema.safeParse({ ...base, places }).success);
});

test("地图自动适配跨日期变更线的地点并正确计算球面距离", () => {
  const a = { lat: 0, lng: 179 },
    b = { lat: 0, lng: -179 };
  const p = projection([a, b], 360, 240, 0, 1);
  const [first, last] = p.coordinates;
  assert.ok(first!.x < last!.x && first!.x >= 50 && last!.x <= 310);
  assert.equal(Math.round(distanceKm(a, b)), 222);
  assert.equal(distanceKm(a, a), 0);
  const zoom = projection([a, b], 360, 240, 1, 4);
  assert.deepEqual(zoom.coordinates[1], { x: 180, y: 120 });
  assert.ok(zoom.dx > p.dx);
  for (const point of [
    { lat: 90, lng: 180 },
    { lat: -90, lng: -180 },
    { lat: 0, lng: 0 },
  ]) {
    assert.deepEqual(projection([point], 300, 250, 0, 1).coordinates, [{ x: 150, y: 125 }]);
  }
});
