import assert from "node:assert/strict";
import { test } from "node:test";
import {
  specs,
  files,
  mode,
  compare,
  harness,
  attempt,
  sources,
  locate,
  declarations,
  transpile,
  names,
  initial,
} from "./helpers.mjs";
const plain =
  (...args) =>
  () => ({ args });
const cases = {
  101: { o: { resident: 9 }, bad: plain(2), good: plain(1), record: [10, 9, 2] },
  102: { o: { reads: 9 }, bad: plain(2), good: plain(1), record: [10, 9, 2] },
  103: { o: { reads: 9 }, bad: plain(2), good: plain(1), record: [10, 9, 2] },
  104: {
    o: { compositionVisits: 9 },
    bad: plain(),
    good: plain(),
    record: [10, 11, 1],
    badO: { compositionVisits: 10 },
  },
  105: { o: { compositionVisits: 9 }, bad: plain(2), good: plain(1), record: [10, 9, 2] },
  106: { o: { compositionVisits: 9 }, bad: plain(2), good: plain(1), record: [10, 9, 2] },
  201: { o: { retained: 9 }, bad: plain(2), good: plain(1), record: [10, 9, 2] },
  202: { o: { visits: 9 }, bad: plain(2), good: plain(1), record: [10, 9, 2] },
  203: { o: {}, bad: plain(11, 10), good: plain(10, 10), record: [10, 0, 11] },
  301: { o: { resident: 9 }, bad: plain(2), good: plain(1), record: [10, 9, 2] },
  302: {
    o: { reads: 6 },
    badO: { reads: 7 },
    bad: plain(null, { width: 1, height: 1 }, false, null),
    good: plain(null, { width: 1, height: 1 }, false, null),
    record: [10, 7, 4],
  },
  303: {
    o: { metadata: 10 },
    badO: { metadata: 11 },
    bad: plain(),
    good: plain(),
    record: [10, 0, 11],
  },
  304: { o: { visits: 9 }, bad: plain(2), good: plain(1), record: [10, 9, 2] },
  305: { o: { reads: 9 }, bad: plain(2), good: plain(1), record: [10, 9, 2] },
  306: { o: { peakBytes: 0 }, bad: plain(11), good: plain(10), record: [10, 0, 11] },
};
for (const spec of specs) {
  const c = cases[spec.id];
  test(`BOTH_GREEN ${spec.id}: false branch preserves original return/debt/calls and no record`, () => {
    const r = compare(spec, c.o, c.good);
    assert.equal(r.ra.returned, true);
    assert.deepEqual(r.b.slots(), initial);
  });
  test(`OBSERVATION_CONTRACT_RED ${spec.id}: original guard refuses then first numeric record`, () => {
    const r = compare(spec, c.badO ?? c.o, c.bad);
    assert.equal(r.ra.returned, false, "PREMISE: original guard throws sentinel");
    if (spec.id === 104) {
      assert.equal(r.a.state().compositionVisits, 11);
      assert.equal(r.b.state().compositionVisits, 11);
    }
    // The comparison and original refusal above must succeed BEFORE record assertion.
    assert.deepEqual(
      r.b.slots(),
      [1, spec.id, ...c.record],
      "NEW_DIAGNOSTIC_CAPABILITY_RED, not a product defect",
    );
  });
}
for (const id of [101, 102, 103, 105, 106, 201, 202, 301, 304, 305, 306]) {
  test(`BOTH_GREEN ${id}: invalid primitives and proxy preserve original semantics`, () => {
    const spec = specs.find((s) => s.id === id);
    for (const value of [NaN, Infinity, -Infinity, -1, 1.5, null, undefined, "11"]) {
      const r = compare(spec, {}, plain(value));
      assert.ok(r.b.slots().every(Number.isFinite), "no object/NaN/Infinity in diagnostic output");
      assert.ok(r.b.slots().every((v) => typeof v === "number"));
      // No record if original guard is false, even for pre-existing invalid-input behavior.
      if (r.ra.returned) assert.deepEqual(r.b.slots(), initial);
    }
    const proxy = () => {
      const calls = { get: 0, coerce: 0 };
      const value = new Proxy(
        {},
        {
          get(_target, key) {
            calls.get++;
            if (key === Symbol.toPrimitive)
              return () => {
                calls.coerce++;
                return 11;
              };
            throw Error("unexpected access");
          },
        },
      );
      return { args: [value], counts: () => calls };
    };
    const r = compare(spec, {}, proxy);
    assert.ok(
      r.b.slots().every((v) => typeof v === "number" && Number.isFinite(v)),
      "proxy never escapes",
    );
  });
}
test("BOTH_GREEN 302: tile getters are evaluated only by original prefix", () => {
  const make = () => {
    const c = { width: 0, height: 0 };
    const tile = {
      get width() {
        assert.equal(++c.width, 1);
        return 2;
      },
      get height() {
        assert.equal(++c.height, 1);
        return 2;
      },
    };
    return { args: [null, tile, false, null], counts: () => c };
  };
  const r = compare(
    specs.find((s) => s.id === 302),
    {},
    make,
  );
  assert.equal(r.ra.returned, false);
});
for (const id of [201, 202, 304, 305])
  test(`BOTH_GREEN ${id}: shared callback refusal does not invent local record`, () => {
    const r = compare(
      specs.find((s) => s.id === id),
      { sharedFailure: true },
      plain(1),
    );
    assert.equal(r.ra.returned, false);
    assert.deepEqual(r.b.slots(), initial);
    assert.equal(r.b.state().sharedDebt, 0);
    assert.equal(r.b.state().retained, 0);
    assert.equal(r.b.state().visits, 0);
    assert.equal(r.b.state().reads, 0);
  });
test("BOTH_GREEN 201: retained callback disposal refunds once with unchanged failure", () => {
  const r = compare(
    specs.find((s) => s.id === 201),
    { disposeDuringRetain: true },
    plain(1),
  );
  assert.equal(r.ra.returned, false);
  assert.equal(r.b.state().retained, 0);
  assert.equal(r.b.state().sharedDebt, 0);
  assert.deepEqual(r.b.events, ["retainBytes", "releaseBytes", "reject"]);
  assert.deepEqual(r.b.slots(), initial);
});
test("OBSERVATION_CONTRACT_RED: first guard is immutable per module and modules independent", () => {
  const failure = Object.freeze(new Error("SENTINEL"));
  const bridge = harness(files[0], true, { failure, reads: 10, resident: 10 });
  assert.strictEqual(attempt(bridge.functions[102], [1]).error, failure);
  const first = bridge.slots();
  assert.deepEqual(first, [1, 102, 10, 10, 1]);
  assert.strictEqual(attempt(bridge.functions[101], [2]).error, failure);
  assert.strictEqual(attempt(bridge.functions[102], [3]).error, failure);
  assert.deepEqual(bridge.slots(), first);
  const native = harness(files[1], true, { failure, visits: 10 });
  assert.strictEqual(attempt(native.functions[202], [1]).error, failure);
  assert.deepEqual(native.slots(), [1, 202, 10, 10, 1]);
  assert.deepEqual(bridge.slots(), first);
});
test("BOTH_GREEN 303: early checkPeak does not touch later TDZ counters", () => {
  const spec = specs.find((s) => s.id === 303),
    failure = Object.freeze(new Error("SENTINEL"));
  for (const selected of [false, true]) {
    const source = sources[spec.file][selected ? "selected" : "base"];
    const body = locate(source, spec).n.getText();
    const slots = selected
      ? declarations(source)
      : "let " + names.map((n, i) => n + "=" + initial[i]).join(",") + ";";
    const fn = new Function(
      "failure",
      transpile(`${slots}
   const peakLimit=10,pixels=1;let metadata=1;const LIMIT='PDF_RASTER_LIMIT';
   const Error=function(){return failure;}; const checkPeak=${body};
   try{checkPeak();}catch(error){return {error,slots:[${names}]};}
   let reads=0,visits=0,retained=0; return {error:null};`),
    );
    const r = fn(failure);
    assert.strictEqual(r.error, failure, "no introduced ReferenceError");
    if (selected && mode === "candidate") assert.deepEqual(r.slots, [1, 303, 10, 20, 1]);
  }
});
console.log(
  "PUBLIC_DIAGNOSTIC_PRETEST: paired isolated guards; full browser/cleanup NOT PROVEN; mode=" +
    mode,
);
