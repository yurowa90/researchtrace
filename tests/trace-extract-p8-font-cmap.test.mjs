import test from "node:test";
import assert from "node:assert/strict";
const path = "../lib/trace/record-extract/font-cmap.ts";
async function factory() {
  return (await import(path)).createFontCmap;
}
const u16 = (v, n, x) => v.setUint16(n, x & 65535),
  u32 = (v, n, x) => v.setUint32(n, x);
function format4({ point = 65, delta = -64, array = null } = {}) {
  const b = new Uint8Array(array === null ? 32 : 34),
    v = new DataView(b.buffer);
  for (const [n, x] of [
    [0, 4],
    [2, b.length],
    [6, 4],
    [8, 4],
    [10, 1],
    [14, point],
    [16, 65535],
    [20, point],
    [22, 65535],
    [24, delta],
    [26, 1],
    [28, array === null ? 0 : 4],
  ])
    u16(v, n, x);
  if (array !== null) u16(v, 32, array);
  return b;
}
function format12(groups = [[65536, 65538, 4]]) {
  const b = new Uint8Array(16 + 12 * groups.length),
    v = new DataView(b.buffer);
  u16(v, 0, 12);
  u32(v, 4, b.length);
  u32(v, 12, groups.length);
  groups.forEach((g, i) => g.forEach((x, j) => u32(v, 16 + i * 12 + j * 4, x)));
  return b;
}
function sfnt(records = [{ encoding: 1, data: format4() }], glyphs = 100) {
  let size = 4 + records.length * 8;
  for (const r of records) size += r.data.length;
  const maxp = (44 + size + 3) & ~3;
  const b = new Uint8Array(maxp + 6),
    v = new DataView(b.buffer);
  u32(v, 0, 0x4f54544f);
  u16(v, 4, 2);
  u16(v, 6, 32);
  u16(v, 8, 1);
  u32(v, 12, 0x636d6170);
  u32(v, 20, 44);
  u32(v, 24, size);
  u32(v, 28, 0x6d617870);
  u32(v, 36, maxp);
  u32(v, 40, 6);
  u16(v, 46, records.length);
  let offset = 4 + records.length * 8;
  records.forEach((r, i) => {
    u16(v, 48 + i * 8, 3);
    u16(v, 50 + i * 8, r.encoding);
    u32(v, 52 + i * 8, offset);
    b.set(r.data, 44 + offset);
    offset += r.data.length;
  });
  u32(v, maxp, 0x00005000);
  u16(v, maxp + 4, glyphs);
  return b;
}
const rejected = async (bytes) => {
  const create = await factory();
  assert.throws(() => create(bytes), { message: "PDF_FONT_CMAP_NOT_VERIFIED" });
};
const missingGlyph = async (bytes, point) => {
  const create = await factory();
  const cmap = create(bytes);
  assert.throws(() => cmap.glyphId(point), { message: "PDF_FONT_CMAP_NOT_VERIFIED" });
};
test("P8 cmap4 fixed delta maps A to independently expected glyph one", async () => {
  const create = await factory();
  assert.equal(create(sfnt()).glyphId(65), 1);
});
test("P8 cmap4 glyph-array adds delta only to a nonzero glyph", async () => {
  const create = await factory();
  assert.equal(
    create(sfnt([{ encoding: 1, data: format4({ point: 66, delta: 2, array: 7 }) }])).glyphId(66),
    9,
  );
  await missingGlyph(sfnt([{ encoding: 1, data: format4({ point: 66, delta: 2, array: 0 }) }]), 66);
});
test("P8 cmap4 modulo resulting in glyph zero is rejected", async () => {
  await missingGlyph(sfnt([{ encoding: 1, data: format4({ point: 65, delta: -65 }) }]), 65);
});
test("P8 cmap12 supplementary interval returns exact literal glyph ids", async () => {
  const create = await factory();
  const c = create(sfnt([{ encoding: 10, data: format12() }], 7));
  assert.deepEqual(
    [65536, 65537, 65538].map((x) => c.glyphId(x)),
    [4, 5, 6],
  );
});
test("P8 dual cmap BMP mappings must agree", async () => {
  const create = await factory();
  const same = [
    { encoding: 1, data: format4() },
    { encoding: 10, data: format12([[65, 65, 1]]) },
  ];
  assert.equal(create(sfnt(same)).glyphId(65), 1);
  await rejected(sfnt([same[0], { encoding: 10, data: format12([[65, 65, 2]]) }]));
});
test("P8 loaded-font coverage cannot accept missing codepoint or maxp overflow", async () => {
  await missingGlyph(sfnt(), 66);
  await rejected(sfnt([{ encoding: 1, data: format4() }], 1));
});
test("P8 cmap4 pointers cannot be odd or precede glyph data", async () => {
  for (const offset of [1, 2, 65534]) {
    const t = format4({ array: 7, delta: 2 });
    u16(new DataView(t.buffer), 28, offset);
    await rejected(sfnt([{ encoding: 1, data: t }]));
  }
});
test("P8 cmap4 malformed segment layout is rejected", async () => {
  for (const change of [
    (v) => u16(v, 6, 0),
    (v) => u16(v, 6, 3),
    (v) => u16(v, 20, 66),
    (v) => u16(v, 16, 64),
    (v) => u16(v, 18, 1),
    (v) => u16(v, 2, 31),
  ]) {
    const t = format4();
    change(new DataView(t.buffer));
    await rejected(sfnt([{ encoding: 1, data: t }]));
  }
});
test("P8 cmap12 cannot overflow unicode or glyph ranges", async () => {
  for (const g of [
    [[65538, 65536, 4]],
    [[65536, 65538, 6]],
    [[0x110000, 0x110001, 1]],
    [
      [65, 67, 1],
      [66, 68, 4],
    ],
  ])
    await rejected(sfnt([{ encoding: 10, data: format12(g) }], 7), 65536);
});
test("P8 cmap encoding records are restricted and unique", async () => {
  await rejected(sfnt([{ encoding: 0, data: format4() }]));
  await rejected(
    sfnt([
      { encoding: 1, data: format4() },
      { encoding: 1, data: format4() },
    ]),
  );
});
test("P8 sfnt rejects truncated directory, duplicate tables and out-of-range offsets", async () => {
  await rejected(new Uint8Array(12));
  for (const mutate of [
    (v) => u32(v, 28, 0x636d6170),
    (v) => u32(v, 20, 0xfffffff0),
    (v) => u32(v, 24, 0xfffffff0),
    (v) => u32(v, 36, 44),
    (v) => u32(v, 40, 3),
    (v) => u32(v, 0, 0x774f4646),
  ]) {
    const b = sfnt();
    mutate(new DataView(b.buffer));
    await rejected(b);
  }
});
test("P8 format12 declared record length cannot hide a truncated group", async () => {
  const t = format12();
  u32(new DataView(t.buffer), 12, 2);
  await rejected(sfnt([{ encoding: 10, data: t }]), 65536);
});
test("P8 font cmap rejects unbounded byte input and invalid codepoints", async () => {
  const exact = new Uint8Array(4 * 1024 * 1024);
  exact.set(sfnt());
  const over = new Uint8Array(exact.length + 1);
  over.set(exact);
  await rejected(over);
  const createExact = await factory();
  assert.equal(createExact(exact).glyphId(65), 1);
  const create = await factory();
  const c = create(sfnt());
  for (const p of [-1, 1.5, NaN, Infinity, 0x110000, 0xd800])
    assert.throws(() => c.glyphId(p), /PDF_FONT_CMAP_NOT_VERIFIED/);
});

test("P8 cmap copies the bounded input view and remains independent of caller mutation", async () => {
  const bytes = sfnt(),
    before = bytes.slice(),
    outer = new Uint8Array(bytes.length + 20);
  outer.set(bytes, 10);
  const create = await factory(),
    cmap = create(outer.subarray(10, 10 + bytes.length));
  assert.deepEqual(outer.subarray(10, 10 + bytes.length), before);
  outer.fill(0);
  assert.equal(cmap.glyphId(65), 1);
});
test("P8 dual cmap disagreement in an unqueried BMP character rejects construction in both directions", async () => {
  await rejected(
    sfnt([
      { encoding: 1, data: format4() },
      { encoding: 10, data: format12([[65, 66, 1]]) },
    ]),
  );
  const ab = format4();
  u16(new DataView(ab.buffer), 14, 66);
  await rejected(
    sfnt([
      { encoding: 1, data: ab },
      { encoding: 10, data: format12([[65, 65, 1]]) },
    ]),
  );
});
test("P8 cmap12 reserved fields and forbidden scalar ranges fail at construction", async () => {
  for (const mutate of [(v) => u16(v, 2, 1), (v) => u32(v, 8, 1)]) {
    const t = format12();
    mutate(new DataView(t.buffer));
    await rejected(sfnt([{ encoding: 10, data: t }]));
  }
  await rejected(sfnt([{ encoding: 10, data: format12([]) }]));
  await rejected(sfnt([{ encoding: 10, data: format12([[0xd7ff, 0xe000, 1]]) }], 3000));
});
test("P8 supported TrueType container and complete maxp one retain exact glyph coverage", async () => {
  const initial = sfnt(),
    v0 = new DataView(initial.buffer),
    offset = v0.getUint32(36);
  const bytes = new Uint8Array(initial.length + 26);
  bytes.set(initial);
  const v = new DataView(bytes.buffer);
  u32(v, 0, 0x00010000);
  u32(v, 40, 32);
  u32(v, offset, 0x00010000);
  const create = await factory();
  assert.equal(create(bytes).glyphId(65), 1);
});
