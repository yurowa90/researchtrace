// Pure numeric planning, never native/source authority. Current subset passes:
// C subset S scans S once; O subset C and F subset C each rescan C's long prefix.
// Fixed budgets are synthetic design inputs, not measured private-document limits.
import test from "node:test";
import assert from "node:assert/strict";
import { planTextCompositions } from "../lib/trace/record-extract/text-composition-plan.ts";

const fields = ["support", "clipped", "opaqueOverwritePixels", "fullyClearedPixels"];
const L = 65_536;
const FIXED_VISITS = 500_000;
const WIDTH = 1024;
const HEIGHT = 256;
const invalid = (value) =>
  assert.throws(() => planTextCompositions(value), {
    message: "PDF_TEXT_COMPOSITION_NOT_VERIFIED",
  });
const state = () => ({
  fontRef: "F",
  fontSize: 10,
  fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
  deviceTextMatrix: [1, 0, 0, -1, 0, 65],
  hscale: 1,
  charSpacing: 0,
  wordSpacing: 0,
  rise: 0,
  mode: 0,
  fillAlpha: 1,
  strokeAlpha: 1,
});
const textPaint = (id, ordinal, pixels) => ({
  source: {
    paintId: id,
    operatorOrder: 12,
    callOrdinal: ordinal,
    glyphOrdinal: ordinal,
    kind: "text-fill",
  },
  sourceSlot: {
    rawIndex: ordinal,
    glyphWidth: 100,
    origin: [1 + ordinal * 2, 64],
    advance: [2, 0],
    end: [3 + ordinal * 2, 64],
    tjBefore: [],
    state: state(),
  },
  signature: "same-native-state",
  support: [...pixels],
  clipped: [...pixels],
  opaqueOverwritePixels: [],
  fullyClearedPixels: [],
  boundaryContact: false,
});
function input(length = L, typed = false) {
  // Geometry's O/F are numeric membership cases, not a claim that one native
  // fill both overwrites and clears. Only source/native layers authenticate that.
  const prefix = Array.from({ length }, (_, i) => i);
  const paints = [
    {
      source: {
        paintId: 99,
        operatorOrder: 2,
        callOrdinal: 0,
        glyphOrdinal: null,
        kind: "geometry-fill",
      },
      signature: "prefix",
      support: [...prefix],
      clipped: [...prefix],
      opaqueOverwritePixels: [length - 1],
      fullyClearedPixels: [length - 2],
      boundaryContact: false,
    },
    textPaint(41, 0, [length + 1, length + 2, length + 3]),
    textPaint(7, 1, [length + 3, length + 4, length + 5]),
  ];
  if (typed)
    for (const p of paints) for (const field of fields) p[field] = Uint32Array.from(p[field]);
  return {
    width: WIDTH,
    height: HEIGHT,
    policy: "source-faithful",
    paints,
    limits: { peakBytes: 128 * 2 ** 20, visits: 8_000_000 },
  };
}
function accepted(value, pixel) {
  const result = planTextCompositions(value);
  // Independent literal oracle; a high-budget plan is not the semantic oracle.
  assert.deepEqual(result.pairs, [{ earlierPaintId: 41, laterPaintId: 7, pixels: [pixel] }]);
  assert.deepEqual(result.eligiblePaintIds, [41, 7]);
  return result;
}
for (const typed of [false, true]) {
  test(`merged subset fixed 500k positive after independent 8M premise (${typed ? "Uint32" : "plain"})`, () => {
    accepted(input(8, typed), 11);
    accepted(input(L, typed), 65_539);
    const value = input(L, typed);
    value.limits.visits = FIXED_VISITS;
    const result = accepted(value, 65_539);
    // A conservative mandatory-work floor, not an exact predicted new cost:
    // S and C each retain loop+scalar projection charges (4L), and geometry S
    // is still visited by native-history planning (L). Remaining memberships,
    // text/state/history/closure costs are deliberately not estimated here.
    assert.ok(result.stats.visits >= 5 * L, "owned projection and history work stays charged");
    assert.ok(result.stats.visits <= FIXED_VISITS);
    assert.ok(result.stats.peakBytes <= 128 * 2 ** 20);
  });
}

test("clipped subset support: same length with one wrong member rejects", () => {
  const value = input(8);
  value.paints[0].clipped = [0, 1, 2, 3, 4, 5, 6, 8];
  value.paints[0].opaqueOverwritePixels = [6];
  value.paints[0].fullyClearedPixels = [5];
  invalid(value);
});
test("opaque subset clipped: absent member remains invalid even when support contains it", () => {
  const value = input(8);
  value.paints[0].support.push(8);
  value.paints[0].opaqueOverwritePixels = [8];
  invalid(value);
});
test("clear subset clipped: absent member remains invalid even when support contains it", () => {
  const value = input(8);
  value.paints[0].support.push(8);
  value.paints[0].fullyClearedPixels = [8];
  invalid(value);
});
test("empty clipped cannot lend support membership to nonempty opaque or clear", () => {
  for (const field of ["opaqueOverwritePixels", "fullyClearedPixels"]) {
    const value = input(8);
    value.paints[0].clipped = [];
    value.paints[0].opaqueOverwritePixels = [];
    value.paints[0].fullyClearedPixels = [];
    value.paints[0][field] = [0];
    invalid(value);
  }
});
test("different, equal, interleaved and empty opaque/clear streams preserve each membership", () => {
  for (const [opaque, clear] of [
    [[7], [6]],
    [[7], [7]],
    [
      [0, 2, 7],
      [1, 3, 6],
    ],
    [[], [7]],
    [[7], []],
    [[], []],
  ]) {
    const value = input(8);
    value.paints[0].opaqueOverwritePixels = opaque;
    value.paints[0].fullyClearedPixels = clear;
    accepted(value, 11);
  }
});

for (const field of fields) {
  test(`${field}: sorted safe page pixels remain mandatory before subset merging`, () => {
    for (const pixels of [
      [-1],
      [0.5],
      [NaN],
      [Infinity],
      [WIDTH * HEIGHT],
      [Number.MAX_SAFE_INTEGER + 1],
      [0, 0],
      [2, 1],
    ]) {
      const value = input(8);
      value.paints[0][field] = pixels;
      invalid(value);
    }
  });
  test(`${field}: own data descriptors and typed branding cannot be replaced by membership guesses`, () => {
    let getterCalls = 0;
    const getter = () => {
      getterCalls++;
      throw Error("CALLER_GETTER_EXECUTED");
    };
    for (const mutate of [
      (p) => Object.defineProperty(p, field, { get: getter }),
      (p) => {
        p[field] = [0];
        Object.defineProperty(p[field], 0, { get: getter });
      },
      (p) => {
        p[field] = new Array(1);
      },
      (p) => {
        p[field] = new Int32Array([0]);
      },
      (p) => {
        p[field] = new Float64Array([0]);
      },
      (p) => {
        p[field] = new DataView(new ArrayBuffer(4));
      },
      (p) => {
        p[field] = Object.create(Uint32Array.prototype);
      },
      (p) => {
        p[field] = new (class extends Uint32Array {})([0]);
      },
    ]) {
      const value = input(8);
      mutate(value.paints[0]);
      invalid(value);
    }
    assert.equal(getterCalls, 0);
  });
}

test("plain input pixel indices are projected exactly once and caller iterators remain unused", () => {
  const value = input(8),
    observations = [];
  for (const p of value.paints)
    for (const field of fields) {
      const pixels = p[field],
        reads = new Map();
      Object.defineProperty(pixels, Symbol.iterator, {
        get() {
          throw Error("CALLER_ITERATOR_EXECUTED");
        },
      });
      p[field] = new Proxy(pixels, {
        getOwnPropertyDescriptor(target, key) {
          if (/^(0|[1-9][0-9]*)$/.test(String(key))) reads.set(key, (reads.get(key) ?? 0) + 1);
          return Reflect.getOwnPropertyDescriptor(target, key);
        },
      });
      observations.push({ length: pixels.length, reads });
    }
  accepted(value, 11);
  for (const { length, reads } of observations) {
    assert.equal(reads.size, length);
    assert.ok([...reads.values()].every((n) => n === 1));
  }
});
test("private results stay frozen after caller pixel and identity mutation", () => {
  for (const typed of [false, true]) {
    const value = input(8, typed),
      result = accepted(value, 11);
    for (const p of value.paints) {
      p.source.paintId = 1234;
      for (const field of fields) if (p[field].length) p[field][0] = WIDTH * HEIGHT;
    }
    assert.deepEqual(result.pairs, [{ earlierPaintId: 41, laterPaintId: 7, pixels: [11] }]);
    assert.ok(
      Object.isFrozen(result) &&
        Object.isFrozen(result.pairs) &&
        Object.isFrozen(result.pairs[0]) &&
        Object.isFrozen(result.pairs[0].pixels) &&
        Object.isFrozen(result.eligiblePaintIds),
    );
  }
});
test("visit ceiling and actual peak/visit boundaries remain fail closed", () => {
  const baseline = accepted(input(8), 11);
  for (const field of ["visits", "peakBytes"]) {
    const exact = input(8);
    exact.limits[field] = baseline.stats[field];
    accepted(exact, 11);
    const below = input(8);
    below.limits[field] = baseline.stats[field] - 1;
    assert.throws(() => planTextCompositions(below), { message: "PDF_RASTER_LIMIT" });
  }
  const raised = input(8);
  raised.limits.visits = 8_000_001;
  invalid(raised);
  const zero = input(8);
  zero.limits.visits = 0;
  assert.throws(() => planTextCompositions(zero), { message: "PDF_RASTER_LIMIT" });
});

for (const field of ["opaqueOverwritePixels", "fullyClearedPixels"]) {
  test(`exhausted ${field} never reads an inherited terminal getter`, () => {
    const value = input(128);
    value.paints[0][field] = Array.from({ length: 100 }, (_, i) => i);
    let reads = 0;
    const prior = Object.getOwnPropertyDescriptor(Array.prototype, "100");
    assert.equal(prior, undefined);
    Object.defineProperty(Array.prototype, "100", {
      configurable: true,
      get() {
        reads++;
        throw Error("INHERITED_TERMINAL_GETTER");
      },
      set(value) {
        Object.defineProperty(this, "100", {
          value,
          writable: true,
          configurable: true,
          enumerable: true,
        });
      },
    });
    try {
      accepted(value, 131);
    } finally {
      delete Array.prototype[100];
    }
    assert.equal(reads, 0);
  });
}
