// Pure ordered-span contract only. These descriptors never mint native authority.
// Native query forgery/lifetime cases are specified separately; no browser here.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as adapter from "../lib/trace/record-extract/read-adapter.ts";

const item = (text, x = 0.1, y = 0.1, width = 0.2) => ({
  text,
  x,
  y,
  width,
  height: 0.02,
});
const painted = (text, x, width, operatorOrder) => ({
  ...item(text, x, 0.1, width),
  operatorOrder,
});
const cell = (x0, x1) => ({ page: 1, x0, x1, y0: 0.09, y1: 0.13 });
const freeze = (value) => {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};
const withSpans = () => {
  assert.equal(
    typeof adapter.reconcileCellTextItemsWithSpans,
    "function",
    "SEMANTIC_SPANS_CAPABILITY_RED: export the pure ordered-span reconciliation; no native proof API",
  );
  return adapter.reconcileCellTextItemsWithSpans;
};
// Expectations below are literal source intervals, not a second reconciliation.
const check = (original, nativeLayout, cells, expectedItems, expectedSpans) => {
  const snapshot = structuredClone({ original, nativeLayout, cells });
  freeze(original);
  freeze(nativeLayout);
  freeze(cells);
  // Establish the existing adapter's admission/result before testing the missing API.
  assert.deepEqual(adapter.reconcileCellTextItems(original, nativeLayout, cells), expectedItems);
  const result = withSpans()(original, nativeLayout, cells);
  assert.deepEqual(
    result.items,
    expectedItems,
    "existing text, geometry and enumerable metadata stay identical",
  );
  assert.deepEqual(result.spans, expectedSpans, "exact global non-whitespace codepoint intervals");
  assert.deepEqual({ original, nativeLayout, cells }, snapshot, "inputs remain untouched");
  for (const output of result.items) {
    assert.ok(
      !original.includes(output) && !nativeLayout.includes(output),
      "return owned output items",
    );
  }
  return result;
};

test("semantic span premise: existing outside heading preserves original geometry", () => {
  const original = [item("[1학년]")];
  const layout = [painted("[1학년]", 0.095, 0.215, 17)];
  assert.deepEqual(adapter.reconcileCellTextItems(original, layout, []), original);
  assert.equal(Object.hasOwn(original[0], "operatorOrder"), false);
});

test("semantic spans: outside-cell heading carries its source interval without adding public identity", () => {
  const original = [item("[1학년]")];
  const result = check(original, [painted("[1학년]", 0.095, 0.215, 17)], [], original, [
    { outputIndex: 0, start: 0, end: 5, links: [{ paintedIndex: 0, start: 0, end: 5 }] },
  ]);
  assert.equal(
    Object.hasOwn(result.items[0], "operatorOrder"),
    false,
    "private binding must not rely on a new caller-visible item identity field",
  );
});

test("semantic spans: in-cell result and nonconsecutive source orders remain unchanged", () => {
  const original = [item("12", 0.11, 0.1, 0.06), item("가", 0.31, 0.1, 0.04)];
  check(
    original,
    [painted("12", 0.105, 0.07, 19), painted("가", 0.305, 0.05, 71)],
    [cell(0.1, 0.2), cell(0.3, 0.4)],
    original,
    [
      { outputIndex: 0, start: 0, end: 2, links: [{ paintedIndex: 0, start: 0, end: 2 }] },
      { outputIndex: 1, start: 2, end: 3, links: [{ paintedIndex: 1, start: 2, end: 3 }] },
    ],
  );
});

test("semantic spans: one heading API item covers multiple source operators in order", () => {
  const original = [item("[1학년]")];
  check(original, [painted("[1", 0.1, 0.06, 4), painted("학년]", 0.16, 0.14, 39)], [], original, [
    {
      outputIndex: 0,
      start: 0,
      end: 5,
      links: [
        { paintedIndex: 0, start: 0, end: 2 },
        { paintedIndex: 1, start: 2, end: 5 },
      ],
    },
  ]);
});

test("semantic spans: exact cross-cell split preserves original whitespace and painted geometry", () => {
  const original = [item("AB CD", 0.1, 0.1, 0.3)];
  const layout = [painted("AB", 0.11, 0.05, 10), painted("CD", 0.31, 0.05, 44)];
  check(
    original,
    layout,
    [cell(0.1, 0.2), cell(0.3, 0.4)],
    [
      { ...layout[0], text: "AB " },
      { ...layout[1], text: "CD" },
    ],
    [
      { outputIndex: 0, start: 0, end: 2, links: [{ paintedIndex: 0, start: 0, end: 2 }] },
      { outputIndex: 1, start: 2, end: 4, links: [{ paintedIndex: 1, start: 2, end: 4 }] },
    ],
  );
});

test("semantic spans: partial source operator coverage is retained, never rounded to whole operator", () => {
  // A native glyph might encode "fi" as one atomic glyph. This pure adapter
  // does not know that; query must later require both intervals for that glyph.
  const original = [item("f", 0.1, 0.1, 0.04), item("i", 0.14, 0.1, 0.04)];
  check(original, [painted("fi", 0.1, 0.08, 23)], [], original, [
    { outputIndex: 0, start: 0, end: 1, links: [{ paintedIndex: 0, start: 0, end: 1 }] },
    { outputIndex: 1, start: 1, end: 2, links: [{ paintedIndex: 0, start: 1, end: 2 }] },
  ]);
});

test("semantic spans: repeated equal labels retain distinct ordered paint identities", () => {
  const original = [item("1", 0.1, 0.1, 0.04), item("1", 0.3, 0.1, 0.04)];
  check(original, [painted("1", 0.1, 0.04, 12), painted("1", 0.3, 0.04, 91)], [], original, [
    { outputIndex: 0, start: 0, end: 1, links: [{ paintedIndex: 0, start: 0, end: 1 }] },
    { outputIndex: 1, start: 1, end: 2, links: [{ paintedIndex: 1, start: 1, end: 2 }] },
  ]);
});

test("semantic spans: whitespace-only item has empty coverage, not borrowed neighbor authority", () => {
  const original = [item(" \t", 0.04, 0.1, 0.02), item(" [1 학년] ", 0.1, 0.1, 0.2)];
  const layout = [painted(" ", 0.04, 0.02, 1), painted("[1학년]", 0.1, 0.2, 5)];
  check(original, layout, [], original, [
    { outputIndex: 0, start: 0, end: 0, links: [] },
    { outputIndex: 1, start: 0, end: 5, links: [{ paintedIndex: 1, start: 0, end: 5 }] },
  ]);
});

test("semantic spans: codepoint span and UTF16 split offset are distinct", () => {
  const original = [item("𐐀 A", 0.1, 0.1, 0.3)];
  const layout = [painted("𐐀", 0.11, 0.04, 8), painted("A", 0.31, 0.04, 15)];
  check(
    original,
    layout,
    [cell(0.1, 0.2), cell(0.3, 0.4)],
    [
      { ...layout[0], text: "𐐀 " },
      { ...layout[1], text: "A" },
    ],
    [
      { outputIndex: 0, start: 0, end: 1, links: [{ paintedIndex: 0, start: 0, end: 1 }] },
      { outputIndex: 1, start: 1, end: 2, links: [{ paintedIndex: 1, start: 1, end: 2 }] },
    ],
  );
});

const rejectCases = [
  ["missing character", [item("12")], [painted("1", 0.1, 0.2, 1)], []],
  ["reordered characters", [item("12")], [painted("21", 0.1, 0.2, 1)], []],
  ["additional character", [item("12")], [painted("123", 0.1, 0.2, 1)], []],
  ["normalization is not identity", [item("é")], [painted("e\u0301", 0.1, 0.2, 1)], []],
  ["same text at another position", [item("1", 0.1, 0.1, 0.04)], [painted("1", 0.6, 0.04, 1)], []],
  [
    "repeated labels swapped",
    [item("1", 0.1, 0.1, 0.04), item("1", 0.3, 0.1, 0.04)],
    [painted("1", 0.3, 0.04, 91), painted("1", 0.1, 0.04, 12)],
    [],
  ],
  [
    "uncertain cross-cell paint",
    [item("AB CD", 0.1, 0.1, 0.3)],
    [painted("AB", 0.11, 0.15, 10), painted("CD", 0.31, 0.05, 44)],
    [cell(0.1, 0.2), cell(0.3, 0.4)],
  ],
  [
    "paint crosses API split boundary",
    [item("AB", 0.1, 0.1, 0.3), item("C", 0.4, 0.1, 0.04)],
    [painted("ABC", 0.1, 0.35, 3)],
    [cell(0.1, 0.2), cell(0.3, 0.5)],
  ],
  [
    "ambiguous cell owner",
    [item("A", 0.11, 0.1, 0.04)],
    [painted("A", 0.11, 0.04, 1)],
    [cell(0.1, 0.2), cell(0.1, 0.25)],
  ],
];
for (const [name, original, nativeLayout, cells] of rejectCases)
  test("semantic spans reject: " + name, () => {
    freeze(original);
    freeze(nativeLayout);
    freeze(cells);
    assert.throws(
      () => adapter.reconcileCellTextItems(original, nativeLayout, cells),
      { message: "PDF_TEXT_CELLS_NOT_VERIFIED" },
      "existing rejection is the independent control",
    );
    const reconcile = withSpans();
    assert.throws(() => reconcile(original, nativeLayout, cells), {
      message: "PDF_TEXT_CELLS_NOT_VERIFIED",
    });
  });

test("semantic spans retain existing text limit instead of creating an unbounded mapping", () => {
  const original = [item("A".repeat(50_001))];
  const layout = [painted(original[0].text, 0.1, 0.2, 1)];
  assert.throws(() => adapter.reconcileCellTextItems(original, layout, []), {
    message: "PDF_TEXT_LIMIT",
  });
  const reconcile = withSpans();
  assert.throws(() => reconcile(original, layout, []), { message: "PDF_TEXT_LIMIT" });
});
