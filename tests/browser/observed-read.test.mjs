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
const parseFailureCanary = "TEST_ONLY_PARSE_EXCEPTION_CONTENT_MUST_NOT_ESCAPE";
// Test-server-only fault injection at the real parser entry; never a product seam
// or a way to register observed proof. All normal tests leave the flag absent.
const parseFailurePlugin = {
  name: "synthetic-observed-parser-failure",
  enforce: "pre",
  transform(source, id) {
    if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/parse.ts")) return;
    const entry =
      "export function parseRecord(pages: readonly TextPage[], context: ParseContext): ParseResult {";
    assert.equal(
      source.split(entry).length,
      2,
      "fault injection must match exactly one parser entry",
    );
    return {
      code: source.replace(
        entry,
        entry +
          `
  if (globalThis.__TRACE_SYNTHETIC_PARSE_FAILURE__ === true ||
      globalThis.__TRACE_SYNTHETIC_PARSE_FAILURE__ === "PDF_INK_GEOMETRY_LIMIT") {
    globalThis.__TRACE_SYNTHETIC_PARSE_FAILURE_HITS__ =
      (globalThis.__TRACE_SYNTHETIC_PARSE_FAILURE_HITS__ ?? 0) + 1;
    throw new Error(globalThis.__TRACE_SYNTHETIC_PARSE_FAILURE__ === true
      ? ${JSON.stringify(parseFailureCanary)} : "PDF_INK_GEOMETRY_LIMIT");
  }
`,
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
for (const [name, native, curriculum] of [
  ["synthetic-native-2022.pdf", true, 2022],
  ["synthetic-native-empty-liberal-2022.pdf", true, 2022],
  ["synthetic-native-ink-gap.pdf", true, 2022],
  ["synthetic-native-ink-cover.pdf", true, 2022],
  ["synthetic-2015.pdf", false, 2015],
  ["synthetic-2022.pdf", false, 2022],
]) {
  test(`P8 closed reader preserves public ${name} without external requests`, async () => {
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
      if (name.includes("ink-cover")) {
        assert.ok(
          value.result.issues.some(
            (issue) => issue.code === "UNSUPPORTED_CONTENT" && issue.severity === "blocking",
          ),
        );
        assert.equal(value.result.data.grades.length, 0);
        assert.equal(value.result.data.activities.length, 0);
      } else if (native) {
        assert.deepEqual(
          value.result.data.grades.map((row) => row.rawScore),
          name.includes("empty") ? [90, 82, null] : [90, 82, null, null],
        );
        assert.deepEqual(
          value.result.data.attendance.map((row) => row.schoolDays),
          [190, 110],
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

// The limit case tests fixed-code preservation at parse entry, not actual geometry
// budget exhaustion; the pure geometry and reader budget tests cover that separately.
for (const [name, failureFlag, expectedCode] of [
  [
    "canonical reader parse-entry failure returns only the fixed parse-stage code",
    true,
    "PDF_OBSERVED_PARSE_FAILED",
  ],
  [
    "canonical reader preserves a fixed geometry limit thrown at parse entry",
    "PDF_INK_GEOMETRY_LIMIT",
    "PDF_INK_GEOMETRY_LIMIT",
  ],
]) {
  test(name, async () => {
    const page = await browser.newPage();
    const errors = [],
      blocked = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) {
        blocked.push(url.origin);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public parser failure test</title>",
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
        allowed.some((prefix) => url.pathname.startsWith(prefix))
      )
        return route.continue();
      blocked.push(url.pathname);
      return route.abort();
    });
    try {
      await page.goto(origin);
      const value = await page.evaluate(
        async ({ context, failureFlag }) => {
          const { createObservedRecordReader } =
            await import("/lib/trace/record-extract/observed-read.ts");
          const assets = "/trace-pdfjs/6.3.289/";
          const pdfjs = await import(assets + "pdf.mjs");
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const reader = createObservedRecordReader(document, pdfjs);
          const bytes = new Uint8Array(
            await (
              await fetch("/tests/fixtures/record-extract/pdf/synthetic-2022.pdf")
            ).arrayBuffer(),
          );
          const loading = pdfjs.getDocument({
            data: bytes,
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
            globalThis.__TRACE_SYNTHETIC_PARSE_FAILURE__ = failureFlag;
            globalThis.__TRACE_SYNTHETIC_PARSE_FAILURE_HITS__ = 0;
            let caught;
            try {
              await reader.read(
                pdf,
                { ...context, layoutVersion: "TRACE-auto-2" },
                new AbortController().signal,
              );
            } catch (error) {
              caught = error;
            }
            await reader.destroy();
            await reader.destroy();
            return {
              hits: globalThis.__TRACE_SYNTHETIC_PARSE_FAILURE_HITS__,
              rejected: caught instanceof Error,
              message: caught?.message,
              string: String(caught),
              stack: caught?.stack,
              json: JSON.stringify(caught),
              hasCause: caught?.cause !== undefined,
            };
          } finally {
            delete globalThis.__TRACE_SYNTHETIC_PARSE_FAILURE__;
            delete globalThis.__TRACE_SYNTHETIC_PARSE_FAILURE_HITS__;
            try {
              await reader.destroy();
            } finally {
              await loading.destroy();
            }
          }
        },
        { context: recordFixture(2022).context, failureFlag },
      );
      assert.equal(
        value.hits,
        1,
        "real canonical read must reach the injected parse entry exactly once",
      );
      assert.equal(value.rejected, true);
      assert.equal(value.message, expectedCode);
      assert.equal(value.hasCause, false);
      assert.equal(JSON.stringify(value).includes(parseFailureCanary), false);
      assert.deepEqual(errors, []);
      assert.deepEqual(blocked, []);
    } finally {
      await page.close();
    }
  });
}

test("public ink-gap fixture keeps native pixels while cover fixture changes them", async () => {
  const page = await browser.newPage();
  try {
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) return route.abort();
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public fixture pixel oracle</title>",
        });
      return ["/trace-pdfjs/6.3.289/", "/tests/fixtures/record-extract/pdf/"].some((prefix) =>
        url.pathname.startsWith(prefix),
      )
        ? route.continue()
        : route.abort();
    });
    await page.goto(origin);
    const value = await page.evaluate(async () => {
      const assets = "/trace-pdfjs/6.3.289/",
        pdfjs = await import(assets + "pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const pixels = [],
        texts = [];
      for (const name of [
        "synthetic-native-2022.pdf",
        "synthetic-native-ink-gap.pdf",
        "synthetic-native-ink-cover.pdf",
      ]) {
        const data = new Uint8Array(
          await (await fetch("/tests/fixtures/record-extract/pdf/" + name)).arrayBuffer(),
        );
        const loading = pdfjs.getDocument({
          data,
          verbosity: 0,
          isEvalSupported: false,
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          standardFontDataUrl: assets + "standard_fonts/",
          wasmUrl: assets + "wasm/",
        });
        const canvas = document.createElement("canvas");
        try {
          const pdf = await loading.promise,
            sourcePage = await pdf.getPage(2),
            viewport = sourcePage.getViewport({ scale: 1 });
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext("2d");
          await sourcePage.render({ canvas, canvasContext: context, viewport }).promise;
          pixels.push(context.getImageData(0, 0, canvas.width, canvas.height).data);
          texts.push(
            (await sourcePage.getTextContent()).items
              .filter((i) => "str" in i)
              .map((i) => i.str)
              .join(""),
          );
        } finally {
          canvas.width = 0;
          canvas.height = 0;
          await loading.destroy();
        }
      }
      const differences = pixels
        .slice(1)
        .map((image) =>
          image.reduce((count, channel, i) => count + Number(channel !== pixels[0][i]), 0),
        );
      return { differences, sameText: texts.every((text) => text === texts[0]) };
    });
    assert.equal(value.sameText, true, "opaque paint changes no selectable text");
    assert.equal(value.differences[0], 0, "gap rectangle conceals no native rendered glyph ink");
    assert.ok(value.differences[1] > 0, "cover rectangle actually changes rendered text pixels");
  } finally {
    await page.close();
  }
});
