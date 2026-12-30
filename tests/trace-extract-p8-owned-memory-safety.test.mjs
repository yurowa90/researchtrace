// Independent public synthetic API safety pretests. No implementation/design input.
// OLD is immutable SHA 8bd1; NEW is the actual product module (no import fallback).
// N1 observes collection writes/allocation after a disposed pixel's packed reads.
// It does not expose private resident arithmetic or prove primitive refunds.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import vm from "node:vm";

const oldURL = new URL(
  "./fixtures/record-extract/sparse-provenance-before-owned-memory.ts",
  import.meta.url,
);
const newURL = new URL("../lib/trace/record-extract/sparse-pixel-provenance.ts", import.meta.url);
const oldSource = await readFile(oldURL, "utf8");
const newSource = await readFile(newURL, "utf8");
const sha = (s) => createHash("sha256").update(s).digest("hex");
const OLD_SHA = "8bd1d18a90164b0dd869bac1e4ae911a438d036e2fb6c956fd8fc899af60ef99";
assert.equal(sha(oldSource), OLD_SHA, "frozen OLD is a prerequisite, not a capability failure");
const OLD = (await import(oldURL.href)).createSparsePixelProvenance;
const NEW = (await import(newURL.href)).createSparsePixelProvenance;
assert.equal(typeof OLD, "function");
assert.equal(typeof NEW, "function");
const require = createRequire(import.meta.url);
const ts = require("typescript");
const ERROR = "PDF_PIXEL_PROVENANCE_NOT_VERIFIED";
const LIMIT = "PDF_RASTER_LIMIT";
const WHITE = [255, 255, 255, 255];
const BLACK = [0, 0, 0, 255];
const RED = [255, 0, 0, 255];
const CLEAR = [0, 0, 0, 0];
const range = (n) => Array.from({ length: n }, (_, i) => i);
const source = (id, kind = "text-fill") => ({
  paintId: id,
  operatorOrder: id,
  callOrdinal: 0,
  glyphOrdinal: kind.startsWith("text") ? id : null,
  kind,
});
const pixels = (colors) => colors.flat();
function tile(x, before, after = before) {
  return {
    x,
    y: 0,
    width: before.length,
    height: 1,
    beforeRGBA: pixels(before),
    afterRGBA: pixels(after),
  };
}
function packet(src, support, tiles, extra = {}) {
  return {
    source: src,
    support: [...support],
    clipped: [...support],
    boundaryContact: false,
    outsidePage: "unknown",
    tiles,
    ...extra,
  };
}
function open(
  factory,
  { width = 64, manifest = [source(0)], cap = 1000000, initialPixel = WHITE } = {},
) {
  return factory({
    width,
    height: 1,
    initialPixel,
    manifest,
    limits: {
      peakBytes: cap,
      readBytes: 1000000,
      memberships: 1000000,
      originVisits: 1000000,
    },
  });
}
function capture(result, probe) {
  const { peakBytes, ...stats } = result.stats;
  return {
    peakBytes,
    stats,
    finalFrameVerified: result.finalFrameVerified,
    paints: result.paints.map((p) => ({ ...p, source: { ...p.source } })),
    origins: probe.map((p) => result.currentOrigins(p)),
  };
}
function run(factory, options, packets, probe, finalRGBA) {
  const session = open(factory, options);
  try {
    for (const p of packets) session.push(p);
    return capture(session.finish(finalRGBA ? { finalRGBA } : undefined), probe);
  } finally {
    session.dispose();
  }
}
function equivalent(actual, expected) {
  const { peakBytes: actualPeak, ...a } = actual;
  const { peakBytes: oldPeak, ...b } = expected;
  assert.deepEqual(a, b);
  assert.ok(actualPeak <= oldPeak, "compression must not increase this fixture's logical peak");
}
function status(fn) {
  try {
    fn();
    return "ok";
  } catch (e) {
    return e.message;
  }
}
function tracedBytes(bytes, label, events, hook = () => {}) {
  return new Proxy(
    { length: bytes.length },
    {
      get(target, key) {
        if (typeof key === "string" && /^\d+$/.test(key)) {
          const index = Number(key);
          events.push(`${label}:${index}`);
          hook(index);
          return bytes[index];
        }
        return Reflect.get(target, key);
      },
    },
  );
}

test("public source pins and independent OLD/NEW functions", (t) => {
  assert.notEqual(OLD, NEW);
  t.diagnostic(`oldSHA=${OLD_SHA}; candidateSHA=${sha(newSource)}`);
});

test("capability: 64 unchanged U, old exact1668/1667 LIMIT, NEW accepts cap1000", () => {
  const make = () =>
    packet(
      source(0),
      range(64),
      [
        tile(
          0,
          range(64).map(() => WHITE),
        ),
      ],
      { clipped: [] },
    );
  const old = run(OLD, { cap: 1668 }, [make()], [0, 63]);
  assert.equal(old.peakBytes, 1668, "68 manifest + 512 support + 1024 pairs + 64 assessment");
  assert.throws(() => run(OLD, { cap: 1667 }, [make()], [0, 63]), {
    message: LIMIT,
  });
  const actual = run(NEW, { cap: 1000 }, [make()], [0, 63]);
  assert.equal(actual.paints[0].verified, false);
  assert.equal(actual.paints[0].clipLoss, 64);
  assert.equal(actual.stats.readBytes, 512);
  assert.deepEqual(actual.origins, [[], []]);
  equivalent(actual, old);
});

test("unchanged reconstruction uses each pixel's latest color across initial return and another pixel", () => {
  const manifest = range(4).map((id) => source(id));
  const make = () => [
    packet(manifest[0], [0, 1], [tile(0, [WHITE, WHITE], [BLACK, RED])]),
    packet(manifest[1], [0, 1], [tile(0, [BLACK, RED])], { clipped: [] }),
    packet(manifest[2], [0], [tile(0, [BLACK], [WHITE])]),
    packet(manifest[3], [1], [tile(0, [WHITE, RED])]),
  ];
  const options = { width: 2, manifest };
  const old = run(OLD, options, make(), [0, 1], pixels([WHITE, RED]));
  const actual = run(NEW, options, make(), [0, 1], pixels([WHITE, RED]));
  assert.equal(old.finalFrameVerified, true);
  assert.deepEqual(old.origins, [
    [0, 2],
    [0, 3],
  ]);
  equivalent(actual, old);
});

test("unchanged opaque redraw revokes earlier verification while retaining origin sharing", () => {
  const manifest = [source(0), source(1)];
  const make = () => [
    packet(manifest[0], [0], [tile(0, [WHITE], [BLACK])]),
    packet(manifest[1], [0], [tile(0, [BLACK])], {
      opaqueOverwritePixels: [0],
    }),
  ];
  const old = run(OLD, { width: 1, manifest }, make(), [0]);
  assert.equal(old.paints[0].verified, false);
  assert.equal(old.paints[0].disturbedAt, 1);
  assert.equal(old.paints[1].verified, false);
  assert.equal(old.paints[1].occludedSameColor, 1);
  assert.deepEqual(old.origins, [[0, 1]]);
  equivalent(run(NEW, { width: 1, manifest }, make(), [0]), old);
});

test("unchanged text over nontext origin remains unverified and retains contamination", () => {
  const manifest = [source(0, "geometry-stroke"), source(1)];
  const make = () => [
    packet(manifest[0], [0], [tile(0, [WHITE], [BLACK])]),
    packet(manifest[1], [0], [tile(0, [BLACK])]),
  ];
  const old = run(OLD, { width: 1, manifest }, make(), [0]);
  assert.equal(old.paints[1].verified, false);
  assert.equal(old.paints[1].occludedSameColor, 1);
  assert.deepEqual(old.origins, [[0, 1]]);
  equivalent(run(NEW, { width: 1, manifest }, make(), [0]), old);
});

test("unchanged clear with alpha0 removes an existing origin", () => {
  const manifest = [source(0), source(1, "clear")];
  const options = { width: 1, manifest, initialPixel: CLEAR };
  const make = () => [
    packet(manifest[0], [0], [tile(0, [CLEAR])]),
    packet(manifest[1], [0], [tile(0, [CLEAR])], { fullyClearedPixels: [0] }),
  ];
  const old = run(OLD, options, make(), [0], CLEAR);
  assert.deepEqual(old.origins, [[]]);
  assert.equal(old.stats.currentOriginMemberships, 0);
  equivalent(run(NEW, options, make(), [0], CLEAR), old);
});

for (const mode of [
  "missing",
  "unchanged-D",
  "missing-late-limit",
  "unchanged-D-late-limit",
  "late-invalid-byte",
])
  test(`validation order and raw byte trace: ${mode}`, () => {
    const execute = (factory) => {
      const events = [],
        stroke = mode.includes("D"),
        src = source(0, stroke ? "geometry-stroke" : "text-fill");
      const first = tile(0, [WHITE]);
      first.beforeRGBA = tracedBytes(first.beforeRGBA, "first-before", events);
      first.afterRGBA = tracedBytes(first.afterRGBA, "first-after", events);
      const late = tile(2, [WHITE]);
      const invalid = mode === "late-invalid-byte";
      if (invalid) late.beforeRGBA[3] = 256;
      late.beforeRGBA = tracedBytes(late.beforeRGBA, "late-before", events, (i) => {
        if (i === 3 && mode.endsWith("late-limit")) throw new Error(LIMIT);
      });
      late.afterRGBA = tracedBytes(late.afterRGBA, "late-after", events);
      const p = packet(src, stroke ? [] : [0, 1], [first, late], {
        clipped: [],
        ...(stroke ? { actualBackdropChanges: [0] } : {}),
      });
      const session = open(factory, { width: 3, manifest: [src] });
      const result = status(() => session.push(p));
      const finish = status(() => session.finish());
      session.dispose();
      return { result, finish, events };
    };
    const old = execute(OLD),
      actual = execute(NEW);
    assert.equal(old.result, mode.endsWith("late-limit") ? LIMIT : ERROR);
    assert.equal(old.finish, ERROR);
    assert.ok(
      old.events.includes("late-before:3"),
      "late byte is read before missing-U / unchanged-D validation",
    );
    assert.equal(
      old.events.length,
      mode.endsWith("late-limit") || mode === "late-invalid-byte" ? 12 : 16,
    );
    assert.deepEqual(actual, old);
  });

test("duplicate unchanged U after 64 completed entries rejects before duplicate bytes", () => {
  for (const factory of [OLD, NEW]) {
    const events = [],
      duplicate = tile(0, [WHITE]);
    duplicate.beforeRGBA = tracedBytes(duplicate.beforeRGBA, "duplicate-before", events);
    duplicate.afterRGBA = tracedBytes(duplicate.afterRGBA, "duplicate-after", events);
    const session = open(factory);
    try {
      assert.throws(
        () =>
          session.push(
            packet(
              source(0),
              range(64),
              [
                tile(
                  0,
                  range(64).map(() => WHITE),
                ),
                duplicate,
              ],
              { clipped: [] },
            ),
          ),
        { message: ERROR },
      );
      assert.deepEqual(events, []);
      assert.throws(() => session.finish(), { message: ERROR });
    } finally {
      session.dispose();
    }
  }
});

test("unchanged U distinguishes ids5 and2^32+5 without dense page storage", () => {
  const high = 2 ** 32 + 5,
    width = 2 ** 40;
  const make = () =>
    packet(source(0), [5, high], [tile(5, [WHITE]), tile(high, [WHITE])], {
      clipped: [],
    });
  const old = run(OLD, { width, cap: 1000 }, [make()], [5, high]);
  assert.deepEqual(old.origins, [[], []]);
  assert.equal(old.stats.readBytes, 16);
  equivalent(run(NEW, { width, cap: 1000 }, [make()], [5, high]), old);
  for (const factory of [OLD, NEW]) {
    const duplicate = make();
    duplicate.tiles.push(tile(high, [WHITE]));
    assert.throws(() => run(factory, { width, cap: 1000 }, [duplicate], [high]), {
      message: ERROR,
    });
  }
});

test("raw byte access and caller membership mutation preserve captured lists", () => {
  const execute = (factory) => {
    const events = [],
      p = packet(source(0), [0, 1], [tile(0, [WHITE, WHITE], [WHITE, BLACK])]);
    p.tiles[0].beforeRGBA = tracedBytes(p.tiles[0].beforeRGBA, "before", events, (i) => {
      if (i === 0) {
        p.support.splice(0, p.support.length, 999);
        p.clipped.length = 0;
      }
    });
    p.tiles[0].afterRGBA = tracedBytes(p.tiles[0].afterRGBA, "after", events);
    const result = run(factory, { width: 2 }, [p], [0, 1]);
    return { result, events, support: p.support, clipped: p.clipped };
  };
  const old = execute(OLD),
    actual = execute(NEW);
  assert.equal(old.result.paints[0].verified, true);
  assert.deepEqual(old.result.origins, [[0], [0]]);
  assert.deepEqual(
    old.events,
    [0, 1].flatMap((p) =>
      ["before", "after"].flatMap((side) => range(4).map((c) => `${side}:${4 * p + c}`)),
    ),
  );
  equivalent(actual.result, old.result);
  assert.deepEqual({ ...actual, result: null }, { ...old, result: null });
});

// Instrument an isolated VM realm only. No process-global prototype mutation.
function observedFactory(code) {
  const events = [],
    phase = { postDispose: false, postPacked: false };
  const allocationSentinel = new Error("PUBLIC_N1_POST_PACKED_ALLOCATION");
  const record = (operation) => {
    if (phase.postDispose) events.push({ operation, afterPacked: phase.postPacked });
  };
  class WatchedMap extends Map {
    constructor(...args) {
      super(...args);
      record("allocate:Map");
    }
    set(key, value) {
      record("write:Map.set");
      return super.set(key, value);
    }
  }
  class WatchedSet extends Set {
    constructor(...args) {
      super(...args);
      record("allocate:Set");
    }
    add(value) {
      record("write:Set.add");
      return super.add(value);
    }
  }
  class WatchedBytes extends Uint8Array {
    constructor(...args) {
      if (phase.postDispose) {
        record("allocate:Uint8Array");
        throw allocationSentinel;
      }
      super(...args);
    }
  }
  const context = vm.createContext({
    exports: {},
    Map: WatchedMap,
    Set: WatchedSet,
    Uint8Array: WatchedBytes,
  });
  const compiled = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    reportDiagnostics: true,
  });
  assert.deepEqual(compiled.diagnostics, [], "VM compile prerequisite");
  vm.runInContext(compiled.outputText, context, { timeout: 5000 });
  assert.equal(typeof context.exports.createSparsePixelProvenance, "function");
  // Verify hooks independently so a broken observer cannot manufacture GREEN.
  phase.postDispose = true;
  phase.postPacked = true;
  vm.runInContext("new Map().set(1,2);new Set().add(1)", context);
  assert.deepEqual(
    events.map((e) => e.operation),
    ["allocate:Map", "write:Map.set", "allocate:Set", "write:Set.add"],
  );
  assert.throws(
    () => vm.runInContext("new Uint8Array(1)", context),
    (e) => e === allocationSentinel,
  );
  assert.equal(events.at(-1).operation, "allocate:Uint8Array");
  events.length = 0;
  phase.postDispose = false;
  phase.postPacked = false;
  return {
    factory: context.exports.createSparsePixelProvenance,
    events,
    phase,
  };
}

function disposedDuringBytes(code, owned) {
  const observer = observedFactory(code),
    reads = [],
    session = open(observer.factory);
  let disposed = false;
  const input = tile(
    0,
    range(64).map(() => WHITE),
  );
  input.beforeRGBA = tracedBytes(input.beforeRGBA, "before", reads, (i) => {
    if (i === 0) {
      session.dispose();
      disposed = true;
      observer.phase.postDispose = true;
    }
  });
  input.afterRGBA = tracedBytes(input.afterRGBA, "after", reads, (i) => {
    if (i === 3) observer.phase.postPacked = true;
  });
  const failure = status(() =>
    session.push(packet(source(0), owned ? range(64) : [], [input], { clipped: [] })),
  );
  const post = status(() => session.finish());
  session.dispose();
  assert.equal(disposed, true);
  return { failure, post, storage: [...observer.events], reads };
}

for (const owned of [true, false])
  test(`N1: dispose in before-byte getter forbids post-packed ${owned ? "owned storage" : "padding storage or migration"}`, (t) => {
    const old = disposedDuringBytes(oldSource, owned);
    assert.equal(old.failure, ERROR);
    assert.equal(old.post, ERROR);
    assert.ok(
      old.reads.includes("after:3"),
      "OLD completed both packed reads with valid same bytes",
    );
    assert.ok(
      old.storage.some(
        (e) => e.operation === (owned ? "write:Map.set" : "write:Set.add") && e.afterPacked,
      ),
      "OLD post-packed temporary write is a required premise",
    );
    if (!owned)
      assert.ok(
        old.storage.some((e) => e.operation === "allocate:Uint8Array" && e.afterPacked),
        "OLD later migration reaches the allocation sentinel",
      );
    const actual = disposedDuringBytes(newSource, owned);
    assert.equal(actual.failure, ERROR);
    assert.equal(actual.post, ERROR);
    assert.deepEqual(
      actual.reads,
      old.reads.slice(0, actual.reads.length),
      "poison may terminate at an earlier guard, never add/reorder byte reads",
    );
    assert.equal(
      actual.storage.length,
      0,
      "N1 must refuse before post-dispose private storage or new migration",
    );
    t.diagnostic(
      "Observable scope: Map/Set writes and collection/Uint8Array allocations. Private numeric resident/refunds are not observed.",
    );
  });

test("source getter disposal refuses later byte reads before reservation work", () => {
  const execute = (factory, poison) => {
    const events = [],
      src = source(0);
    const input = tile(0, [WHITE]);
    input.beforeRGBA = tracedBytes(input.beforeRGBA, "before", events);
    input.afterRGBA = tracedBytes(input.afterRGBA, "after", events);
    const p = packet(src, [0], [input], { clipped: [] });
    const session = open(factory, { width: 1, manifest: [src] });
    let sourceGetterCalls = 0;
    if (poison)
      Object.defineProperty(p, "source", {
        get() {
          sourceGetterCalls++;
          session.dispose();
          return src;
        },
      });
    try {
      const pushed = status(() => session.push(p));
      if (!poison) {
        assert.equal(pushed, "ok", "same source value and valid bytes must be accepted");
        const result = capture(session.finish(), [0]);
        assert.equal(result.stats.readBytes, 8);
        assert.equal(result.paints[0].verified, false);
        assert.equal(result.paints[0].clipLoss, 1);
        return { result, events, sourceGetterCalls };
      }
      return { pushed, finished: status(() => session.finish()), events, sourceGetterCalls };
    } finally {
      session.dispose();
    }
  };
  const oldControl = execute(OLD, false),
    actualControl = execute(NEW, false);
  equivalent(actualControl.result, oldControl.result);
  assert.deepEqual(actualControl.events, oldControl.events);
  assert.equal(oldControl.events.length, 8);
  const old = execute(OLD, true);
  assert.equal(old.sourceGetterCalls, 1, "OLD source getter disposal premise");
  assert.equal(old.pushed, ERROR);
  assert.equal(old.finished, ERROR);
  assert.ok(old.events.length > 0, "OLD reads tile bytes after source getter disposed the stream");
  const actual = execute(NEW, true);
  assert.equal(actual.sourceGetterCalls, 1);
  assert.equal(actual.pushed, ERROR);
  assert.equal(actual.finished, ERROR);
  assert.deepEqual(
    actual.events,
    [],
    "NEW must refuse before any post-source-disposal tile byte read",
  );
});
