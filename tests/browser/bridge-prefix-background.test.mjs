// Public synthetic PDF fixtures only; current pinned two-pass API. No records.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, page;
let external = 0;

// Public synthetic PDF only. Current pinned/native two-pass adapter, not a
// compatibility implementation of the removed pixel-observer API.
const body = async (variant) => {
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
      await fetch(`/tests/fixtures/record-extract/pdf/synthetic-${variant}-2022.pdf`)
    ).arrayBuffer(),
  );
  // Capture the document font boundary before PDF.js constructs any FontFace.
  const bridge = createTwoPassPixelBridge(document),
    budget = createPixelRegionBudget();
  const options = {
    fontExtraProperties: true,
    isEvalSupported: false,
    verbosity: 0,
    standardFontDataUrl: assets + "standard_fonts/",
    cMapUrl: assets + "cmaps/",
    cMapPacked: true,
    wasmUrl: assets + "wasm/",
  };
  const baselineLoading = pdfjs.getDocument({ ...options, data: data.slice() });
  const loading = pdfjs.getDocument({ ...options, data: data.slice() });
  const contexts = new Set(),
    calls = [],
    frames = [],
    bridgeCanvases = [];
  // Re-render the Linux control collision independently of bridge support and
  // composition. Compare A+B with B alone at pixels actually touched by both.
  const targetIndex = 462; // zero-based native text call in both synthetic PDFs
  let probeContext, omitFirst, probeIndex;
  const snapshots = [];
  const snapshot = () =>
    new Uint32Array(
      probeContext.getImageData(0, 0, probeContext.canvas.width, probeContext.canvas.height).data
        .buffer,
    );
  const nativeFill = CanvasRenderingContext2D.prototype.fillText,
    nativeStroke = CanvasRenderingContext2D.prototype.strokeText;
  for (const [method, native] of [
    ["fillText", nativeFill],
    ["strokeText", nativeStroke],
  ])
    CanvasRenderingContext2D.prototype[method] = function (...args) {
      if (this === probeContext) {
        const index = probeIndex++;
        if (index === targetIndex) {
          if (omitFirst) return;
          snapshots.push(snapshot());
        }
        const result = Reflect.apply(native, this, args);
        if (index === targetIndex || index === targetIndex + 1) snapshots.push(snapshot());
        return result;
      }
      const value = Reflect.apply(native, this, args);
      if (contexts.has(this)) calls.push({ method, args: [...args] });
      return value;
    };
  const geometryCalls = [],
    orders = new Map(),
    passNumbers = new Map();
  const geometryOriginals = new Map();
  for (const method of ["fill", "stroke", "fillRect", "strokeRect"]) {
    const original = CanvasRenderingContext2D.prototype[method];
    geometryOriginals.set(method, original);
    CanvasRenderingContext2D.prototype[method] = function (...args) {
      const value = Reflect.apply(original, this, args);
      if (contexts.has(this))
        geometryCalls.push({ method, order: orders.get(this), pass: passNumbers.get(this) });
      return value;
    };
  }
  let livePixels;
  const native = document.createElement("canvas");
  try {
    const page = await (await loading.promise).getPage(1),
      viewport = page.getViewport({ scale: 1 });
    const baselinePage = await (await baselineLoading.promise).getPage(1);
    native.width = Math.ceil(viewport.width);
    native.height = Math.ceil(viewport.height);
    const baselineContext = native.getContext("2d", { willReadFrequently: true });
    await baselinePage.render({ canvas: native, canvasContext: baselineContext, viewport }).promise;
    const expected = new Uint8ClampedArray(
      baselineContext.getImageData(0, 0, native.width, native.height).data,
    );
    const baselineOpaque = expected.every((v, i) => i % 4 !== 3 || v === 255);
    const baselineWhite = expected.every((v) => v === 255);
    const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const baselineEqualsControl =
      variant === "native" ? true : eq(expected, globalThis.__PREFIX_CONTROL_FRAME__);
    if (variant === "native") globalThis.__PREFIX_CONTROL_FRAME__ = expected.slice();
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
            bridgeCanvases.push(canvas);
            passNumbers.set(context, renders);
            const task = replay.render({
              canvas,
              context,
              operationsFilter(index) {
                orders.set(context, index);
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
    let collision;
    if (variant !== "native-suffix-background") {
      for (omitFirst of [false, true]) {
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        probeIndex = 0;
        probeContext = canvas.getContext("2d", { willReadFrequently: true });
        try {
          await baselinePage.render({ canvas, canvasContext: probeContext, viewport }).promise;
          if (probeIndex !== textRows.length) throw Error("native probe glyph census");
          if (
            !omitFirst &&
            !eq(probeContext.getImageData(0, 0, canvas.width, canvas.height).data, expected)
          )
            throw Error("native probe baseline");
        } finally {
          probeContext = undefined;
          canvas.width = canvas.height = 0;
        }
      }
      const [before, a, ab, b] = snapshots;
      const lost = [];
      for (let i = 0; i < before.length; i++) {
        if (before[i] !== a[i] && a[i] !== ab[i] && before[i] !== b[i] && ab[i] === b[i])
          lost.push(i);
      }
      collision = { targetIndex, paintId: textPackets[targetIndex].source.paintId, lost };
    }
    const packetSequence = textPackets.map((p) => ({
      kind: p.source.kind,
      args: p.args,
      glyphOrdinal: p.source.glyphOrdinal,
      callOrdinal: p.source.callOrdinal,
    }));
    const sourceTextPreserved =
      variant === "native"
        ? true
        : JSON.stringify(packetSequence) === JSON.stringify(globalThis.__PREFIX_CONTROL_TEXT__);
    if (variant === "native") globalThis.__PREFIX_CONTROL_TEXT__ = packetSequence;
    // Original ruled fixture has stroke grid and text only (asserted below).
    // Every added source geometry-fill is therefore a background member.
    const backgroundPackets = packets.filter((p) => p.source.kind === "geometry-fill");
    const backgroundSupport = new Set(backgroundPackets.flatMap((p) => p.support));
    const background = backgroundPackets.map((p) => ({
      source: { ...p.source },
      changed: p.changed.length,
      beforeWhite: p.beforeWhite,
      afterWhite: p.afterWhite,
      support: p.support.length,
      beforeText: p.source.operatorOrder < textPackets[0].source.operatorOrder,
      afterText: p.source.operatorOrder > textPackets.at(-1).source.operatorOrder,
      nativeCalls: geometryCalls.filter((c) => c.order === p.source.operatorOrder),
    }));
    const composedWitnesses = textRows.flatMap((row) => {
      const packet = textPackets.find((p) => p.source.paintId === row.paintId);
      const contact = packet?.support.some((pixel) => backgroundSupport.has(pixel));
      return !row.verified &&
        pixels.composedText(row.paintId) &&
        contact &&
        !row.clipLoss &&
        !row.occludedSameColor &&
        !row.boundaryContact
        ? [
            {
              paintId: row.paintId,
              rawVerified: row.verified,
              composed: true,
              backgroundContact: true,
            },
          ]
        : [];
    });
    const glyphSupportFinalWhite = textPackets.every(
      (p) =>
        p.support.length > 0 &&
        p.support.every((pixel) => [0, 1, 2, 3].every((k) => expected[4 * pixel + k] === 255)),
    );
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
      collision,
      passes: ok.renders,
      finalFrameVerified,
      variant,
      baselineOpaque,
      baselineWhite,
      baselineEqualsControl,
      sourceTextPreserved,
      baselineBytes: expected.length,
      background,
      composedWitnesses,
      glyphSupportFinalWhite,
      bridgeCanvases: bridgeCanvases.map((c) => ({ width: c.width, height: c.height })),
      changedTextPackets: textPackets.filter((p) => p.changed.length > 0).length,
      texts: textRows.length,
      contributionDiagnostic: {
        texts: contributionDiagnostic.texts,
        verified: contributionDiagnostic.verified,
        candidateCount: contributionDiagnostic.candidates.length,
        firstCandidates: contributionDiagnostic.candidates.slice(0, 8).map((c) => ({
          assessment: c.assessment,
          missingPacket: c.missingPacket,
          changed: c.packet?.changed.length,
        })),
      },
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
    for (const [method, original] of geometryOriginals)
      CanvasRenderingContext2D.prototype[method] = original;
    native.width = native.height = 0;
    await loading.destroy();
    await baselineLoading.destroy();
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
                packets.push({beforeWhite:pending.tiles.every(t=>t.beforeRGBA.every(v=>v===255)),afterWhite:pending.tiles.every(t=>t.afterRGBA.every(v=>v===255)),source:{...pending.paint.source},args:[...pending.paint.args],support:Array.from(ink.support),changed,rgba,rgbaOmitted:pending.paint.glyph?ink.support.length-rgba.length:0});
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
  page = await browser.newPage();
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
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});

// Sequential within one test: control is a prerequisite, not an unrelated result.
test("native bridge preserves prefix-backed glyphs and withholds suffix-erased glyph contributions", async () => {
  const checkBaseline = (r) => {
    assert.equal(r.baselineOpaque, true);
    assert.ok(r.baselineBytes > 0);
    assert.equal(r.nativeEqual, true);
    assert.equal(r.passes, 2);
    assert.equal(r.finalFrameVerified, true);
    assert.equal(r.callsExact, true);
    assert.equal(r.perGlyph, true);
    assert.equal(r.monotone, true);
    assert.equal(r.retained, 0);
    assert.deepEqual(r.bridgeCanvases, [
      { width: 0, height: 0 },
      { width: 0, height: 0 },
    ]);
    assert.equal(r.revoked, true);
    assert.ok(r.texts >= 32);
    assert.equal(r.changedTextPackets, r.texts);
    assert.equal(r.changedInSupport, r.texts);
    assert.equal(r.sourceTextPreserved, true);
  };
  const control = await page.evaluate(body, "native");
  console.log("PUBLIC_PREFIX_CONTROL=" + JSON.stringify(control));
  checkBaseline(control);
  assert.equal(control.baselineWhite, false);
  const checkContribution = (value) => {
    if (process.platform !== "linux") {
      assert.deepEqual(value.collision.lost, []);
      return assert.equal(value.verified, value.texts);
    }
    // This pinned Linux raster must actually lose A's contribution. The bridge
    // must refuse that exact glyph and no other, even after a white prefix.
    assert.equal(value.texts, 523);
    assert.ok(value.collision?.lost.length > 0, "Linux native A+B equals B on a shared pixel");
    assert.equal(value.contributionDiagnostic.candidateCount, 1);
    const [candidate] = value.contributionDiagnostic.firstCandidates;
    const row = candidate.assessment;
    assert.equal(row.paintId, value.collision.paintId);
    assert.equal(row.disturbedAt, row.paintId + 1);
    assert.equal(row.source.glyphOrdinal, 1);
    assert.equal(row.source.callOrdinal, 1);
    assert.equal(row.verified, false);
    assert.equal(row.composed, false);
    assert.equal(row.effectiveVerified, false);
    assert.equal(row.clipLoss, 0);
    assert.equal(row.occludedSameColor, 0);
    assert.equal(row.boundaryContact, false);
    assert.equal(candidate.missingPacket, false);
    assert.equal(value.verified, value.texts - 1);
  };
  assert.equal(control.collision.paintId, 826);
  checkContribution(control);
  assert.deepEqual(control.background, []);
  const prefix = await page.evaluate(body, "native-prefix-background");
  console.log("PUBLIC_PREFIX_BACKGROUND=" + JSON.stringify(prefix));
  checkBaseline(prefix);
  assert.equal(prefix.baselineEqualsControl, true);
  checkContribution(prefix);
  if (process.platform === "linux") {
    assert.equal(prefix.collision.paintId, 932);
    assert.deepEqual(prefix.collision.lost, control.collision.lost);
  }
  assert.equal(prefix.texts, control.texts);
  assert.ok(prefix.background.length > 1);
  assert.ok(
    prefix.composedWitnesses.length > 0,
    "NATIVE PREMISE: prefix needs a raw-unverified/composed-verified glyph touching actual background support",
  );
  for (const bg of prefix.background) {
    assert.equal(bg.beforeText, true);
    assert.equal(bg.changed, 0);
    assert.equal(bg.beforeWhite, true);
    assert.equal(bg.afterWhite, true);
    assert.ok(bg.support > 0);
    assert.deepEqual(
      bg.nativeCalls.map((c) => c.pass),
      [1, 2],
    );
  }
  const suffix = await page.evaluate(body, "native-suffix-background");
  console.log("PUBLIC_SUFFIX_BACKGROUND=" + JSON.stringify(suffix));
  checkBaseline(suffix);
  assert.equal(suffix.baselineWhite, false, "grid remains outside the erased glyph cells");
  assert.equal(suffix.glyphSupportFinalWhite, true);
  assert.equal(suffix.baselineEqualsControl, false);
  assert.equal(suffix.texts, control.texts);
  assert.equal(suffix.verified, 0);
  assert.equal(suffix.background.length, prefix.background.length);
  assert.ok(suffix.background.reduce((n, bg) => n + bg.changed, 0) > 0);
  for (const bg of suffix.background) {
    assert.equal(bg.afterText, true);
    assert.ok(bg.support > 0);
    assert.deepEqual(
      bg.nativeCalls.map((c) => c.pass),
      [1, 2],
    );
  }
  assert.equal(external, 0);
});
