// Astra independent proposal; public synthetic fixtures only.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const ERROR = "PDF_PIXEL_INK_NOT_VERIFIED";
let server, browser, cache, r;
let external = 0;

async function contractBody() {
  const proto = CanvasRenderingContext2D.prototype;
  const names = [
    "getImageData",
    "fill",
    "stroke",
    "fillRect",
    "strokeRect",
    "fillText",
    "strokeText",
    "clearRect",
    "clip",
    "save",
    "restore",
  ];
  const descriptors = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(proto, name)]),
  );
  const intrinsicRead = descriptors.get("getImageData").value;
  const nativeGetContext = HTMLCanvasElement.prototype.getContext;
  let reads = 0,
    surfaces = 0,
    calls = [],
    recordCalls = false;
  HTMLCanvasElement.prototype.getContext = function (...args) {
    surfaces++;
    return Reflect.apply(nativeGetContext, this, args);
  };
  for (const name of names) {
    const original = descriptors.get(name);
    Object.defineProperty(proto, name, {
      ...original,
      value: function (...args) {
        if (recordCalls) calls.push({ name, receiver: this, args });
        const value = Reflect.apply(original.value, this, args);
        if (name === "getImageData") reads += value.width * value.height * 4;
        return value;
      },
    });
  }
  const failure = (fn) => {
    try {
      const result = fn();
      result?.dispose?.();
      return null;
    } catch (error) {
      return String(error?.message);
    }
  };
  const out = {};
  try {
    const P = await import("/lib/trace/record-extract/page-support.ts");
    const limits = { readBytes: 128 * 2 ** 20, peakBytes: 32 * 2 ** 20 };
    const open = (width = 96, height = 80) => P.createPageCapture({ width, height });
    const observe = (width, height, paints, mode = "reference", customLimits = limits) =>
      P.observePageSupport({ width, height, paints, mode, limits: customLimits });
    const rows = (result) =>
      result.paints.map((p) => ({
        id: p.id,
        support: [...p.support],
        clipped: [...p.clipped],
        clipLoss: p.clipLoss,
        pageBoundaryContact: p.pageBoundaryContact,
      }));
    {
      const width = 512,
        height = 384,
        lease = open(width, height);
      let reference, partition;
      try {
        const paints = [];
        for (let i = 0; i < 48; i++) {
          const x = 16 + (i % 8) * 60,
            y = 16 + Math.floor(i / 8) * 60;
          const path = new Path2D();
          path.rect(x + 0.25, y + 0.125, 4.5, 5.5);
          path.rect(
            16 + ((i + 17) % 8) * 60 + 0.375,
            16 + Math.floor(((i + 17) % 48) / 8) * 60 + 0.25,
            2.5,
            3.5,
          );
          paints.push(lease.capture({ id: i + 1, method: "fill", args: [path] }));
        }
        reads = 0;
        reference = observe(width, height, paints);
        const referenceNativeBytes = reads,
          expected = rows(reference),
          referenceStatsBytes = reference.stats.readBytes;
        reference.dispose();
        reference = null;
        reads = 0;
        surfaces = 0;
        partition = observe(width, height, paints, "partition");
        out.sparse = {
          actual: rows(partition),
          expected,
          referenceNativeBytes,
          partitionNativeBytes: reads,
          referenceStatsBytes,
          partitionStatsBytes: partition.stats.readBytes,
          partitionSurfaces: surfaces,
          paintCount: paints.length,
          outside: partition.domain.outside,
        };
      } finally {
        reference?.dispose();
        partition?.dispose();
        lease.dispose();
      }
    }
    {
      const lease = open();
      try {
        const path = new Path2D();
        path.rect(3, 4, 7, 8);
        calls = [];
        recordCalls = true;
        const paint = lease.capture({ id: 1, method: "fill", args: [path] });
        recordCalls = false;
        const d = intrinsicRead.call(lease.context, 0, 0, 96, 80).data;
        out.capture = {
          paintCalls: calls.filter(
            (call) => !["getImageData", "clip", "save", "restore"].includes(call.name),
          ).length,
          empty: d.every((v) => v === 0),
          gotSnapshot: paint !== null && typeof paint === "object",
        };
      } finally {
        recordCalls = false;
        lease.dispose();
      }
    }
    {
      const lease = open();
      try {
        const paint = lease.capture({ id: 1, method: "fillRect", args: [2, 3, 4, 5] });
        const good = observe(96, 80, [paint]);
        out.brandPositive = good.paints.length === 1 && good.paints[0].support.length > 0;
        good.dispose();
        out.forgery = [
          null,
          {},
          { ...paint },
          Object.create(paint),
          { id: 1, method: "fillRect", args: [2, 3, 4, 5] },
        ].map((fake) => failure(() => observe(96, 80, [fake])));
        out.mismatchedDomain = failure(() => observe(97, 80, [paint]));
        out.duplicateId = failure(() => observe(96, 80, [paint, paint]));
        lease.dispose();
        out.afterDispose = {
          capture: failure(() => lease.capture({ id: 2, method: "fillRect", args: [2, 3, 4, 5] })),
          observe: failure(() => observe(96, 80, [paint])),
          again: failure(() => lease.dispose()),
        };
      } finally {
        lease.dispose();
      }
    }
    out.dimensions = [
      [0, 80],
      [-1, 80],
      [1.5, 80],
      [NaN, 80],
      [Infinity, 80],
      [96, 0],
      [96, -1],
      [96, 1.5],
      ["96", 80],
      [Number.MAX_SAFE_INTEGER, 80],
    ].map(([width, height]) => failure(() => P.createPageCapture({ width, height })));
    {
      const lease = open();
      try {
        const paint = lease.capture({ id: 1, method: "fillRect", args: [2, 3, 4, 5] });
        out.limits = [
          null,
          1,
          { ...limits, readBytes: -1 },
          { ...limits, readBytes: 1.5 },
          { ...limits, readBytes: NaN },
          { ...limits, readBytes: Infinity },
          { ...limits, peakBytes: -1 },
          { ...limits, peakBytes: 1.5 },
          { ...limits, peakBytes: Infinity },
          { ...limits, unusedLimit: 1 },
        ].map((bad) => failure(() => observe(96, 80, [paint], "reference", bad)));
      } finally {
        lease.dispose();
      }
    }
    {
      const lease = open();
      try {
        const c = lease.context,
          path = new Path2D();
        path.rect(0, 0, 20, 20);
        calls = [];
        recordCalls = true;
        const a = c.save(),
          b = c.clip(path, "evenodd"),
          d = c.restore();
        recordCalls = false;
        out.nativeSuccess = {
          returnedUndefined: [a, b, d].every((v) => v === undefined),
          names: calls.map((v) => v.name),
          sameThis: calls.every((v) => v.receiver === c),
          clipPath: calls[1]?.args[0] === path,
          clipRule: calls[1]?.args[1] === "evenodd",
          argCounts: calls.map((v) => v.args.length),
        };
      } finally {
        recordCalls = false;
        lease.dispose();
      }
    }
    {
      const lease = open();
      try {
        const c = lease.context,
          path = new Path2D(),
          sentinel = { synthetic: "native-clip-conversion" },
          rule = {
            toString() {
              throw sentinel;
            },
          };
        let caught;
        calls = [];
        recordCalls = true;
        try {
          c.clip(path, rule);
        } catch (error) {
          caught = error;
        }
        recordCalls = false;
        out.nativeThrow = {
          sameError: caught === sentinel,
          names: calls.map((v) => v.name),
          sameThis: calls[0]?.receiver === c,
          samePath: calls[0]?.args[0] === path,
          sameRule: calls[0]?.args[1] === rule,
        };
      } finally {
        recordCalls = false;
        lease.dispose();
      }
    }
    out.resetInvalidation = ["reset", "same-width"].map((kind) => {
      const lease = open();
      try {
        const c = lease.context,
          clip = new Path2D();
        clip.rect(0, 0, 8, 8);
        c.clip(clip);
        if (kind === "reset") c.reset();
        else c.canvas.width = c.canvas.width;
        return failure(() => lease.capture({ id: 1, method: "fillRect", args: [20, 20, 5, 5] }));
      } finally {
        lease.dispose();
      }
    });
    {
      const lease = open();
      try {
        lease.context.clip = CanvasRenderingContext2D.prototype.clip;
        out.replacedWrapper = failure(() =>
          lease.capture({ id: 1, method: "fillRect", args: [20, 20, 5, 5] }),
        );
      } finally {
        lease.dispose();
      }
    }
    {
      const lease = open();
      let evidence;
      try {
        const c = lease.context;
        c.canvas.dir = "rtl";
        document.body.append(c.canvas);
        c.direction = "inherit";
        c.font = "20px sans-serif";
        c.textAlign = "start";
        c.textBaseline = "alphabetic";
        out.nativeResolvedDirection = c.direction;
        out.inheritedDirection = failure(() =>
          lease.capture({ id: 0, method: "fillText", args: ["X", 60, 40] }),
        );
        // Pinned adapters resolve direction explicitly before capture; do not store a live inheritance.
        c.direction = "rtl";
        const paint = lease.capture({ id: 1, method: "fillText", args: ["X", 60, 40] });
        c.fillText("X", 60, 40);
        const bytes = intrinsicRead.call(c, 0, 0, 96, 80).data,
          expected = [];
        for (let i = 0; i < 96 * 80; i++) if (bytes[4 * i + 3] > 0) expected.push(i);
        evidence = observe(96, 80, [paint]);
        out.direction = {
          expected,
          actual: [...evidence.paints[0].support],
          nonempty: expected.length > 0,
        };
      } finally {
        evidence?.dispose();
        lease.context.canvas.remove();
        lease.dispose();
      }
    }
    {
      const lease = open();
      try {
        const c = lease.context;
        c.filter = "url(#synthetic-external-filter)";
        out.externalFilter = {
          nativeAccepts: c.filter !== "none",
          rejected: failure(() => lease.capture({ id: 1, method: "fillRect", args: [2, 3, 4, 5] })),
        };
      } finally {
        lease.dispose();
      }
    }
    {
      // Preserve original commands: fractional rotation cannot be round-tripped
      // through a numeric CTM. Both captured paths consume a live native recipe.
      const N = await import("/lib/trace/record-extract/native-transform-recipe.ts");
      const actualCanvas = document.createElement("canvas");
      actualCanvas.width = 96;
      actualCanvas.height = 80;
      const c = actualCanvas.getContext("2d", { willReadFrequently: true });
      let tracker, lease;
      try {
        tracker = N.observeNativeTransforms({
          context: c,
          limits: { nodes: 10000, depth: 1000, bytes: 8 * 2 ** 20, visits: 8_000_000 },
        });
        lease = P.createPageCapture({ width: 96, height: 80, nativeTransforms: true });
        let reference,
          partition,
          order = 0;
        const paints = [],
          direct = [];
        const oracle = (configure, method, args) => {
          const row = {};
          for (const clipped of [false, true]) {
            const canvas = document.createElement("canvas");
            canvas.width = 96;
            canvas.height = 80;
            try {
              const context = canvas.getContext("2d", { willReadFrequently: true });
              if (method === "clearRect") context.fillRect(0, 0, 96, 80);
              configure(context, clipped);
              Reflect.apply(descriptors.get(method).value, context, args);
              const bytes = Reflect.apply(intrinsicRead, context, [0, 0, 96, 80]).data;
              row[clipped ? "clipped" : "support"] = Array.from(
                { length: 96 * 80 },
                (_, i) => i,
              ).filter((i) =>
                method === "clearRect" ? bytes[i * 4 + 3] < 255 : bytes[i * 4 + 3] > 0,
              );
            } finally {
              canvas.width = canvas.height = 0;
            }
          }
          return row;
        };
        try {
          for (let i = 0; i < 32; i++) {
            const clip = new Path2D();
            clip.rect(-2, -2, 20, 18);
            const configure = (target, clipped) => {
              target.translate(((i * 7) % 60) + 0.125, ((i * 11) % 45) + 0.25);
              target.rotate((i % 4) * 0.07);
              target.fillStyle = i % 2 ? "rgba(35, 95, 160, 0.3)" : "#111111";
              target.strokeStyle = "#224466";
              target.globalAlpha = i % 3 ? 1 : 0.5;
              target.direction = "ltr";
              target.font = "13px sans-serif";
              target.lineWidth = 0.75;
              target.setLineDash(i % 2 ? [2, 1] : []);
              if (clipped && i % 4 === 0) target.clip(clip);
            };
            c.save();
            lease.mirrorState("save", [], c, order++);
            configure(c, false);
            if (i % 4 === 0) {
              c.clip(clip);
              lease.mirrorState("clip", [clip], c, order++);
            }
            let method, args;
            if (i % 3 === 0) {
              method = "fillText";
              args = ["Mx", 0.25, 11.125];
            } else {
              const path = new Path2D();
              path.rect(0.25, 0.125, 6.5, 5.5);
              path.moveTo(10, 12);
              path.lineTo(15, 3);
              method = i % 3 === 1 ? "fill" : "stroke";
              args = [path];
            }
            paints.push(lease.captureFrom({ id: 1000 + i, method, args }, c).paint);
            direct.push(oracle(configure, method, args));
            c.restore();
            lease.mirrorState("restore", [], c, order++);
          }
          for (let i = 0; i < 8; i++) {
            const configure = (target) => {
              target.globalCompositeOperation = ["copy", "destination-out", "xor", "source-over"][
                i % 4
              ];
            };
            const method = i % 2 ? "clearRect" : "fillRect",
              args = [2.25 + i, 3.125 + i, 6.5, 7.5];
            c.save();
            lease.mirrorState("save", [], c, order++);
            configure(c);
            paints.push(lease.captureFrom({ id: 2000 + i, method, args }, c).paint);
            direct.push(oracle(configure, method, args));
            c.restore();
            lease.mirrorState("restore", [], c, order++);
          }
          reference = observe(96, 80, paints);
          partition = observe(96, 80, paints, "partition");
          out.matrix = {
            count: paints.length,
            expected: rows(reference),
            actual: rows(partition),
            direct,
          };
        } finally {
          reference?.dispose();
          partition?.dispose();
        }
      } finally {
        try {
          lease?.dispose();
        } finally {
          try {
            tracker?.dispose();
          } finally {
            actualCanvas.width = actualCanvas.height = 0;
          }
        }
      }
    }
    return out;
  } finally {
    recordCalls = false;
    for (const [name, descriptor] of descriptors) Object.defineProperty(proto, name, descriptor);
    HTMLCanvasElement.prototype.getContext = nativeGetContext;
  }
}

before(async () => {
  cache = await mkdtemp(resolve(root, "work/page-support-contract-cache-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "silent",
  });
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external++;
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Page support contract</title>",
      });
    return route.continue();
  });
  await page.goto(origin);
  r = await page.evaluate(contractBody);
  await mkdir(resolve(root, "work/p8-review"), { recursive: true });
  await writeFile(
    resolve(root, "work/p8-review/page-support-contract-receipt.json"),
    JSON.stringify({
      fixture: "public-synthetic-sparse-48",
      referenceNativeBytes: r.sparse.referenceNativeBytes,
      partitionNativeBytes: r.sparse.partitionNativeBytes,
      referenceStatsBytes: r.sparse.referenceStatsBytes,
      partitionStatsBytes: r.sparse.partitionStatsBytes,
    }),
  );
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});
test("sparse partition matches reference and reduces actual native reads", () => {
  const s = r.sparse;
  assert.deepEqual(s.actual, s.expected);
  assert.equal(s.outside, "unknown");
  assert.ok(s.referenceNativeBytes > 0 && s.partitionNativeBytes > 0);
  assert.equal(s.referenceStatsBytes, s.referenceNativeBytes);
  assert.equal(s.partitionStatsBytes, s.partitionNativeBytes);
  assert.ok(
    s.partitionNativeBytes <= s.referenceNativeBytes / 2,
    JSON.stringify({ reference: s.referenceNativeBytes, partition: s.partitionNativeBytes }),
  );
});
test("additive partition bounds full-page surface churn", () => {
  assert.ok(
    r.sparse.partitionSurfaces <= 4 * r.sparse.paintCount,
    JSON.stringify({ surfaces: r.sparse.partitionSurfaces, paints: r.sparse.paintCount }),
  );
});
test("capture does not execute native paint", () =>
  assert.deepEqual(r.capture, { paintCalls: 0, empty: true, gotSnapshot: true }));
test("genuine private snapshot succeeds and forged snapshots fail", () => {
  assert.equal(r.brandPositive, true);
  assert.equal(r.forgery.length, 5);
  for (const value of r.forgery) assert.equal(value, ERROR);
});
test("snapshot domain and paint identity are enforced", () => {
  assert.equal(r.mismatchedDomain, ERROR);
  assert.equal(r.duplicateId, ERROR);
});
test("capture disposal revokes snapshots and is idempotent", () =>
  assert.deepEqual(r.afterDispose, { capture: ERROR, observe: ERROR, again: null }));
test("invalid dimensions are rejected", () => {
  assert.equal(r.dimensions.length, 10);
  for (const value of r.dimensions) assert.equal(value, ERROR);
});
test("malformed and unknown limits are rejected", () => {
  assert.equal(r.limits.length, 10);
  for (const value of r.limits) assert.equal(value, ERROR);
});
test("clip save restore preserve native invocation", () =>
  assert.deepEqual(r.nativeSuccess, {
    returnedUndefined: true,
    names: ["save", "clip", "restore"],
    sameThis: true,
    clipPath: true,
    clipRule: true,
    argCounts: [0, 2, 0],
  }));
test("native clip conversion exception preserves identity", () =>
  assert.deepEqual(r.nativeThrow, {
    sameError: true,
    names: ["clip"],
    sameThis: true,
    samePath: true,
    sameRule: true,
  }));
test("contract probes make no external requests", () => assert.equal(external, 0));
test("reset and same-size resize invalidate capture lease", () =>
  assert.deepEqual(r.resetInvalidation, [ERROR, ERROR]));
test("foreign own clip descriptor is rejected", () => assert.equal(r.replacedWrapper, ERROR));
test("captured text uses explicitly resolved direction", () => {
  assert.equal(r.direction.nonempty, true);
  assert.deepEqual(r.direction.actual, r.direction.expected);
});
test("native getter resolves inherited direction before the text snapshot", () => {
  assert.ok(["ltr", "rtl"].includes(r.nativeResolvedDirection));
  assert.equal(r.inheritedDirection, null);
});
test("capture rejects mutable external filter resources", () => {
  assert.equal(r.externalFilter.nativeAccepts, true);
  assert.equal(r.externalFilter.rejected, ERROR);
});
test("partition preserves transformed text stroke clips and nonadditive erasure support", () => {
  assert.equal(r.matrix.count, 40);
  assert.deepEqual(r.matrix.actual, r.matrix.expected);
  assert.deepEqual(
    r.matrix.expected.map((p) => ({ support: p.support, clipped: p.clipped })),
    r.matrix.direct,
    "capture replay must also match original native commands, not only another replay path",
  );
});
