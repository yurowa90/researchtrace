// Diagnostic transformed harness, separate from untransformed product evidence.
// Only public frozen PDFs; source bodies and their throw/verification paths survive.
import { viteZodPrefix } from "./vite-zod-path.mjs";
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import {
  SINGLE_FILL_EDGE_SHA256,
  singleFillFixture,
} from "../fixtures/record-extract/single-fill-preflight-corpus.mjs";
import {
  SINGLE_FILL_CORE,
  SINGLE_FILL_NEGATIVE_SHA256,
  singleFillNegativeFixture,
} from "../fixtures/record-extract/single-fill-negative-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const bridgePath = "lib/trace/record-extract/two-pass-pixel-bridge.ts";
const bridgeSha = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const assets = "/trace-pdfjs/6.3.289/";
const pdfPrefix = "/tests/fixtures/record-extract/pdf/";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const edge = singleFillFixture("edge");
const noMarker = singleFillNegativeFixture("no-marker");
const hook = "globalThis.__singleFillFault";
let server,
  browser,
  cache,
  origin,
  zodPrefix,
  transformed = 0;

// Exact-once diagnostic seams. Original conditions, bodies, catches, throws,
// native calls and proof entries survive. Only N8 changes the new helper's
// argument; the pre-existing actualBackdropChanges input remains untouched.
// Error identity checks run after the observer sink.
function instrument(source) {
  assert.equal(hash(source), bridgeSha, "FROZEN_BRIDGE_SHA");
  const insert = (anchor, prefix = "", suffix = "") => {
    assert.equal(source.split(anchor).length, 2, "EXACT_ONCE_ANCHOR: " + anchor);
    source = source.replace(anchor, prefix + anchor + suffix);
  };
  insert(
    "            if (pass === 1) beforeSingleFill(event.context, source.paintId);",
    `            if (pass === 1 && ${hook}?.beforeProof(event.context, source.paintId, singleFillObservations?.length ?? 0) === "resource") reads = READ_LIMIT;\n`,
    `\n            if (pass === 1) ${hook}?.afterProof(event.context, source.paintId);`,
  );
  insert(
    "            const data = context.getImageData(x, y, w, h).data;",
    `            ${hook}?.nativeRead();\n`,
  );
  insert(
    "                  observation.before[index] = value;",
    "",
    `\n                  ${hook}?.chain(id, pixel, observation.previous[index], value, observation.valid);`,
  );
  const afterAnchor =
    "              afterSingleFill(event.context, paintAt, actualBackdropChanges);";
  assert.equal(source.split(afterAnchor).length, 2, "EXACT_ONCE_PRIVATE_AFTER_ARGUMENT");
  source = source.replace(
    afterAnchor,
    `              const diagnosticBackdrop = ${hook}?.beforeAfter(event.context, paintAt, actualBackdropChanges);\n` +
      "              afterSingleFill(event.context, paintAt, diagnosticBackdrop.value);" +
      `\n              ${hook}?.afterAfter(event.context, paintAt);`,
  );
  insert(
    "                  observation.previous[index] = value;",
    "",
    `\n                  ${hook}?.afterSample(id, pixel, changed, observation.shared[index], observation.valid);`,
  );
  insert(
    "              if (!actualBackdropChanges) reject();",
    `              ${hook}?.backdropMissing(id, actualBackdropChanges === undefined);\n`,
  );
  insert(
    "                if ((actualBackdropChanges[at] === pixel) !== (observation.changed[index] === 1))",
    `                ${hook}?.backdropComparison(id, pixel, (actualBackdropChanges[at] === pixel) !== (observation.changed[index] === 1));\n`,
  );
  insert(
    "                    final = read(options.context, 0, 0, width, height);",
    `                    if (pass === 1) ${hook}?.beforeFinal(options.context);\n`,
  );
  insert(
    `                          if (
                            packedSingleFill(final, observation.pixels[index] * 4) !==
                            observation.previous[index]
                          )
                            observation.valid = false;`,
    "",
    `\n                          ${hook}?.closure(observation.pixels[index], observation.previous[index], packedSingleFill(final, observation.pixels[index] * 4), observation.valid);`,
  );
  insert(
    "          closeSingleFillWork();\n        }\n        // Precharge the surviving deep copy",
    `          ${hook}?.issued(singleFillProofs?.size ?? 0);\n`,
  );
  insert("            sink(error, own);", "", `\n            ${hook}?.latched(error, own);`);
  insert(
    "      } catch (error) {\n        revokeClosedBudget(regionBudget);",
    ``,
    `\n        ${hook}?.outerFailure(error);`,
  );
  insert(
    "              readBytes: reads,",
    "",
    "\n              diagnosticMarkerVisits: markerVisits,\n              diagnosticSingleFillWorking: singleFillWorking,",
  );
  transformed++;
  return source;
}

before(async () => {
  assert.equal(hash(await readFile(resolve(root, bridgePath))), bridgeSha);
  assert.equal(
    SINGLE_FILL_EDGE_SHA256.edge,
    "dc31fad255292888b757c34fd24f3c1fa717aec1c568722765c1fd29dc073371",
  );
  for (const [spec, expected] of [
    [edge, SINGLE_FILL_EDGE_SHA256.edge],
    [noMarker, SINGLE_FILL_NEGATIVE_SHA256["no-marker"]],
  ])
    assert.equal(hash(await readFile(resolve(root, pdfPrefix.slice(1), spec.filename))), expected);
  assert.deepEqual(SINGLE_FILL_CORE.deviceRect, [33, 134, 1, 1]);
  assert.equal(
    hash(await readFile(resolve(root, "public", assets.slice(1) + "pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  zodPrefix = await viteZodPrefix(root);
  cache = await mkdtemp(resolve(tmpdir(), "single-fill-proof-fault-"));
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    plugins: [
      {
        name: "single-fill-private-observation-diagnostic",
        enforce: "pre",
        transform(source, id) {
          if (id.split("?")[0] === resolve(root, bridgePath)) return instrument(source);
        },
      },
    ],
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

async function readCase(mode) {
  const spec = mode === "no-marker" ? noMarker : edge;
  const product = mode !== "original";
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
          body: "<!doctype html><title>Public diagnostic proof faults</title>",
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
      async ({ mode, spec, expected, product, core }) => {
        const need = (ok, code) => {
          if (!ok) throw Error(code);
        };
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        const sha = async (bytes) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("");
        const frame = (context) => {
          const data = context.getImageData(0, 0, 750, 1050).data,
            chunks = [];
          for (let i = 0; i < data.length; i += 32768)
            chunks.push(String.fromCharCode(...data.subarray(i, i + 32768)));
          return btoa(chunks.join(""));
        };
        const result = {
          mode,
          frames: [],
          proofCount: 0,
          issuedCalls: 0,
          afterFailures: 0,
          missingBackdropRejects: 0,
          mismatchedBackdropRejects: 0,
          injected: 0,
          restored: 0,
          chainFailures: 0,
          closureFailures: 0,
          privateSamples: 0,
          readsAfterFault: 0,
          selected: 0,
          cleanup: {},
        };
        const borrowed = [],
          contexts = [];
        const proto = CanvasRenderingContext2D.prototype;
        const methods = [
          "fillText",
          "strokeText",
          "clip",
          "save",
          "restore",
          "drawImage",
          "getImageData",
          "putImageData",
        ];
        const originalMethods = methods.map((key) => proto[key]);
        const nativeGet = proto.getImageData,
          nativePut = proto.putImageData;
        let api,
          bridge,
          budget,
          loading,
          pixels,
          inspection,
          controller,
          saved,
          originalBackdrop,
          originalBackdropJSON,
          faultActive = false,
          firstFailure;
        const mutate = (context) => {
          need(!saved, "ONE_MUTATION_AT_A_TIME");
          saved = Reflect.apply(nativeGet, context, core);
          need(same(Array.from(saved.data), [18, 18, 18, 255]), "FROZEN_FRONT_CORE_COLOR");
          const changed = context.createImageData(1, 1);
          changed.data.set([19, 18, 18, 255]);
          Reflect.apply(nativePut, context, [changed, core[0], core[1]]);
          result.injected++;
        };
        globalThis.__singleFillFault = {
          beforeProof(context, id, selected) {
            result.selected = Math.max(result.selected, selected);
            if (mode === "chain" && id === 8) mutate(context);
            if (id === 7 && ["resource", "abort"].includes(mode)) {
              need(selected === 1, "SELECTED_BEFORE_FAULT");
              result.injected++;
              faultActive = true;
              if (mode === "abort") controller.abort();
              return mode;
            }
          },
          afterProof(context, id) {
            if (mode === "chain" && id === 8) {
              need(saved, "RESTORE_ONLY_AFTER_PRIVATE_OBSERVATION");
              Reflect.apply(nativePut, context, [saved, core[0], core[1]]);
              saved = undefined;
              result.restored++;
            }
          },
          beforeAfter(context, id, changes) {
            if ((mode === "after-rear" && id === 8) || (mode === "after-other" && id === 9))
              mutate(context);
            if (id === 9 && ["backdrop-missing", "backdrop-mismatch"].includes(mode)) {
              need(Array.isArray(changes), "EXISTING_BACKDROP_PRESENT");
              const pixel = core[1] * 750 + core[0];
              need(!changes.includes(pixel), "FROZEN_MARKER_D_EXCLUDES_FRONT_CORE");
              originalBackdrop = changes;
              originalBackdropJSON = JSON.stringify(changes);
              result.injected++;
              if (mode === "backdrop-missing") return { value: undefined };
              return { value: [...changes, pixel].sort((a, b) => a - b) };
            }
            return { value: changes };
          },
          afterAfter(context, id) {
            if (mode === "after-rear" && id === 8) {
              need(saved, "RESTORE_AFTER_REAL_AFTER_CONDITION");
              Reflect.apply(nativePut, context, [saved, core[0], core[1]]);
              saved = undefined;
              result.restored++;
            }
          },
          afterSample(id, pixel, changed, shared, valid) {
            const target =
              (mode === "after-rear" && id === 8) || (mode === "after-other" && id === 9);
            if (target && pixel === core[1] * 750 + core[0]) {
              need(
                changed === true && shared === 0 && valid === false,
                "ACTUAL_AFTER_CONDITION_FAILED",
              );
              result.afterFailures++;
            }
          },
          backdropMissing(id, missing) {
            if (mode === "backdrop-missing" && id === 9) {
              need(missing, "ACTUAL_MISSING_D_REJECT_CONDITION");
              result.missingBackdropRejects++;
            }
          },
          backdropComparison(id, pixel, mismatch) {
            if (
              ["backdrop-mismatch", "after-other"].includes(mode) &&
              id === 9 &&
              pixel === core[1] * 750 + core[0]
            ) {
              need(mismatch, "ACTUAL_D_MISMATCH_REJECT_CONDITION");
              result.mismatchedBackdropRejects++;
            }
          },
          nativeRead() {
            if (faultActive) result.readsAfterFault++;
          },
          chain(id, pixel, previous, value, valid) {
            result.privateSamples++;
            if (mode === "chain" && id === 8 && pixel === core[1] * 750 + core[0]) {
              need(previous !== value && valid === false, "ACTUAL_CHAIN_CONDITION_FAILED");
              result.chainFailures++;
            }
          },
          beforeFinal(context) {
            if (mode === "closure") mutate(context);
          },
          closure(pixel, previous, value, valid) {
            if (mode === "closure" && pixel === core[1] * 750 + core[0]) {
              need(previous !== value && valid === false, "ACTUAL_CLOSURE_CONDITION_FAILED");
              result.closureFailures++;
            }
          },
          issued(count) {
            result.issuedCalls++;
            result.proofCount = count;
          },
          latched(error, own) {
            if (faultActive && !firstFailure) {
              firstFailure = error;
              result.firstResource = own;
            }
          },
          outerFailure(error) {
            if (faultActive) result.firstIdentityPreserved = firstFailure === error;
            if (originalBackdrop)
              result.existingBackdropUnchanged =
                JSON.stringify(originalBackdrop) === originalBackdropJSON;
          },
        };
        try {
          if (product) {
            const modules = await Promise.all([
              import("/lib/trace/record-extract/two-pass-pixel-bridge.ts"),
              import("/lib/trace/record-extract/pinned-page-replay.ts"),
              import("/lib/trace/record-extract/read-adapter.ts"),
              import("/lib/trace/record-extract/pdf-structure.ts"),
              import("/lib/trace/record-extract/ruled-layout.ts"),
              import("/lib/trace/record-extract/pixel-region-index.ts"),
            ]);
            api = Object.assign({}, ...modules);
            bridge = api.createTwoPassPixelBridge(document);
            budget = api.createPixelRegionBudget();
          }
          const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
          need(pdfjs.version === "6.3.289", "PINNED_PDFJS");
          pdfjs.GlobalWorkerOptions.workerSrc = "/trace-pdfjs/6.3.289/pdf.worker.mjs";
          const response = await fetch("/tests/fixtures/record-extract/pdf/" + spec.filename);
          const data = await response.arrayBuffer();
          need(response.ok && (await sha(data)) === expected, "PUBLIC_SOURCE_SHA256");
          const assets = "/trace-pdfjs/6.3.289/";
          loading = pdfjs.getDocument({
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
          const pdf = await loading.promise;
          need(pdf.numPages === 1, "ONE_PUBLIC_PAGE");
          const page = await pdf.getPage(1),
            viewport = page.getViewport({ scale: 1 });
          need(viewport.width === 750 && viewport.height === 1050, "FIXED_PUBLIC_GRID");
          if (!product) {
            const canvas = document.createElement("canvas");
            borrowed.push(canvas);
            canvas.width = 750;
            canvas.height = 1050;
            const context = canvas.getContext("2d", { willReadFrequently: true });
            await page.render({
              canvas,
              canvasContext: context,
              viewport,
              background: "rgb(255,255,255)",
            }).promise;
            result.frames.push(frame(context));
          } else {
            const raw = await page.getOperatorList();
            const refs = [
              ...new Set(
                raw.fnArray.flatMap((op, i) =>
                  op === pdfjs.OPS.setFont ? [raw.argsArray[i][0]] : [],
                ),
              ),
            ];
            await Promise.all(
              refs.map((id) => new Promise((done) => page.commonObjs.get(id, done))),
            );
            const source = api.snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
            controller = new AbortController();
            const replay = api.createPinnedPageReplay({
              signal: controller.signal,
              page,
              source,
              OPS: pdfjs.OPS,
              viewport,
            });
            let passes = 0;
            try {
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
                    promise: task.promise.then(() => {
                      result.frames[pass] = frame(context);
                    }),
                  };
                },
                getTextPaints: () =>
                  api.collectPageStructure(
                    source,
                    { page: 1, width: 750, height: 1050, transform: viewport.transform },
                    pdfjs.OPS,
                    replay.getRecordedBBoxes(),
                    { sourceRules: true },
                  ).textPaints ?? [],
              });
              pixels = output.pixels;
              result.finalFrameVerified = pixels.finalFrameVerified;
              result.rows = Array.from(pixels.assessments, (row) => ({
                ...row,
                composedText: pixels.composedText(row.paintId),
                glyphGroupContribution: pixels.glyphGroupContribution(row.paintId),
              }));
              result.stats = pixels.stats;
              result.regionStats = api.getPixelRegionStats(budget);
              if (mode !== "no-marker") {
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
                need(markers.length === 1, "EXACT_ORIGINAL_MARKER");
                const [l, t, r, b] = spec.target;
                inspection = pixels.inspectMarker(markers[0].paintId, [[l, t, r - l, b - t]]);
                result.inspection = {
                  status: inspection.status,
                  reason: inspection.status === "verified" ? null : inspection.reason,
                };
              }
            } catch (error) {
              result.error = error.message;
            }
            result.passes = passes;
            result.cleanup.retainedBeforeDispose = api.getPixelRegionStats(budget).retainedBytes;
          }
        } finally {
          try {
            bridge?.dispose();
            if (budget)
              result.cleanup.retainedAfterDispose = api.getPixelRegionStats(budget).retainedBytes;
            if (inspection) {
              try {
                void inspection.status;
                result.cleanup.inspectionRevoked = false;
              } catch {
                result.cleanup.inspectionRevoked = true;
              }
            }
            if (product) {
              result.cleanup.canvasReleased =
                borrowed.length === 2 &&
                borrowed.every((canvas) => canvas.width === 0 && canvas.height === 0);
              result.cleanup.contextsRestored = contexts.every((context) =>
                methods.every((key) => !Object.hasOwn(context, key)),
              );
              result.cleanup.prototypesRestored = methods.every(
                (key, i) => proto[key] === originalMethods[i],
              );
            }
          } finally {
            delete globalThis.__singleFillFault;
            if (budget) api.disposePixelRegionBudget(budget);
            for (const canvas of borrowed) canvas.width = canvas.height = 0;
            await loading?.destroy();
          }
        }
        return result;
      },
      {
        mode,
        spec,
        product,
        core: SINGLE_FILL_CORE.deviceRect,
        expected:
          mode === "no-marker"
            ? SINGLE_FILL_NEGATIVE_SHA256["no-marker"]
            : SINGLE_FILL_EDGE_SHA256.edge,
      },
    );
    assert.deepEqual(denied, [], "NO_EXTERNAL_OR_WRITE_REQUESTS");
    assert.deepEqual(errors, [], "NO_PAGE_ERRORS");
    return report;
  } finally {
    await context.close();
  }
}

// Sequential: baseline is a separately closed native page with TRACE denied.
let control;
test(
  "diagnostic single-fill control: original RGBA, one proof and revocation",
  { timeout: 50000 },
  async () => {
    const original = await readCase("original");
    control = await readCase("control");
    assert.ok(transformed > 0);
    assert.equal(control.error, undefined);
    assert.equal(original.frames.length, 1);
    assert.equal(control.frames.length, 2);
    for (const rgba of control.frames)
      assert.ok(
        Buffer.from(rgba, "base64").equals(Buffer.from(original.frames[0], "base64")),
        "FULL_ORIGINAL_RGBA_EXACT",
      );
    assert.equal(control.proofCount, 1);
    assert.equal(control.selected, 1);
    assert.equal(control.injected, 0);
    assert.equal(control.finalFrameVerified, true);
    assert.deepEqual(control.inspection, { status: "verified", reason: null });
    assert.equal(control.cleanup.inspectionRevoked, true);
    assert.equal(control.cleanup.retainedAfterDispose, 0);
    assert.equal(control.cleanup.canvasReleased, true);
    assert.equal(control.cleanup.contextsRestored, true);
    assert.equal(control.cleanup.prototypesRestored, true);
  },
);
test(
  "diagnostic single-fill: transient between-event mutation revokes proof only",
  { timeout: 50000 },
  async () => {
    assert.ok(control, "CONTROL_REQUIRED");
    const actual = await readCase("chain");
    assert.equal(actual.error, undefined);
    assert.equal(actual.injected, 1);
    assert.equal(actual.restored, 1);
    assert.equal(actual.chainFailures, 1);
    assert.equal(actual.proofCount, 0);
    assert.deepEqual(actual.inspection, {
      status: "refuse",
      reason: "glyph-contribution-not-verified",
    });
    assert.deepEqual(actual.rows, control.rows, "EXISTING_ASSESSMENTS_FLAGS_UNCHANGED");
    assert.deepEqual(actual.frames, control.frames, "FULL_RGBA_UNCHANGED");
    assert.equal(actual.cleanup.inspectionRevoked, true);
    assert.equal(actual.cleanup.retainedAfterDispose, 0);
  },
);
test(
  "diagnostic single-fill: final-frame mutation is observed by private closure",
  { timeout: 50000 },
  async () => {
    const actual = await readCase("closure");
    assert.equal(actual.injected, 1);
    assert.equal(
      actual.closureFailures,
      1,
      "PRIVATE_CLOSURE_FAILED_BEFORE_EXISTING_FRAME_REJECTION",
    );
    assert.equal(actual.proofCount, 0);
    assert.equal(actual.error, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
    assert.equal(actual.cleanup.retainedBeforeDispose, 0);
    assert.equal(actual.cleanup.retainedAfterDispose, 0);
    assert.equal(actual.cleanup.canvasReleased, true);
    assert.equal(actual.cleanup.contextsRestored, true);
  },
);
for (const mode of ["resource", "abort"])
  test(
    `diagnostic single-fill: ${mode} before private native read`,
    { timeout: 50000 },
    async () => {
      const actual = await readCase(mode);
      assert.equal(actual.injected, 1);
      assert.equal(actual.selected, 1);
      assert.equal(actual.proofCount, 0);
      assert.equal(actual.readsAfterFault, 0, "NO_NATIVE_BRIDGE_READ_AFTER_FAILURE");
      assert.equal(actual.issuedCalls, 0, "PROOF_ISSUANCE_NOT_REACHED");
      assert.equal(
        actual.error,
        mode === "resource" ? "PDF_RASTER_LIMIT" : "PDF_TWO_PASS_PIXELS_NOT_VERIFIED",
      );
      if (mode === "resource") {
        assert.equal(actual.firstResource, true, "OWNED_RESOURCE_ERROR_AFTER_OBSERVER_SINK");
        assert.equal(
          actual.firstIdentityPreserved,
          true,
          "FIRST_RESOURCE_IDENTITY_REACHES_OUTER_CATCH",
        );
      }
      assert.equal(actual.cleanup.retainedBeforeDispose, 0);
      assert.equal(actual.cleanup.retainedAfterDispose, 0);
      assert.equal(actual.cleanup.canvasReleased, true);
      assert.equal(actual.cleanup.contextsRestored, true);
      assert.equal(actual.cleanup.prototypesRestored, true);
    },
  );
test(
  "diagnostic no-marker: no private allocation, reads or marker visits",
  { timeout: 50000 },
  async () => {
    const actual = await readCase("no-marker");
    assert.equal(actual.error, undefined);
    assert.equal(actual.proofCount, 0);
    assert.equal(actual.selected, 0);
    assert.equal(actual.privateSamples, 0);
    assert.equal(actual.stats.diagnosticMarkerVisits, 0);
    assert.equal(actual.stats.diagnosticSingleFillWorking, 0);
    assert.equal(actual.stats.readBytes, 69433120);
    assert.equal(actual.stats.peakBytes, 134217728);
    assert.equal(actual.stats.regionRetainedBytes, 6480);
    assert.deepEqual(actual.regionStats, {
      retainedBytes: 8001,
      peakBytes: 35681,
      queries: 0,
      visits: 0,
      accounting: "observer-working-buffers",
    });
    assert.equal(actual.cleanup.retainedAfterDispose, 0);
    assert.equal(actual.cleanup.canvasReleased, true);
    assert.equal(actual.cleanup.contextsRestored, true);
  },
);

// N7: private changes may not expand outside R's shared support. The marker
// case also reaches the independent real-D mismatch guard, so rejection and
// cleanup are expected there; no final-frame/row parity is claimed for it.
test(
  "diagnostic N7: rear change outside shared support revokes proof",
  { timeout: 50000 },
  async () => {
    assert.ok(control, "CONTROL_REQUIRED");
    const actual = await readCase("after-rear");
    assert.equal(actual.error, undefined);
    assert.equal(actual.injected, 1);
    assert.equal(actual.restored, 1);
    assert.equal(actual.afterFailures, 1);
    assert.equal(actual.issuedCalls, 1);
    assert.equal(actual.proofCount, 0);
    assert.deepEqual(actual.inspection, {
      status: "refuse",
      reason: "glyph-contribution-not-verified",
    });
    assert.deepEqual(actual.rows, control.rows, "EXISTING_ASSESSMENTS_FLAGS_UNCHANGED");
    assert.deepEqual(actual.frames, control.frames, "FULL_RGBA_UNCHANGED");
    assert.equal(actual.cleanup.retainedAfterDispose, 0);
    assert.equal(actual.cleanup.canvasReleased, true);
    assert.equal(actual.cleanup.contextsRestored, true);
  },
);
test(
  "diagnostic N7: non-rear marker change reaches change and actual-D guards",
  { timeout: 50000 },
  async () => {
    const actual = await readCase("after-other");
    assert.equal(actual.injected, 1);
    assert.equal(actual.afterFailures, 1);
    assert.equal(actual.mismatchedBackdropRejects, 1);
    assert.equal(actual.error, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
    assert.equal(actual.issuedCalls, 0);
    assert.equal(actual.proofCount, 0);
    assert.equal(actual.cleanup.retainedBeforeDispose, 0);
    assert.equal(actual.cleanup.retainedAfterDispose, 0);
    assert.equal(actual.cleanup.canvasReleased, true);
    assert.equal(actual.cleanup.contextsRestored, true);
    assert.equal(actual.cleanup.prototypesRestored, true);
  },
);
for (const mode of ["backdrop-missing", "backdrop-mismatch"])
  test(
    `diagnostic N8: private helper ${mode} preserves existing D`,
    { timeout: 50000 },
    async () => {
      const actual = await readCase(mode);
      assert.equal(actual.injected, 1);
      assert.equal(actual.error, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
      assert.equal(actual.issuedCalls, 0);
      assert.equal(actual.proofCount, 0);
      assert.equal(actual.existingBackdropUnchanged, true, "EXISTING_BACKDROP_INPUT_UNCHANGED");
      assert.equal(actual.missingBackdropRejects, mode === "backdrop-missing" ? 1 : 0);
      assert.equal(actual.mismatchedBackdropRejects, mode === "backdrop-mismatch" ? 1 : 0);
      assert.equal(actual.cleanup.retainedBeforeDispose, 0);
      assert.equal(actual.cleanup.retainedAfterDispose, 0);
      assert.equal(actual.cleanup.canvasReleased, true);
      assert.equal(actual.cleanup.contextsRestored, true);
      assert.equal(actual.cleanup.prototypesRestored, true);
    },
  );
