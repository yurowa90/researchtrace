// Public RP1/RP2 preflight only. Operator layout is not per-glyph ink/layout.
// Browser execution belongs to the coordinator. No authority or refusal is replaced.
import { viteZodPrefix } from "./vite-zod-path.mjs";
import assert from "node:assert/strict";
import { before, after, describe, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { protectedPixelFixture } from "../fixtures/record-extract/protected-pixel-corpus.mjs";
import nativeReference from "../fixtures/record-extract/marker-native-bbox-reference.json" with { type: "json" };

const root = fileURLToPath(new URL("../../", import.meta.url));
const observedPath = "/lib/trace/record-extract/observed-read.ts";
const observedSha = "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa";
const assets = "/trace-pdfjs/6.3.289/";
const pdfPrefix = "/tests/fixtures/record-extract/pdf/";
const hashes = Object.freeze({
  grouped: "4ba21029ca3ed961ec34e2335da4b1409eae812175cfb03828d63a298881bff1",
  split: "a64266e88d1f7cf574c971b37d854f63c5d2454e1a97538d235b82319db4328b",
  tj: "698ee00190dc4c9ad58e0da3d8140a9f8c548c4b895032b49855cfca6821d879",
});
const reasons = Object.freeze([
  "unsupported-source-diagonal",
  "native-group-not-verified",
  "actual-marker-clip",
  "actual-marker-body-not-present",
  "source-boundary-not-closed",
  "member-clipped-or-page-boundary",
  "native-member-color-mismatch",
  "native-final-reference-missing",
  "source-corners-do-not-match-tiles",
  "tiles-not-exact-rectangle-union",
  "tile-source-boundary-not-closed",
  "global-glyph-support-contact",
  "source-text-in-target-tiles",
  "glyph-contribution-not-verified",
  "native-marker-outside-fixed-observation",
]);
const filename = (kind) => `synthetic-marker-bbox-pair-${kind}.pdf`;
const pdfPaths = new Set(Object.keys(hashes).map((kind) => pdfPrefix + filename(kind)));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const anchor = "        const covers = (\n";

// One hook, just after the original expectedOwners loop. All payload leaves are
// numeric copies. Original maps, source objects, pixels and closures never escape.
// The direct query is one real bridge call, with the original paint ID and source
// tile, in the current live page. It does not bypass/change the reader's continues.
const observation = String.raw`
        if (number === 2) {
          const rpNeed = (ok) => { if (!ok) throw new Error("PUBLIC_RP_PREMISE"); };
          const rpSource = [];
          for (let rpOrder = 0; rpOrder < captured.fnArray.length; rpOrder++) {
            if (captured.fnArray[rpOrder] !== OPS.showText) continue;
            const rpArgs = captured.argsArray[rpOrder];
            rpNeed(Array.isArray(rpArgs) && rpArgs.length === 1 && Array.isArray(rpArgs[0]));
            const rpGlyphs = rpArgs[0].filter((value) => typeof value !== "number");
            rpNeed(rpGlyphs.every((glyph) => glyph && typeof glyph.unicode === "string"));
            const rpMeaningful = rpGlyphs.map((glyph) => glyph.unicode).join("").replace(/\s/gu, "");
            if (rpMeaningful) rpSource.push({ order: rpOrder, raw: rpArgs[0], meaningful: rpMeaningful });
          }
          const rpProbe = [];
          let rpText = "";
          for (let rpIndex = rpSource.length - 1; rpIndex >= 0 && rpText.length < 2; rpIndex--) {
            rpProbe.unshift(rpSource[rpIndex]);
            rpText = rpSource[rpIndex].meaningful + rpText;
          }
          rpNeed(rpText === "12" && rpProbe.length >= 1 && rpProbe.length <= 2);
          const rpOrders = rpProbe.map((row) => row.order);
          // Fixed-source state checks only, not a second layout engine. The
          // original page ends with 42.85714 Tz; q/BT/Tm do not reset this value.
          // Check q/Q scope, zero spacing/rise, and identity CTM from source OPS.
          const rpIdentity = [1,0,0,1,0,0], rpMatrix = [1,0,0,1,150,525];
          const rpSame = (a,b) => Array.isArray(a) && a.length === b.length && a.every((v,i) => v === b[i]);
          let rpState = { tz:100, size:0, font:null, tm:rpIdentity, lastTz:-1, save:-1, bt:-1, matrix:-1, tf:-1, mode:0 };
          const rpStack = [], rpStates = [];
          for (let rpOrder=0; rpOrder<=rpOrders[rpOrders.length-1]; rpOrder++) {
            const rpOp=captured.fnArray[rpOrder], rpArgs=captured.argsArray[rpOrder];
            if (rpOp===OPS.save) { rpStack.push({...rpState}); rpState={...rpState,save:rpOrder}; }
            else if (rpOp===OPS.restore) { rpNeed(rpStack.length>0); rpState=rpStack.pop(); }
            else if (rpOp===OPS.transform) rpNeed(rpSame(rpArgs,rpIdentity));
            else if ([OPS.setCharSpacing,OPS.setWordSpacing,OPS.setTextRise].includes(rpOp)) rpNeed(rpArgs[0]===0);
            else if (rpOp===OPS.setHScale) rpState={...rpState,tz:rpArgs[0],lastTz:rpOrder};
            else if (rpOp===OPS.beginText) rpState={...rpState,tm:rpIdentity,bt:rpOrder};
            else if (rpOp===OPS.setTextMatrix) rpState={...rpState,tm:[...rpArgs[0]],matrix:rpOrder};
            else if (rpOp===OPS.setFont) rpState={...rpState,font:rpArgs[0],size:rpArgs[1],tf:rpOrder};
            else if (rpOp===OPS.setTextRenderingMode) rpState={...rpState,mode:rpArgs[0]};
            if (!rpOrders.includes(rpOrder)) continue;
            rpNeed(rpState.tz===42.85714 && rpState.size===10 && rpState.mode===0 && rpSame(rpState.tm,rpMatrix));
            rpNeed(rpState.lastTz<rpState.save && rpState.save<rpState.bt && rpState.bt<rpState.tf && rpState.tf<rpState.matrix && rpState.matrix<rpOrder);
            const rpFont=page.commonObjs.get(rpState.font);
            const rpFontMatrix=Array.from(rpFont.fontMatrix);
            rpNeed(rpSame(rpFontMatrix,[.001,0,0,.001,0,0]));
            rpStates.push([rpOrder,rpState.tz,rpState.tz/100,0,0,0,rpState.size,rpState.mode,
              ...rpState.tm,...rpIdentity,...rpFontMatrix,rpState.lastTz,rpState.save,rpState.bt,rpState.matrix]);
          }
          rpNeed(rpStates.length===rpOrders.length);
          if (rpStates.length===2) rpNeed(rpStates[0].slice(-4).every((v,i)=>v===rpStates[1].slice(-4)[i]));
          const rpGlyphRows = [], rpRawNumbers = [];
          for (const rpRow of rpProbe) {
            const rpActual = output.glyphs.filter((glyph) => glyph.operatorOrder === rpRow.order);
            let rpOrdinal = 0;
            for (let rpRawIndex = 0; rpRawIndex < rpRow.raw.length; rpRawIndex++) {
              const rpGlyph = rpRow.raw[rpRawIndex];
              if (typeof rpGlyph === "number") {
                rpNeed(rpGlyph === -58500);
                rpRawNumbers.push(rpGlyph);
                continue;
              }
              rpNeed(["1", "2", " "].includes(rpGlyph.unicode) && rpGlyph.width === 500);
              const rpSeen = rpActual[rpOrdinal];
              rpNeed(rpSeen && rpSeen.glyphOrdinal === rpOrdinal && rpSeen.unicode === rpGlyph.unicode &&
                (!rpSeen.paints.length || rpSeen.fontChar === rpGlyph.fontChar));
              if (rpGlyph.unicode !== " ") rpNeed(rpSeen.paints.length === 1 && rpSeen.paints[0].kind === "fill");
              rpGlyphRows.push([rpRow.order, rpOrdinal, rpRawIndex, rpGlyph.unicode.codePointAt(0), rpGlyph.width, rpSeen.paints.length]);
              rpOrdinal++;
            }
            rpNeed(rpOrdinal === rpActual.length);
          }
          const rpSpaces = rpGlyphRows.filter((row) => row[3] === 32).length;
          rpNeed((rpSpaces === 117 && rpRawNumbers.length === 0) || (rpSpaces === 0 && rpRawNumbers.length === 1));
          const rpLayouts = output.layoutItems.filter((row) => rpOrders.includes(row.operatorOrder));
          rpNeed(rpLayouts.length === rpOrders.length && rpOrders.every((order) => rpLayouts.filter((row) => row.operatorOrder === order).length === 1));
          const rpTargets = sourceCells.map((cell, id) => ({ cell, id })).filter(({cell}) =>
            cell.x0 === .24 && cell.y0 === .485 && cell.x1 === .52 && cell.y1 === .53);
          rpNeed(rpTargets.length === 1);
          const rpTarget = rpTargets[0];
          const rpMarkers = output.pixels.geometry().filter((row) => row.callOrdinal === 0 && row.segments.length === 1 &&
            row.segments[0].x0 === .24 && row.segments[0].y0 === .485 && row.segments[0].x1 === .52 && row.segments[0].y1 === .53);
          rpNeed(rpMarkers.length === 1);
          const rpMarker = rpMarkers[0];
          rpNeed(captured.fnArray[rpMarker.operatorOrder] === OPS.constructPath && captured.argsArray[rpMarker.operatorOrder][0] === OPS.stroke);
          const rpTile = [rpTarget.cell.x0, rpTarget.cell.y0, rpTarget.cell.x1-rpTarget.cell.x0, rpTarget.cell.y1-rpTarget.cell.y0];
          const rpSourceProofs = (structure.textPaints ?? []).map((row) => [row.order,...row.bbox]);
          const rpIntersections = rpSourceProofs.filter(([,x,y,w,h]) =>
            x<rpTile[0]+rpTile[2] && x+w>rpTile[0] && y<rpTile[1]+rpTile[3] && y+h>rpTile[1]);
          let rpDirectCalls=0;
          rpDirectCalls++;
          const rpReply = output.pixels.inspectMarker(rpMarker.paintId, [rpTile]);
          const rpStatus = ["verified", "refuse", "unknown"].indexOf(rpReply.status);
          const rpReasons = __RP_REASONS__;
          const rpReason = rpStatus === 0 ? -1 : rpReasons.indexOf(rpReply.reason);
          rpNeed(rpStatus >= 0 && (rpStatus === 0 || rpReason >= 0));
          globalThis.__RP_PREFLIGHT__?.({
            page: 2,
            cells: sourceCells.map((cell,id) => [id,cell.x0,cell.y0,cell.x1,cell.y1]),
            layouts: rpLayouts.map((row) => [row.operatorOrder,row.x,row.y,row.width,row.height]),
            owners: rpOrders.map((order) => {
              const row = expectedOwners.get(order);
              rpNeed(row);
              return [order,row.owner === undefined ? -1 : row.owner,row.ambiguous ? 1 : 0,row.boxes.map((box) => [...box])];
            }),
            glyphs: rpGlyphRows,
            sourceStates: rpStates,
            kerning: [...rpRawNumbers],
            target: [rpTarget.id,...rpTile,rpTarget.cell.items.length],
            marker: [rpMarker.paintId,rpMarker.operatorOrder],
            sourceProofs: rpSourceProofs,
            sourceIntersections: rpIntersections,
            direct: [rpDirectCalls,rpStatus,rpReason],
          });
        }
`.replace("__RP_REASONS__", JSON.stringify(reasons));

let server, browser, cache, origin, zodAssetPrefix;
async function setup() {
  // The existing pnpm installation is symlinked. Permit only this existing
  // public dependency package, never a general /@fs path.
  zodAssetPrefix = await viteZodPrefix(root);
  assert.equal(sha(await readFile(resolve(root, observedPath.slice(1)))), observedSha);
  assert.equal(
    sha(await readFile(resolve(root, "public/trace-pdfjs/6.3.289/pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  for (const [kind, expected] of Object.entries(hashes))
    assert.equal(sha(await readFile(resolve(root, pdfPrefix.slice(1), filename(kind)))), expected);
  cache = await mkdtemp(resolve(tmpdir(), "p8-marker-owner-preflight-"));
  server = await createServer({
    configFile: false,
    envDir: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [
      {
        name: "public-rp-owner-numeric-snapshot",
        enforce: "pre",
        transform(code, id) {
          if (id.split("?")[0] !== resolve(root, observedPath.slice(1))) return;
          assert.equal(sha(code), observedSha, "FROZEN_OBSERVED_SOURCE");
          assert.equal(code.split(anchor).length, 2, "UNIQUE_POST_EXPECTED_OWNERS_ANCHOR");
          return { code: code.replace(anchor, observation + anchor), map: null };
        },
      },
    ],
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
}
async function cleanup() {
  try {
    await browser?.close();
  } finally {
    try {
      await server?.close();
    } finally {
      if (cache) await rm(cache, { recursive: true, force: true });
    }
  }
}

async function run(kind) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage(),
      denied = [],
      pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.method() !== "GET" || url.origin !== new URL(origin).origin || url.search) {
        denied.push(url.origin + url.pathname);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public marker owner preflight</title>",
        });
      if (
        url.pathname.startsWith("/lib/trace/") ||
        url.pathname.startsWith(assets) ||
        (url.pathname.startsWith(zodAssetPrefix) && url.pathname.endsWith(".js")) ||
        pdfPaths.has(url.pathname)
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const value = await page
      .evaluate(
        async ({ name, expected, parseContext }) => {
          const { createObservedRecordReader } =
            await import("/lib/trace/record-extract/observed-read.ts");
          const assets = "/trace-pdfjs/6.3.289/",
            pdfjs = await import(assets + "pdf.mjs");
          if (pdfjs.version !== "6.3.289") throw Error("PINNED_PDFJS_REQUIRED");
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const response = await fetch("/tests/fixtures/record-extract/pdf/" + name);
          if (!response.ok) throw Error("PUBLIC_PDF_REQUIRED");
          const bytes = await response.arrayBuffer();
          const actual = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
            .map((byte) => byte.toString(16).padStart(2, "0"))
            .join("");
          if (actual !== expected) throw Error("SERVED_PUBLIC_PDF_SHA");
          const reader = createObservedRecordReader(document, pdfjs);
          let loading,
            snapshot,
            hits = 0,
            readerRejected = false,
            readerError = null;
          globalThis.__RP_PREFLIGHT__ = (numeric) => {
            hits++;
            snapshot = structuredClone(numeric);
          };
          try {
            loading = pdfjs.getDocument({
              data: new Uint8Array(bytes),
              fontExtraProperties: true,
              isEvalSupported: false,
              verbosity: 0,
              cMapUrl: assets + "cmaps/",
              cMapPacked: true,
              standardFontDataUrl: assets + "standard_fonts/",
              wasmUrl: assets + "wasm/",
              iccUrl: assets + "iccs/",
            });
            const pdf = await loading.promise;
            if (pdf.numPages !== 3) throw Error("PUBLIC_THREE_PAGE_PREMISE");
            try {
              await reader.read(
                pdf,
                { ...parseContext, sha256: actual, layoutVersion: "TRACE-auto-2" },
                new AbortController().signal,
              );
            } catch (error) {
              readerRejected = true;
              readerError =
                typeof error?.message === "string" ? error.message : "UNKNOWN_READER_ERROR";
            }
            return { snapshot, hits, readerRejected, readerError };
          } finally {
            delete globalThis.__RP_PREFLIGHT__;
            try {
              await reader.destroy();
            } finally {
              await loading?.destroy();
            }
          }
        },
        {
          name: filename(kind),
          expected: hashes[kind],
          parseContext: { ...protectedPixelFixture().context, extractorVersion: "TRACE-extract-2" },
        },
      )
      .catch((error) => {
        throw new Error(
          "PUBLIC_PREFLIGHT_IMPORT_OR_RUNTIME: " +
            error.message +
            " denied=" +
            JSON.stringify(denied) +
            " pageErrors=" +
            JSON.stringify(pageErrors),
        );
      });
    assert.deepEqual(denied, [], "LOCAL_GET_SOURCE_ASSETS_AND_EXACT_THREE_PDFS_ONLY");
    assert.deepEqual(pageErrors, []);
    return value;
  } finally {
    await context.close();
  }
}

function numericLeaves(value) {
  if (Array.isArray(value)) return value.every(numericLeaves);
  return typeof value === "number" && Number.isFinite(value);
}

// Independent arithmetic from PDF source constants, never measured layout/ink.
function sourceMath(kind) {
  const hscale = 42.85714 / 100,
    advance = 500 * 10 * 0.001;
  let progress = 0;
  const source = kind === "grouped" ? [500, ...Array(117).fill(500), 500] : [500, -58500, 500];
  const origins = [],
    ends = [];
  for (const width of source) {
    if (width < 0) {
      progress -= (width * 10) / 1000;
      continue;
    }
    origins.push(150 + hscale * progress);
    ends.push(150 + hscale * progress + hscale * advance);
    progress += advance; // Tc=Tw=0, including the 117 source space glyphs.
  }
  const first = origins[0],
    second = origins[origins.length - 1],
    end = ends[ends.length - 1];
  const box = (left, right) => [left / 750, 515 / 1050, (right - left) / 750, 10 / 1050];
  return {
    first,
    second,
    end,
    boxes: kind === "split" ? [box(first, ends[0]), box(second, end)] : [box(first, end)],
  };
}
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) <= 1e-12, `${actual} != source arithmetic ${expected}`);
test("independent fixed-source progress unit math", () => {
  for (const kind of Object.keys(hashes)) {
    const value = sourceMath(kind);
    close(value.first, 150);
    close(value.second, 402.857126); // 150 + (4285714/10000000) * (5+117*5).
    close(value.end, 404.999983); // 150 + (4285714/10000000) * 119*5.
  }
  close(5 + 117 * 5, 5 - (-58500 * 10) / 1000);
});

describe("public marker owner preflight browser", () => {
  before(setup);
  after(cleanup);
  for (const kind of Object.keys(hashes))
    test("public marker owner/source-text preflight: " + kind, { timeout: 180000 }, async (t) => {
      const { snapshot: s, hits, readerRejected, readerError } = await run(kind);
      assert.equal(
        hits,
        1,
        "reader must actually reach the pinned page2 snapshot; readerError=" + readerError,
      );
      assert.deepEqual(
        Object.keys(s).sort(),
        [
          "cells",
          "direct",
          "glyphs",
          "kerning",
          "layouts",
          "marker",
          "owners",
          "page",
          "sourceStates",
          "sourceProofs",
          "sourceIntersections",
          "target",
        ].sort(),
      );
      assert.ok(
        Object.values(s).every(numericLeaves),
        "numeric copies only; no original capabilities",
      );
      assert.equal(s.page, 2);
      assert.deepEqual(s.target.slice(1, 5), [0.24, 0.485, 0.52 - 0.24, 0.53 - 0.485]);
      assert.equal(s.target[5], 0, "fixed target source cell must actually contain no items");
      const meaningful = s.glyphs.filter((row) => row[3] !== 32);
      assert.deepEqual(
        meaningful.map((row) => row[3]),
        [49, 50],
      );
      assert.ok(meaningful.every((row) => row[4] === 500 && row[5] === 1));
      const mathematical = sourceMath(kind);
      assert.equal(s.layouts.length, mathematical.boxes.length);
      for (const [index, row] of s.layouts.entries()) {
        row.slice(1).forEach((value, column) => close(value, mathematical.boxes[index][column]));
        const state = s.sourceStates[index];
        assert.equal(state[0], row[0]);
        assert.deepEqual(state.slice(1, 8), [42.85714, 42.85714 / 100, 0, 0, 0, 10, 0]);
        assert.deepEqual(state.slice(8, 14), [1, 0, 0, 1, 150, 525]);
        assert.deepEqual(state.slice(14, 20), [1, 0, 0, 1, 0, 0]);
        assert.deepEqual(state.slice(20, 26), [0.001, 0, 0, 0.001, 0, 0]);
      }
      const ownerReport = s.owners.map(([order, savedOwner, savedAmbiguous, boxes]) => {
        const layouts = s.layouts.filter((row) => row[0] === order).map((row) => row.slice(1));
        assert.deepEqual(
          layouts,
          boxes,
          "snapshot of stored boxes must match the original operator layout",
        );
        const candidates = boxes.map(([x, y, w, h]) =>
          s.cells
            .filter(([, l, t, r, b]) => x >= l && y >= t && x + w <= r && y + h <= b)
            .map(([id]) => id),
        );
        const first = candidates[0].length === 1 ? candidates[0][0] : -1;
        const ambiguous = candidates.some((ids) => ids.length !== 1 || ids[0] !== first);
        assert.equal(savedOwner, first, "all-cell independent containment vs stored owner");
        assert.equal(savedAmbiguous, ambiguous ? 1 : 0);
        assert.ok(
          s.glyphs.some((row) => row[0] === order),
          "operator layout has an exact source-glyph join",
        );
        return {
          operatorOrder: order,
          sourceGlyphOrdinals: s.glyphs.filter((row) => row[0] === order).map((row) => row[1]),
          operatorLayoutBoxes: boxes,
          candidateOwners: candidates,
          storedOwner: savedOwner,
          ambiguous,
        };
      });
      const rp1 =
        ownerReport.every(
          (row) => !row.ambiguous && row.storedOwner >= 0 && row.storedOwner !== s.target[0],
        ) && new Set(ownerReport.map((row) => row.storedOwner)).size === 1;
      if (kind === "split") {
        assert.equal(ownerReport.length, 2);
        for (const [index, bounds] of [
          [0.1, 0.485, 0.24, 0.53],
          [0.52, 0.485, 0.64, 0.53],
        ].entries()) {
          const cells = s.cells.filter((row) =>
            row.slice(1).every((value, column) => value === bounds[column]),
          );
          assert.equal(cells.length, 1);
          assert.equal(ownerReport[index].storedOwner, cells[0][0]);
          assert.equal(ownerReport[index].ambiguous, false);
          assert.notEqual(cells[0][0], s.target[0]);
        }
        assert.notEqual(ownerReport[0].storedOwner, ownerReport[1].storedOwner);
      } else {
        assert.equal(ownerReport.length, 1);
        const [[x, , width]] = ownerReport[0].operatorLayoutBoxes;
        assert.ok(
          x < 0.24 && x + width > 0.52,
          "source operator spans the target and two neighboring owners",
        );
        assert.equal(ownerReport[0].storedOwner, -1);
        assert.equal(ownerReport[0].ambiguous, true);
      }
      assert.equal(rp1, false);
      const intersects = ([, x, y, w, h]) =>
        x < 390 / 750 &&
        x + w > 180 / 750 &&
        y < (1050 - 493.5) / 1050 &&
        y + h > (1050 - 540.75) / 1050;
      const intersecting = s.sourceProofs.filter(intersects);
      assert.ok(intersecting.length >= 1, "FROZEN_REFERENCE_HAS_SOURCE_INTERSECTION");
      assert.deepEqual(
        s.sourceIntersections,
        intersecting,
        "all reader source proof rows, independent numeric intersection",
      );
      // Original native rendering, with no TRACE imports, supplies this oracle.
      // Recorded bboxes are not operator layouts: in split the FIRST native
      // recorded box spans the gap. Never infer this attribution from layouts.
      const reference = nativeReference.variants[kind];
      assert.equal(reference.pdfSha256, hashes[kind]);
      assert.equal(
        nativeReference.pdfjsSha256,
        "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
      );
      const expectedProofs = reference.recordedBBoxes.map(([l, t, r, b], index) => [
        s.layouts[index][0],
        l,
        t,
        r - l,
        b - t,
      ]);
      assert.deepEqual(
        s.sourceProofs.filter(([order]) => s.layouts.some((row) => row[0] === order)),
        expectedProofs,
        "READER_PROOFS_MATCH_INDEPENDENT_ORIGINAL_NATIVE_BBOXES",
      );
      // All intersecting rows must be precisely the original-reference subset;
      // unrelated source rows cannot silently explain the observed refusal.
      // Private bridge-list equality remains a separate unproved boundary.
      assert.deepEqual(
        intersecting,
        expectedProofs.filter(intersects),
        "ALL_SOURCE_INTERSECTIONS_MATCH_ORIGINAL_REFERENCE",
      );
      assert.equal(s.direct[0], 1, "exactly one live direct bridge query");
      const status = ["verified", "refuse", "unknown"][s.direct[1]],
        reason = s.direct[2] < 0 ? null : reasons[s.direct[2]];
      if (reason === "source-text-in-target-tiles")
        assert.ok(intersecting.length >= 1, "OBSERVED_SOURCE_REFUSAL_HAS_READER_INTERSECTION");
      assert.ok(status && (status === "verified" ? reason === null : typeof reason === "string"));
      t.diagnostic(
        "PUBLIC_MARKER_OWNER_PREFLIGHT=" +
          JSON.stringify({
            kind,
            readerRejected,
            readerError,
            readerResultProbePerturbed: true,
            rp1SameNonTargetUniqueOwner: rp1,
            operatorOwners: ownerReport,
            sourceStates: s.sourceStates,
            independentSourceMath: mathematical,
            readerSourceProofs: s.sourceProofs.filter(([order]) =>
              s.layouts.some((row) => row[0] === order),
            ),
            readerSourceIntersections: intersecting,
            rp2: {
              paintId: s.marker[0],
              sourceOperatorOrder: s.marker[1],
              status,
              reason,
              reachedSourceTextRefusal:
                status === "refuse" && reason === "source-text-in-target-tiles",
            },
          }),
      );
    });
});
