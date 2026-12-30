// Source/native fixture prerequisite only: does not claim bridge admission or reader success.
// No operator-list mutation, fake isInFont flag, font substitution, or suppressed native draw.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-nodraw-source-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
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
test("original PDF.js emits explicit absent-space source with native advance and no fabricated calls", async (t) => {
  const page = await browser.newPage(),
    external = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(origin).origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public no-draw source</title>",
      });
    if (url.pathname.startsWith("/work/")) return route.abort();
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async () => {
      const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs"),
        assets = "/trace-pdfjs/6.3.289/";
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const proto = CanvasRenderingContext2D.prototype,
        descriptors = new Map(
          ["fillText", "strokeText"].map((k) => [k, Object.getOwnPropertyDescriptor(proto, k)]),
        );
      let active, calls;
      for (const [method, d] of descriptors)
        Object.defineProperty(proto, method, {
          ...d,
          value: function (...args) {
            if (this === active) {
              const m = this.getTransform();
              calls.push({ method, args: [...args], ctm: [m.a, m.b, m.c, m.d, m.e, m.f] });
            }
            return Reflect.apply(d.value, this, args);
          },
        });
      const reports = [],
        frames = [];
      try {
        for (const kind of ["control", "mixed", "only"]) {
          const data = new Uint8Array(
            await (
              await fetch(`/tests/fixtures/record-extract/pdf/synthetic-mode2-nodraw-${kind}.pdf`)
            ).arrayBuffer(),
          );
          const loading = pdfjs.getDocument({
            data,
            fontExtraProperties: true,
            isEvalSupported: false,
            verbosity: 0,
            cMapUrl: assets + "cmaps/",
            cMapPacked: true,
            standardFontDataUrl: assets + "standard_fonts/",
            wasmUrl: assets + "wasm/",
          });
          const canvas = document.createElement("canvas");
          try {
            const doc = await loading.promise,
              p = await doc.getPage(1),
              view = p.getViewport({ scale: 1 }),
              ops = await p.getOperatorList();
            const source = [],
              refs = new Set();
            ops.fnArray.forEach((op, i) => {
              if (op === pdfjs.OPS.setFont) refs.add(ops.argsArray[i][0]);
              if (op === pdfjs.OPS.showText)
                for (const [rawIndex, g] of ops.argsArray[i][0].entries())
                  if (typeof g !== "number")
                    source.push({
                      order: i,
                      rawIndex,
                      unicode: g.unicode,
                      fontChar: g.fontChar,
                      isInFont: g.isInFont,
                      isSpace: g.isSpace,
                      width: g.width,
                    });
            });
            await Promise.all(
              [...refs].map((ref) => new Promise((done) => p.commonObjs.get(ref, done))),
            );
            const fonts = [...refs].map((ref) => {
              const f = p.commonObjs.get(ref);
              return {
                missing: f.missingFile === true,
                embedded: f.data instanceof Uint8Array && f.data.length > 0,
              };
            });
            canvas.width = view.width;
            canvas.height = view.height;
            active = canvas.getContext("2d", { willReadFrequently: true });
            calls = [];
            await p.render({ canvas, canvasContext: active, viewport: view }).promise;
            const frame = new Uint8ClampedArray(
              active.getImageData(0, 0, canvas.width, canvas.height).data,
            );
            frames.push(frame);
            reports.push({
              kind,
              source,
              fonts,
              calls,
              pages: doc.numPages,
              opaque: frame.every((v, i) => i % 4 !== 3 || v === 255),
            });
          } finally {
            active = undefined;
            canvas.width = canvas.height = 0;
            await loading.destroy();
          }
        }
        return {
          reports,
          mixedEqualsControl:
            frames[0].length === frames[1].length && frames[0].every((v, i) => v === frames[1][i]),
          onlyWhite: frames[2].every((v) => v === 255),
        };
      } finally {
        for (const [k, d] of descriptors) Object.defineProperty(proto, k, d);
      }
    });
    t.diagnostic(JSON.stringify(r));
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    for (const row of r.reports) {
      assert.equal(row.pages, 1);
      assert.equal(row.opaque, true);
      assert.ok(row.fonts.length > 0);
      assert.ok(
        row.fonts.every((f) => f.embedded && !f.missing),
        "NATIVE_PREMISE: real embedded font, no missing-font fallback",
      );
    }
    const [control, mixed, only] = r.reports;
    assert.equal(control.source.map((g) => g.unicode).join(""), "1 2");
    assert.deepEqual(
      control.source.map((g) => [g.unicode, g.isInFont]),
      [
        ["1", true],
        [" ", false],
        ["2", true],
      ],
      "original embedded font also has no-draw space; not a drawing-space control",
    );
    assert.deepEqual(
      mixed.source.map((g) => [g.unicode, g.isInFont]),
      [
        ["1", true],
        [" ", false],
        ["2", true],
      ],
      "NATIVE_PREMISE: actual original operator absent-space flag",
    );
    assert.equal(mixed.source[1].isSpace, true);
    assert.ok(mixed.source[1].width > 0);
    assert.deepEqual(
      only.source.map((g) => [g.unicode, g.isInFont]),
      [[" ", false]],
    );
    assert.equal(control.calls.length, 4);
    assert.equal(mixed.calls.length, 4);
    assert.equal(only.calls.length, 0);
    for (const row of [control, mixed]) {
      const drawn = row.source.filter((g) => g.isInFont);
      assert.deepEqual(
        row.calls.map((c) => c.args[0]),
        drawn.flatMap((g) => [g.fontChar, g.fontChar]),
        "native chars bind to each actual font remapping",
      );
      assert.deepEqual(
        row.calls.map((c) => c.method),
        ["fillText", "strokeText", "fillText", "strokeText"],
      );
    }
    const positions = (row) =>
      row.calls.map((c) => ({ method: c.method, position: c.args.slice(1), ctm: c.ctm }));
    assert.deepEqual(
      positions(mixed),
      positions(control),
      "source-joined native digit positions/CTM/advance are preserved across font remapping",
    );
    assert.equal(r.mixedEqualsControl, true, "whole native RGBA is unchanged by undrawn space");
    assert.equal(r.onlyWhite, true);
  } finally {
    await page.close();
  }
});
