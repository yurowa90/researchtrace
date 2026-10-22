// Public stable native/font fixture. Numeric support is not source/font authority.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(root, "work/witness-batch-"));
  server = await createServer({
    plugins: [
      {
        name: "batch-accounting-observation-and-explicit-receipt-fault",
        enforce: "pre",
        transform(source, id) {
          if (!id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) return;
          const once = (a, b) => {
            assert.equal(source.split(a).length, 2, "batch observation anchor changed");
            source = source.replace(a, b);
          };
          const call =
            "    return observePageSupportCore(input, visit, track, close, owner, clippedOnly);";
          once(
            call,
            "    globalThis.__BATCH_ALPHA_ENTER__?.(input);\n    const observed=observePageSupportCore(input, visit, track, close, owner, clippedOnly);\n    globalThis.__BATCH_ALPHA_DONE__?.(observed);\n    return observed;",
          );
          once(
            "        const workCount = batches ? batches.length : groups.length;",
            "        const workCount = batches ? batches.length : groups.length;\n        globalThis.__BATCH_WORK_COUNT__?.(workCount,batches?.map(batch=>batch.indices.slice()));",
          );
          const consume = "        Reflect.apply(consume, receiver, [amount]);";
          once(consume, consume + "\n        globalThis.__BATCH_ALPHA_CHARGE__?.(amount);");
          const member = "  type Member = { paint: PageCapturedPaint; capture: Capture };";
          once(
            member,
            "  globalThis.__BATCH_WITNESS_META__?.(metadata,pixels,()=>visits,()=>({plannerBytes,supportRetained,alpha:!!alphaReceipt}));\n" +
              member,
          );
          const factory = /alphaReceipt = (observePageSupport|observeClippedTextSupport)\(\{/g;
          assert.equal(
            [...source.matchAll(factory)].length,
            1,
            "alpha factory fault anchor changed",
          );
          source = source.replace(
            factory,
            (_, name) =>
              `alphaReceipt = (input => globalThis.__BATCH_ALPHA_FACTORY__ ? globalThis.__BATCH_ALPHA_FACTORY__(${name},input) : ${name}(input))({`,
          );
          const lookup = /const receipt = (\w+)\.get\(alphaReceipt\);/g;
          assert.equal(
            [...source.matchAll(lookup)].length,
            1,
            "alpha registry observation anchor changed",
          );
          source = source.replace(
            lookup,
            (match) =>
              match +
              "\n              globalThis.__BATCH_ALPHA_REGISTRY__?.(!!receipt,receipt?.channel,receipt?.owner===ownerToken,receipt?.width===width&&receipt?.height===height,receipt?.captures.get(alphaTokens[0])===captures.get(alphaTokens[0]));",
          );
          return { code: source, map: null };
        },
      },
    ],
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
async function run(
  strategy,
  variant = "normal",
  limitsOverride = {},
  accountingMode = "none",
  finishOptions = {},
) {
  const page = await browser.newPage();
  let external = 0;
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external++;
      return route.abort();
    }
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Native witness batch</title>",
      });
    if (u.pathname.startsWith("/work/")) return route.abort();
    return route.continue();
  });
  try {
    await page.goto(origin);
    const report = await page.evaluate(
      async ({ strategy, variant, limitsOverride, accountingMode, finishOptions }) => {
        const W = 256,
          H = 128,
          G = variant === "chain" ? 4 : variant === "chain-empty" ? 5 : 32,
          proto = CanvasRenderingContext2D.prototype;
        const fillDescriptor = Object.getOwnPropertyDescriptor(proto, "fillText"),
          strokeDescriptor = Object.getOwnPropertyDescriptor(proto, "strokeText"),
          readDescriptor = Object.getOwnPropertyDescriptor(proto, "getImageData");
        const create = document.createElement;
        let batchWorkCount, batchIndices;
        globalThis.__BATCH_WORK_COUNT__ = (count, indices) => {
          batchIndices = indices;
          batchWorkCount = count;
        };
        let active = false,
          calls = 0,
          reads = 0,
          getters = 0,
          injected = false,
          readBytesPhysical = 0,
          alphaReadBytes = 0,
          alphaPhase = false,
          alphaFinished = false,
          alphaCharges = 0,
          alphaDelta = 0,
          alphaEntries = 0,
          alphaScratchAtEnter = 0,
          omissionScratchAtFault = 0,
          postAlphaReads = 0;
        let sharedRead = 0,
          sharedVisits = 0,
          accountingCalls = 0,
          accountingGetterCalls = 0,
          unchargedReads = 0,
          receiverWrong = false,
          callbackFailed = false;
        let alphaReadCalls = 0,
          callbackStopReads = -1,
          callbackStopCalls = -1,
          callbackFault = false,
          firstAlphaBytes = 0;
        const peakEvents = [],
          alphaReadHeights = [];
        let alphaInputArgs,
          alphaRowKeys,
          alphaClippedRows,
          fullOracle,
          referencePhase = false,
          alphaReplayCalls = 0,
          fullReplayCalls = 0,
          fullNativeReads = 0;
        let alphaUnsupportedFieldsAbsent = false;
        let receiptFactoryFault = false,
          alphaBudgetConsumed = 0,
          alphaBudgetFault = false;
        const registryLookups = [],
          factoryLeases = [];
        let alphaInputRows, alphaInputHeight;
        let peakHeld = 0,
          peakGetters = 0,
          peakWrongReceiver = false,
          releaseSnapshot;
        let witnessBase,
          alphaBefore = 0,
          alphaStats,
          observedAlpha;
        const created = [];
        let actual, observation;
        const profiledText = (descriptor) =>
          function (...args) {
            if (referencePhase) fullReplayCalls++;
            if (active && alphaPhase) alphaReplayCalls++;
            if (active) {
              calls++;
              if (alphaFinished && variant === "omission-reenter" && !injected) {
                omissionScratchAtFault = created.reduce((n, c) => n + c.width * c.height * 4, 0);
                injected = true;
                try {
                  observation.finish();
                } catch {}
              }
              if (calls === 65 && variant === "resize") {
                injected = true;
                actual.canvas.width = W - 1;
              }
              if (calls === 65 && variant === "reenter") {
                injected = true;
                try {
                  observation.finish();
                } catch {}
              }
            }
            return Reflect.apply(descriptor.value, this, args);
          };
        Object.defineProperty(proto, "fillText", {
          ...fillDescriptor,
          value: profiledText(fillDescriptor),
        });
        Object.defineProperty(proto, "strokeText", {
          ...strokeDescriptor,
          value: profiledText(strokeDescriptor),
        });
        Object.defineProperty(proto, "getImageData", {
          ...readDescriptor,
          value: function (...args) {
            if (referencePhase) fullNativeReads++;
            if (active) {
              reads++;
              const bytes = args[2] * args[3] * 4;
              if (accountingMode !== "none" && sharedRead < readBytesPhysical + bytes)
                unchargedReads++;
              readBytesPhysical += bytes;
              if (alphaPhase) {
                alphaReadBytes += bytes;
                alphaReadHeights.push(args[3]);
              }
              if (alphaFinished) {
                postAlphaReads++;
                if (variant === "last-read-descriptor" && postAlphaReads === G) {
                  injected = true;
                  Object.defineProperty(lease.context, "save", {
                    configurable: true,
                    writable: true,
                    value() {},
                  });
                }
              }
            }
            return Reflect.apply(readDescriptor.value, this, args);
          },
        });
        document.createElement = function (...args) {
          const c = Reflect.apply(create, this, args);
          if (active && args[0] === "canvas") created.push(c);
          return c;
        };
        const P = await import("/lib/trace/record-extract/page-support.ts"),
          N = await import("/lib/trace/record-extract/native-transform-recipe.ts");
        const fresh = () => {
          const c = document.createElement("canvas");
          c.width = W;
          c.height = H;
          return c.getContext("2d", { willReadFrequently: true });
        };
        const style = (c) => {
          c.font = "12px sans-serif";
          c.direction = "ltr";
          c.fillStyle = "#000";
          c.strokeStyle = "#000";
          c.lineWidth = 0.75;
        };
        const points = Array.from({ length: G }, (_, i) => [
          6 + (i % 8) * 32,
          16 + Math.floor(i / 8) * 28,
        ]);
        if (["overlap", "omission-reenter"].includes(variant)) points[1] = points[0];
        if (["ordered-pairs", "shuffled-pairs"].includes(variant)) {
          points[1] = points[0];
          points[3] = points[2];
        }
        const probe = fresh();
        style(probe);
        const sample = (x, y) => {
          probe.clearRect(0, 0, W, H);
          probe.save();
          if (variant === "clip-time") {
            const clip = new Path2D();
            clip.rect(x - 1, y - 13, 6, 15);
            probe.clip(clip);
            probe.translate(0.25, 0.5);
          }
          Reflect.apply(fillDescriptor.value, probe, [variant === "dense" ? "MMM" : "M", x, y]);
          probe.restore();
          const d = Reflect.apply(readDescriptor.value, probe, [0, 0, W, H]).data,
            pixels = [],
            opaque = [];
          for (let i = 0; i < W * H; i++) {
            if (d[i * 4 + 3] > 0) pixels.push(i);
            if (d[i * 4 + 3] === 255) opaque.push(i);
          }
          return { pixels, opaque };
        };
        let edgeOnly = false;
        if (variant === "edge") {
          const first = sample(...points[0]),
            nonzero = new Set(first.pixels),
            opaque = new Set(first.opaque);
          for (let step = 1; step <= 128; step++) {
            const point = [points[0][0] + step / 8, points[0][1]],
              next = sample(...point);
            if (
              first.opaque.length > 0 &&
              next.opaque.length > 0 &&
              next.pixels.some((p) => nonzero.has(p)) &&
              !next.opaque.some((p) => opaque.has(p))
            ) {
              points[1] = point;
              edgeOnly = true;
              break;
            }
          }
        }
        let chainPremise = false;
        if (["chain", "chain-empty"].includes(variant)) {
          for (let step = 1; step <= 128; step++) {
            const candidate = Array.from({ length: 4 }, (_, i) => [20 + (i * step) / 8, 25]);
            const sets = candidate.map((point) => new Set(sample(...point).pixels));
            const intersects = (a, b) => [...sets[a]].some((pixel) => sets[b].has(pixel));
            if (
              sets.every((set) => set.size > 0) &&
              intersects(0, 1) &&
              intersects(1, 2) &&
              intersects(2, 3) &&
              !intersects(0, 2) &&
              !intersects(0, 3) &&
              !intersects(1, 3)
            ) {
              if (variant === "chain-empty") candidate.splice(2, 0, [180, 100]);
              points.splice(0, points.length, ...candidate);
              chainPremise = true;
              break;
            }
          }
        }
        const supports = points.map((point) => sample(...point).pixels);
        probe.canvas.width = probe.canvas.height = 0;
        const union = new Set();
        let disjoint = true;
        for (const s of supports)
          for (const p of s) {
            if (union.has(p)) disjoint = false;
            union.add(p);
          }
        const nativePremise = {
          ...(["chain", "chain-empty"].includes(variant) ? { chainPremise } : {}),
          nonempty: supports.every((s) => s.length > 0),
          disjoint,
          ...(variant === "edge" ? { edgeOnly } : {}),
        };
        actual = fresh();
        actual.fillStyle = "#fff";
        actual.fillRect(0, 0, W, H);
        style(actual);
        let tracker,
          lease,
          receipt,
          accepted = false,
          error,
          decoded,
          stats;
        const n = G * 2 + (variant === "covered" || variant === "nonadditive" ? 1 : 0);
        const groups = Array.from({ length: G }, (_, i) => ({
          groupId: i,
          paintIds: [2 * i, 2 * i + 1],
          witnessPixels: variant === "outside" && i === 0 ? supports[1] : supports[i],
        }));
        if (variant === "shuffled-pairs") [groups[1], groups[2]] = [groups[2], groups[1]];
        globalThis.__BATCH_WITNESS_META__ = (metadata, pixels, getVisits, getHeld) => {
          witnessBase = { metadata, pixels, getVisits, getHeld };
        };
        globalThis.__BATCH_ALPHA_CHARGE__ = (amount) => {
          if (alphaPhase) alphaCharges += amount;
        };
        globalThis.__BATCH_ALPHA_REGISTRY__ = (
          exists,
          channel,
          ownerMatches,
          sizeMatches,
          captureMatches,
        ) => registryLookups.push({ exists, channel, ownerMatches, sizeMatches, captureMatches });
        if (
          [
            "full-receipt",
            "clone-receipt",
            "foreign-owner-receipt",
            "foreign-size-receipt",
            "foreign-capture-receipt",
          ].includes(variant)
        )
          globalThis.__BATCH_ALPHA_FACTORY__ = (producer, input) => {
            let provided = input;
            if (variant.startsWith("foreign-")) {
              const owner =
                variant === "foreign-owner-receipt"
                  ? P.createPageSupportOwner(document)
                  : input.owner;
              const fw = variant === "foreign-size-receipt" ? input.width + 1 : input.width;
              const extra = P.createPageCapture({ owner, width: fw, height: input.height });
              factoryLeases.push(extra);
              extra.context.font = "16px monospace";
              const tokens = input.paints.map((token) =>
                extra.capture({ id: token.id, method: "fillText", args: ["M", 10, 20] }),
              );
              provided = { ...input, owner, width: fw, paints: tokens };
            }
            const genuine =
              variant === "full-receipt" ? P.observePageSupport(provided) : producer(provided);
            receiptFactoryFault = true;
            return variant === "clone-receipt" ? Object.freeze({ ...genuine }) : genuine;
          };
        globalThis.__BATCH_ALPHA_ENTER__ = (input) => {
          if (referencePhase) return;
          alphaInputArgs = input;
          alphaInputRows = input.readbackRows;
          alphaInputHeight = input.height;
          alphaEntries++;
          alphaPhase = true;
          alphaBefore = witnessBase.getVisits();
          alphaScratchAtEnter = created.reduce((n, c) => n + c.width * c.height * 4, 0);
        };
        globalThis.__BATCH_ALPHA_DONE__ = (result) => {
          if (referencePhase) return;
          alphaRowKeys = result.paints.map((row) => Reflect.ownKeys(row).sort());
          alphaUnsupportedFieldsAbsent = result.paints.every((row) =>
            [
              "support",
              "clipLoss",
              "opaqueOverwritePixels",
              "fullyClearedPixels",
              "pageBoundaryContact",
            ].every((key) => !(key in row)),
          );
          alphaClippedRows = result.paints.map((row) => ({
            id: row.id,
            clipped: [...row.clipped],
          }));
          alphaDelta += witnessBase.getVisits() - alphaBefore;
          alphaStats = result.stats;
          observedAlpha = result;
          alphaPhase = false;
          alphaFinished = true;
          if (variant === "alpha-dispose") {
            injected = true;
            lease.dispose();
          }
          if (variant === "alpha-descriptor") {
            injected = true;
            Object.defineProperty(lease.context, "save", {
              configurable: true,
              writable: true,
              value() {},
            });
          }
          if (variant === "alpha-resize") {
            injected = true;
            actual.canvas.width = W - 1;
          }
          if (variant === "alpha-reenter") {
            injected = true;
            try {
              observation.finish();
            } catch {}
          }
        };
        try {
          tracker = N.observeNativeTransforms({
            context: actual,
            limits: { nodes: 10000, depth: 1000, bytes: 8 * 2 ** 20, visits: 8_000_000 },
          });
          lease = P.createPageCapture({ width: W, height: H, nativeTransforms: true });
          const input = {
            context: actual,
            paintIds: Array.from({ length: n }, (_, i) => i),
            groups,
            limits: {
              readBytes: 256 * 2 ** 20,
              peakBytes: 16 * 2 ** 20,
              visits: 8_000_000,
              ...limitsOverride,
            },
          };
          if (accountingMode !== "none") {
            const accounting = {
              consumeReadBytes(amount) {
                accountingCalls++;
                if (this !== accounting) receiverWrong = true;
                if (alphaPhase) {
                  alphaReadCalls++;
                  if (!firstAlphaBytes) firstAlphaBytes = amount;
                }
                if (
                  observation &&
                  !callbackFault &&
                  ["read-reenter", "read-dispose"].includes(accountingMode)
                ) {
                  callbackFault = true;
                  callbackStopReads = reads;
                  callbackStopCalls = calls;
                  sharedRead += amount;
                  if (accountingMode === "read-dispose") observation.dispose();
                  else
                    try {
                      observation.finish();
                    } catch {}
                  return;
                }

                if (
                  (accountingMode === "first-read-short" && sharedRead + amount > W * H * 4 - 1) ||
                  (accountingMode === "first-read-exact" && sharedRead + amount > W * H * 4) ||
                  (accountingMode === "alpha-throw" && alphaPhase) ||
                  (accountingMode === "alpha-first-short" && alphaPhase) ||
                  (accountingMode === "alpha-first-exact" && alphaReadCalls > 1) ||
                  (accountingMode === "alpha-second-throw" && alphaReadCalls > 1)
                ) {
                  callbackFailed = true;
                  callbackStopReads = reads;
                  callbackStopCalls = calls;
                  throw Error("PDF_PAGE_SUPPORT_LIMIT");
                }
                sharedRead += amount;
              },
              consumeVisits(amount) {
                if (
                  alphaFinished &&
                  batchWorkCount === undefined &&
                  !callbackFault &&
                  ["planner-throw", "planner-reenter", "planner-dispose"].includes(accountingMode)
                ) {
                  callbackFault = true;
                  callbackStopReads = reads;
                  callbackStopCalls = calls;
                  if (accountingMode === "planner-throw") throw Error("PDF_PAGE_SUPPORT_LIMIT");
                  if (accountingMode === "planner-dispose") observation.dispose();
                  else {
                    try {
                      observation.finish();
                    } catch {}
                  }
                  return;
                }
                if (accountingMode === "private-alpha-600k" && alphaPhase) {
                  if (amount > 600_000 - alphaBudgetConsumed) {
                    alphaBudgetFault = true;
                    callbackFailed = true;
                    callbackStopReads = reads;
                    callbackStopCalls = calls;
                    throw Error("PDF_RASTER_LIMIT");
                  }
                  alphaBudgetConsumed += amount;
                }
                accountingCalls++;
                if (this !== accounting) receiverWrong = true;
                if (
                  observation &&
                  !callbackFault &&
                  ["visit-reenter", "visit-dispose"].includes(accountingMode)
                ) {
                  callbackFault = true;
                  callbackStopReads = reads;
                  callbackStopCalls = calls;
                  sharedVisits += amount;
                  if (accountingMode === "visit-dispose") observation.dispose();
                  else
                    try {
                      observation.finish();
                    } catch {}
                  return;
                }
                if (accountingMode === "alpha-visit-throw" && alphaPhase) {
                  callbackFailed = true;
                  throw Error("PDF_PAGE_SUPPORT_LIMIT");
                }
                sharedVisits += amount;
              },
            };
            input.accounting = accounting;
            if (accountingMode === "option-accessor")
              Object.defineProperty(input, "accounting", {
                get() {
                  accountingGetterCalls++;
                  throw Error("UNEXPECTED_GETTER");
                },
              });
            if (accountingMode === "method-accessor")
              Object.defineProperty(accounting, "consumeReadBytes", {
                get() {
                  accountingGetterCalls++;
                  throw Error("UNEXPECTED_GETTER");
                },
              });
            if (accountingMode === "visits-accessor")
              Object.defineProperty(accounting, "consumeVisits", {
                get() {
                  accountingGetterCalls++;
                  throw Error("UNEXPECTED_GETTER");
                },
              });
            if (accountingMode === "missing-read") delete accounting.consumeReadBytes;
            if (accountingMode === "inherited-read") {
              const method = accounting.consumeReadBytes;
              delete accounting.consumeReadBytes;
              Object.setPrototypeOf(accounting, { consumeReadBytes: method });
            }
            if (accountingMode === "null") input.accounting = null;
            if (accountingMode === "call-poison")
              for (const method of Object.values(accounting))
                Object.defineProperty(method, "call", {
                  get() {
                    accountingGetterCalls++;
                    throw Error("UNEXPECTED_CALL");
                  },
                });
          }
          if (finishOptions.mode) {
            input.finishPeakLimit = finishOptions.limit;
            const peakAccounting = {
              retainBytes(amount) {
                if (this !== peakAccounting) peakWrongReceiver = true;
                peakEvents.push({
                  type: "retain",
                  amount,
                  alphaEntries,
                  scratch: created.reduce((n, c) => n + c.width * c.height * 4, 0),
                });
                if (
                  finishOptions.mode === "retain-throw" ||
                  (finishOptions.remaining !== undefined && amount > finishOptions.remaining)
                )
                  throw Error("PDF_PAGE_SUPPORT_LIMIT");
                peakHeld += amount;
                if (finishOptions.mode === "retain-dispose") observation.dispose();
                if (finishOptions.mode === "retain-reenter")
                  try {
                    observation.finish();
                  } catch {}
              },
              releaseBytes(amount) {
                if (this !== peakAccounting) peakWrongReceiver = true;
                releaseSnapshot = {
                  ...witnessBase.getHeld(),
                  scratch: created.reduce((n, c) => n + c.width * c.height * 4, 0),
                };
                peakEvents.push({ type: "release", amount });
                peakHeld -= amount;
                if (finishOptions.mode === "release-dispose") observation.dispose();
                if (finishOptions.mode === "release-reenter")
                  try {
                    observation.finish();
                  } catch {}
                if (finishOptions.mode === "release-throw") throw Error("PEAK_RELEASE_FAILED");
              },
            };
            if (finishOptions.selection !== undefined) {
              peakAccounting.selectPeakLimit = function () {
                if (this !== peakAccounting) peakWrongReceiver = true;
                peakEvents.push({
                  type: "select",
                  alphaEntries,
                  scratch: created.reduce((n, c) => n + c.width * c.height * 4, 0),
                });
                if (finishOptions.mode === "select-throw") throw Error("SELECTION_FAILED");
                if (finishOptions.mode === "select-dispose") observation.dispose();
                if (finishOptions.mode === "select-source") {
                  injected = true;
                  Object.defineProperty(lease.context, "save", {
                    configurable: true,
                    writable: true,
                    value() {},
                  });
                }
                if (finishOptions.mode === "select-reenter") {
                  try {
                    observation.finish();
                  } catch {}
                }
                return finishOptions.selection;
              };
              if (finishOptions.mode === "select-accessor")
                Object.defineProperty(peakAccounting, "selectPeakLimit", {
                  get() {
                    peakGetters++;
                    throw Error("SELECT_GETTER");
                  },
                });
              if (finishOptions.mode === "select-inherited") {
                const method = peakAccounting.selectPeakLimit;
                delete peakAccounting.selectPeakLimit;
                Object.setPrototypeOf(peakAccounting, { selectPeakLimit: method });
              }
            }
            if (finishOptions.mode !== "unfunded") input.finishPeakAccounting = peakAccounting;
            if (finishOptions.mode === "accessor")
              Object.defineProperty(input, "finishPeakAccounting", {
                get() {
                  peakGetters++;
                  throw Error("PEAK_GETTER");
                },
              });
            if (finishOptions.mode === "inherited") {
              const method = peakAccounting.retainBytes;
              delete peakAccounting.retainBytes;
              Object.setPrototypeOf(peakAccounting, { retainBytes: method });
            }
            if (finishOptions.mode === "call-poison")
              for (const method of Object.values(peakAccounting))
                Object.defineProperty(method, "call", {
                  get() {
                    peakGetters++;
                    throw Error("PEAK_CALL");
                  },
                });
          }
          let order = 0;
          if (strategy !== "omitted") input.strategy = strategy;
          if (strategy === "accessor")
            Object.defineProperty(input, "strategy", {
              get() {
                getters++;
                return "same-pass-batched";
              },
            });
          // Invalid option must fail before the constructor's native baseline read.
          active = true;
          observation = P.beginCapturedGroupWitnessObservation(input);
          if (accountingMode === "replace-methods") {
            input.accounting.consumeReadBytes = input.accounting.consumeVisits = () => {
              throw Error("REPLACED_METHOD_EXECUTED");
            };
          }
          active = false;
          for (let i = 0; i < G; i++)
            for (let part = 0; part < 2; part++) {
              const args = [
                (variant === "empty" && i === 0) || (variant === "chain-empty" && i === 2)
                  ? ""
                  : variant === "dense"
                    ? "MMM"
                    : "M",
                ...points[i],
              ];
              if (variant === "clip-time") {
                actual.save();
                lease.mirrorState("save", [], actual, order++);
                const clip = new Path2D();
                clip.rect(points[i][0] - 1, points[i][1] - 13, 6, 15);
                actual.clip(clip);
                lease.mirrorState("clip", [clip], actual, order++);
                actual.translate(0.25, 0.5);
              }
              const method = variant === "stroke" && part === 0 ? "strokeText" : "fillText";
              const paint = lease.captureFrom({ id: i * 2 + part, method, args }, actual).paint;
              Reflect.apply(
                method === "strokeText" ? strokeDescriptor.value : fillDescriptor.value,
                actual,
                args,
              );
              observation.append(paint);
              if (variant === "clip-time") {
                actual.restore();
                lease.mirrorState("restore", [], actual, order++);
              }
            }
          if (n > G * 2) {
            actual.fillStyle = variant === "covered" ? "#fff" : "#f00";
            if (variant === "nonadditive") actual.globalCompositeOperation = "destination-over";
            const args =
              variant === "covered" ? [points[0][0] - 2, points[0][1] - 14, 20, 18] : [0, 0, W, H];
            const paint = lease.captureFrom({ id: G * 2, method: "fillRect", args }, actual).paint;
            actual.fillRect(...args);
            observation.append(paint);
          }
          active = true;
          if (finishOptions.mode === "replace-methods")
            input.finishPeakAccounting.retainBytes = input.finishPeakAccounting.releaseBytes =
              () => {
                throw Error("PEAK_REPLACED");
              };
          if (finishOptions.mode === "replace-methods" && finishOptions.selection !== undefined)
            input.finishPeakAccounting.selectPeakLimit = () => {
              throw Error("SELECT_REPLACED");
            };
          receipt = observation.finish();
          const actualGroups = receipt.groups;
          decoded = {
            fullRGBAEqual: receipt.fullRGBAEqual,
            groups: actualGroups.map((g) => ({
              id: g.groupId,
              status: g.status,
              different: g.differentWitnessPixels,
              checked: g.checkedWitnessPixels,
              outside: g.outsideWitness,
            })),
          };
          stats = observation.stats();
          if (
            strategy === "same-pass-batched" &&
            ["clipped-channel", "clip-time"].includes(variant)
          ) {
            active = false;
            referencePhase = true;
            let fullVisits = 0;
            let full;
            try {
              full = P.observePageSupport({
                ...alphaInputArgs,
                accounting: {
                  consumeVisits(n) {
                    fullVisits += n;
                  },
                },
                limits: { readBytes: 512 * 2 ** 20, peakBytes: 128 * 2 ** 20 },
              });
              fullOracle = {
                stats: full.stats,
                visits: fullVisits,
                rows: full.paints.map((row) => ({ id: row.id, clipped: [...row.clipped] })),
                unclippedRows: full.paints.map((row) => ({
                  id: row.id,
                  support: [...row.support],
                })),
                keys: full.paints.map((row) => Object.keys(row).sort()),
              };
            } finally {
              full?.dispose();
              referencePhase = false;
              active = true;
            }
          }
          accepted = true;
        } catch (e) {
          error = e?.message;
        } finally {
          try {
            observation?.dispose();
          } finally {
            try {
              lease?.dispose();
              for (const extra of factoryLeases) extra.dispose();
            } finally {
              tracker?.dispose();
              actual.canvas.width = actual.canvas.height = 0;
            }
          }
          active = false;
          Object.defineProperty(proto, "fillText", fillDescriptor);
          Object.defineProperty(proto, "strokeText", strokeDescriptor);
          Object.defineProperty(proto, "getImageData", readDescriptor);
          document.createElement = create;
        }
        let alphaReceiptRevoked = false;
        if (observedAlpha) {
          try {
            void observedAlpha.stats;
          } catch {
            alphaReceiptRevoked = true;
          }
        }
        return {
          peakEvents,
          peakHeld,
          peakGetters,
          peakWrongReceiver,
          releaseSnapshot,
          alphaUnsupportedFieldsAbsent,
          registryLookups,
          receiptFactoryFault,
          alphaBudgetConsumed,
          alphaBudgetFault,
          alphaReadCalls,
          alphaRowKeys,
          alphaClippedRows,
          fullOracle,
          alphaFinished,
          alphaReplayCalls,
          fullReplayCalls,
          fullNativeReads,
          alphaReadHeights,
          alphaInputRows,
          alphaInputHeight,
          callbackStopReads,
          callbackStopCalls,
          callbackFault,
          firstAlphaBytes,
          sharedRead,
          sharedVisits,
          accountingCalls,
          accountingGetterCalls,
          unchargedReads,
          receiverWrong,
          callbackFailed,
          accepted,
          error,
          decoded,
          stats,
          batchWorkCount,
          batchIndices,
          calls,
          reads,
          getters,
          injected,
          nativePremise,
          readBytesPhysical,
          alphaReadBytes,
          alphaEntries,
          alphaCharges,
          alphaDelta,
          alphaStats,
          alphaScratchAtEnter,
          omissionScratchAtFault,
          alphaReceiptRevoked,
          baseMetadata: witnessBase?.metadata,
          surfacesReleased: created.every((c) => c.width === 0 && c.height === 0),
        };
      },
      { strategy, variant, limitsOverride, accountingMode, finishOptions },
    );
    assert.equal(external, 0);
    return report;
  } finally {
    await page.close();
  }
}
test("independent and omitted strategies preserve actual 2048 native paint oracle", async () => {
  const a = await run("independent"),
    b = await run("omitted");
  assert.equal(a.accepted, true, a.error);
  assert.equal(b.accepted, true, b.error);
  assert.deepEqual(a.nativePremise, { nonempty: true, disjoint: true });
  assert.deepEqual(a.decoded, b.decoded);
  assert.equal(a.calls, 2048);
  assert.equal(b.calls, 2048);
  assert.equal(a.decoded.fullRGBAEqual, true);
  assert.ok(a.decoded.groups.every((g) => g.status === "witnessed" && g.different > 0));
  assert.equal(a.surfacesReleased, true);
  assert.equal(b.surfacesReleased, true);
});
test("same-pass batching preserves every group field with net native replay reduction", async () => {
  const oracle = await run("independent"),
    r = await run("same-pass-batched");
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.decoded, oracle.decoded);
  assert.ok(
    r.calls < oracle.calls,
    "count must include control plus all alpha probes plus omissions",
  );
  assert.ok(r.stats.readBytes > oracle.stats.readBytes, "actual alpha reads must be charged");
  assert.ok(r.stats.visits <= 8_000_000);
  assert.equal(r.surfacesReleased, true);
});
for (const variant of ["outside", "overlap", "edge", "covered", "empty", "stroke", "clip-time"])
  test(`same-pass batching preserves independent ${variant} omission semantics`, async () => {
    const oracle = await run("independent", variant),
      r = await run("same-pass-batched", variant);
    assert.equal(oracle.accepted, true, oracle.error);
    assert.equal(r.accepted, true, r.error);
    assert.deepEqual(r.decoded, oracle.decoded);
    if (["overlap", "edge"].includes(variant)) assert.equal(oracle.nativePremise.disjoint, false);
    if (variant === "edge")
      assert.equal(
        oracle.nativePremise.edgeOnly,
        true,
        "nonzero alpha must overlap while both opaque interiors remain disjoint",
      );
    if (["stroke", "clip-time"].includes(variant))
      assert.ok(
        r.calls < oracle.calls,
        "supported stroke/clip alpha probes must be included in net replay gain",
      );
    if (["outside", "covered", "empty"].includes(variant))
      assert.equal(r.decoded.groups[0].status, "unknown");
    assert.equal(r.surfacesReleased, true);
  });
test("nonadditive locality fallback preserves oracle without alpha probes", async () => {
  const oracle = await run("independent", "nonadditive"),
    r = await run("same-pass-batched", "nonadditive");
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.decoded, oracle.decoded);
  assert.equal(r.calls, oracle.calls);
  assert.equal(r.stats.readBytes, oracle.stats.readBytes);
  assert.equal(r.surfacesReleased, true);
});
test("malformed strategy refuses before native baseline read and without getters", async () => {
  for (const strategy of ["unknown", null, "accessor"]) {
    const r = await run(strategy);
    assert.equal(r.accepted, false);
    assert.equal(r.getters, 0);
    assert.equal(r.reads, 0);
    assert.equal(r.surfacesReleased, true);
  }
});
test("same-pass total read peak and visits exact and one-short boundaries", async () => {
  const r = await run("same-pass-batched");
  assert.equal(r.accepted, true, r.error);
  for (const [key, value] of [
    ["readBytes", r.stats.readBytes],
    ["peakBytes", r.stats.peakBytes],
    ["visits", r.stats.visits],
  ]) {
    const exact = await run("same-pass-batched", "normal", { [key]: value }),
      short = await run("same-pass-batched", "normal", { [key]: value - 1 });
    assert.equal(exact.accepted, true, key + ":" + exact.error);
    assert.deepEqual(exact.decoded, r.decoded);
    assert.equal(short.accepted, false, key);
    assert.equal(exact.surfacesReleased, true);
    assert.equal(short.surfacesReleased, true);
  }
});
for (const variant of ["resize", "reenter"])
  test(`same-pass ${variant} rejects without partial receipt and releases native surfaces`, async () => {
    const r = await run("same-pass-batched", variant);
    assert.equal(r.injected, true);
    assert.equal(r.accepted, false);
    assert.equal(r.surfacesReleased, true);
  });

test("native alpha read bytes and witness visits account for actual additional work", async () => {
  const r = await run("same-pass-batched", "dense");
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.nativePremise, { nonempty: true, disjoint: true });
  assert.equal(r.alphaEntries, 1);
  assert.equal(r.stats.readBytes, r.readBytesPhysical);
  assert.equal(r.alphaStats.readBytes, r.alphaReadBytes);
  assert.ok(
    r.alphaCharges > r.alphaReadBytes / 4,
    "alpha scan and nonpixel work must be precharged to witness",
  );
  assert.equal(r.alphaDelta, r.alphaCharges, "support accounting cannot be omitted or reset");
  assert.equal(r.alphaScratchAtEnter, 0, "old control scratch must actually be released");
  assert.ok(
    r.stats.peakBytes >= 12 * 256 * 128 + r.baseMetadata + r.alphaStats.peakBytes,
    "B/F/borrowed actual and alpha buffers coexist",
  );
  assert.ok(
    r.stats.peakBytes >= 16 * 256 * 128 + r.baseMetadata + r.alphaStats.retainedBytes,
    "retained support must coexist with omission scratch",
  );
  assert.equal(r.alphaReceiptRevoked, true);
  assert.equal(r.surfacesReleased, true);
});
for (const variant of [
  "alpha-dispose",
  "alpha-descriptor",
  "alpha-resize",
  "alpha-reenter",
  "omission-reenter",
  "last-read-descriptor",
])
  test(`same-pass ${variant} rejects after support acquisition and revokes its receipt`, async () => {
    const r = await run("same-pass-batched", variant);
    assert.equal(r.alphaEntries, 1);
    assert.equal(r.injected, true);
    assert.equal(r.accepted, false);
    assert.equal(r.alphaReceiptRevoked, true);
    assert.equal(r.surfacesReleased, true);
  });

test("same-pass first-fit follows group input order without sorting paint IDs", async () => {
  const ordered = await run("same-pass-batched", "ordered-pairs");
  const shuffled = await run("same-pass-batched", "shuffled-pairs");
  const oracle = await run("independent", "shuffled-pairs");
  assert.equal(oracle.accepted, true, oracle.error);
  assert.equal(ordered.accepted, true, ordered.error);
  assert.equal(shuffled.accepted, true, shuffled.error);
  assert.deepEqual(shuffled.decoded, oracle.decoded);
  assert.equal(ordered.nativePremise.disjoint, false);
  assert.equal(shuffled.nativePremise.disjoint, false);
  assert.equal(ordered.batchWorkCount, 2);
  assert.equal(shuffled.batchWorkCount, 2);
  assert.deepEqual(
    ordered.batchIndices.map((batch) => batch.filter((index) => index < 4)),
    [
      [0, 2],
      [1, 3],
    ],
  );
  assert.deepEqual(
    shuffled.batchIndices.map((batch) => batch.filter((index) => index < 4)),
    [
      [0, 1],
      [2, 3],
    ],
    "first-fit membership must follow input positions, not sorted paint IDs",
  );
  assert.equal(shuffled.surfacesReleased, true);
});

// Scope3a: actual callbacks are the shared ledger, not post-hoc statistics.
for (const strategy of ["independent", "same-pass-batched"])
  test(`shared accounting charges every native read and visit once: ${strategy}`, async () => {
    const baseline = await run(strategy);
    const r = await run(strategy, "normal", {}, "positive");
    assert.equal(baseline.accepted, true, baseline.error);
    assert.equal(r.accepted, true, r.error);
    assert.deepEqual(r.decoded, baseline.decoded);
    assert.ok(r.accountingCalls > 0);
    assert.equal(r.sharedRead, r.stats.readBytes);
    assert.equal(r.sharedRead, r.readBytesPhysical);
    assert.equal(r.sharedVisits, r.stats.visits);
    assert.equal(r.unchargedReads, 0);
    assert.equal(r.receiverWrong, false);
    assert.equal(r.surfacesReleased, true);
  });
for (const mode of ["option-accessor", "method-accessor", "null"])
  test(`shared accounting rejects malformed ${mode} before first native read`, async () => {
    const r = await run("same-pass-batched", "normal", {}, mode);
    assert.equal(r.accepted, false);
    assert.equal(r.accountingGetterCalls, 0);
    assert.equal(r.readBytesPhysical, 0);
    assert.equal(r.surfacesReleased, true);
  });
test("shared accounting first B read exact versus one byte short", async () => {
  const exact = await run("same-pass-batched", "normal", {}, "first-read-exact");
  const short = await run("same-pass-batched", "normal", {}, "first-read-short");
  assert.equal(exact.accepted, false);
  assert.equal(short.accepted, false);
  assert.equal(exact.sharedRead, 256 * 128 * 4);
  assert.equal(exact.readBytesPhysical, exact.sharedRead);
  assert.equal(short.sharedRead, 0);
  assert.equal(short.readBytesPhysical, 0);
  assert.equal(exact.surfacesReleased && short.surfacesReleased, true);
});
for (const mode of ["alpha-throw", "alpha-visit-throw"])
  test(`shared accounting ${mode} aborts without partial receipt or refund`, async () => {
    const r = await run("same-pass-batched", "normal", {}, mode);
    assert.equal(r.accepted, false);
    assert.equal(r.callbackFailed, true);
    assert.equal(r.alphaEntries, 1);
    assert.ok(r.sharedRead > 0);
    assert.equal(r.unchargedReads, 0);
    assert.equal(r.surfacesReleased, true);
  });
test("shared accounting captures receiver and ignores own call poison", async () => {
  const r = await run("same-pass-batched", "normal", {}, "call-poison");
  assert.equal(r.accepted, true, r.error);
  assert.ok(r.accountingCalls > 0);
  assert.equal(r.sharedRead, r.readBytesPhysical);
  assert.equal(r.sharedVisits, r.stats.visits);
  assert.equal(r.receiverWrong, false);
  assert.equal(r.accountingGetterCalls, 0);
});

for (const mode of ["visits-accessor", "missing-read", "inherited-read"])
  test(`shared accounting rejects ${mode} without native read or accessor execution`, async () => {
    const r = await run("same-pass-batched", "normal", {}, mode);
    assert.equal(r.accepted, false);
    assert.equal(r.accountingGetterCalls, 0);
    assert.equal(r.readBytesPhysical, 0);
    assert.equal(r.surfacesReleased, true);
  });
test("shared accounting fixes original methods before later replacement", async () => {
  const r = await run("same-pass-batched", "normal", {}, "replace-methods");
  assert.equal(r.accepted, true, r.error);
  assert.ok(r.accountingCalls > 0);
  assert.equal(r.sharedRead, r.readBytesPhysical);
  assert.equal(r.sharedVisits, r.stats.visits);
  assert.equal(r.receiverWrong, false);
});
for (const mode of ["read-reenter", "read-dispose", "visit-reenter", "visit-dispose"])
  test(`shared accounting ${mode} invalidates outer operation before further native work`, async () => {
    const r = await run("same-pass-batched", "normal", {}, mode);
    assert.equal(r.accepted, false);
    assert.equal(r.callbackFault, true);
    assert.equal(r.reads, r.callbackStopReads);
    assert.equal(r.calls, r.callbackStopCalls);
    assert.equal(r.surfacesReleased, true);
  });
test("shared accounting alpha first read exact and one-short retain only admitted actual bytes", async () => {
  const exact = await run("same-pass-batched", "normal", {}, "alpha-first-exact");
  const short = await run("same-pass-batched", "normal", {}, "alpha-first-short");
  assert.equal(exact.accepted, false);
  assert.equal(short.accepted, false);
  assert.equal(exact.callbackFailed && short.callbackFailed, true);
  assert.equal(short.alphaReadBytes, 0);
  assert.ok(exact.firstAlphaBytes > 0);
  assert.equal(exact.alphaReadBytes, exact.firstAlphaBytes);
  for (const r of [exact, short]) {
    assert.equal(r.reads, r.callbackStopReads);
    assert.equal(r.calls, r.callbackStopCalls);
    assert.equal(r.unchargedReads, 0);
    assert.equal(r.sharedRead, r.readBytesPhysical);
    assert.equal(r.surfacesReleased, true);
  }
});
test("shared accounting second alpha read throw stops before omission without refund", async () => {
  const r = await run("same-pass-batched", "normal", {}, "alpha-second-throw");
  assert.equal(r.accepted, false);
  assert.equal(r.callbackFailed, true);
  assert.equal(r.alphaReadCalls, 2);
  assert.ok(r.alphaReadBytes > 0);
  assert.equal(r.reads, r.callbackStopReads);
  assert.equal(r.calls, r.callbackStopCalls);
  assert.equal(r.sharedRead, r.readBytesPhysical);
  assert.equal(r.surfacesReleased, true);
});

async function finishPeakPremise(variant = "normal") {
  const a = await run("independent", variant);
  const b = await run("same-pass-batched", variant);
  assert.equal(a.accepted, true, a.error);
  assert.equal(b.accepted, true, b.error);
  assert.deepEqual(a.decoded, b.decoded);
  assert.ok(b.stats.peakBytes > a.stats.peakBytes);
  return { base: a.stats.peakBytes, ceiling: b.stats.peakBytes, oracle: b.decoded };
}
test("finish peak lease admits actual extra before alpha and returns it before result publication", async () => {
  const p = await finishPeakPremise();
  const r = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
    mode: "positive",
    limit: p.ceiling,
    remaining: p.ceiling - p.base,
  });
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.decoded, p.oracle);
  assert.deepEqual(
    r.peakEvents.map((e) => [e.type, e.amount]),
    [
      ["retain", p.ceiling - p.base],
      ["release", p.ceiling - p.base],
    ],
  );
  assert.equal(r.peakEvents[0].alphaEntries, 0);
  assert.equal(r.peakEvents[0].scratch, 0);
  assert.deepEqual(r.releaseSnapshot, {
    plannerBytes: 0,
    supportRetained: 0,
    alpha: false,
    scratch: 0,
  });
  assert.equal(r.peakHeld, 0);
  assert.equal(r.peakWrongReceiver, false);
  assert.ok(r.stats.retainedBytes <= p.base);
  assert.equal(r.surfacesReleased, true);
});
test("finish peak ceiling is actual bound, not fabricated peak or unfunded credit", async () => {
  const p = await finishPeakPremise();
  const short = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
    mode: "positive",
    limit: p.ceiling - 1,
  });
  const high = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
    mode: "positive",
    limit: p.ceiling + 2 ** 20,
  });
  const unfunded = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
    mode: "unfunded",
    limit: p.ceiling,
  });
  assert.equal(short.accepted, false);
  assert.equal(high.accepted, true, high.error);
  assert.ok(high.stats.peakBytes < p.ceiling + 2 ** 20);
  assert.equal(unfunded.accepted, false);
  assert.equal(unfunded.alphaEntries, 0);
  for (const r of [short, high, unfunded]) {
    assert.equal(r.peakHeld, 0);
    assert.equal(r.surfacesReleased, true);
  }
});
for (const mode of ["retain-throw", "retain-dispose", "retain-reenter", "release-throw"])
  test(`finish peak lease ${mode} rejects without duplicate release`, async () => {
    const p = await finishPeakPremise();
    const r = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
      mode,
      limit: p.ceiling,
    });
    assert.equal(r.accepted, false);
    assert.equal(r.peakEvents.filter((e) => e.type === "retain").length, 1);
    assert.equal(
      r.peakEvents.filter((e) => e.type === "release").length,
      mode === "retain-throw" ? 0 : 1,
    );
    assert.equal(r.peakHeld, 0);
    assert.equal(r.surfacesReleased, true);
    if (mode !== "release-throw") assert.equal(r.alphaEntries, 0);
  });
for (const mode of ["accessor", "inherited"])
  test(`finish peak lease malformed ${mode} rejects before first read`, async () => {
    const p = await finishPeakPremise();
    const r = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
      mode,
      limit: p.ceiling,
    });
    assert.equal(r.accepted, false);
    assert.equal(r.peakGetters, 0);
    assert.equal(r.readBytesPhysical, 0);
    assert.equal(r.surfacesReleased, true);
  });
for (const mode of ["call-poison", "replace-methods"])
  test(`finish peak lease keeps fixed receiver and methods: ${mode}`, async () => {
    const p = await finishPeakPremise();
    const r = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
      mode,
      limit: p.ceiling,
    });
    assert.equal(r.accepted, true, r.error);
    assert.equal(r.peakGetters, 0);
    assert.equal(r.peakWrongReceiver, false);
    assert.equal(r.peakHeld, 0);
    assert.equal(r.peakEvents.filter((e) => e.type === "release").length, 1);
  });
test("finish peak lease atomic shared one-short rejects alpha and post-alpha fault releases once", async () => {
  const p = await finishPeakPremise();
  const short = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
    mode: "positive",
    limit: p.ceiling,
    remaining: p.ceiling - p.base - 1,
  });
  const late = await run("same-pass-batched", "alpha-descriptor", { peakBytes: p.base }, "none", {
    mode: "positive",
    limit: p.ceiling,
  });
  assert.equal(short.accepted, false);
  assert.equal(short.alphaEntries, 0);
  assert.equal(short.peakEvents.filter((e) => e.type === "release").length, 0);
  assert.equal(late.accepted, false);
  assert.equal(late.alphaEntries, 1);
  assert.equal(late.peakEvents.filter((e) => e.type === "release").length, 1);
  for (const r of [short, late]) {
    assert.equal(r.peakHeld, 0);
    assert.equal(r.surfacesReleased, true);
  }
});

for (const mode of ["release-dispose", "release-reenter"])
  test(`finish peak lease ${mode} rejects publication without releasing twice`, async () => {
    const p = await finishPeakPremise();
    const r = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
      mode,
      limit: p.ceiling,
    });
    assert.equal(r.accepted, false);
    assert.equal(r.peakEvents.filter((e) => e.type === "release").length, 1);
    assert.equal(r.peakHeld, 0);
    assert.equal(r.surfacesReleased, true);
  });
test("finish peak lease true omission reentry drops actual live scratch and support before release", async () => {
  const p = await finishPeakPremise("overlap");
  const r = await run("same-pass-batched", "omission-reenter", { peakBytes: p.base }, "none", {
    mode: "positive",
    limit: p.ceiling,
  });
  assert.equal(r.accepted, false);
  assert.equal(r.alphaEntries, 1);
  assert.equal(
    r.injected,
    true,
    JSON.stringify({ error: r.error, events: r.peakEvents, alpha: r.alphaEntries }),
  );
  assert.ok(r.omissionScratchAtFault > 0, "fault must occur with actual omission scratch alive");
  assert.equal(r.peakEvents.filter((e) => e.type === "release").length, 1);
  assert.deepEqual(r.releaseSnapshot, {
    plannerBytes: 0,
    supportRetained: 0,
    alpha: false,
    scratch: 0,
  });
  assert.equal(r.peakHeld, 0);
  assert.equal(r.surfacesReleased, true);
});

test("finish-time selection funds a smaller actual envelope after control without reserving stale ceiling", async () => {
  const p = await finishPeakPremise();
  const r = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
    mode: "positive",
    limit: p.ceiling + 2 ** 20,
    selection: p.ceiling,
    remaining: p.ceiling - p.base,
  });
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.decoded, p.oracle);
  assert.deepEqual(
    r.peakEvents.map((e) => [e.type, e.amount]),
    [
      ["select", undefined],
      ["retain", p.ceiling - p.base],
      ["release", p.ceiling - p.base],
    ],
  );
  assert.equal(r.peakEvents[0].alphaEntries, 0);
  assert.equal(r.peakEvents[0].scratch, 0);
  assert.equal(r.peakHeld, 0);
  assert.equal(r.peakWrongReceiver, false);
});
test("finish-time selection keeps actual shared admission atomic and local ceiling binding", async () => {
  const p = await finishPeakPremise();
  const short = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
    mode: "positive",
    limit: p.ceiling + 2 ** 20,
    selection: p.ceiling,
    remaining: p.ceiling - p.base - 1,
  });
  assert.equal(short.accepted, false);
  assert.equal(short.alphaEntries, 0);
  assert.deepEqual(
    short.peakEvents.map((e) => e.type),
    ["select", "retain"],
  );
  assert.equal(short.peakHeld, 0);
  const local = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
    mode: "positive",
    limit: p.ceiling + 2 ** 20,
    selection: p.ceiling - 1,
  });
  assert.equal(local.accepted, false);
  assert.deepEqual(
    local.peakEvents.map((e) => e.type),
    ["select", "retain", "release"],
  );
  assert.equal(local.peakHeld, 0);
});
for (const mode of ["select-throw", "select-dispose", "select-reenter"])
  test(`finish-time ${mode} refuses before retaining any extra`, async () => {
    const p = await finishPeakPremise();
    const r = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
      mode,
      limit: p.ceiling + 2 ** 20,
      selection: p.ceiling,
    });
    assert.equal(r.accepted, false);
    assert.deepEqual(
      r.peakEvents.map((e) => e.type),
      ["select"],
    );
    assert.equal(r.alphaEntries, 0);
    assert.equal(r.peakHeld, 0);
    assert.equal(r.surfacesReleased, true);
  });
for (const mode of ["select-accessor", "select-inherited"])
  test(`finish-time ${mode} is rejected without invoking the selector getter`, async () => {
    const p = await finishPeakPremise();
    const r = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
      mode,
      limit: p.ceiling + 2 ** 20,
      selection: p.ceiling,
    });
    assert.equal(r.accepted, false);
    assert.equal(r.peakGetters, 0);
    assert.equal(r.alphaEntries, 0);
    assert.deepEqual(r.peakEvents, []);
  });
test("finish-time selection rejects values outside its immutable constructor bound", async () => {
  const p = await finishPeakPremise();
  for (const selection of [null, p.base - 1, p.ceiling + 1, p.base + 0.5]) {
    const r = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
      mode: "positive",
      limit: p.ceiling,
      selection,
    });
    assert.equal(r.accepted, false);
    assert.deepEqual(
      r.peakEvents.map((e) => e.type),
      ["select"],
    );
    assert.equal(r.alphaEntries, 0);
    assert.equal(r.peakHeld, 0);
  }
});

for (const mode of ["call-poison", "replace-methods"])
  test(`finish-time selector keeps original receiver and fixed function under ${mode}`, async () => {
    const p = await finishPeakPremise();
    const r = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
      mode,
      limit: p.ceiling + 2 ** 20,
      selection: p.ceiling,
    });
    assert.equal(r.accepted, true, r.error);
    assert.deepEqual(r.decoded, p.oracle);
    assert.equal(r.peakEvents.filter((e) => e.type === "select").length, 1);
    assert.equal(r.peakWrongReceiver, false);
    assert.equal(r.peakGetters, 0);
    assert.equal(r.peakHeld, 0);
  });
test("finish-time selector source descriptor mutation refuses before alpha", async () => {
  const p = await finishPeakPremise();
  const r = await run("same-pass-batched", "normal", { peakBytes: p.base }, "none", {
    mode: "select-source",
    limit: p.ceiling + 2 ** 20,
    selection: p.ceiling,
  });
  assert.equal(r.accepted, false);
  assert.equal(r.injected, true);
  assert.equal(r.alphaEntries, 0);
  assert.equal(r.peakHeld, 0);
  assert.deepEqual(
    r.peakEvents.map((e) => e.type),
    ["select"],
  );
  assert.equal(r.surfacesReleased, true);
});
test("finish-time selection equal to funded base requests no additional lease", async () => {
  const p = await finishPeakPremise();
  const r = await run("same-pass-batched", "normal", { peakBytes: p.ceiling }, "none", {
    mode: "positive",
    limit: p.ceiling + 2 ** 20,
    selection: p.ceiling,
  });
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.decoded, p.oracle);
  assert.deepEqual(
    r.peakEvents.map((e) => e.type),
    ["select"],
  );
  assert.equal(r.peakHeld, 0);
});

test("witness alpha opts into striped reads with unchanged independent contribution and actual shared debt", async () => {
  const oracle = await run("independent", "normal");
  const r = await run("same-pass-batched", "normal", {}, "observe");
  assert.equal(oracle.accepted, true, oracle.error);
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.decoded, oracle.decoded);
  assert.equal(r.alphaInputRows, Math.min(16, r.alphaInputHeight));
  assert.ok(r.alphaReadHeights.length > 0);
  assert.ok(r.alphaReadHeights.every((height) => height <= r.alphaInputRows));
  assert.equal(r.alphaStats.readBytes, r.alphaReadBytes);
  assert.equal(r.sharedRead, r.readBytesPhysical);
  assert.equal(r.unchargedReads, 0);
  assert.equal(r.surfacesReleased, true);
});

test("witness private alpha exposes only genuinely observed clipped channel and matches full native oracle", async () => {
  const oracle = await run("independent", "normal"),
    r = await run("same-pass-batched", "clipped-channel");
  assert.equal(oracle.accepted, true, oracle.error);
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.decoded, oracle.decoded);
  assert.deepEqual(r.alphaClippedRows, r.fullOracle.rows);
  assert.ok(
    r.fullOracle.keys.every(
      (keys) => keys.includes("support") && keys.includes("opaqueOverwritePixels"),
    ),
    "public full API remains complete",
  );
  assert.ok(
    r.alphaRowKeys.every((keys) => JSON.stringify(keys) === JSON.stringify(["clipped", "id"])),
    "unobserved support/clipLoss/opaque/clear/boundary must not be invented",
  );
  assert.equal(r.alphaUnsupportedFieldsAbsent, true);
  assert.equal(r.registryLookups[0].channel, "clipped-nonzero");
});
test("witness private clipped alpha removes actual unneeded raster read and storage work", async () => {
  const r = await run("same-pass-batched", "clipped-channel");
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.alphaClippedRows, r.fullOracle.rows);
  assert.ok(r.alphaReplayCalls < r.fullReplayCalls, "actual native text replay decreases");
  assert.ok(r.alphaReadHeights.length < r.fullNativeReads, "actual native read calls decrease");
  assert.ok(r.alphaStats.readBytes < r.fullOracle.stats.readBytes);
  assert.ok(r.alphaStats.retainedBytes < r.fullOracle.stats.retainedBytes);
  assert.ok(r.alphaCharges < r.fullOracle.visits);
  assert.equal(r.surfacesReleased, true);
});

for (const variant of ["full-receipt", "clone-receipt"])
  test(`witness private alpha refuses actual ${variant} at its registry lookup`, async () => {
    const r = await run("same-pass-batched", variant);
    assert.equal(
      r.receiptFactoryFault,
      true,
      "fault must return a completed genuine producer result",
    );
    assert.equal(r.alphaEntries, 1);
    assert.equal(r.registryLookups.length, 1);
    assert.equal(r.registryLookups[0].exists, false);
    assert.equal(r.accepted, false);
    assert.equal(r.decoded, undefined);
    assert.equal(r.surfacesReleased, true);
    assert.equal(r.alphaReceiptRevoked, true);
  });
test("witness clipped alpha completes under fixed 600k phase budget that excludes full observation", async () => {
  const r = await run("same-pass-batched", "clipped-channel", {}, "private-alpha-600k");
  assert.equal(r.accepted, true, r.error);
  assert.ok(
    r.fullOracle.visits > 600_000,
    "independent full native observer must exceed the fixed phase budget",
  );
  assert.ok(r.alphaBudgetConsumed > 0 && r.alphaBudgetConsumed <= 600_000);
  assert.equal(r.alphaBudgetFault, false);
  assert.equal(r.unchargedReads, 0);
  assert.equal(r.surfacesReleased, true);
  const independent = await run("independent", "normal");
  assert.equal(independent.accepted, true, independent.error);
  assert.deepEqual(r.decoded, independent.decoded);
});

for (const variant of ["foreign-owner-receipt", "foreign-size-receipt", "foreign-capture-receipt"])
  test(`witness private alpha rejects genuine ${variant} with exact binding mismatch`, async () => {
    const r = await run("same-pass-batched", variant);
    assert.equal(r.receiptFactoryFault, true);
    assert.equal(r.registryLookups.length, 1);
    const lookup = r.registryLookups[0];
    assert.equal(lookup.exists, true, "genuine producer receipt must reach lookup");
    if (variant === "foreign-owner-receipt") assert.equal(lookup.ownerMatches, false);
    else if (variant === "foreign-size-receipt") {
      assert.equal(lookup.ownerMatches, true);
      assert.equal(lookup.sizeMatches, false);
    } else {
      assert.equal(lookup.ownerMatches, true);
      assert.equal(lookup.sizeMatches, true);
      assert.equal(lookup.captureMatches, false);
    }
    assert.equal(r.accepted, false);
    assert.equal(r.decoded, undefined);
    assert.equal(r.surfacesReleased, true);
    assert.equal(r.alphaReceiptRevoked, true);
  });

test("witness clipped-only alpha preserves genuine clip loss without inventing unobserved channels", async () => {
  const oracle = await run("independent", "clip-time"),
    r = await run("same-pass-batched", "clip-time");
  assert.equal(oracle.accepted, true, oracle.error);
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.decoded, oracle.decoded);
  assert.ok(
    r.fullOracle.unclippedRows.some(
      (row, i) => JSON.stringify(row.support) !== JSON.stringify(r.fullOracle.rows[i].clipped),
    ),
    "native fixture must actually clip ink",
  );
  assert.deepEqual(r.alphaClippedRows, r.fullOracle.rows);
  assert.equal(r.alphaUnsupportedFieldsAbsent, true);
  assert.equal(r.surfacesReleased, true);
});

test("first-fit native chain uses two omission batches with independent ordered results", async () => {
  const oracle = await run("independent", "chain"),
    r = await run("same-pass-batched", "chain");
  assert.equal(oracle.nativePremise.chainPremise, true);
  assert.equal(r.nativePremise.chainPremise, true);
  assert.equal(oracle.accepted, true, oracle.error);
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.decoded, oracle.decoded);
  assert.equal(oracle.batchWorkCount, 4);
  assert.equal(r.batchWorkCount, 2);
  assert.ok(r.calls - r.alphaReplayCalls < oracle.calls, "actual omission native paints decrease");
  assert.equal(r.surfacesReleased, true);
});

test("first-fit reuses eligible earlier batches across an isolated empty singleton", async () => {
  const oracle = await run("independent", "chain-empty"),
    r = await run("same-pass-batched", "chain-empty");
  assert.equal(oracle.nativePremise.chainPremise, true);
  assert.equal(r.nativePremise.chainPremise, true);
  assert.equal(oracle.accepted, true, oracle.error);
  assert.equal(r.accepted, true, r.error);
  assert.deepEqual(r.decoded, oracle.decoded);
  assert.equal(r.decoded.groups[2].status, "unknown");
  assert.equal(
    r.batchWorkCount,
    3,
    "empty singleton must remain isolated and not block earlier eligible bins",
  );
  assert.equal(r.surfacesReleased, true);
});

for (const resource of ["visits", "peakBytes", "readBytes"])
  test(`first-fit chain preserves exact ${resource} admission and one-short cleanup`, async () => {
    const baseline = await run("same-pass-batched", "chain");
    assert.equal(baseline.accepted, true, baseline.error);
    const boundary = baseline.stats[resource];
    assert.ok(Number.isSafeInteger(boundary) && boundary > 0);
    const exact = await run("same-pass-batched", "chain", { [resource]: boundary });
    const short = await run("same-pass-batched", "chain", { [resource]: boundary - 1 });
    assert.equal(exact.accepted, true, exact.error);
    assert.deepEqual(exact.decoded, baseline.decoded);
    assert.equal(short.accepted, false);
    assert.equal(short.decoded, undefined);
    assert.equal(exact.surfacesReleased && short.surfacesReleased, true);
  });

for (const mode of ["planner-throw", "planner-reenter", "planner-dispose"])
  test(`first-fit planner ${mode} stops before omission native work`, async () => {
    const r = await run("same-pass-batched", "chain", {}, mode);
    assert.equal(r.alphaFinished, true);
    assert.equal(r.callbackFault, true);
    assert.equal(r.batchWorkCount, undefined);
    assert.equal(r.accepted, false);
    assert.equal(r.decoded, undefined);
    assert.equal(r.reads, r.callbackStopReads);
    assert.equal(r.calls, r.callbackStopCalls);
    assert.equal(r.surfacesReleased, true);
  });
