// Public synthetic native contracts. Explicit boundary consumption is NOT measured work.
// Original readCharge/bridge charge and all native guards remain executable, unchanged.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
const once = (s, a, b) => {
  assert.equal(s.split(a).length, 2, `observation anchor: ${a}`);
  return s.replace(a, b);
};
function instrument(source, id) {
  const path = id.split("?")[0];
  const before = (a, b) => {
    source = once(source, a, b + a);
  };
  if (path.endsWith("/image-source-authority.ts")) {
    before(
      "  const { ownerDocument, source, OPS, viewport, signal, resolveImage } = input;",
      "  globalThis.__IMAGE_INPUT__?.(input);\n",
    );
    before("  readCharge(a, size);", "  globalThis.__IMAGE_READ__?.(a, size, readCharge);\n");
    before(
      "    const data = Reflect.apply(a.native.getImageData, context, [0, 0, width, height]).data;",
      "    globalThis.__IMAGE_NATIVE__?.(a, size, context);\n",
    );
    before("    check(a);\n    return data;", "    globalThis.__IMAGE_NATIVE_DONE__?.(size);\n");
    before("function failure(a: Authority, error: unknown): never {", "");
    source = once(
      source,
      "function failure(a: Authority, error: unknown): never {",
      "function failure(a: Authority, error: unknown): never {\n  globalThis.__IMAGE_FAILURE__?.(error);",
    );
    source = once(
      source,
      "  a.resident = 0;",
      "  a.resident = 0;\n  globalThis.__IMAGE_CLEAR__?.(a);",
    );
  } else if (path.endsWith("/two-pass-pixel-bridge.ts")) {
    before(
      "      const signal = input.signal;",
      "      globalThis.__IMAGE_LEDGER__?.(charge, () => reads);\n",
    );
    before("        reads += bytes;", "        globalThis.__IMAGE_CHARGE__?.(bytes, reads);\n");
  } else return;
  return { code: source, map: null };
}
let server, browser, origin, cache;
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-image-shared-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
    plugins: [{ name: "image-read-accounting-observation", enforce: "pre", transform: instrument }],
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
async function run(kind, mode) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== new URL(origin).origin || u.pathname.startsWith("/work/"))
        return route.abort();
      if (u.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public image accounting</title>",
        });
      return route.continue();
    });
    await page.goto(origin);
    const result = await page.evaluate(
      async ({ kind, mode }) => {
        const I = await import("/lib/trace/record-extract/image-source-authority.ts");
        if (kind === "descriptors") {
          const getter = () => {
            getterCalls++;
            throw Error("ACCOUNTING_ACCESSOR_EXECUTED");
          };
          let getterCalls = 0,
            callbackCalls = 0;
          const fn = () => {
            callbackCalls++;
          };
          const cases = [
            [
              "option-accessor",
              (input) => Object.defineProperty(input, "accounting", { get: getter }),
            ],
            [
              "method-accessor",
              (input) => {
                input.accounting = Object.defineProperty({}, "consumeReadBytes", { get: getter });
              },
            ],
            [
              "inherited-method",
              (input) => {
                input.accounting = Object.create({ consumeReadBytes: fn });
              },
            ],
            [
              "missing-method",
              (input) => {
                input.accounting = {};
              },
            ],
            [
              "nonfunction-method",
              (input) => {
                input.accounting = { consumeReadBytes: 1 };
              },
            ],
            [
              "null-accounting",
              (input) => {
                input.accounting = null;
              },
            ],
            [
              "primitive-accounting",
              (input) => {
                input.accounting = 1;
              },
            ],
          ];
          const rows = [];
          for (const [name, mutate] of cases) {
            const input = {
              ownerDocument: document,
              source: {
                fnArray: [1, 2],
                argsArray: [
                  [16, 0, 0, 16, 2.49, 2.51],
                  ["public-image", 64, 64],
                ],
              },
              OPS: { transform: 1, paintImageXObject: 2, save: 3, restore: 4, setGState: 5 },
              viewport: { width: 64, height: 64, transform: [1, 0, 0, -1, 0, 64] },
              resolveImage: () => {
                throw Error("UNEXPECTED_RESOURCE_LOOKUP");
              },
              signal: new AbortController().signal,
            };
            mutate(input);
            let authority, error;
            try {
              authority = I.createImageSourceAuthority(input);
            } catch (e) {
              error = e.message;
            } finally {
              if (authority) I.disposeImageSourceAuthority(authority);
            }
            rows.push({ name, accepted: !!authority, error });
          }
          return { rows, getterCalls, callbackCalls };
        }
        const trace = {
          reads: [],
          native: [],
          done: [],
          charges: [],
          cleared: [],
          limits: [],
          calls: [],
          poison: 0,
          failures: [],
        };
        const result = { trace };
        const nativeCanvases = new Set();
        globalThis.__IMAGE_FAILURE__ = (error) =>
          trace.failures.push(String(error?.message ?? error));
        let charge,
          readShared,
          armed = false,
          activeRead;
        globalThis.__IMAGE_LEDGER__ = (fn, read) => {
          charge = fn;
          readShared = read;
        };
        globalThis.__IMAGE_CHARGE__ = (bytes, before) => trace.charges.push({ bytes, before });
        globalThis.__IMAGE_INPUT__ = (input) =>
          trace.limits.push(input.limits?.readBytes ?? 512 * 2 ** 20);
        globalThis.__IMAGE_CLEAR__ = (a) =>
          trace.cleared.push({
            resident: a.resident,
            tickets: a.tickets.size,
            readBytes: a.readBytes,
          });
        globalThis.__IMAGE_READ__ = (a, size, originalReadCharge) => {
          if (!armed && (mode === "exact" || mode === "short")) {
            armed = true;
            const amount = 768 * 2 ** 20 - readShared() - size + (mode === "short" ? 1 : 0);
            if (!Number.isSafeInteger(amount) || amount < 0) throw Error("SHARED_FAULT_PREMISE");
            charge(amount);
            trace.fault = { amount, remaining: 768 * 2 ** 20 - readShared(), size };
          }
          if (!armed && mode === "local-short") {
            armed = true;
            originalReadCharge(a, a.limits.readBytes - a.readBytes - size + 1);
            trace.localFault = { read: a.readBytes, limit: a.limits.readBytes, size };
          }
          activeRead = {
            size,
            local: a.readBytes,
            shared: readShared?.(),
            calls: trace.calls.length,
          };
          trace.reads.push(activeRead);
        };
        globalThis.__IMAGE_NATIVE__ = (a, size, context) => {
          nativeCanvases.add(context.canvas);
          trace.native.push({
            size,
            local: a.readBytes,
            shared: readShared?.(),
            calls: trace.calls.length,
            width: context.canvas.width,
            height: context.canvas.height,
          });
        };
        globalThis.__IMAGE_NATIVE_DONE__ = (size) => trace.done.push(size);
        if (kind === "standalone") {
          const OPS = { transform: 1, paintImageXObject: 2, save: 3, restore: 4, setGState: 5 };
          const source = {
            fnArray: [1, 2],
            argsArray: [
              [16, 0, 0, 16, 2.49, 2.51],
              ["public-image", 64, 64],
            ],
          };
          const viewport = { width: 64, height: 64, transform: [1, 0, 0, -1, 0, 64] },
            controller = new AbortController();
          const canvases = Array.from({ length: 3 }, () => document.createElement("canvas"));
          const [original, target, scaled] = canvases;
          original.width = original.height = target.width = target.height = 64;
          scaled.width = scaled.height = 32;
          const oc = original.getContext("2d"),
            ctx = target.getContext("2d"),
            sc = scaled.getContext("2d");
          const data = oc.createImageData(64, 64);
          for (let p = 0; p < 4096; p++) {
            data.data[p * 4] = p % 2 ? 220 : 20;
            data.data[p * 4 + 1] = Math.floor(p / 64) % 2 ? 190 : 40;
            data.data[p * 4 + 2] = 100;
            data.data[p * 4 + 3] = 255;
          }
          oc.putImageData(data, 0, 0);
          const bitmap = await createImageBitmap(original);
          sc.drawImage(bitmap, 0, 0, 64, 64, 0, 0, 32, 32);
          ctx.setTransform(1, 0, 0, 1, 2, 45);
          ctx.imageSmoothingEnabled = true;
          const args = [scaled, 0, 0, 32, 32, 0, 0, 16, 16];
          let authority, first, ticket;
          const accounting = {
            consumeReadBytes(bytes) {
              trace.calls.push(bytes);
              if (mode === "throw") throw Error("PDF_RASTER_LIMIT");
              if (mode === "reentry") {
                try {
                  I.getImageSourceStats(authority);
                } catch {
                  trace.nestedRejected = true;
                }
              }
              if (mode === "dispose") I.disposeImageSourceAuthority(authority);
              if (mode === "callback-abort") {
                controller.abort();
                trace.aborted = controller.signal.aborted;
              }
            },
          };
          try {
            authority = I.createImageSourceAuthority({
              ownerDocument: document,
              source,
              OPS,
              viewport,
              resolveImage: () => ({ width: 64, height: 64, bitmap, interpolate: false }),
              signal: controller.signal,
              ...(mode === "control" ? {} : { accounting }),
              ...(mode === "local-short"
                ? { limits: { readBytes: 128 * 2 ** 20, peakBytes: 128 * 2 ** 20 } }
                : {}),
            });
            if (mode === "frozen") {
              Object.defineProperty(accounting.consumeReadBytes, "call", {
                get() {
                  trace.poison++;
                  throw Error("POISONED_CALL");
                },
              });
              accounting.consumeReadBytes = () => {
                throw Error("REPLACED_CALLBACK");
              };
            }
            for (let pass = 0; pass < 2; pass++) {
              I.beginImagePass(authority, ctx, source, OPS, viewport);
              I.beforeImageOperation(authority, 0);
              I.beforeImageOperation(authority, 1);
              ticket = I.authorizeImageDraw(authority, ctx, args).ticket;
              I.finishImagePass(authority);
              if (!first) first = ticket;
              else result.same = I.sameImageResources(first, ticket);
            }
            result.stats = I.getImageSourceStats(authority);
            result.success = true;
          } catch (e) {
            result.error = e.message;
          } finally {
            if (authority) {
              I.disposeImageSourceAuthority(authority);
              I.disposeImageSourceAuthority(authority);
            }
            bitmap.close();
            for (const c of canvases) {
              c.width = 0;
              c.height = 0;
            }
          }
          try {
            if (first) I.sameImageResources(first, first);
            else I.getImageSourceStats(authority);
          } catch {
            result.revoked = true;
          }
          result.cleanup = canvases.every((c) => c.width === 0 && c.height === 0);
        } else {
          const { createTwoPassPixelBridge } =
            await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
          const { createPinnedPageReplay } =
            await import("/lib/trace/record-extract/pinned-page-replay.ts");
          const { snapshotPdfOperators } =
            await import("/lib/trace/record-extract/read-adapter.ts");
          const { collectPageStructure } =
            await import("/lib/trace/record-extract/pdf-structure.ts");
          const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
          const assets = "/trace-pdfjs/6.3.289/";
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const name = mode === "none" ? "synthetic-native-2022.pdf" : "synthetic-image-scaled.pdf";
          const data = new Uint8Array(
            await (await fetch("/tests/fixtures/record-extract/pdf/" + name)).arrayBuffer(),
          );
          const opts = {
            fontExtraProperties: true,
            isEvalSupported: false,
            verbosity: 0,
            standardFontDataUrl: assets + "standard_fonts/",
            cMapUrl: assets + "cmaps/",
            cMapPacked: true,
            wasmUrl: assets + "wasm/",
          };
          const loading = pdfjs.getDocument({ ...opts, data: data.slice() }),
            baselineLoading = pdfjs.getDocument({ ...opts, data: data.slice() });
          const bridge = createTwoPassPixelBridge(document),
            canvases = [];
          let baselineCanvas, output;
          try {
            const p = await (await loading.promise).getPage(1),
              b = await (await baselineLoading.promise).getPage(1),
              viewport = p.getViewport({ scale: 1 });
            baselineCanvas = document.createElement("canvas");
            baselineCanvas.width = Math.ceil(viewport.width);
            baselineCanvas.height = Math.ceil(viewport.height);
            const bc = baselineCanvas.getContext("2d");
            await b.render({
              canvas: baselineCanvas,
              canvasContext: bc,
              viewport: b.getViewport({ scale: 1 }),
            }).promise;
            const baseline = bc.getImageData(
              0,
              0,
              baselineCanvas.width,
              baselineCanvas.height,
            ).data;
            result.nativePremise = baseline.some((v, i) => i % 4 !== 3 && v !== 255);
            result.frames = [];
            const raw = await p.getOperatorList(),
              source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath),
              signal = new AbortController().signal;
            const refs = new Set();
            raw.fnArray.forEach((op, i) => {
              if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
            });
            await Promise.all(
              [...refs].map((id) => new Promise((done) => p.commonObjs.get(id, done))),
            );
            const replay = createPinnedPageReplay({
              page: p,
              source,
              OPS: pdfjs.OPS,
              viewport,
              signal,
            });
            output = await bridge.observePage({
              supportedPaints: "fill-and-stroke",
              supportedClips: "rectangular-end-path",
              supportedGeometry: "source-paths",
              supportedImages: "bitmap-xobject",
              resolveImage(id) {
                const key = replay.resolveImageID(id);
                return key.startsWith("g_") ? p.commonObjs.get(key) : p.objs.get(key);
              },
              operators: source,
              viewport,
              OPS: pdfjs.OPS,
              signal,
              resolveFont: (id) => p.commonObjs.get(id),
              render({ canvas, context, operationsFilter }) {
                canvases.push(canvas);
                const task = replay.render({ canvas, context, operationsFilter });
                return {
                  cancel: () => task.cancel(),
                  promise: task.promise.then(() => {
                    const actual = context.getImageData(0, 0, canvas.width, canvas.height).data;
                    result.frames.push(
                      actual.length === baseline.length &&
                        actual.every((v, i) => v === baseline[i]),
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
            result.success = output.pixels.finalFrameVerified;
            result.stats = output.pixels.stats;
          } catch (e) {
            result.error = e.message;
          } finally {
            result.shared = readShared?.();
            bridge.dispose();
            bridge.dispose();
            result.cleanup =
              canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0);
            await loading.destroy();
            await baselineLoading.destroy();
            if (baselineCanvas) {
              baselineCanvas.width = 0;
              baselineCanvas.height = 0;
            }
          }
        }
        result.nativeCanvasesReleased = [...nativeCanvases].every(
          (c) => c.width === 0 && c.height === 0,
        );
        for (const key of [
          "__IMAGE_FAILURE__",
          "__IMAGE_INPUT__",
          "__IMAGE_READ__",
          "__IMAGE_NATIVE__",
          "__IMAGE_NATIVE_DONE__",
          "__IMAGE_LEDGER__",
          "__IMAGE_CHARGE__",
          "__IMAGE_CLEAR__",
        ])
          delete globalThis[key];
        return result;
      },
      { kind, mode },
    );
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await page.close();
  }
}
function clean(r) {
  assert.equal(r.cleanup, true);
  assert.equal(r.nativeCanvasesReleased, true);
  assert.ok(r.trace.cleared.length > 0);
  assert.ok(r.trace.cleared.every((x) => x.resident === 0 && x.tickets === 0));
}
async function standaloneControl() {
  const r = await run("standalone", "control");
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.equal(r.success, true);
  assert.equal(r.same, true);
  assert.deepEqual(r.trace.done, [16384, 4096, 4096, 16384, 4096, 4096]);
  assert.equal(r.stats.readBytes, 49152);
  assert.deepEqual(r.trace.limits, [512 * 2 ** 20]);
  clean(r);
}
test("native original/scaled/actual reads precharge frozen callback across both passes", async () => {
  await standaloneControl();
  const r = await run("standalone", "frozen");
  clean(r);
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.equal(r.success, true);
  assert.equal(r.same, true);
  assert.deepEqual(r.trace.calls, [16384, 4096, 4096, 16384, 4096, 4096]);
  assert.deepEqual(r.trace.done, r.trace.calls);
  assert.equal(r.trace.poison, 0);
  assert.equal(r.revoked, true);
  r.trace.native.forEach((n, i) => {
    assert.equal(n.calls, i + 1);
    assert.equal(n.local, r.trace.reads[i].local + n.size);
  });
});
test("accepted read callback reentry/dispose and atomic throw stop native read", async () => {
  await standaloneControl();
  for (const mode of ["reentry", "dispose", "throw"]) {
    const r = await run("standalone", mode);
    clean(r);
    assert.deepEqual(r.trace.calls, [16384], JSON.stringify(r));
    assert.deepEqual(r.trace.native, []);
    assert.deepEqual(r.trace.done, []);
    assert.equal(r.success, undefined);
    assert.equal(r.revoked, true);
    assert.ok(r.error);
    if (mode === "throw") assert.equal(r.error, "PDF_RASTER_LIMIT");
    if (mode === "reentry") assert.equal(r.trace.nestedRejected, true);
  }
});
test("original local 128MiB read admission rejects before shared callback/native read", async () => {
  await standaloneControl();
  const r = await run("standalone", "local-short");
  clean(r);
  assert.equal(r.error, "PDF_RASTER_LIMIT");
  assert.equal(r.trace.localFault.limit, 128 * 2 ** 20);
  assert.equal(
    r.trace.calls.length,
    1,
    "only explicit original readCharge fault consumes; rejected actual read does not",
  );
  assert.deepEqual(r.trace.native, []);
  assert.equal(r.success, undefined);
});
test("bridge image reads share original ledger before native; no-image option has no 128MiB debit or stats correction", async () => {
  for (const mode of ["normal", "none"]) {
    const r = await run("bridge", mode);
    console.log("PUBLIC_IMAGE_SHARED=" + JSON.stringify(r));
    clean(r);
    assert.equal(r.nativePremise, true);
    assert.equal(r.error, undefined);
    assert.equal(r.success, true);
    assert.deepEqual(r.frames, [true, true]);
    assert.deepEqual(r.trace.limits, [128 * 2 ** 20]);
    assert.ok(
      r.trace.charges.every((c) => c.bytes !== 128 * 2 ** 20),
      "no unconditional image debit",
    );
    assert.equal(r.stats.readBytes, r.shared, "no final refund/readdition");
    if (mode === "none") assert.deepEqual(r.trace.native, []);
    else {
      assert.ok(r.trace.native.length >= 6);
      r.trace.native.forEach((n, i) =>
        assert.equal(n.shared - r.trace.reads[i].shared, n.size, "actual shared precharge"),
      );
    }
  }
});
for (const mode of ["exact", "short"])
  test(`candidate bridge original shared768MiB boundary ${mode} before first native image read`, async () => {
    const control = await run("bridge", "normal");
    assert.equal(control.success, true, JSON.stringify(control));
    assert.deepEqual(control.frames, [true, true]);
    clean(control);
    const r = await run("bridge", mode);
    console.log("PUBLIC_IMAGE_BOUNDARY=" + JSON.stringify(r));
    clean(r);
    assert.equal(r.nativePremise, true);
    assert.ok(r.trace.fault);
    assert.equal(r.trace.fault.remaining, r.trace.fault.size - (mode === "short" ? 1 : 0));
    assert.equal(r.success, undefined);
    assert.ok(r.error);
    assert.ok(
      r.trace.failures.includes("PDF_RASTER_LIMIT"),
      "original authority failure receives LIMIT",
    );
    if (mode === "short") {
      assert.deepEqual(r.trace.native, []);
      assert.deepEqual(r.trace.done, []);
    } else {
      assert.equal(r.trace.native.length, 1);
      assert.equal(r.trace.done.length, 1);
      assert.equal(r.trace.native[0].shared, 768 * 2 ** 20);
    }
    assert.ok(r.shared <= 768 * 2 ** 20);
  });

test("accounting own data descriptor contract rejects accessors/inherited/malformed methods without executing getters", async () => {
  await standaloneControl();
  const r = await run("descriptors", "invalid");
  assert.equal(r.getterCalls, 0);
  assert.equal(r.callbackCalls, 0);
  assert.equal(r.rows.length, 7);
  for (const row of r.rows) {
    assert.equal(row.accepted, false, row.name);
    assert.equal(row.error, "PDF_IMAGE_SOURCE_NOT_VERIFIED", row.name);
  }
});

test("callback abort preserves accepted read debit while preventing native read and revoking authority", async () => {
  await standaloneControl();
  const r = await run("standalone", "callback-abort");
  clean(r);
  assert.equal(r.trace.aborted, true);
  assert.deepEqual(
    r.trace.calls,
    [16384],
    "accepted synchronous debit is not refunded or replayed",
  );
  assert.deepEqual(r.trace.native, []);
  assert.deepEqual(r.trace.done, []);
  assert.equal(r.error, "PDF_IMAGE_SOURCE_NOT_VERIFIED");
  assert.equal(r.success, undefined);
  assert.equal(r.revoked, true);
  assert.ok(
    r.trace.cleared.every((row) => row.readBytes === 16384),
    "local accepted debit survives failure and disposal",
  );
});
