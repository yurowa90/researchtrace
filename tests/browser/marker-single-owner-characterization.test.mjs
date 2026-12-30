// Public synthetic input characterization only; no TRACE modules or product verdicts.
// Native execution belongs to the coordinator. Failed premises are not skips.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const assets = "/trace-pdfjs/6.3.289/";
const pdfPrefix = "/tests/fixtures/record-extract/pdf/";
// The coordinator freezes this contract hash before the first native execution.
const contractSha256 = "e2989f11538bc89f851c1d0674afa8b84bcddabfd439e3d3090623b16b79e044";
const contractFile = "tests/fixtures/record-extract/marker-single-owner-contract.json";
const pdfjsSha256 = "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
let inputs, server, browser, cache, origin;

before(async () => {
  const raw = await readFile(resolve(root, contractFile));
  assert.equal(sha(raw), contractSha256, "FROZEN_PUBLIC_SOURCE_CONTRACT");
  const contract = JSON.parse(raw);
  assert.equal(contract.schemaVersion, 1);
  assert.equal(contract.pdfjsSha256, pdfjsSha256);
  assert.equal(contract.base.file, "synthetic-marker-observation-cell-down.pdf");
  inputs = {
    base: { file: "synthetic-marker-observation-cell-down.pdf", sha256: contract.base.sha256 },
    ...contract.variants,
  };
  assert.equal(inputs.full.file, "synthetic-marker-single-owner-full-base.pdf");
  assert.equal(inputs["glyph-only"].file, "synthetic-marker-single-owner-glyph-only.pdf");
  assert.deepEqual(
    [contract.base.pageCount, contract.base.pageNumber, contract.base.width, contract.base.height],
    [3, 2, 750, 1050],
  );
  const s = contract.source;
  assert.deepEqual(
    [
      s.fontResource,
      s.fontSize,
      s.text,
      s.showOperator,
      s.horizontalScalePercent,
      s.horizontalScaleIsExplicit,
      s.charSpacing,
      s.wordSpacing,
      s.textRise,
      s.renderingMode,
    ],
    ["F1+0", 10, "12", "(12) Tj", 42.85714, true, 0, 0, 0, 0],
  );
  assert.deepEqual(s.textMatrix, [1, 0, 0, 1, 170, 525]);
  assert.deepEqual(s.ctm, [1, 0, 0, 1, 0, 0]);
  assert.deepEqual(s.fontBBox, [0, -200, 1000, 801]);
  assert.deepEqual(s.glyphWidths, { 1: 500, 2: 500 });
  assert.deepEqual(s.fillRGB, [0.07, 0.07, 0.07]);
  assert.equal(
    s.probeStream,
    "q 1 0 0 1 0 0 cm .07 .07 .07 rg BT /F1+0 10 Tf 42.85714 Tz 0 Tc 0 Tw 0 Ts 0 Tr 1 0 0 1 170 525 Tm (12) Tj ET Q\n",
  );
  assert.deepEqual(contract.geometry.targetDevice, [180, 509.25, 390, 556.5]);
  assert.deepEqual(contract.geometry.expectedOwnerDevice, [75, 509.25, 180, 556.5]);
  assert.deepEqual(contract.geometry.existingConservativeEnvelopeDeviceXYXY, [179, 508, 391, 558]);
  assert.deepEqual(
    contract.independentSourceArithmetic.layoutDeviceXYXY,
    [170, 515, 174.285714, 525],
  );
  assert.deepEqual(Object.keys(inputs).sort(), ["base", "full", "glyph-only"]);
  assert.equal(inputs.base.file, "synthetic-marker-observation-cell-down.pdf");
  assert.equal(
    inputs.base.sha256,
    "33343b1c366714cbd1e4b1b8e829dde53d8ab5a9e76ec2374583b2069f6e87ff",
  );
  for (const input of Object.values(inputs)) {
    assert.match(input.file, /^synthetic-marker-[a-z-]+\.pdf$/);
    assert.match(input.sha256, /^[a-f0-9]{64}$/);
    assert.equal(sha(await readFile(resolve(root, pdfPrefix.slice(1), input.file))), input.sha256);
  }
  assert.equal(
    sha(await readFile(resolve(root, "public", assets.slice(1), "pdf.mjs"))),
    pdfjsSha256,
  );
  cache = await mkdtemp(resolve(tmpdir(), "p8-single-owner-native-"));
  server = await createServer({
    configFile: false,
    envDir: false,
    root,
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

test(
  "declared non-target cell containment: original bbox intrusion without glyph contact",
  { timeout: 180000 },
  async (t) => {
    const context = await browser.newContext({ serviceWorkers: "block" });
    try {
      const page = await context.newPage(),
        denied = [],
        pageErrors = [];
      const paths = new Set(Object.values(inputs).map((input) => pdfPrefix + input.file));
      page.on("pageerror", (error) => pageErrors.push(error.message));
      await context.route("**/*", (route) => {
        const request = route.request(),
          url = new URL(request.url());
        if (request.method() !== "GET" || url.origin !== new URL(origin).origin || url.search) {
          denied.push(request.method() + " " + url.origin + url.pathname);
          return route.abort();
        }
        if (url.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: '<!doctype html><html dir="ltr"><title>Public single owner prerequisite</title></html>',
          });
        if (paths.has(url.pathname) || url.pathname.startsWith(assets)) return route.continue();
        denied.push(url.pathname);
        return route.abort();
      });
      await page.goto(origin);
      const report = await page.evaluate(
        async ({ inputs, assets, pdfPrefix }) => {
          const pdfjs = await import(assets + "pdf.mjs");
          const need = (value, code) => {
            if (!value) throw Error("SINGLE_OWNER_PREMISE_" + code);
          };
          const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
          const hex = (buffer) =>
            [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
          need(pdfjs.version === "6.3.289", "PDFJS_VERSION");
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const W = 750,
            H = 1050,
            S = 42.85714 / 100;
          const target = [180, 509.25, 390, 556.5],
            envelope = [179, 508, 391, 558];
          const sourceLayout = [170, 515, 170 + 2 * 500 * 0.001 * 10 * S, 525];
          // Only these source-declared intervals are checked, not all recovered cells
          // or a stored reader owner; this is not complete B1 certification.
          const cells = [
            [75, 509.25, 180, 556.5],
            [180, 509.25, 390, 556.5],
            [390, 509.25, 480, 556.5],
          ];
          const owners = cells
            .map((c, i) =>
              sourceLayout[0] >= c[0] &&
              sourceLayout[1] >= c[1] &&
              sourceLayout[2] <= c[2] &&
              sourceLayout[3] <= c[3]
                ? i
                : -1,
            )
            .filter((i) => i >= 0);
          need(same(owners, [0]), "SOURCE_DECLARED_NON_TARGET_CELL_CONTAINMENT");
          const pixelContact = (x, y, r) =>
            x <= r[2] && x + 1 >= r[0] && y <= r[3] && y + 1 >= r[1];
          const difference = (a, b) => {
            need(a.length === W * H * 4 && b.length === a.length, "RGBA_LENGTH");
            let pixels = 0;
            for (let p = 0; p < W * H; p++)
              if ([0, 1, 2, 3].some((c) => a[p * 4 + c] !== b[p * 4 + c])) pixels++;
            return pixels;
          };
          const proto = CanvasRenderingContext2D.prototype;
          const descriptor = Object.getOwnPropertyDescriptor(proto, "fillText");
          need(typeof descriptor?.value === "function", "NATIVE_FILL_TEXT");
          let active = null,
            activeOrder = -1,
            probeOrder = -1,
            omittedGlyph = -1,
            calls = [],
            skipped = 0,
            sourceGlyphs = [],
            loadedName;
          Object.defineProperty(proto, "fillText", {
            ...descriptor,
            value: function (...args) {
              if (this !== active || activeOrder !== probeOrder)
                return Reflect.apply(descriptor.value, this, args);
              const ordinal = calls.length,
                glyph = sourceGlyphs[ordinal];
              need(
                glyph && args.length === 3 && args[0] === glyph.fontChar,
                "SOURCE_NATIVE_GLYPH_JOIN",
              );
              const m = this.getTransform();
              const matrix = [m.a, m.b, m.c, m.d, m.e, m.f];
              const expected = [S * (10 / 16), 0, 0, 10 / 16, 170, 525];
              // Fixed before native execution: Canvas may round transform coefficients.
              // Source state stays exact; full/standalone native states are also exact.
              need(
                matrix.every(
                  (value, i) =>
                    Number.isFinite(value) &&
                    Math.abs(value - expected[i]) <= (i < 4 ? 1e-7 : 1e-5),
                ) &&
                  args[1] === ordinal * 8 &&
                  args[2] === 0,
                "NATIVE_SOURCE_TRANSFORM",
              );
              need(
                this.font.includes(loadedName) && this.font.startsWith("16px "),
                "NATIVE_SOURCE_FONT",
              );
              need(
                this.globalAlpha === 1 &&
                  this.globalCompositeOperation === "source-over" &&
                  this.filter === "none" &&
                  this.textAlign === "start" &&
                  this.textBaseline === "alphabetic",
                "NATIVE_DRAW_STATE",
              );
              calls.push({
                ordinal,
                matrix,
                xy: args.slice(1),
                fontChar: args[0],
                fill: this.fillStyle,
              });
              if (ordinal === omittedGlyph) {
                skipped++;
                return;
              }
              return Reflect.apply(descriptor.value, this, args);
            },
          });
          async function render(
            kind,
            { transparent = false, omitOperator = false, omitGlyph = -1 } = {},
          ) {
            const input = inputs[kind],
              response = await fetch(pdfPrefix + input.file);
            need(response.ok, "PDF_RESPONSE");
            const bytes = await response.arrayBuffer();
            need(
              hex(await crypto.subtle.digest("SHA-256", bytes)) === input.sha256,
              "SERVED_PDF_SHA",
            );
            const loading = pdfjs.getDocument({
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
            let pdfPage,
              canvas,
              task,
              settled = false;
            try {
              const pdf = await loading.promise;
              need(pdf.numPages === 3, "PAGE_COUNT");
              pdfPage = await pdf.getPage(2);
              const viewport = pdfPage.getViewport({ scale: 1 }),
                ops = await pdfPage.getOperatorList();
              need(
                viewport.width === W &&
                  viewport.height === H &&
                  same(viewport.transform, [1, 0, 0, -1, 0, 1050]),
                "FIXED_VIEWPORT",
              );
              const O = pdfjs.OPS;
              const show = ops.fnArray
                .map((op, i) => (op === O.showText ? i : -1))
                .filter((i) => i >= 0);
              probeOrder = kind === "base" ? -1 : show.at(-1);
              sourceGlyphs = [];
              loadedName = undefined;
              if (kind !== "base") {
                need(Number.isInteger(probeOrder), "PROBE_ORDER");
                const raw = ops.argsArray[probeOrder]?.[0];
                need(
                  Array.isArray(raw) &&
                    raw.length === 2 &&
                    raw.every((g) => g && typeof g === "object" && g.width === 500) &&
                    raw.map((g) => g.unicode).join("") === "12",
                  "EXACT_TWO_SOURCE_GLYPHS",
                );
                sourceGlyphs = raw;
                if (kind === "glyph-only") need(show.length === 1, "STANDALONE_SINGLE_SHOW_TEXT");
                let state = {
                    h: 100,
                    tc: 0,
                    tw: 0,
                    rise: 0,
                    mode: 0,
                    size: 0,
                    font: null,
                    matrix: null,
                    save: -1,
                  },
                  stack = [];
                const explicit = {};
                for (let i = 0; i <= probeOrder; i++) {
                  const op = ops.fnArray[i],
                    a = ops.argsArray[i];
                  if (op === O.save) {
                    stack.push({ ...state });
                    state = { ...state, save: i };
                  } else if (op === O.restore) {
                    need(stack.length > 0, "SOURCE_RESTORE");
                    state = stack.pop();
                  } else if (op === O.transform)
                    need(same(a, [1, 0, 0, 1, 0, 0]), "SOURCE_IDENTITY_CTM");
                  else if (op === O.setHScale) {
                    state.h = a[0];
                    explicit.h = i;
                  } else if (op === O.setCharSpacing) {
                    state.tc = a[0];
                    explicit.tc = i;
                  } else if (op === O.setWordSpacing) {
                    state.tw = a[0];
                    explicit.tw = i;
                  } else if (op === O.setTextRise) {
                    state.rise = a[0];
                    explicit.rise = i;
                  } else if (op === O.setTextRenderingMode) {
                    state.mode = a[0];
                    explicit.mode = i;
                  } else if (op === O.setFont) {
                    state.font = a[0];
                    state.size = a[1];
                    explicit.font = i;
                  } else if (op === O.setTextMatrix) {
                    // Pinned worker 35687 emits [Float32Array(6)], not raw parser args.
                    need(
                      a.length === 1 && a[0] instanceof Float32Array && a[0].length === 6,
                      "RENDER_TEXT_MATRIX_SHAPE",
                    );
                    state.matrix = Array.from(a[0]);
                    explicit.matrix = i;
                  }
                }
                need(
                  state.h === 42.85714 &&
                    state.tc === 0 &&
                    state.tw === 0 &&
                    state.rise === 0 &&
                    state.mode === 0 &&
                    state.size === 10 &&
                    same(state.matrix, [1, 0, 0, 1, 170, 525]),
                  "EXPLICIT_SOURCE_STATE",
                );
                need(
                  ["h", "tc", "tw", "rise", "mode", "font", "matrix"].every(
                    (key) => explicit[key] > state.save && explicit[key] < probeOrder,
                  ),
                  "PROBE_EXPLICIT_STATE_NOT_INHERITED",
                );
                const font = pdfPage.commonObjs.get(state.font);
                need(
                  same(Array.from(font.fontMatrix), [0.001, 0, 0, 0.001, 0, 0]) &&
                    same(Array.from(font.bbox), [0, -200, 1000, 801]) &&
                    font.vertical === false,
                  "FROZEN_FONT_GEOMETRY",
                );
                loadedName = font.loadedName;
              }
              canvas = document.createElement("canvas");
              canvas.width = W;
              canvas.height = H;
              active = canvas.getContext("2d", { alpha: true, willReadFrequently: true });
              need(active, "CANVAS");
              activeOrder = -1;
              omittedGlyph = omitGlyph;
              calls = [];
              skipped = 0;
              let omittedOperators = 0;
              task = pdfPage.render({
                canvas,
                canvasContext: active,
                viewport,
                recordOperations: true,
                background: transparent ? "rgba(0,0,0,0)" : "rgb(255,255,255)",
                operationsFilter(i) {
                  activeOrder = i;
                  if (omitOperator && i === probeOrder) {
                    omittedOperators++;
                    return false;
                  }
                  return true;
                },
              });
              await task.promise;
              settled = true;
              const rgba = new Uint8Array(active.getImageData(0, 0, W, H).data);
              need(
                calls.length === (kind === "base" || omitOperator ? 0 : 2),
                "EXACT_NATIVE_TWO_CALLS",
              );
              need(
                skipped === (omitGlyph < 0 ? 0 : 1) && omittedOperators === (omitOperator ? 1 : 0),
                "EXACT_OMISSION",
              );
              let bbox = null;
              if (kind !== "base" && !omitOperator) {
                const boxes = pdfPage.recordedBBoxes;
                need(boxes && !boxes.isEmpty(probeOrder), "ORIGINAL_RECORDED_BBOX");
                bbox = [
                  boxes.minX(probeOrder),
                  boxes.minY(probeOrder),
                  boxes.maxX(probeOrder),
                  boxes.maxY(probeOrder),
                ];
                need(
                  bbox.every(Number.isFinite) && bbox[0] < bbox[2] && bbox[1] < bbox[3],
                  "FINITE_BBOX",
                );
              }
              return { rgba, bbox, calls, probeOrder, omittedOperators, skipped };
            } finally {
              active = null;
              try {
                if (task && !settled) {
                  task.cancel();
                  await task.promise.catch(() => {});
                }
              } finally {
                if (canvas) {
                  canvas.width = 0;
                  canvas.height = 0;
                }
                try {
                  pdfPage?.cleanup();
                } finally {
                  await loading.destroy();
                }
              }
            }
          }
          try {
            const full = await render("full"),
              repeat = await render("full"),
              base = await render("base"),
              omitted = await render("full", { omitOperator: true }),
              glyph = await render("glyph-only", { transparent: true }),
              first = await render("glyph-only", { transparent: true, omitGlyph: 0 }),
              second = await render("glyph-only", { transparent: true, omitGlyph: 1 }),
              glyphWhite = await render("glyph-only");
            need(
              difference(full.rgba, repeat.rgba) === 0 && same(full.bbox, repeat.bbox),
              "REPEAT_FULL_RGBA_BBOX",
            );
            need(difference(omitted.rgba, base.rgba) === 0, "EXACT_PROBE_OMISSION_RESTORES_BASE");
            need(
              same(full.calls, glyph.calls) && same(full.calls, glyphWhite.calls),
              "FULL_STANDALONE_NATIVE_CALL_STATE",
            );
            const contributions = [
              difference(glyph.rgba, first.rgba),
              difference(glyph.rgba, second.rgba),
            ];
            need(
              contributions.every((n) => n > 0),
              "EACH_GLYPH_POSITIVE_CONTRIBUTION",
            );
            let alpha = 0,
              targetContact = 0,
              envelopeContact = 0,
              fullChanged = 0;
            for (let p = 0; p < W * H; p++) {
              const at = p * 4,
                hasAlpha = glyph.rgba[at + 3] > 0;
              if (hasAlpha) {
                alpha++;
                const x = p % W,
                  y = Math.floor(p / W);
                if (pixelContact(x, y, target)) targetContact++;
                if (pixelContact(x, y, envelope)) envelopeContact++;
                need(
                  [0, 1, 2, 3].every((c) => base.rgba[at + c] === 255),
                  "PROBE_BASE_WHITE_NO_OCCLUSION",
                );
                need(
                  [0, 1, 2, 3].every((c) => full.rgba[at + c] === glyphWhite.rgba[at + c]),
                  "FULL_STANDALONE_EXACT_PIXEL",
                );
              } else
                need(
                  [0, 1, 2, 3].every((c) => full.rgba[at + c] === base.rgba[at + c]),
                  "NO_OUTSIDE_PROBE_CHANGE",
                );
              if ([0, 1, 2, 3].some((c) => full.rgba[at + c] !== base.rgba[at + c])) fullChanged++;
            }
            need(
              alpha > 0 && fullChanged > 0 && targetContact === 0 && envelopeContact === 0,
              "NONVACUOUS_CLOSED_BOUNDARY_SEPARATION",
            );
            const [l, t, r, b] = full.bbox;
            need(
              l >= 0 && t >= 0 && r <= 1 && b <= 1 && !(l === 0 && t === 0 && r === 1 && b === 1),
              "NON_PAGE_BBOX",
            );
            need(
              l * W < target[2] && r * W > target[0] && t * H < target[3] && b * H > target[1],
              "RECORDED_BBOX_POSITIVE_TARGET_INTRUSION",
            );
            return {
              sourceLayout,
              sourceDeclaredOwner: owners[0],
              bbox: full.bbox,
              alpha,
              contributions,
              fullChanged,
              targetContact,
              envelopeContact,
              repeatEqual: true,
              omissionRestoresBase: true,
              renders: 8,
            };
          } finally {
            Object.defineProperty(proto, "fillText", descriptor);
          }
        },
        { inputs, assets, pdfPrefix },
      );
      assert.deepEqual(denied, [], "NO_EXTERNAL_WRITE_QUERY_OR_TRACE_REQUESTS");
      assert.deepEqual(pageErrors, [], "NO_PAGE_ERRORS");
      assert.equal(report.renders, 8);
      assert.equal(report.sourceDeclaredOwner, 0);
      assert.equal(report.targetContact, 0);
      assert.equal(report.envelopeContact, 0);
      assert.ok(report.contributions.every((n) => n > 0));
      t.diagnostic("PUBLIC_SINGLE_OWNER_CHARACTERIZATION=" + JSON.stringify(report));
      // This does not prove private bridge proof coverage or stored expectedOwners,
      // and deliberately has no TRACE acceptance assertion.
    } finally {
      await context.close();
    }
  },
);
