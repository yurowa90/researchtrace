// Public PDF only. Injected reservations model live logical buffers, not RSS.
// No pixels, source records, authority results, or native calls are fabricated.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
const MiB = 1024 * 1024;
function once(s, a, b) {
  assert.equal(s.split(a).length, 2, `adaptive budget anchor changed: ${a}`);
  return s.replace(a, b);
}
const observer = {
  name: "public-adaptive-sparse-budget",
  enforce: "pre",
  transform(source, id) {
    if (id.split("?")[0] === resolve(root, "lib/trace/record-extract/sparse-pixel-provenance.ts")) {
      source = once(
        source,
        "  if (input.manifest.length * 64 + 4 > limits.peakBytes) throw new Error(LIMIT);",
        "  globalThis.__ADAPTIVE_EVENTS__.push({kind:'sparse-preflight',required:input.manifest.length*64+4,limit:limits.peakBytes});\n  if (input.manifest.length * 64 + 4 > limits.peakBytes) throw new Error(LIMIT);",
      );
      return {
        code: once(
          source,
          "  const { width, height } = input;",
          `  const { width, height } = input;
      globalThis.__ADAPTIVE_EVENTS__.push({kind:'local',bytes:input.limits.peakBytes,reads:input.limits.readBytes,memberships:input.limits.memberships,visits:input.limits.originVisits});`,
        ),
        map: null,
      };
    }
    if (id.split("?")[0] !== resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"))
      return;
    // Independent of the production expression: leave precisely 70 MiB live
    // headroom. Static 64 MiB leaves only 6 MiB for the actual second pass.
    let s = once(
      source,
      "        const available = maxPeak - resident;\n        const textSidebandBytes =",
      `        const publicMode = globalThis.__ADAPTIVE_MODE__;
        // Preserve the sparse-local short path after mandatory admission.
        const publicMandatory = passFixedBytes + 2 * Math.ceil((width * height) / 8) + paints.length * 40 + preludeExtraPeak!;
        const publicRemaining = publicMode === 'sparse-short' ? publicMandatory + 2 : 70 * 1024 * 1024;
        const publicPressure = publicMode === 'control' ? 0 : Math.max(0, maxPeak - resident - publicRemaining);
        reserve(publicPressure);
        globalThis.__ADAPTIVE_EVENTS__.push({kind:'partition', resident, maxPeak, remaining:maxPeak-resident, pressure:publicPressure});
        const available = maxPeak - resident;
        const textSidebandBytes =`,
    );
    s = once(
      s,
      "        reserve(sparsePool);",
      `        globalThis.__ADAPTIVE_EVENTS__.push({kind:'admission',available,required:requiredPassOneWorkspaceBytes,oldSparsePool,pageBytes,helper:!!helperHeld});
        reserve(sparsePool);
        globalThis.__ADAPTIVE_EVENTS__.push({kind:'pool', bytes:sparsePool});`,
    );
    s = once(
      s,
      "        const verification = await run(1);",
      `        if (publicMode === 'bridge-short') {
          reserve(maxPeak-resident);
          globalThis.__ADAPTIVE_EVENTS__.push({kind:'bridge-exhausted',resident,maxPeak});
        }
        const verification = await run(1);`,
    );
    s = once(
      s,
      "        release(sparsePool);",
      `        release(sparsePool);
        globalThis.__ADAPTIVE_EVENTS__.push({kind:'release', bytes:sparsePool});`,
    );
    s = once(
      s,
      "      const reserve = (bytes: number) => {",
      "      const reserve = (bytes: number) => {\n        if (Number.isSafeInteger(bytes) && bytes >= 0 && bytes > maxPeak-resident) globalThis.__ADAPTIVE_EVENTS__.push({kind:'bridge-denied',bytes,resident,maxPeak});",
    );
    return { code: s, map: null };
  },
};
let server, browser, origin, cache;
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-adaptive-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [observer],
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
async function observe(mode) {
  const tab = await browser.newPage(),
    external = [];
  await tab.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external.push(u.origin);
      return route.abort();
    }
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public adaptive sparse budget</title>",
      });
    return route.continue();
  });
  try {
    await tab.goto(origin);
    const result = await tab.evaluate(async (mode) => {
      const { createTwoPassPixelBridge } =
        await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
      const { createPinnedPageReplay } =
        await import("/lib/trace/record-extract/pinned-page-replay.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const B = await import("/lib/trace/record-extract/pixel-region-index.ts");
      const assets = "/trace-pdfjs/6.3.289/",
        pdfjs = await import(assets + "pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      globalThis.__ADAPTIVE_MODE__ = mode;
      globalThis.__ADAPTIVE_EVENTS__ = [];
      const bridge = createTwoPassPixelBridge(document),
        budget = B.createPixelRegionBudget(),
        canvases = [],
        frames = [];
      let loading,
        report,
        renders = 0;
      const digest = async (data) =>
        Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)))
          .map((v) => v.toString(16).padStart(2, "0"))
          .join("");
      try {
        const bytes = await (
          await fetch("/tests/fixtures/record-extract/pdf/synthetic-native-2022.pdf")
        ).arrayBuffer();
        const fixture = await digest(bytes);
        loading = pdfjs.getDocument({
          data: new Uint8Array(bytes),
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          standardFontDataUrl: assets + "standard_fonts/",
          wasmUrl: assets + "wasm/",
        });
        const pdf = await loading.promise,
          page = await pdf.getPage(1),
          viewport = page.getViewport({ scale: 1 });
        const source = snapshotPdfOperators(await page.getOperatorList(), pdfjs.OPS.constructPath),
          original = JSON.stringify(source);
        const refs = [
          ...new Set(
            source.fnArray.flatMap((op, i) =>
              op === pdfjs.OPS.setFont ? [source.argsArray[i][0]] : [],
            ),
          ),
        ];
        await Promise.all(refs.map((id) => new Promise((done) => page.commonObjs.get(id, done))));
        const signal = new AbortController().signal,
          replay = createPinnedPageReplay({ page, source, OPS: pdfjs.OPS, viewport, signal });
        const output = await bridge.observePage({
          operators: source,
          OPS: pdfjs.OPS,
          viewport,
          signal,
          regionBudget: budget,
          supportedPaints: "fill-and-stroke",
          supportedClips: "rectangular-end-path",
          supportedGeometry: "source-paths",
          resolveFont: (id) => page.commonObjs.get(id),
          render({ canvas, context, operationsFilter }) {
            renders++;
            canvases.push(canvas);
            const task = replay.render({ canvas, context, operationsFilter });
            return {
              cancel: () => task.cancel(),
              promise: task.promise.then(async () => {
                frames.push(
                  await digest(context.getImageData(0, 0, canvas.width, canvas.height).data),
                );
              }),
            };
          },
          getTextPaints: () =>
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
            ).textPaints ?? [],
        });
        // Independent unobserved native render of the same public source page.
        const baseline = document.createElement("canvas");
        baseline.width = Math.ceil(viewport.width);
        baseline.height = Math.ceil(viewport.height);
        try {
          await page.render({
            canvas: baseline,
            canvasContext: baseline.getContext("2d"),
            viewport,
          }).promise;
          const native = await digest(
            baseline.getContext("2d").getImageData(0, 0, baseline.width, baseline.height).data,
          );
          report = {
            ok: true,
            fixture,
            native,
            frames,
            sourceUnchanged: original === JSON.stringify(source),
            verified: output.pixels.finalFrameVerified,
            rows: JSON.parse(JSON.stringify(output.pixels.assessments)),
            stats: output.pixels.stats,
          };
        } finally {
          baseline.width = baseline.height = 0;
        }
      } catch (error) {
        report = { ok: false, error: error.message, frames };
      } finally {
        bridge.dispose();
        B.disposePixelRegionBudget(budget);
        await loading?.destroy();
      }
      return {
        ...report,
        renders,
        events: globalThis.__ADAPTIVE_EVENTS__,
        retained: B.getPixelRegionStats(budget).retainedBytes,
        clean: canvases.every((c) => c.width === 0 && c.height === 0),
      };
    }, mode);
    assert.deepEqual(external, []);
    return result;
  } finally {
    await tab.close();
  }
}
function partition(r) {
  const one = (kind) => {
    const rows = r.events.filter((e) => e.kind === kind);
    assert.equal(rows.length, 1, kind);
    return rows[0];
  };
  const p = one("partition"),
    pool = one("pool"),
    local = one("local");
  const admission = one("admission");
  assert.equal(admission.available, p.remaining);
  assert.ok(admission.required >= 0 && admission.required <= admission.available);
  const expectedOld = Math.max(
    0,
    Math.min(64 * MiB, Math.floor(p.remaining / 2)) - (admission.helper ? admission.pageBytes : 0),
  );
  assert.equal(admission.oldSparsePool, expectedOld);
  assert.equal(pool.bytes, Math.max(0, Math.min(expectedOld, p.remaining - admission.required)));
  assert.equal(local.bytes, pool.bytes);
  assert.equal(local.reads, 512 * MiB);
  assert.equal(local.memberships, 8000000);
  assert.equal(local.visits, 8000000);
  return pool.bytes;
}
test("adaptive sparse partition preserves actual public two-pass source and full RGBA under live pressure", async () => {
  const control = await observe("control");
  assert.equal(control.ok, true, JSON.stringify(control));
  const r = await observe("pressure");
  assert.equal(r.ok, true, JSON.stringify(r));
  const pool = partition(r);
  assert.ok(pool < 64 * MiB);
  assert.ok(r.events.find((e) => e.kind === "partition").pressure > 0);
  assert.deepEqual(
    r.events.filter((e) => e.kind === "release"),
    [{ kind: "release", bytes: pool }],
  );
  for (const value of [control, r]) {
    assert.equal(value.fixture, "45e667125973f594c9797da06cbd9577ecb10fd4bbb2836673c2dddaad7c2e5f");
    assert.equal(value.renders, 2);
    assert.deepEqual(value.frames, [value.native, value.native]);
    assert.equal(value.verified, true);
    assert.equal(value.sourceUnchanged, true);
    assert.ok(value.rows.length > 0);
    assert.equal(value.retained, 0);
    assert.equal(value.clean, true);
  }
  assert.deepEqual(r.rows, control.rows);
  assert.equal(r.native, control.native);
});
for (const mode of ["sparse-short", "bridge-short"])
  test(`adaptive partition fails closed before over-budget work: ${mode}`, async () => {
    const r = await observe(mode);
    assert.equal(r.ok, false);
    assert.equal(r.error, "PDF_RASTER_LIMIT");
    const pool = partition(r);
    assert.equal(r.verified, undefined);
    assert.equal(r.rows, undefined);
    const preflight = r.events.filter((e) => e.kind === "sparse-preflight");
    assert.equal(preflight.length, 1);
    if (mode === "sparse-short") {
      assert.equal(pool, 2);
      assert.ok(preflight[0].required > preflight[0].limit);
      assert.equal(r.events.filter((e) => e.kind === "bridge-denied").length, 0);
      assert.equal(r.events.filter((e) => e.kind === "bridge-exhausted").length, 0);
    } else {
      assert.ok(preflight[0].required <= preflight[0].limit);
      const exhausted = r.events.filter((e) => e.kind === "bridge-exhausted");
      assert.equal(exhausted.length, 1);
      assert.equal(exhausted[0].resident, exhausted[0].maxPeak);
      const denied = r.events.filter((e) => e.kind === "bridge-denied");
      assert.ok(denied.length > 0);
      assert.ok(denied[0].bytes > denied[0].maxPeak - denied[0].resident);
    }
    assert.equal(r.retained, 0);
    assert.equal(r.clean, true);
    assert.equal(r.events.filter((e) => e.kind === "release").length, 0);
    assert.equal(r.frames.length, 1, "first genuine native pass completes before pressure failure");
  });
