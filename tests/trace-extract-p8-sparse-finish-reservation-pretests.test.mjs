// Synthetic numeric unit contracts only; no renderer/source authority or bridge success.
// New API pretests: current code ignoring finishAccounting must genuinely fail these.
import test from "node:test";
import assert from "node:assert/strict";
import { createSparsePixelProvenance } from "../lib/trace/record-extract/sparse-pixel-provenance.ts";
const ERROR = { message: "PDF_PIXEL_PROVENANCE_NOT_VERIFIED" };
const LIMIT = { message: "PDF_RASTER_LIMIT" };
const frame = () => Array(16).fill(255);
function options(peakBytes = 8, readBytes = 16) {
  return {
    width: 4,
    height: 1,
    initialPixel: [255, 255, 255, 255],
    manifest: [],
    limits: { peakBytes, readBytes, memberships: 100, originVisits: 100 },
  };
}
// Existing explicit initial allocation: manifest.length*64+4 = 4.
// Borrowed frame length16 at fixed pool8 needs exactly12, not16 or the whole pool.
function ledger(cap = 12, onRetain) {
  const log = { attempts: [], releases: [], held: 0, peak: 0 };
  const api = {
    retainBytes(n) {
      log.attempts.push(n);
      if (n > cap - log.held) throw Error("PDF_RASTER_LIMIT");
      log.held += n;
      log.peak = Math.max(log.peak, log.held);
      onRetain?.(n);
    },
    releaseBytes(n) {
      assert.ok(n <= log.held);
      log.releases.push(n);
      log.held -= n;
    },
  };
  return { log, api };
}
function countedFrame(onRead) {
  let reads = 0;
  const value = { length: 16 };
  for (let i = 0; i < 16; i++)
    Object.defineProperty(value, String(i), {
      get() {
        reads++;
        onRead?.(i);
        return 255;
      },
    });
  return { value, reads: () => reads };
}
function revoked(s) {
  assert.throws(() => s.finish(), ERROR);
  s.dispose();
  s.dispose();
}
test("standalone controls: exact borrowed peak succeeds; fixed insufficient peak still refuses", () => {
  const enough = createSparsePixelProvenance(options(20));
  const r = enough.finish({ finalRGBA: frame() });
  assert.equal(r.finalFrameVerified, true);
  assert.deepEqual(r.paints, []);
  assert.deepEqual(r.currentOrigins(0), []);
  assert.equal(r.stats.peakBytes, 20);
  assert.equal(r.stats.readBytes, 16);
  enough.dispose();
  assert.throws(() => r.stats, ERROR);
  const short = createSparsePixelProvenance(options());
  const f = countedFrame();
  assert.throws(() => short.finish({ finalRGBA: f.value }), LIMIT);
  assert.equal(f.reads(), 0);
  revoked(short);
});
test("exact shared deficit is prepaid, returned before result and reflected in actual local peak", () => {
  const l = ledger(),
    s = createSparsePixelProvenance({ ...options(), finishAccounting: l.api });
  const f = countedFrame(() =>
    assert.equal(l.log.held, 12, "extra already retained before every comparison read"),
  );
  let properties = 0;
  try {
    const r = s.finish({
      get finalRGBA() {
        properties++;
        return f.value;
      },
    });
    assert.equal(properties, 1);
    assert.equal(r.finalFrameVerified, true);
    assert.deepEqual(r.paints, []);
    assert.deepEqual(r.currentOrigins(3), []);
    assert.equal(r.stats.readBytes, 16);
    assert.equal(r.stats.peakBytes, 20);
    assert.deepEqual(l.log.attempts, [12]);
    assert.deepEqual(l.log.releases, [12]);
    assert.equal(l.log.held, 0);
    assert.ok(f.reads() > 0);
    s.dispose();
    s.dispose();
    assert.deepEqual(l.log.releases, [12]);
    assert.throws(() => r.finalFrameVerified, ERROR);
  } finally {
    s.dispose();
  }
});
test("shared extra minus one refuses before comparing; failed retain never releases", () => {
  const l = ledger(11),
    s = createSparsePixelProvenance({ ...options(), finishAccounting: l.api }),
    f = countedFrame();
  assert.throws(() => s.finish({ finalRGBA: f.value }), LIMIT);
  assert.deepEqual(l.log.attempts, [12]);
  assert.deepEqual(l.log.releases, []);
  assert.equal(l.log.held, 0);
  assert.equal(f.reads(), 0);
  revoked(s);
});
test("read limit and wrong final length reject before any extra retention", () => {
  for (const wrongLength of [false, true]) {
    const l = ledger(),
      s = createSparsePixelProvenance({
        ...options(8, wrongLength ? 16 : 15),
        finishAccounting: l.api,
      }),
      f = countedFrame();
    if (wrongLength) f.value.length = 15;
    assert.throws(() => s.finish({ finalRGBA: f.value }), wrongLength ? ERROR : LIMIT);
    assert.deepEqual(l.log.attempts, []);
    assert.deepEqual(l.log.releases, []);
    assert.equal(f.reads(), 0);
    revoked(s);
  }
});
test("zero deficit and no final frame do not call finish accounting", () => {
  for (const final of [false, true]) {
    const l = ledger(),
      s = createSparsePixelProvenance({ ...options(20), finishAccounting: l.api });
    const r = final ? s.finish({ finalRGBA: frame() }) : s.finish();
    assert.equal(r.finalFrameVerified, final);
    assert.deepEqual(l.log.attempts, []);
    assert.deepEqual(l.log.releases, []);
    s.dispose();
  }
});
test("retain LIMIT is preserved and does not refund an unacquired lease", () => {
  let attempts = 0,
    releases = 0;
  const s = createSparsePixelProvenance({
    ...options(),
    finishAccounting: {
      retainBytes() {
        attempts++;
        throw Error("PDF_RASTER_LIMIT");
      },
      releaseBytes() {
        releases++;
      },
    },
  });
  const f = countedFrame();
  assert.throws(() => s.finish({ finalRGBA: f.value }), LIMIT);
  assert.equal(attempts, 1);
  assert.equal(releases, 0);
  assert.equal(f.reads(), 0);
  revoked(s);
});
for (const mode of ["mismatch", "getter-throw", "dispose-on-read"])
  test(`successful retention is released once after ${mode}`, () => {
    const l = ledger();
    let s;
    s = createSparsePixelProvenance({ ...options(), finishAccounting: l.api });
    const f = countedFrame((i) => {
      assert.equal(l.log.held, 12);
      if (i === 0) {
        if (mode === "getter-throw") throw Error("BYTE_GETTER");
        if (mode === "dispose-on-read") s.dispose();
      }
    });
    const value = mode === "mismatch" ? frame() : f.value;
    if (mode === "mismatch") value[0] = 0;
    assert.throws(() => s.finish({ finalRGBA: value }), ERROR);
    assert.deepEqual(l.log.attempts, [12]);
    assert.deepEqual(l.log.releases, [12]);
    assert.equal(l.log.held, 0);
    revoked(s);
    assert.deepEqual(l.log.releases, [12]);
  });
for (const mode of ["finish", "push", "dispose"])
  test(`swallowed ${mode} during successful retain cannot let outer finish succeed`, () => {
    let s,
      nestedCaught = false;
    const l = ledger(12, () => {
      try {
        if (mode === "finish") s.finish();
        else if (mode === "push") s.push({});
        else s.dispose();
      } catch {
        nestedCaught = true;
      }
    });
    s = createSparsePixelProvenance({ ...options(), finishAccounting: l.api });
    const f = countedFrame();
    assert.throws(() => s.finish({ finalRGBA: f.value }), ERROR);
    if (mode !== "dispose") assert.equal(nestedCaught, true);
    assert.deepEqual(l.log.attempts, [12]);
    assert.deepEqual(l.log.releases, [12]);
    assert.equal(l.log.held, 0);
    assert.equal(f.reads(), 0);
    revoked(s);
    assert.deepEqual(l.log.releases, [12]);
  });
test("callback references are snapshotted once at construction, not reread at finish", () => {
  const l = ledger(),
    input = { ...options(), finishAccounting: l.api },
    s = createSparsePixelProvenance(input);
  l.api.retainBytes = () => {
    throw Error("REPLACED_RETAIN");
  };
  l.api.releaseBytes = () => {
    throw Error("REPLACED_RELEASE");
  };
  input.finishAccounting = {
    retainBytes() {
      throw Error("REPLACED_OBJECT");
    },
    releaseBytes() {},
  };
  try {
    const r = s.finish({ finalRGBA: frame() });
    assert.equal(r.finalFrameVerified, true);
    assert.deepEqual(l.log.attempts, [12]);
    assert.deepEqual(l.log.releases, [12]);
    assert.equal(l.log.held, 0);
  } finally {
    s.dispose();
  }
});
test("accessor, inherited, missing and non-function accounting methods are refused without getter execution", () => {
  let reads = 0;
  const getter = () => {
    reads++;
    throw Error("ACCOUNTING_GETTER");
  };
  const malformed = [
    {},
    { retainBytes() {} },
    { retainBytes: 1, releaseBytes() {} },
    Object.create({ retainBytes() {}, releaseBytes() {} }),
  ];
  for (const key of ["retainBytes", "releaseBytes"]) {
    const api = { retainBytes() {}, releaseBytes() {} };
    Object.defineProperty(api, key, { get: getter });
    malformed.push(api);
  }
  for (const api of malformed)
    assert.throws(
      () => createSparsePixelProvenance({ ...options(), finishAccounting: api }),
      ERROR,
    );
  const input = options();
  Object.defineProperty(input, "finishAccounting", { get: getter });
  assert.throws(() => createSparsePixelProvenance(input), ERROR);
  assert.equal(reads, 0);
});
test("finish accounting cannot fund push storage beyond the original fixed pool", () => {
  const source = {
    paintId: 0,
    operatorOrder: 0,
    callOrdinal: 0,
    kind: "text-fill",
    glyphOrdinal: 0,
  };
  const l = ledger(100000),
    s = createSparsePixelProvenance({
      ...options(68, 1000),
      manifest: [source],
      finishAccounting: l.api,
    });
  assert.throws(
    () =>
      s.push({
        source,
        support: [0],
        clipped: [0],
        opaqueOverwritePixels: [],
        fullyClearedPixels: [],
        boundaryContact: false,
        outsidePage: "unknown",
        tiles: [
          {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            beforeRGBA: [255, 255, 255, 255],
            afterRGBA: [0, 0, 0, 255],
          },
        ],
      }),
    LIMIT,
  );
  assert.deepEqual(l.log.attempts, []);
  assert.deepEqual(l.log.releases, []);
  revoked(s);
});

for (const method of ["retainBytes", "releaseBytes"]) {
  test(`captured ${method} ignores subsequently poisoned own call`, () => {
    const l = ledger();
    const s = createSparsePixelProvenance({ ...options(), finishAccounting: l.api });
    let poisoned = 0;
    Object.defineProperty(l.api[method], "call", {
      get() {
        poisoned++;
        throw Error("POISONED_CALL");
      },
    });
    try {
      const result = s.finish({ finalRGBA: frame() });
      assert.equal(result.finalFrameVerified, true);
      assert.deepEqual(l.log.attempts, [12]);
      assert.deepEqual(l.log.releases, [12]);
      assert.equal(l.log.held, 0);
      assert.equal(poisoned, 0);
    } finally {
      s.dispose();
    }
  });
}
