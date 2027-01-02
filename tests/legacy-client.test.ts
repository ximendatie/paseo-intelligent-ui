import assert from "node:assert/strict";
import test from "node:test";
import { legacyData, legacyKind, legacyTransformer } from "../client/legacy-timeline";
import { parseLegacy } from "../shared/legacy";

const fence = String.fromCharCode(96).repeat(3);
const sample = [fence + "ui", 'Card("进度", [Text("说明")])', fence].join("\n");
const transform = (text: string, phase: "streaming" | "complete" = "complete") =>
  legacyTransformer.transform({ item: { type: "assistant_message", text }, phase });

test("legacy fallback handles assistant messages only and leaves ordinary Markdown untouched", () => {
  assert.deepEqual(legacyTransformer.query, { itemType: "assistant_message" });
  for (const text of ["**进度**", "Card(1)", sample.replace("ui", "typescript"), fence + "xxui\n..."]) {
    assert.equal(transform(text), undefined);
  }
  // Defensive check if a host bypasses the contribution query.
  for (const type of ["reasoning", "user_message", "notification"]) {
    assert.equal(
      legacyTransformer.transform({
        item: { type: type as "assistant_message", text: sample },
        phase: "complete",
      }),
      undefined,
    );
  }
});

test("one host item keeps the original Markdown and all read-only cards in order", () => {
  const text = [
    "**概览**",
    sample,
    "- 详情",
    fence + "app",
    "<script>throw Error()</script>",
    fence,
  ].join("\n");
  const result = transform(text);
  assert.equal(result?.items.length, 1);
  const row = result.items[0]!;
  assert.equal(row.kind, legacyKind);
  assert.equal(row.version, 1);
  const data = legacyData.parse(row.data);
  assert.deepEqual(data, { text, phase: "complete" });
  const parts = parseLegacy(data.text, data.phase)!;
  assert.deepEqual(
    parts.map(({ kind }) => kind),
    ["markdown", "legacy", "markdown", "legacy"],
  );
  assert.equal(parts[0]?.kind === "markdown" && parts[0].text.trim(), "**概览**");
  assert.equal(parts[2]?.kind === "markdown" && parts[2].text.trim(), "- 详情");
  const app = parts[3];
  assert.ok(app?.kind === "legacy");
  assert.ok(app.blocks.every((block) => block.kind === "note"));
  assert.equal(legacyData.safeParse({ ...data, blocks: [{ kind: "app" }] }).success, false);
});

test("partial legacy output uses one stable row until the fence closes", () => {
  const prefix = sample.slice(0, -fence.length);
  for (const text of [prefix.slice(0, -8), prefix, prefix + fence.slice(0, 2), sample]) {
    const rows = transform(text, "streaming")!.items;
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.kind, legacyKind);
    const item = legacyData.parse(rows[0]!.data);
    const first = parseLegacy(item.text, item.phase)?.[0];
    assert.ok(first?.kind === "legacy");
    assert.equal(first.incomplete, text !== sample);
  }
});
