// Synthetic numeric debt faults, not physical work measurements. Only the real
// bridge charge function consumes fault bytes; limits and verdicts stay original.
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
  cache = await mkdtemp(resolve(tmpdir(), "p8-read-floor-boundary-"));
  server = await createServer({
    root,
    configFile: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "explicit-read-debt-fault",
        enforce: "pre",
        transform(source, id) {
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts"))
            return;
          const once = (a, b) => {
            assert.equal(source.split(a).length, 2, a);
            source = source.replace(a, b);
          };
          for (const [stage, expr] of [
            ["support", "2 * pageBytes"],
            ["witness", "pageBytes"],
          ])
            once(
              `readBytes: readAllowance(${expr})`,
              `readBytes: (()=>{globalThis.__floorStage="${stage}";return readAllowance(${expr});})()`,
            );
          once(
            "      const readAllowance = (futureBytes: number) => {",
            `      const readAllowance = (futureBytes: number) => {
    const syntheticDebt=globalThis.__floorFault?.(globalThis.__floorStage,reads,READ_LIMIT,futureBytes) ?? 0;
    if(syntheticDebt) charge(syntheticDebt);
    globalThis.__floorAfterFault?.(globalThis.__floorStage,reads,READ_LIMIT,futureBytes);`,
          );
          once(
            "        return Math.min(LOCAL_READ_LIMIT, remaining - futureBytes);",
            "        const allowance = Math.min(LOCAL_READ_LIMIT, remaining - futureBytes);\n        globalThis.__floorAllowance?.(globalThis.__floorStage,allowance,reads);\n        return allowance;",
          );
          once(
            "        reads += bytes;",
            "        reads += bytes;\n        globalThis.__floorCharge?.(bytes,reads);",
          );
          once(
            "        support = observePageSupport({",
            '        support = ((args)=>{globalThis.__floorEntry?.("support",args.limits.readBytes);return observePageSupport(args);})({',
          );
          once(
            "witnessObservation = beginCapturedGroupWitnessObservation({",
            'witnessObservation = ((args)=>{globalThis.__floorEntry?.("witness",args.limits.readBytes);return beginCapturedGroupWitnessObservation(args);})({',
          );
          return { code: source, map: null };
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
async function run(stage, short) {
  const page = await browser.newPage();
  let external = 0;
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== new URL(origin).origin) {
      external++;
      return r.abort();
    }
    if (u.pathname.startsWith("/work/")) return r.abort();
    if (u.pathname === "/")
      return r.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Synthetic floor boundary</title>",
      });
    return r.continue();
  });
  try {
    await page.goto(origin);
    const report = await page.evaluate(
      async ({ stage, short }) => {
        const proto = CanvasRenderingContext2D.prototype,
          read = Object.getOwnPropertyDescriptor(proto, "getImageData"),
          fill = Object.getOwnPropertyDescriptor(proto, "fillText"),
          stroke = Object.getOwnPropertyDescriptor(proto, "strokeText");
        let nativeReads = 0,
          nativeText = 0,
          scratchText = 0,
          fault,
          output,
          error,
          after,
          allowance;
        const sourceContexts = new WeakSet();
        const charges = [],
          entries = [],
          borrowed = [];
        Object.defineProperty(proto, "getImageData", {
          ...read,
          value: function (...args) {
            nativeReads++;
            return Reflect.apply(read.value, this, args);
          },
        });
        for (const [key, d] of [
          ["fillText", fill],
          ["strokeText", stroke],
        ])
          Object.defineProperty(proto, key, {
            ...d,
            value: function (...args) {
              nativeText++;
              if (!sourceContexts.has(this)) scratchText++;
              return Reflect.apply(d.value, this, args);
            },
          });
        globalThis.__floorFault = (s, spent, limit, future) => {
          if (s !== stage || fault) return 0;
          const debt = limit - spent - (future - Number(short));
          if (!Number.isSafeInteger(debt) || debt < 0)
            throw Error("FAULT_PREMISE_REMAINING_TOO_SMALL");
          fault = {
            stage: s,
            spent,
            limit,
            future,
            debt,
            nativeReads,
            nativeText,
            scratchText,
            chargeIndex: charges.length,
          };
          return debt;
        };
        globalThis.__floorAfterFault = (s, spent, limit, future) => {
          if (fault && s === stage) after = { spent, limit, future };
        };
        globalThis.__floorAllowance = (s, value, spent) => {
          if (fault && s === stage) allowance = { value, spent };
        };
        globalThis.__floorCharge = (bytes, total) => charges.push({ bytes, total });
        globalThis.__floorEntry = (s, budget) =>
          entries.push({ stage: s, budget, afterFault: !!fault });
        const { createTwoPassPixelBridge } =
          await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
        const { createPinnedPageReplay } =
          await import("/lib/trace/record-extract/pinned-page-replay.ts");
        const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
        const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
        const { createPixelRegionBudget, getPixelRegionStats, disposePixelRegionBudget } =
          await import("/lib/trace/record-extract/pixel-region-index.ts");
        const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs"),
          assets = "/trace-pdfjs/6.3.289/";
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const bridge = createTwoPassPixelBridge(document),
          budget = createPixelRegionBudget();
        const data = new Uint8Array(
          await (
            await fetch("/tests/fixtures/record-extract/pdf/synthetic-native-mode2-small-2022.pdf")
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
        let passes = 0,
          retained;
        try {
          const p = await (await loading.promise).getPage(2),
            viewport = p.getViewport({ scale: 1 }),
            raw = await p.getOperatorList(),
            source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
          const refs = new Set();
          raw.fnArray.forEach((op, i) => {
            if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
          });
          await Promise.all(
            [...refs].map((id) => new Promise((done) => p.commonObjs.get(id, done))),
          );
          const signal = new AbortController().signal,
            replay = createPinnedPageReplay({ signal, page: p, source, OPS: pdfjs.OPS, viewport });
          output = await bridge.observePage({
            signal,
            operators: source,
            OPS: pdfjs.OPS,
            viewport,
            supportedPaints: "fill-and-stroke",
            supportedClips: "rectangular-end-path",
            supportedGeometry: "source-paths",
            regionBudget: budget,
            resolveFont: (id) => p.commonObjs.get(id),
            render(options) {
              passes++;
              sourceContexts.add(options.context);
              borrowed.push(options.canvas);
              return replay.render(options);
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
        } catch (e) {
          error = e.message;
        } finally {
          bridge.dispose();
          retained = getPixelRegionStats(budget).retainedBytes;
          disposePixelRegionBudget(budget);
          await loading.destroy();
          Object.defineProperty(proto, "getImageData", read);
          Object.defineProperty(proto, "fillText", fill);
          Object.defineProperty(proto, "strokeText", stroke);
        }
        return {
          fault,
          after,
          allowance,
          charges,
          entries,
          nativeReads,
          nativeText,
          scratchText,
          passes,
          error,
          returned: !!output,
          retained,
          released: borrowed.length > 0 && borrowed.every((c) => c.width === 0 && c.height === 0),
        };
      },
      { stage, short },
    );
    assert.equal(external, 0);
    return report;
  } finally {
    await page.close();
  }
}
for (const stage of ["support", "witness"])
  for (const short of [true, false])
    test(`${stage} ${short ? "floor minus one" : "exact floor"} uses original synthetic debt without refund or double charging`, async () => {
      const r = await run(stage, short);
      assert.ok(
        r.fault,
        "REACHABILITY: actual target allowance was reached; setup failure is not a floor RED",
      );
      assert.ok(
        r.fault.nativeReads > 0 && r.fault.nativeText > 0,
        "original public PDF native render precedes the fault",
      );
      assert.equal(r.passes, stage === "support" ? 1 : 2);
      assert.equal(r.fault.limit, 768 * 2 ** 20, "candidate cumulative read policy");
      assert.ok(r.fault.debt > 0);
      assert.equal(r.after.spent, r.fault.spent + r.fault.debt);
      assert.equal(r.after.limit - r.after.spent, r.fault.future - Number(short));
      assert.equal(r.returned, false);
      assert.ok(r.error);
      assert.equal(r.retained, 0);
      assert.equal(r.released, true);
      const afterEntries = r.entries.filter((e) => e.afterFault);
      if (short) {
        assert.equal(r.allowance, undefined);
        assert.deepEqual(afterEntries, []);
        assert.equal(
          r.scratchText,
          r.fault.scratchText,
          "no subordinate scratch text replay; original PDF native forwarding may continue",
        );
      } else {
        assert.deepEqual(r.allowance, { value: 0, spent: r.after.spent });
        assert.deepEqual(afterEntries, [{ stage, budget: 0, afterFault: true }]);
      }
      assert.equal(
        r.nativeReads,
        r.fault.nativeReads,
        "no native read after refusal/zero subordinate budget",
      );
      assert.deepEqual(
        r.charges.slice(r.fault.chargeIndex),
        [{ bytes: r.fault.debt, total: r.after.spent }],
        "only explicit synthetic debt is charged; floor does not consume or refund bytes",
      );
      console.log(
        JSON.stringify({
          futureFrameBoundary: { stage, short, fault: r.fault, after: r.after, error: r.error },
        }),
      );
    });
