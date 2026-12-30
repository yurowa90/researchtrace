// P8 integration pretests contain synthetic operator data and identities only.
import test from "node:test";
import assert from "node:assert/strict";
import {
  snapshotPdfOperators,
  selectExtractionContext,
} from "../lib/trace/record-extract/read-adapter.ts";
import { ruledRecordFixture } from "./fixtures/record-extract/ruled-corpus.mjs";
import { recordFixture } from "./fixtures/record-extract/corpus.mjs";

test("P8 operator snapshot survives PDF renderer Path2D cache replacement", () => {
  const path = new Float32Array([0, 30, 1000, 1, 900, 1000]);
  const bounds = new Float32Array([30, 1000, 900, 1000]);
  const original = { fnArray: [12], argsArray: [[20, [path], bounds]] };
  const snapshot = snapshotPdfOperators(original, 12);
  original.argsArray[0][1][0] = { rendererCache: true };
  bounds[0] = 0;
  path[1] = 0;
  assert.deepEqual(Array.from(snapshot.argsArray[0][1][0]), [0, 30, 1000, 1, 900, 1000]);
  assert.deepEqual(Array.from(snapshot.argsArray[0][2]), [30, 1000, 900, 1000]);
});

test("P8 auto selection chooses ruled profile without changing source identity or hash", () => {
  const fixture = ruledRecordFixture();
  fixture.context.layoutVersion = "TRACE-auto-2";
  const original = structuredClone(fixture.context);
  const selected = selectExtractionContext(fixture.pages, fixture.context);
  assert.equal(selected.layoutVersion, "TRACE-neis-ruled-1");
  assert.equal(selected.extractorVersion, "TRACE-extract-2");
  assert.equal(selected.sha256, fixture.context.sha256);
  assert.deepEqual(selected.expectedIdentity, fixture.context.expectedIdentity);
  assert.deepEqual(fixture.context, original);
});

test("P8 recognized native format is not downgraded when another page footer mismatches", () => {
  const fixture = ruledRecordFixture();
  fixture.context.layoutVersion = "TRACE-auto-2";
  fixture.pages[1].items.find((i) => i.text === "합성학생가").text = "합성학생나";
  assert.equal(
    selectExtractionContext(fixture.pages, fixture.context).layoutVersion,
    "TRACE-neis-ruled-1",
  );
});

test("P8 auto selection retains strict canonical parsing for unruled legacy fixtures", () => {
  const fixture = recordFixture();
  fixture.context.layoutVersion = "TRACE-auto-2";
  assert.equal(
    selectExtractionContext(fixture.pages, fixture.context).layoutVersion,
    "TRACE-nais-2",
  );
});

test("P8 explicit legacy profile is not silently granted a native exception", () => {
  const fixture = recordFixture();
  fixture.context.layoutVersion = "TRACE-nais-1";
  assert.deepEqual(selectExtractionContext(fixture.pages, fixture.context), fixture.context);
});

test("P8 public parser dispatches the explicitly registered ruled profile", async () => {
  const { parseRecord } = await import("../lib/trace/record-extract/parse.ts");
  const fixture = ruledRecordFixture();
  const result = parseRecord(fixture.pages, fixture.context);
  assert.equal(result.identity, "matched");
  assert.equal(result.data.grades.length, 4);
  assert.ok(!result.issues.some((i) => i.severity === "blocking"));
});

test("P8 snapshot bounds the total copied geometry across operators", () => {
  const path = new Float32Array(600000);
  assert.throws(
    () =>
      snapshotPdfOperators(
        {
          fnArray: [12, 12],
          argsArray: [
            [20, [path], [0, 0, 1, 1]],
            [20, [path], [0, 0, 1, 1]],
          ],
        },
        12,
      ),
    /PDF_GEOMETRY_LIMIT/,
  );
});
test("P8 pinned empty-path sentinel is preserved without broad null acceptance", () => {
  assert.deepEqual(
    snapshotPdfOperators({ fnArray: [12], argsArray: [[28, [null], null]] }, 12).argsArray,
    [[28, [null], null]],
  );
  assert.throws(() =>
    snapshotPdfOperators({ fnArray: [12], argsArray: [[20, [null], [0, 0, 1, 1]]] }, 12),
  );
});

test("P8 painted text remains separate across neighboring table cells", async () => {
  const { paintedTextItems } = await import("../lib/trace/record-extract/read-adapter.ts");
  const source = {
    fnArray: [34, 34],
    argsArray: [[[{ unicode: "학년" }]], [[{ unicode: "수업일수" }]]],
  };
  const structure = {
    textPaints: [
      { order: 0, visible: true, bbox: [0.05, 0.1, 0.04, 0.01] },
      { order: 1, visible: true, bbox: [0.12, 0.1, 0.07, 0.01] },
    ],
  };
  const items = paintedTextItems(source, structure, 34);
  assert.deepEqual(
    items.map((i) => [i.text, i.x, i.width]),
    [
      ["학년", 0.05, 0.04],
      ["수업일수", 0.12, 0.07],
    ],
  );
});
test("P8 unverified painted text cannot silently become an extraction item", async () => {
  const { paintedTextItems } = await import("../lib/trace/record-extract/read-adapter.ts");
  assert.equal(typeof paintedTextItems, "function");
  assert.throws(() =>
    paintedTextItems(
      { fnArray: [34], argsArray: [[[{ unicode: "가상" }]]] },
      { textPaints: [] },
      34,
    ),
  );
  assert.throws(() =>
    paintedTextItems(
      { fnArray: [34], argsArray: [[[{ unicode: "가상" }]]] },
      { textPaints: [{ order: 0, visible: false, bbox: [0.1, 0.1, 0.1, 0.01] }] },
      34,
    ),
  );
});

test("P8 original single-cell text keeps its exact API geometry despite paint quantization", async () => {
  const { reconcileCellTextItems } = await import("../lib/trace/record-extract/read-adapter.ts");
  const original = [{ text: "가상학교", x: 0.1, y: 0.11, width: 0.1, height: 0.01 }];
  const painted = [{ text: "가상학교", x: 0.097, y: 0.108, width: 0.106, height: 0.016 }];
  const cells = [{ page: 1, x0: 0.1, y0: 0.11, x1: 0.21, y1: 0.125, items: [] }];
  assert.deepEqual(reconcileCellTextItems(original, painted, cells), original);
});
test("P8 only cross-cell API text is replaced by fully contained matching paints", async () => {
  const { reconcileCellTextItems } = await import("../lib/trace/record-extract/read-adapter.ts");
  const original = [{ text: "기타 질병", x: 0.1, y: 0.1, width: 0.3, height: 0.01 }];
  const painted = [
    { text: "기타", x: 0.11, y: 0.1, width: 0.04, height: 0.01 },
    { text: "질병", x: 0.31, y: 0.1, width: 0.04, height: 0.01 },
  ];
  const cells = [
    { page: 1, x0: 0.1, y0: 0.09, x1: 0.2, y1: 0.12, items: [] },
    { page: 1, x0: 0.3, y0: 0.09, x1: 0.4, y1: 0.12, items: [] },
  ];
  assert.deepEqual(
    reconcileCellTextItems(original, painted, cells).map((i) => i.text.trim()),
    ["기타", "질병"],
  );
});
test("P8 cross-cell text with uncertain paint boundary is not shrunk into a cell", async () => {
  const { reconcileCellTextItems } = await import("../lib/trace/record-extract/read-adapter.ts");
  assert.equal(typeof reconcileCellTextItems, "function");
  const original = [{ text: "기타 질병", x: 0.1, y: 0.1, width: 0.3, height: 0.01 }];
  const painted = [
    { text: "기타", x: 0.11, y: 0.1, width: 0.1, height: 0.01 },
    { text: "질병", x: 0.31, y: 0.1, width: 0.04, height: 0.01 },
  ];
  const cells = [
    { page: 1, x0: 0.1, y0: 0.09, x1: 0.2, y1: 0.12, items: [] },
    { page: 1, x0: 0.3, y0: 0.09, x1: 0.4, y1: 0.12, items: [] },
  ];
  assert.throws(() => reconcileCellTextItems(original, painted, cells));
});

test("P8 repeated labels cannot link to paints at another location", async () => {
  const { reconcileCellTextItems } = await import("../lib/trace/record-extract/read-adapter.ts");
  assert.equal(typeof reconcileCellTextItems, "function");
  const original = [
    { text: "0", x: 0.1, y: 0.1, width: 0.04, height: 0.01 },
    { text: "0", x: 0.3, y: 0.1, width: 0.04, height: 0.01 },
  ];
  const painted = [
    { text: "0", x: 0.3, y: 0.1, width: 0.04, height: 0.01 },
    { text: "0", x: 0.1, y: 0.1, width: 0.04, height: 0.01 },
  ];
  const cells = [
    { page: 1, x0: 0.09, y0: 0.09, x1: 0.2, y1: 0.12, items: [] },
    { page: 1, x0: 0.29, y0: 0.09, x1: 0.4, y1: 0.12, items: [] },
  ];
  assert.throws(() => reconcileCellTextItems(original, painted, cells));
});
test("P8 original and painted text must preserve every nonblank character in order", async () => {
  const { reconcileCellTextItems } = await import("../lib/trace/record-extract/read-adapter.ts");
  assert.equal(typeof reconcileCellTextItems, "function");
  const original = [{ text: "12", x: 0.1, y: 0.1, width: 0.04, height: 0.01 }];
  const cells = [{ page: 1, x0: 0.09, y0: 0.09, x1: 0.2, y1: 0.12, items: [] }];
  for (const text of ["1", "21", "123"])
    assert.throws(() => reconcileCellTextItems(original, [{ ...original[0], text }], cells));
});
