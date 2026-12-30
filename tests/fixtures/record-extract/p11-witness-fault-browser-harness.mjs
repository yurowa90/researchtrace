// Public synthetic P11 fault adapter. The v1 native oracle, policy control,
// two-server isolation and owner capture are copied without changing products.
// No target discovery: callers supply a frozen v1 tuple or cumulative alpha byte offset.
// Runtime parity/fault/recovery checks belong to the coordinator, not this module.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";

export function createP11FaultHarness({ root, frozenSource = null }) {
  assert.ok(typeof root === "string" && root.length > 0, "explicit root is required");
  assert.ok(frozenSource === null || typeof frozenSource === "string", "invalid frozenSource");
  if (frozenSource !== null)
    assert.equal(
      createHash("sha256").update(frozenSource, "utf8").digest("hex"),
      "6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1",
      "frozenSource SHA256 mismatch",
    );
  const servers = [],
    caches = [],
    origins = [];
  let browser;
  async function start() {
    for (const control of [false, true]) {
      const cache = await mkdtemp(resolve(tmpdir(), "p8-row-alpha-"));
      caches.push(cache);
      const server = await createServer({
        root,
        configFile: false,
        cacheDir: cache,
        optimizeDeps: { noDiscovery: true },
        logLevel: "error",
        server: { host: "127.0.0.1", port: 0 },
        plugins: [
          {
            name: "private-alpha-observation",
            enforce: "pre",
            transform(source, id) {
              if (!id.split("?")[0].endsWith("/lib/trace/record-extract/page-support.ts")) return;
              if (frozenSource !== null) source = frozenSource;
              const once = (a, b) => {
                assert.equal(source.split(a).length, 2, a);
                source = source.replace(a, b);
              };
              once(
                "      const amount = count + leases.size;",
                "      const amount = count + leases.size;\n      globalThis.__witnessVisitPoint?.(count,leases.size,closingVisits);",
              );
              once(
                "      const chunkBytes = tile.width * rows * 4;\n      reserve(chunkBytes);",
                "      const chunkBytes = tile.width * rows * 4;\n      globalThis.__witnessLeafPeak?.(resident,peak,peakBytes);\n      globalThis.__witnessReadPoint?.(context,tile.x,tile.y,tile.width,tile.height,offsetY,rows,clippedOnly);\n      reserve(chunkBytes);",
              );
              once(
                "          if (end - start === 1) {\n            const canvas = raster(all[start], clipped);",
                "          if (end - start === 1) {\n            const canvas = raster(all[start], clipped);\n            globalThis.__witnessLeafRole?.(pass,start,tiles===full?1:0,clippedOnly?1:0);",
              );
              once(
                "            // Bounded inputs are a full root or ordered, disjoint height-one",
                "            globalThis.__witnessLeafEnd?.();\n            // Bounded inputs are a full root or ordered, disjoint height-one",
              );
              const call =
                "    return observePageSupportCore(input, visit, track, close, owner, clippedOnly);";
              once(
                call,
                "globalThis.__alphaEnter?.(input,clippedOnly); const observed=observePageSupportCore(input,visit,track,close,owner,clippedOnly); globalThis.__alphaDone?.(observed,clippedOnly); return observed;",
              );
              const policy =
                /alphaReceipt = observeClippedTextSupport\(\{([\s\S]*?)partitionStrategy:\s*([^,]+),/g;
              const policyMatches = [...source.matchAll(policy)];
              assert.equal(policyMatches.length, 1, "private policy anchor");
              const expression = policyMatches[0][2].replace(/\s+/g, "");
              assert.ok(
                [
                  '"adaptive"',
                  '"bounded-replay"',
                  'alphaTokens.length>128?"bounded-replay":"adaptive"',
                ].includes(expression),
                "unrecognized private alpha policy: " + expression,
              );
              if (control)
                source = source.replace(
                  policy,
                  (_, prefix) =>
                    `alphaReceipt = observeClippedTextSupport({${prefix}partitionStrategy: "adaptive",`,
                );
              const registry = /const receipt = (\w+)\.get\(alphaReceipt\);/g;
              assert.equal([...source.matchAll(registry)].length, 1);
              source = source.replace(
                registry,
                (m) =>
                  m +
                  "\n globalThis.__registry?.(!!receipt,receipt?.channel,receipt?.owner===ownerToken,receipt?.width===width&&receipt?.height===height,receipt?.captures.get(alphaTokens[0])===captures.get(alphaTokens[0]));",
              );
              return { code: source, map: null };
            },
          },
        ],
      });
      await server.listen();
      servers.push(server);
      origins.push(server.resolvedUrls.local[0]);
    }
    browser = await chromium.launch({ headless: true });
  }
  async function close() {
    await browser?.close();
    for (const s of servers) await s.close();
    for (const c of caches) await rm(c, { recursive: true, force: true });
  }
  async function run({
    control = false,
    strategy = "same-pass-batched",
    tokenCount = 162,
    fault = null,
    target = null,
    atByte = null,
    alphaReadCap = null,
    totalVisitCap = null,
    tamperAfterByte = null,
    outerPeakCap = null,
    collectVisitTrace = false,
    scene = null,
  } = {}) {
    assert.equal(typeof collectVisitTrace, "boolean", "collectVisitTrace must be boolean");
    assert.ok(
      scene === null || ["tall18", "gap", "widthStep", "intervening"].includes(scene),
      "scene must be null, tall18, gap, widthStep or intervening",
    );
    assert.ok(
      atByte === null || (Number.isSafeInteger(atByte) && atByte >= 0),
      "atByte must be null or a nonnegative safe integer",
    );
    assert.ok(atByte === null || target === null, "atByte and target are mutually exclusive");
    for (const [name, value] of Object.entries({
      alphaReadCap,
      totalVisitCap,
      tamperAfterByte,
      outerPeakCap,
    }))
      assert.ok(
        value === null || (Number.isSafeInteger(value) && value >= 0),
        `${name} must be null or a nonnegative safe integer`,
      );
    assert.ok(
      Number(fault !== null || atByte !== null || target !== null) +
        [alphaReadCap, totalVisitCap, tamperAfterByte, outerPeakCap].filter(
          (value) => value !== null,
        ).length <=
        1,
      "fault/atByte/target, alphaReadCap, totalVisitCap, tamperAfterByte and outerPeakCap are mutually exclusive",
    );
    const page = await browser.newPage(),
      origin = origins[Number(control)];
    let external = 0;
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== new URL(origin).origin) {
        external++;
        return route.abort();
      }
      if (u.pathname.startsWith("/work/")) return route.abort();
      if (u.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Private row alpha</title>",
        });
      return route.continue();
    });
    try {
      await page.goto(origin);
      const result = await page.evaluate(
        async ({
          fault,
          target,
          atByte,
          alphaReadCap,
          totalVisitCap,
          tamperAfterByte,
          outerPeakCap,
          strategy,
          tokenCount,
          collectVisitTrace,
          scene,
        }) => {
          const W = scene === null ? 128 : 512,
            H = scene === null ? 64 : 192,
            G = Math.ceil(tokenCount / 2),
            proto = CanvasRenderingContext2D.prototype;
          const sceneRects =
            scene === null
              ? null
              : {
                  tall18: [[80, 64, 1, 18]],
                  gap: [
                    [80, 64, 1, 1],
                    [80, 66, 1, 1],
                  ],
                  widthStep: [
                    [80, 64, 1, 1],
                    [80, 65, 2, 1],
                  ],
                  intervening: [
                    [80, 64, 1, 2],
                    [90, 64, 1, 2],
                  ],
                }[scene];
          const paintMethod = scene === null ? "fillText" : "strokeText";
          const fillDescriptor = Object.getOwnPropertyDescriptor(proto, "fillText");
          const read = Object.getOwnPropertyDescriptor(proto, "getImageData"),
            nativePaint = proto[paintMethod],
            create = document.createElement;
          const fresh = () => {
            const c = Reflect.apply(create, document, ["canvas"]);
            c.width = W;
            c.height = H;
            return c.getContext("2d", { willReadFrequently: true });
          };
          const style = (c) => {
            c.font = scene === null ? "8px sans-serif" : "96px monospace";
            c.direction = "ltr";
            c.fillStyle = "#000";
            if (scene !== null) {
              c.lineWidth = 192;
              c.lineJoin = "round";
              c.strokeStyle = "#000";
            }
          };
          const points =
            scene === null
              ? [
                  [8, 16],
                  [48, 32],
                  [98, 56],
                ]
              : [
                  [64, 128],
                  [64, 128],
                  [64, 128],
                ];
          const clip = (c, x, y) => {
            const p = new Path2D();
            if (sceneRects === null) p.rect(x, y - 9, 4, 11);
            else for (const rect of sceneRects) p.rect(...rect);
            c.clip(p);
            return p;
          };
          const oracle = points.map(([x, y]) => {
            const c = fresh();
            style(c);
            const scan = () => {
              const d = Reflect.apply(read.value, c, [0, 0, W, H]).data,
                out = [];
              for (let i = 0; i < W * H; i++) if (d[4 * i + 3] > 0) out.push(i);
              return out;
            };
            Reflect.apply(nativePaint, c, ["M", x, y]);
            const unclip = scan();
            c.clearRect(0, 0, W, H);
            clip(c, x, y);
            Reflect.apply(nativePaint, c, ["M", x, y]);
            const clipped = scan();
            c.canvas.width = c.canvas.height = 0;
            return { unclip, clipped };
          });
          const actual = fresh();
          actual.fillStyle = "#fff";
          actual.fillRect(0, 0, W, H);
          style(actual);
          let active = false,
            alpha = false,
            debt = 0,
            physical = 0,
            visits = 0,
            alphaDebt = 0,
            alphaPhysical = 0,
            alphaAttempts = 0,
            alphaFills = 0,
            stopReads,
            stopPhysical;
          let tracker,
            lease,
            obs,
            receipt,
            alphaReceipt,
            alphaRows,
            alphaStats,
            alphaInput,
            decoded,
            error,
            accepted = false;
          let pendingPeak = null,
            pendingLeaf = null,
            contextCounter = 0;
          const contextIds = new WeakMap();
          const nativeEvents = [],
            readPoints = [],
            visitEvents = [];
          const canvasIds = new WeakMap();
          let canvasCounter = 0,
            triggerCount = 0,
            visitCallbackCount = 0,
            faultPoint = null;
          let tamperedSourceSave = null,
            tamperArmed = null,
            errorNativeEventCount = null;
          let pendingRead = null,
            pendingVisit = null,
            lastVisitState = null,
            phase = "observation",
            resourceErrorSame = null;
          let statsBeforeDispose = null,
            statsAfterDispose = null,
            retry = null;
          const resourceError = new Error("PDF_RASTER_LIMIT");
          const canvasId = (canvas) => {
            if (!canvasIds.has(canvas)) canvasIds.set(canvas, ++canvasCounter);
            return canvasIds.get(canvas);
          };
          // Keep v1 read ordinals separate from canvas/event ordinals.
          const contextId = (context) => {
            if (!contextIds.has(context)) contextIds.set(context, ++contextCounter);
            return contextIds.get(context);
          };
          const primitive = (value) =>
            value === null || ["string", "number", "boolean", "undefined"].includes(typeof value)
              ? value
              : typeof value;
          const nativeEvent = (method, canvas, args, cleanup0Dimension = false) => {
            const event = {
              ordinal: nativeEvents.length,
              phase,
              method,
              canvasId: canvasId(canvas),
              args: args.map(primitive),
              cleanup0Dimension,
            };
            nativeEvents.push(event);
            return event;
          };
          const invoke = (method, receiver, args, original, canvas, cleanup = false) => {
            const event = nativeEvent(method, canvas, args, cleanup);
            try {
              const value = Reflect.apply(original, receiver, args);
              event.returned = true;
              return value;
            } catch (e) {
              event.returned = false;
              event.error = String(e?.message ?? e);
              throw e;
            }
          };
          const paintDescriptors = new Map(
            ["fillRect", "strokeText", "drawImage", "putImageData"].map((method) => [
              method,
              Object.getOwnPropertyDescriptor(proto, method),
            ]),
          );
          const canvasProto = HTMLCanvasElement.prototype;
          const dimensionDescriptors = new Map(
            ["width", "height"].map((dimension) => [
              dimension,
              Object.getOwnPropertyDescriptor(canvasProto, dimension),
            ]),
          );
          for (const [method, descriptor] of paintDescriptors)
            Object.defineProperty(proto, method, {
              ...descriptor,
              value: function (...args) {
                if (method === "strokeText" && active && alpha) alphaFills++;
                return invoke(method, this, args, descriptor.value, this.canvas);
              },
            });
          for (const [dimension, descriptor] of dimensionDescriptors)
            Object.defineProperty(canvasProto, dimension, {
              ...descriptor,
              set: function (value) {
                return invoke(dimension, this, [value], descriptor.set, this, value === 0);
              },
            });
          globalThis.__witnessReadPoint = (context, x, y, w, h, offsetY, rows, clippedOnly) => {
            if (!active || !alpha) {
              pendingRead = null;
              return;
            }
            pendingRead = {
              contextId: contextId(context),
              canvasId: canvasId(context.canvas),
              privateAlpha: alpha,
              clippedOnly,
              leaf: pendingLeaf ? { ...pendingLeaf } : null,
              tile: { x, y, w, h },
              offsetY,
              x,
              y: y + offsetY,
              w,
              h: rows,
              alphaDebt,
              byteStart: alphaDebt,
              visitCallbackCount,
              visitState: lastVisitState ? { ...lastVisitState } : null,
              admission: pendingPeak ? { ...pendingPeak } : null,
              nativeEventCount: nativeEvents.length,
            };
            readPoints.push(pendingRead);
          };
          globalThis.__witnessVisitPoint = (count, L, C) => {
            pendingVisit = { count, L, C };
            lastVisitState = { L, C };
          };
          const matchesTarget = (point) =>
            target !== null &&
            typeof target === "object" &&
            point?.privateAlpha &&
            point.clippedOnly &&
            point.leaf?.clippedOnly &&
            !point.leaf.full &&
            // Height is deliberately absent: a future grouped read keeps this first row.
            ["contextId", "x", "y", "w"].every((key) => point[key] === target[key]) &&
            ["pass", "index"].every((key) => point.leaf[key] === target[key]);
          const matchesByte = (point, n) =>
            atByte !== null &&
            point?.privateAlpha &&
            point.clippedOnly &&
            point.leaf?.clippedOnly &&
            !point.leaf.full &&
            alphaDebt <= atByte &&
            atByte < alphaDebt + n;
          const privateLeafRead = (point) =>
            point?.privateAlpha && point.clippedOnly && point.leaf?.clippedOnly && !point.leaf.full;
          const stopAtFault = () => {
            triggerCount++;
            stopReads = boxes.length;
            stopPhysical = physical;
          };
          const snapshotStats = () => {
            if (!obs) return { status: "unavailable" };
            try {
              return { status: "observed", value: { ...obs.stats() } };
            } catch (e) {
              return { status: "rejected", error: String(e?.message ?? e) };
            }
          };
          globalThis.__witnessLeafEnd = () => {
            pendingLeaf = null;
          };
          globalThis.__witnessLeafPeak = (resident, peak, limit) => {
            pendingPeak = { resident, peak, limit };
          };
          globalThis.__witnessLeafRole = (pass, index, full, clippedOnly) => {
            pendingLeaf = { pass, index, full, clippedOnly };
          };
          const boxes = [],
            surfaces = [],
            registry = [];
          globalThis.__alphaEnter = (input, privateChannel) => {
            if (privateChannel) {
              alpha = true;
              alphaInput = {
                strategy: input.partitionStrategy,
                count: input.paints.length,
                rows: input.readbackRows,
              };
            }
          };
          globalThis.__alphaDone = (r, privateChannel) => {
            if (privateChannel) {
              alphaReceipt = r;
              alphaRows = r.paints.map((p) => ({
                keys: Object.keys(p).sort(),
                id: p.id,
                clipped: [...p.clipped],
              }));
              alphaStats = r.stats;
              alpha = false;
            }
          };
          globalThis.__registry = (...values) => registry.push(values);
          Object.defineProperty(proto, "fillText", {
            ...fillDescriptor,
            value: function (...args) {
              if (active && alpha) alphaFills++;
              return invoke("fillText", this, args, fillDescriptor.value, this.canvas);
            },
          });
          Object.defineProperty(proto, "getImageData", {
            ...read,
            value: function (...args) {
              if (active) {
                const bytes = args[2] * args[3] * 4;
                physical += bytes;
                if (alpha) {
                  alphaPhysical += bytes;
                  if (!contextIds.has(this)) contextIds.set(this, ++contextCounter);
                  boxes.push({
                    contextId: contextIds.get(this),
                    admission: pendingPeak,
                    leaf: pendingLeaf,
                    x: args[0],
                    y: args[1],
                    w: args[2],
                    h: args[3],
                    debt,
                    physical,
                    alphaFills,
                  });
                }
              }
              const nativeReadEventOrdinal = nativeEvents.length;
              const value = invoke("getImageData", this, args, read.value, this.canvas);
              if (
                active &&
                alpha &&
                tamperAfterByte !== null &&
                triggerCount === 0 &&
                tamperArmed === null &&
                privateLeafRead(pendingRead) &&
                pendingRead.contextId === contextId(this) &&
                [pendingRead.x, pendingRead.y, pendingRead.w, pendingRead.h].every(
                  (v, i) => v === args[i],
                ) &&
                pendingRead.alphaByteStart <= tamperAfterByte &&
                tamperAfterByte < pendingRead.alphaByteEnd
              )
                tamperArmed = {
                  ...pendingRead,
                  tamperAfterByte,
                  nativeReadEventOrdinal,
                  nativeReadEventCount: nativeEvents.length,
                  armedVisitCallbackCount: visitCallbackCount,
                };
              return value;
            },
          });
          document.createElement = function (...args) {
            const c = Reflect.apply(create, this, args);
            if (args[0] === "canvas") {
              const event = nativeEvent("createElement", c, ["canvas"]);
              event.returned = true;
              if (active) surfaces.push(c);
            }
            return c;
          };
          try {
            // Native owner methods are pinned at module load: meter before import.
            const P = await import("/lib/trace/record-extract/page-support.ts"),
              N = await import("/lib/trace/record-extract/native-transform-recipe.ts");
            tracker = N.observeNativeTransforms({
              context: actual,
              limits: { nodes: 10000, depth: 1000, bytes: 8 * 2 ** 20, visits: 8000000 },
            });
            lease = P.createPageCapture({ width: W, height: H, nativeTransforms: true });
            active = true;
            obs = P.beginCapturedGroupWitnessObservation({
              context: actual,
              strategy,
              paintIds: Array.from({ length: tokenCount }, (_, i) => i),
              groups: Array.from({ length: G }, (_, i) => ({
                groupId: i,
                paintIds: [2 * i, 2 * i + 1].filter((id) => id < tokenCount),
                witnessPixels: oracle[i % 3].clipped,
              })),
              limits: {
                readBytes: 256 * 2 ** 20,
                peakBytes: outerPeakCap ?? 16 * 2 ** 20,
                visits: 8000000,
              },
              accounting: {
                consumeVisits(n) {
                  visitCallbackCount++;
                  const point = {
                    visitCallbackCount,
                    amount: n,
                    alpha,
                    leaf: pendingLeaf ? { ...pendingLeaf } : null,
                    count: pendingVisit?.count ?? null,
                    L: pendingVisit?.L ?? null,
                    C: pendingVisit?.C ?? null,
                  };
                  if (collectVisitTrace) visitEvents.push(point);
                  pendingVisit = null;
                  if (totalVisitCap !== null && visits + n > totalVisitCap) {
                    stopAtFault();
                    faultPoint = {
                      ...point,
                      kind: "total-visit-cap",
                      totalVisitCap,
                      requestedTotal: visits + n,
                      acceptedVisits: visits,
                      debt,
                      alphaDebt,
                      physical,
                      alphaPhysical,
                      nativeEventCount: nativeEvents.length,
                    };
                    throw resourceError;
                  }
                  if (tamperArmed !== null && triggerCount === 0) {
                    const descriptor = Object.getOwnPropertyDescriptor(lease.context, "save");
                    if (!descriptor || typeof descriptor.value !== "function")
                      throw new Error("TEST_TAMPER_SOURCE_DESCRIPTOR_MISSING");
                    tamperedSourceSave = descriptor;
                    Object.defineProperty(lease.context, "save", {
                      ...descriptor,
                      value: function (...args) {
                        return Reflect.apply(descriptor.value, this, args);
                      },
                    });
                    stopAtFault();
                    faultPoint = {
                      ...tamperArmed,
                      kind: "descriptor-tamper",
                      descriptorTarget: "capture-state-context-save",
                      visitCallbackCount,
                      visit: point,
                      debt,
                      alphaDebt,
                      physical,
                      alphaPhysical,
                      nativeEventCount: nativeEvents.length,
                    };
                  }
                  visits += n;
                },
                consumeReadBytes(n) {
                  if (alpha) {
                    alphaAttempts++;
                    if (pendingRead)
                      Object.assign(pendingRead, {
                        alphaByteStart: alphaDebt,
                        alphaByteEnd: alphaDebt + n,
                        callbackReadBytes: n,
                      });
                    if (alphaReadCap !== null && alphaDebt + n > alphaReadCap) {
                      stopAtFault();
                      faultPoint = {
                        ...pendingRead,
                        kind: "alpha-read-cap",
                        readCap: alphaReadCap,
                        requestedTotal: alphaDebt + n,
                        acceptedDebt: alphaDebt,
                        callbackReadBytes: n,
                        debt,
                        physical,
                        alphaDebt,
                        alphaPhysical,
                        alphaAttempts,
                        boxes: boxes.length,
                        nativeEventCount: nativeEvents.length,
                      };
                      throw resourceError;
                    }
                    if (
                      triggerCount === 0 &&
                      ["throw", "source-dispose", "resource-error"].includes(fault) &&
                      (atByte === null ? matchesTarget(pendingRead) : matchesByte(pendingRead, n))
                    ) {
                      stopAtFault();
                      faultPoint = {
                        ...pendingRead,
                        atByte,
                        callbackReadBytes: n,
                        debt,
                        physical,
                        alphaDebt,
                        alphaPhysical,
                        alphaAttempts,
                        boxes: boxes.length,
                        nativeEventCount: nativeEvents.length,
                      };
                      if (fault === "throw") throw new Error("ROW_ALPHA_FAULT");
                      if (fault === "resource-error") throw resourceError;
                      if (fault === "source-dispose") lease.dispose();
                    }
                    alphaDebt += n;
                  }
                  debt += n;
                },
              },
            });
            active = false;
            let order = 0;
            for (let i = 0; i < G; i++)
              for (let part = 0; part < 2 && 2 * i + part < tokenCount; part++) {
                const [x, y] = points[i % 3];
                actual.save();
                lease.mirrorState("save", [], actual, order++);
                const path = clip(actual, x, y);
                lease.mirrorState("clip", [path], actual, order++);
                const args = ["M", x, y],
                  paint = lease.captureFrom(
                    { id: 2 * i + part, method: paintMethod, args },
                    actual,
                  ).paint;
                Reflect.apply(nativePaint, actual, args);
                obs.append(paint);
                actual.restore();
                lease.mirrorState("restore", [], actual, order++);
              }
            active = true;
            receipt = obs.finish();
            decoded = {
              full: receipt.fullRGBAEqual,
              groups: receipt.groups.map((g) => ({
                id: g.groupId,
                status: g.status,
                different: g.differentWitnessPixels,
                checked: g.checkedWitnessPixels,
                outside: g.outsideWitness,
              })),
            };
            accepted = true;
          } catch (e) {
            error = e.message;
            resourceErrorSame = e === resourceError;
            errorNativeEventCount = nativeEvents.length;
          } finally {
            if (!accepted && obs) {
              phase = "retry";
              const before = nativeEvents.length;
              retry = { attempted: true, accepted: false, error: null };
              try {
                obs.finish();
                retry.accepted = true;
              } catch (e) {
                retry.error = String(e?.message ?? e);
              }
              retry.additionalNativeCount = nativeEvents.length - before;
              retry.additionalProductionNativeCount = nativeEvents
                .slice(before)
                .filter((event) => !event.cleanup0Dimension).length;
            }
            statsBeforeDispose = snapshotStats();
            phase = "cleanup";
            obs?.dispose();
            statsAfterDispose = snapshotStats();
            if (tamperedSourceSave !== null)
              Object.defineProperty(lease.context, "save", tamperedSourceSave);
            lease?.dispose();
            tracker?.dispose();
            actual.canvas.width = actual.canvas.height = 0;
            active = false;
            Object.defineProperty(proto, "getImageData", read);
            Object.defineProperty(proto, "fillText", fillDescriptor);
            document.createElement = create;
            for (const [method, descriptor] of paintDescriptors)
              Object.defineProperty(proto, method, descriptor);
            for (const [dimension, descriptor] of dimensionDescriptors)
              Object.defineProperty(canvasProto, dimension, descriptor);
            delete globalThis.__witnessReadPoint;
            delete globalThis.__witnessVisitPoint;
          }
          let revoked = false;
          if (alphaReceipt)
            try {
              void alphaReceipt.stats;
            } catch {
              revoked = true;
            }
          const base = {
            accepted,
            error,
            decoded,
            oracle,
            alphaInput,
            alphaRows,
            alphaStats,
            registry,
            boxes,
            debt,
            physical,
            visits,
            alphaDebt,
            alphaPhysical,
            stopReads,
            stopPhysical,
            revoked,
            released: surfaces.length > 0 && surfaces.every((c) => c.width === 0 && c.height === 0),
          };
          return {
            base,
            audit: {
              ...(scene === null ? {} : { scene: { name: scene, rects: sceneRects, paintMethod } }),
              triggerCount,
              faultPoint,
              resourceErrorSame,
              visitCallbackCount,
              readPoints,
              visitEvents,
              nativeEvents,
              errorNativeEventCount,
              additionalNativeCountAfterError:
                errorNativeEventCount === null ? null : nativeEvents.length - errorNativeEventCount,
              additionalProductionNativeCountAfterError:
                errorNativeEventCount === null
                  ? null
                  : nativeEvents
                      .slice(errorNativeEventCount)
                      .filter((event) => !event.cleanup0Dimension).length,
              statsBeforeDispose,
              statsAfterDispose,
              retry,
              independentSourceRGBA: "unknown",
              sourceUnchanged: "unknown",
              timelineStarts: "after-native-oracle-and-source-fixture-setup-before-module-import",
            },
          };
        },
        {
          fault,
          target,
          atByte,
          alphaReadCap,
          totalVisitCap,
          tamperAfterByte,
          outerPeakCap,
          strategy,
          tokenCount,
          collectVisitTrace,
          scene,
        },
      );
      assert.equal(external, 0);
      return result;
    } finally {
      await page.close();
    }
  }
  return { start, close, run, browserVersion: () => browser?.version() ?? null };
}
