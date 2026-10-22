// Public synthetic native paints only. Control changes only the private alpha
// strategy to adaptive; production graph is observation-only. No frontier opt-in.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = fileURLToPath(new URL("../../", import.meta.url));
const servers = [],
  caches = [],
  origins = [];
let browser;
before(async () => {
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
            const once = (a, b) => {
              assert.equal(source.split(a).length, 2, a);
              source = source.replace(a, b);
            };
            const call =
              "    return observePageSupportCore(input, visit, track, close, owner, clippedOnly);";
            once(
              call,
              "globalThis.__alphaEnter?.(input,clippedOnly); const observed=observePageSupportCore(input,visit,track,close,owner,clippedOnly); globalThis.__alphaDone?.(observed,clippedOnly); return observed;",
            );
            const policy =
              /alphaReceipt = observeClippedTextSupport\(\{([\s\S]*?)partitionStrategy: "(?:adaptive|bounded-replay)",/g;
            assert.equal([...source.matchAll(policy)].length, 1, "private policy anchor");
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
});
after(async () => {
  await browser?.close();
  for (const s of servers) await s.close();
  for (const c of caches) await rm(c, { recursive: true, force: true });
});
async function run(control = false, fault = "", strategy = "same-pass-batched") {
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
      async ({ fault, strategy }) => {
        const W = 128,
          H = 64,
          G = 81,
          proto = CanvasRenderingContext2D.prototype;
        const read = Object.getOwnPropertyDescriptor(proto, "getImageData"),
          fill = proto.fillText,
          create = document.createElement;
        const fresh = () => {
          const c = Reflect.apply(create, document, ["canvas"]);
          c.width = W;
          c.height = H;
          return c.getContext("2d", { willReadFrequently: true });
        };
        const style = (c) => {
          c.font = "8px sans-serif";
          c.direction = "ltr";
          c.fillStyle = "#000";
        };
        const points = [
          [8, 16],
          [48, 32],
          [98, 56],
        ];
        const clip = (c, x, y) => {
          const p = new Path2D();
          p.rect(x, y - 9, 4, 11);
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
          Reflect.apply(fill, c, ["M", x, y]);
          const unclip = scan();
          c.clearRect(0, 0, W, H);
          clip(c, x, y);
          Reflect.apply(fill, c, ["M", x, y]);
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
        Object.defineProperty(proto, "getImageData", {
          ...read,
          value: function (...args) {
            if (active) {
              const bytes = args[2] * args[3] * 4;
              physical += bytes;
              if (alpha) {
                alphaPhysical += bytes;
                boxes.push({ x: args[0], y: args[1], w: args[2], h: args[3], debt, physical });
              }
            }
            return Reflect.apply(read.value, this, args);
          },
        });
        document.createElement = function (...args) {
          const c = Reflect.apply(create, this, args);
          if (active && args[0] === "canvas") surfaces.push(c);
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
            paintIds: Array.from({ length: G * 2 }, (_, i) => i),
            groups: Array.from({ length: G }, (_, i) => ({
              groupId: i,
              paintIds: [2 * i, 2 * i + 1],
              witnessPixels: oracle[i % 3].clipped,
            })),
            limits: { readBytes: 256 * 2 ** 20, peakBytes: 16 * 2 ** 20, visits: 8000000 },
            accounting: {
              consumeVisits(n) {
                visits += n;
              },
              consumeReadBytes(n) {
                if (alpha) {
                  alphaAttempts++;
                  if (alphaAttempts === 2 && fault) {
                    stopReads = boxes.length;
                    stopPhysical = physical;
                    if (fault === "throw") throw Error("ROW_ALPHA_FAULT");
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
            for (let part = 0; part < 2; part++) {
              const [x, y] = points[i % 3];
              actual.save();
              lease.mirrorState("save", [], actual, order++);
              const path = clip(actual, x, y);
              lease.mirrorState("clip", [path], actual, order++);
              const args = ["M", x, y],
                paint = lease.captureFrom(
                  { id: 2 * i + part, method: "fillText", args },
                  actual,
                ).paint;
              Reflect.apply(fill, actual, args);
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
        } finally {
          obs?.dispose();
          lease?.dispose();
          tracker?.dispose();
          actual.canvas.width = actual.canvas.height = 0;
          active = false;
          Object.defineProperty(proto, "getImageData", read);
          document.createElement = create;
        }
        let revoked = false;
        if (alphaReceipt)
          try {
            void alphaReceipt.stats;
          } catch {
            revoked = true;
          }
        return {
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
      },
      { fault, strategy },
    );
    assert.equal(external, 0);
    return result;
  } finally {
    await page.close();
  }
}
function positive(r) {
  assert.equal(r.accepted, true, r.error);
  assert.equal(r.decoded.full, true);
  assert.ok(
    r.oracle.every((p) => p.clipped.length > 0 && p.clipped.length < p.unclip.length),
    "native clipped loss premise",
  );
  assert.equal(r.debt, r.physical);
  assert.ok(r.visits > 0);
  assert.equal(r.released, true);
}
test("private clipped row alpha reduces physical reads against explicit adaptive control without changing witness", async () => {
  const independent = await run(false, "", "independent"),
    control = await run(true),
    r = await run();
  for (const v of [independent, control, r]) positive(v);
  assert.deepEqual(r.decoded, independent.decoded);
  assert.deepEqual(r.decoded, control.decoded);
  assert.equal(r.alphaInput.count, 162);
  assert.deepEqual(r.registry, [[true, "clipped-nonzero", true, true, true]]);
  assert.equal(r.alphaRows.length, 162);
  for (const row of r.alphaRows) {
    assert.deepEqual(row.keys, ["clipped", "id"]);
    assert.deepEqual(row.clipped, r.oracle[Math.floor(row.id / 2) % 3].clipped);
  }
  assert.equal(r.alphaStats.readBytes, r.alphaPhysical);
  assert.equal(r.alphaDebt, r.alphaPhysical);
  assert.ok(r.boxes.every((b) => b.debt >= b.physical));
  assert.equal(r.revoked, true);
  assert.ok(
    r.alphaPhysical < control.alphaPhysical,
    "ROW_ALPHA_RED: actual private alpha bytes must decrease, not merely its strategy label",
  );
  assert.ok(
    r.boxes.some((b) => b.h === 1 && b.w < 128),
    "actual row mask reads reached",
  );
});
for (const fault of ["throw", "source-dispose"])
  test(`private row alpha late ${fault} refuses without partial receipt and cleans scratch`, async () => {
    const r = await run(false, fault);
    assert.equal(r.accepted, false);
    assert.equal(r.decoded, undefined);
    assert.ok(r.stopReads > 0, "real alpha native read precedes fault");
    assert.equal(r.boxes.length, r.stopReads);
    assert.equal(r.physical, r.stopPhysical);
    assert.ok(r.debt >= r.physical);
    assert.equal(r.released, true);
  });
