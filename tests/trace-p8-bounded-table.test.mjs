import test from "node:test";
import assert from "node:assert/strict";
import { closedGradeBand } from "../scripts/p8-bounded-table.ts";
import { orderedHeaderCandidate } from "../scripts/p8-ordered-header-candidate.mjs";

function fixture() {
  const cells = ["원점수/과목평균", "성취도", "성취도별 분포비율", "석차등급", "수강자수"].map(
    (text, i) => ({ items: [{ text }], x0: i / 8, x1: (i + 1) / 8, y0: 0.25, y1: 0.375 }),
  );
  return {
    cells,
    tiles: [
      [0, 0.375, 0.5, 0.125],
      [0.5, 0.375, 0.125, 0.125],
    ],
    closed: () => true,
    step: () => {},
  };
}
test("separate grade band witness requires an explicit option and the pinned reader", () => {
  for (const boundedTable of [true, 1, "yes"])
    assert.throws(() => orderedHeaderCandidate({ boundedTable, root: "." }), /MODE/);
});
test("only five closed grade headings immediately above a two-tile marker can share a band", () => {
  const f = fixture();
  assert.deepEqual(closedGradeBand(f), [0, 1, 2, 3, 4]);
  f.tiles.reverse();
  f.cells.reverse();
  assert.deepEqual(closedGradeBand(f), [4, 3, 2, 1, 0]);
  for (const mutate of [
    (x) => (x.cells[1].items[0].text = "성취도A"),
    (x) => (x.cells[2].y1 -= 0.001),
    (x) => (x.cells[3].x0 += 0.001),
    (x) => (x.cells[0].y0 -= 0.01),
    (x) => x.cells.push(x.cells[2]),
    (x) => (x.cells[0].items = []),
    (x) => (x.tiles[1][0] += 0.01),
    (x) => (x.tiles[1][1] += 0.01),
    (x) => x.tiles.pop(),
    (x) => (x.closed = () => false),
  ]) {
    const x = fixture();
    mutate(x);
    assert.equal(closedGradeBand(x), undefined);
  }
  assert.throws(
    () =>
      closedGradeBand({
        ...fixture(),
        step() {
          throw Error("limit");
        },
      }),
    /limit/,
  );
});

test("a lightened edge must be a single opaque non-white run on prior ink, away from every glyph", async () => {
  const { shadeOnStroke } = await import("../scripts/p8-shade-run.ts");
  const sample = () => ({
    tiles: [
      {
        x: 2,
        y: 1,
        width: 2,
        beforeRGBA: new Uint8ClampedArray([30, 30, 30, 255, 35, 35, 35, 255]),
        afterRGBA: new Uint8ClampedArray([140, 140, 140, 255, 140, 140, 140, 255]),
      },
    ],
    text: new Uint8Array(4),
    width: 8,
    stroke: [9, 10, 11, 12],
    step: () => {},
  });
  assert.equal(shadeOnStroke(sample()), 10);
  for (const mutate of [
    (x) => (x.text[1] = 8),
    (x) => x.tiles[0].afterRGBA.fill(255),
    (x) => (x.tiles[0].afterRGBA[0] = 80),
    (x) => (x.tiles[0].afterRGBA[7] = 254),
    (x) => (x.tiles[0].beforeRGBA[1] = 29),
    (x) => x.tiles[0].beforeRGBA.fill(255),
    (x) => (x.tiles[0].width = 1),
    (x) => x.tiles.push(x.tiles[0]),
    (x) => (x.stroke = [9, 11, 12]),
    (x) => (x.stroke = [9, 10, 12]),
  ]) {
    const x = sample();
    mutate(x);
    assert.equal(shadeOnStroke(x), undefined);
  }
  assert.throws(
    () =>
      shadeOnStroke({
        ...sample(),
        step() {
          throw Error("limit");
        },
      }),
    /limit/,
  );
});
test("a changed run must be on the exact top edge of every closed query box it touches", async () => {
  const { onClosedTop } = await import("../scripts/p8-bounded-table.ts");
  const base = {
    boxes: [[0, 0.1875, 0.5, 0.25]],
    start: 10,
    count: 2,
    width: 8,
    height: 8,
    segment: { x0: 0, y0: 0.1875, x1: 0.5, y1: 0.1875 },
    step: () => {},
    closed: () => true,
  };
  assert.equal(onClosedTop(base), true);
  for (const change of [
    { closed: () => false },
    { boxes: [[0, 0, 0.5, 0.5]] },
    { count: 3 },
    { start: 11 },
    { start: 18 },
    { segment: { ...base.segment, y1: 0.25 } },
    { boxes: [[0, 0.75, 1, 0.125]] },
  ]) {
    assert.equal(onClosedTop({ ...base, ...change }), false);
  }
});
