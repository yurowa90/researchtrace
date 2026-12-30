import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { localReader } from "../scripts/g37-local-reader.mjs";
import { compareFixedBytes, sameLocalValues, accelerateGlyph } from "../scripts/g38-local-fast.mjs";

test("G38 integer reads cover every byte, tails and nonzero offsets without retaining a verdict", () => {
  for (const n of [0, 1, 2, 3, 4, 5, 7, 8, 15, 16, 31, 32, 33, 4099]) {
    const a = new Uint8Array(n + 8).subarray(4, 4 + n);
    a.fill(255);
    const b = a.slice();
    assert.equal(compareFixedBytes(a, b), true);
    for (let i = 0; i < n; i++) {
      a[i] ^= 1;
      assert.equal(compareFixedBytes(a, b), false);
      a[i] ^= 1;
    }
    assert.equal(compareFixedBytes(a, b), true);
    assert.equal(compareFixedBytes(a, new Uint8Array(n + 1)), false);
  }
});
test("G38 rejects the word path for unsupported storage and ignores shadow properties", () => {
  const a = new Uint8Array(12),
    b = a.slice();
  Object.defineProperties(a, {
    buffer: { value: b.buffer },
    byteOffset: { value: 16 },
    length: { value: 1 },
  });
  a[9] = 3;
  assert.equal(compareFixedBytes(a, b), false);
  for (const view of [
    new Uint8Array(16).subarray(1),
    new Uint16Array(8),
    new Uint8Array(new SharedArrayBuffer(16)),
    new Uint8Array(new ArrayBuffer(16, { maxByteLength: 24 })),
    new DataView(new ArrayBuffer(16)),
    new Proxy(b, {}),
  ])
    assert.equal(compareFixedBytes(view, b), undefined);
  structuredClone(b, { transfer: [b.buffer] });
  assert.equal(compareFixedBytes(b, b), undefined);
});
test("G38 unmetered traversal checks every primitive, key and array on both passes", () => {
  const data = [{ a: [1, "x", NaN, null, undefined, 0], b: true }, [], { c: 42 }];
  const owned = structuredClone(data);
  assert.ok(sameLocalValues(data, owned));
  for (const change of [
    (a) => (a[0].a[2] = 3),
    (a) => (a[2].c = 43),
    (a) => a[0].a.pop(),
    (a) => a[1].push(false),
    (a) => delete a[0].a,
    (a) => (a[0].d = 1),
    (a) => (a[2] = { d: 42 }),
  ]) {
    const other = structuredClone(owned);
    change(other);
    assert.equal(sameLocalValues(data, other), false);
    assert.equal(sameLocalValues(other, data), false);
  }
  data[0].b = false;
  assert.equal(sameLocalValues(data, owned), false);
});
test("G38 local overlay keeps both metered paths, six unmetered root comparisons and exact input pin", async () => {
  assert.throws(() => accelerateGlyph(""), /G38/);
  const plugin = await localReader(process.cwd());
  plugin.configResolved({ command: "serve", server: { host: "127.0.0.1", hmr: false } });
  const id = resolve("lib/trace/record-extract/glyph-ink-observer.ts");
  const { code } = plugin.transform(await readFile(id, "utf8"), id);
  assert.equal(code.match(/\? sameLocalValues\(/g)?.length, 6);
  assert.equal(code.match(/\? sameOwnedSource\(/g)?.length, 6);
  assert.ok(
    code.indexOf("if (closedComparison) return equalSourceFontBytes") <
      code.indexOf("const match = compareFixedBytes(a, b)"),
  );
  assert.match(code, /if \(accounting === undefined\)/);
  assert.match(code, /markSourceByteCandidateGeneric\(\);/);
  assert.throws(() => accelerateGlyph(code), /G38/);
});

test("G38 a later Object.is replacement cannot bypass recursive comparisons", (t) => {
  t.mock.method(Object, "is", () => true);
  const same = sameLocalValues({ nested: [1] }, { nested: [2] });
  t.mock.restoreAll();
  assert.equal(same, false);
});
