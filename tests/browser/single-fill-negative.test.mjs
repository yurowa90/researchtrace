// Public source-negative pretests. Product source and renderer are untransformed.
import { viteZodPrefix } from "./vite-zod-path.mjs";
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { createServer } from "vite";
import { chromium } from "playwright";
import {
  SINGLE_FILL_CASES,
  SINGLE_FILL_SHA256,
  SINGLE_FILL_EDGE_CASES,
  SINGLE_FILL_EDGE_SHA256,
  singleFillFixture,
} from "../fixtures/record-extract/single-fill-preflight-corpus.mjs";
import {
  SINGLE_FILL_CORE,
  SINGLE_FILL_NEGATIVE_CASES,
  SINGLE_FILL_NEGATIVE_SHA256,
  singleFillNegativeFixture,
} from "../fixtures/record-extract/single-fill-negative-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const assets = "/trace-pdfjs/6.3.289/",
  pdfPrefix = "/tests/fixtures/record-extract/pdf/";
const hashes = {
  ...SINGLE_FILL_SHA256,
  ...SINGLE_FILL_EDGE_SHA256,
  ...SINGLE_FILL_NEGATIVE_SHA256,
};
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
let server, browser, cache, origin, zodPrefix;
// Source-only decode, after SHA verification; no rendered output selects source.
function content10(bytes) {
  const text = bytes.toString("latin1");
  const end = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(text);
  assert.ok(end);
  const xref = text.slice(Number(end[1])).split(/\r?\n/);
  assert.deepEqual(xref.slice(0, 2), ["xref", "0 11"]);
  const at = Number(xref[12].slice(0, 10));
  const header = /^10 0 obj\n<< \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/.exec(
    text.slice(at),
  );
  assert.ok(header);
  const start = at + header[0].length,
    length = Number(header[1]);
  assert.equal(text.slice(start + length, start + length + 18), "\nendstream\nendobj\n");
  return inflateSync(bytes.subarray(start, start + length)).toString("ascii");
}
before(async () => {
  assert.equal(
    hash(await readFile(resolve(root, "public/trace-pdfjs/6.3.289/pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  const sources = new Map();
  for (const spec of [...SINGLE_FILL_CASES, ...SINGLE_FILL_EDGE_CASES]
    .map(singleFillFixture)
    .concat(SINGLE_FILL_NEGATIVE_CASES.map(singleFillNegativeFixture))) {
    assert.match(hashes[spec.kind], /^[a-f0-9]{64}$/);
    const bytes = await readFile(resolve(root, pdfPrefix.slice(1), spec.filename));
    assert.equal(hash(bytes), hashes[spec.kind]);
    sources.set(spec.kind, content10(bytes));
  }
  const marker = "n 180 540.75 m 390 493.5 l\nS";
  assert.equal(sources.get("edge").split(marker).length, 2);
  assert.equal(
    sources.get("no-marker"),
    sources.get("edge").replace(marker, ""),
    "ONLY_DIAGONAL_REMOVED_AXES_UNCHANGED",
  );
  assert.equal((sources.get("no-marker").match(/\(H\) Tj/g) ?? []).length, 2);
  assert.equal(
    sources.get("later-same-color-inside-core").split("q .07 .07 .07 rg 33 915 1 1 re f Q").length,
    2,
  );
  assert.deepEqual(SINGLE_FILL_CORE.deviceRect, [33, 134, 1, 1]);
  zodPrefix = await viteZodPrefix(root);
  cache = await mkdtemp(resolve(tmpdir(), "single-fill-negative-"));
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  try {
    await browser?.close();
  } finally {
    try {
      await server?.close();
    } finally {
      if (cache) await rm(cache, { recursive: true, force: true });
    }
  }
});

async function readCase(spec, product = false) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage(),
      denied = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.method() !== "GET" || url.origin !== new URL(origin).origin || url.search) {
        denied.push(url.pathname);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          headers: {
            "Content-Security-Policy":
              "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; font-src 'self' data: blob:; img-src data: blob:; base-uri 'none'; form-action 'none'; frame-src 'none'",
          },
          body: '<!doctype html><html dir="ltr"><title>Public singleton negative</title></html>',
        });
      if (
        url.pathname === pdfPrefix + spec.filename ||
        url.pathname.startsWith(assets) ||
        (product && (url.pathname.startsWith("/lib/trace/") || url.pathname.startsWith(zodPrefix)))
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const report = await page.evaluate(
      async ({ spec, expected, product, coreRect }) => {
        const need = (ok, code) => {
          if (!ok) throw Error(code);
        };
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        const sha = async (bytes) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("");
        const frame = async (rgba) => {
          const bytes = new Uint8Array(rgba);
          need(bytes.length === 750 * 1050 * 4, "FULL_RGBA");
          const chunks = [];
          for (let i = 0; i < bytes.length; i += 32768)
            chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
          return { length: bytes.length, sha256: await sha(bytes), rgba: btoa(chunks.join("")) };
        };
        const report = { frames: [], cleanup: {} },
          borrowed = [],
          contexts = [];
        let api, bridge, budget, loading, inspection, pixels;
        const proto = CanvasRenderingContext2D.prototype;
        let nativeFillDescriptor;
        try {
          if (product) {
            const [b, r, a, s, l, p] = await Promise.all([
              import("/lib/trace/record-extract/two-pass-pixel-bridge.ts"),
              import("/lib/trace/record-extract/pinned-page-replay.ts"),
              import("/lib/trace/record-extract/read-adapter.ts"),
              import("/lib/trace/record-extract/pdf-structure.ts"),
              import("/lib/trace/record-extract/ruled-layout.ts"),
              import("/lib/trace/record-extract/pixel-region-index.ts"),
            ]);
            api = { ...b, ...r, ...a, ...s, ...l, ...p };
            // Product owner exists before this document loads its native FontFaces.
            bridge = api.createTwoPassPixelBridge(document);
            budget = api.createPixelRegionBudget();
          }
          const assets = "/trace-pdfjs/6.3.289/",
            pdfjs = await import(assets + "pdf.mjs");
          need(pdfjs.version === "6.3.289", "PINNED_PDFJS");
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const response = await fetch("/tests/fixtures/record-extract/pdf/" + spec.filename);
          need(response.ok, "PUBLIC_SOURCE_REQUIRED");
          const bytes = await response.arrayBuffer();
          need((await sha(bytes)) === expected, "PUBLIC_SOURCE_SHA256");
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
          need(pdf.numPages === 1, "ONE_PUBLIC_PAGE");
          const page = await pdf.getPage(1),
            viewport = page.getViewport({ scale: 1 });
          need(viewport.width === 750 && viewport.height === 1050, "FIXED_GRID");
          const raw = await page.getOperatorList(),
            refs = [
              ...new Set(
                raw.fnArray.flatMap((op, i) =>
                  op === pdfjs.OPS.setFont ? [raw.argsArray[i][0]] : [],
                ),
              ),
            ];
          await Promise.all(refs.map((id) => new Promise((done) => page.commonObjs.get(id, done))));
          let state = {
            fontRef: null,
            size: 0,
            mode: 0,
            hscale: 100,
            tc: 0,
            tw: 0,
            rise: 0,
            tm: null,
            fillStyle: null,
          };
          const stack = [],
            sourceGlyphs = [];
          for (let order = 0; order < raw.fnArray.length; order++) {
            const op = raw.fnArray[order],
              args = raw.argsArray[order];
            if (op === pdfjs.OPS.save) stack.push({ ...state });
            else if (op === pdfjs.OPS.restore) {
              need(stack.length > 0, "SOURCE_STACK");
              state = stack.pop();
            } else if (op === pdfjs.OPS.transform)
              need(same(args, [1, 0, 0, 1, 0, 0]), "SOURCE_IDENTITY_CTM");
            else if (op === pdfjs.OPS.setFont)
              state = { ...state, fontRef: args[0], size: args[1] };
            else if (op === pdfjs.OPS.setTextMatrix) state = { ...state, tm: Array.from(args[0]) };
            else if (op === pdfjs.OPS.setTextRenderingMode) state = { ...state, mode: args[0] };
            else if (op === pdfjs.OPS.setHScale) state = { ...state, hscale: args[0] };
            else if (op === pdfjs.OPS.setCharSpacing) state = { ...state, tc: args[0] };
            else if (op === pdfjs.OPS.setWordSpacing) state = { ...state, tw: args[0] };
            else if (op === pdfjs.OPS.setTextRise) state = { ...state, rise: args[0] };
            else if (op === pdfjs.OPS.setFillRGBColor) state = { ...state, fillStyle: args[0] };
            else if ([pdfjs.OPS.clip, pdfjs.OPS.eoClip].includes(op)) throw Error("NO_SOURCE_CLIP");
            else if (op === pdfjs.OPS.showText) {
              const slot = sourceGlyphs.length,
                declaration = spec.glyphs[slot],
                glyphs = args[0];
              need(
                declaration &&
                  Array.isArray(glyphs) &&
                  glyphs.length === 1 &&
                  glyphs[0].unicode === "H" &&
                  glyphs[0].width === 500,
                "PUBLIC_H_SOURCE",
              );
              need(
                state.size === 40 &&
                  state.mode === 0 &&
                  state.hscale === 100 &&
                  state.tc === 0 &&
                  state.tw === 0 &&
                  state.rise === 0,
                "FIXED_TEXT_STATE",
              );
              need(same(state.tm, [1, 0, 0, 1, declaration.x, 900]), "FIXED_SOURCE_ORIGIN");
              const color = declaration.fillRGB?.[0] === 1 ? "#ffffff" : "#121212";
              need(state.fillStyle === color, "SOURCE_GLYPH_COLOR");
              const font = page.commonObjs.get(state.fontRef);
              need(typeof font.loadedName === "string", "DOCUMENT_OWN_FONT");
              sourceGlyphs.push({
                slot,
                order,
                fontRef: state.fontRef,
                loadedName: font.loadedName,
                fontChar: glyphs[0].fontChar,
                unicode: "H",
                color,
                deviceOrigin: [declaration.x, 150],
              });
            }
          }
          need(
            sourceGlyphs.length === spec.glyphs.length && stack.length === 0,
            "EXACT_SOURCE_GLYPH_COUNT",
          );
          report.sourceGlyphs = sourceGlyphs;
          if (!product) {
            const canvas = document.createElement("canvas");
            borrowed.push(canvas);
            const active = new Map(),
              getTransform = proto.getTransform;
            const keys = [
              "font",
              "direction",
              "textAlign",
              "textBaseline",
              "fontKerning",
              "fontStretch",
              "fontVariantCaps",
              "letterSpacing",
              "wordSpacing",
              "textRendering",
              "fillStyle",
              "globalAlpha",
              "globalCompositeOperation",
              "filter",
              "shadowBlur",
              "shadowOffsetX",
              "shadowOffsetY",
              "shadowColor",
            ];
            let omit = null,
              skipped = [];
            nativeFillDescriptor = Object.getOwnPropertyDescriptor(proto, "fillText");
            Object.defineProperty(proto, "fillText", {
              ...nativeFillDescriptor,
              value: function (...args) {
                const calls = active.get(this);
                if (calls) {
                  const m = Reflect.apply(getTransform, this, []),
                    index = calls.length;
                  const call = {
                    method: "fillText",
                    args: [...args],
                    ctm: [m.a, m.b, m.c, m.d, m.e, m.f],
                    state: Object.fromEntries(
                      keys.filter((key) => key in this).map((key) => [key, this[key]]),
                    ),
                  };
                  calls.push(call);
                  if (index === omit) {
                    skipped.push(index);
                    return;
                  }
                }
                return Reflect.apply(nativeFillDescriptor.value, this, args);
              },
            });
            const raster = async (index) => {
              canvas.width = 750;
              canvas.height = 1050;
              const context = canvas.getContext("2d", { willReadFrequently: true }),
                calls = [];
              active.set(context, calls);
              omit = index;
              skipped = [];
              try {
                await page.render({
                  canvas,
                  canvasContext: context,
                  viewport,
                  background: "rgb(255,255,255)",
                }).promise;
              } finally {
                active.delete(context);
              }
              return {
                rgba: new Uint8Array(context.getImageData(0, 0, 750, 1050).data),
                calls,
                skipped: [...skipped],
              };
            };
            const baseline = await raster(null);
            need(baseline.calls.length === sourceGlyphs.length, "EXACT_NATIVE_FILL_COUNT");
            const indices = sourceGlyphs.map((source) => {
              const matches = baseline.calls.flatMap((call, index) => {
                const m = call.ctm,
                  x = m[0] * call.args[1] + m[2] * call.args[2] + m[4],
                  y = m[1] * call.args[1] + m[3] * call.args[2] + m[5];
                return call.args[0] === source.fontChar && same([x, y], source.deviceOrigin)
                  ? [index]
                  : [];
              });
              need(matches.length === 1, "UNIQUE_SOURCE_NATIVE_FILL");
              const call = baseline.calls[matches[0]],
                font = /^40px\s+(?:"([^"\n]+)"|'([^'\n]+)'|([^\s,'"]+))\s*,\s*monospace$/.exec(
                  call.state.font,
                );
              need(
                font && (font[1] ?? font[2] ?? font[3]) === source.loadedName,
                "EXACT_DOCUMENT_FONT_FAMILY",
              );
              need(
                call.args.length === 3 &&
                  call.state.fillStyle === source.color &&
                  call.state.globalAlpha === 1 &&
                  call.state.globalCompositeOperation === "source-over" &&
                  call.state.filter === "none" &&
                  call.state.shadowBlur === 0 &&
                  call.state.shadowOffsetX === 0 &&
                  call.state.shadowOffsetY === 0 &&
                  document.documentElement.dir === "ltr" &&
                  ["ltr", "inherit"].includes(call.state.direction) &&
                  ["start", "left"].includes(call.state.textAlign),
                "EXACT_NATIVE_STATE",
              );
              return matches[0];
            });
            need(new Set(indices).size === indices.length, "UNIQUE_GLYPH_BINDINGS");
            const removed = await raster(indices[0]);
            need(
              same(removed.calls, baseline.calls) && same(removed.skipped, [indices[0]]),
              "EXACT_F_OMISSION_ONLY",
            );
            let differences = 0;
            for (let i = 0; i < baseline.rgba.length; i += 4)
              if ([0, 1, 2, 3].some((c) => baseline.rgba[i + c] !== removed.rgba[i + c]))
                differences++;
            report.omissionF = differences;
            report.omissionFrame = await frame(removed.rgba);
            report.nativeCalls = baseline.calls;
            const isolated = indices.map((index) => {
              const call = baseline.calls[index],
                scratch = document.createElement("canvas");
              scratch.width = 750;
              scratch.height = 1050;
              const ctx = scratch.getContext("2d", { alpha: true, willReadFrequently: true });
              try {
                for (const [key, value] of Object.entries(call.state)) ctx[key] = value;
                ctx.setTransform(...call.ctm);
                Reflect.apply(nativeFillDescriptor.value, ctx, call.args);
                const rgba = ctx.getImageData(0, 0, 750, 1050).data,
                  alpha = new Map();
                for (let pixel = 0; pixel < 750 * 1050; pixel++)
                  if (rgba[pixel * 4 + 3] > 0) alpha.set(pixel, rgba[pixel * 4 + 3]);
                need(alpha.size > 0, "ISOLATED_ALPHA_NONEMPTY");
                return alpha;
              } finally {
                scratch.width = scratch.height = 0;
              }
            });
            const shared = [...isolated[0].keys()].filter((pixel) => isolated[1].has(pixel));
            report.alpha = {
              sizes: isolated.map((alpha) => alpha.size),
              shared: shared.length,
              frontAARearOpaque: shared.filter(
                (pixel) => isolated[0].get(pixel) < 255 && isolated[1].get(pixel) === 255,
              ).length,
              rearSharedAllAA:
                shared.length > 0 && shared.every((pixel) => isolated[1].get(pixel) < 255),
            };
            const core = coreRect[1] * 750 + coreRect[0];
            report.alpha.core = [isolated[0].get(core) ?? 0, isolated[1].get(core) ?? 0];
            if (isolated.length === 3) {
              report.alpha.frontThird = [...isolated[0].keys()].filter((pixel) =>
                isolated[2].has(pixel),
              ).length;
              report.alpha.rearThird = [...isolated[1].keys()].filter((pixel) =>
                isolated[2].has(pixel),
              ).length;
            }
            report.frames.push(await frame(baseline.rgba));
            const repeated = await raster(null);
            need(
              same(repeated.calls, baseline.calls) &&
                repeated.rgba.every((value, i) => value === baseline.rgba[i]),
              "REPEATED_ORIGINAL_EXACT",
            );
          } else {
            const source = api.snapshotPdfOperators(raw, pdfjs.OPS.constructPath),
              controller = new AbortController();
            const replay = api.createPinnedPageReplay({
              signal: controller.signal,
              page,
              source,
              OPS: pdfjs.OPS,
              viewport,
            });
            let structure,
              passes = 0;
            const output = await bridge.observePage({
              signal: controller.signal,
              operators: source,
              OPS: pdfjs.OPS,
              viewport,
              supportedPaints: "fill-and-stroke",
              supportedClips: "rectangular-end-path",
              supportedGeometry: "source-paths",
              regionBudget: budget,
              resolveFont: (id) => page.commonObjs.get(id),
              render({ canvas, context, operationsFilter }) {
                const pass = passes++;
                borrowed.push(canvas);
                contexts.push(context);
                const task = replay.render({ canvas, context, operationsFilter });
                return {
                  cancel: () => task.cancel(),
                  promise: task.promise.then(async () => {
                    const bytes = new Uint8Array(context.getImageData(0, 0, 750, 1050).data);
                    report.frames[pass] = await frame(bytes);
                  }),
                };
              },
              getTextPaints: () =>
                (structure = api.collectPageStructure(
                  source,
                  { page: 1, width: 750, height: 1050, transform: viewport.transform },
                  pdfjs.OPS,
                  replay.getRecordedBBoxes(),
                  { sourceRules: true },
                )).textPaints ?? [],
            });
            pixels = output.pixels;
            need(passes === 2 && pixels.finalFrameVerified, "TWO_FINAL_NATIVE_PASSES");
            report.finalFrameVerified = pixels.finalFrameVerified;
            const before = JSON.stringify(pixels.assessments);
            report.rows = sourceGlyphs.map((source) => {
              const glyphs = output.glyphs.filter(
                (g) => g.operatorOrder === source.order && g.glyphOrdinal === 0,
              );
              need(
                glyphs.length === 1 &&
                  glyphs[0].fontRef === source.fontRef &&
                  glyphs[0].fontChar === source.fontChar &&
                  glyphs[0].unicode === "H" &&
                  glyphs[0].paints.length === 1 &&
                  glyphs[0].paints[0].kind === "fill",
                "PRODUCT_SOURCE_GLYPH_JOIN",
              );
              const rows = pixels.assessments.filter(
                (row) =>
                  row.source.operatorOrder === source.order &&
                  row.source.glyphOrdinal === 0 &&
                  row.source.callOrdinal === glyphs[0].paints[0].callOrdinal &&
                  row.source.kind === "text-fill",
              );
              need(rows.length === 1, "EXACT_ASSESSMENT_JOIN");
              const row = rows[0];
              return {
                slot: source.slot,
                paintId: row.paintId,
                source: { ...row.source },
                verified: row.verified,
                disturbedAt: row.disturbedAt,
                clipLoss: row.clipLoss,
                occludedSameColor: row.occludedSameColor,
                boundaryContact: row.boundaryContact,
                composedText: pixels.composedText(row.paintId),
                glyphGroupContribution: pixels.glyphGroupContribution(row.paintId),
              };
            });
            const markers = pixels
              .geometry()
              .filter(
                (g) =>
                  g.segments.length === 1 &&
                  same(
                    [g.segments[0].x0, g.segments[0].y0, g.segments[0].x1, g.segments[0].y1],
                    spec.target,
                  ),
              );
            report.markerCount = markers.length;
            report.budgetBeforeInspection = { ...api.getPixelRegionStats(budget) };
            report.pixelStatsBeforeInspection = { ...pixels.stats };
            if (spec.markerPresent !== false) {
              need(markers.length === 1, "ORIGINAL_MARKER");
              const cells = api.closedCells(1, structure.rules, output.layoutItems),
                target = cells?.filter((c) => same([c.x0, c.y0, c.x1, c.y1], spec.target));
              need(target?.length === 1 && target[0].items.length === 0, "ORIGINAL_EMPTY_TARGET");
              const tile = [
                target[0].x0,
                target[0].y0,
                target[0].x1 - target[0].x0,
                target[0].y1 - target[0].y0,
              ];
              pixels.assertCurrentSourceFonts();
              inspection = pixels.inspectMarker(markers[0].paintId, [tile]);
              pixels.assertCurrentSourceFonts();
              report.inspection = {
                status: inspection.status,
                reason: inspection.status === "verified" ? null : inspection.reason,
              };
            } else {
              need(markers.length === 0, "NO_MARKER_NO_INSPECTION");
              report.inspection = null;
            }
            report.budgetAfterInspection = { ...api.getPixelRegionStats(budget) };
            report.assessmentsUnchanged = before === JSON.stringify(pixels.assessments);
          }
        } finally {
          try {
            if (nativeFillDescriptor)
              Object.defineProperty(proto, "fillText", nativeFillDescriptor);
            if (bridge) {
              bridge.dispose();
              report.cleanup.retainedBytes = api.getPixelRegionStats(budget).retainedBytes;
            }
            if (inspection) {
              try {
                void inspection.status;
                report.cleanup.inspectionRevoked = false;
              } catch {
                report.cleanup.inspectionRevoked = true;
              }
            }
            if (product) {
              report.cleanup.canvasReleased =
                borrowed.length === 2 && borrowed.every((c) => c.width === 0 && c.height === 0);
              report.cleanup.contextsRestored = contexts.every((ctx) =>
                ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
                  (key) => !Object.hasOwn(ctx, key),
                ),
              );
            }
          } finally {
            if (budget) api.disposePixelRegionBudget(budget);
            for (const canvas of borrowed) canvas.width = canvas.height = 0;
            await loading?.destroy();
          }
        }
        return report;
      },
      { spec, expected: hashes[spec.kind], product, coreRect: SINGLE_FILL_CORE.deviceRect },
    );
    assert.deepEqual(denied, [], "NO_EXTERNAL_OR_WRITE_REQUESTS");
    assert.deepEqual(errors, [], "NO_PAGE_ERRORS");
    return report;
  } finally {
    await context.close();
  }
}

const rgba = (frame) => Buffer.from(frame.rgba, "base64");
function assertProduct(original, actual) {
  assert.equal(actual.frames.length, 2);
  assert.equal(actual.finalFrameVerified, true);
  const source = rgba(original.frames[0]);
  assert.equal(source.length, 750 * 1050 * 4);
  for (const frame of actual.frames) {
    assert.ok(rgba(frame).equals(source), "FULL_ORIGINAL_RGBA_EXACT");
    assert.equal(frame.sha256, original.frames[0].sha256);
  }
  assert.equal(actual.assessmentsUnchanged, true);
  assert.equal(actual.cleanup.retainedBytes, 0);
  assert.equal(actual.cleanup.canvasReleased, true);
  assert.equal(actual.cleanup.contextsRestored, true);
  for (const row of actual.rows) {
    assert.equal(row.clipLoss, 0);
    assert.equal(row.boundaryContact, false);
    assert.equal(row.composedText, false);
    assert.equal(row.glyphGroupContribution, false);
  }
}

test(
  "independent existing partial supplies front-AA/rear-opaque source control",
  { timeout: 50000 },
  async (t) => {
    const original = await readCase(singleFillFixture("partial"));
    assert.ok(original.alpha.frontAARearOpaque > 0, "FRONT_AA_REAR_OPAQUE_PIXEL_EXISTS");
    t.diagnostic("PUBLIC_PARTIAL_REAR_OPAQUE=" + JSON.stringify(original.alpha));
  },
);
for (const kind of SINGLE_FILL_NEGATIVE_CASES)
  test(`single-fill source negative: ${kind}`, { timeout: 50000 }, async (t) => {
    const spec = singleFillNegativeFixture(kind),
      original = await readCase(spec);
    if (kind === "invisible-front") {
      assert.equal(original.omissionF, 0, "INVISIBLE_F_HAS_NO_OMISSION_CONTRIBUTION");
      assert.ok(
        rgba(original.frames[0]).equals(rgba(original.omissionFrame)),
        "INVISIBLE_F_FULL_RGBA_SAME",
      );
    } else if (kind === "later-same-color-inside-core") {
      assert.deepEqual(original.alpha.core, [255, 0], "FIXED_SOURCE_CORE_F_OPAQUE_R_ABSENT");
      const edge = await readCase(singleFillFixture("edge"));
      assert.ok(
        rgba(original.frames[0]).equals(rgba(edge.frames[0])),
        "LATER_SAME_COLOR_RECT_FULL_RGBA_EQUALS_EDGE",
      );
    } else if (kind === "later-third-text") {
      assert.ok(original.alpha.frontThird > 0, "THIRD_TEXT_TOUCHES_FRONT");
      assert.equal(original.alpha.rearThird, 0, "THIRD_TEXT_DOES_NOT_TOUCH_REAR");
      assert.equal(original.alpha.rearSharedAllAA, true, "REAR_SHARED_WITH_FRONT_ALL_AA");
    }
    // Every independent source premise above finishes before TRACE imports.
    const actual = await readCase(spec, true);
    assertProduct(original, actual);
    assert.equal(actual.rows.length, spec.glyphs.length);
    if (kind === "no-marker") {
      assert.equal(actual.markerCount, 0);
      assert.deepEqual(
        actual.budgetBeforeInspection,
        {
          retainedBytes: 8001,
          peakBytes: 35681,
          queries: 0,
          visits: 0,
          accounting: "observer-working-buffers",
        },
        "FROZEN_NO_MARKER_REGION_STATS",
      );
      assert.deepEqual(
        actual.pixelStatsBeforeInspection,
        {
          readBytes: 69433120,
          peakBytes: 134217728,
          accounting: "observer-working-buffers-reserved-pool",
          regionRetainedBytes: 6480,
        },
        "FROZEN_NO_MARKER_PIXEL_STATS",
      );
      assert.equal(actual.inspection, null);
      assert.deepEqual(
        actual.budgetAfterInspection,
        actual.budgetBeforeInspection,
        "NO_MARKER_NO_QUERY_CONSUMPTION",
      );
      assert.equal(Object.hasOwn(actual.cleanup, "inspectionRevoked"), false);
    } else {
      assert.equal(actual.markerCount, 1);
      assert.deepEqual(actual.inspection, {
        status: "refuse",
        reason: "glyph-contribution-not-verified",
      });
      assert.equal(actual.cleanup.inspectionRevoked, true);
    }
    t.diagnostic(
      "PUBLIC_SINGLE_FILL_NEGATIVE=" +
        JSON.stringify({
          kind,
          sourceGlyphs: original.sourceGlyphs,
          nativeCalls: original.nativeCalls,
          omissionF: original.omissionF,
          alpha: original.alpha,
          originalRGBA: original.frames[0].sha256,
          productRGBA: actual.frames.map((f) => f.sha256),
          rows: actual.rows,
          inspection: actual.inspection,
          markerCount: actual.markerCount,
          budgetBeforeInspection: actual.budgetBeforeInspection,
          budgetAfterInspection: actual.budgetAfterInspection,
          pixelStatsBeforeInspection: actual.pixelStatsBeforeInspection,
          cleanup: actual.cleanup,
        }),
    );
  });
