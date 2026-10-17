// Public synthetic canvas fixtures only; no records. RED until pixel-observer.ts implements the P8 contract.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, r;
let external = 0;

// Public synthetic PDF only.
const body = async () => {
  const P = await import("/lib/trace/record-extract/pixel-observer.ts");
  const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
  const assets = "/trace-pdfjs/6.3.289/";
  pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
  const data = new Uint8Array(
    await (
      await fetch("/tests/fixtures/record-extract/pdf/synthetic-native-2022.pdf")
    ).arrayBuffer(),
  );
  const loading = pdfjs.getDocument({
    data,
    fontExtraProperties: true,
    isEvalSupported: false,
    verbosity: 0,
    standardFontDataUrl: assets + "standard_fonts/",
    cMapUrl: assets + "cmaps/",
    cMapPacked: true,
    wasmUrl: assets + "wasm/",
  });
  try {
    const page = await (await loading.promise).getPage(1),
      viewport = page.getViewport({ scale: 1 });
    const make = () => {
      const canvas = Object.assign(document.createElement("canvas"), {
        width: Math.ceil(viewport.width),
        height: Math.ceil(viewport.height),
      });
      return { canvas, context: canvas.getContext("2d", { willReadFrequently: true }) };
    };
    const read = (c) => c.getImageData(0, 0, c.canvas.width, c.canvas.height).data;
    const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const base = make();
    await page.render({ canvas: base.canvas, canvasContext: base.context, viewport }).promise;
    const expected = read(base.context);
    const observed = async (abortAt) => {
      const run = make(),
        controller = new AbortController();
      let order = -1;
      const observer = P.createPixelObserver({
        ...run,
        order: () => order,
        signal: controller.signal,
      });
      observer.install();
      await page.render({
        canvas: run.canvas,
        canvasContext: run.context,
        viewport,
        operationsFilter: (i) => {
          order = i;
          if (i === abortAt) controller.abort();
          return true;
        },
      }).promise;
      let evidence = null,
        message = null;
      try {
        evidence = observer.finish();
      } catch (e) {
        message = e.message;
      }
      return { evidence, message, actual: read(run.context) };
    };
    const ok = await observed(-2),
      cut = await observed(5);
    const e = ok.evidence,
      texts = e.paints.filter((p) => p.method === "fillText" || p.method === "strokeText");
    const all = new Set();
    for (const p of e.paints)
      if (p.order >= 0) for (const i of P.supportPixels(e, p.id)) all.add(i);
    let unexplained = 0;
    for (let i = 0; i < ok.actual.length / 4; i++)
      if (
        (ok.actual[i * 4] !== 255 ||
          ok.actual[i * 4 + 1] !== 255 ||
          ok.actual[i * 4 + 2] !== 255) &&
        !all.has(i)
      )
        unexplained++;
    return {
      nativeEqual: eq(ok.actual, expected),
      cutNativeEqual: eq(cut.actual, expected),
      cutMessage: cut.message,
      texts: texts.length,
      grouped: texts.filter((p) => p.grouped).length,
      verified: texts.filter((p) => p.verified).length,
      changedInSupport: texts.filter((p) => {
        const s = new Set(P.supportPixels(e, p.id));
        return P.changedPixels(e, p.id).every((i) => s.has(i));
      }).length,
      monotone: e.paints.every((p, i, a) => !i || a[i - 1].order <= p.order),
      unexplained,
      retained: P.pixelObserverRetainedBytes(),
    };
  } finally {
    await loading.destroy();
  }
};

before(async () => {
  await mkdir(resolve(root, "work/p8-review"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/pixel-observer-cache-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "silent",
  });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external++;
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>P8 pixel pretest</title>",
      });
    return route.continue();
  });
  await page.goto(origin);
  r = await page.evaluate(body);
  await writeFile(
    resolve(root, "work/p8-review/pixel-observer-pdfjs-pretest.json"),
    JSON.stringify(r),
  );
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});

test("P8 pinned PDF.js render is RGBA-identical under observation", () =>
  assert.equal(r.nativeEqual, true));
test("P8 aborted observation keeps native output, withholds evidence", () => {
  assert.equal(r.cutNativeEqual, true);
  assert.equal(r.cutMessage, "PDF_PIXEL_INK_NOT_VERIFIED");
});
test("P8 every synthetic text paint is per-glyph, contained and verified", () => {
  assert.ok(r.texts >= 32);
  assert.equal(r.grouped, 0);
  assert.equal(r.changedInSupport, r.texts);
  assert.equal(r.verified, r.texts);
});
test("P8 every non-white final pixel is explained by an observed support", () =>
  assert.equal(r.unexplained, 0));
test("P8 paints in source order; nothing retained", () => {
  assert.equal(r.monotone, true);
  assert.equal(r.retained, 0);
});

test("P8 PDF.js pixel pretest makes no external requests", () => assert.equal(external, 0));
