// Public synthetic native rendering only. CDP observes the unchanged parser;
// execution belongs to the coordinator's permitted local browser environment.
import assert from "node:assert/strict";
import * as diagnosticApi from "../../scripts/p8-parser-breakpoint-diagnostic.mjs";
import * as markerDiagnostic from "../../scripts/p8-parser-breakpoint-diagnostic.mjs";
import { createHash } from "node:crypto";
import { before, after, test } from "node:test";
import { readFile, realpath, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import {
  attachParserDiagnostic,
  PARSER_SHA256,
  OBSERVED_SHA256,
} from "../../scripts/p8-parser-breakpoint-diagnostic.mjs";
import {
  EXPECTED_GRADES,
  EXPECTED_RAW,
  protectedPixelFixture,
} from "../fixtures/record-extract/protected-pixel-corpus.mjs";
import { markerObservationFilename } from "../fixtures/record-extract/marker-observation-corpus.mjs";
import {
  pretestFilename,
  PRETEST_GEOMETRY,
} from "../fixtures/record-extract/marker-hazard-pretest-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const parserPath = "/lib/trace/record-extract/neis-parser.ts";
const source = await readFile(resolve(root, parserPath.slice(1)), "utf8");
const observedSource = await readFile(
  resolve(root, "lib/trace/record-extract/observed-read.ts"),
  "utf8",
);
const bridgeSource = await readFile(
  resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"),
  "utf8",
);
const rectClipSource = await readFile(
  resolve(root, "lib/trace/record-extract/rect-clip-observer.ts"),
  "utf8",
);
const pdfStructureSource = await readFile(
  resolve(root, "lib/trace/record-extract/pdf-structure.ts"),
  "utf8",
);
let server, browser, cache, origin, dependencyPrefix;

before(async () => {
  assert.equal(
    createHash("sha256")
      .update(await readFile(resolve(root, "public/trace-pdfjs/6.3.289/pdf.mjs")))
      .digest("hex"),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
    "independent renderer's minimum-width contract must remain pinned",
  );
  // Freeze the actual public PDF artifacts, including the independent base.
  assert.equal(
    createHash("sha256")
      .update(
        await readFile(
          resolve(root, "tests/fixtures/record-extract/pdf/synthetic-protected-pixel-base.pdf"),
        ),
      )
      .digest("hex"),
    "a14050a81de63e4844c5c611fdcc453d50ac544f98d4ed86254a52b6350509ab",
  );
  assert.equal(
    createHash("sha256")
      .update(
        await readFile(
          resolve(
            root,
            "tests/fixtures/record-extract/pdf/synthetic-marker-observation-cell-down.pdf",
          ),
        ),
      )
      .digest("hex"),
    "33343b1c366714cbd1e4b1b8e829dde53d8ab5a9e76ec2374583b2069f6e87ff",
  );
  assert.equal(
    createHash("sha256")
      .update(
        await readFile(
          resolve(
            root,
            "tests/fixtures/record-extract/pdf/synthetic-marker-pretest-remote-diagonal.pdf",
          ),
        ),
      )
      .digest("hex"),
    "0a3909f4201c11f5d519349fdff588e4623e82648e36afabd858d7da0f139d0e",
  );
  assert.equal(
    createHash("sha256")
      .update(
        await readFile(
          resolve(
            root,
            "tests/fixtures/record-extract/pdf/synthetic-marker-pretest-union-vertical.pdf",
          ),
        ),
      )
      .digest("hex"),
    "1a04bae333fba001499e6f02062fbb098d9cf342e8c01eacc2726fbd899a0bec",
  );
  dependencyPrefix = "/@fs" + (await realpath(resolve(root, "node_modules"))) + "/";
  cache = await mkdtemp(resolve(tmpdir(), "p8-marker-characterization-"));
  server = await createServer({
    configFile: false,
    envDir: false,
    root,
    cacheDir: cache,
    plugins: [
      {
        name: "public-only-marker-registry-capture",
        enforce: "pre",
        transform(code, id) {
          if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/observed-read.ts"))
            return;
          assert.equal(createHash("sha256").update(code).digest("hex"), OBSERVED_SHA256);
          const anchor = "      assertObservedPageSet(finalPages);";
          assert.equal(code.split(anchor).length, 2);
          const inspect =
            "            const inspection = output.pixels.inspectMarker(row.paintId, tiles);";
          assert.equal(code.split(inspect).length, 2);
          // Capture only owned page references. No query/predicate runs before parse.
          return {
            code: code
              .replace(anchor, anchor + "\n      globalThis.__TRACE_MARKER_PAGES__?.(finalPages);")
              .replace(
                inspect,
                inspect +
                  "\n            globalThis.__TRACE_MARKER_INSPECTION__?.(row.paintId, tiles, inspection);",
              ),
            map: null,
          };
        },
      },
    ],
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

async function readNative(observed, kind = "cell-down", markerDetails = false, causeOptions = {}) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  let diagnostic;
  try {
    const page = await context.newPage();
    const denied = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.origin !== new URL(origin).origin || request.method() !== "GET") {
        denied.push(url.origin + url.pathname);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public native parser breakpoint parity</title>",
        });
      const allowed = [
        "/lib/trace/record-extract/",
        "/lib/trace/review-model",
        "/trace-pdfjs/6.3.289/",
        "/tests/fixtures/record-extract/pdf/",
        "/node_modules/",
        "/@vite/",
        "/@id/",
      ];
      if (
        url.pathname.startsWith(dependencyPrefix) ||
        allowed.some((p) => url.pathname.startsWith(p))
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    // Attach before the import that loads neis-parser, then bind breakpoints to
    // the exact HTTP module response, rather than a separately transpiled copy.
    if (observed)
      diagnostic = await attachParserDiagnostic(page, {
        source,
        expectedSha256: PARSER_SHA256,
        maxEvents: 2000,
        conditionDetails: true,
        observedSource,
        markerDetails,
        bridgeSource,
        rectClipSource,
        markerCauseDetails: causeOptions.enabled ?? false,
        markerGlyphDetails: causeOptions.glyph ?? false,
        markerGlyphRelations: causeOptions.relations ?? false,
        sparseSource: causeOptions.relations
          ? await readFile(
              resolve(root, "lib/trace/record-extract/sparse-pixel-provenance.ts"),
              "utf8",
            )
          : undefined,
        pdfStructureSource,
      });
    await page.evaluate(async () => {
      const prototypes = [
        CanvasRenderingContext2D.prototype,
        HTMLCanvasElement.prototype,
        Path2D.prototype,
      ];
      const before = prototypes.map((p) => Object.getOwnPropertyDescriptors(p));
      await import("/lib/trace/record-extract/observed-read.ts");
      prototypes.forEach((p, i) => {
        const after = Object.getOwnPropertyDescriptors(p),
          prior = before[i];
        const keys = Reflect.ownKeys(prior),
          next = Reflect.ownKeys(after);
        if (
          keys.length !== next.length ||
          keys.some(
            (k) =>
              !Object.hasOwn(after, k) ||
              ["value", "get", "set", "writable", "enumerable", "configurable"].some(
                (field) => prior[k][field] !== after[k][field],
              ),
          )
        )
          throw Error("ORACLE_RENDERER_PROTOTYPE_CHANGED_ON_IMPORT");
      });
    });
    if (diagnostic) {
      const response = await fetch(new URL(parserPath, origin));
      assert.equal(response.ok, true, "EXACT_SERVED_PARSER_REQUIRED");
      await diagnostic.start({
        expectedCompiled: await response.text(),
        expectedObserved: await (
          await fetch(new URL("/lib/trace/record-extract/observed-read.ts", origin))
        ).text(),
        ...(causeOptions.enabled
          ? {
              expectedBridge: await (
                await fetch(new URL("/lib/trace/record-extract/two-pass-pixel-bridge.ts", origin))
              ).text(),
            }
          : {}),
      });
    }
    const value = await page.evaluate(
      async ({ name, parseContext, kind, rgbaOnlyReference }) => {
        const { createObservedRecordReader, requireObservedInk } =
          await import("/lib/trace/record-extract/observed-read.ts");
        const assets = "/trace-pdfjs/6.3.289/";
        const pdfjs = await import(assets + "pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const response = await fetch("/tests/fixtures/record-extract/pdf/" + name);
        if (!response.ok) throw new Error("PUBLIC_NATIVE_FIXTURE_REQUIRED");
        const bytes = await response.arrayBuffer();
        const hex = (buffer) =>
          [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
        parseContext.sha256 = hex(await crypto.subtle.digest("SHA-256", bytes));
        const options = (data) => ({
          data: new Uint8Array(data),
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          standardFontDataUrl: assets + "standard_fonts/",
          wasmUrl: assets + "wasm/",
          iccUrl: assets + "iccs/",
        });
        // Explicit raw-PDF.js RGBA reference for the fixed covered fixture.
        // The older straight-stroke geometry oracle remains unchanged for its cases.
        if (
          rgbaOnlyReference &&
          (name !== "synthetic-mode2-marker-consumer-covered.pdf" ||
            parseContext.sha256 !==
              "5ea1d6f57aca4ad73a5502b17cc6dff1d370c683c83cc0ba08fa720239c20371")
        )
          throw Error("PUBLIC_RGBA_REFERENCE_PREMISE");
        const independent = await renderSourceOracle(bytes.slice(0), !rgbaOnlyReference);
        let remoteDiff;
        if (kind === "remote-diagonal") {
          const base = await (
            await fetch("/tests/fixtures/record-extract/pdf/synthetic-protected-pixel-base.pdf")
          ).arrayBuffer();
          const baseline = await renderSourceOracle(base);
          const actual = independent.target,
            original = baseline.target;
          if (
            actual.width !== original.width ||
            actual.height !== original.height ||
            independent.diagonals.length !== 1
          )
            throw Error("ORACLE_PREMISE");
          const { bbox } = independent.diagonals[0],
            pad = 2;
          remoteDiff = {
            changedInside: 0,
            changedOutside: 0,
            changedInText: 0,
            priorInkInEnvelope: 0,
            unchangedOtherPages: independent.frames
              .filter((f) => f.page !== 2)
              .every(
                (f) =>
                  JSON.stringify(f) ===
                  JSON.stringify(baseline.frames.find((b) => b.page === f.page)),
              ),
          };
          for (let y = 0; y < actual.height; y++)
            for (let x = 0; x < actual.width; x++) {
              const at = (y * actual.width + x) * 4;
              const inside =
                x >= bbox[0] * actual.width - pad &&
                x <= bbox[2] * actual.width + pad &&
                y >= bbox[1] * actual.height - pad &&
                y <= bbox[3] * actual.height + pad;
              if (inside && ![0, 1, 2, 3].every((c) => original.rgba[at + c] === 255))
                remoteDiff.priorInkInEnvelope++;
              if ([0, 1, 2, 3].every((c) => actual.rgba[at + c] === original.rgba[at + c]))
                continue;
              remoteDiff[inside ? "changedInside" : "changedOutside"]++;
              if (
                independent.textBoxes.some(
                  (b) =>
                    x >= b[0] * actual.width &&
                    x <= b[2] * actual.width &&
                    y >= b[1] * actual.height &&
                    y <= b[3] * actual.height,
                )
              )
                remoteDiff.changedInText++;
            }
        }
        independent.target = undefined;
        const reader = createObservedRecordReader(document, pdfjs);
        let registeredPages;
        const inspections = [];
        globalThis.__TRACE_MARKER_INSPECTION__ = (paintId, tiles, inspection) => {
          // Retain references only: no extra getters or predicates during parsing.
          inspections.push({ paintId, tiles, inspection });
        };
        globalThis.__TRACE_MARKER_PAGES__ = (pages) => {
          if (registeredPages) throw Error("DUPLICATE_PAGE_CAPTURE");
          registeredPages = pages;
        };
        async function renderSourceOracle(data, sourceGeometry = true) {
          const load = pdfjs.getDocument(options(data));
          const pdf = await load.promise;
          const report = {
            frames: [],
            diagonals: [],
            rules: [],
            textBoxes: [],
            target: null,
            sourceGeometry,
          };
          try {
            for (let number = 1; number <= pdf.numPages; number++) {
              const page = await pdf.getPage(number),
                viewport = page.getViewport({ scale: 1 });
              if (number === 2 && sourceGeometry) {
                const ops = await page.getOperatorList(),
                  stack = [];
                let ctm = [1, 0, 0, 1, 0, 0],
                  width = 1,
                  cap = 0;
                for (let order = 0; order < ops.fnArray.length; order++) {
                  const op = ops.fnArray[order],
                    args = ops.argsArray[order];
                  if (op === pdfjs.OPS.save) stack.push({ ctm: [...ctm], width, cap });
                  else if (op === pdfjs.OPS.restore) {
                    const old = stack.pop();
                    if (!old) throw Error("ORACLE_STACK");
                    ({ ctm, width, cap } = old);
                  } else if (op === pdfjs.OPS.transform) ctm = pdfjs.Util.transform(ctm, args);
                  else if (op === pdfjs.OPS.setLineWidth) width = args[0];
                  else if (op === pdfjs.OPS.setLineCap) cap = args[0];
                  else if ([pdfjs.OPS.paintFormXObjectBegin, pdfjs.OPS.beginGroup].includes(op))
                    throw Error("ORACLE_UNSUPPORTED_TRANSFORM");
                  else if (op === pdfjs.OPS.constructPath) {
                    // ReportLab emits an empty endPath before beginning a new path.
                    // It paints nothing; accept only this exact empty operator shape.
                    if (
                      args.length === 3 &&
                      args[0] === pdfjs.OPS.endPath &&
                      Array.isArray(args[1]) &&
                      args[1].length === 1 &&
                      args[1][0] === null &&
                      args[2] === null
                    )
                      continue;
                    if (args[0] !== pdfjs.OPS.stroke || args[1]?.length !== 1)
                      throw Error("ORACLE_PATH_SHAPE");
                    const path = args[1][0];
                    if (!path || path.length !== 6 || path[0] !== 0 || path[3] !== 1)
                      throw Error("ORACLE_PATH_SHAPE");
                    const m = pdfjs.Util.transform(viewport.transform, ctm);
                    const p = [path[1], path[2]],
                      q = [path[4], path[5]];
                    // PDF.js 6 mutates the supplied point and returns undefined.
                    pdfjs.Util.applyTransform(p, m);
                    pdfjs.Util.applyTransform(q, m);
                    const row = {
                      order,
                      p: [p[0] / viewport.width, p[1] / viewport.height],
                      q: [q[0] / viewport.width, q[1] / viewport.height],
                      width,
                      cap,
                      sourceTransform: m,
                    };
                    row.bbox = [
                      Math.min(row.p[0], row.q[0]),
                      Math.min(row.p[1], row.q[1]),
                      Math.max(row.p[0], row.q[0]),
                      Math.max(row.p[1], row.q[1]),
                    ];
                    (p[0] !== q[0] && p[1] !== q[1] ? report.diagonals : report.rules).push(row);
                  }
                }
                if (stack.length) throw Error("ORACLE_STACK");
                const text = await page.getTextContent({ disableNormalization: true });
                for (const item of text.items)
                  if ("str" in item && item.str.trim()) {
                    const t = pdfjs.Util.transform(viewport.transform, item.transform);
                    report.textBoxes.push([
                      t[4] / viewport.width,
                      (t[5] - item.height) / viewport.height,
                      (t[4] + item.width) / viewport.width,
                      t[5] / viewport.height,
                    ]);
                  }
              }
              const canvas = document.createElement("canvas");
              canvas.width = Math.ceil(viewport.width);
              canvas.height = Math.ceil(viewport.height);
              const ctx = canvas.getContext("2d");
              try {
                await page.render({
                  canvas,
                  canvasContext: ctx,
                  viewport,
                  background: "rgb(255,255,255)",
                }).promise;
                const rgba = new Uint8Array(
                  ctx.getImageData(0, 0, canvas.width, canvas.height).data,
                );
                report.frames.push({
                  page: number,
                  width: canvas.width,
                  height: canvas.height,
                  sha256: hex(await crypto.subtle.digest("SHA-256", rgba)),
                });
                if (number === 2)
                  report.target = { width: canvas.width, height: canvas.height, rgba };
              } finally {
                canvas.width = 0;
                canvas.height = 0;
                page.cleanup();
              }
            }
            return report;
          } finally {
            await load.destroy();
          }
        }
        let loading;
        const captures = [],
          canvases = [],
          contexts = [];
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
          const getPage = pdf.getPage.bind(pdf),
            wrapped = new WeakSet();
          pdf.getPage = async (number) => {
            const current = await getPage(number);
            if (!wrapped.has(current)) {
              wrapped.add(current);
              const render = current.render.bind(current);
              current.render = (options) => {
                const canvas = options.canvas;
                const ctx = options.canvasContext ?? canvas.getContext("2d");
                canvases.push(canvas);
                contexts.push(ctx);
                const task = render(options);
                // This handler is registered before the caller receives the
                // original task. Copy pixels synchronously at its completion,
                // before reader cleanup; hashing may finish asynchronously.
                const capture = task.promise.then(() => {
                  const width = canvas.width,
                    height = canvas.height;
                  if (!width || !height || !ctx) throw new Error("NATIVE_FRAME_MISSING");
                  const rgba = new Uint8Array(ctx.getImageData(0, 0, width, height).data);
                  return crypto.subtle
                    .digest("SHA-256", rgba)
                    .then((digest) => ({ page: number, width, height, sha256: hex(digest) }));
                });
                // Observe rejection immediately; Promise.all below still fails.
                capture.catch(() => {});
                captures.push(capture);
                return task;
              };
            }
            return current;
          };
          const result = await reader.read(
            pdf,
            { ...parseContext, layoutVersion: "TRACE-auto-2" },
            new AbortController().signal,
          );
          const frames = await Promise.all(captures);
          if (!registeredPages) throw Error("REGISTRY_CAPTURE_MISSING");
          // Snapshot the counters already exposed by the reader before post-read queries.
          const readerStats = registeredPages.map((p) => ({
            page: p.page,
            ...requireObservedInk(p).pixels.stats,
          }));
          const hazards = [];
          const after = [];
          for (const page of registeredPages) {
            const ink = requireObservedInk(page);
            if (!ink) throw Error("REGISTRY_CAPABILITY_MISSING");
            for (const hazard of page.structure.hazards) {
              const row = {
                page: page.page,
                reason: hazard.reason,
                order: hazard.order,
                bbox: [...hazard.bbox],
                originalUnsupported: ink.hasUnsupportedSourceHazard(hazard),
              };
              if (hazard.reason === "diagonal_stroke") {
                row.geometry = ink.pixels
                  .geometry()
                  .filter((g) => g.operatorOrder === hazard.order);
                row.copyUnsupported = ink.hasUnsupportedSourceHazard({
                  ...hazard,
                  bbox: [...hazard.bbox],
                });
              }
              hazards.push(row);
              after.push(() => {
                try {
                  ink.hasUnsupportedSourceHazard(hazard);
                  row.revoked = false;
                } catch {
                  row.revoked = true;
                }
              });
            }
          }
          const inspectionRows = inspections.map(({ paintId, tiles, inspection }) => ({
            paintId,
            tiles: tiles.map((t) => [...t]),
            status: inspection.status,
            ...(inspection.status === "verified"
              ? {
                  markerPaintIds: [...inspection.markerPaintIds],
                  boundaryPaintIds: [...inspection.boundaryPaintIds],
                }
              : {}),
          }));
          const secondPage = registeredPages.find((p) => p.page === 2);
          const secondInk = requireObservedInk(secondPage);
          const relatedIds = new Set(
            inspectionRows.flatMap((i) => [i.paintId, ...(i.boundaryPaintIds ?? [])]),
          );
          const support = secondInk.pixels
            .assessments()
            .filter((a) => relatedIds.has(a.paintId))
            .map((a) => ({
              paintId: a.paintId,
              kind: a.source.kind,
              clipLoss: a.clipLoss,
              boundaryContact: a.boundaryContact,
            }));
          const effects = secondInk.pixels
            .paintEffects()
            .filter((a) => relatedIds.has(a.paintId))
            .map((a) => ({
              paintId: a.paintId,
              intersectsTextSupport: a.intersectsTextSupport,
            }));
          await reader.destroy();
          after.forEach((f) => f());
          return {
            result,
            frames,
            readerStats,
            independent,
            remoteDiff,
            hazards,
            inspections: inspectionRows,
            support,
            effects,
            released: canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0),
            restored: contexts.every((ctx) =>
              ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
                (key) => !Object.hasOwn(ctx, key),
              ),
            ),
          };
        } finally {
          try {
            await reader.destroy();
          } finally {
            delete globalThis.__TRACE_MARKER_PAGES__;
            delete globalThis.__TRACE_MARKER_INSPECTION__;
            await loading?.destroy();
          }
        }
      },
      {
        name:
          causeOptions.filename ??
          (kind === "cell-down" ? markerObservationFilename(kind) : pretestFilename(kind)),
        kind,
        rgbaOnlyReference: causeOptions.rgbaOnlyReference === true,
        parseContext: { ...protectedPixelFixture().context, extractorVersion: "TRACE-extract-2" },
      },
    );
    await diagnostic?.stop();
    assert.deepEqual(denied, [], "ONLY_LOCAL_ALLOWLISTED_REQUESTS");
    assert.deepEqual(errors, []);
    return { ...value, report: diagnostic?.report() };
  } finally {
    try {
      await diagnostic?.stop();
    } finally {
      await context.close();
    }
  }
}

function assertOracle(value) {
  assert.equal(value.independent.diagonals.length, 1, "one independently decoded source diagonal");
  assert.equal(value.hazards.length, 1, "no unobserved companion hazard");
  const hazard = value.hazards[0],
    oracle = value.independent.diagonals[0];
  assert.equal(hazard.page, 2);
  assert.equal(hazard.order, oracle.order);
  assert.equal(hazard.reason, "diagonal_stroke");
  assert.deepEqual(hazard.bbox, [0, 0, 1, 1]);
  assert.equal(hazard.copyUnsupported, true);
  assert.equal(hazard.revoked, true);
  assert.deepEqual(
    value.frames.map((f) => f.page),
    [1, 1, 2, 2, 3, 3],
  );
  for (const frame of value.frames)
    assert.deepEqual(
      frame,
      value.independent.frames.find((f) => f.page === frame.page),
      "two actual reader renders equal independent document RGBA",
    );
  assert.equal(value.released, true);
  assert.equal(value.restored, true);
  if (value.report) {
    // ready is set only after each actual breakpoint is within the AST node
    // of the exact served script; no sourcemap coordinates are used.
    assert.equal(value.report.ready, true);
    assert.match(value.report.compiledSha256, /^[a-f0-9]{64}$/);
    assert.match(value.report.observedCompiledSha256, /^[a-f0-9]{64}$/);
    assert.equal(value.report.valid, true, JSON.stringify(value.report));
    assert.equal(value.report.stopped, true);
    assert.deepEqual(value.report.errors, []);
  }
  return { hazard, oracle };
}

// Independent interval coverage: a longer overlapping border is counted too.
// No product cell constructor or native registration result supplies this oracle.
function assertExclusiveRectangle(rules, [l, t, r, b]) {
  for (const { p, q } of rules) {
    if (p[1] === q[1])
      assert.equal(
        p[1] > t && p[1] < b && Math.max(p[0], q[0]) > l && Math.min(p[0], q[0]) < r,
        false,
        "no additional horizontal division inside the declared cell",
      );
    else if (p[0] === q[0])
      assert.equal(
        p[0] > l && p[0] < r && Math.max(p[1], q[1]) > t && Math.min(p[1], q[1]) < b,
        false,
        "no additional vertical division inside the declared cell",
      );
    else assert.fail("non-axis source rule");
  }
  for (const [axis, fixed, start, end] of [
    [0, t, l, r],
    [0, b, l, r],
    [1, l, t, b],
    [1, r, t, b],
  ]) {
    const intervals = rules
      .filter(({ p, q }) => p[1 - axis] === fixed && q[1 - axis] === fixed)
      .map(({ p, q }) => [
        Math.max(start, Math.min(p[axis], q[axis])),
        Math.min(end, Math.max(p[axis], q[axis])),
      ])
      .filter(([a, z]) => a < z);
    const cuts = [...new Set([start, end, ...intervals.flat()])].sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++)
      assert.equal(
        intervals.filter(([a, z]) => a <= cuts[i - 1] && z >= cuts[i]).length,
        1,
        "every declared boundary interval has exactly one source stroke",
      );
  }
}

test("independent rectangle oracle rejects longer duplicate borders and internal divisions", () => {
  const expected = PRETEST_GEOMETRY["union-vertical"];
  const rules = expected.borderSegments.map(([x0, y0, x1, y1]) => ({ p: [x0, y0], q: [x1, y1] }));
  for (const tile of expected.tiles) assertExclusiveRectangle(rules, tile);
  assert.throws(
    () =>
      assertExclusiveRectangle([...rules, { p: [0.5, 0.485], q: [0.7, 0.485] }], expected.tiles[0]),
    /exactly one source stroke/,
  );
  assert.throws(
    () =>
      assertExclusiveRectangle([...rules, { p: [0.52, 0.5], q: [0.64, 0.5] }], expected.tiles[0]),
    /horizontal division/,
  );
  assert.throws(
    () =>
      assertExclusiveRectangle([...rules, { p: [0.6, 0.485], q: [0.6, 0.53] }], expected.tiles[0]),
    /vertical division/,
  );
  assert.throws(
    () =>
      assertExclusiveRectangle(
        rules.filter((_, i) => i !== 4),
        expected.tiles[0],
      ),
    /exactly one source stroke/,
  );
});

test("F1 supported marker: original registration with CDP preserves complete native and parser result", async () => {
  const before = await readNative(false),
    on = await readNative(true),
    after = await readNative(false);
  for (const v of [before, on, after]) {
    const { hazard } = assertOracle(v);
    assert.equal(hazard.originalUnsupported, false);
    assert.equal(v.result.issues.length, 0);
    assert.equal(v.result.identity, "matched");
    assert.deepEqual(
      v.result.data.grades.map((r) => [
        r.grade,
        r.semester,
        r.subject,
        r.credits,
        r.achievement,
        r.rank,
        r.rawScore,
        r.subjectMean,
      ]),
      EXPECTED_GRADES,
    );
    assert.deepEqual(
      v.result.data.grades.map((r) => r.rawValues),
      EXPECTED_RAW,
    );
  }
  assert.deepEqual(before.result, on.result);
  assert.deepEqual(after.result, on.result);
  assert.deepEqual(before.frames, on.frames);
  assert.deepEqual(after.frames, on.frames);
  assert.deepEqual(on.report.anchorSites, []);
});

test("F2 remote diagonal: independent geometry and render preserve text but current reader refuses", async () => {
  const value = await readNative(true, "remote-diagonal"),
    { hazard, oracle } = assertOracle(value);
  assert.equal(hazard.originalUnsupported, true);
  assert.ok(value.result.issues.some((i) => i.severity === "blocking"));
  assert.ok(value.remoteDiff.changedInside > 0);
  assert.equal(value.remoteDiff.changedOutside, 0);
  assert.equal(value.remoteDiff.changedInText, 0);
  assert.equal(
    value.remoteDiff.priorInkInEnvelope,
    0,
    "no prior native ink in the remote envelope",
  );
  assert.equal(value.remoteDiff.unchangedOtherPages, true);
  assert.deepEqual(oracle.p, PRETEST_GEOMETRY["remote-diagonal"].p);
  assert.deepEqual(oracle.q, PRETEST_GEOMETRY["remote-diagonal"].q);
  assert.equal(oracle.width, PRETEST_GEOMETRY["remote-diagonal"].width);
  assert.equal(oracle.cap, PRETEST_GEOMETRY["remote-diagonal"].cap);
  const b = oracle.bbox,
    padX = 2 / 750,
    padY = 2 / 1050;
  const intersects = (r) =>
    b[0] - padX < r[2] && b[2] + padX > r[0] && b[1] - padY < r[3] && b[3] + padY > r[1];
  assert.equal(value.independent.textBoxes.some(intersects), false);
  assert.equal(
    value.independent.rules.some((r) => intersects(r.bbox)),
    false,
  );
  assert.ok(b[0] > padX && b[1] > padY && b[2] < 1 - padX && b[3] < 1 - padY);
  // Unsupported hazard + a blocking issue do not identify that issue's cause.
  // Zero anchor hits must never be interpreted as this PDF's acceptance.
});

test("F3 vertical two-cell marker: current supported registration branch", async () => {
  const value = await readNative(true, "union-vertical"),
    { hazard, oracle } = assertOracle(value);
  const expected = PRETEST_GEOMETRY["union-vertical"];
  assert.deepEqual(oracle.p, expected.p);
  assert.deepEqual(oracle.q, expected.q);
  assert.equal(oracle.width, expected.width);
  assert.equal(oracle.cap, expected.cap);
  const sameSegment = (a, b) =>
    a.every((n, i) => n === b[i]) || [a[2], a[3], a[0], a[1]].every((n, i) => n === b[i]);
  for (const edge of expected.borderSegments)
    assert.equal(
      value.independent.rules.filter((r) => sameSegment([...r.p, ...r.q], edge)).length,
      1,
      "independent source boundary appears once",
    );
  for (const box of [...expected.tiles, expected.neighbouringTile])
    assertExclusiveRectangle(value.independent.rules, box);
  for (const box of expected.tiles)
    assert.equal(
      value.independent.textBoxes.some(
        (t) => t[0] < box[2] && t[2] > box[0] && t[1] < box[3] && t[3] > box[1],
      ),
      false,
      "both source tiles have no text crossing",
    );
  assert.equal(hazard.geometry.length, 1);
  const geo = hazard.geometry[0];
  assert.equal(geo.segments.length, 1);
  const seg = geo.segments[0];
  assert.deepEqual([seg.x0, seg.y0, seg.x1, seg.y1], [...oracle.p, ...oracle.q]);
  assert.deepEqual(geo.pen.sourceTransform, oracle.sourceTransform);
  assert.deepEqual(geo.pen.nativeTransform, oracle.sourceTransform);
  assert.equal(geo.pen.sourceLineWidth, expected.width);
  // The pinned independent PDF.js renderer clamps sub-pixel strokes to one
  // device pixel at this exact unit-scale CTM (pdf.mjs getScaleForStroking).
  assert.deepEqual(oracle.sourceTransform, [1, 0, 0, -1, 0, 1050]);
  assert.equal(geo.pen.nativeLineWidth, 1);
  assert.equal(geo.pen.minimumDeviceStroke, true);
  assert.equal(geo.pen.lineCap, "round");
  const native = value.inspections.filter((i) => i.paintId === geo.paintId);
  assert.equal(
    native.length,
    1,
    "registration pipeline did not reach inspection; localize before classifying",
  );
  assert.equal(
    native[0].status,
    "verified",
    "unverified native candidate is a prerequisite failure",
  );
  assert.deepEqual(
    native[0].tiles,
    expected.tiles.map((t) => [t[0], t[1], t[2] - t[0], t[3] - t[1]]),
  );
  assert.deepEqual(native[0].markerPaintIds, [geo.paintId], "one independently bound marker");
  assert.ok(native[0].boundaryPaintIds.length > 0);
  assert.equal(new Set(native[0].boundaryPaintIds).size, native[0].boundaryPaintIds.length);
  for (const id of [geo.paintId, ...native[0].boundaryPaintIds]) {
    const rows = value.support.filter((r) => r.paintId === id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, "geometry-stroke");
    assert.equal(rows[0].clipLoss, 0);
    assert.equal(rows[0].boundaryContact, false);
    const effects = value.effects.filter((r) => r.paintId === id);
    assert.equal(effects.length, 1);
    assert.equal(effects[0].intersectsTextSupport, false);
  }
  assert.equal(hazard.originalUnsupported, false, "final registered hazard identity");
  // Overall parser acceptance is deliberately not claimed: this probe spans a summary boundary.
});

// Marker-gate pretests: real reached gates only, not all 13 product branches.
for (const kind of ["cell-down", "remote-diagonal", "union-vertical"])
  test(`marker gates native ${kind}: off/on/off preserves complete output and observable counters`, async () => {
    assert.equal(
      typeof markerDiagnostic.markerGatePlan,
      "function",
      "MARKER_DIAGNOSTIC_NOT_IMPLEMENTED",
    );
    const offBefore = await readNative(true, kind, false),
      on = await readNative(true, kind, true),
      offAfter = await readNative(true, kind, false);
    for (const v of [offBefore, on, offAfter]) assertOracle(v);
    assert.equal(Object.hasOwn(offBefore.report, "markers"), false);
    assert.equal(Object.hasOwn(offAfter.report, "markers"), false);
    assert.equal(on.report.markers.counts.length, 13);
    assert.ok(on.report.markers.filteredOutOfScope > 0);
    for (const other of [offBefore, offAfter]) {
      for (const key of ["result", "frames", "readerStats", "inspections"])
        assert.deepEqual(on[key], other[key], key);
      for (const key of ["sites", "snapshots", "conditions", "anchorSites"])
        assert.deepEqual(on.report[key], other.report[key], key);
    }
    // This fixed remote segment has no enclosed source cell. This assertion is
    // about the observed registration gate, not the cause of every parser issue.
    const expected = Array(13).fill(0);
    if (kind === "remote-diagonal") expected[5] = 1;
    assert.deepEqual(on.report.markers.counts, expected);
  });

// The hosted Linux off/on/off controls take about 180 s per fixture.
// Bound the whole test by its number of serial reads, leaving product limits alone.
const perReadTimeout = 100_000;

// Characterize reached causes without claiming every refusal branch is exercised.
test(
  "marker causes native: source bbox and original reply paths",
  { timeout: 6 * perReadTimeout },
  async () => {
    const cases = [
      "synthetic-marker-bbox-pair-tj.pdf",
      markerObservationFilename("grayscale-mismatch"),
    ];
    let texts = 0,
      replies = 0;
    for (const filename of cases) {
      const offBefore = await readNative(true, "cell-down", true, { filename });
      const value = await readNative(true, "cell-down", true, { enabled: true, filename });
      const offAfter = await readNative(true, "cell-down", true, { filename });
      for (const other of [offBefore, offAfter]) {
        assert.equal(Object.hasOwn(other.report, "markerCauses"), false);
        for (const key of ["result", "frames", "readerStats", "inspections"])
          assert.deepEqual(value[key], other[key], key);
        for (const key of ["sites", "snapshots", "conditions", "anchorSites", "markers"])
          assert.deepEqual(value.report[key], other.report[key], key);
      }
      const report = value.report;
      assert.equal(report.ready, true);
      assert.equal(report.valid, true);
      assert.equal(report.stopped, true);
      assert.deepEqual(report.errors, []);
      assert.match(report.bridgeCompiledSha256, /^[a-f0-9]{64}$/);
      assert.ok(report.events < 2000);
      assert.equal(
        report.markerCauses.sourceText.reduce((a, b) => a + b, 0),
        report.markers.counts[9],
      );
      assert.equal(
        report.markerCauses.inspect.reduce((a, b) => a + b, 0),
        value.inspections.filter((i) => i.status !== "verified").length,
      );
      for (const frame of value.frames)
        assert.deepEqual(
          frame,
          value.independent.frames.find((f) => f.page === frame.page),
        );
      texts += report.markerCauses.sourceText.reduce((a, b) => a + b, 0);
      replies += report.markerCauses.inspect.reduce((a, b) => a + b, 0);
      console.log(
        JSON.stringify({
          fixture: filename,
          events: report.events,
          markerCauses: report.markerCauses,
          gates: report.markers.counts,
        }),
      );
    }
    assert.ok(texts > 0, "native original sourceText break must actually be reached");
    assert.ok(replies > 0, "native original reply must actually be reached");
  },
);

test(
  "marker relation native: covered self-stroke classification preserves original execution",
  { timeout: 3 * perReadTimeout },
  async () => {
    assert.equal(
      typeof diagnosticApi.markerGlyphRelationExpression,
      "string",
      "RELATION_API_ABSENT",
    );
    const options = {
      enabled: true,
      glyph: true,
      filename: "synthetic-mode2-marker-consumer-covered.pdf",
      rgbaOnlyReference: true,
    };
    const offBefore = await readNative(true, "cell-down", true, options);
    const on = await readNative(true, "cell-down", true, { ...options, relations: true });
    const offAfter = await readNative(true, "cell-down", true, options);
    for (const value of [offBefore, on, offAfter]) assertCoveredNativeParity(value);
    for (const off of [offBefore, offAfter]) {
      assert.equal(Object.hasOwn(off.report, "markerGlyphRelations"), false);
      for (const key of ["result", "frames", "readerStats", "inspections", "independent"])
        assert.deepEqual(on[key], off[key], key);
      for (const key of [
        "sites",
        "snapshots",
        "conditions",
        "anchorSites",
        "markers",
        "markerCauses",
        "markerGlyphs",
      ])
        assert.deepEqual(on.report[key], off.report[key], key);
    }
    const classes = on.report.markerGlyphRelations.classes;
    assert.equal(classes.length, 336);
    assert.ok(on.report.markerGlyphs.masks[17] > 0);
    assert.equal(
      classes.reduce((a, b) => a + b, 0),
      on.report.markerGlyphs.masks[17],
    );
    // Frozen covered source: first mode2 fill is disturbed by its adjacent own
    // stroke; exact group witness fails under the cover, both flag elements 0.
    // own=0,pair=1,dc=1,adj=1,g=1,c=1 -> 106 (not an observed-output oracle).
    assert.equal(classes[106], on.report.markerGlyphs.masks[17]);
    console.log(
      JSON.stringify({ publicRelationClass: 106, count: classes[106], events: on.report.events }),
    );
  },
);

// This covered fixture has a filled rectangle, outside the line-geometry oracle.
// Only geometry is omitted; render coverage, lifecycle, and CDP validity remain required.
function assertCoveredNativeParity(value) {
  assert.equal(value.independent.sourceGeometry, false);
  assert.ok(value.frames.length > 0, "native frames must actually be observed");
  assert.deepEqual(
    value.frames.map((frame) => frame.page),
    [1, 1, 2, 2, 3, 3],
  );
  assert.deepEqual(
    value.independent.frames.map((frame) => frame.page),
    [1, 2, 3],
  );
  for (const frame of value.frames)
    assert.deepEqual(
      frame,
      value.independent.frames.find((reference) => reference.page === frame.page),
      "each of both reader renders equals independent original RGBA",
    );
  assert.equal(value.released, true);
  assert.equal(value.restored, true);
  assert.equal(value.report.ready, true);
  assert.equal(value.report.valid, true, JSON.stringify(value.report));
  assert.equal(value.report.stopped, true);
  assert.deepEqual(value.report.errors, []);
  assert.match(value.report.compiledSha256, /^[a-f0-9]{64}$/);
  assert.match(value.report.observedCompiledSha256, /^[a-f0-9]{64}$/);
}

test(
  "marker glyph native: covered member keeps refusal and original output",
  { timeout: 3 * perReadTimeout },
  async () => {
    assert.equal(typeof diagnosticApi.markerGlyphExpression, "string", "MARKER_GLYPH_API_ABSENT");
    const filename = "synthetic-mode2-marker-consumer-covered.pdf";
    const offBefore = await readNative(true, "cell-down", true, {
      enabled: true,
      filename,
      rgbaOnlyReference: true,
    });
    const on = await readNative(true, "cell-down", true, {
      enabled: true,
      glyph: true,
      filename,
      rgbaOnlyReference: true,
    });
    const offAfter = await readNative(true, "cell-down", true, {
      enabled: true,
      filename,
      rgbaOnlyReference: true,
    });
    for (const value of [offBefore, on, offAfter]) assertCoveredNativeParity(value);
    for (const off of [offBefore, offAfter]) {
      assert.equal(Object.hasOwn(off.report, "markerGlyphs"), false);
      assert.deepEqual(on.independent.frames, off.independent.frames);
      for (const key of ["result", "frames", "readerStats", "inspections"])
        assert.deepEqual(on[key], off[key], key);
      for (const key of [
        "sites",
        "snapshots",
        "conditions",
        "anchorSites",
        "markers",
        "markerCauses",
      ])
        assert.deepEqual(on.report[key], off.report[key], key);
    }
    assert.ok(on.report.markerCauses.inspect[13] > 0, "original reason13 must be reached");
    const masks = on.report.markerGlyphs.masks;
    assert.equal(masks.length, 32);
    assert.equal(masks[0], 0);
    assert.equal(
      masks.reduce((a, b) => a + b, 0),
      on.report.markerCauses.inspect[13],
    );
    // Existing covered fixture independently omits the covered member to prove
    // zero final contribution. Its first refused member is unverified/disturbed,
    // without clip loss, same-color count, or boundary contact: mask 1+16.
    assert.equal(
      masks[17],
      on.report.markerCauses.inspect[13],
      "covered-member characterization premise from the separate omission suite",
    );
    console.log(JSON.stringify({ publicGlyphMasks: masks, events: on.report.events }));
  },
);
