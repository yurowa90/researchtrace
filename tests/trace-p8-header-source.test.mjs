import assert from "node:assert/strict";
import test from "node:test";
import { resolveHeaderGlyphs } from "../scripts/p8-header-source.ts";

function make() {
  const labels = ["구분", "학년"];
  const boxes = [
    [0.55, 0.12, 0.15, 0.1],
    [0.18, 0.65, 0.24, 0.1],
  ];
  const glyphs = labels.flatMap((v, i) =>
    [...v].map((unicode, glyphOrdinal) => ({
      operatorOrder: 10 + i,
      glyphOrdinal,
      unicode,
      paints: [{ kind: "fill", callOrdinal: glyphOrdinal, bbox: boxes[i] }],
    })),
  );
  const rows = labels.map((text, i) => ({ order: 10 + i, visible: true, bbox: boxes[i] }));
  const owners = new Map(
    rows.map(({ order, bbox }) => [order, { owner: 0, ambiguous: false, boxes: [bbox] }]),
  );
  const layout = labels.map((text, i) => ({ text, operatorOrder: 10 + i }));
  const keys = new Map(
    glyphs.map((g, i) => [
      g.operatorOrder + "/" + g.glyphOrdinal + "/" + g.glyphOrdinal + "/text-fill",
      {
        paintId: i + 1,
        disturbedAt: null,
        occludedSameColor: 0,
        boundaryContact: false,
        clipLoss: 0,
      },
    ]),
  );
  return {
    cell: { x0: 0.1, y0: 0.1, x1: 0.8, y1: 0.8, items: layout },
    index: 0,
    rows,
    owners,
    layout,
    glyphs,
    keys,
    uniqueOwner: (b) => (boxes.includes(b) ? 0 : undefined),
  };
}
test("two exact source labels bind to four ordered undisturbed glyphs", () => {
  const s = make();
  assert.deepEqual(
    resolveHeaderGlyphs(s, () => {}),
    [1, 2, 3, 4],
  );
  assert.throws(
    () =>
      resolveHeaderGlyphs(s, () => {
        throw Error("limit");
      }),
    /limit/,
  );
});
for (const [label, mutate] of [
  ["extra label", (s) => s.cell.items.push({ text: "가" })],
  ["transposition", (s) => s.cell.items.reverse()],
  ["variant", (s) => (s.cell.items[0].text = "구 분")],
  ["unpaired paint", (s) => s.rows.pop()],
  ["invisible", (s) => (s.rows[0].visible = false)],
  ["duplicate paint", (s) => s.rows.push(s.rows[0])],
  ["foreign owner", (s) => (s.owners.get(10).owner = 1)],
  ["ambiguous", (s) => (s.owners.get(10).ambiguous = true)],
  ["other frame", (s) => (s.glyphs[0].paints[0].bbox = [0.85, 0.1, 0.02, 0.02])],
  [
    "second glyph reuses first call",
    (s) => {
      s.glyphs[1].paints[0].callOrdinal = 0;
      s.keys.set("10/1/0/text-fill", s.keys.get("10/1/1/text-fill"));
    },
  ],
  ["wrong call key", (s) => s.keys.delete("11/1/1/text-fill")],
  ["wrong glyph", (s) => (s.glyphs[2].unicode = "년")],
  ["missing paint", (s) => (s.glyphs[0].paints = [])],
  ["redrawn", (s) => s.glyphs[0].paints.push(s.glyphs[0].paints[0])],
  ["duplicate id", (s) => (s.keys.get("11/0/0/text-fill").paintId = 2)],
  ["later change", (s) => (s.keys.get("11/0/0/text-fill").disturbedAt = 6)],
  ["same-color cover", (s) => (s.keys.get("11/0/0/text-fill").occludedSameColor = 1)],
  ["clip", (s) => (s.keys.get("11/0/0/text-fill").clipLoss = 1)],
  ["extra layout", (s) => (s.layout = [...s.layout, s.layout[0]])],
  ["zero-area box", (s) => (s.rows[0].bbox[2] = 0)],
  ["unrelated text inside", (s) => s.rows.push({ ...s.rows[1], order: 30 })],
])
  test("reject " + label, () => {
    const s = make();
    mutate(s);
    assert.equal(
      resolveHeaderGlyphs(s, () => {}),
      undefined,
    );
  });
