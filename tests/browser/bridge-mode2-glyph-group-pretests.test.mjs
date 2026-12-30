// Public synthetic source/native integration pretests only. No private records.
// Reader's two consumers and marker's global-glyph gate remain a subsequent gate;
// this file first establishes authenticated mode2 pairs and the missing bridge API.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
const once = (source, anchor, extra) => {
  assert.equal(source.split(anchor).length, 2, "mode2 observation anchor changed");
  return source.replace(anchor, extra + anchor);
};
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/bridge-mode2-cache-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
    plugins: [
      {
        name: "public-mode2-source-native-sideband",
        enforce: "pre",
        transform(source, id) {
          if (id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) {
            let code = once(
              source,
              "      syncFrom(actual);\n      const paint = lease.capture(call);",
              `
      globalThis.__PUBLIC_MODE2_CTM__?.("before-sync", actual, context, call);
`,
            );
            code = once(
              code,
              "      const paint = lease.capture(call);",
              `
      globalThis.__PUBLIC_MODE2_CTM__?.("after-sync", actual, context, call);
`,
            );
            code = once(
              code,
              "      captured.nativeContext = actual;",
              `
      globalThis.__PUBLIC_MODE2_CTM_CAPTURE__?.(captured, actual, call);
`,
            );
            code = once(
              code,
              `  Reflect.apply(
    capture.method === "fillText" ? owner.fillText : context[capture.method],`,
              `
  globalThis.__PUBLIC_MODE2_CTM_SUPPORT__?.(capture, context, clipped);
`,
            );
            code = once(
              code,
              '  const errorCode = "PDF_CAPTURED_GROUP_WITNESS_NOT_VERIFIED";',
              "  globalThis.__PUBLIC_WITNESS_INPUT__?.(input);\n",
            );
            code = once(
              code,
              "      Reflect.apply(callback, sharedReceiver, [amount]);",
              "      globalThis.__PUBLIC_WITNESS_CALLBACK_BEFORE__?.(callback,amount);\n",
            );
            code = code.replace(
              "      Reflect.apply(callback, sharedReceiver, [amount]);",
              "      Reflect.apply(callback, sharedReceiver, [amount]);\n      globalThis.__PUBLIC_WITNESS_CALLBACK_DONE__?.(callback,amount);",
            );
            code = once(
              code,
              "    const result = Reflect.apply(owner.readFrame, target, box) as ImageData;",
              "    globalThis.__PUBLIC_WITNESS_NATIVE__?.(bytes);\n",
            );
            code = once(
              code,
              "          Reflect.apply(finishRetain!, peakReceiver, [selectedFinishExtra]);",
              "          globalThis.__PUBLIC_WITNESS_PEAK_BEFORE__?.(selectedFinishExtra);\n",
            );
            code = code.replace(
              "          Reflect.apply(finishRetain!, peakReceiver, [selectedFinishExtra]);",
              "          Reflect.apply(finishRetain!, peakReceiver, [selectedFinishExtra]);\n          globalThis.__PUBLIC_WITNESS_PEAK_DONE__?.(selectedFinishExtra);",
            );
            code = once(
              code,
              "    Reflect.apply(finishRelease!, peakReceiver, [amount]);",
              "    globalThis.__PUBLIC_WITNESS_PEAK_RELEASE_BEFORE__?.(amount);\n",
            );
            code = code.replace(
              "    Reflect.apply(finishRelease!, peakReceiver, [amount]);",
              "    Reflect.apply(finishRelease!, peakReceiver, [amount]);\n    globalThis.__PUBLIC_WITNESS_PEAK_RELEASE_DONE__?.(amount);",
            );
            code = once(
              code,
              "        const data = context.getImageData(tile.x, tile.y + offsetY, tile.width, rows).data;",
              "        if(visit.read)globalThis.__PUBLIC_WITNESS_ALPHA_NATIVE__?.(chunkBytes);\n",
            );
            return { code, map: null };
          }
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts"))
            return;
          let s = once(
            source,
            '            if (source.kind === "image") {\n              if (!paint.imageTicket',
            `
            if (paint.glyph) globalThis.__PUBLIC_MODE2_NATIVE__?.(pass,{
              source:{...paint.source},method:paint.method,args:[...paint.args],
              glyph:{fontRef:paint.glyph.fontRef,fontChar:paint.glyph.fontChar,unicode:paint.glyph.unicode}
            });
`,
          );
          s = once(
            s,
            "        const glyphs = verification.output.glyphCandidates.map((glyph) => {",
            `
        globalThis.__PUBLIC_MODE2_JOIN__?.([first.output,verification.output].map(output=>
          output.glyphCandidates.filter(g=>g.sourceSlot?.state.mode===2).map(g=>({
            operatorOrder:g.operatorOrder,glyphOrdinal:g.glyphOrdinal,fontRef:g.fontRef,
            fontChar:g.fontChar,unicode:g.unicode,mode:g.sourceSlot.state.mode,
            paints:g.paints.map(p=>({kind:p.kind,callOrdinal:p.callOrdinal}))
          }))));
`,
          );
          s = once(
            s,
            "      const signal = input.signal;",
            "      globalThis.__PUBLIC_WITNESS_LEDGER__?.(charge,()=>reads,READ_LIMIT,LOCAL_READ_LIMIT);\n",
          );
          s = once(
            s,
            "                        const stats = witnessObservation.stats();",
            "                        globalThis.__PUBLIC_WITNESS_STATS__?.(witnessObservation.stats());\n",
          );
          s = once(
            s,
            "        type Pair = {",
            "        globalThis.__PUBLIC_WITNESS_VISIT_CONSUMER__?.(visitComposition,()=>compositionVisits,reserve,release,()=>resident,maxPeak,()=>COMPOSITION_VISIT_LIMIT);\n",
          );
          s = once(
            s,
            "        reads += bytes;",
            "        globalThis.__PUBLIC_WITNESS_CHARGE__?.(bytes);\n",
          );
          s = once(
            s,
            "                      } finally {\n                        closeWitness();",
            "                        globalThis.__PUBLIC_WITNESS_POST_STATS__?.();\n",
          );
          s = once(
            s,
            "            const data = context.getImageData(x, y, w, h).data;",
            "            globalThis.__PUBLIC_WITNESS_BRIDGE_NATIVE_READ__?.(bytes);\n",
          );
          s = once(s, "      const reserve = (bytes: number) => {", "");
          s = s.replace(
            "      const reserve = (bytes: number) => {",
            "      const reserve = (bytes: number) => {\n        globalThis.__PUBLIC_WITNESS_RESERVE_ATTEMPT__?.(bytes,resident,maxPeak);",
          );
          s = once(
            s,
            "            witnessPool = witnessPeakLimit;",
            "            globalThis.__PUBLIC_WITNESS_BASE_FUNDED__?.();\n",
          );
          s = once(
            s,
            "            witnessPool = 0;",
            "            globalThis.__PUBLIC_WITNESS_BASE_RELEASED__?.();\n",
          );
          return { code: s, map: null };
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
async function run(covered, budgetMode = "normal") {
  const page = await browser.newPage(),
    external = [],
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external.push(u.origin);
      return route.abort();
    }
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public mode2 source/native</title>",
      });
    return route.continue();
  });
  try {
    await page.addInitScript((mode) => {
      globalThis.__PUBLIC_WITNESS_BUDGET_MODE__ = mode;
    }, budgetMode);
    await page.goto(origin);
    const result = await page.evaluate(async (covered) => {
      const budgetMode = globalThis.__PUBLIC_WITNESS_BUDGET_MODE__;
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
      const name = covered
        ? "synthetic-native-mode2-small-covered-2022.pdf"
        : "synthetic-native-mode2-small-2022.pdf";
      const data = new Uint8Array(
        await (await fetch("/tests/fixtures/record-extract/pdf/" + name)).arrayBuffer(),
      );
      // Font owner boundary precedes BOTH independent and observed PDF documents.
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
      const baselineLoading = pdfjs.getDocument({ ...options, data: data.slice() }),
        loading = pdfjs.getDocument({ ...options, data: data.slice() });
      const proto = CanvasRenderingContext2D.prototype,
        originals = new Map();
      const contexts = new Map(),
        calls = [[], []],
        events = [[], []],
        frames = [],
        borrowed = [];
      let baselineContext,
        baselineCalls = [],
        omit = new Set(),
        skipped = 0,
        sourceGroups;
      const native = document.createElement("canvas");
      const report = { covered };
      const shared = {
        input: false,
        callbacks: false,
        read: 0,
        visits: 0,
        nativeBytes: 0,
        nativeReads: 0,
        uncharged: 0,
        strategy: null,
        stats: null,
      };
      report.shared = shared;
      shared.peakCallbacks = false;
      shared.extra = 0;
      shared.peakRetains = 0;
      shared.peakReleases = 0;
      shared.peakHeld = 0;
      shared.peakDeltaWrong = 0;
      shared.alphaReads = 0;
      shared.peakAttempt = false;
      shared.finalReadAfterRelease = false;
      let pressureHeld = 0,
        peakResidentBefore = 0;
      shared.denied = [];
      shared.nativeFinishPeak = 0;
      shared.constructorExtraReservations = 0;
      shared.baseReturns = 0;
      shared.alphaChargeFault = false;
      let peakResidentBase = 0,
        baseFunded = false;
      const preExtraReserves = [];
      globalThis.__PUBLIC_WITNESS_BASE_FUNDED__ = () => {
        baseFunded = true;
      };
      globalThis.__PUBLIC_WITNESS_BASE_RELEASED__ = () => {
        shared.baseReturns++;
      };
      globalThis.__PUBLIC_WITNESS_RESERVE_ATTEMPT__ = (bytes, resident, maxPeak) => {
        if (baseFunded && !shared.input) preExtraReserves.push(bytes);
        if (shared.peakHeld > 0)
          shared.nativeFinishPeak = Math.max(
            shared.nativeFinishPeak,
            resident + bytes - peakResidentBase,
          );
        if (bytes > maxPeak - resident && shared.denied.length < 4)
          shared.denied.push({
            bytes,
            resident,
            maxPeak,
            sites: [
              ...new Error().stack.matchAll(/record-extract\/([a-z0-9-]+\.ts):(\d+):(\d+)/g),
            ].map((m) => m.slice(1).join(":")),
          });
      };
      let ledger,
        sharedInput,
        beforeDebt = 0,
        beforeVisits = 0,
        visitConsumer,
        statsVisits = 0;
      const preCharges = [];
      shared.upfront = 0;
      shared.postStatsVisits = 0;
      shared.visitFault = false;
      shared.visitAdmitted = 0;
      shared.nativeAtFault = -1;
      globalThis.__PUBLIC_WITNESS_VISIT_CONSUMER__ = (
        consume,
        visits,
        reserve,
        release,
        resident,
        maxPeak,
        visitLimit,
      ) => {
        visitConsumer = consume;
        Object.assign(ledger, { visits, reserve, release, resident, maxPeak, visitLimit });
      };
      let injectingReadDebt = false;
      globalThis.__PUBLIC_WITNESS_CHARGE__ = (bytes) => {
        if (!shared.input) preCharges.push(bytes);
        if (injectingReadDebt) {
          shared.readBoundary.chargeCalls++;
          shared.readBoundary.charged += bytes;
        }
      };
      globalThis.__PUBLIC_WITNESS_POST_STATS__ = () => {
        shared.postStatsVisits = ledger.visits() - statsVisits;
      };
      globalThis.__PUBLIC_WITNESS_LEDGER__ = (charge, reads, readLimit, localReadLimit) => {
        ledger = { charge, reads, readLimit, localReadLimit };
        shared.readLimit = readLimit;
        shared.localReadLimit = localReadLimit;
      };
      const establishReadBoundary = (q, short) => {
        const cap = ledger.readLimit,
          before = ledger.reads(),
          target = cap - q + (short ? 1 : 0);
        if (
          cap !== 768 * 2 ** 20 ||
          ledger.localReadLimit !== 512 * 2 ** 20 ||
          ![cap, before, q, target].every(Number.isSafeInteger) ||
          before < 0 ||
          q <= 0 ||
          target < before ||
          target > cap
        )
          throw Error("READ_BOUNDARY_PREMISE");
        const resident = ledger.resident();
        shared.readBoundary = { cap, before, q, target, chargeCalls: 0, charged: 0, resident };
        injectingReadDebt = true;
        try {
          ledger.charge(target - before);
        } finally {
          injectingReadDebt = false;
        }
        Object.assign(shared.readBoundary, {
          after: ledger.reads(),
          residentAfter: ledger.resident(),
        });
        if (ledger.reads() !== target) throw Error("READ_BOUNDARY_TARGET_PREMISE");
      };
      globalThis.__PUBLIC_WITNESS_INPUT__ = (input) => {
        shared.input = true;
        sharedInput = input;
        shared.callbacks =
          typeof input.accounting?.consumeReadBytes === "function" &&
          typeof input.accounting?.consumeVisits === "function";
        shared.strategy = input.strategy ?? "independent";
        shared.peakCallbacks =
          typeof input.finishPeakAccounting?.retainBytes === "function" &&
          typeof input.finishPeakAccounting?.releaseBytes === "function";
        shared.extra = (input.finishPeakLimit ?? input.limits.peakBytes) - input.limits.peakBytes;
        shared.basePeak = input.limits.peakBytes;
        shared.finishPeak = input.finishPeakLimit;
        shared.constructorExtraReservations = preExtraReserves.filter(
          (bytes) => bytes === shared.extra,
        ).length;
        const width = input.context.canvas.width,
          height = input.context.canvas.height;
        shared.firstBBytes = 4 * width * height;
        let required = 12 * width * height;
        for (const g of input.groups) {
          let l = width,
            t = height,
            r = -1,
            b = -1;
          for (const p of g.witnessPixels) {
            const x = p % width,
              y = Math.floor(p / width);
            l = Math.min(l, x);
            r = Math.max(r, x);
            t = Math.min(t, y);
            b = Math.max(b, y);
          }
          required += 4 * (r - l + 1) * (b - t + 1);
        }
        shared.upfront = preCharges.filter((n) => n === required).length;
        if (["exact", "short"].includes(budgetMode)) {
          const size = input.context.canvas.width * input.context.canvas.height * 4;
          establishReadBoundary(size, budgetMode === "short");
        }
      };
      globalThis.__PUBLIC_WITNESS_PEAK_BEFORE__ = (amount) => {
        shared.extra = amount; // Actual selected lease, not its immutable constructor ceiling.
        shared.peakAttempt = true;
        if (
          ["peak-exact", "peak-short"].includes(budgetMode) ||
          budgetMode.startsWith("peak-workspace:")
        ) {
          const workspace = budgetMode.startsWith("peak-workspace:")
            ? Number(budgetMode.split(":")[1])
            : 0;
          const pressure =
            ledger.maxPeak -
            ledger.resident() -
            amount -
            workspace +
            (budgetMode === "peak-short" ? 1 : 0);
          if (pressure < 0) throw Error("PEAK_FAULT_PREMISE");
          ledger.reserve(pressure);
          pressureHeld = pressure;
        }
        peakResidentBefore = ledger.resident();
      };
      globalThis.__PUBLIC_WITNESS_PEAK_DONE__ = (amount) => {
        shared.peakRetains++;
        shared.peakHeld += amount;
        peakResidentBase = ledger.resident();
        if (ledger.resident() - peakResidentBefore !== amount) shared.peakDeltaWrong++;
      };
      globalThis.__PUBLIC_WITNESS_PEAK_RELEASE_BEFORE__ = () => {
        peakResidentBefore = ledger.resident();
      };
      globalThis.__PUBLIC_WITNESS_PEAK_RELEASE_DONE__ = (amount) => {
        shared.peakReleases++;
        shared.peakHeld -= amount;
        if (peakResidentBefore - ledger.resident() !== amount) shared.peakDeltaWrong++;
      };
      globalThis.__PUBLIC_WITNESS_ALPHA_NATIVE__ = (bytes) => {
        shared.alphaReads++;
        shared.nativeBytes += bytes;
        if (shared.read < shared.nativeBytes || shared.peakHeld !== shared.extra)
          shared.uncharged++;
      };
      globalThis.__PUBLIC_WITNESS_BRIDGE_NATIVE_READ__ = () => {
        if (shared.peakReleases > 0) shared.finalReadAfterRelease = shared.peakHeld === 0;
      };
      globalThis.__PUBLIC_WITNESS_CALLBACK_BEFORE__ = (callback, amount) => {
        if (callback === sharedInput.accounting?.consumeReadBytes && shared.nativeReads === 0)
          shared.firstBRequest = amount;
        if (
          budgetMode === "peak-alpha-read-fail" &&
          callback === sharedInput.accounting?.consumeReadBytes &&
          shared.peakRetains > 0 &&
          !shared.alphaChargeFault
        ) {
          if (
            shared.peakRetains !== 1 ||
            shared.peakReleases !== 0 ||
            shared.alphaReads !== 0 ||
            shared.nativeReads !== 3
          )
            throw Error("FIRST_ALPHA_READ_PREMISE");
          establishReadBoundary(amount, true);
          shared.alphaChargeFault = true;
        }
        if (
          budgetMode.startsWith("visit-") &&
          callback === sharedInput.accounting?.consumeVisits &&
          shared.nativeReads >= 1 &&
          !shared.visitFault
        ) {
          shared.visitFault = true;
          shared.nativeAtFault = shared.nativeReads;
          const actualLimit = ledger.visitLimit(),
            counter = ledger.visits();
          if (
            !Number.isSafeInteger(actualLimit) ||
            actualLimit <= 0 ||
            !Number.isSafeInteger(amount) ||
            amount <= 0 ||
            !Number.isSafeInteger(counter) ||
            counter < 0
          )
            throw Error("VISIT_BOUNDARY_INTEGER_PREMISE");
          const target = actualLimit - amount + (budgetMode === "visit-short" ? 1 : 0);
          if (!Number.isSafeInteger(target) || target < counter || target > actualLimit)
            throw Error("VISIT_BOUNDARY_TARGET_PREMISE");
          while (ledger.visits() < target) visitConsumer();
          if (ledger.visits() !== target) throw Error("VISIT_BOUNDARY_EXACT_COUNTER_PREMISE");
          shared.visitBoundaryEstablished = true;
        }
        beforeDebt = ledger.reads();
        beforeVisits = ledger.visits();
      };
      globalThis.__PUBLIC_WITNESS_CALLBACK_DONE__ = (callback, amount) => {
        if (callback === sharedInput.accounting?.consumeReadBytes) {
          shared.read += amount;
          if (ledger.reads() - beforeDebt !== amount) shared.uncharged++;
        }
        if (callback === sharedInput.accounting?.consumeVisits) {
          shared.visits += amount;
          if (ledger.visits() - beforeVisits !== amount) shared.uncharged++;
          if (shared.visitFault) shared.visitAdmitted++;
        }
      };
      globalThis.__PUBLIC_WITNESS_NATIVE__ = (bytes) => {
        if (shared.nativeReads === 0) shared.firstBNative = bytes;
        shared.nativeReads++;
        shared.nativeBytes += bytes;
        if (shared.read < shared.nativeBytes) shared.uncharged++;
      };
      globalThis.__PUBLIC_WITNESS_STATS__ = (stats) => {
        shared.stats = stats;
        statsVisits = ledger.visits();
      };

      const nativeGetTransform = proto.getTransform,
        captureMatrices = new WeakMap();
      const ctm = (c) => {
        const m = Reflect.apply(nativeGetTransform, c, []);
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      };
      const trace = {
        before: [0, 0],
        mirrors: [0, 0],
        support: [0, 0],
        mismatches: [],
        missingBinding: 0,
      };
      const mismatch = (stage, pass, id, expected, actual) => {
        if (expected.some((v, i) => v !== actual[i]) && trace.mismatches.length < 8)
          trace.mismatches.push({ stage, pass, id, expected, actual });
      };
      globalThis.__PUBLIC_MODE2_CTM__ = (stage, actual, mirror, call) => {
        const pass = contexts.get(actual);
        if (pass === undefined) return;
        if (stage === "before-sync") trace.before[pass]++;
        else {
          trace.mirrors[pass]++;
          mismatch(stage, pass, call.id, ctm(actual), ctm(mirror));
        }
      };
      globalThis.__PUBLIC_MODE2_CTM_CAPTURE__ = (capture, actual, call) => {
        const pass = contexts.get(actual);
        if (pass !== undefined)
          captureMatrices.set(capture, { pass, id: call.id, matrix: ctm(actual) });
      };
      globalThis.__PUBLIC_MODE2_CTM_SUPPORT__ = (capture, scratch) => {
        const bound = captureMatrices.get(capture);
        if (!bound) {
          trace.missingBinding++;
          return;
        }
        trace.support[bound.pass]++;
        mismatch("support-replay", bound.pass, bound.id, bound.matrix, ctm(scratch));
      };
      let pixels,
        stage = "independent-baseline";
      globalThis.__PUBLIC_MODE2_NATIVE__ = (pass, row) => events[pass].push(row);
      globalThis.__PUBLIC_MODE2_JOIN__ = (groups) => {
        sourceGroups = groups;
      };
      for (const method of ["fillText", "strokeText"]) {
        const descriptor = Object.getOwnPropertyDescriptor(proto, method);
        originals.set(method, descriptor);
        Object.defineProperty(proto, method, {
          ...descriptor,
          value: function (...args) {
            if (this === baselineContext) {
              const index = baselineCalls.length;
              baselineCalls.push({ method, args: [...args] });
              if (omit.has(index)) {
                skipped++;
                return;
              }
            }
            const result = Reflect.apply(descriptor.value, this, args);
            if (contexts.has(this)) calls[contexts.get(this)].push({ method, args: [...args] });
            return result;
          },
        });
      }
      const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      try {
        const actualPage = await (await loading.promise).getPage(2),
          baselinePage = await (await baselineLoading.promise).getPage(2);
        const viewport = actualPage.getViewport({ scale: 1 });
        const raster = async (ids) => {
          native.width = Math.ceil(viewport.width);
          native.height = Math.ceil(viewport.height);
          baselineContext = native.getContext("2d", { willReadFrequently: true });
          baselineCalls = [];
          omit = new Set(ids);
          skipped = 0;
          await baselinePage.render({ canvas: native, canvasContext: baselineContext, viewport })
            .promise;
          return {
            rgba: new Uint8ClampedArray(
              baselineContext.getImageData(0, 0, native.width, native.height).data,
            ),
            calls: baselineCalls,
            skipped,
          };
        };
        const baseline = await raster([]);
        report.baseline = {
          bytes: baseline.rgba.length,
          opaque: baseline.rgba.every((v, i) => i % 4 !== 3 || v === 255),
          nativeTextCalls: baseline.calls.length,
        };
        const raw = await actualPage.getOperatorList(),
          source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
        const refs = new Set();
        raw.fnArray.forEach((op, i) => {
          if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
        });
        await Promise.all(
          [...refs].map((id) => new Promise((done) => actualPage.commonObjs.get(id, done))),
        );
        const controller = new AbortController();
        const replay = createPinnedPageReplay({
          signal: controller.signal,
          page: actualPage,
          source,
          OPS: pdfjs.OPS,
          viewport,
        });
        let passes = 0;
        stage = "observed-source-native";
        const output = await bridge.observePage({
          signal: controller.signal,
          operators: source,
          OPS: pdfjs.OPS,
          viewport,
          supportedPaints: "fill-and-stroke",
          supportedClips: "rectangular-end-path",
          supportedGeometry: "source-paths",
          regionBudget: budget,
          resolveFont: (id) => actualPage.commonObjs.get(id),
          render({ canvas, context, operationsFilter }) {
            const pass = passes++;
            contexts.set(context, pass);
            borrowed.push(canvas);
            const task = replay.render({ canvas, context, operationsFilter });
            return {
              cancel: () => Reflect.apply(task.cancel, task, []),
              promise: task.promise
                .then(() => {
                  frames.push(
                    new Uint8ClampedArray(
                      context.getImageData(0, 0, canvas.width, canvas.height).data,
                    ),
                  );
                })
                .finally(() => contexts.delete(context)),
            };
          },
          getTextPaints: () =>
            collectPageStructure(
              source,
              {
                page: 2,
                width: viewport.width,
                height: viewport.height,
                transform: viewport.transform,
              },
              pdfjs.OPS,
              replay.getRecordedBBoxes(),
            ).textPaints ?? [],
        });
        pixels = output.pixels;
        report.passes = passes;
        report.finalFrameVerified = pixels.finalFrameVerified;
        report.nativeEqual = frames.length === 2 && frames.every((f) => equal(f, baseline.rgba));
        report.originalCallsExact = calls.every((c) => same(c, baseline.calls));
        report.eventCallsExact = events.every((rows, i) =>
          same(
            rows.map((r) => ({ method: r.method, args: r.args })),
            calls[i],
          ),
        );
        report.sourceGroups = sourceGroups;
        report.sourcePassesEqual = same(sourceGroups?.[0], sourceGroups?.[1]);
        stage = "mode2-exact-join";
        const assessments = pixels.assessments;
        const joined = sourceGroups[1].map((g) => {
          const pair = g.paints.map((p) => {
            const matches = events[1]
              .map((row, index) => ({ row, index }))
              .filter(
                ({ row }) =>
                  row.source.operatorOrder === g.operatorOrder &&
                  row.source.glyphOrdinal === g.glyphOrdinal &&
                  row.source.callOrdinal === p.callOrdinal &&
                  row.source.kind === `text-${p.kind}`,
              );
            if (matches.length !== 1) throw Error("MODE2_NATIVE_JOIN_NOT_UNIQUE");
            const { row, index } = matches[0];
            if (
              row.glyph.fontRef !== g.fontRef ||
              row.glyph.fontChar !== g.fontChar ||
              row.glyph.unicode !== g.unicode
            )
              throw Error("MODE2_NATIVE_FONT_JOIN_MISMATCH");
            const assessment = assessments.find((a) => a.paintId === row.source.paintId);
            if (
              !assessment ||
              !["paintId", "operatorOrder", "glyphOrdinal", "callOrdinal", "kind"].every(
                (key) => assessment.source[key] === row.source[key],
              )
            )
              throw Error("MODE2_ASSESSMENT_JOIN_MISMATCH");
            return {
              paintId: row.source.paintId,
              nativeCallIndex: index,
              kind: p.kind,
              assessment: { ...assessment, source: { ...assessment.source } },
            };
          });
          return { ...g, pair };
        });
        report.joined = joined;
        report.selfStrokeDisturbances = joined.filter(
          (g) =>
            g.pair.length === 2 &&
            !g.pair[0].assessment.verified &&
            g.pair[0].assessment.disturbedAt === g.pair[1].paintId,
        ).length;
        // Independent original PDF renderer: omit exactly the TWO matched native
        // calls only; PDF.js retains text advance, state, clip and later paints.
        // Baseline call sequence equality above is mandatory for this index join.
        stage = "independent-whole-group-omission";
        report.omissions = [];
        for (const g of joined) {
          const counter = await raster(g.pair.map((p) => p.nativeCallIndex));
          let different = 0;
          for (let i = 0; i < baseline.rgba.length; i += 4)
            if ([0, 1, 2, 3].some((k) => baseline.rgba[i + k] !== counter.rgba[i + k])) different++;
          report.omissions.push({
            operatorOrder: g.operatorOrder,
            glyphOrdinal: g.glyphOrdinal,
            unicode: g.unicode,
            callsExact: same(counter.calls, baseline.calls),
            skipped: counter.skipped,
            differentPixels: different,
          });
        }
        const repeated = await raster([]);
        report.repeatedBaselineEqual =
          equal(repeated.rgba, baseline.rgba) && same(repeated.calls, baseline.calls);
        // No test receipt or numeric DTO authorizes the production bridge query.
        stage = "group-contribution-api";
        report.capability = typeof pixels.glyphGroupContribution === "function";
        if (report.capability) {
          const originalAssessments = JSON.stringify(assessments);
          report.groupResults = joined.map((g) => ({
            operatorOrder: g.operatorOrder,
            glyphOrdinal: g.glyphOrdinal,
            values: g.pair.map((p) => pixels.glyphGroupContribution(p.paintId)),
          }));
          const memberIds = new Set(joined.flatMap((g) => g.pair.map((p) => p.paintId)));
          report.nonmemberTextResults = events[1]
            .filter((row) => !memberIds.has(row.source.paintId))
            .map((row) => ({
              paintId: row.source.paintId,
              kind: row.source.kind,
              value: pixels.glyphGroupContribution(row.source.paintId),
            }));
          report.assessmentsUnchanged = originalAssessments === JSON.stringify(pixels.assessments);
        }
      } catch (error) {
        report.error = String(error?.message ?? error);
        report.failedStage = stage;
      } finally {
        if (ledger) shared.readDebtAfter = ledger.reads();
        if (pressureHeld) {
          ledger.release(pressureHeld);
          pressureHeld = 0;
        }
        bridge.dispose();
        report.borrowedReleased =
          borrowed.length === 2 && borrowed.every((c) => c.width === 0 && c.height === 0);
        report.retained = getPixelRegionStats(budget).retainedBytes;
        if (pixels) {
          try {
            void pixels.assessments;
            report.revoked = false;
          } catch {
            report.revoked = true;
          }
        }
        if (report.capability && report.joined?.[0]?.pair?.[0]) {
          try {
            pixels.glyphGroupContribution(report.joined[0].pair[0].paintId);
            report.groupQueryRevoked = false;
          } catch {
            report.groupQueryRevoked = true;
          }
        }
        disposePixelRegionBudget(budget);
        for (const [method, d] of originals) Object.defineProperty(proto, method, d);
        report.transformTrace = trace;
        delete globalThis.__PUBLIC_MODE2_CTM__;
        delete globalThis.__PUBLIC_MODE2_CTM_CAPTURE__;
        delete globalThis.__PUBLIC_MODE2_CTM_SUPPORT__;
        delete globalThis.__PUBLIC_MODE2_NATIVE__;
        delete globalThis.__PUBLIC_MODE2_JOIN__;
        native.width = native.height = 0;
        await loading.destroy();
        await baselineLoading.destroy();
      }
      return report;
    }, covered);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await page.close();
  }
}
for (const covered of [false, true])
  test(`mode2 source-native group bridge: ${covered ? "covered" : "normal"}`, async () => {
    const r = await run(covered);
    await mkdir(resolve(root, "work/p8-review"), { recursive: true });
    await writeFile(
      resolve(root, `work/p8-review/mode2-transform-${covered ? "covered" : "normal"}.json`),
      JSON.stringify(
        { failedStage: r.failedStage, error: r.error, trace: r.transformTrace },
        null,
        2,
      ) + "\n",
    );
    const { transformTrace, ...originalReport } = r;
    console.log("PUBLIC_MODE2_GLYPH_GROUP=" + JSON.stringify(originalReport));
    assert.equal(r.error, undefined, `NATIVE/SOURCE PREMISE FAILED at ${r.failedStage}`);
    assert.ok(r.baseline.bytes > 0);
    assert.equal(r.baseline.opaque, true);
    assert.equal(r.passes, 2);
    assert.equal(r.finalFrameVerified, true);
    assert.equal(r.nativeEqual, true);
    assert.ok(transformTrace.before.every((n) => n > 0));
    assert.deepEqual(transformTrace.mirrors, transformTrace.before);
    assert.ok(transformTrace.support[0] > 0, "pass0 native support replay was not observed");
    assert.equal(transformTrace.missingBinding, 0);
    assert.equal(
      transformTrace.mismatches.length,
      0,
      "actual/mirror/support exact CTM mismatch; see ignored work diagnostic",
    );
    assert.equal(r.originalCallsExact, true);
    assert.equal(r.eventCallsExact, true);
    assert.equal(r.sourcePassesEqual, true);
    assert.equal(r.joined.length, 6);
    for (const g of r.joined) {
      assert.equal(g.mode, 2);
      assert.deepEqual(
        g.pair.map((p) => p.kind),
        ["fill", "stroke"],
      );
      assert.equal(g.pair[1].nativeCallIndex, g.pair[0].nativeCallIndex + 1);
    }
    assert.equal(r.omissions.length, 6);
    assert.ok(r.omissions.every((o) => o.callsExact && o.skipped === 2));
    assert.equal(r.repeatedBaselineEqual, true);
    if (!covered) {
      assert.ok(r.selfStrokeDisturbances > 0);
      assert.ok(r.omissions.every((o) => o.differentPixels > 0));
    } else {
      assert.equal(r.omissions.filter((o) => o.differentPixels === 0).length, 5);
      assert.equal(r.omissions.filter((o) => o.differentPixels > 0).length, 1);
      const sameUnicode = r.omissions.filter((o) => o.unicode === "1");
      assert.equal(sameUnicode.length, 2);
      assert.deepEqual(
        sameUnicode.map((o) => o.differentPixels > 0).sort(),
        [false, true],
        "another glyph of the same unicode cannot substitute for the covered group",
      );
    }
    assert.equal(r.borrowedReleased, true);
    assert.equal(r.retained, 0);
    assert.equal(r.revoked, true);
    assert.equal(
      r.capability,
      true,
      "CAPABILITY RED after authenticated source/native mode2 pairs and independent omission oracle: glyphGroupContribution missing",
    );
    assert.equal(r.assessmentsUnchanged, true);
    assert.ok(
      r.nonmemberTextResults.length > 0,
      "fixture must contain actual text outside mode2 groups",
    );
    assert.ok(
      r.nonmemberTextResults.every(
        (row) => (row.kind === "text-fill" || row.kind === "text-stroke") && row.value === false,
      ),
      "every actual text paint outside authenticated groups must remain unauthorized",
    );
    assert.equal(
      r.groupQueryRevoked,
      true,
      "the new query must reject a previously queried member after dispose",
    );
    assert.deepEqual(
      r.groupResults,
      r.omissions.map((o) => ({
        operatorOrder: o.operatorOrder,
        glyphOrdinal: o.glyphOrdinal,
        values: [o.differentPixels > 0, o.differentPixels > 0],
      })),
    );
  });

test("mode2 bridge shares actual witness read and visit debt before native work", async () => {
  const r = await run(false);
  assert.equal(r.error, undefined, `native/source premise: ${r.failedStage}`);
  assert.equal(r.finalFrameVerified, true);
  assert.equal(r.nativeEqual, true);
  assert.equal(r.shared.input, true);
  assert.equal(r.shared.strategy, "same-pass-batched");
  assert.equal(r.shared.upfront, 0, "base allowance is not actual read debt");
  assert.equal(r.shared.postStatsVisits, 0, "stats must not be added to global visits again");
  assert.equal(r.shared.callbacks, true, "bridge must pass the real shared ledger callbacks");
  assert.ok(r.shared.read > 0);
  assert.ok(r.shared.visits > 0);
  assert.equal(r.shared.readLimit, 768 * 2 ** 20);
  assert.equal(r.shared.localReadLimit, 512 * 2 ** 20);
  assert.ok(Number.isSafeInteger(r.shared.firstBRequest) && r.shared.firstBRequest > 0);
  assert.equal(r.shared.firstBRequest, r.shared.firstBBytes);
  assert.equal(r.shared.firstBNative, r.shared.firstBRequest);
  assert.equal(r.shared.read, r.shared.nativeBytes);
  assert.equal(r.shared.uncharged, 0);
  assert.equal(r.shared.read, r.shared.stats.readBytes);
  assert.equal(r.shared.visits, r.shared.stats.visits);
  assert.equal(r.borrowedReleased, true);
  assert.equal(r.retained, 0);
});
const assertReadBoundary = (shared, short) => {
  assert.equal(shared.readLimit, 768 * 2 ** 20, "fixed global cap");
  assert.equal(shared.localReadLimit, 512 * 2 ** 20, "fixed subordinate cap");
  const b = shared.readBoundary;
  assert.ok(b, "original charge boundary was reached");
  for (const n of [b.cap, b.before, b.q, b.target, b.after, b.charged, b.resident, b.residentAfter])
    assert.ok(Number.isSafeInteger(n) && n >= 0);
  assert.ok(b.q > 0);
  assert.equal(b.cap, shared.readLimit);
  assert.equal(b.target, b.cap - b.q + (short ? 1 : 0));
  assert.ok(b.target >= b.before && b.target <= b.cap);
  assert.equal(b.after, b.target);
  assert.equal(b.chargeCalls, 1, "original charge guard admitted the ledger-only consumption");
  assert.equal(b.charged, b.target - b.before);
  assert.equal(b.residentAfter, b.resident, "ledger consumption retains no memory");
  assert.equal(shared.readDebtAfter, short ? b.target : b.cap);
};
for (const mode of ["exact", "short"])
  test(`mode2 bridge original shared read first B ${mode}`, async () => {
    const r = await run(false, mode);
    assert.equal(r.shared.input, true);
    assertReadBoundary(r.shared, mode === "short");
    assert.equal(r.shared.firstBRequest, r.shared.readBoundary.q);
    assert.equal(r.shared.firstBNative, mode === "exact" ? r.shared.readBoundary.q : undefined);
    assert.notEqual(r.error, undefined);
    assert.equal(r.shared.nativeReads, mode === "exact" ? 1 : 0);
    assert.equal(r.shared.stats, null);
    assert.equal(r.retained, 0);
  });

for (const mode of ["visit-exact", "visit-short"])
  test(`mode2 bridge original composition admission ${mode}`, async () => {
    const r = await run(false, mode);
    assert.equal(r.shared.visitFault, true);
    assert.equal(
      r.shared.visitBoundaryEstablished,
      true,
      "original ledger reached its exact target",
    );
    assert.notEqual(r.error, undefined);
    assert.equal(r.shared.visitAdmitted, mode === "visit-exact" ? 1 : 0);
    assert.equal(r.shared.nativeReads, r.shared.nativeAtFault);
    assert.equal(r.shared.stats, null);
    assert.equal(r.retained, 0);
  });

test("mode2 bridge funds batched alpha only at finish and releases extra before final read", async () => {
  const r = await run(false);
  assert.equal(r.error, undefined, `native/source premise: ${r.failedStage}`);
  assert.equal(r.nativeEqual, true);
  assert.equal(r.finalFrameVerified, true);
  assert.equal(r.shared.strategy, "same-pass-batched");
  assert.equal(r.shared.peakCallbacks, true);
  assert.ok(r.shared.extra > 0 && r.shared.extra <= r.shared.basePeak);
  assert.ok(r.shared.finishPeak <= 128 * 2 ** 20);
  assert.equal(r.shared.peakAttempt, true);
  assert.equal(r.shared.constructorExtraReservations, 0);
  assert.equal(r.shared.baseReturns, 1);
  assert.equal(r.shared.peakRetains, 1);
  assert.equal(r.shared.peakReleases, 1);
  assert.equal(r.shared.peakHeld, 0);
  assert.equal(r.shared.peakDeltaWrong, 0);
  assert.ok(r.shared.alphaReads > 0);
  assert.equal(r.shared.uncharged, 0);
  assert.equal(r.shared.finalReadAfterRelease, true);
  assert.equal(r.retained, 0);
});
for (const mode of ["peak-exact", "peak-short"])
  test(`mode2 bridge original finish peak reserve ${mode}`, async () => {
    const r = await run(false, mode);
    assert.equal(r.shared.peakAttempt, true);
    if (mode === "peak-exact") {
      assert.equal(r.shared.peakRetains, 1);
      assert.equal(r.shared.peakReleases, 1);
      assert.equal(r.shared.peakDeltaWrong, 0);
      assert.notEqual(r.error, undefined);
      assert.ok(
        r.shared.denied.some(
          (d) =>
            d.bytes > 0 && d.sites.some((site) => site.startsWith("native-transform-recipe.ts:")),
        ),
        "separate native replay workspace still needs original admission",
      );
    } else {
      assert.notEqual(r.error, undefined);
      assert.equal(r.shared.peakRetains, 0);
      assert.equal(r.shared.alphaReads, 0);
      assert.equal(r.shared.peakReleases, 0);
    }
    assert.equal(r.shared.peakHeld, 0);
    assert.equal(r.retained, 0);
  });

test("mode2 bridge exact finish lease plus observed native workspace preserves full source frame", async () => {
  const control = await run(false);
  assert.equal(control.error, undefined);
  assert.ok(control.shared.nativeFinishPeak > 0);
  const r = await run(false, `peak-workspace:${control.shared.nativeFinishPeak}`);
  assert.equal(r.error, undefined, JSON.stringify({ error: r.error, shared: r.shared }));
  assert.equal(r.nativeEqual, true);
  assert.equal(r.finalFrameVerified, true);
  assert.ok(r.shared.alphaReads > 0);
  assert.equal(r.shared.peakRetains, 1);
  assert.equal(r.shared.peakReleases, 1);
  assert.equal(r.shared.peakHeld, 0);
  assert.equal(r.shared.peakDeltaWrong, 0);
  assert.equal(r.shared.finalReadAfterRelease, true);
  assert.equal(r.retained, 0);
});

test("mode2 bridge first alpha shared read failure returns successful extra and base exactly once", async () => {
  const r = await run(false, "peak-alpha-read-fail");
  assert.notEqual(r.error, undefined);
  assert.equal(r.shared.alphaChargeFault, true);
  assertReadBoundary(r.shared, true);
  assert.equal(r.shared.peakRetains, 1);
  assert.equal(r.shared.peakReleases, 1);
  assert.equal(r.shared.baseReturns, 1);
  assert.equal(r.shared.alphaReads, 0);
  assert.equal(r.shared.nativeReads, 3);
  assert.equal(r.shared.stats, null);
  assert.equal(r.shared.peakHeld, 0);
  assert.equal(r.shared.constructorExtraReservations, 0);
  assert.equal(r.retained, 0);
  assert.equal(r.borrowedReleased, true);
});
