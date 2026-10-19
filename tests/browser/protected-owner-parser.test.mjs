// Public native PDF integration pretest. The test probes the real registered
// protection predicate at parser entry, not overall parsing of the base corpus.
// No synthetic layout mutation, registration hook, fake pixel source, or font
// substitution is allowed. A failed prerequisite means reproduction FAILED;
// an arbitrary early reader rejection must never count as the expected verdict.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, mkdir, rm, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { protectedPixelFixture } from "../fixtures/record-extract/protected-pixel-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const A = [0.04, 0.4, 0.06, 0.035];
const B = [0.1, 0.4, 0.08, 0.035];
const fixtureHashes = {
  control: "5c7002df081e30a0e8805ebaa1ddc7bb3a2407be3397a508bf52ccc9bf4c2958",
  mismatch: "2eb2517824301e1326f66beef07c8c2023a32a7212e310b84e62095d45d154a3",
};
function replaceOnce(source, needle, replacement) {
  assert.equal(source.split(needle).length, 2, `owner observer anchor changed: ${needle}`);
  return source.replace(needle, replacement);
}
const observationPlugin = {
  name: "public-source-owner-observation",
  enforce: "pre",
  transform(source, id) {
    const file = id.split("?")[0];
    if (file === resolve(root, "lib/trace/record-extract/observed-read.ts")) {
      return {
        code: replaceOnce(
          source,
          "layoutPages.push(output.layoutItems);",
          `globalThis.__PUBLIC_OWNER_OUTPUT__?.(number, output, captured, page, textPage);
        layoutPages.push(output.layoutItems);`,
        ),
        map: null,
      };
    }
    if (file === resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts")) {
      return {
        code: replaceOnce(
          source,
          "if (!provenance.finalFrameVerified) reject();",
          `if (!provenance.finalFrameVerified) reject();
        globalThis.__PUBLIC_OWNER_FRAMES__?.push(provenance.finalFrameVerified);`,
        ),
        map: null,
      };
    }
    if (file === resolve(root, "lib/trace/record-extract/parse.ts")) {
      const entry =
        "export function parseRecord(pages: readonly TextPage[], context: ParseContext): ParseResult {";
      return {
        code: replaceOnce(
          source,
          entry,
          entry +
            `
  if (globalThis.__PUBLIC_OWNER_AT_PARSE__) {
    globalThis.__PUBLIC_OWNER_AT_PARSE__(pages);
    throw new Error("TEST_ONLY_OWNER_PROBE_FINISHED");
  }
`,
        ),
        map: null,
      };
    }
  },
};

let server, browser, origin, cache, dependencyPrefix;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  dependencyPrefix = "/@fs" + (await realpath(resolve(root, "node_modules"))) + "/";
  cache = await mkdtemp(resolve(root, "work/public-owner-parser-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [observationPlugin],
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

for (const kind of ["control", "mismatch"]) {
  test(`native protected owner ${kind}: source A must bind to actual glyph owner`, async () => {
    const page = await browser.newPage();
    const external = [],
      errors = [];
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
          body: "<!doctype html><title>Public native owner pretest</title>",
        });
      return url.pathname.startsWith(dependencyPrefix) ||
        [
          "/lib/trace/record-extract/",
          "/lib/trace/review-model",
          "/trace-pdfjs/6.3.289/",
          "/tests/fixtures/record-extract/pdf/",
          "/node_modules/",
          "/@vite/",
          "/@id/",
        ].some((prefix) => url.pathname.startsWith(prefix))
        ? route.continue()
        : route.abort();
    });
    try {
      await page.goto(origin);
      const value = await page.evaluate(
        async ({ kind, context, A, B }) => {
          const { createObservedRecordReader, requireObservedInk } =
            await import("/lib/trace/record-extract/observed-read.ts");
          const { closedCells } = await import("/lib/trace/record-extract/ruled-layout.ts");
          const assets = "/trace-pdfjs/6.3.289/";
          const pdfjs = await import(assets + "pdf.mjs");
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const response = await fetch(
            `/tests/fixtures/record-extract/pdf/synthetic-protected-owner-v3-${kind === "control" ? "control-inset" : kind}.pdf`,
          );
          if (!response.ok) throw Error("PUBLIC_OWNER_FIXTURE_MISSING");
          const bytes = await response.arrayBuffer();
          const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
            .map((byte) => byte.toString(16).padStart(2, "0"))
            .join("");
          const trace = { hits: 0, predicateCalls: 0, outputs: [], frames: [], renders: [] };
          const clone = (value) => JSON.parse(JSON.stringify(value));
          const targetItems = (items) =>
            items.filter(
              (item) =>
                item.text === "1" &&
                item.x >= A[0] &&
                item.x < A[0] + A[2] &&
                item.y >= A[1] &&
                item.y < A[1] + A[3],
            );
          globalThis.__PUBLIC_OWNER_FRAMES__ = trace.frames;
          globalThis.__PUBLIC_OWNER_OUTPUT__ = (number, output, captured, pdfPage, textPage) => {
            if (number !== 1) return;
            const items = targetItems(output.layoutItems);
            const snapshot = {
              items: clone(items),
              originalItems: clone(targetItems(textPage.items)),
            };
            if (items.length === 1) {
              const glyphs = output.glyphs.filter(
                (g) => g.operatorOrder === items[0].operatorOrder,
              );
              snapshot.glyphs = clone(glyphs);
              if (glyphs.length === 1) {
                const glyph = glyphs[0];
                const font = pdfPage.commonObjs.get(glyph.fontRef);
                snapshot.font = { remeasure: font.remeasure === true, name: font.name };
                const collect = (value) =>
                  Array.isArray(value)
                    ? value.flatMap(collect)
                    : value && typeof value === "object" && "unicode" in value
                      ? [value]
                      : [];
                snapshot.sourceGlyphs = clone(collect(captured.argsArray[glyph.operatorOrder]));
                snapshot.assessments = clone(
                  output.pixels.assessments.filter(
                    (row) => row.source.operatorOrder === glyph.operatorOrder,
                  ),
                );
              }
            }
            trace.outputs.push(snapshot);
          };
          globalThis.__PUBLIC_OWNER_AT_PARSE__ = (pages) => {
            trace.hits++;
            const first = pages[0];
            trace.finalItems = clone(targetItems(first.items));
            trace.cells = clone(closedCells(first.page, first.structure.rules, first.items));
            const ink = requireObservedInk(first);
            trace.assessments = clone(ink.pixels.assessments());
            trace.queries = [];
            for (const [name, box] of [
              ["A", A],
              ["B", B],
            ])
              for (const channel of ["support", "clipped"]) {
                const ids = [];
                ink.pixels.visit(box, channel, (id) => {
                  ids.push(id);
                });
                trace.queries.push({ name, channel, ids });
              }
            trace.predicateCalls++;
            trace.unsupported = ink.hasUnsupportedProtectedPaint([A, B]);
            trace.finished = true;
          };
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
          const reader = createObservedRecordReader(document, pdfjs);
          const canvases = [],
            contexts = [];
          let readerError;
          try {
            const pdf = await loading.promise;
            const getPage = pdf.getPage.bind(pdf),
              wrapped = new WeakSet();
            pdf.getPage = async (number) => {
              const current = await getPage(number);
              if (!wrapped.has(current)) {
                wrapped.add(current);
                const render = current.render.bind(current);
                current.render = (options) => {
                  trace.renders.push(number);
                  canvases.push(options.canvas);
                  contexts.push(options.canvasContext);
                  return render(options);
                };
              }
              return current;
            };
            try {
              await reader.read(
                pdf,
                { ...context, sha256, layoutVersion: "TRACE-auto-2" },
                new AbortController().signal,
              );
            } catch (error) {
              readerError = error.message;
            }
          } finally {
            await reader.destroy();
            await loading.destroy();
            delete globalThis.__PUBLIC_OWNER_OUTPUT__;
            delete globalThis.__PUBLIC_OWNER_FRAMES__;
            delete globalThis.__PUBLIC_OWNER_AT_PARSE__;
          }
          return {
            trace,
            sha256,
            readerError,
            released: canvases.every((canvas) => canvas.width === 0 && canvas.height === 0),
            restored: contexts.every((ctx) =>
              ["fillText", "strokeText", "clip", "save", "restore"].every(
                (key) => !Object.hasOwn(ctx, key),
              ),
            ),
          };
        },
        {
          kind,
          A,
          B,
          context: { ...protectedPixelFixture().context, extractorVersion: "TRACE-extract-2" },
        },
      );
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      assert.equal(value.sha256, fixtureHashes[kind], "fixed public native fixture changed");
      const trace = value.trace;
      assert.equal(
        trace.hits,
        1,
        `REPRODUCTION NOT ESTABLISHED: reader failed before actual parser entry (${value.readerError})`,
      );
      assert.equal(trace.finished, true, "actual registered predicate must return normally");
      assert.equal(
        value.readerError,
        "PDF_OBSERVED_PARSE_FAILED",
        "only intentional post-probe parse interruption is allowed",
      );
      assert.deepEqual(trace.renders, [1, 1, 2, 2, 3, 3]);
      assert.deepEqual(
        trace.frames,
        [true, true, true],
        "both native passes and full final RGBA must agree",
      );
      assert.equal(value.released, true);
      assert.equal(value.restored, true);
      assert.equal(trace.predicateCalls, 1);
      assert.equal(trace.outputs.length, 1);
      const output = trace.outputs[0];
      assert.equal(output.items.length, 1);
      assert.equal(output.originalItems.length, 1);
      assert.equal(trace.finalItems.length, 1);
      const owners = (box) =>
        trace.cells.filter(
          (c) =>
            box[0] >= c.x0 && box[1] >= c.y0 && box[0] + box[2] <= c.x1 && box[1] + box[3] <= c.y1,
        );
      const sameCell = (cell, box) =>
        [cell.x0, cell.y0, cell.x1, cell.y1].every(
          (v, i) => Math.abs(v - [box[0], box[1], box[0] + box[2], box[1] + box[3]][i]) < 1e-9,
        );
      // Fixed v3 content explicitly sets 400 Tz at the OwnerProbe operator.
      // Advance = PDF width * Tf size * fontMatrix[0] * Tz/100.
      // This independent oracle uses source operands, never measured output.
      const expectedAdvancePoints = 1 * 10.5 * 0.001 * (400 / 100);
      for (const item of [...output.items, ...output.originalItems, ...trace.finalItems]) {
        const owned = owners([item.x, item.y, item.width, item.height]);
        assert.equal(owned.length, 1, "source layout must have exactly one real closed-cell owner");
        assert.ok(sameCell(owned[0], A), "source and reconciled items must stay in cell A");
        assert.ok(
          Math.abs(item.width * 750 - expectedAdvancePoints) < 1e-9,
          "source advance must include cloned PDF width 1 and explicit 400 Tz",
        );
      }
      assert.equal(output.font.remeasure, false);
      assert.equal(output.sourceGlyphs.length, 1);
      assert.equal(output.sourceGlyphs[0].unicode, "1");
      assert.equal(output.sourceGlyphs[0].width, 1);
      assert.equal(output.glyphs.length, 1);
      const glyph = output.glyphs[0];
      assert.equal(glyph.unicode, "1");
      assert.equal(glyph.fontChar, output.sourceGlyphs[0].fontChar);
      assert.equal(glyph.operatorOrder, output.items[0].operatorOrder);
      assert.equal(glyph.glyphOrdinal, 0);
      assert.equal(glyph.paints.length, 1);
      const paint = glyph.paints[0];
      assert.equal(paint.kind, "fill");
      assert.ok(
        paint.bbox && paint.bbox[2] > 0 && paint.bbox[3] > 0,
        "real native ink is required",
      );
      const actualOwners = owners(paint.bbox);
      assert.equal(
        actualOwners.length,
        1,
        "this is a wrong unique owner case, not straddling/outside ink",
      );
      assert.ok(
        sameCell(actualOwners[0], kind === "control" ? A : B),
        "REPRODUCTION NOT ESTABLISHED: native glyph did not reach the required cell",
      );
      if (kind === "mismatch")
        assert.ok(
          paint.bbox[0] * 750 >= 76,
          "REPRODUCTION NOT ESTABLISHED: target ink must clear the x=75 table border",
        );
      assert.equal(output.assessments.length, 1);
      const row = output.assessments[0];
      assert.deepEqual(row.source, {
        paintId: row.paintId,
        operatorOrder: glyph.operatorOrder,
        callOrdinal: paint.callOrdinal,
        glyphOrdinal: glyph.glyphOrdinal,
        kind: "text-fill",
      });
      assert.deepEqual(
        trace.assessments.find((r) => r.paintId === row.paintId),
        row,
      );
      assert.equal(row.verified, true);
      assert.equal(row.clipLoss, 0);
      assert.equal(row.occludedSameColor, 0);
      assert.equal(row.disturbedAt, null);
      assert.equal(row.boundaryContact, false);
      for (const query of trace.queries)
        assert.equal(
          query.ids.includes(row.paintId),
          query.name === (kind === "control" ? "A" : "B"),
          `${query.channel} must authenticate the actual target paint in the required cell`,
        );
      // This assertion alone is insufficient: all prerequisites above MUST pass.
      assert.equal(
        trace.unsupported,
        kind === "mismatch",
        "registered protected predicate must reject source A / actual B, and admit matched A / A",
      );
    } finally {
      await page.close();
    }
  });
}
