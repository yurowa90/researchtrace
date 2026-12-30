// B7 reader-owner pretests on public synthetic inputs only.
// Extract the private candidate helper; no renderer, product predicate, or native
// acceptance result supplies the expected owner. API absence is premise RED.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const sourcePath = resolve(root, "lib/trace/record-extract/observed-read.ts");
const source = await readFile(sourcePath, "utf8");
const sourceSha = "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const contract = JSON.parse(
  await readFile(
    resolve(root, "tests/fixtures/record-extract/marker-single-owner-contract.json"),
    "utf8",
  ),
);
let api = {},
  present = true;
try {
  await readFile(resolve(root, "scripts/p8-marker-support-candidate.mjs"), "utf8");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  present = false;
}
if (present) api = await import("../scripts/p8-marker-support-candidate.mjs");
function needApi() {
  assert.equal(
    typeof api.createMarkerSupportCandidate,
    "function",
    "API_ABSENT: createMarkerSupportCandidate",
  );
  assert.equal(hash(source), sourceSha, "PINNED_OBSERVED_READER");
}
async function helper(name = "markerSourceOwnedAway") {
  needApi();
  const plugin = await api.createMarkerSupportCandidate({ root, enabled: true });
  const value = await plugin.transform(source, sourcePath);
  const code = typeof value === "string" ? value : value?.code;
  assert.equal(typeof code, "string", "READER_TRANSFORM_APPLIED");
  const ast = ts.createSourceFile("reader.ts", code, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0);
  const found = [];
  function walk(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found.push(node);
    ts.forEachChild(node, walk);
  }
  walk(ast);
  assert.equal(found.length, 1, "ONE_PRIVATE_READER_HELPER: " + name);
  const fn = found[0];
  assert.equal(fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false, false);
  const js = ts.transpileModule(fn.getText(ast), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return vm.runInNewContext(js + "\n" + name, Object.create(null), { timeout: 1000 });
}

function fixture() {
  // H0 source arithmetic is fixed independently of candidate output. These
  // paint boxes are synthetic inside-cell examples, not measured native alpha.
  const scale = 42.85714 / 100,
    right = 170 + 2 * 500 * 0.001 * 10 * scale;
  assert.deepEqual(contract.source.textMatrix, [1, 0, 0, 1, 170, 525]);
  assert.equal(contract.source.horizontalScalePercent, 42.85714);
  assert.deepEqual(contract.geometry.expectedOwnerDevice, [75, 509.25, 180, 556.5]);
  assert.deepEqual(contract.geometry.targetDevice, [180, 509.25, 390, 556.5]);
  assert.ok(right < 180);
  const sourceCells = [
    [75, 180],
    [180, 390],
    [390, 480],
  ].map(([l, r]) => ({
    x0: l / 750,
    y0: 509.25 / 1050,
    x1: r / 750,
    y1: 556.5 / 1050,
  }));
  const tiles = [[180 / 750, 509.25 / 1050, 210 / 750, 47.25 / 1050]];
  const expectedOwners = new Map([
    [
      17,
      {
        owner: 0,
        ambiguous: false,
        boxes: [[170 / 750, 515 / 1050, (right - 170) / 750, 10 / 1050]],
      },
    ],
  ]);
  const paint = (x, w) => ({
    kind: "fill",
    callOrdinal: 0,
    bbox: [x / 750, 516 / 1050, w / 750, 9 / 1050],
  });
  return {
    text: { order: 17, visible: true, bbox: [0.2265625, 0.4921875, 0.015625, 0.015625] },
    tiles,
    layoutText: "12",
    expectedOwners,
    sourceCells,
    glyphs: [
      { operatorOrder: 1, unicode: "X", paints: [] },
      { operatorOrder: 17, glyphOrdinal: 0, unicode: "1", paints: [paint(170, 2)] },
      { operatorOrder: 23, unicode: "Y", paints: [] },
      {
        operatorOrder: 17,
        glyphOrdinal: 1,
        unicode: "2",
        paints: [{ ...paint(173, 3), callOrdinal: 1 }],
      },
    ],
  };
}
// Full independent cell scan, not the product's bucket-index implementation.
function owner(cells, box) {
  const ids = [];
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (box[0] >= c.x0 && box[1] >= c.y0 && box[0] + box[2] <= c.x1 && box[1] + box[3] <= c.y1)
      ids.push(i);
  }
  return ids.length === 1 ? ids[0] : undefined;
}
function invoke(fn, f, visit = () => {}, uniqueOwner = (box) => owner(f.sourceCells, box)) {
  return fn(
    f.text,
    f.tiles,
    f.expectedOwners,
    f.sourceCells,
    f.glyphs,
    uniqueOwner,
    visit,
    f.layoutText,
  );
}
function thrown(action) {
  try {
    action();
  } catch (error) {
    return { threw: true, error };
  }
  return { threw: false };
}

test("B7 owner candidate API is required and defaults off", async () => {
  needApi();
  for (const options of [{ root }, { root, enabled: false }]) {
    const p = await api.createMarkerSupportCandidate(options);
    const value = await p.transform(source, sourcePath);
    assert.equal(typeof value === "string" ? value : value?.code, undefined);
  }
});

test("B7 H0 source arithmetic permits a shared boundary without owner reassignment", async () => {
  const fn = await helper(),
    f = fixture(),
    original = structuredClone(f),
    calls = [];
  assert.equal(f.sourceCells[0].x1, f.tiles[0][0]);
  assert.equal(
    invoke(
      fn,
      f,
      () => {},
      (box) => {
        calls.push([...box]);
        return owner(f.sourceCells, box);
      },
    ),
    true,
  );
  assert.deepEqual(calls, [f.glyphs[1].paints[0].bbox, f.glyphs[3].paints[0].bbox]);
  assert.deepEqual(f, original);
  assert.equal(await readFile(sourcePath, "utf8"), source);
});

test("B7 hidden, PAGE, nonfinite and malformed source bbox cannot authorize separation", async () => {
  const fn = await helper();
  for (const mutate of [
    (f) => {
      f.text.visible = false;
    },
    (f) => {
      f.text.bbox = [0, 0, 1, 1];
    },
    (f) => {
      f.text.bbox = [0.1, 0.2, 0.3];
    },
    (f) => {
      f.text.bbox = [0.1, 0.2, 0.3, 0.4, 0.5];
    },
    (f) => {
      f.text.bbox[0] = NaN;
    },
    (f) => {
      f.text.bbox[1] = Infinity;
    },
  ]) {
    const f = fixture();
    mutate(f);
    assert.equal(invoke(fn, f), false);
  }
});

test("B7 missing, ambiguous and invalid source owner cannot be selected from actual ink", async () => {
  const fn = await helper();
  for (const mutate of [
    (f) => f.expectedOwners.clear(),
    (f) => {
      f.expectedOwners.get(17).ambiguous = true;
    },
    (f) => {
      f.expectedOwners.get(17).owner = undefined;
    },
    (f) => {
      f.expectedOwners.get(17).owner = -1;
    },
    (f) => {
      f.expectedOwners.get(17).owner = 3;
    },
    (f) => {
      f.sourceCells[0].x1 = f.sourceCells[0].x0;
    },
    (f) => {
      f.sourceCells[0].y0 = NaN;
    },
  ]) {
    const f = fixture();
    mutate(f);
    let calls = 0;
    assert.equal(
      invoke(
        fn,
        f,
        () => {},
        () => {
          calls++;
          return 0;
        },
      ),
      false,
    );
    assert.equal(calls, 0, "SOURCE_OWNER_MUST_BE_FIXED_BEFORE_ACTUAL_OWNER");
  }
});

test("B7 positive-area owner overlap with any target rejects, boundary-only remains allowed", async () => {
  const fn = await helper(),
    f = fixture();
  assert.equal(invoke(fn, f), true);
  f.tiles.push([100 / 750, 520 / 1050, 5 / 750, 5 / 1050]);
  assert.equal(invoke(fn, f), false, "SECOND_TILE_CANNOT_BE_IGNORED");
});

test("B7 matching source order must exist, even with valid stored owner and unrelated glyphs", async () => {
  const fn = await helper();
  for (const glyphs of [[], fixture().glyphs.filter((g) => g.operatorOrder !== 17)]) {
    const f = fixture();
    f.glyphs = glyphs;
    assert.equal(invoke(fn, f), false);
  }
  const f = fixture();
  f.text.order = 99;
  f.expectedOwners.set(99, structuredClone(f.expectedOwners.get(17)));
  assert.equal(invoke(fn, f), false);
});

test("B7 every matching glyph and every paint must retain the original owner", async () => {
  const fn = await helper();
  for (const mutate of [
    (f) => {
      f.glyphs[3].paints[0].bbox = [400 / 750, 516 / 1050, 3 / 750, 9 / 1050];
    },
    (f) => {
      f.glyphs[3].paints.push({
        kind: "stroke",
        callOrdinal: 2,
        bbox: [400 / 750, 516 / 1050, 3 / 750, 9 / 1050],
      });
    },
    (f) => {
      f.glyphs[1].paints[0].bbox = null;
    },
    (f) => {
      f.glyphs[3].paints = [];
    },
  ]) {
    const f = fixture();
    mutate(f);
    assert.equal(invoke(fn, f), false);
  }
  assert.equal(
    invoke(
      fn,
      fixture(),
      () => {},
      () => undefined,
    ),
    false,
  );
});

test("B7 validated no-draw whitespace is retained, meaningful no-paint is rejected", async () => {
  const fn = await helper(),
    f = fixture();
  f.glyphs[1].unicode = " \t\n";
  f.glyphs[1].paints = [];
  f.layoutText = " \t\n2";
  assert.equal(invoke(fn, f), true);
  f.glyphs[1].unicode = "1";
  f.layoutText = "12";
  assert.equal(invoke(fn, f), false);
});

test("B7 visit failures including undefined propagate at every observed visit without mutation", async () => {
  const fn = await helper(),
    f = fixture(),
    original = structuredClone(f);
  let count = 0;
  assert.equal(
    invoke(fn, f, () => {
      count++;
    }),
    true,
  );
  assert.ok(count >= f.glyphs.length, "WHOLE_GLYPH_SCAN_IS_ACCOUNTED");
  for (const error of [undefined, Object.freeze({ kind: "public-owner-visit-failure" })])
    for (let at = 1; at <= count; at++) {
      let seen = 0;
      const outcome = thrown(() =>
        invoke(fn, f, () => {
          if (++seen === at) throw error;
        }),
      );
      assert.equal(outcome.threw, true);
      assert.equal(outcome.error, error);
      assert.equal(seen, at);
      assert.deepEqual(f, original);
    }
});

test("B7 actual-owner failure does not become a successful empty match", async () => {
  const fn = await helper(),
    f = fixture();
  for (const error of [undefined, Object.freeze({ kind: "public-owner-query-failure" })]) {
    const before = structuredClone(f);
    const outcome = thrown(() =>
      invoke(
        fn,
        f,
        () => {},
        () => {
          throw error;
        },
      ),
    );
    assert.equal(outcome.threw, true);
    assert.equal(outcome.error, error);
    assert.deepEqual(f, before);
  }
});

// OW expected results come from frozen source layout "12", not surviving
// candidate glyphs. A deleted complete glyph must not redefine the source.
test("B7 OW1-4 source layout binds every ordinal, Unicode span and whitespace paint", async () => {
  const fn = await helper();
  for (const [label, mutate] of [
    ["OW-1 second matching glyph deleted", (f) => f.glyphs.splice(3, 1)],
    ["first matching glyph deleted", (f) => f.glyphs.splice(1, 1)],
    [
      "OW-2 duplicate ordinal",
      (f) => {
        f.glyphs[3].glyphOrdinal = 0;
      },
    ],
    [
      "missing ordinal field",
      (f) => {
        delete f.glyphs[3].glyphOrdinal;
      },
    ],
    [
      "ordinal gap",
      (f) => {
        f.glyphs[3].glyphOrdinal = 2;
      },
    ],
    [
      "OW-3 source prefix only",
      (f) => {
        f.layoutText = "1";
      },
    ],
    [
      "unconsumed source suffix",
      (f) => {
        f.layoutText = "123";
      },
    ],
    [
      "same length wrong Unicode",
      (f) => {
        f.glyphs[3].unicode = "3";
      },
    ],
    [
      "OW-4 whitespace paint belongs elsewhere",
      (f) => {
        f.glyphs[1].unicode = " ";
        f.layoutText = " 2";
        f.glyphs[1].paints[0].bbox = [400 / 750, 516 / 1050, 2 / 750, 9 / 1050];
      },
    ],
  ]) {
    const f = fixture();
    mutate(f);
    const before = structuredClone(f);
    assert.equal(invoke(fn, f), false, label);
    assert.deepEqual(f, before, label);
  }
});

// ownerOf is a dependency seam: it returns the already checked source owner,
// never an owner inferred from support pixels. This tests the caller rule
// separately from markerSourceOwnedAway; it is not a native registration proof.
test("B7 RO1-5 page hazards veto before owner calls and all overlapping rows share one owner", async () => {
  const fn = await helper("markerSourceExceptionRows");
  const f = fixture();
  const a = f.text;
  const b = { order: 23, visible: true, bbox: [0.515, 0.4921875, 0.01, 0.015625] };
  const far = { order: 30, visible: true, bbox: [0.01, 0.01, 0.01, 0.01] };
  const diagonal = [{ reason: "diagonal_stroke", order: 5, bbox: [0, 0, 1, 1] }];
  const run = (rows, hazards, owners) => {
    const before = structuredClone({ rows, hazards, tiles: f.tiles });
    const calls = [];
    const result = fn(
      rows,
      f.tiles,
      hazards,
      (row) => {
        assert.equal(rows.includes(row), true, "ORIGINAL_ROW_IDENTITY");
        calls.push(row.order);
        return owners[row.order];
      },
      () => {},
    );
    assert.deepEqual({ rows, hazards, tiles: f.tiles }, before);
    return { result, calls };
  };
  assert.deepEqual(
    run([a, far], diagonal, { 17: 0 }),
    { result: true, calls: [17] },
    "RO-1 / RO-5",
  );
  for (const extra of [
    { reason: "text_clip", bbox: [0.9, 0.9, 0.01, 0.01] },
    { reason: "hidden_text", bbox: [0.9, 0.9, 0.01, 0.01] },
    { reason: "unresolved_text_bbox", bbox: [0.9, 0.9, 0.01, 0.01] },
    { bbox: [0.9, 0.9, 0.01, 0.01] },
  ]) {
    assert.deepEqual(
      run([a], [...diagonal, extra], { 17: 0 }),
      { result: false, calls: [] },
      "RO-2 page-wide veto",
    );
  }
  assert.deepEqual(run([a], diagonal, {}), { result: false, calls: [17] }, "RO-3 unresolved owner");
  assert.deepEqual(
    run([a, b], diagonal, { 17: 0, 23: 2 }),
    { result: false, calls: [17, 23] },
    "RO-4 different owners",
  );
  assert.deepEqual(
    run([a, b], diagonal, { 17: 0, 23: 0 }),
    { result: true, calls: [17, 23] },
    "RO-4 shared owner zero is valid",
  );
  assert.deepEqual(
    run([far, a, far, b], diagonal, { 17: 0, 23: 0 }),
    { result: true, calls: [17, 23] },
    "RO-5 far rows never delegated",
  );
});
