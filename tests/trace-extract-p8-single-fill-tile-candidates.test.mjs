// Public numeric pretests. Missing helper is API_ABSENT premise RED, not behavior RED.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = await readFile(
  new URL("../lib/trace/record-extract/two-pass-pixel-bridge.ts", import.meta.url),
  "utf8",
);
const ast = ts.createSourceFile("bridge.ts", source, ts.ScriptTarget.Latest, true);
function factory() {
  const matches = ast.statements.filter(
    (n) => ts.isFunctionDeclaration(n) && n.name?.text === "createSingleFillTileCandidates",
  );
  assert.equal(matches.length, 1, "API_ABSENT: private createSingleFillTileCandidates declaration");
  assert.ok(!matches[0].modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
  const js = ts.transpileModule(matches[0].getText(ast), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  // Only this declaration executes: no bridge imports, module state or external effects.
  return new vm.Script(js + "\ncreateSingleFillTileCandidates").runInNewContext(
    Object.create(null),
    { timeout: 1000 },
  );
}
function ledger({ visitFail = Infinity, reserveFail = Infinity } = {}) {
  const failure = new Error("PUBLIC_ACCOUNTING_FIRST_ERROR");
  let visits = 0,
    reserves = 0,
    held = 0,
    total = 0,
    released = 0;
  return {
    failure,
    accounting: {
      visit(n = 1) {
        assert.ok(Number.isSafeInteger(n) && n >= 0);
        if (visits + n > visitFail) throw failure;
        visits += n;
      },
      reserve(bytes) {
        assert.ok(Number.isSafeInteger(bytes) && bytes >= 0);
        if (++reserves > reserveFail) throw failure;
        held += bytes;
        total += bytes;
      },
      release(bytes) {
        assert.ok(Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= held);
        held -= bytes;
        released += bytes;
      },
    },
    stats: () => ({ visits, reserves, held, total, released }),
  };
}
const row = (id, support = [], opaqueOverwritePixels = [], fullyClearedPixels = []) => ({
  id,
  support,
  opaqueOverwritePixels,
  fullyClearedPixels,
});
const sorted = (ids) => [...ids].sort((a, b) => a - b);
const channels = (r) => [r.support, r.opaqueOverwritePixels, r.fullyClearedPixels];
// Brute force oracle: every source pixel against every query pixel; no index/stamps.
function expectedCandidates(rows, pixels, width) {
  return rows
    .filter((r) =>
      channels(r).some((list) =>
        list.some((q) =>
          pixels.some(
            (p) =>
              Math.floor((p % width) / 16) === Math.floor((q % width) / 16) &&
              Math.floor(Math.floor(p / width) / 16) === Math.floor(Math.floor(q / width) / 16),
          ),
        ),
      ),
    )
    .map((r) => r.id);
}
function collect(index, pixels) {
  const ids = [];
  index.forEach(pixels, (id) => {
    assert.ok(Number.isSafeInteger(id) && id >= 0);
    ids.push(id);
  });
  assert.equal(new Set(ids).size, ids.length, "duplicate candidate emission");
  return ids;
}
function withIndex(rows, width, height, run) {
  const create = factory(),
    book = ledger(),
    before = JSON.stringify(rows);
  const index = create(rows, width, height, book.accounting);
  try {
    run(index, book);
  } finally {
    index.dispose();
  }
  assert.equal(JSON.stringify(rows), before, "borrowed rows changed");
  assert.equal(book.stats().held, 0, "scratch retained after dispose");
  assert.equal(book.stats().total, book.stats().released);
}
// Frozen old semantic oracle: exact pixel equality across all rows and channels.
const intersects = (a, b) => a.some((p) => b.some((q) => p === q));
function decide(rows, front, ids, eligible) {
  if (!eligible.has(front)) return null;
  const pixels = rows[front].support;
  let rear = null;
  for (const id of ids) {
    if (id === front) continue;
    const other = rows[id];
    if (
      intersects(pixels, other.opaqueOverwritePixels) ||
      intersects(pixels, other.fullyClearedPixels)
    )
      return null;
    if (!intersects(pixels, other.support)) continue;
    if (id <= front || !eligible.has(id) || rear !== null) return null;
    rear = id;
  }
  return rear;
}
function compareDecisions(rows, width, height, eligible = new Set(rows.map((r) => r.id))) {
  withIndex(rows, width, height, (index) => {
    for (const front of rows) {
      const ids = collect(index, front.support);
      assert.deepEqual(sorted(ids), sorted(expectedCandidates(rows, front.support, width)));
      const expected = decide(
        rows,
        front.id,
        rows.map((r) => r.id),
        eligible,
      );
      assert.equal(decide(rows, front.id, ids, eligible), expected);
      assert.equal(decide(rows, front.id, [...ids].reverse(), eligible), expected);
    }
  });
}
test("tile candidates: identical pixels at boundaries and clipped final tiles", () => {
  const rows = [
    row(0, [15, 16, 527, 528, 1088]),
    row(1, [16]),
    row(2, [15]),
    row(3, [528]),
    row(4, [1088]),
  ];
  withIndex(rows, 33, 33, (index) => {
    for (const pixels of [[15], [16], [527], [528], [1088], []])
      assert.deepEqual(
        sorted(collect(index, pixels)),
        sorted(expectedCandidates(rows, pixels, 33)),
      );
  });
});
test("tile candidates: same tile false positives never become exact proof", () => {
  const rows = [row(0, [1]), row(1, [2]), row(2, [17])];
  withIndex(rows, 32, 32, (index) => {
    assert.deepEqual(sorted(collect(index, [1])), [0, 1]);
    assert.equal(decide(rows, 0, collect(index, [1]), new Set([0, 1, 2])), null);
  });
});
test("tile candidates: opaque-only and clear-only intersections are retained", () => {
  for (const negative of [row(1, [], [17]), row(1, [], [], [17])]) {
    const rows = [row(0, [17]), negative, row(2, [17])];
    withIndex(rows, 32, 32, (index) => {
      assert.deepEqual(sorted(collect(index, [17])), [0, 1, 2]);
      assert.equal(decide(rows, 0, collect(index, [17]), new Set([0, 2])), null);
    });
  }
});
test("tile candidates: cross-channel and cross-tile duplicates emit once", () => {
  const rows = [row(0, [0, 1, 16, 17, 512], [0, 16], [1, 512]), row(1, [17], [17], [17])];
  withIndex(rows, 32, 32, (index) =>
    assert.deepEqual(sorted(collect(index, [0, 1, 16, 17, 512])), [0, 1]),
  );
});
test("tile candidates: reverse repeated queries do not collide with build stamps", () => {
  const rows = [row(0, [0]), row(1, [16]), row(2, [512]), row(3, [528])];
  withIndex(rows, 32, 32, (index) => {
    for (const q of [3, 2, 1, 0, 0, 3, 1, 2, 3, 0])
      assert.deepEqual(sorted(collect(index, rows[q].support)), [q]);
    assert.deepEqual(
      sorted(
        collect(
          index,
          rows.flatMap((r) => r.support),
        ),
      ),
      [0, 1, 2, 3],
    );
    assert.deepEqual(collect(index, []), []);
    assert.deepEqual(sorted(collect(index, [0])), [0]);
  });
});
test("tile candidates: unique rear, multiple rear, earlier paint and ineligible rear", () => {
  compareDecisions([row(0, [1, 17]), row(1, [17])], 32, 32);
  compareDecisions([row(0, [1, 17]), row(1, [17]), row(2, [1])], 32, 32);
  compareDecisions([row(0, [1]), row(1, [1, 17]), row(2, [17])], 32, 32);
  compareDecisions([row(0, [1, 17]), row(1, [17])], 32, 32, new Set([0]));
});
test("tile candidates: deterministic small sets match the exhaustive oracle", () => {
  factory();
  let seed = 0x51f17e;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let trial = 0; trial < 40; trial++) {
    const width = [17, 32, 33][trial % 3],
      height = 33,
      count = 2 + (next() % 7);
    const points = () =>
      sorted(new Set(Array.from({ length: next() % 9 }, () => next() % (width * height))));
    const rows = Array.from({ length: count }, (_, id) => row(id, points(), points(), points()));
    compareDecisions(
      rows,
      width,
      height,
      new Set(rows.filter((r) => (r.id + trial) % 3 !== 0).map((r) => r.id)),
    );
  }
});
test("tile candidates: idempotent disposal prevents further callbacks", () => {
  const create = factory(),
    book = ledger();
  const index = create([row(0, [0])], 32, 32, book.accounting);
  assert.ok(book.stats().held > 0);
  index.dispose();
  index.dispose();
  let calls = 0;
  assert.throws(() =>
    index.forEach([0], () => {
      calls++;
    }),
  );
  assert.equal(calls, 0);
  assert.equal(book.stats().held, 0);
});
test("tile candidates: every construction reserve failure releases prior scratch", () => {
  const create = factory(),
    rows = [row(0, [0, 16, 512]), row(1, [528], [16], [0])];
  const control = ledger(),
    live = create(rows, 32, 32, control.accounting);
  const { reserves } = control.stats();
  live.dispose();
  assert.ok(reserves > 0);
  for (let at = 0; at < reserves; at++) {
    const book = ledger({ reserveFail: at });
    assert.throws(
      () => create(rows, 32, 32, book.accounting),
      (e) => e === book.failure,
    );
    assert.equal(book.stats().held, 0);
  }
});
test("tile candidates: construction visit failure preserves first error and cleanup", () => {
  const create = factory(),
    rows = [row(0, [0, 16, 512]), row(1, [528], [16], [0])];
  const control = ledger(),
    live = create(rows, 32, 32, control.accounting);
  const { visits } = control.stats();
  live.dispose();
  assert.ok(visits > 0);
  for (const cap of new Set([0, Math.floor(visits / 2), visits - 1])) {
    const book = ledger({ visitFail: cap });
    assert.throws(
      () => create(rows, 32, 32, book.accounting),
      (e) => e === book.failure,
    );
    assert.equal(book.stats().held, 0);
  }
});
test("tile candidates: callback first error is not swallowed or replaced", () => {
  withIndex([row(0, [0]), row(1, [1])], 32, 32, (index) => {
    const failure = new Error("PUBLIC_CALLBACK_FIRST_ERROR");
    let calls = 0;
    assert.throws(
      () =>
        index.forEach([0], () => {
          calls++;
          throw failure;
        }),
      (e) => e === failure,
    );
    assert.equal(calls, 1);
  });
});
test("tile candidates: query visit failure emits no callback and allows cleanup", () => {
  const create = factory(),
    base = ledger();
  let deny = false;
  const index = create([row(0, [0]), row(1, [1])], 32, 32, {
    ...base.accounting,
    visit(n = 1) {
      if (deny) throw base.failure;
      base.accounting.visit(n);
    },
  });
  let calls = 0;
  deny = true;
  try {
    assert.throws(
      () =>
        index.forEach([0], () => {
          calls++;
        }),
      (e) => e === base.failure,
    );
    assert.equal(calls, 0);
  } finally {
    index.dispose();
  }
  assert.equal(base.stats().held, 0);
});

test("tile candidates: separated tiles have linear accounted work", () => {
  // 4,000 distinct one-pixel tiles: a full row scan needs at least 16M
  // row comparisons, while bucket construction/query should stay linear.
  const count = 4000,
    width = 16 * 50,
    height = 16 * 80;
  const rows = Array.from({ length: count }, (_, id) => {
    const pixel = Math.floor(id / 50) * 16 * width + (id % 50) * 16;
    return row(id, [pixel], [pixel], [pixel]);
  });
  withIndex(rows, width, height, (index, book) => {
    for (const r of rows) assert.deepEqual(collect(index, r.support), [r.id]);
    assert.ok(book.stats().visits <= 20 * count, "SEPARATED_TILE_WORK_IS_LINEAR");
  });
});
