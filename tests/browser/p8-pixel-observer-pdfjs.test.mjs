// Public synthetic PDF fixtures only; current pinned two-pass API. No records.
import { test, before, after } from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, r;
let external = 0;

// Public synthetic PDF only. Current pinned/native two-pass adapter, not a
// compatibility implementation of the removed pixel-observer API.
const body = async () => {
  const { createTwoPassPixelBridge } =
    await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
  const { createPinnedPageReplay } =
    await import("/lib/trace/record-extract/pinned-page-replay.ts");
  const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
  const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
  const { createPixelRegionBudget, getPixelRegionStats, disposePixelRegionBudget } =
    await import("/lib/trace/record-extract/pixel-region-index.ts");
  const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
  const assets = "/trace-pdfjs/6.3.289/";
  pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
  const data = new Uint8Array(
    await (
      await fetch("/tests/fixtures/record-extract/pdf/synthetic-native-2022.pdf")
    ).arrayBuffer(),
  );
  // Capture the document font boundary before PDF.js constructs any FontFace.
  const bridge = createTwoPassPixelBridge(document),
    budget = createPixelRegionBudget();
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
  const contexts = new Set(),
    calls = [],
    frames = [];
  const nativeFill = CanvasRenderingContext2D.prototype.fillText,
    nativeStroke = CanvasRenderingContext2D.prototype.strokeText;
  for (const [method, native] of [
    ["fillText", nativeFill],
    ["strokeText", nativeStroke],
  ])
    CanvasRenderingContext2D.prototype[method] = function (...args) {
      if (contexts.has(this)) calls.push({ method, args: [...args] });
      return Reflect.apply(native, this, args);
    };
  let livePixels;
  try {
    const page = await (await loading.promise).getPage(1),
      viewport = page.getViewport({ scale: 1 });
    const raw = await page.getOperatorList(),
      source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
    const refs = new Set();
    raw.fnArray.forEach((op, i) => {
      if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
    });
    await Promise.all([...refs].map((id) => new Promise((done) => page.commonObjs.get(id, done))));
    const observe = async (abortAt) => {
      const controller = new AbortController();
      const replay = createPinnedPageReplay({
        page,
        source,
        OPS: pdfjs.OPS,
        viewport,
        signal: controller.signal,
      });
      let renders = 0,
        cancels = 0,
        settled = false;
      try {
        const result = await bridge.observePage({
          operators: source,
          OPS: pdfjs.OPS,
          viewport,
          signal: controller.signal,
          supportedPaints: "fill-and-stroke",
          supportedClips: "rectangular-end-path",
          supportedGeometry: "source-paths",
          regionBudget: budget,
          resolveFont: (id) => page.commonObjs.get(id),
          render({ canvas, context, operationsFilter }) {
            renders++;
            contexts.add(context);
            const task = replay.render({
              canvas,
              context,
              operationsFilter(index) {
                const accepted = operationsFilter(index);
                if (index === abortAt) controller.abort();
                return accepted;
              },
            });
            return {
              cancel() {
                cancels++;
                return Reflect.apply(task.cancel, task, []);
              },
              promise: task.promise
                .then(() => {
                  frames.push(
                    new Uint8ClampedArray(
                      context.getImageData(0, 0, canvas.width, canvas.height).data,
                    ),
                  );
                })
                .finally(() => {
                  settled = true;
                  contexts.delete(context);
                }),
            };
          },
          getTextPaints() {
            return (
              collectPageStructure(
                source,
                {
                  page: 1,
                  width: viewport.width,
                  height: viewport.height,
                  transform: viewport.transform,
                },
                pdfjs.OPS,
                replay.getRecordedBBoxes(),
              ).textPaints ?? []
            );
          },
        });
        return { result, renders, cancels, settled };
      } catch (error) {
        return { error: error.message, renders, cancels, settled };
      }
    };
    globalThis.__P8_PDF_PIXEL_PACKETS__ = [];
    // Observation copies only; caps never alter native/provenance evidence.
    globalThis.__P8_PDF_PIXEL_PACKETS__.rgbaRemaining = 65536;
    const ok = await observe(-2);
    if (!ok.result) throw new Error(ok.error);
    const pixels = ok.result.pixels;
    livePixels = pixels;
    const finalFrameVerified = pixels.finalFrameVerified === true;
    const rows = pixels.assessments,
      packets = globalThis.__P8_PDF_PIXEL_PACKETS__;
    const textRows = rows.filter(
      (p) => p.source.kind === "text-fill" || p.source.kind === "text-stroke",
    );
    const all = new Set();
    for (const p of packets) for (const pixel of p.support) all.add(pixel);
    let unexplained = 0;
    for (let i = 0; i < frames[1].length / 4; i++)
      if (
        (frames[1][4 * i] !== 255 ||
          frames[1][4 * i + 1] !== 255 ||
          frames[1][4 * i + 2] !== 255) &&
        !all.has(i)
      )
        unexplained++;
    const native = document.createElement("canvas");
    native.width = Math.ceil(viewport.width);
    native.height = Math.ceil(viewport.height);
    const context = native.getContext("2d", { willReadFrequently: true });
    await page.render({ canvas: native, canvasContext: context, viewport }).promise;
    const expected = context.getImageData(0, 0, native.width, native.height).data;
    const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const nativeEqual = frames.length === 2 && frames.every((frame) => eq(frame, expected));
    native.width = native.height = 0;
    const textPackets = packets.filter(
      (p) => p.source.kind === "text-fill" || p.source.kind === "text-stroke",
    );
    const perGlyph = textPackets.every(
      (p) =>
        Number.isSafeInteger(p.source.glyphOrdinal) &&
        p.source.glyphOrdinal >= 0 &&
        p.args.length === 3 &&
        typeof p.args[0] === "string" &&
        Array.from(p.args[0]).length === 1,
    );
    const changedInSupport = textPackets.filter((p) => {
      const set = new Set(p.support);
      return p.changed.every((pixel) => set.has(pixel));
    }).length;
    const verified = textRows.filter(
      (p) =>
        (p.verified || pixels.composedText(p.paintId)) &&
        !p.clipLoss &&
        !p.occludedSameColor &&
        !p.boundaryContact,
    ).length;
    const callsExact =
      calls.length === 2 * textPackets.length &&
      calls.every((call, i) => {
        const p = textPackets[i % textPackets.length];
        return (
          call.method === (p.source.kind === "text-fill" ? "fillText" : "strokeText") &&
          eq(call.args, p.args)
        );
      });
    const monotone = rows.every(
      (p, i) =>
        p.source.paintId === i &&
        (!i || rows[i - 1].source.operatorOrder <= p.source.operatorOrder),
    );
    const contributionDiagnostic = {
      texts: textRows.length,
      verified,
      actualChangePackets: textPackets.filter((p) => p.changed.length > 0).length,
      rgbaCopyLimit: 65536,
      rgbaPerPacketCopyLimit: 64,
      candidates: textRows.flatMap((row) => {
        const composed = pixels.composedText(row.paintId);
        const effectiveVerified =
          (row.verified || composed) &&
          !row.clipLoss &&
          !row.occludedSameColor &&
          !row.boundaryContact;
        const packet = textPackets.find((p) => p.source.paintId === row.paintId);
        if (effectiveVerified && packet && packet.changed.length > 0) return [];
        return [
          {
            assessment: { ...row, source: { ...row.source }, composed, effectiveVerified },
            missingPacket: !packet,
            packet,
          },
        ];
      }),
    };
    const cut = await observe(0);
    bridge.dispose();
    let revoked = false;
    try {
      void livePixels.assessments;
    } catch {
      revoked = true;
    }
    const retained = getPixelRegionStats(budget).retainedBytes;
    return {
      nativeEqual,
      passes: ok.renders,
      finalFrameVerified,
      cutMessage: cut.error,
      cutRenders: cut.renders,
      cutCancels: cut.cancels,
      cutSettled: cut.settled,
      texts: textRows.length,
      contributionDiagnostic,
      perGlyph,
      callsExact,
      changedInSupport,
      verified,
      monotone,
      unexplained,
      retained,
      revoked,
    };
  } finally {
    CanvasRenderingContext2D.prototype.fillText = nativeFill;
    CanvasRenderingContext2D.prototype.strokeText = nativeStroke;
    bridge.dispose();
    disposePixelRegionBudget(budget);
    delete globalThis.__P8_PDF_PIXEL_PACKETS__;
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
    logLevel: "error",
    plugins: [
      {
        name: "public-pdf-pixel-observation",
        enforce: "pre",
        transform(source, id) {
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts"))
            return;
          const anchor = "              effects.push({";
          assert.equal(source.split(anchor).length, 2, "bridge native observation anchor changed");
          return source.replace(
            anchor,
            `
              if (globalThis.__P8_PDF_PIXEL_PACKETS__) {
                const changed=[];
                for(const tile of pending.tiles)for(let o=0;o<tile.beforeRGBA.length;o+=4)
                  if([0,1,2,3].some(c=>tile.beforeRGBA[o+c]!==tile.afterRGBA[o+c]))
                    changed.push((tile.y+Math.floor(o/4/tile.width))*width+tile.x+(o/4)%tile.width);
                const packets=globalThis.__P8_PDF_PIXEL_PACKETS__;
                const rgba=[];
                if(pending.paint.glyph){
                  const supportSet=new Set(ink.support);
                  for(const tile of pending.tiles)for(let o=0;o<tile.beforeRGBA.length;o+=4){
                    const pixel=(tile.y+Math.floor(o/4/tile.width))*width+tile.x+(o/4)%tile.width;
                    if(supportSet.has(pixel)&&rgba.length<64&&packets.rgbaRemaining>0){
                      rgba.push([pixel,Array.from(tile.beforeRGBA.slice(o,o+4)),Array.from(tile.afterRGBA.slice(o,o+4))]);
                      packets.rgbaRemaining--;
                    }
                  }
                }
                packets.push({source:{...pending.paint.source},args:[...pending.paint.args],support:Array.from(ink.support),changed,rgba,rgbaOmitted:pending.paint.glyph?ink.support.length-rgba.length:0});
              }
` + anchor,
          );
        },
      },
    ],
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

test("P8 pinned PDF.js render is RGBA-identical under observation", () => {
  assert.equal(r.nativeEqual, true);
  assert.equal(r.passes, 2);
  assert.equal(r.finalFrameVerified, true);
  assert.equal(r.callsExact, true);
});
// Current cancellation contract: native task is cancelled once and awaited;
// completing an aborted render to the baseline is deliberately not required.
test("P8 aborted observation cancels and settles native task, withholding evidence", () => {
  assert.equal(r.cutMessage, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
  assert.equal(r.cutRenders, 1);
  assert.equal(r.cutCancels, 1);
  assert.equal(r.cutSettled, true);
});
test("P8 per-glyph verification matches native contributions and rejects the Linux overlap", () => {
  console.log("PUBLIC_GLYPH_CONTRIBUTION_DIAGNOSTIC=" + JSON.stringify(r.contributionDiagnostic));
  assert.ok(r.texts >= 32);
  assert.equal(r.perGlyph, true);
  assert.equal(r.changedInSupport, r.texts);
  assert.equal(r.texts, 523);
  if (process.platform === "linux") {
    // The dual-platform prefix test independently omits this glyph and
    // verifies A+B == B on shared pixels. Pin all diagnostic RGBA here.
    const diagnostic = r.contributionDiagnostic;
    assert.equal(diagnostic.candidates.length, 1);
    const [{ assessment }] = diagnostic.candidates;
    assert.equal(assessment.paintId, 826);
    assert.equal(assessment.disturbedAt, 827);
    assert.equal(assessment.effectiveVerified, false);
    assert.equal(
      createHash("sha256").update(JSON.stringify(diagnostic)).digest("hex"),
      "efabf59142b4e622763908183cbbc8c5b90c1261281c7b2b1fa6734ed093d05c",
    );
    assert.equal(r.verified, r.texts - 1);
  } else {
    assert.equal(r.verified, r.texts);
    assert.deepEqual(r.contributionDiagnostic.candidates, []);
  }
});
test("P8 every non-white final pixel is explained by an observed support", () =>
  assert.equal(r.unexplained, 0));
test("P8 paints in source order; nothing retained", () => {
  assert.equal(r.monotone, true);
  assert.equal(r.retained, 0);
  assert.equal(r.revoked, true);
});

test("P8 PDF.js pixel pretest makes no external requests", () => assert.equal(external, 0));
