// Opt-in local B7 candidate. Product files, native rendering and limits stay raw.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import ts from "typescript";
import { createMarkerSourceProofCandidate } from "./p8-marker-source-proof-candidate.mjs";

const BRIDGE_SHA = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const READER_SHA = "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const need = (ok) => {
  if (!ok) throw new Error("MARKER_SUPPORT_CANDIDATE_PREMISE");
};

const bridgeHelpers = String.raw`
// P8_MARKER_SUPPORT: private support observation, never reader owner authority.
function markerSupportQueryRect(
  tile: readonly number[], width: number, height: number,
): [number, number, number, number] | null {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || width > 4096 || height > 4096 ||
      width * height > 8_000_000 || !Array.isArray(tile) || tile.length !== 4)
    return null;
  const x = tile[0], y = tile[1], w = tile[2], h = tile[3];
  if (!Number.isFinite(x) || !Number.isFinite(y) ||
      !Number.isFinite(w) || !Number.isFinite(h) || x < 0 || y < 0 || w <= 0 || h <= 0 ||
      !(x + w > x) || !(y + h > y) || x + w > 1 || y + h > 1)
    return null;
  // One outward pixel also covers normalized round-trip arithmetic error.
  // Closed pixel-square contacts include both endpoints; outside is unknown.
  const left = Math.floor(x * width) - 1, top = Math.floor(y * height) - 1;
  const right = Math.ceil((x + w) * width), bottom = Math.ceil((y + h) * height);
  if (left < 0 || top < 0 || right >= width || bottom >= height) return null;
  return [left, top, right - left + 1, bottom - top + 1];
}

function markerSupportTextFree(
  tiles: readonly (readonly number[])[],
  dims: { width: number; height: number; viewportWidth: number; viewportHeight: number },
  rows: ReturnType<PageInput["getTextPaints"]>, parity: boolean,
  region: { visit(rect: readonly number[], channel: "support" | "clipped", callback: (id: number) => void): void },
  assessments: readonly { paintId: number; source: Omit<Source, "kind"> & { kind: string } }[],
  env: { visit(n?: number): void; reserve(bytes: number): void; fontGuard(): void; reject(): never },
): boolean {
  env.visit();
  if (!parity || !dims || !Number.isSafeInteger(dims.width) || !Number.isSafeInteger(dims.height) ||
      !Number.isSafeInteger(dims.viewportWidth) || !Number.isSafeInteger(dims.viewportHeight) ||
      dims.width !== dims.viewportWidth || dims.height !== dims.viewportHeight ||
      dims.width < 1 || dims.height < 1 || dims.width > 4096 || dims.height > 4096 ||
      dims.width * dims.height > 8_000_000 ||
      !Array.isArray(rows) || !Array.isArray(tiles) || tiles.length < 1 || tiles.length > 2)
    return false;
  // Page-wide veto precedes any scratch allocation, font operation or query.
  for (let i = 0; i < rows.length; i++) {
    env.visit();
    const row = rows[i];
    if (!row || row.visible !== true || !Number.isSafeInteger(row.order) || row.order < 0 ||
        !Array.isArray(row.bbox) || row.bbox.length !== 4) return false;
    for (let j = 0; j < 4; j++) {
      env.visit();
      if (!Number.isFinite(row.bbox[j])) return false;
    }
    const b = row.bbox;
    if (b[2] <= 0 || b[3] <= 0 ||
        (b[0] <= 0 && b[1] <= 0 && b[0] + b[2] >= 1 && b[1] + b[3] >= 1)) return false;
  }
  // Logical envelope for at most two query arrays, their container and the
  // callback. Existing page resident accounting accumulates this charge; no new
  // retained lease or automatic per-call refund is claimed.
  env.reserve(512);
  const rectangles: [number, number, number, number][] = [];
  for (let i = 0; i < tiles.length; i++) {
    env.visit(32); // Fixed scalar checks and arithmetic inside the rect helper.
    const rectangle = markerSupportQueryRect(tiles[i], dims.width, dims.height);
    if (!rectangle) return false;
    rectangles.push(rectangle);
  }
  let free = true;
  const inspect = (id: number) => {
    env.visit();
    if (!Number.isSafeInteger(id) || id < 0) return env.reject();
    const row = assessments[id];
    if (!row || row.paintId !== id || !row.source || row.source.paintId !== id)
      return env.reject();
    const source = row.source;
    let text = source.kind === "text-fill" || source.kind === "text-stroke" ||
      typeof source.glyphOrdinal === "number";
    for (let i = 0; i < rows.length; i++) {
      env.visit();
      if (rows[i].order === source.operatorOrder) { text = true; break; }
    }
    // An ordinary veto must return normally. Throwing here would dispose the
    // shared index; only binding/resource failures intentionally do that.
    if (text) free = false;
  };
  env.fontGuard();
  for (let i = 0; i < rectangles.length; i++) {
    env.visit();
    for (let channel = 0; channel < 2; channel++) {
      env.visit();
      region.visit(rectangles[i], channel === 0 ? "support" : "clipped", inspect);
    }
  }
  env.fontGuard();
  return free;
}
`;

const readerHelpers = String.raw`
// P8_MARKER_SUPPORT: source ownership is fixed before consulting actual paints.
function markerSourceOwnedAway(
  text: { order: number; visible: boolean; bbox: readonly number[] },
  tiles: readonly (readonly number[])[],
  expectedOwners: ReadonlyMap<number, { owner: number | undefined; ambiguous: boolean; boxes: readonly (readonly number[])[] }>,
  sourceCells: readonly { x0: number; y0: number; x1: number; y1: number }[],
  glyphs: readonly { operatorOrder: number; glyphOrdinal?: number; unicode: string; paints: readonly { bbox: readonly number[] | null }[] }[],
  uniqueOwner: (box: readonly number[]) => number | undefined,
  visit: (n?: number) => void, layoutText: string,
): boolean {
  visit();
  if (!text || text.visible !== true || !Number.isSafeInteger(text.order) || text.order < 0 ||
      !Array.isArray(text.bbox) || text.bbox.length !== 4 ||
      !Array.isArray(tiles) || tiles.length < 1 || tiles.length > 2 ||
      !Array.isArray(sourceCells) || !Array.isArray(glyphs) || typeof layoutText !== "string")
    return false;
  for (let i = 0; i < 4; i++) {
    visit();
    if (!Number.isFinite(text.bbox[i])) return false;
  }
  const b = text.bbox;
  if (b[2] <= 0 || b[3] <= 0 ||
      (b[0] <= 0 && b[1] <= 0 && b[0] + b[2] >= 1 && b[1] + b[3] >= 1)) return false;
  const binding = expectedOwners.get(text.order);
  if (!binding || binding.ambiguous !== false || binding.owner === undefined ||
      !Number.isSafeInteger(binding.owner) || binding.owner < 0 || binding.owner >= sourceCells.length)
    return false;
  const owner = binding.owner, cell = sourceCells[owner];
  visit();
  if (!cell || !Number.isFinite(cell.x0) || !Number.isFinite(cell.y0) ||
      !Number.isFinite(cell.x1) || !Number.isFinite(cell.y1) ||
      cell.x0 < 0 || cell.y0 < 0 || cell.x1 > 1 || cell.y1 > 1 ||
      !(cell.x1 > cell.x0) || !(cell.y1 > cell.y0)) return false;
  for (let i = 0; i < tiles.length; i++) {
    visit();
    const tile = tiles[i];
    if (!Array.isArray(tile) || tile.length !== 4) return false;
    for (let j = 0; j < 4; j++) {
      visit();
      if (!Number.isFinite(tile[j])) return false;
    }
    if (tile[2] <= 0 || tile[3] <= 0 ||
        (cell.x0 < tile[0] + tile[2] && cell.x1 > tile[0] &&
         cell.y0 < tile[1] + tile[3] && cell.y1 > tile[1])) return false;
  }
  if (!Array.isArray(binding.boxes) || binding.boxes.length < 1) return false;
  for (let i = 0; i < binding.boxes.length; i++) {
    visit();
    const box = binding.boxes[i];
    if (!Array.isArray(box) || box.length !== 4) return false;
    for (let j = 0; j < 4; j++) {
      visit();
      if (!Number.isFinite(box[j])) return false;
    }
    if (box[2] <= 0 || box[3] <= 0 || box[0] < cell.x0 || box[1] < cell.y0 ||
        box[0] + box[2] > cell.x1 || box[1] + box[3] > cell.y1) return false;
  }
  let count = 0, offset = 0;
  for (let i = 0; i < glyphs.length; i++) {
    visit();
    const glyph = glyphs[i];
    if (glyph.operatorOrder !== text.order) continue;
    if (glyph.glyphOrdinal !== count || typeof glyph.unicode !== "string" ||
        glyph.unicode.length < 1 || !Array.isArray(glyph.paints)) return false;
    // Charge native string scans before performing them, without constructing a
    // second accumulated Unicode string. Ordinals must cover the whole layout.
    for (let unit = 0; unit < glyph.unicode.length; unit++) visit();
    if (!layoutText.startsWith(glyph.unicode, offset)) return false;
    offset += glyph.unicode.length;
    count++;
    for (let unit = 0; unit < glyph.unicode.length; unit++) visit();
    const meaningful = glyph.unicode.trim().length > 0;
    if (meaningful && glyph.paints.length === 0) return false;
    for (let j = 0; j < glyph.paints.length; j++) {
      visit();
      const box = glyph.paints[j].bbox;
      if (!Array.isArray(box) || box.length !== 4) return false;
      for (let k = 0; k < 4; k++) {
        visit();
        if (!Number.isFinite(box[k])) return false;
      }
      if (box[2] <= 0 || box[3] <= 0 || uniqueOwner(box) !== owner) return false;
    }
  }
  return count > 0 && offset === layoutText.length;
}

function markerSourceExceptionRows(
  rows: readonly { order: number; visible: boolean; bbox: readonly number[] }[],
  tiles: readonly (readonly number[])[], hazards: readonly { reason?: string }[],
  ownerOf: (row: { order: number; visible: boolean; bbox: readonly number[] }) => number | undefined,
  visit: (n?: number) => void,
): boolean {
  visit();
  if (!Array.isArray(rows) || !Array.isArray(tiles) || tiles.length < 1 || tiles.length > 2 ||
      !Array.isArray(hazards)) return false;
  for (let i = 0; i < hazards.length; i++) {
    visit();
    if (!hazards[i] || hazards[i].reason !== "diagonal_stroke") return false;
  }
  // Inspect all source rows before delegating even the first owner decision.
  for (let i = 0; i < rows.length; i++) {
    visit();
    const row = rows[i];
    if (!row || row.visible !== true || !Number.isSafeInteger(row.order) || row.order < 0 ||
        !Array.isArray(row.bbox) || row.bbox.length !== 4) return false;
    for (let j = 0; j < 4; j++) {
      visit();
      if (!Number.isFinite(row.bbox[j])) return false;
    }
    const b = row.bbox;
    if (b[2] <= 0 || b[3] <= 0 ||
        (b[0] <= 0 && b[1] <= 0 && b[0] + b[2] >= 1 && b[1] + b[3] >= 1)) return false;
  }
  let sharedOwner = -1;
  for (let i = 0; i < rows.length; i++) {
    visit();
    const row = rows[i], b = row.bbox;
    let overlap = false;
    for (let j = 0; j < tiles.length; j++) {
      visit();
      const tile = tiles[j];
      if (!Array.isArray(tile) || tile.length !== 4) return false;
      if (b[0] < tile[0] + tile[2] && b[0] + b[2] > tile[0] &&
          b[1] < tile[1] + tile[3] && b[1] + b[3] > tile[1]) overlap = true;
    }
    if (!overlap) continue;
    const owner = ownerOf(row);
    if (owner === undefined || !Number.isSafeInteger(owner) || owner < 0 ||
        (sharedOwner !== -1 && sharedOwner !== owner)) return false;
    sharedOwner = owner;
  }
  return sharedOwner !== -1;
}
`;

// Every B7 change is a pure insertion. Removing these strings in reverse order
// recovers the exact B4 output (bridge) or raw reader, for later local composition.
const parityDeclaration =
  "\n      let sourceProofParity = false; // P8_MARKER_SUPPORT positive witness";
const parityReset = "\n        sourceProofParity = false; // P8_MARKER_SUPPORT revoke witness";
const parityWitness =
  "                if (pass === 1) sourceProofParity = true; // P8_MARKER_SUPPORT B4 completed\n";
const separationDeclaration =
  "              let sourceTextSeparated = false; // P8_MARKER_SUPPORT one whole-tile check\n";
const separationStart = String.raw`                  {
                    if (!sourceTextSeparated) {
                      // Caller dimensions, accounting and callbacks are charged
                      // before allocation, separately from helper scratch 512.
                      reserve(384);
                      const markerDimensions = { width, height,
                        viewportWidth: viewport.width, viewportHeight: viewport.height };
                      const markerAccounting = { visit: visitMarker, reserve };
                      sourceTextSeparated = markerSupportTextFree(
                        tiles, markerDimensions, sourceTextPaints, sourceProofParity,
                        pageRegion, assessments, { visit: visitMarker, reserve,
                          fontGuard: () => pixels.assertCurrentSourceFonts(markerAccounting), reject },
                      );
                    }
                    if (!sourceTextSeparated)
`;
const separationEnd = "\n                  } // P8_MARKER_SUPPORT preserve original refusal";
const readerException = String.raw`            if (sourceText) {
              // The closure and its bounded scalar state are charged before
              // creation. Concat charges include the whole copied prefix.
              reserveSource(384);
              const markerOwnerOf = (text: { order: number; visible: boolean; bbox: readonly number[] }) => {
                let layoutText = "";
                for (const item of output.layoutItems) {
                  step();
                  if (item.operatorOrder !== text.order) continue;
                  reserveSource(64 + 2 * (layoutText.length + item.text.length));
                  for (let unit = 0; unit < layoutText.length + item.text.length; unit++) step();
                  layoutText += item.text;
                }
                if (!markerSourceOwnedAway(text, tiles, expectedOwners, sourceCells,
                    output.glyphs, uniqueOwner, step, layoutText)) return undefined;
                return expectedOwners.get(text.order)?.owner;
              };
              output.pixels.assertCurrentSourceFonts(sourceFontAccounting);
              const separated = markerSourceExceptionRows(
                structure!.textPaints ?? [], tiles, finalHazards, markerOwnerOf, step,
              );
              output.pixels.assertCurrentSourceFonts(sourceFontAccounting);
              if (separated) sourceText = false;
            }
`;

function insert(source, anchor, addition, after = false) {
  need(source.split(anchor).length === 2 && !source.includes(addition));
  return source.replace(anchor, after ? anchor + addition : addition + anchor);
}
function validateInsertions(code, expected, additions) {
  let recovered = code;
  for (const addition of [...additions].reverse()) {
    need(recovered.split(addition).length === 2);
    recovered = recovered.replace(addition, "");
  }
  need(recovered === expected);
  need(
    ts.createSourceFile("candidate.ts", code, ts.ScriptTarget.Latest, true).parseDiagnostics
      .length === 0,
  );
}

export async function createMarkerSupportCandidate({ root, enabled = false }) {
  need(typeof root === "string" && typeof enabled === "boolean");
  const bridgeId = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
  const readerId = resolve(root, "lib/trace/record-extract/observed-read.ts");
  let bridge, reader, bridgeCode, readerCode;
  let bridgeApplied = false,
    readerApplied = false;
  const bridgeInsertions = [
    bridgeHelpers,
    parityDeclaration,
    parityReset,
    parityWitness,
    separationDeclaration,
    separationStart,
    separationEnd,
  ];
  const readerInsertions = [readerHelpers, readerException];
  if (enabled) {
    [bridge, reader] = await Promise.all([readFile(bridgeId, "utf8"), readFile(readerId, "utf8")]);
    need(hash(bridge) === BRIDGE_SHA && hash(reader) === READER_SHA);
    const b4 = await createMarkerSourceProofCandidate({ root, enabled: true });
    const b4Result = await b4.transform(bridge, bridgeId);
    b4.assertApplied();
    need(typeof b4Result?.code === "string");
    bridgeCode = insert(b4Result.code, "type PageInput = Omit<", bridgeHelpers);
    bridgeCode = insert(
      bridgeCode,
      '      let sourceTextPaints: ReturnType<PageInput["getTextPaints"]> = [];',
      parityDeclaration,
      true,
    );
    bridgeCode = insert(bridgeCode, "        sourceTextPaints = [];", parityReset, true);
    bridgeCode = insert(bridgeCode, "                return texts;", parityWitness);
    bridgeCode = insert(
      bridgeCode,
      "              for (const source of sourceTextPaints) {",
      separationDeclaration,
    );
    const refusal = '                  return reply("refuse", "source-text-in-target-tiles");';
    bridgeCode = insert(bridgeCode, refusal, separationStart);
    bridgeCode = insert(bridgeCode, refusal, separationEnd, true);
    readerCode = insert(reader, "export type PinnedPdfRuntime =", readerHelpers);
    readerCode = insert(readerCode, "            if (sourceText) continue;", readerException);
    validateInsertions(bridgeCode, b4Result.code, bridgeInsertions);
    validateInsertions(readerCode, reader, readerInsertions);
  }
  return {
    name: "local-marker-support-candidate",
    enforce: "pre",
    manifest: Object.freeze({
      bridgeSHA256: BRIDGE_SHA,
      readerSHA256: READER_SHA,
      pretestCommit: "deb8a9811ffbe5f3c1e22e8c2c662b77f2c08878",
      bridgeInsertions: Object.freeze(bridgeInsertions),
      readerInsertions: Object.freeze(readerInsertions),
    }),
    configResolved(config) {
      need(!enabled || config?.server?.hmr === false);
    },
    transform(code, id) {
      if (!enabled) return;
      if (id === bridgeId) {
        need(code === bridge && hash(code) === BRIDGE_SHA);
        bridgeApplied = true;
        return { code: bridgeCode, map: null };
      }
      if (id === readerId) {
        need(code === reader && hash(code) === READER_SHA);
        readerApplied = true;
        return { code: readerCode, map: null };
      }
    },
    assertApplied() {
      need(!enabled || (bridgeApplied && readerApplied));
    },
  };
}
