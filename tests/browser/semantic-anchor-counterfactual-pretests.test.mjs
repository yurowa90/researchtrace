// Public synthetic PDF counterfactual. No product mutation, successful proof injection,
// work directory, private record, Git-history dependency, or real service.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { createServer } from "vite";
import { chromium } from "playwright";
import { ruledRecordFixture } from "../fixtures/record-extract/ruled-corpus.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url));
const fixtures = resolve(root, "tests/fixtures/record-extract/pdf");
const once = (source, anchor, extra) => {
  assert.equal(source.split(anchor).length, 2, "OBSERVATION_ANCHOR_CHANGED");
  return source.replace(anchor, extra + anchor);
};
let server, browser, cache, origin;
before(async () => {
  const manifest = JSON.parse(
    await readFile(resolve(fixtures, "synthetic-semantic-anchor-counterfactual.json"), "utf8"),
  );
  for (const [name, hash] of Object.entries(manifest.sha256))
    assert.equal(
      createHash("sha256")
        .update(await readFile(resolve(fixtures, name)))
        .digest("hex"),
      hash,
      "FIXTURE_PREREQUISITE: rerun public generator only after reviewing input change",
    );
  assert.equal(manifest.decodedByteChanges, 1);
  cache = await mkdtemp(resolve(tmpdir(), "p8-public-anchor-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "readonly-anchor-consumer",
        enforce: "pre",
        transform(source, id) {
          const file = id.split("?")[0];
          if (file.endsWith("/lib/trace/record-extract/observed-read.ts"))
            return {
              code: once(
                source,
                "        if (!structure) reject();\n        layoutPages.push(output.layoutItems);",
                "        globalThis.__ANCHOR_OUTPUT__?.(number, output);\n",
              ),
              map: null,
            };
          if (file.endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts"))
            return {
              code: once(
                source,
                '            if (source.kind === "image") {\n              if (!paint.imageTicket',
                `            if (paint.glyph) globalThis.__ANCHOR_NATIVE__?.(pass, { source: {...paint.source}, method: paint.method, args: [...paint.args], fontRef: paint.glyph.fontRef, fontChar: paint.glyph.fontChar, unicode: paint.glyph.unicode });\n`,
              ),
              map: null,
            };
          if (file.endsWith("/lib/trace/record-extract/neis-parser.ts"))
            return {
              code: once(
                source,
                "    return [{ page: line.page, y: line.y, grade: Number(key[1]), items: line.items }];",
                "    globalThis.__ANCHOR_YEAR__?.({page:line.page, y:line.y, grade:Number(key[1]), text:line.items.map(item=>item.text).join('')});\n",
              ),
              map: null,
            };
        },
      },
    ],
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
test("hidden year counterfactual cannot change approved grade semantics under identical full native RGBA", async (t) => {
  const page = await browser.newPage(),
    external = [],
    pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(origin).origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public hidden anchor</title>",
      });
    if (url.pathname.startsWith("/work/")) return route.abort();
    return route.continue();
  });
  try {
    await page.goto(origin);
    const r = await page.evaluate(async (context) => {
      const { createObservedRecordReader } =
        await import("/lib/trace/record-extract/observed-read.ts");
      const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
      const assets = "/trace-pdfjs/6.3.289/";
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const options = {
        fontExtraProperties: true,
        isEvalSupported: false,
        verbosity: 0,
        cMapUrl: assets + "cmaps/",
        cMapPacked: true,
        standardFontDataUrl: assets + "standard_fonts/",
        wasmUrl: assets + "wasm/",
        iccUrl: assets + "iccs/",
      };
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const proto = CanvasRenderingContext2D.prototype;
      const originals = new Map(
        ["fillText", "strokeText"].map((n) => [n, Object.getOwnPropertyDescriptor(proto, n)]),
      );
      let originalContext, originalCalls, omission, skipped, activePage;
      const observedContexts = new Map();
      for (const [name, descriptor] of originals)
        Object.defineProperty(proto, name, {
          ...descriptor,
          value: function (...args) {
            if (this === originalContext) {
              const index = originalCalls.length;
              originalCalls.push({ method: name, args: [...args] });
              if (omission.has(index)) {
                skipped++;
                return;
              }
            }
            const observed = observedContexts.get(this);
            if (observed) observed.calls.push({ method: name, args: [...args] });
            return Reflect.apply(descriptor.value, this, args);
          },
        });
      const frames = [],
        reports = [];
      try {
        for (const [name, year, covered] of [
          ["synthetic-native-mode2-small-2022.pdf", 1, false],
          ["synthetic-semantic-anchor-covered-year1.pdf", 1, true],
          ["synthetic-semantic-anchor-covered-year2.pdf", 2, true],
        ]) {
          const report = {
            name,
            year,
            covered,
            years: [],
            outputs: [],
            renders: [],
            nativeEqual: true,
            callsEqual: true,
            eventsEqual: true,
          };
          const sourceEvents = new Map(),
            outputs = new Map(),
            canvases = [];
          const reader = createObservedRecordReader(document, pdfjs);
          const data = new Uint8Array(
            await (await fetch("/tests/fixtures/record-extract/pdf/" + name)).arrayBuffer(),
          );
          const baselineLoading = pdfjs.getDocument({ ...options, data: data.slice() }),
            loading = pdfjs.getDocument({ ...options, data: data.slice() });
          let baselineDoc, doc;
          globalThis.__ANCHOR_YEAR__ = (row) => report.years.push(row);
          globalThis.__ANCHOR_NATIVE__ = (pass, row) => {
            if (!sourceEvents.has(activePage)) sourceEvents.set(activePage, [[], []]);
            sourceEvents.get(activePage)[pass].push(row);
          };
          globalThis.__ANCHOR_OUTPUT__ = (number, output) => outputs.set(number, output);
          const raster = async (number, omit = []) => {
            const pdfPage = await baselineDoc.getPage(number),
              viewport = pdfPage.getViewport({ scale: 1 });
            const canvas = document.createElement("canvas");
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            originalContext = ctx;
            originalCalls = [];
            omission = new Set(omit);
            skipped = 0;
            try {
              await pdfPage.render({ canvas, canvasContext: ctx, viewport }).promise;
              return {
                rgba: new Uint8ClampedArray(
                  ctx.getImageData(0, 0, canvas.width, canvas.height).data,
                ),
                calls: originalCalls,
                skipped,
                width: canvas.width,
                height: canvas.height,
              };
            } finally {
              originalContext = undefined;
              canvas.width = canvas.height = 0;
            }
          };
          try {
            baselineDoc = await baselineLoading.promise;
            doc = await loading.promise;
            report.pages = doc.numPages;
            const native = [];
            for (let number = 1; number <= doc.numPages; number++)
              native.push(await raster(number));
            frames.push(native.map((row) => row.rgba));
            const text = [];
            for (let number = 1; number <= doc.numPages; number++)
              text.push(
                (await (await baselineDoc.getPage(number)).getTextContent()).items
                  .filter((i) => "str" in i)
                  .map((i) => i.str)
                  .join(""),
              );
            report.text = text;
            const getPage = doc.getPage.bind(doc),
              wrapped = new WeakSet();
            doc.getPage = async (number) => {
              const p = await getPage(number);
              if (wrapped.has(p)) return p;
              wrapped.add(p);
              const render = p.render.bind(p);
              p.render = (opts) => {
                activePage = number;
                const ctx = opts.canvasContext ?? opts.canvas.getContext("2d"),
                  row = { calls: [] };
                observedContexts.set(ctx, row);
                canvases.push(opts.canvas);
                report.renders.push(number);
                const task = render(opts);
                return {
                  ...task,
                  cancel: () => task.cancel(),
                  promise: task.promise
                    .then(() => {
                      const frame = ctx.getImageData(
                        0,
                        0,
                        opts.canvas.width,
                        opts.canvas.height,
                      ).data;
                      report.nativeEqual &&= equal(frame, native[number - 1].rgba);
                      report.callsEqual &&= same(row.calls, native[number - 1].calls);
                    })
                    .finally(() => observedContexts.delete(ctx)),
                };
              };
              return p;
            };
            try {
              report.result = await reader.read(
                doc,
                { ...context, layoutVersion: "TRACE-auto-2" },
                new AbortController().signal,
              );
            } catch (e) {
              report.error = e.message;
            }
            const output = outputs.get(2);
            if (!output) throw Error("NATIVE_PREMISE: reader did not complete page2 bridge");
            const rows = output.pixels.assessments,
              events = sourceEvents.get(2);
            report.eventsEqual =
              events?.every((e) =>
                same(
                  e.map((r) => ({ method: r.method, args: r.args })),
                  native[1].calls,
                ),
              ) ?? false;
            const title = output.layoutItems.filter((i) => i.text === `[${year}학년]`);
            if (title.length !== 1) throw Error("NATIVE_PREMISE: title source selector not unique");
            const selected = output.glyphs.filter(
              (g) => g.operatorOrder === title[0].operatorOrder,
            );
            report.titleUnicode = selected.map((g) => g.unicode).join("");
            const join = (g) =>
              g.paints.map((p) => {
                const matches = events[1]
                  .map((event, index) => ({ event, index }))
                  .filter(
                    ({ event: e }) =>
                      e.source.operatorOrder === g.operatorOrder &&
                      e.source.glyphOrdinal === g.glyphOrdinal &&
                      e.source.callOrdinal === p.callOrdinal &&
                      e.source.kind === `text-${p.kind}`,
                  );
                if (matches.length !== 1)
                  throw Error("NATIVE_PREMISE: exact native source join ambiguous");
                const { event, index } = matches[0];
                if (
                  event.fontRef !== g.fontRef ||
                  event.fontChar !== g.fontChar ||
                  event.unicode !== g.unicode
                )
                  throw Error("NATIVE_PREMISE: native font/Unicode mismatch");
                const assessment = rows.find((r) => r.paintId === event.source.paintId);
                if (
                  !assessment ||
                  !["paintId", "operatorOrder", "glyphOrdinal", "callOrdinal", "kind"].every(
                    (key) => assessment.source[key] === event.source[key],
                  )
                )
                  throw Error("NATIVE_PREMISE: assessment source mismatch");
                return {
                  id: event.source.paintId,
                  index,
                  kind: p.kind,
                  group: output.pixels.glyphGroupContribution(event.source.paintId),
                  composed: output.pixels.composedText(event.source.paintId),
                };
              });
            report.title = selected.map((g) => ({ unicode: g.unicode, pair: join(g) }));
            const visible = output.glyphs.filter(
              (g) =>
                g.operatorOrder !== title[0].operatorOrder &&
                g.paints.length === 2 &&
                g.unicode === "1",
            );
            report.visible = visible.map((g) => ({ unicode: g.unicode, pair: join(g) }));
            const omitted = await raster(
              2,
              report.title.flatMap((g) => g.pair.map((p) => p.index)),
            );
            report.omission = {
              sameCalls: same(omitted.calls, native[1].calls),
              skipped: omitted.skipped,
              different: !equal(omitted.rgba, native[1].rgba),
            };
            await reader.destroy();
            await reader.destroy();
            try {
              output.pixels.glyphGroupContribution(report.title[0].pair[0].id);
              report.revoked = false;
            } catch {
              report.revoked = true;
            }
            report.released = canvases.every((c) => c.width * c.height === 0);
          } finally {
            await reader.destroy();
            await baselineLoading.destroy();
            await loading.destroy();
            delete globalThis.__ANCHOR_YEAR__;
            delete globalThis.__ANCHOR_NATIVE__;
            delete globalThis.__ANCHOR_OUTPUT__;
          }
          reports.push(report);
        }
        return {
          reports,
          fullABEqual:
            frames[1].length === 3 &&
            frames[2].length === 3 &&
            frames[1].every((f, i) => equal(f, frames[2][i])),
        };
      } finally {
        for (const [name, descriptor] of originals) Object.defineProperty(proto, name, descriptor);
      }
    }, ruledRecordFixture().context);
    assert.deepEqual(external, []);
    assert.deepEqual(pageErrors, []);
    for (const row of r.reports) {
      assert.equal(row.pages, 3, "NATIVE_PREMISE: complete public record");
      assert.deepEqual(row.renders, [1, 1, 2, 2, 3, 3]);
      assert.equal(
        row.nativeEqual,
        true,
        "NATIVE_PREMISE: both passes match independent full-page native frames",
      );
      assert.equal(row.callsEqual, true, "NATIVE_PREMISE: original native calls preserved");
      assert.equal(
        row.eventsEqual,
        true,
        "NATIVE_PREMISE: exact native indices bind to source events",
      );
      assert.equal(row.titleUnicode, `[${row.year}학년]`);
      assert.equal(row.title.length, 5);
      for (const glyph of row.title) {
        assert.deepEqual(
          glyph.pair.map((p) => p.kind),
          ["fill", "stroke"],
        );
        assert.deepEqual(
          glyph.pair.map((p) => p.group),
          [!row.covered, !row.covered],
        );
      }
      assert.ok(
        row.visible.length > 0,
        "NATIVE_PREMISE: visible same-Unicode numeric member exists",
      );
      assert.ok(row.visible.every((g) => g.pair.every((p) => p.group === true)));
      assert.equal(row.omission.sameCalls, true);
      assert.equal(row.omission.skipped, 10);
      assert.equal(
        row.omission.different,
        !row.covered,
        "NATIVE_PREMISE: omit exact native title calls, retain advance/clip/later paints",
      );
      assert.equal(row.revoked, true);
      assert.equal(row.released, true);
    }
    assert.equal(
      r.fullABEqual,
      true,
      "NATIVE_PREMISE: whole three-page A/B RGBA must be identical",
    );
    const [normal, a, b] = r.reports;
    assert.equal(normal.error, undefined);
    assert.deepEqual(
      normal.result.data.grades.map((g) => g.rawScore),
      [90, 82, null, null],
    );
    assert.deepEqual(
      normal.result.data.grades.map((g) => g.grade),
      [1, 1, 1, 1],
    );
    assert.deepEqual(
      normal.result.data.attendance.map((g) => g.schoolDays),
      [190, 110],
    );
    assert.equal(a.text[0], b.text[0]);
    assert.equal(a.text[2], b.text[2]);
    assert.equal(
      a.text[1].replace("[1학년]", "[2학년]"),
      b.text[1],
      "only hidden semantic label changes extracted source",
    );
    const hasBlock = (row) =>
      row.result?.issues.some((i) => i.code === "UNSUPPORTED_CONTENT" && i.severity === "blocking");
    // Diagnostic distinguishes the historical differential from unrelated fixture/parser failure.
    t.diagnostic(
      JSON.stringify({
        aError: a.error,
        bError: b.error,
        aYears: a.years,
        bYears: b.years,
        aGrades: a.result?.data.grades.map((g) => g.grade),
        bGrades: b.result?.data.grades.map((g) => g.grade),
        aBlocked: hasBlock(a),
        bBlocked: hasBlock(b),
      }),
    );
    if (!hasBlock(a) && !hasBlock(b)) {
      assert.equal(a.error, undefined, "COUNTERFACTUAL_PREMISE: A reached parser result");
      assert.equal(b.error, undefined, "COUNTERFACTUAL_PREMISE: B reached parser result");
      assert.deepEqual(
        a.result.data.grades.map((g) => g.grade),
        [1, 1, 1, 1],
        "COUNTERFACTUAL_PREMISE: hidden A sets year1",
      );
      assert.deepEqual(
        b.result.data.grades.map((g) => g.grade),
        [2, 2, 2, 2],
        "COUNTERFACTUAL_PREMISE: hidden B sets year2",
      );
    }
    for (const row of [a, b]) {
      assert.equal(
        hasBlock(row),
        true,
        "SEMANTIC_ANCHOR_RED: identical visible pages must not approve grades derived from hidden raw year",
      );
      assert.deepEqual(row.result.data.grades, []);
    }
  } finally {
    await page.close();
  }
});
