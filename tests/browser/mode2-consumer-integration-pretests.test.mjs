import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, mkdir, rm, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { recordFixture, CANARIES } from "../fixtures/record-extract/corpus.mjs";
import { ruledRecordFixture } from "../fixtures/record-extract/ruled-corpus.mjs";

// Public synthetic document -> closed reader -> parser. No school or remote data.
const root = fileURLToPath(new URL("../../", import.meta.url));
// Independent Astra contract: docs/P8_MODE2_CONSUMER_PRETEST_PLAN.md.
// Observe real private consumer rows; never inject successful proof or skip a gate.
const consumerObservationPlugin = {
  name: "public-mode2-consumer-observation",
  enforce: "pre",
  transform(source, id) {
    if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/observed-read.ts")) return;
    const anchors = [
      [
        "glyph",
        "              if (\n                !row ||\n                (!row.verified && glyph.unicode.trim() && !composed) ||",
      ],
      ["pixels", "              if (\n                blank ||"],
    ];
    for (const [stage, anchor] of anchors) {
      assert.equal(source.split(anchor).length, 2, "exact consumer observation anchor");
      const observe = `
              if (row && !row.verified && (row.source.kind === "text-fill" || row.source.kind === "text-stroke")) {
                const group = output.pixels.glyphGroupContribution(row.source.paintId);
                const fill = row.source.kind === "text-fill" && output.pixels.composedText(row.source.paintId) === true;
                if (group === true && !fill) globalThis.__P8_CONSUMER_RECORD__?.({stage: ${JSON.stringify(stage)}, group, fill, blank, verified: row.verified, disturbed: row.disturbedAt !== null, clipLoss: row.clipLoss, sameColor: row.occludedSameColor, boundary: row.boundaryContact});
              }
`;
      source = source.replace(anchor, observe + anchor);
    }
    return { code: source, map: null };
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
    plugins: [consumerObservationPlugin],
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
for (const [name, native, curriculum] of [
  ["synthetic-native-mode2-small-2022.pdf", true, 2022],
  ["synthetic-native-mode2-small-covered-2022.pdf", true, 2022],
]) {
  test(`P8 mode2 closed reader consumes exact group evidence for ${name} without external requests`, async () => {
    const page = await browser.newPage();
    const errors = [],
      external = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) {
        external.push(url.origin);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public closed reader test</title>",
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
      const context = native ? ruledRecordFixture().context : recordFixture(curriculum).context;
      const value = await page.evaluate(
        async ({ name, context, native }) => {
          const { createObservedRecordReader } =
            await import("/lib/trace/record-extract/observed-read.ts");
          const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
          const assets = "/trace-pdfjs/6.3.289/";
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          globalThis.__P8_CONSUMER_HITS__ = [];
          globalThis.__P8_CONSUMER_RECORD__ = (row) => globalThis.__P8_CONSUMER_HITS__.push(row);
          const reader = createObservedRecordReader(document, pdfjs);
          const bytes = await (
            await fetch("/tests/fixtures/record-extract/pdf/" + name)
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
          let pdf;
          const renders = [],
            canvases = [],
            contexts = [];
          let destroyCalls = 0;
          try {
            pdf = await loading.promise;
            const getPage = pdf.getPage.bind(pdf),
              wrapped = new WeakSet();
            pdf.getPage = async (number) => {
              const current = await getPage(number);
              if (!wrapped.has(current)) {
                wrapped.add(current);
                const render = current.render.bind(current);
                current.render = (options) => {
                  renders.push(number);
                  canvases.push(options.canvas);
                  contexts.push(options.canvasContext);
                  return render(options);
                };
              }
              return current;
            };
            const destroy = typeof pdf.destroy === "function" ? pdf.destroy.bind(pdf) : undefined;
            pdf.destroy = (...args) => {
              destroyCalls++;
              return destroy?.(...args);
            };
            const result = await reader.read(
              pdf,
              { ...context, layoutVersion: "TRACE-auto-2" },
              new AbortController().signal,
            );
            await reader.destroy();
            await reader.destroy();
            return {
              result,
              consumerHits: [...globalThis.__P8_CONSUMER_HITS__],
              renders,
              pages: pdf.numPages,
              destroyCalls,
              nativeReleased: !native || canvases.every((c) => c.width === 0 && c.height === 0),
              methodsRestored: contexts.every((ctx) =>
                [
                  "fillText",
                  "strokeText",
                  "clip",
                  "save",
                  "restore",
                  "letterSpacing",
                  "wordSpacing",
                ].every((key) => !Object.hasOwn(ctx, key)),
              ),
            };
          } finally {
            await reader.destroy();
            await loading.destroy();
            delete globalThis.__P8_CONSUMER_RECORD__;
            delete globalThis.__P8_CONSUMER_HITS__;
          }
        },
        { name, context, native },
      );
      assert.equal(value.result.identity, "matched");
      assert.equal(value.destroyCalls, 0, "PDF ownership stays with browser session");
      assert.equal(value.nativeReleased, true);
      assert.equal(value.methodsRestored, true);
      assert.deepEqual(
        value.renders,
        Array.from({ length: value.pages }, (_, i) => (native ? [i + 1, i + 1] : [i + 1])).flat(),
        "native pages use two observed passes; legacy pages use one render",
      );
      if (name.includes("covered")) {
        assert.ok(
          value.result.issues.some(
            (issue) => issue.code === "UNSUPPORTED_CONTENT" && issue.severity === "blocking",
          ),
        );
        assert.equal(value.result.data.grades.length, 0);
      } else if (native) {
        assert.ok(
          value.consumerHits.some(
            (r) =>
              r.stage === "glyph" &&
              r.group &&
              !r.fill &&
              !r.blank &&
              !r.verified &&
              !r.clipLoss &&
              !r.sameColor &&
              !r.boundary,
          ),
          "NATIVE PREMISE: first reader predicate sees unverified exact member group with no fill-only proof",
        );
        assert.deepEqual(
          value.result.data.grades.map((row) => row.rawScore),
          name.includes("empty") ? [90, 82, null] : [90, 82, null, null],
        );
        assert.deepEqual(
          value.result.data.attendance.map((row) => row.schoolDays),
          [190, 110],
        );
        assert.ok(
          value.consumerHits.some((r) => r.stage === "pixels" && r.group && !r.fill && !r.blank),
          "both reader predicates must actually consume native mode2 members",
        );
      } else assert.ok(value.result.data.grades.length > 0);
      for (const secret of Object.values(CANARIES))
        assert.equal(JSON.stringify(value.result).includes(secret), false);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
}
