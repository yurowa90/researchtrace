// RP6 independent public-source pretest. Browser execution belongs to root.
// baseline-red uses raw product bytes: accepted mismatches must fail the final
// rejection assertion, after producer/native prerequisites. API absence in the
// default candidate mode is a setup RED, never evidence of a behavior RED.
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
  SINGLE_FILL_SHA256,
  singleFillFixture,
} from "../fixtures/record-extract/single-fill-preflight-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const bridgePath = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
const bridgeSHA = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const assets = "/trace-pdfjs/6.3.289/";
const fixture = "/tests/fixtures/record-extract/pdf/" + singleFillFixture("apart").filename;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const mode = process.env.P8_MARKER_SOURCE_PROOF_MODE ?? "candidate";
const controls = ["original", "equal-clone", "zero-control"];
const newMismatches = ["row-order", "bbox-x", "bbox-y", "bbox-width", "bbox-height", "signed-zero"];
// These were already refused by the original layout consumer. They protect the
// old rejection behavior; they do not establish the new equality barrier.
const legacyMismatches = ["length-drop", "length-add", "order", "visible"];
let server, browser, cache, origin, zodPrefix, candidate, native;

before(async () => {
  assert.ok(["candidate", "baseline-red"].includes(mode), "EXPLICIT_PROOF_TEST_MODE");
  const raw = await readFile(bridgePath, "utf8");
  assert.equal(hash(raw), bridgeSHA, "FROZEN_RAW_BRIDGE");
  assert.equal(hash(await readFile(resolve(root, fixture.slice(1)))), SINGLE_FILL_SHA256.apart);
  assert.equal(
    hash(await readFile(resolve(root, "public/trace-pdfjs/6.3.289/pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  if (mode === "candidate") {
    let api;
    try {
      api = await import("../../scripts/p8-marker-source-proof-candidate.mjs");
    } catch (cause) {
      throw new Error("MARKER_SOURCE_PROOF_CANDIDATE_API_ABSENT_PREMISE_RED", { cause });
    }
    assert.equal(typeof api.createMarkerSourceProofCandidate, "function", "CANDIDATE_API_REQUIRED");
    const off = await api.createMarkerSourceProofCandidate({ root });
    assert.equal(
      await off.transform.call({}, raw, bridgePath),
      undefined,
      "DEFAULT_OFF_RAW_IDENTITY",
    );
    candidate = await api.createMarkerSourceProofCandidate({ root, enabled: true });
    assert.equal(typeof candidate.assertApplied, "function");
  }
  zodPrefix = await viteZodPrefix(root);
  cache = await mkdtemp(resolve(tmpdir(), "marker-source-proof-"));
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    plugins: candidate ? [candidate] : [],
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
  native = await readCase("native"); // Independent page; TRACE requests denied.
  assert.equal(native.frames.length, 1, "ORIGINAL_NATIVE_COMPLETED");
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

async function readCase(kind) {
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
          body: "<!doctype html><title>Public source-proof parity</title>",
        });
      if (
        url.pathname === fixture ||
        url.pathname.startsWith(assets) ||
        (kind !== "native" &&
          (url.pathname.startsWith("/lib/trace/") || url.pathname.startsWith(zodPrefix)))
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const result = await page.evaluate(
      async ({ kind, fixture, expected }) => {
        const need = (ok, label) => {
          if (!ok) throw new Error("PREMISE_" + label);
        };
        const digest = async (bytes) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("");
        const frame = (ctx) => {
          const bytes = ctx.getImageData(0, 0, 750, 1050).data,
            chunks = [];
          for (let i = 0; i < bytes.length; i += 32768)
            chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
          return btoa(chunks.join(""));
        };
        const sameRow = (a, b) =>
          a.order === b.order &&
          a.visible === b.visible &&
          a.bbox.length === b.bbox.length &&
          a.bbox.every((v, i) => Object.is(v, b.bbox[i]));
        const sameRows = (a, b) => a.length === b.length && a.every((v, i) => sameRow(v, b[i]));
        const validBox = (b) =>
          Array.isArray(b) &&
          b.length === 4 &&
          b.every(Number.isFinite) &&
          b[0] >= 0 &&
          b[1] >= 0 &&
          b[2] > 0 &&
          b[3] > 0 &&
          b[0] + b[2] <= 1 &&
          b[1] + b[3] <= 1;
        let api,
          bridge,
          budget,
          loading,
          pixels,
          passes = 0,
          proofCalls = 0,
          first;
        const canvases = [],
          contexts = [],
          proofs = [];
        const report = {
          kind,
          frames: [],
          cleanup: {},
          accepted: false,
          error: null,
          proofChecks: [],
        };
        try {
          if (kind !== "native") {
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
          }
          const assets = "/trace-pdfjs/6.3.289/",
            pdfjs = await import(assets + "pdf.mjs");
          need(pdfjs.version === "6.3.289", "PDFJS_VERSION");
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const response = await fetch(fixture);
          need(response.ok, "FIXTURE_FETCH");
          const bytes = await response.arrayBuffer();
          need((await digest(bytes)) === expected, "FIXTURE_SHA");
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
          need(doc.numPages === 1, "ONE_PAGE");
          const pdfPage = await doc.getPage(1),
            viewport = pdfPage.getViewport({ scale: 1 });
          need(viewport.width === 750 && viewport.height === 1050, "FIXED_GRID");
          if (kind === "native") {
            const canvas = document.createElement("canvas");
            canvases.push(canvas);
            canvas.width = 750;
            canvas.height = 1050;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            await pdfPage.render({
              canvas,
              canvasContext: ctx,
              viewport,
              background: "rgb(255,255,255)",
            }).promise;
            report.frames.push(frame(ctx));
          } else {
            const raw = await pdfPage.getOperatorList();
            // Normal font-reference readiness only: no raw font bytes, glyph data,
            // operator edits, native-call substitution or observer instrumentation.
            const refs = [
              ...new Set(
                raw.fnArray.flatMap((op, i) =>
                  op === pdfjs.OPS.setFont ? [raw.argsArray[i][0]] : [],
                ),
              ),
            ];
            await Promise.all(
              refs.map((ref) => new Promise((done) => pdfPage.commonObjs.get(ref, done))),
            );
            const source = api.snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
            const controller = new AbortController();
            const replay = api.createPinnedPageReplay({
              signal: controller.signal,
              page: pdfPage,
              source,
              OPS: pdfjs.OPS,
              viewport,
            });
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
                resolveFont: (ref) => pdfPage.commonObjs.get(ref),
                render({ canvas, context, operationsFilter }) {
                  const pass = passes++;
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
                  const pass = proofCalls++;
                  need(pass < 2 && report.frames.length === pass + 1, "NATIVE_BEFORE_PRODUCER");
                  const collected =
                    api.collectPageStructure(
                      source,
                      { page: 1, width: 750, height: 1050, transform: viewport.transform },
                      pdfjs.OPS,
                      replay.getRecordedBBoxes(),
                      { sourceRules: true },
                    ).textPaints ?? [];
                  need(
                    collected.length === 2 &&
                      collected.every(
                        (p) => Number.isInteger(p.order) && p.visible === true && validBox(p.bbox),
                      ),
                    "ORIGINAL_TWO_VALID_PROOFS",
                  );
                  const rows =
                    kind === "original"
                      ? collected
                      : collected.map((p) => ({ ...p, bbox: [...p.bbox] }));
                  // The signed-zero pair uses an explicitly disclosed common
                  // envelope in BOTH passes. Its positive extent still contains
                  // the original proof, so the old valid-box/intersection guards hold.
                  if (kind === "zero-control" || kind === "signed-zero") {
                    rows[0].bbox[2] += rows[0].bbox[0];
                    rows[0].bbox[0] = +0;
                  }
                  if (pass === 0) first = rows.map((p) => ({ ...p, bbox: [...p.bbox] }));
                  else {
                    need(sameRows(first, rows), "UNMUTATED_PRODUCER_PARITY");
                    if (kind === "row-order") rows.reverse();
                    if (kind.startsWith("bbox-")) {
                      const slot = { "bbox-x": 0, "bbox-y": 1, "bbox-width": 2, "bbox-height": 3 }[
                        kind
                      ];
                      rows[0].bbox[slot] += 1e-8;
                      need(
                        rows[0].bbox.filter((v, i) => !Object.is(v, first[0].bbox[i])).length === 1,
                        "ONE_BBOX_VALUE_CHANGED",
                      );
                    }
                    if (kind === "signed-zero") {
                      rows[0].bbox[0] = -0;
                      need(
                        Object.is(first[0].bbox[0], +0) && Object.is(rows[0].bbox[0], -0),
                        "ZERO_BITS_DIFFER",
                      );
                    }
                    if (kind === "length-drop") rows.pop();
                    if (kind === "length-add") rows.push({ ...rows[0], bbox: [...rows[0].bbox] });
                    if (kind === "order")
                      [rows[0].order, rows[1].order] = [rows[1].order, rows[0].order];
                    if (kind === "visible") rows[0].visible = false;
                    const equal = sameRows(first, rows);
                    need(
                      equal === ["original", "equal-clone", "zero-control"].includes(kind),
                      "EXACT_PARITY_MUTATION",
                    );
                    if (kind === "equal-clone")
                      need(
                        proofs[0] !== rows &&
                          proofs[0].every((p, i) => p !== rows[i] && p.bbox !== rows[i].bbox),
                        "EQUAL_CONTENT_DISTINCT_OBJECTS",
                      );
                    report.mismatchReached = !equal;
                  }
                  need(
                    rows.every((p) => validBox(p.bbox)),
                    "MUTATED_BOX_STILL_VALID",
                  );
                  report.proofChecks.push({ pass, length: rows.length, validBoxes: true });
                  proofs.push(rows);
                  return rows;
                },
              });
              pixels = output.pixels;
              report.accepted = true;
              report.finalFrameVerified = pixels.finalFrameVerified;
              report.output = JSON.stringify({
                glyphs: output.glyphs,
                layoutItems: output.layoutItems,
                assessments: pixels.assessments,
              });
            } catch (error) {
              report.error = { name: error?.name, message: error?.message };
            }
          }
        } finally {
          report.passes = passes;
          report.proofCalls = proofCalls;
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
            if (pixels) {
              try {
                void pixels.finalFrameVerified;
                report.cleanup.outputRevoked = false;
              } catch {
                report.cleanup.outputRevoked = true;
              }
            }
          }
          if (budget) api.disposePixelRegionBudget(budget);
          for (const canvas of canvases) canvas.width = canvas.height = 0;
          await loading?.destroy();
        }
        return report;
      },
      { kind, fixture, expected: SINGLE_FILL_SHA256.apart },
    );
    assert.deepEqual(denied, [], "LOCAL_PUBLIC_GET_ONLY");
    assert.deepEqual(errors, [], "NO_PAGE_ERRORS");
    if (kind !== "native" && candidate) candidate.assertApplied();
    return result;
  } finally {
    await context.close();
  }
}

let originalOutput;
for (const kind of [...controls, ...newMismatches, ...legacyMismatches])
  test(
    `RP6 ${controls.includes(kind) ? "control" : legacyMismatches.includes(kind) ? "existing rejection" : "new equality barrier"}: ${kind}`,
    { timeout: 50000 },
    async (t) => {
      const result = await readCase(kind);
      // These prerequisites precede every rejection assertion. A render/setup or
      // pass0 producer failure can never masquerade as successful tamper rejection.
      assert.equal(result.passes, 2, "TWO_NATIVE_RENDER_INVOCATIONS");
      assert.equal(result.proofCalls, 2, "PASS1_PRODUCER_REACHED");
      assert.equal(result.proofChecks.length, 2, "BOTH_PRODUCERS_RETURNED_VALID_SHAPE");
      assert.equal(result.frames.length, 2, "BOTH_NATIVE_RENDERS_COMPLETED");
      const expected = Buffer.from(native.frames[0], "base64");
      assert.equal(expected.length, 750 * 1050 * 4);
      for (const rgba of result.frames)
        assert.ok(Buffer.from(rgba, "base64").equals(expected), "FULL_ORIGINAL_RGBA_EXACT");
      assert.equal(result.cleanup.retainedAfterDispose, 0);
      assert.equal(result.cleanup.canvasesReleased, true);
      assert.equal(result.cleanup.contextsRestored, true);
      t.diagnostic(
        JSON.stringify({
          mode,
          kind,
          accepted: result.accepted,
          error: result.error,
          proofChecks: result.proofChecks,
          mismatchReached: result.mismatchReached,
        }),
      );
      if (controls.includes(kind)) {
        assert.equal(result.error, null, "CONTROL_HAS_NO_ERROR");
        assert.equal(result.accepted, true, "CONTROL_ACCEPTED");
        assert.equal(result.finalFrameVerified, true);
        assert.equal(result.cleanup.outputRevoked, true);
        if (kind === "original") originalOutput = result.output;
        else {
          assert.equal(typeof originalOutput, "string", "ORIGINAL_CONTROL_REQUIRED_FOR_COMPARISON");
          assert.equal(result.output, originalOutput, "CONTENT_EQUAL_CONTROL_OUTPUT");
        }
      } else {
        assert.equal(result.mismatchReached, true, "EXACT_MISMATCH_RETURNED");
        if (mode === "baseline-red" && newMismatches.includes(kind)) {
          assert.equal(result.error, null, "RAW_ACCEPTANCE_REQUIRED_BEFORE_BEHAVIOR_RED");
          assert.equal(result.accepted, true, "RAW_MISMATCH_ACCEPTED_PREMISE");
          assert.equal(result.finalFrameVerified, true);
          assert.equal(typeof originalOutput, "string", "ORIGINAL_CONTROL_REQUIRED_FOR_COMPARISON");
          assert.equal(result.output, originalOutput, "RAW_OUTPUT_UNCHANGED");
        }
        assert.equal(result.accepted, false, "RP6_SOURCE_PROOF_MISMATCH_ACCEPTED_RED");
        assert.deepEqual(
          result.error,
          { name: "Error", message: "PDF_TWO_PASS_PIXELS_NOT_VERIFIED" },
          "EXACT_BRIDGE_REJECTION",
        );
        assert.equal(result.cleanup.retainedBeforeDispose, 0, "FAILED_PROOF_RETAINS_NOTHING");
      }
    },
  );
