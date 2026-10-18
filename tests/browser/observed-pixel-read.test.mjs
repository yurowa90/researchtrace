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
    if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/parse.ts")) return;
    const entry =
      "export function parseRecord(pages: readonly TextPage[], context: ParseContext): ParseResult {";
    assert.equal(source.split(entry).length, 2);
    return {
      code: source.replace(entry, entry + "\n globalThis.__TRACE_PIXEL_TEST_PAGES__ = pages;"),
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
test("closed native reader issues page-bound pixel evidence and revokes it on destroy", async () => {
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
    const result = await page.evaluate(async (context) => {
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
        const parsed = await reader.read(
          pdf,
          { ...context, layoutVersion: "TRACE-auto-2" },
          new AbortController().signal,
        );
        const pages = globalThis.__TRACE_PIXEL_TEST_PAGES__;
        const original = pages?.[0];
        const ink = original && requireObservedInk(original);
        const proof = ink?.pixels;
        const assessments = proof?.assessments();
        const cloneRejected = !!original && requireObservedInk({ ...original }) === undefined;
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
          identity: parsed.identity,
          registered: !!ink,
          cloneRejected,
          present: !!proof,
          assessments: assessments?.map((row) => ({ paintId: row.paintId, kind: row.source.kind })),
          revoked,
        };
      } finally {
        await reader.destroy();
        await loading.destroy();
      }
    }, ruledRecordFixture().context);
    assert.equal(result.identity, "matched");
    assert.equal(result.registered, true, "positive control uses the real private reader registry");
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
