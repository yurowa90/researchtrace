// Independent Astra pretests, 2026-10-14. All inputs are synthetic.
import test from "node:test";
import assert from "node:assert/strict";
import { collectTextLayouts } from "../lib/trace/record-extract/pdf-text-layout.ts";
const OPS = {
  save: 1,
  restore: 2,
  transform: 3,
  beginText: 4,
  endText: 5,
  setFont: 6,
  setTextMatrix: 7,
  showText: 8,
  setCharSpacing: 9,
  setWordSpacing: 10,
  setHScale: 11,
  setTextRise: 12,
  setLeading: 13,
  moveText: 14,
  setLeadingMoveText: 15,
  nextLine: 16,
  setGState: 17,
};
const viewport = { width: 1000, height: 1000, transform: [1, 0, 0, -1, 0, 1000] };
const font = {
  fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
  vertical: false,
  isType3Font: false,
  remeasure: false,
  isInvalidPDFjsFont: false,
  missingFile: false,
};
const glyph = (unicode, width = 500, isSpace = false) => ({
  unicode,
  width,
  isSpace,
  isInFont: true,
  accent: null,
});
const A = glyph("A"),
  B = glyph("B"),
  C = glyph("C"),
  W = glyph("W", 1000),
  SP = glyph(" ", 250, true);
const list = (rows) => ({
  fnArray: rows.map(([op]) => op),
  argsArray: rows.map(([, args]) => args),
});
const defaults = [
  [OPS.beginText, null],
  [OPS.setFont, ["F", 10]],
  [OPS.setTextMatrix, [[1, 0, 0, 1, 100, 800]]],
];
const run = (rows, options = {}) => {
  const source = list(options.bare ? rows : [...defaults, ...rows]);
  const proof =
    options.proof ??
    source.fnArray.flatMap((op, order) =>
      op === OPS.showText ? [{ order, visible: true, bbox: [0, 0, 1, 1] }] : [],
    );
  return collectTextLayouts(source, viewport, OPS, options.fontResolver ?? (() => font), proof);
};
const box = (item) => [item.x, item.y, item.width, item.height];
const close = (actual, expected) =>
  expected.forEach((n, i) =>
    assert.ok(Math.abs(actual[i] - n) < 1e-9, `coordinate ${i}: ${actual[i]} vs ${n}`),
  );
const show = (glyphs) => [OPS.showText, [glyphs]];

test("P8 text layout uses unequal glyph advances and the next operator position", () => {
  const items = run([show([A, W]), show([C])]);
  assert.equal(items[0].text, "AW");
  close(box(items[0]), [0.1, 0.19, 0.015, 0.01]);
  close(box(items[1]), [0.115, 0.19, 0.005, 0.01]);
});
test("P8 positive and negative kerning move in the pinned renderer direction", () => {
  for (const [kern, width, next] of [
    [200, 0.008, 0.108],
    [-300, 0.013, 0.113],
  ]) {
    const items = run([show([A, kern, B]), show([C])]);
    assert.equal(items[0].text, "AB");
    close(box(items[0]), [0.1, 0.19, width, 0.01]);
    assert.ok(Math.abs(items[1].x - next) < 1e-9);
  }
});
test("P8 final character spacing advances state without enlarging the last glyph", () => {
  const items = run([[OPS.setCharSpacing, [2]], show([A, B]), show([C])]);
  close(box(items[0]), [0.1, 0.19, 0.012, 0.01]);
  close(box(items[1]), [0.114, 0.19, 0.005, 0.01]);
});
test("P8 word spacing applies only to space glyphs", () => {
  const items = run([
    [OPS.setCharSpacing, [1]],
    [OPS.setWordSpacing, [3]],
    show([A, SP, B]),
    show([C]),
  ]);
  assert.equal(items[0].text, "A B");
  close(box(items[0]), [0.1, 0.19, 0.0175, 0.01]);
  assert.ok(Math.abs(items[1].x - 0.1185) < 1e-9);
});
test("P8 font matrix changes advances but does not rescale em height twice", () => {
  const items = run([show([A, W]), show([C])], {
    fontResolver: () => ({ ...font, fontMatrix: [0.002, 0, 0, 0.002, 0, 0] }),
  });
  close(box(items[0]), [0.1, 0.19, 0.03, 0.01]);
  close(box(items[1]), [0.13, 0.19, 0.01, 0.01]);
});
test("P8 viewport CTM and text matrix multiply in the documented order", () => {
  const items = run([
    [OPS.transform, [2, 0, 0, 3, 20, 30]],
    [OPS.setTextMatrix, [[1, 0, 0, 1, 100, 200]]],
    show([A, B]),
  ]);
  close(box(items[0]), [0.22, 0.34, 0.02, 0.03]);
});
test("P8 text matrix hscale and rise preserve the next glyph origin", () => {
  const items = run([
    [OPS.setTextMatrix, [[2, 0, 0, 1.5, 100, 800]]],
    [OPS.setHScale, [80]],
    [OPS.setTextRise, [4]],
    show([A, B]),
    show([C]),
  ]);
  close(box(items[0]), [0.1, 0.179, 0.016, 0.015]);
  close(box(items[1]), [0.116, 0.179, 0.008, 0.015]);
});
test("P8 Td TD and nextLine move from line origins rather than prior glyph ends", () => {
  const items = run([
    show([A]),
    [OPS.moveText, [20, -30]],
    show([B]),
    [OPS.setLeadingMoveText, [0, -20]],
    show([C]),
    [OPS.nextLine, null],
    show([A]),
  ]);
  [
    [0.1, 0.19, 0.005, 0.01],
    [0.12, 0.22, 0.005, 0.01],
    [0.12, 0.24, 0.005, 0.01],
    [0.12, 0.26, 0.005, 0.01],
  ].forEach((b, i) => close(box(items[i]), b));
});
test("P8 beginText resets positions while preserving font spacing rise and leading", () => {
  const items = run([
    [OPS.setCharSpacing, [2]],
    [OPS.setHScale, [50]],
    [OPS.setTextRise, [3]],
    [OPS.setLeading, [12]],
    show([A]),
    [OPS.beginText, null],
    [OPS.moveText, [100, 800]],
    show([A, B]),
    [OPS.nextLine, null],
    show([C]),
  ]);
  close(box(items[1]), [0.1, 0.187, 0.006, 0.01]);
  close(box(items[2]), [0.1, 0.199, 0.0025, 0.01]);
});
test("P8 save restore restores CTM font text matrix spacing and current advance", () => {
  const items = run([
    show([A]),
    [OPS.save, null],
    [OPS.transform, [1, 0, 0, 1, 50, -100]],
    [OPS.setTextMatrix, [[1, 0, 0, 1, 100, 700]]],
    [OPS.setFont, ["F", 20]],
    [OPS.setCharSpacing, [3]],
    show([glyph("X")]),
    [OPS.restore, null],
    show([B]),
  ]);
  close(box(items[1]), [0.15, 0.38, 0.01, 0.02]);
  close(box(items[2]), [0.105, 0.19, 0.005, 0.01]);
});
test("P8 multi-Unicode glyphs remain indivisible atoms", () => {
  const items = run([show([glyph("fi", 400), glyph("가", 1000)]), show([C])]);
  assert.equal(items[0].text, "fi가");
  close(box(items[0]), [0.1, 0.19, 0.014, 0.01]);
  assert.ok(Math.abs(items[1].x - 0.114) < 1e-9);
});
test("P8 unsupported fonts and transformations cannot return a normal partial result", () => {
  for (const resolver of [
    () => null,
    () => ({ ...font, vertical: true }),
    () => ({ ...font, isType3Font: true }),
    () => ({ ...font, remeasure: true }),
    () => ({ ...font, isInvalidPDFjsFont: true }),
    () => ({ ...font, missingFile: true }),
    () => ({ ...font, fontMatrix: [0, 0, 0, 0.001, 0, 0] }),
  ])
    assert.throws(() => run([show([A])], { fontResolver: resolver }));
  for (const rows of [
    [[OPS.setFont, ["F", -10]], show([A])],
    [[OPS.setHScale, [0]], show([A])],
    [[OPS.setHScale, [-10]], show([A])],
    [[OPS.setTextMatrix, [[0, 1, -1, 0, 100, 800]]], show([A])],
    [[OPS.setTextMatrix, [[1, 0.2, 0, 1, 100, 800]]], show([A])],
  ])
    assert.throws(() => run(rows));
});
test("P8 malformed or missing nonblank glyphs and paint proofs remain blocked", () => {
  for (const bad of [
    { ...A, width: NaN },
    { ...A, width: Infinity },
    { ...A, width: 0 },
    { ...A, width: undefined },
    { ...A, unicode: "" },
    { ...A, unicode: undefined },
    { ...A, isInFont: false },
    { ...A, accent: { offset: { x: 0, y: 0 } } },
    null,
    Infinity,
  ])
    assert.throws(() => run([show([bad])]));
  assert.throws(() => run([show([A])], { proof: [] }));
  assert.throws(() =>
    run([show([A])], { proof: [{ order: 3, visible: false, bbox: [0, 0, 1, 1] }] }),
  );
});
test("P8 empty whitespace and kerning operations still advance subsequent text", () => {
  const items = run([
    [OPS.setCharSpacing, [1]],
    [OPS.setWordSpacing, [3]],
    show([{ ...SP, isInFont: false }]),
    show([-200]),
    show([]),
    show([A]),
  ]);
  assert.equal(items.length, 1);
  close(box(items[0]), [0.1085, 0.19, 0.005, 0.01]);
});
test("P8 broad paint proofs do not replace independently calculated layout boundaries", () => {
  const items = run([show([A]), [OPS.moveText, [10, 0]], show([B])]);
  close(box(items[0]), [0.1, 0.19, 0.005, 0.01]);
  close(box(items[1]), [0.11, 0.19, 0.005, 0.01]);
  assert.notDeepEqual(box(items[0]), [0, 0, 1, 1]);
});

test("P8 text replay preserves NFD source codepoints through cell reconciliation", async () => {
  const { reconcileCellTextItems } = await import("../lib/trace/record-extract/read-adapter.ts");
  const nfd = "가".normalize("NFD"),
    items = run([show([glyph(nfd, 1000)])]);
  assert.equal(items[0].text, nfd);
  const original = [{ text: nfd, x: 0.1, y: 0.19, width: 0.01, height: 0.01 }];
  const cells = [{ page: 1, x0: 0.09, y0: 0.18, x1: 0.12, y1: 0.21, items: [] }];
  assert.deepEqual(reconcileCellTextItems(original, items, cells), original);
});
