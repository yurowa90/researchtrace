import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, mkdir, rm, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { ruledRecordFixture } from "../fixtures/record-extract/ruled-corpus.mjs";

// Public synthetic document -> closed reader -> parser. No school or remote data.
const root = fileURLToPath(new URL("../../", import.meta.url));
// Test-server-only capture of the parser's already registered page objects.
// It cannot register evidence or grant product capabilities.
const parseFailurePlugin = {
  name: "synthetic-pixel-page-capture",
  enforce: "pre",
  transform(source, id) {
    if (id.split("?")[0] === resolve(root, "lib/trace/record-extract/observed-read.ts")) {
      const anchor = "pages.push(textPage);";
      assert.equal(source.split(anchor).length, 2);
      return {
        code: source.replace(
          anchor,
          anchor + "\n globalThis.__TRACE_EARLY_PIXEL_PAGES__?.(textPage);",
        ),
        map: null,
      };
    }
    if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/parse.ts")) return;
    const entry =
      "export function parseRecord(pages: readonly TextPage[], context: ParseContext): ParseResult {";
    assert.equal(source.split(entry).length, 2);
    return {
      code: source.replace(
        entry,
        entry +
          '\n globalThis.__TRACE_PIXEL_TEST_PAGES__ = pages; globalThis.__TRACE_PIXEL_PARSE_CAPTURE__?.(pages); if (globalThis.__TRACE_PIXEL_PARSE_FAIL__) throw new Error("SYNTHETIC_PARSE_FAILURE");',
      ),
      map: null,
    };
  },
};
let server, browser, origin, cache, dependencyPrefix;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  dependencyPrefix = "/@fs" + (await realpath(resolve(root, "node_modules"))) + "/";
  cache = await mkdtemp(resolve(root, "work/observed-read-browser-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [parseFailurePlugin],
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});
for (const mode of [
  "normal",
  "parse-failure",
  "partial-failure",
  "early-abort",
  "invalid-callback",
])
  test("closed native reader pixel capability: " + mode, async () => {
    const page = await browser.newPage();
    const external = [];
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) {
        external.push(url.origin);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public pixel owner contract</title>",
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
      return url.pathname.startsWith(dependencyPrefix) ||
        allowed.some((prefix) => url.pathname.startsWith(prefix))
        ? route.continue()
        : route.abort();
    });
    try {
      await page.goto(origin);
      const result = await page.evaluate(
        async ({ context, mode }) => {
          const { createObservedRecordReader, requireObservedInk } =
            await import("/lib/trace/record-extract/observed-read.ts");
          const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
          const assets = "/trace-pdfjs/6.3.289/";
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const reader = createObservedRecordReader(document, pdfjs);
          const bytes = await (
            await fetch("/tests/fixtures/record-extract/pdf/synthetic-native-2022.pdf")
          ).arrayBuffer();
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
          try {
            const pdf = await loading.promise;
            const controller = new AbortController();
            const early = [];
            let capturedProof,
              parseReached = false;
            globalThis.__TRACE_PIXEL_PARSE_FAIL__ = mode === "parse-failure";
            globalThis.__TRACE_EARLY_PIXEL_PAGES__ = (p) => {
              let rejected = false;
              try {
                rejected = requireObservedInk(p) === undefined;
              } catch {
                rejected = true;
              }
              early.push(rejected);
              if (mode === "early-abort") controller.abort();
            };
            globalThis.__TRACE_PIXEL_PARSE_CAPTURE__ = (pages) => {
              parseReached = true;
              capturedProof = requireObservedInk(pages[0])?.pixels;
            };
            const getPage = pdf.getPage.bind(pdf);
            let secondPageReached = false;
            if (mode === "partial-failure")
              pdf.getPage = async (number) => {
                if (number === 2) {
                  secondPageReached = true;
                  throw Error("SYNTHETIC_SECOND_PAGE_FAILURE");
                }
                return getPage(number);
              };
            let parsed, readError;
            try {
              parsed = await reader.read(
                pdf,
                { ...context, layoutVersion: "TRACE-auto-2" },
                controller.signal,
              );
            } catch (error) {
              readError = error.message;
            }
            const pages = globalThis.__TRACE_PIXEL_TEST_PAGES__;
            const original = pages?.[0];
            const rejectCall = (fn) => {
              try {
                fn();
                return false;
              } catch {
                return true;
              }
            };
            if (mode !== "normal" && mode !== "invalid-callback") {
              const proofPresentBeforeFailure = !!capturedProof;
              const revoked =
                !capturedProof ||
                [
                  () => capturedProof.assessments(),
                  () => capturedProof.visit([0, 0, 1, 1], "clipped", () => {}),
                  () => capturedProof.stats,
                ].every(rejectCall);
              const registryRevoked = !original || rejectCall(() => requireObservedInk(original));
              await reader.destroy();
              return {
                failed: !!readError,
                readError,
                early,
                parseReached,
                secondPageReached,
                proofPresentBeforeFailure,
                revoked,
                registryRevoked,
              };
            }
            if (readError) throw Error(readError);
            const ink = original && requireObservedInk(original);
            const proof = ink?.pixels;
            if (mode === "invalid-callback") {
              if (!proof || parsed.identity !== "matched")
                throw Error("REAL_PIXEL_READER_REQUIRED");
              // Find an actually empty query; never infer emptiness from layout bbox.
              let emptyRect;
              for (let y = 0; y < 8 && !emptyRect; y++) {
                for (let x = 0; x < 8 && !emptyRect; x++) {
                  const rect = [x / 8, y / 8, 1 / 512, 1 / 512];
                  let hits = 0;
                  proof.visit(rect, "clipped", () => {
                    hits++;
                  });
                  if (hits === 0) emptyRect = rect;
                }
              }
              if (!emptyRect) throw Error("PUBLIC_FIXTURE_HAS_NO_TESTED_EMPTY_REGION");
              let controlHits = 0;
              proof.visit(emptyRect, "clipped", () => {
                controlHits++;
              });
              const invalidRejected = rejectCall(() => proof.visit(emptyRect, "clipped", null));
              const assessmentsRevoked = rejectCall(() => proof.assessments());
              const statsRevoked = rejectCall(() => proof.stats);
              return {
                identity: parsed.identity,
                controlHits,
                invalidRejected,
                assessmentsRevoked,
                statsRevoked,
              };
            }
            const assessments = proof?.assessments();
            const cloneRejected = !!original && requireObservedInk({ ...original }) === undefined;
            const hits = [];
            if (proof) proof.visit([0, 0, 1, 1], "clipped", (id) => hits.push(id));
            const regionRetained = proof?.stats.regionRetainedBytes;
            const sourceBound =
              !!assessments &&
              hits.length > 0 &&
              new Set(hits).size === hits.length &&
              hits.every((id) =>
                assessments.some((a) => a.paintId === id && a.source.paintId === id),
              );
            const forged = { ...original, textInk: { pixels: proof } };
            const forgedRejected = rejectCall(() => requireObservedInk(forged));
            await reader.destroy();
            let revoked = false;
            if (proof) {
              try {
                proof.assessments();
              } catch {
                revoked = true;
              }
            }
            return {
              early,
              sourceBound,
              regionRetained,
              forgedRejected,
              visitRevoked:
                !!proof && rejectCall(() => proof.visit([0, 0, 1, 1], "clipped", () => {})),
              statsRevoked: !!proof && rejectCall(() => proof.stats),
              identity: parsed.identity,
              registered: !!ink,
              cloneRejected,
              present: !!proof,
              assessments: assessments?.map((row) => ({
                paintId: row.paintId,
                kind: row.source.kind,
              })),
              revoked,
            };
          } finally {
            await reader.destroy();
            await loading.destroy();
          }
        },
        { context: ruledRecordFixture().context, mode },
      );
      if (mode === "invalid-callback") {
        assert.equal(result.identity, "matched");
        assert.equal(result.controlHits, 0, "positive control queried an actual empty region");
        assert.equal(
          result.invalidRejected,
          true,
          "null callback must reject even without paint hits",
        );
        assert.equal(result.assessmentsRevoked, true);
        assert.equal(result.statsRevoked, true);
        assert.deepEqual(external, []);
        return;
      }
      if (mode !== "normal" && mode !== "invalid-callback") {
        assert.equal(result.failed, true, JSON.stringify(result));
        assert.ok(result.early.length > 0, "at least one real page completed before failure");
        assert.ok(result.early.every(Boolean), "no early page is privately registered");
        assert.equal(result.revoked, true);
        assert.equal(result.registryRevoked, true);
        if (mode === "parse-failure") {
          assert.equal(result.parseReached, true);
          assert.equal(
            result.proofPresentBeforeFailure,
            true,
            "failure must revoke an actually issued capability",
          );
        } else assert.equal(result.parseReached, false);
        if (mode === "partial-failure") assert.equal(result.secondPageReached, true);
        assert.deepEqual(external, []);
        return;
      }
      assert.ok(result.early.length > 0 && result.early.every(Boolean));
      assert.equal(result.sourceBound, true);
      assert.ok(result.regionRetained > 0);
      assert.equal(result.forgedRejected, true);
      assert.equal(result.visitRevoked, true);
      assert.equal(result.statsRevoked, true);
      assert.equal(result.identity, "matched");
      assert.equal(
        result.registered,
        true,
        "positive control uses the real private reader registry",
      );
      assert.equal(result.cloneRejected, true);
      assert.equal(
        result.present,
        true,
        "native reader must provide privately issued pixel evidence",
      );
      assert.ok(result.assessments.length > 0);
      assert.equal(
        new Set(result.assessments.map((row) => row.paintId)).size,
        result.assessments.length,
      );
      assert.ok(result.assessments.some((row) => row.kind.startsWith("text-")));
      assert.ok(result.assessments.some((row) => row.kind.startsWith("geometry-")));
      assert.equal(result.revoked, true);
      assert.deepEqual(external, []);
    } finally {
      await page.close();
    }
  });
