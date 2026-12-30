import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { localReader } from "../scripts/g37-local-reader.mjs";

test("G41 owned immutable operator trees require an independent locked copy of all values", async () => {
  const { lockPair } = await import("../scripts/g41-fast.mjs");
  const rec = (object) => Object.assign(Object.create(null), object);
  const root = Object.freeze(rec({ data: Object.freeze([null, 0, undefined, "text"]) }));
  const second = rec({ data: [null, 0, undefined, "text"] });
  assert.equal(lockPair(root, second), true);
  assert.ok(Object.isFrozen(second) && Object.isFrozen(second.data));
  assert.throws(() => (second.data[0] = 3));
  assert.equal(lockPair(root, rec({ data: [null, 1, undefined, "text"] })), false);
  assert.equal(lockPair(root, rec({ changed: second.data })), false);
  assert.equal(lockPair(root, root), false);
  assert.equal(lockPair(Object.freeze(rec({ data: [null, 0, undefined, "text"] })), second), false);
  assert.equal(lockPair(root, rec({ data: [null, 0, , "text"] })), false);
  let accessed = 0;
  const probe = Object.defineProperty(rec({}), "data", {
    enumerable: true,
    get() {
      accessed++;
      return second.data;
    },
  });
  assert.equal(lockPair(root, probe), false);
  assert.equal(accessed, 0);
});
test("G41 keeps the closed, metered checks and both live font guards", async () => {
  const p = await localReader(process.cwd());
  p.configResolved({ command: "serve", server: { host: "127.0.0.1", hmr: false } });
  const id = resolve("lib/trace/record-extract/glyph-ink-observer.ts");
  const { code } = p.transform(await readFile(id, "utf8"), id);
  assert.ok(code.includes("compareFixedBytes(a, b) ?? compareFontRange(a, b)"));
  // Keep the hot path on native DataView calls without a bound call per word.
  assert.match(code, /class View extends DataView/);
  assert.match(code, /left\.getUint32\(i, true\)/);
  assert.equal(code.match(/immutableOperators && accounting === undefined/g)?.length, 2);
  assert.equal(code.match(/sameOwnedSource\(sourceInput, source,/g)?.length, 2);
  assert.equal(code.match(/input\.operators !== sourceInput/g)?.length, 2);
  assert.ok(
    code.includes("ownedSourceBinding.assertLive(accounting)") &&
      code.includes("ownedSourceBinding?.checkCurrent()"),
  );
  assert.ok(
    code.includes("bind(row.reference, resolvePageFont, true, accounting, closedComparison)"),
  );
});

test("G41 fixed subviews compare unaligned font ranges, tails and every subsequent mutation", async () => {
  const { compareFontRange } = await import("../scripts/g41-fast.mjs");
  for (const n of [0, 1, 3, 4, 5, 15, 16, 33, 256, 257, 1033])
    for (const offset of [0, 1, 2, 3]) {
      const data = new Uint8Array(n + 7).fill(42).subarray(offset, offset + n);
      const expected = data.slice();
      Object.defineProperties(data, {
        buffer: { value: expected.buffer },
        byteOffset: { value: 0 },
        length: { value: 0 },
      });
      assert.equal(compareFontRange(data, expected), true);
      for (let j = 0; j < n; j++) {
        data[j] ^= 1;
        assert.equal(compareFontRange(data, expected), false);
        data[j] ^= 1;
      }
      assert.equal(compareFontRange(data, new Uint8Array(n + 1)), false);
    }
  const b = new Uint8Array(5);
  for (const other of [
    new Uint8Array(new SharedArrayBuffer(5)),
    new Uint8Array(new ArrayBuffer(5, { maxByteLength: 9 })),
    new Uint16Array(5),
    new DataView(b.buffer),
    new Proxy(b, {}),
  ])
    assert.equal(compareFontRange(other, b), undefined);
  structuredClone(b, { transfer: [b.buffer] });
  assert.equal(compareFontRange(b, b), undefined);
});

test("G41 byte comparison retains the original reader throughout a range", async () => {
  const { compareFontRange } = await import("../scripts/g41-fast.mjs");
  const proto = DataView.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "getUint32");
  let reads = 0;
  const a = new Uint8Array([0, 0, 1, 0, 0]).subarray(1);
  const b = new Uint8Array(4);
  try {
    Object.defineProperty(proto, "getUint32", {
      configurable: true,
      get: () => (++reads <= 2 ? descriptor.value : () => 42),
    });
    assert.equal(compareFontRange(a, b), false);
    assert.equal(reads, 0);
  } finally {
    Object.defineProperty(proto, "getUint32", descriptor);
  }
});
