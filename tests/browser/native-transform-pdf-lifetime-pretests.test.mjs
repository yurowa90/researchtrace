// Real public synthetic PDFs and normal bridge/glyph paths. Vite additions only
// report existing locals; they do not install trackers, supply recipes or alter
// control flow. All native tokens remain in this page's private test closure.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
const beforeOnce = (source, anchor, observation) => {
  assert.equal(source.split(anchor).length, 2, `LIFETIME SIDEBAND ANCHOR CHANGED: ${anchor}`);
  return source.replace(anchor, observation + "\n" + anchor);
};
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/native-pdf-lifetime-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "public-native-lifetime-observations",
        enforce: "pre",
        transform(source, id) {
          const file = id.split("?")[0];
          let code = source;
          const observe = (anchor, call) => {
            code = beforeOnce(code, anchor, `globalThis.__PUBLIC_PDF_LIFETIME__?.(${call});`);
          };
          const observeAfter = (anchor, call) => {
            assert.equal(
              code.split(anchor).length,
              2,
              `LIFETIME SIDEBAND ANCHOR CHANGED: ${anchor}`,
            );
            code = code.replace(
              anchor,
              anchor + `\nglobalThis.__PUBLIC_PDF_LIFETIME__?.(${call});`,
            );
          };
          if (file.endsWith("/lib/trace/record-extract/glyph-ink-observer.ts")) {
            observe(
              "        let canvas: HTMLCanvasElement | undefined, context: CanvasRenderingContext2D | undefined;",
              '"input", input',
            );
            observe(
              "          // Normalize only the fresh owned canvas's native defaults, before the",
              '"fresh", { input, context }',
            );
            observe(
              "            invokeBridge(nativeAccounting!.retainBytes, lifetimeAccounting, [\n              Math.ceil(width) * Math.ceil(height) * 4,\n            ]);",
              '"bitmap-retain-begin", { input, bytes: Math.ceil(width) * Math.ceil(height) * 4 }',
            );
            observeAfter(
              "            invokeBridge(nativeAccounting!.retainBytes, lifetimeAccounting, [\n              Math.ceil(width) * Math.ceil(height) * 4,\n            ]);",
              '"bitmap-retain-end", { input, bytes: Math.ceil(width) * Math.ceil(height) * 4 }',
            );
            observe(
              "            attempt(() =>\n              invokeBridge(lifetime!.accounting.releaseBytes, lifetime!.accounting, [bytes]),\n            );",
              '"bitmap-release-begin", { input, bytes, canvas }',
            );
            observeAfter(
              "            attempt(() =>\n              invokeBridge(lifetime!.accounting.releaseBytes, lifetime!.accounting, [bytes]),\n            );",
              '"bitmap-release-end", { input, bytes, canvas }',
            );
            observe(
              '          canvas = ownerDocument.createElement("canvas");',
              '"bitmap-allocation", { input, bytes: Math.ceil(width) * Math.ceil(height) * 4 }',
            );
          } else if (file.endsWith("/lib/trace/record-extract/two-pass-pixel-bridge.ts")) {
            observe("        resident += bytes;", '"reserve", { before: resident, bytes }');
            observe("        resident -= bytes;", '"release", { before: resident, bytes }');
            observe("        firstFrame = first.final;", '"pass0-returned"');
          } else if (file.endsWith("/lib/trace/record-extract/page-support.ts")) {
            observe(
              "      const paint = lease.capture(call);",
              '"mirror", { actual, mirror: context }',
            );
            observe("      captured.nativeContext = actual;", '"capture", { captured, actual }');
            observe(
              '  Reflect.apply(\n    capture.method === "fillText" ? owner.fillText : context[capture.method],',
              '"support", { capture, context, clipped }',
            );
          } else return;
          return { code, map: null };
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
async function run(fixture) {
  const page = await browser.newPage(),
    errors = [],
    external = [];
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
        body: "<!doctype html><title>Native PDF lifetime</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const report = await page.evaluate(async (fixture) => {
      const { createTwoPassPixelBridge } =
        await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
      const { createGlyphInkDocument, createGlyphCandidateDocument } =
        await import("/lib/trace/record-extract/glyph-ink-observer.ts");
      const { captureNativeTransform, replayNativeTransform } =
        await import("/lib/trace/record-extract/native-transform-recipe.ts");
      const { createPinnedPageReplay } =
        await import("/lib/trace/record-extract/pinned-page-replay.ts");
      const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
      const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
      const { createPixelRegionBudget, getPixelRegionStats, disposePixelRegionBudget } =
        await import("/lib/trace/record-extract/pixel-region-index.ts");
      const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
      const assets = "/trace-pdfjs/6.3.289/";
      pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
      const direct = [
        "default-cleanup",
        "lifetime-budget-refusal",
        "height-dispose-failure",
      ].includes(fixture);
      const clip = fixture === "clip-time" || direct;
      const name = clip ? "synthetic-glyph-clip.pdf" : "synthetic-native-mode2-small-2022.pdf";
      const number = clip ? 1 : 2;
      const proto = CanvasRenderingContext2D.prototype;
      const nativeGetTransform = proto.getTransform;
      const pathGlobal = Object.getOwnPropertyDescriptor(window, "Path2D");
      const NativePath = pathGlobal.value,
        pathCommands = new WeakMap();
      const pathMethods = new Map(
        Object.getOwnPropertyNames(NativePath.prototype)
          .filter((key) => key !== "constructor")
          .map((key) => [key, Object.getOwnPropertyDescriptor(NativePath.prototype, key)])
          .filter(([, descriptor]) => typeof descriptor.value === "function"),
      );
      const copyPath = (path) => {
        const rows = pathCommands.get(path);
        return rows ? rows.map((row) => ({ method: row.method, args: [...row.args] })) : null;
      };
      // Observe native construction/copy and path commands without replacing
      // their geometry. Unknown/coercing forms stay unknown and cannot pass.
      Object.defineProperty(window, "Path2D", {
        ...pathGlobal,
        value: new Proxy(NativePath, {
          construct(target, args, newTarget) {
            const path = Reflect.construct(target, args, newTarget);
            pathCommands.set(
              path,
              args.length === 0 ? [] : args.length === 1 ? copyPath(args[0]) : null,
            );
            return path;
          },
        }),
      });
      for (const [method, descriptor] of pathMethods)
        Object.defineProperty(NativePath.prototype, method, {
          ...descriptor,
          value: function (...args) {
            const result = Reflect.apply(descriptor.value, this, args);
            const rows = pathCommands.get(this);
            if (rows && args.every((arg) => typeof arg === "number" && Number.isFinite(arg)))
              rows.push({ method, args: [...args] });
            else pathCommands.set(this, null);
            return result;
          },
        });
      const methods = [
        "save",
        "restore",
        "clip",
        "fillText",
        "strokeText",
        "transform",
        "translate",
        "scale",
        "rotate",
        "setTransform",
        "resetTransform",
      ];
      const saved = new Map(
        methods.map((key) => [key, Object.getOwnPropertyDescriptor(proto, key)]),
      );
      const clipStates = new WeakMap(),
        calls = new WeakMap(),
        captures = new WeakMap();
      const bitmapRows = new Map();
      let pendingBitmap;
      const sources = [],
        fresh = [],
        frames = [],
        tokens = [],
        mirrors = new Set(),
        checks = [];
      const baselineCanvas = document.createElement("canvas");
      let baselineContext,
        resident = 0,
        stage = "native-premise",
        settled = false;
      let bridge, observer, loading, baselineLoading, gateRelease, pass1Ready, pass1Settled;
      let resistantCanvas;
      let cancelCalls = 0,
        attemptedRegistration = 0;
      const budget = createPixelRegionBudget(),
        controller = new AbortController();
      const r = {
        fixture,
        checks,
        configured: 0,
        support: [0, 0],
        clippedSupport: [0, 0],
        mirrors: [0, 0],
        mismatches: [],
        nativePremise: false,
      };
      const check = (label, ok) => checks.push({ label, ok: Boolean(ok) });
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const matrix = (ctx) => {
        const m = Reflect.apply(nativeGetTransform, ctx, []);
        return [m.a, m.b, m.c, m.d, m.e, m.f];
      };
      const state = (ctx) => {
        let s = clipStates.get(ctx);
        if (!s) {
          s = { active: [], stack: [] };
          clipStates.set(ctx, s);
        }
        return s;
      };
      const placement = (ctx) => ({
        matrix: matrix(ctx),
        clips: state(ctx).active.map((clip) => ({
          matrix: [...clip.matrix],
          rule: clip.rule,
          path: clip.path?.map((row) => ({ method: row.method, args: [...row.args] })) ?? null,
        })),
      });
      const alive = (ctx) => ctx.canvas.width > 0 && ctx.canvas.height > 0;
      const glyphRestored = (ctx) =>
        ["fillText", "strokeText", "save", "restore", "clip", "letterSpacing", "wordSpacing"].every(
          (key) => !Object.hasOwn(ctx, key),
        );
      const fullyRestored = (ctx) =>
        glyphRestored(ctx) && methods.every((key) => !Object.hasOwn(ctx, key));
      const snapshot = () => ({
        resident,
        sourceBytes: sources.reduce((n, ctx) => n + 4 * ctx.canvas.width * ctx.canvas.height, 0),
        allLive: sources.every(alive),
        bitmapOwnershipExact:
          sources.length > 0 &&
          sources.every((ctx) => {
            const row = [...bitmapRows.values()].find((item) => item.context === ctx);
            return (
              row &&
              row.retains === 1 &&
              row.releases === 0 &&
              row.bridgeRetains === 1 &&
              row.outstanding === 4 * ctx.canvas.width * ctx.canvas.height
            );
          }),
      });
      for (const [method, d] of saved)
        Object.defineProperty(proto, method, {
          ...d,
          value: function (...args) {
            const row = {
              method,
              args: args.map((a) => (typeof a === "object" ? "native-object" : a)),
              placement: placement(this),
            };
            const value = Reflect.apply(d.value, this, args);
            let rows = calls.get(this);
            if (!rows) {
              rows = [];
              calls.set(this, rows);
            }
            rows.push(row);
            const s = state(this);
            if (method === "save") s.stack.push(s.active.slice());
            else if (method === "restore" && s.stack.length) s.active = s.stack.pop();
            else if (method === "clip")
              s.active.push({
                matrix: matrix(this),
                path: copyPath(args[0]),
                rule: args[1] === undefined ? "nonzero" : args[1],
              });
            return value;
          },
        });
      globalThis.__PUBLIC_PDF_LIFETIME__ = (kind, value) => {
        if (kind === "input") {
          const d = Object.getOwnPropertyDescriptor(value, "nativeTransformLifetime");
          const configured = Boolean(d && "value" in d && d.value);
          if (configured) r.configured++;
          bitmapRows.set(value, {
            configured,
            allocations: 0,
            retains: 0,
            releases: 0,
            outstanding: 0,
            bridgeRetains: 0,
            bridgeReleases: 0,
          });
        } else if (kind === "fresh") {
          fresh.push(value.context);
          bitmapRows.get(value.input).context = value.context;
        } else if (kind === "bitmap-allocation") {
          const row = bitmapRows.get(value.input);
          row.allocations++;
          row.bytes = value.bytes;
          row.reservedBeforeAllocation = !row.configured || row.outstanding === value.bytes;
        } else if (kind.endsWith("-begin") && kind.startsWith("bitmap-")) {
          pendingBitmap = { input: value.input, bytes: value.bytes, kind, bridgeCalls: 0 };
          if (kind === "bitmap-release-begin")
            bitmapRows.get(value.input).zeroBeforeRefund =
              value.canvas?.width === 0 && value.canvas?.height === 0;
        } else if (kind.endsWith("-end") && kind.startsWith("bitmap-")) {
          const row = bitmapRows.get(value.input),
            retain = kind === "bitmap-retain-end";
          check(
            `${kind} matches accounting boundary`,
            pendingBitmap?.input === value.input && pendingBitmap?.bytes === value.bytes,
          );
          row[retain ? "retains" : "releases"]++;
          row[retain ? "bridgeRetains" : "bridgeReleases"] += pendingBitmap?.bridgeCalls ?? 0;
          row.outstanding += retain ? value.bytes : -value.bytes;
          pendingBitmap = undefined;
        } else if (kind === "reserve" || kind === "release") {
          resident = value.before + (kind === "reserve" ? value.bytes : -value.bytes);
          if (
            pendingBitmap &&
            pendingBitmap.kind ===
              (kind === "reserve" ? "bitmap-retain-begin" : "bitmap-release-begin")
          ) {
            check(
              "bitmap boundary matches shared ledger delta",
              pendingBitmap.bytes === value.bytes,
            );
            pendingBitmap.bridgeCalls++;
          }
        } else if (kind === "pass0-returned") {
          r.pass0Returned = true;
          r.pass0Snapshot = snapshot();
          r.pass0GlyphRestored = sources.length === 1 && glyphRestored(sources[0]);
          r.pass0TransformOwned = sources.length === 1 && Object.hasOwn(sources[0], "translate");
        } else if (kind === "mirror") {
          const pass = sources.indexOf(value.actual);
          if (pass < 0) return;
          mirrors.add(value.mirror);
          r.mirrors[pass]++;
          if (!same(matrix(value.actual), matrix(value.mirror))) r.mismatches.push({ kind, pass });
        } else if (kind === "capture") {
          const pass = sources.indexOf(value.actual);
          if (pass >= 0)
            captures.set(value.captured, {
              pass,
              expected: placement(value.actual),
              actual: value.actual,
            });
        } else if (kind === "support") {
          const bound = captures.get(value.capture);
          if (!bound) {
            r.unboundSupport = (r.unboundSupport ?? 0) + 1;
            return;
          }
          r.support[bound.pass]++;
          if (value.clipped && bound.expected.clips.length > 0) {
            r.clippedSupport[bound.pass]++;
            if (
              !bound.expected.clips.every(
                (clip) => clip.path?.length > 0 && ["nonzero", "evenodd"].includes(clip.rule),
              )
            )
              r.unknownClipPath = true;
          }
          if (!alive(bound.actual)) r.deadSupportSource = true;
          const actual = placement(value.context);
          if (
            !same(actual.matrix, bound.expected.matrix) ||
            (value.clipped && !same(actual.clips, bound.expected.clips))
          )
            r.mismatches.push({ kind, pass: bound.pass, clipped: value.clipped });
        }
      };
      try {
        // Owners precede both PDF documents so real font binding is unchanged.
        if (direct)
          observer =
            fixture === "default-cleanup"
              ? createGlyphInkDocument(document)
              : createGlyphCandidateDocument(document);
        else bridge = createTwoPassPixelBridge(document);
        const data = new Uint8Array(
          await (await fetch("/tests/fixtures/record-extract/pdf/" + name)).arrayBuffer(),
        );
        const config = {
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          standardFontDataUrl: assets + "standard_fonts/",
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          wasmUrl: assets + "wasm/",
        };
        baselineLoading = pdfjs.getDocument({ ...config, data: data.slice() });
        loading = pdfjs.getDocument({ ...config, data: data.slice() });
        const baselinePage = await (await baselineLoading.promise).getPage(number),
          actualPage = await (await loading.promise).getPage(number);
        const viewport = actualPage.getViewport({ scale: 1 });
        baselineCanvas.width = Math.ceil(viewport.width);
        baselineCanvas.height = Math.ceil(viewport.height);
        baselineContext = baselineCanvas.getContext("2d", { willReadFrequently: true });
        baselineContext.textAlign = "left";
        baselineContext.direction = "ltr";
        await baselinePage.render({
          canvas: baselineCanvas,
          canvasContext: baselineContext,
          viewport,
          recordOperations: false,
        }).promise;
        const baselineRGBA = Array.from(
          baselineContext.getImageData(0, 0, baselineCanvas.width, baselineCanvas.height).data,
        );
        const baselineCalls = calls.get(baselineContext) ?? [];
        const baselinePaints = baselineCalls.filter(
          (row) => row.method === "fillText" || row.method === "strokeText",
        );
        r.nativePremise =
          baselineRGBA.length > 0 &&
          baselinePaints.length > 0 &&
          baselineRGBA.every((v, i) => i % 4 !== 3 || v === 255);
        r.clipPremise = baselinePaints.some((row) =>
          row.placement.clips.some((clip) => !same(clip.matrix, row.placement.matrix)),
        );
        r.nativeClipPathsKnown =
          baselinePaints.some((row) => row.placement.clips.length > 0) &&
          baselinePaints.every((row) =>
            row.placement.clips.every(
              (clip) => clip.path?.length > 0 && ["nonzero", "evenodd"].includes(clip.rule),
            ),
          );
        const raw = await actualPage.getOperatorList(),
          source = snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
        const refs = new Set();
        raw.fnArray.forEach((op, i) => {
          if (op === pdfjs.OPS.setFont) refs.add(raw.argsArray[i][0]);
          if (op === pdfjs.OPS.setGState)
            for (const pair of raw.argsArray[i][0]) if (pair[0] === "Font") refs.add(pair[1][0]);
        });
        await Promise.all(
          [...refs].map((id) => new Promise((done) => actualPage.commonObjs.get(id, done))),
        );
        const replay = createPinnedPageReplay({
          signal: controller.signal,
          page: actualPage,
          source,
          OPS: pdfjs.OPS,
          viewport,
        });
        let enterPass1;
        pass1Ready = new Promise((resolve) => {
          enterPass1 = resolve;
        });
        const gate = new Promise((resolve) => {
          gateRelease = resolve;
        });
        const input = {
          signal: controller.signal,
          operators: source,
          OPS: pdfjs.OPS,
          viewport,
          supportedPaints: "fill-and-stroke",
          supportedClips: "rectangular-end-path",
          supportedGeometry: "source-paths",
          resolveFont: (id) => actualPage.commonObjs.get(id),
          render({ canvas, context, operationsFilter }) {
            const pass = sources.length;
            sources.push(context);
            if (!direct) {
              attemptedRegistration++;
              try {
                tokens.push(captureNativeTransform(context));
              } catch {
                r.registrationMissing = true;
              }
            }
            if (pass === 1) r.pass1Snapshot = snapshot();
            const task = replay.render({ canvas, context, operationsFilter });
            const completed = task.promise.then(() => {
              frames.push(Array.from(context.getImageData(0, 0, canvas.width, canvas.height).data));
            });
            if (fixture === "pass1-abort-settle" && pass === 1) {
              pass1Settled = completed.then(
                () => {
                  settled = true;
                },
                () => {
                  settled = true;
                },
              );
              enterPass1();
              return {
                cancel() {
                  cancelCalls++;
                  task.cancel();
                },
                promise: completed.finally(() => gate),
              };
            }
            return {
              cancel() {
                cancelCalls++;
                task.cancel();
              },
              promise: completed,
            };
          },
          getTextPaints: () =>
            collectPageStructure(
              source,
              {
                page: number,
                width: viewport.width,
                height: viewport.height,
                transform: viewport.transform,
              },
              pdfjs.OPS,
              replay.getRecordedBBoxes(),
            ).textPaints ?? [],
        };
        stage = direct ? "glyph-observation" : "normal-bridge-observation";
        let output;
        if (fixture === "default-cleanup") output = await observer.observePage(input);
        else if (fixture === "height-dispose-failure") {
          let retained = 0,
            visits = 0,
            lease,
            accepts = 0;
          const refunds = [];
          input.nativeTransformLifetime = {
            limits: { nodes: 100000, depth: 100000, bytes: 128 * 2 ** 20, visits: 8000000 },
            accounting: {
              consumeVisits(count) {
                visits += count;
              },
              retainBytes(bytes) {
                retained += bytes;
              },
              releaseBytes(bytes) {
                retained -= bytes;
                refunds.push(bytes);
              },
            },
            accept(value) {
              accepts++;
              lease = value;
            },
          };
          output = await observer.observeCandidatePage(input);
          check(
            "candidate lifetime successfully handed off",
            output !== undefined &&
              output !== null &&
              accepts === 1 &&
              typeof lease?.check === "function" &&
              typeof lease?.dispose === "function",
          );
          if (!lease || sources.length !== 1) throw new Error("LIFETIME_HANDOFF_PREMISE_FAILED");
          const context = sources[0];
          check(
            "before failure original native frame preserved",
            frames.length === 1 &&
              same(frames[0], baselineRGBA) &&
              same(calls.get(context), baselineCalls) &&
              alive(context),
          );
          tokens.push(captureNativeTransform(context));
          const canvas = context.canvas;
          resistantCanvas = canvas;
          const height = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "height");
          const nativeHeight = Reflect.apply(height.get, canvas, []);
          const sentinel = new Error("PUBLIC_HEIGHT_CLEANUP_SENTINEL");
          let setterCalls = 0;
          Object.defineProperty(canvas, "height", {
            configurable: true,
            get: height.get,
            set() {
              setterCalls++;
              throw sentinel;
            },
          });
          let firstError;
          try {
            lease.dispose();
          } catch (error) {
            firstError = error;
          }
          const bitmap = bitmapRows.get(input);
          r.heightFailure = {
            width: canvas.width,
            height: canvas.height,
            nativeHeight,
            setterCalls,
            retained,
            visits,
            bitmapRefunds: bitmap.releases,
            firstError: firstError?.message,
          };
          check(
            "first height error identity preserved",
            firstError === sentinel && setterCalls === 1,
          );
          check(
            "width cleanup attempted despite height failure",
            canvas.width === 0 &&
              canvas.height === nativeHeight &&
              nativeHeight > 0 &&
              canvas.width * canvas.height === 0,
          );
          check(
            "tracker revoked and own wrappers restored after failed resize",
            fullyRestored(context),
          );
          check(
            "bitmap refunded once despite failed height setter",
            bitmap.retains === 1 &&
              bitmap.releases === 1 &&
              bitmap.outstanding === 0 &&
              retained === 0,
          );
          const refundCount = refunds.length;
          try {
            lease.dispose();
          } catch (error) {
            check("repeat dispose does not replace original error", error === sentinel);
          }
          check(
            "repeat dispose never refunds twice",
            refunds.length === refundCount && bitmap.releases === 1 && retained === 0,
          );
          // The existing common token replay check below proves revocation and
          // zero target native calls; no token or canvas enters the result DTO.
        } else if (fixture === "lifetime-budget-refusal") {
          let retained = 0,
            visits = 0,
            acceptCalls = 0,
            refused = 0;
          input.nativeTransformLifetime = {
            limits: { nodes: 100000, depth: 100000, bytes: 128 * 2 ** 20, visits: 8000000 },
            accounting: {
              consumeVisits(n) {
                visits += n;
              },
              retainBytes(n) {
                if (n > 1024 - retained) {
                  refused++;
                  throw new Error("PDF_RASTER_LIMIT");
                }
                retained += n;
              },
              releaseBytes(n) {
                retained -= n;
              },
            },
            accept() {
              acceptCalls++;
            },
          };
          try {
            await observer.observeCandidatePage(input);
            r.budgetRejected = false;
          } catch (error) {
            r.budgetRejected = true;
            r.budgetError = String(error?.message ?? error);
          }
          // The trusted accounting boundary throws PDF_RASTER_LIMIT. The
          // existing glyph API intentionally maps it to its public error code.
          check(
            "budget refusal has exact glyph public error",
            r.budgetError === "PDF_GLYPH_INK_NOT_VERIFIED",
          );
          check(
            "budget refusal precedes bitmap allocation",
            [...bitmapRows.values()].every(
              (row) => row.allocations === 0 && row.retains === 0 && row.releases === 0,
            ) && fresh.length === 0,
          );
          r.budgetCallbacks = visits > 0 || refused > 0;
          check(
            "reservation refused before real render",
            r.budgetRejected && refused > 0 && sources.length === 0,
          );
          check("failed lifetime never handed off", acceptCalls === 0 && retained === 0);
        } else {
          const observed = bridge.observePage({ ...input, regionBudget: budget });
          if (fixture === "pass1-abort-settle") {
            await Promise.race([
              pass1Ready,
              observed.then(
                () => undefined,
                () => undefined,
              ),
            ]);
            if (sources.length === 2) {
              controller.abort();
              await pass1Settled;
              r.beforeSettleGate = {
                nativeSettled: settled,
                live: sources.every(alive),
                pass1Wrapped: Object.hasOwn(sources[1], "fillText"),
              };
            }
            gateRelease();
            try {
              await observed;
              r.abortRejected = false;
            } catch (error) {
              r.abortRejected = true;
              r.abortError = String(error?.message ?? error);
            }
            check("real pass1 reached", sources.length === 2);
            check(
              "abort waits for adapter settle",
              r.beforeSettleGate?.nativeSettled &&
                r.beforeSettleGate.live &&
                r.beforeSettleGate.pass1Wrapped,
            );
            check("aborted result refused", r.abortRejected && cancelCalls === 1);
          } else output = await observed;
        }
        const expectsOutput = [
          "mode2-pass0-support",
          "clip-time",
          "default-cleanup",
          "height-dispose-failure",
        ].includes(fixture);
        if (expectsOutput)
          check("successful fixture must return output", output !== undefined && output !== null);
        if (expectsOutput) {
          check(
            "original source calls and clip placement preserved",
            sources.every((ctx) => same(calls.get(ctx), baselineCalls)),
          );
          check(
            "final native pixels preserved",
            frames.length === (direct ? 1 : 2) && frames.every((rgba) => same(rgba, baselineRGBA)),
          );
          if (!direct)
            check(
              "normal bridge final frame verified",
              output?.pixels?.finalFrameVerified === true && output?.pixels?.passes === 2,
            );
          else if (fixture === "height-dispose-failure")
            check("candidate glyph output preserved", output?.glyphCandidates?.length > 0);
          else check("default glyph output preserved", output?.glyphs?.length > 0);
        }
        if (!direct) {
          check(
            "pass0 survives ordinary glyph cleanup",
            r.pass0Returned &&
              r.pass0Snapshot?.allLive &&
              r.pass0GlyphRestored &&
              r.pass0TransformOwned,
          );
          check(
            "pass0 support actually replays",
            r.support[0] > 0 && !r.deadSupportSource && !r.unboundSupport,
          );
          check(
            "pass1 shares live source bitmap reservation",
            r.pass1Snapshot?.allLive &&
              r.pass1Snapshot.bitmapOwnershipExact &&
              r.pass0Snapshot.bitmapOwnershipExact &&
              r.pass1Snapshot.resident >= r.pass1Snapshot.sourceBytes,
          );
          check(
            "mirror and support exact CTM/clip placement",
            r.mirrors[0] > 0 && r.mismatches.length === 0,
          );
        }
        if (fixture === "clip-time")
          check(
            "clipped support observes known native paths and rules",
            r.nativeClipPathsKnown && r.clippedSupport[0] > 0 && !r.unknownClipPath,
          );
        const bitmapRecords = [...bitmapRows.values()];
        if (!direct)
          check(
            "each actual bitmap has one shared reservation and one refund",
            bitmapRecords.length === sources.length &&
              bitmapRecords.every(
                (row) =>
                  row.allocations === 1 &&
                  row.reservedBeforeAllocation &&
                  row.retains === 1 &&
                  row.releases === 1 &&
                  row.bridgeRetains === 1 &&
                  row.bridgeReleases === 1 &&
                  row.outstanding === 0 &&
                  row.zeroBeforeRefund,
              ),
          );
        // These checks run BEFORE bridge.dispose, proving observePage's finally
        // ends the render/recipe lifetime while computed result queries can live.
        check(
          "observation exit releases all actual canvases",
          (fixture === "lifetime-budget-refusal"
            ? bitmapRecords.length === 1 && bitmapRecords[0].allocations === 0 && fresh.length === 0
            : fresh.length > 0) && fresh.every((ctx) => !alive(ctx) && fullyRestored(ctx)),
        );
        const scratch = document.createElement("canvas");
        scratch.width = scratch.height = 8;
        const scratchContext = scratch.getContext("2d");
        let revoked = 0;
        for (const token of tokens)
          try {
            replayNativeTransform(token, scratchContext, { visits: 1000000 });
          } catch {
            revoked++;
          }
        check(
          "exit revokes every retained test token",
          revoked === tokens.length && (direct || tokens.length === attemptedRegistration),
        );
        check("revoked replay never executes target native", !calls.get(scratchContext)?.length);
        scratch.width = scratch.height = 0;
      } catch (error) {
        r.error = String(error?.message ?? error);
        r.failedStage = stage;
      } finally {
        gateRelease?.();
        bridge?.dispose();
        observer?.dispose();
        r.regionRetainedAfterDispose = getPixelRegionStats(budget).retainedBytes;
        disposePixelRegionBudget(budget);
        r.allFreshReleased = fresh.every((ctx) => !alive(ctx) && fullyRestored(ctx));
        r.mirrorsReleased = [...mirrors].every((ctx) => !alive(ctx));
        r.passes = sources.length;
        r.bitmapLedger = [...bitmapRows.values()].map((record) =>
          Object.fromEntries(Object.entries(record).filter(([key]) => key !== "context")),
        );
        delete globalThis.__PUBLIC_PDF_LIFETIME__;
        for (const [method, d] of saved) Object.defineProperty(proto, method, d);
        for (const [method, descriptor] of pathMethods)
          Object.defineProperty(NativePath.prototype, method, descriptor);
        Object.defineProperty(window, "Path2D", pathGlobal);
        // Clean up the test-owned failing accessor only AFTER recording the
        // product's cleanup outcome. This cannot turn a product leak into PASS.
        if (resistantCanvas) {
          Reflect.deleteProperty(resistantCanvas, "height");
          resistantCanvas.width = resistantCanvas.height = 0;
        }
        baselineCanvas.width = baselineCanvas.height = 0;
        await loading?.destroy();
        await baselineLoading?.destroy();
      }
      return r;
    }, fixture);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return report;
  } finally {
    await page.close();
  }
}
for (const fixture of [
  "mode2-pass0-support",
  "clip-time",
  "pass1-abort-settle",
  "default-cleanup",
  "lifetime-budget-refusal",
  "height-dispose-failure",
])
  test(`native transform real PDF lifetime: ${fixture}`, async () => {
    const r = await run(fixture);
    console.log("PUBLIC_NATIVE_PDF_LIFETIME=" + JSON.stringify(r));
    assert.equal(
      r.nativePremise,
      true,
      "NATIVE PREMISE FAILED: independent PDF render must succeed first",
    );
    if (fixture === "clip-time")
      assert.equal(r.clipPremise, true, "NATIVE PREMISE FAILED: clip and paint CTMs must differ");
    if (fixture === "clip-time")
      assert.equal(
        r.nativeClipPathsKnown,
        true,
        "NATIVE PREMISE FAILED: clip paths and rules must be independently observed",
      );
    if (fixture !== "default-cleanup")
      assert.ok(
        r.configured > 0,
        "CAPABILITY RED: normal observer path has no nativeTransformLifetime option",
      );
    if (fixture === "lifetime-budget-refusal")
      assert.equal(r.budgetCallbacks, true, "CAPABILITY RED: lifetime accounting was ignored");
    else if (fixture !== "default-cleanup")
      assert.notEqual(
        r.registrationMissing,
        true,
        "CAPABILITY RED: actual source context was not registered before render",
      );
    assert.equal(r.error, undefined, `NORMAL PATH FAILED at ${r.failedStage}`);
    assert.deepEqual(r.mismatches, [], "CTM/CLIP RED: source/mirror/support placement differs");
    assert.equal(r.allFreshReleased, true, "LIFETIME RED: actual context not restored/released");
    assert.equal(r.mirrorsReleased, true);
    assert.equal(r.regionRetainedAfterDispose, 0);
    assert.ok(r.checks.length > 0);
    assert.deepEqual(
      r.checks.filter((row) => !row.ok),
      [],
      "LIFETIME/NATIVE CONTRACT RED",
    );
  });
