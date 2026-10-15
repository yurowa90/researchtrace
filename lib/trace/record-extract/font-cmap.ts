/** Only the Windows cmap forms emitted by the pinned PDF.js worker are supported. */
const MAX_FONT_BYTES = 4 * 1024 * 1024;
const MAX_TABLES = 256;
const MAX_SEGMENTS = 8192;
const MAX_GROUPS = 65536;
const BMP_SIZE = 65536;
const ERROR = "PDF_FONT_CMAP_NOT_VERIFIED";

type Table = { offset: number; length: number };
type Group = { start: number; end: number; glyph: number };
export type FontCmap = { glyphId(codePoint: number): number };

function reject(): never {
  throw new Error(ERROR);
}

function scalar(value: number): boolean {
  return (
    Number.isInteger(value) && value >= 0 && value <= 0x10ffff && (value < 0xd800 || value > 0xdfff)
  );
}

function searchParameters(count: number, unit: number): [number, number, number] {
  const exponent = Math.floor(Math.log2(count));
  const range = 2 ** exponent * unit;
  return [range, exponent, count * unit - range];
}

function bounded(offset: number, length: number, lower: number, upper: number): void {
  if (offset < lower || length <= 0 || offset > upper || length > upper - offset) reject();
}

function disjoint(tables: Table[]): void {
  const ordered = [...tables].sort((a, b) => a.offset - b.offset);
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i].offset < ordered[i - 1].offset + ordered[i - 1].length) reject();
  }
}

function readFormat4(view: DataView, table: Table, numGlyphs: number): Uint16Array {
  const { offset, length } = table;
  if (length < 24 || length % 2 !== 0 || view.getUint16(offset + 4) !== 0) reject();
  const twiceCount = view.getUint16(offset + 6);
  if (twiceCount === 0 || twiceCount % 2 !== 0) reject();
  const count = twiceCount / 2;
  const metadataLength = 16 + count * 8;
  if (count > MAX_SEGMENTS || metadataLength > length) reject();
  const parameters = searchParameters(count, 2);
  for (let i = 0; i < parameters.length; i++) {
    if (view.getUint16(offset + 8 + i * 2) !== parameters[i]) reject();
  }
  const ends = offset + 14;
  const starts = ends + twiceCount + 2;
  const deltas = starts + twiceCount;
  const rangeOffsets = deltas + twiceCount;
  const glyphArray = offset + metadataLength;
  if (view.getUint16(ends + twiceCount) !== 0) reject();
  const mapping = new Uint16Array(BMP_SIZE);
  let previousEnd = -1;
  for (let i = 0; i < count; i++) {
    const start = view.getUint16(starts + i * 2);
    const end = view.getUint16(ends + i * 2);
    const delta = view.getInt16(deltas + i * 2);
    const rangePointer = rangeOffsets + i * 2;
    const rangeOffset = view.getUint16(rangePointer);
    if (start > end || start <= previousEnd || rangeOffset % 2 !== 0) reject();
    previousEnd = end;
    if (i === count - 1) {
      if (start !== 0xffff || end !== 0xffff || delta !== 1 || rangeOffset !== 0) reject();
    } else if (end === 0xffff) {
      reject();
    }
    const firstGlyph = rangePointer + rangeOffset;
    if (rangeOffset !== 0) {
      bounded(firstGlyph, (end - start + 1) * 2, glyphArray, offset + length);
    }
    // Sorted, disjoint BMP segments bound the total work to 65,536 entries.
    for (let codePoint = start; codePoint <= end; codePoint++) {
      const raw =
        rangeOffset === 0 ? codePoint : view.getUint16(firstGlyph + (codePoint - start) * 2);
      const glyph = rangeOffset !== 0 && raw === 0 ? 0 : (raw + delta) & 0xffff;
      if (glyph >= numGlyphs || (glyph !== 0 && !scalar(codePoint))) reject();
      mapping[codePoint] = glyph;
    }
  }
  return mapping;
}

function readFormat12(view: DataView, table: Table, numGlyphs: number): Group[] {
  const { offset, length } = table;
  if (length < 16 || view.getUint16(offset + 2) !== 0 || view.getUint32(offset + 8) !== 0) reject();
  const count = view.getUint32(offset + 12);
  if (count === 0 || count > MAX_GROUPS || length !== 16 + count * 12) reject();
  const groups: Group[] = [];
  let previousEnd = -1;
  for (let i = 0; i < count; i++) {
    const position = offset + 16 + i * 12;
    const start = view.getUint32(position);
    const end = view.getUint32(position + 4);
    const glyph = view.getUint32(position + 8);
    if (
      start > end ||
      start <= previousEnd ||
      !scalar(start) ||
      !scalar(end) ||
      (start <= 0xdfff && end >= 0xd800) ||
      glyph === 0 ||
      glyph >= numGlyphs ||
      end - start >= numGlyphs - glyph
    )
      reject();
    groups.push({ start, end, glyph });
    previousEnd = end;
  }
  return groups;
}

function groupGlyph(groups: readonly Group[], codePoint: number): number {
  let low = 0;
  let high = groups.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const group = groups[middle];
    if (codePoint < group.start) high = middle - 1;
    else if (codePoint > group.end) low = middle + 1;
    else return group.glyph + codePoint - group.start;
  }
  return 0;
}

function parse(bytes: Uint8Array): FontCmap {
  // Copy first: later caller mutation must not alter the evidence used by lookups.
  if (!(bytes instanceof Uint8Array)) reject();
  // Read the intrinsic size, so a subclass cannot hide an oversized allocation.
  const byteLength = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(Uint8Array.prototype),
    "byteLength",
  )?.get?.call(bytes);
  if (typeof byteLength !== "number" || byteLength < 12 || byteLength > MAX_FONT_BYTES) reject();
  const owned = new Uint8Array(bytes);
  const view = new DataView(owned.buffer);
  const signature = view.getUint32(0);
  if (signature !== 0x00010000 && signature !== 0x4f54544f) reject();
  const tableCount = view.getUint16(4);
  const directoryEnd = 12 + tableCount * 16;
  if (tableCount === 0 || tableCount > MAX_TABLES || directoryEnd > owned.length) reject();
  const parameters = searchParameters(tableCount, 16);
  for (let i = 0; i < parameters.length; i++) {
    if (view.getUint16(6 + i * 2) !== parameters[i]) reject();
  }
  const tables = new Map<number, Table>();
  for (let i = 0; i < tableCount; i++) {
    const position = 12 + i * 16;
    const tag = view.getUint32(position);
    const offset = view.getUint32(position + 8);
    const length = view.getUint32(position + 12);
    if (tables.has(tag) || offset % 4 !== 0) reject();
    bounded(offset, length, directoryEnd, owned.length);
    tables.set(tag, { offset, length });
  }
  disjoint([...tables.values()]);
  const cmap = tables.get(0x636d6170);
  const maxp = tables.get(0x6d617870);
  if (!cmap || !maxp || cmap.length < 4 || maxp.length < 6) reject();
  const maxpVersion = view.getUint32(maxp.offset);
  if (!(
    (maxpVersion === 0x00005000 && maxp.length === 6) ||
    (maxpVersion === 0x00010000 && maxp.length === 32)
  ))
    reject();
  const numGlyphs = view.getUint16(maxp.offset + 4);
  if (numGlyphs === 0 || view.getUint16(cmap.offset) !== 0) reject();
  const recordCount = view.getUint16(cmap.offset + 2);
  const recordsEnd = cmap.offset + 4 + recordCount * 8;
  const cmapEnd = cmap.offset + cmap.length;
  if (recordCount < 1 || recordCount > 2 || recordsEnd > cmapEnd) reject();
  const subtables: Table[] = [];
  const encodings = new Set<number>();
  let bmp: Uint16Array | undefined;
  let groups: Group[] | undefined;
  for (let i = 0; i < recordCount; i++) {
    const position = cmap.offset + 4 + i * 8;
    const platform = view.getUint16(position);
    const encoding = view.getUint16(position + 2);
    const offset = cmap.offset + view.getUint32(position + 4);
    if (platform !== 3 || (encoding !== 1 && encoding !== 10) || encodings.has(encoding)) reject();
    encodings.add(encoding);
    bounded(offset, 4, recordsEnd, cmapEnd);
    if (offset % 2 !== 0) reject();
    const format = view.getUint16(offset);
    if ((encoding === 1 && format !== 4) || (encoding === 10 && format !== 12)) reject();
    if (format === 12) bounded(offset, 16, recordsEnd, cmapEnd);
    const length = format === 4 ? view.getUint16(offset + 2) : view.getUint32(offset + 4);
    bounded(offset, length, recordsEnd, cmapEnd);
    const table = { offset, length };
    subtables.push(table);
    if (format === 4) bmp = readFormat4(view, table, numGlyphs);
    else groups = readFormat12(view, table, numGlyphs);
  }
  disjoint(subtables);
  if (bmp && groups) {
    // Compare absence as well as presence, including all BMP gaps in either form.
    let index = 0;
    for (let codePoint = 0; codePoint < BMP_SIZE; codePoint++) {
      while (index < groups.length && groups[index].end < codePoint) index++;
      const group = groups[index];
      const glyph = group && group.start <= codePoint ? group.glyph + codePoint - group.start : 0;
      if (bmp[codePoint] !== glyph) reject();
    }
  }
  return {
    glyphId(codePoint: number): number {
      if (!scalar(codePoint)) reject();
      const glyph =
        codePoint < BMP_SIZE && bmp ? bmp[codePoint] : groups ? groupGlyph(groups, codePoint) : 0;
      if (glyph === 0 || glyph >= numGlyphs) reject();
      return glyph;
    },
  };
}

/** cmap coverage alone does not prove a loaded FontFace or the browser's drawn ink. */
export function createFontCmap(bytes: Uint8Array): FontCmap {
  try {
    return parse(bytes);
  } catch {
    // Never expose malformed input, table contents, or native parser exception details.
    return reject();
  }
}
