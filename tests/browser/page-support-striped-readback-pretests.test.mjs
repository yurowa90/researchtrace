// Public synthetic native fixtures. No student documents or external requests.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";
const root = process.cwd();
let browser, server, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(root, "work/support-stripes-"));
  server = await createServer({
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
async function run(options = {}) {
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
        body: "<!doctype html><title>Native readback stripes</title>",
      });
    if (u.pathname.startsWith("/work/")) return route.abort();
    return route.continue();
  });
  try {
    await page.goto(origin);
    const result = await page.evaluate(async (o) => {
      const P = await import("/lib/trace/record-extract/page-support.ts"),
        W = 37,
        H = 49,
        D = W * H * 4;
      const proto = CanvasRenderingContext2D.prototype,
        desc = Object.getOwnPropertyDescriptor(proto, "getImageData"),
        create = document.createElement;
      let active = false,
        reads = [],
        debt = 0,
        visits = 0,
        attempt = 0,
        getters = 0,
        receipt,
        observationInput,
        lease,
        reentered = false,
        mutated = false,
        visitFault = false;
      const created = [];
      document.createElement = function (...args) {
        const c = Reflect.apply(create, this, args);
        if (args[0] === "canvas") created.push(c);
        return c;
      };
      Object.defineProperty(proto, "getImageData", {
        ...desc,
        value: function (...args) {
          const data = Reflect.apply(desc.value, this, args);
          if (active)
            reads.push({
              x: args[0],
              y: args[1],
              w: args[2],
              h: args[3],
              canvas: [this.canvas.width, this.canvas.height],
              debt,
              visits,
              bytes: args[2] * args[3] * 4,
            });
          return data;
        },
      });
      const expected = [];
      let accepted = false,
        error,
        stats,
        values;
      try {
        lease = P.createPageCapture({ width: W, height: H });
        const c = lease.context;
        const fresh = () => {
          const c = document.createElement("canvas");
          c.width = W;
          c.height = H;
          return c.getContext("2d");
        };
        const capture = (id, draw, configure = () => {}, erased = false) => {
          c.save();
          configure(c);
          const raw = draw(c, true);
          const token = lease.capture({ id, ...raw });
          c.restore();
          const unclipped = fresh(),
            clipped = fresh();
          if (erased) {
            unclipped.fillRect(0, 0, W, H);
            clipped.fillRect(0, 0, W, H);
          }
          configure(clipped);
          draw(unclipped, false);
          draw(clipped, false);
          const mask = (cx, predicate) => {
            const data = Reflect.apply(desc.value, cx, [0, 0, W, H]).data;
            return Array.from({ length: W * H }, (_, i) => i).filter((i) =>
              predicate(data[i * 4 + 3]),
            );
          };
          const support = mask(unclipped, (a) => (erased ? a < 255 : a > 0)),
            clip = mask(clipped, (a) => (erased ? a < 255 : a > 0));
          expected.push({
            id,
            support,
            clipped: clip,
            opaqueOverwritePixels: erased ? [] : mask(clipped, (a) => a === 255),
            fullyClearedPixels: erased ? mask(clipped, (a) => a === 0) : [],
            clipLoss: support.filter((p) => !clip.includes(p)).length,
            pageBoundaryContact: support.some(
              (p) => p < W || p >= W * (H - 1) || p % W === 0 || p % W === W - 1,
            ),
          });
          unclipped.canvas.width = clipped.canvas.width = 0;
          return token;
        };
        let paints;
        if (o.fixture === "empty")
          paints = [
            capture(0, (cx, only) => {
              const p = new Path2D();
              if (!only) cx.fill(p);
              return { method: "fill", args: [p] };
            }),
          ];
        else if (o.fixture === "clear")
          paints = [
            capture(
              0,
              (cx, only) => {
                if (!only) cx.fillRect(0.25, 14.5, 30.5, 20);
                return { method: "fillRect", args: [0.25, 14.5, 30.5, 20] };
              },
              (cx) => {
                const path = new Path2D();
                path.rect(2.5, 0, 20, 49);
                cx.clip(path);
              },
            ),
            capture(
              1,
              (cx, only) => {
                if (!only) cx.clearRect(1.5, 15.25, 30, 17);
                return { method: "clearRect", args: [1.5, 15.25, 30, 17] };
              },
              () => {},
              true,
            ),
          ];
        else
          paints = [
            capture(0, (cx, only) => {
              const p = new Path2D();
              p.rect(0, 0, 2, 2);
              p.rect(2.25, 14.5, 5.5, 3);
              p.rect(29.25, 31.5, 5, 3);
              p.rect(35, 48, 2, 1);
              if (!only) cx.fill(p);
              return { method: "fill", args: [p] };
            }),
            capture(1, (cx, only) => {
              if (!only) cx.fillRect(12.25, 15.5, 2.5, 17);
              return { method: "fillRect", args: [12.25, 15.5, 2.5, 17] };
            }),
          ];
        observationInput = {
          width: W,
          height: H,
          paints,
          mode: o.mode ?? "reference",
          limits: { readBytes: o.readLimit ?? 2 ** 24, peakBytes: o.peak ?? 2 ** 24 },
          accounting: {
            consumeVisits(n) {
              if (attempt === o.visitFaultRead) {
                visitFault = true;
                throw Error("PDF_RASTER_LIMIT");
              }
              visits += n;
              if (o.mutateRows && !mutated) {
                mutated = true;
                observationInput.readbackRows = 1;
              }
            },
            consumeReadBytes(n) {
              attempt++;
              if (attempt === o.faultAt) {
                if (o.fault === "dispose") lease.dispose();
                else if (o.fault === "reenter") {
                  try {
                    P.observePageSupport(observationInput);
                  } catch {
                    reentered = true;
                  }
                } else throw Error("PDF_RASTER_LIMIT");
              }
              debt += n;
            },
          },
        };
        if ("rows" in o) observationInput.readbackRows = o.rows;
        if (o.descriptor === "accessor")
          Object.defineProperty(observationInput, "readbackRows", {
            get() {
              getters++;
              throw Error("GETTER");
            },
          });
        if (o.descriptor === "inherited") {
          delete observationInput.readbackRows;
          Object.setPrototypeOf(observationInput, { readbackRows: 16 });
        }
        active = true;
        receipt = P.observePageSupport(observationInput);
        stats = receipt.stats;
        values = receipt.paints.map((p) => ({
          id: p.id,
          support: [...p.support],
          clipped: [...p.clipped],
          opaqueOverwritePixels: [...p.opaqueOverwritePixels],
          fullyClearedPixels: [...p.fullyClearedPixels],
          clipLoss: p.clipLoss,
          pageBoundaryContact: p.pageBoundaryContact,
        }));
        accepted = true;
      } catch (e) {
        error = e.message;
      } finally {
        active = false;
        receipt?.dispose();
        lease?.dispose();
        Object.defineProperty(proto, "getImageData", desc);
        document.createElement = create;
      }
      return {
        accepted,
        error,
        values,
        expected,
        stats,
        reads,
        debt,
        visits,
        attempt,
        getters,
        reentered,
        mutated,
        visitFault,
        released: created.every((c) => c.width === 0 || c.height === 0),
        D,
        W,
        H,
      };
    }, options);
    assert.equal(external, 0);
    return result;
  } finally {
    await page.close();
  }
}
for (const mode of ["reference", "partition"])
  for (const fixture of ["sparse", "clear"])
    test(`striped ${mode} ${fixture} keeps exact independent native support and all sidebands`, async () => {
      const legacy = await run({ mode, fixture }),
        r = await run({ mode, fixture, rows: 16 });
      assert.equal(legacy.accepted, true, legacy.error);
      assert.equal(r.accepted, true, r.error);
      assert.deepEqual(r.values, r.expected);
      assert.deepEqual(r.values, legacy.values);
      assert.equal(r.stats.readBytes, legacy.stats.readBytes);
      assert.equal(r.debt, r.stats.readBytes);
      let consumed = 0;
      for (const read of r.reads) {
        consumed += read.bytes;
        assert.equal(
          read.debt,
          consumed,
          "each native read has exactly prepaid its cumulative bytes",
        );
      }
      const expectedReads = legacy.reads.flatMap((read) => {
        const chunks = [];
        for (let y = 0; y < read.h; y += 16)
          chunks.push([read.x, read.y + y, read.w, Math.min(16, read.h - y)]);
        return chunks;
      });
      assert.deepEqual(
        r.reads.map((read) => [read.x, read.y, read.w, read.h]),
        expectedReads,
        "every original tile is read once with no gaps or overlaps",
      );
      assert.ok(r.reads.every((x) => x.h <= 16 && x.canvas[0] === r.W && x.canvas[1] === r.H));
      assert.ok(r.reads.length > legacy.reads.length);
      assert.ok(r.visits > legacy.visits);
      assert.equal(r.released, true);
    });
test("striped readback has a genuine lower temporary peak without shrinking full-D surfaces", async () => {
  const legacy = await run({ fixture: "empty" }),
    r = await run({ fixture: "empty", rows: 16 });
  assert.equal(r.accepted, true, r.error);
  assert.ok(r.stats.peakBytes < legacy.stats.peakBytes);
  const exact = await run({ fixture: "empty", rows: 16, peak: r.stats.peakBytes }),
    short = await run({ fixture: "empty", rows: 16, peak: r.stats.peakBytes - 1 }),
    old = await run({ fixture: "empty", peak: r.stats.peakBytes });
  assert.equal(exact.accepted, true, exact.error);
  assert.equal(short.accepted, false);
  assert.equal(short.error, "PDF_RASTER_LIMIT");
  assert.equal(short.reads.length, 0);
  assert.equal(old.accepted, false);
  assert.equal(old.error, "PDF_RASTER_LIMIT");
  assert.equal(old.reads.length, 0);
  assert.equal(exact.reads.length, 2 * Math.ceil(r.H / 16));
  assert.deepEqual(
    exact.reads.slice(0, 4).map((x) => [x.x, x.y, x.w, x.h]),
    [
      [0, 0, 37, 16],
      [0, 16, 37, 16],
      [0, 32, 37, 16],
      [0, 48, 37, 1],
    ],
  );
  assert.ok(exact.reads.every((x) => x.canvas[0] === 37 && x.canvas[1] === 49));
  for (const x of [exact, short, old]) assert.equal(x.released, true);
});
for (const fault of ["throw", "dispose", "reenter"])
  test(`striped second read ${fault} preempts native read and cleans surfaces`, async () => {
    const r = await run({ fixture: "empty", rows: 16, faultAt: 2, fault });
    assert.equal(r.accepted, false);
    assert.equal(r.attempt, 2);
    assert.equal(r.reads.length, 1);
    assert.equal(r.reads[0].debt, r.reads[0].bytes);
    assert.equal(r.released, true);
    assert.equal(r.error, fault === "throw" ? "PDF_RASTER_LIMIT" : "PDF_PIXEL_INK_NOT_VERIFIED");
    if (fault === "reenter") assert.equal(r.reentered, true);
  });
for (const descriptor of ["accessor", "inherited"])
  test(`striped ${descriptor} option refuses without getter or native read`, async () => {
    const r = await run({ rows: 16, descriptor });
    assert.equal(r.accepted, false);
    assert.equal(r.getters, 0);
    assert.equal(r.visits, 0);
    assert.equal(r.reads.length, 0);
    assert.equal(r.released, true);
  });
for (const rows of [0, -1, 1.5, 50, NaN, Infinity, null, "16"])
  test(`striped invalid row count ${String(rows)} refuses before native read`, async () => {
    const r = await run({ rows });
    assert.equal(r.accepted, false);
    assert.equal(r.visits, 0);
    assert.equal(r.reads.length, 0);
    assert.equal(r.released, true);
  });

test("striped total read budget exact and one short preserve admitted bytes without partial result", async () => {
  const control = await run({ fixture: "empty", rows: 16 });
  const exact = await run({ fixture: "empty", rows: 16, readLimit: 2 * control.D });
  const short = await run({ fixture: "empty", rows: 16, readLimit: 2 * control.D - 1 });
  assert.equal(exact.accepted, true, exact.error);
  assert.equal(exact.debt, 2 * control.D);
  assert.equal(short.accepted, false);
  assert.equal(short.error, "PDF_RASTER_LIMIT");
  assert.equal(short.reads.length, 4);
  assert.equal(short.debt, control.D);
  assert.equal(short.released, true);
});
test("striped last first-pass read callback failure retains earlier exact charges only", async () => {
  const r = await run({ fixture: "empty", rows: 16, faultAt: 4, fault: "throw" });
  assert.equal(r.accepted, false);
  assert.equal(r.attempt, 4);
  assert.equal(r.reads.length, 3);
  assert.equal(r.debt, 37 * 48 * 4);
  assert.equal(r.released, true);
});

for (const visitFaultRead of [1, 2])
  test(`striped read ${visitFaultRead} rejects visit debit before its native call`, async () => {
    const r = await run({ fixture: "empty", rows: 16, visitFaultRead });
    assert.equal(r.accepted, false);
    assert.equal(r.error, "PDF_RASTER_LIMIT");
    assert.equal(r.visitFault, true);
    assert.equal(r.attempt, visitFaultRead);
    assert.equal(r.reads.length, visitFaultRead - 1);
    assert.equal(r.released, true);
    assert.ok(r.reads.every((x) => x.h <= 16));
  });
test("striped row option is fixed before the first external accounting callback", async () => {
  const r = await run({ fixture: "empty", rows: 16, mutateRows: true });
  assert.equal(r.accepted, true, r.error);
  assert.equal(r.mutated, true);
  assert.deepEqual(
    r.reads.slice(0, 4).map((x) => x.h),
    [16, 16, 16, 1],
  );
  assert.equal(r.reads.length, 8);
});
