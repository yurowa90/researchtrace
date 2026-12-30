// Public H0 page2 native lifecycle probes. Coordinator executes Chromium.
// Faults affect only the generated local candidate; disk products stay pinned.
// Direct inspectMarker errors are observed separately from observePage's error
// normalization. Node helper/index tests do not establish these native results.
import { viteZodPrefix } from "./vite-zod-path.mjs";
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const bridgeId = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
const readerId = resolve(root, "lib/trace/record-extract/observed-read.ts");
const assets = "/trace-pdfjs/6.3.289/";
const fixture = "/tests/fixtures/record-extract/pdf/synthetic-marker-single-owner-full-base.pdf";
const inputSha = "8e7f4cf0ed0ce440c589583a78129846d1bfd73b0aa33ff422129faf6236dbfc";
const candidateSha = "18eaa48e915136d6315399605055fc211db1d0b57602651c0d37f282a63e78cc";
const generatedSha = "7da9b4fe3d509b474a2771ec6232ebf94f3f0ef8fbf6d61a45e5e95b356dd152";
const hook = "globalThis.__MARKER_SUPPORT_LIFETIME__";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
let server,
  browser,
  cache,
  origin,
  zodPrefix,
  original,
  control,
  bridgeApplied = 0;

function instrument(code) {
  assert.equal(hash(code), generatedSha, "FROZEN_GENERATED_CANDIDATE");
  const ast = ts.createSourceFile("candidate.ts", code, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0);
  const all = (node, predicate) => {
    const found = [];
    (function walk(n) {
      if (predicate(n)) found.push(n);
      ts.forEachChild(n, walk);
    })(node);
    return found;
  };
  const only = (values) => {
    assert.equal(values.length, 1, "UNIQUE_LIFETIME_SEAM");
    return values[0];
  };
  const helper = only(
    all(ast, (n) => ts.isFunctionDeclaration(n) && n.name?.text === "markerSupportTextFree"),
  );
  const method = (n, owner, name) =>
    ts.isCallExpression(n) &&
    ts.isPropertyAccessExpression(n.expression) &&
    ts.isIdentifier(n.expression.expression) &&
    n.expression.expression.text === owner &&
    n.expression.name.text === name;
  const reserve = only(all(helper, (n) => method(n, "env", "reserve")));
  assert.ok(ts.isExpressionStatement(reserve.parent));
  const callback = only(
    all(helper, (n) => ts.isVariableDeclaration(n) && n.name.getText(ast) === "inspect"),
  );
  assert.ok(
    callback.initializer &&
      ts.isArrowFunction(callback.initializer) &&
      ts.isBlock(callback.initializer.body),
  );
  const query = only(all(helper, (n) => method(n, "region", "visit")));
  assert.ok(ts.isExpressionStatement(query.parent));
  const additions = [
    { at: helper.body.getStart(ast) + 1, text: `\ntry { ${hook}?.entry();\n` },
    {
      at: helper.body.end - 1,
      text: `\n} catch(error) { ${hook}?.internal(error); throw error; }\n`,
    },
    { at: reserve.parent.getStart(ast), text: `${hook}?.beforeReserve();\n` },
    { at: callback.initializer.body.getStart(ast) + 1, text: `\n${hook}?.callback(id);\n` },
    { at: query.parent.getStart(ast), text: `${hook}?.beforeQuery();\n` },
    { at: query.parent.end, text: `\n${hook}?.afterQuery();\n` },
  ];
  let changed = code;
  for (const row of [...additions].sort((a, b) => b.at - a.at))
    changed = changed.slice(0, row.at) + row.text + changed.slice(row.at);
  let restored = changed;
  for (const row of additions) {
    assert.equal(restored.split(row.text).length, 2);
    restored = restored.replace(row.text, "");
  }
  assert.equal(restored, code, "REMOVE_FAULT_HOOKS_RECOVERS_EXACT_CANDIDATE");
  assert.equal(
    ts.createSourceFile("fault.ts", changed, ts.ScriptTarget.Latest, true).parseDiagnostics.length,
    0,
  );
  return changed;
}

before(async () => {
  const raw = await readFile(bridgeId, "utf8"),
    reader = await readFile(readerId, "utf8");
  assert.equal(hash(raw), "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8");
  assert.equal(hash(reader), "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa");
  assert.equal(
    hash(await readFile(resolve(root, "scripts/p8-marker-support-candidate.mjs"))),
    candidateSha,
  );
  assert.equal(hash(await readFile(resolve(root, fixture.slice(1)))), inputSha);
  assert.equal(
    hash(await readFile(resolve(root, "public", assets.slice(1), "pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  const { createMarkerSupportCandidate } =
    await import("../../scripts/p8-marker-support-candidate.mjs");
  const candidate = await createMarkerSupportCandidate({ root, enabled: true });
  const prepared = await candidate.transform(raw, bridgeId);
  const readerPrepared = await candidate.transform(reader, readerId);
  candidate.assertApplied();
  // Both raw inputs are validated/prepared. The native probes below exercise
  // the direct bridge, not the registered reader's lifetime predicates.
  const faultCode = instrument(prepared.code);
  zodPrefix = await viteZodPrefix(root);
  cache = await mkdtemp(resolve(tmpdir(), "public-marker-support-lifetime-"));
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [
      {
        name: "public-generated-support-lifetime",
        enforce: "pre",
        transform(code, id) {
          if (id.split("?")[0] === bridgeId) {
            assert.equal(id, bridgeId);
            assert.equal(code, raw);
            bridgeApplied++;
            return { code: faultCode, map: null };
          }
          if (id.split("?")[0] === readerId) {
            assert.equal(id, readerId);
            assert.equal(code, reader);
            return { code: readerPrepared.code, map: null };
          }
        },
      },
    ],
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
  original = await readCase("native");
  control = await readCase("control");
  assert.equal(control.inspection?.status, "verified", "H0_ACTUAL_NEW_BRANCH_POSITIVE_CONTROL");
  assert.deepEqual(control.events, {
    entries: 1,
    reserves: 1,
    callbacks: control.events.callbacks,
    queryAttempts: 2,
    queryCompleted: 2,
    nestedThrew: false,
    abortFired: false,
    internalCaught: false,
    internalSame: false,
  });
  assert.ok(control.events.callbacks > 0, "REAL_TARGET_INDEX_CALLBACK_REACHED");
  assert.equal(bridgeApplied, 1, "EXACT_CANONICAL_BRIDGE_TRANSFORMED");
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
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage(),
      denied = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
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
          headers: {
            "Content-Security-Policy":
              "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; font-src 'self' data: blob:; img-src data: blob:; base-uri 'none'; form-action 'none'; frame-src 'none'",
          },
          body: '<!doctype html><html dir="ltr"><title>Public H0 support lifetime</title></html>',
        });
      if (
        url.pathname === fixture ||
        url.pathname.startsWith(assets) ||
        (mode !== "native" &&
          (url.pathname.startsWith("/lib/trace/") || url.pathname.startsWith(zodPrefix)))
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const report = await page.evaluate(
      async ({ mode, fixture, inputSha }) => {
        const need = (ok, label) => {
          if (!ok) throw Error("H0_LIFETIME_PREMISE_" + label);
        };
        const digest = async (buffer) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)))
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("");
        const frame = (ctx) => {
          const bytes = ctx.getImageData(0, 0, 750, 1050).data,
            chunks = [];
          for (let i = 0; i < bytes.length; i += 32768)
            chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
          return btoa(chunks.join(""));
        };
        const thrown = (fn) => {
          try {
            fn();
            return { threw: false };
          } catch (error) {
            return { threw: true, error };
          }
        };
        const report = {
          mode,
          frames: [],
          passes: 0,
          proofCalls: 0,
          inspection: null,
          events: null,
          cleanup: {},
        };
        let api, bridge, budget, loading, pixels, controller, markerId;
        const canvases = [],
          contexts = [],
          tile = [0.24, 0.485, 0.52 - 0.24, 0.53 - 0.485];
        const needle = mode.endsWith("undefined")
          ? undefined
          : Object.freeze({ kind: "public-support-sentinel" });
        const events = {
          entries: 0,
          reserves: 0,
          callbacks: 0,
          queryAttempts: 0,
          queryCompleted: 0,
          nestedThrew: false,
          abortFired: false,
          internalCaught: false,
          internalSame: false,
        };
        let armed = false,
          injected = false,
          callbacksAtAbort = -1;
        try {
          if (mode !== "native") {
            const modules = await Promise.all([
              import("/lib/trace/record-extract/two-pass-pixel-bridge.ts"),
              import("/lib/trace/record-extract/pinned-page-replay.ts"),
              import("/lib/trace/record-extract/read-adapter.ts"),
              import("/lib/trace/record-extract/pdf-structure.ts"),
              import("/lib/trace/record-extract/pixel-region-index.ts"),
            ]);
            api = Object.assign({}, ...modules);
            bridge = api.createTwoPassPixelBridge(document);
            budget = api.createPixelRegionBudget();
            controller = new AbortController();
          }
          const assets = "/trace-pdfjs/6.3.289/",
            pdfjs = await import(assets + "pdf.mjs");
          need(pdfjs.version === "6.3.289", "PINNED_PDFJS");
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const response = await fetch(fixture);
          need(response.ok, "INPUT_FETCH");
          const bytes = await response.arrayBuffer();
          need((await digest(bytes)) === inputSha, "INPUT_SHA");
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
          const doc = await loading.promise;
          need(doc.numPages === 3, "THREE_PAGES");
          const page = await doc.getPage(2),
            viewport = page.getViewport({ scale: 1 });
          need(viewport.width === 750 && viewport.height === 1050, "FIXED_GRID");
          if (mode === "native") {
            const canvas = document.createElement("canvas");
            canvases.push(canvas);
            canvas.width = 750;
            canvas.height = 1050;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            await page.render({
              canvas,
              canvasContext: ctx,
              viewport,
              background: "rgb(255,255,255)",
            }).promise;
            report.frames.push(frame(ctx));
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
              refs.map((ref) => new Promise((done) => page.commonObjs.get(ref, done))),
            );
            const source = api.snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
            const replay = api.createPinnedPageReplay({
              signal: controller.signal,
              page,
              source,
              OPS: pdfjs.OPS,
              viewport,
            });
            const proofs = [];
            const output = await bridge.observePage({
              signal: controller.signal,
              operators: source,
              OPS: pdfjs.OPS,
              viewport,
              supportedPaints: "fill-and-stroke",
              supportedClips: "rectangular-end-path",
              supportedGeometry: "source-paths",
              regionBudget: budget,
              resolveFont: (ref) => page.commonObjs.get(ref),
              render({ canvas, context, operationsFilter }) {
                const pass = report.passes++;
                canvases.push(canvas);
                contexts.push(context);
                const task = replay.render({ canvas, context, operationsFilter });
                return {
                  cancel: () => task.cancel(),
                  promise: task.promise.then(() => {
                    report.frames[pass] = frame(context);
                  }),
                };
              },
              getTextPaints() {
                report.proofCalls++;
                const rows = api.collectPageStructure(
                  source,
                  { page: 2, width: 750, height: 1050, transform: viewport.transform },
                  pdfjs.OPS,
                  replay.getRecordedBBoxes(),
                  { sourceRules: true },
                ).textPaints;
                need(Array.isArray(rows), "SOURCE_PROOFS");
                proofs.push(rows);
                return rows;
              },
            });
            pixels = output.pixels;
            need(
              pixels.finalFrameVerified && pixels.passes === 2 && report.proofCalls === 2,
              "TWO_NATIVE_PASSES_AND_B4",
            );
            need(
              JSON.stringify(proofs[0]) === JSON.stringify(proofs[1]),
              "UNMODIFIED_PROOF_CONTENT",
            );
            const geometry = pixels
              .geometry()
              .filter(
                (g) =>
                  g.callOrdinal === 0 &&
                  g.segments.length === 1 &&
                  g.segments[0].x0 === 0.24 &&
                  g.segments[0].y0 === 0.485 &&
                  g.segments[0].x1 === 0.52 &&
                  g.segments[0].y1 === 0.53,
              );
            need(geometry.length === 1, "EXACT_SOURCE_MARKER");
            markerId = geometry[0].paintId;
            need(
              source.fnArray[geometry[0].operatorOrder] === pdfjs.OPS.constructPath,
              "ORIGINAL_MARKER_ORDER",
            );
            const last = proofs[1].at(-1),
              box = last.bbox;
            need(
              last.visible === true &&
                box[0] === 0.2265625 &&
                box[1] === 0.4921875 &&
                box[0] + box[2] === 0.2421875 &&
                box[1] + box[3] === 0.5078125,
              "FROZEN_ORIGINAL_INTRUSIVE_PROBE_PROOF",
            );
            pixels.assertCurrentSourceFonts();
            globalThis.__MARKER_SUPPORT_LIFETIME__ = {
              entry() {
                events.entries++;
              },
              beforeReserve() {
                events.reserves++;
                if (armed && mode.startsWith("reserve-") && !injected) {
                  injected = true;
                  throw needle;
                }
              },
              beforeQuery() {
                events.queryAttempts++;
              },
              afterQuery() {
                events.queryCompleted++;
                if (armed && mode === "abort" && !events.abortFired) {
                  events.abortFired = true;
                  callbacksAtAbort = events.callbacks;
                  controller.abort();
                }
              },
              callback() {
                events.callbacks++;
                if (armed && mode === "reentry" && !events.nestedThrew) {
                  const nested = thrown(() => pixels.inspectMarker(markerId, [tile]));
                  need(nested.threw, "NESTED_INSPECTION_REJECTED");
                  events.nestedThrew = true;
                }
                if (armed && mode.startsWith("callback-") && !injected) {
                  injected = true;
                  throw needle;
                }
              },
              internal(error) {
                events.internalCaught = true;
                events.internalSame = Object.is(error, needle);
              },
            };
            armed = true;
            const outer = thrown(() => {
              const reply = pixels.inspectMarker(markerId, [tile]);
              report.inspection = {
                status: reply.status,
                reason: reply.status === "verified" ? null : reply.reason,
              };
            });
            armed = false;
            report.outerThrew = outer.threw;
            report.outerSame = outer.threw && Object.is(outer.error, needle);
            report.outerError = outer.threw
              ? outer.error === undefined
                ? "undefined"
                : typeof outer.error?.message === "string"
                  ? outer.error.message
                  : "opaque-sentinel"
              : null;
            report.injected = injected;
            if (mode !== "control") {
              report.reuseRejected = thrown(() => pixels.inspectMarker(markerId, [tile])).threw;
              report.statsRevoked = thrown(() => {
                void pixels.stats;
              }).threw;
              report.callbacksAfterAbort =
                callbacksAtAbort < 0 ? null : events.callbacks - callbacksAtAbort;
            }
            report.events = { ...events };
          }
        } finally {
          delete globalThis.__MARKER_SUPPORT_LIFETIME__;
          if (bridge) {
            report.cleanup.retainedBeforeDispose = api.getPixelRegionStats(budget).retainedBytes;
            bridge.dispose();
            report.cleanup.retainedAfterDispose = api.getPixelRegionStats(budget).retainedBytes;
            report.cleanup.canvasesReleased =
              canvases.length === 2 && canvases.every((c) => c.width === 0 && c.height === 0);
            report.cleanup.contextsRestored = contexts.every((ctx) =>
              ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
                (key) => !Object.hasOwn(ctx, key),
              ),
            );
            if (pixels)
              report.cleanup.outputRevoked = thrown(() => {
                void pixels.finalFrameVerified;
              }).threw;
          }
          if (budget) api.disposePixelRegionBudget(budget);
          for (const canvas of canvases) canvas.width = canvas.height = 0;
          await loading?.destroy();
        }
        return report;
      },
      { mode, fixture, inputSha },
    );
    assert.deepEqual(denied, [], "LOOPBACK_GET_ALLOWLIST_ONLY");
    assert.deepEqual(errors, [], "NO_PAGE_ERRORS");
    if (mode !== "native") {
      assert.equal(report.passes, 2);
      assert.equal(report.proofCalls, 2);
      assert.equal(report.frames.length, 2);
      const expected = Buffer.from(original.frames[0], "base64");
      assert.equal(expected.length, 750 * 1050 * 4);
      for (const rgba of report.frames)
        assert.equal(
          Buffer.compare(Buffer.from(rgba, "base64"), expected),
          0,
          "FULL_ORIGINAL_RGBA_EXACT",
        );
      assert.equal(report.cleanup.retainedAfterDispose, 0);
      assert.equal(report.cleanup.canvasesReleased, true);
      assert.equal(report.cleanup.contextsRestored, true);
      assert.equal(report.cleanup.outputRevoked, true);
    }
    return report;
  } finally {
    await context.close();
  }
}

function invalidated(value) {
  assert.equal(value.events.entries, 1, "ACTUAL_NEW_HELPER_ENTERED");
  assert.equal(value.outerThrew, true, "OUTER_MUST_NOT_RETURN_VERIFIED");
  assert.notEqual(value.inspection?.status, "verified");
  assert.equal(value.reuseRejected, true);
  assert.equal(value.statsRevoked, true);
  assert.equal(value.cleanup.retainedBeforeDispose, 0, "FAULT_ALREADY_REVOKED_RETAINED_REGION");
}
test(
  "B7 native callback caught reentry poisons outer inspection and future reuse",
  { timeout: 90000 },
  async () => {
    const value = await readCase("reentry");
    invalidated(value);
    assert.equal(value.events.nestedThrew, true);
    assert.ok(value.events.callbacks > 0);
  },
);
test(
  "B7 native abort after the first support query forbids the next query",
  { timeout: 90000 },
  async () => {
    const value = await readCase("abort");
    invalidated(value);
    assert.equal(value.events.abortFired, true);
    assert.equal(value.events.queryCompleted, 1);
    assert.equal(value.callbacksAfterAbort, 0, "NO_CALLBACK_AFTER_SESSION_ABORT");
  },
);
test(
  "B7 native scratch/callback faults preserve internal and direct public error identity",
  { timeout: 180000 },
  async (t) => {
    for (const mode of [
      "reserve-sentinel",
      "reserve-undefined",
      "callback-sentinel",
      "callback-undefined",
    ]) {
      const value = await readCase(mode);
      invalidated(value);
      assert.equal(value.injected, true);
      assert.equal(value.events.internalCaught, true);
      assert.equal(value.events.internalSame, true);
      assert.equal(value.outerSame, true);
      if (mode.startsWith("reserve-")) {
        assert.equal(value.events.queryAttempts, 0);
        assert.equal(value.events.callbacks, 0);
      } else assert.ok(value.events.callbacks > 0, "REAL_INDEX_CALLBACK_FAULT");
      t.diagnostic(
        JSON.stringify({
          mode,
          events: value.events,
          outerError: value.outerError,
          directInspectBoundary: "identity-preserving rethrow",
          observePageNormalization: "NOT_EXERCISED_BY_POST_OBSERVE_FAULT",
        }),
      );
    }
  },
);
