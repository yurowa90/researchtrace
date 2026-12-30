import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, mkdir, rm, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

// Public synthetic document -> closed reader -> parser. No school or remote data.
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, origin, cache, dependencyPrefix;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  dependencyPrefix = "/@fs" + (await realpath(resolve(root, "node_modules"))) + "/";
  cache = await mkdtemp(resolve(root, "work/observed-read-browser-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,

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
test("page support binds raster and path snapshots to its trusted owner realm", async () => {
  const page = await browser.newPage();
  const external = [];
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) {
      external.push(u.origin);
      return route.abort();
    }
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public realm contract</title>",
      });
    return u.pathname.startsWith("/lib/trace/record-extract/") ||
      u.pathname.startsWith("/@vite/") ||
      u.pathname.startsWith("/@id/") ||
      u.pathname.startsWith(dependencyPrefix)
      ? route.continue()
      : route.abort();
  });
  try {
    await page.goto(origin);
    const out = await page.evaluate(async () => {
      const P = await import("/lib/trace/record-extract/page-support.ts");
      if (typeof P.createPageSupportOwner !== "function") return { api: false };
      const iframe = document.createElement("iframe");
      document.body.append(iframe);
      const doc = iframe.contentDocument,
        w = iframe.contentWindow;
      const owner = P.createPageSupportOwner(doc),
        other = P.createPageSupportOwner(doc);
      const limits = { readBytes: 16 * 1024 * 1024, peakBytes: 8 * 1024 * 1024 };
      const leases = [],
        results = [];
      const rejected = (fn) => {
        try {
          const value = fn();
          value?.dispose?.();
          return false;
        } catch (e) {
          return e.message === "PDF_PIXEL_INK_NOT_VERIFIED";
        }
      };
      const options = { width: 40, height: 32, owner };
      let allocations = 0;
      const restoreAllocations = [Document.prototype, w.Document.prototype].map((proto) => {
        const descriptor = Object.getOwnPropertyDescriptor(proto, "createElement");
        Object.defineProperty(proto, "createElement", {
          ...descriptor,
          value: function (...args) {
            if (args[0] === "canvas") allocations++;
            return Reflect.apply(descriptor.value, this, args);
          },
        });
        return () => Object.defineProperty(proto, "createElement", descriptor);
      });
      try {
        const lease = P.createPageCapture(options);
        leases.push(lease);
        const path = new w.Path2D();
        path.rect(3, 4, 10, 8);
        lease.context.fillStyle = "#000";
        const paint = lease.capture({ id: 1, method: "fill", args: [path] });
        const native = doc.createElement("canvas");
        native.width = 40;
        native.height = 32;
        const ctx = native.getContext("2d", { willReadFrequently: true });
        ctx.fill(path);
        const rgba = ctx.getImageData(0, 0, 40, 32).data,
          expected = [];
        for (let i = 0; i < 40 * 32; i++) if (rgba[4 * i + 3] > 0) expected.push(i);
        native.width = native.height = 0;
        const observed = P.observePageSupport({
          ...options,
          paints: [paint],
          mode: "partition",
          limits,
        });
        results.push(observed);
        const reference = P.observePageSupport({
          ...options,
          paints: [paint],
          mode: "reference",
          limits,
        });
        results.push(reference);
        const correct =
          JSON.stringify(observed.paints[0].support) === JSON.stringify(expected) &&
          JSON.stringify(reference.paints[0].support) === JSON.stringify(expected);
        const mainLease = P.createPageCapture({ width: 40, height: 32 });
        leases.push(mainLease);
        const mainPaint = mainLease.capture({ id: 4, method: "fillRect", args: [0, 0, 1, 1] });
        const beforeInvalid = allocations;
        const mixedOwner = rejected(() =>
          P.observePageSupport({
            ...options,
            paints: [paint, mainPaint],
            mode: "partition",
            limits,
          }),
        );
        const wrongOwner = rejected(() =>
          P.observePageSupport({
            ...options,
            owner: other,
            paints: [paint],
            mode: "partition",
            limits,
          }),
        );
        const foreignPath = rejected(() =>
          lease.capture({ id: 2, method: "fill", args: [new Path2D()] }),
        );
        const fakeOwner = [
          {},
          { ...owner },
          Object.create(owner),
          new Proxy(owner, {}),
          null,
        ].every(
          (fake) =>
            rejected(() => P.createPageCapture({ ...options, owner: fake })) &&
            rejected(() =>
              P.observePageSupport({
                ...options,
                owner: fake,
                paints: [],
                mode: "partition",
                limits,
              }),
            ),
        );
        const omittedOwner = rejected(() =>
          P.observePageSupport({
            width: 40,
            height: 32,
            paints: [paint],
            mode: "partition",
            limits,
          }),
        );
        const detached = rejected(() =>
          P.createPageSupportOwner(document.implementation.createHTMLDocument("detached")),
        );
        const rejectedBeforeAllocation = allocations === beforeInvalid;
        // Bootstrap owner before the trusted rect-like wrapper replaces global constructor.
        const Native = w.Path2D,
          descriptor = Object.getOwnPropertyDescriptor(w, "Path2D");
        let cloneTraps = 0;
        Object.defineProperty(w, "Path2D", {
          ...descriptor,
          value: new Proxy(Native, {
            construct(target, args, newTarget) {
              if (args.length) {
                cloneTraps++;
                throw new Error("RECT_CLONE_NOT_ALLOWED");
              }
              return Reflect.construct(target, args, newTarget);
            },
          }),
        });
        let coexist = false;
        try {
          const c = P.createPageCapture(options);
          leases.push(c);
          const clip = new Native();
          clip.rect(3, 4, 5, 8);
          c.context.clip(clip);
          const token = c.capture({ id: 3, method: "fill", args: [path] });
          path.rect(25, 25, 5, 5);
          clip.rect(8, 4, 5, 8);
          const result = P.observePageSupport({
            ...options,
            paints: [token],
            mode: "partition",
            limits,
          });
          results.push(result);
          coexist =
            result.paints[0].support.length === expected.length &&
            cloneTraps === 0 &&
            result.paints[0].clipLoss === 40 &&
            JSON.stringify(result.paints[0].clipped) ===
              JSON.stringify(expected.filter((p) => p % 40 < 8));
        } finally {
          Object.defineProperty(w, "Path2D", descriptor);
        }
        let defaultCoexist = false;
        const mainDescriptor = Object.getOwnPropertyDescriptor(window, "Path2D"),
          MainPath = window.Path2D;
        Object.defineProperty(window, "Path2D", {
          ...mainDescriptor,
          value: new Proxy(MainPath, {
            construct(target, args, newTarget) {
              if (args.length) {
                cloneTraps++;
                throw new Error("DEFAULT_CLONE_TRAP");
              }
              return Reflect.construct(target, args, newTarget);
            },
          }),
        });
        try {
          const c = P.createPageCapture({ width: 40, height: 32 });
          leases.push(c);
          const p = new MainPath();
          p.rect(2, 2, 4, 4);
          const token = c.capture({ id: 5, method: "fill", args: [p] });
          const r = P.observePageSupport({
            width: 40,
            height: 32,
            paints: [token],
            mode: "partition",
            limits,
          });
          results.push(r);
          defaultCoexist = r.paints[0].support.length === 16 && cloneTraps === 0;
        } finally {
          Object.defineProperty(window, "Path2D", mainDescriptor);
        }
        return {
          api: true,
          ownerDocument: lease.context.canvas.ownerDocument === doc,
          correct,
          wrongOwner,
          mixedOwner,
          rejectedBeforeAllocation,
          defaultCoexist,
          foreignPath,
          fakeOwner,
          omittedOwner,
          detached,
          coexist,
          cloneTraps,
        };
      } finally {
        for (const result of results) result.dispose();
        for (const lease of leases) lease.dispose();
        for (const restore of restoreAllocations) restore();
        iframe.remove();
      }
    });
    assert.equal(out.api, true, "owner API must exist before any realm claim");
    for (const key of [
      "ownerDocument",
      "correct",
      "wrongOwner",
      "mixedOwner",
      "rejectedBeforeAllocation",
      "defaultCoexist",
      "foreignPath",
      "fakeOwner",
      "omittedOwner",
      "detached",
      "coexist",
    ])
      assert.equal(out[key], true, key);
    assert.equal(out.cloneTraps, 0);
    assert.deepEqual(external, []);
  } finally {
    await page.close();
  }
});

test("unsupported bootstrap preserves the fixed pixel contract error", async () => {
  const page = await browser.newPage();
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) return route.abort();
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Bootstrap error contract</title>",
      });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const result = await page.evaluate(async () => {
      const descriptor = Object.getOwnPropertyDescriptor(window, "Path2D");
      Object.defineProperty(window, "Path2D", { ...descriptor, value: undefined });
      try {
        await import("/lib/trace/record-extract/page-support.ts?unsupported-bootstrap");
        return "UNEXPECTED_SUCCESS";
      } catch (e) {
        return e.message;
      } finally {
        Object.defineProperty(window, "Path2D", descriptor);
      }
    });
    assert.equal(result, "PDF_PIXEL_INK_NOT_VERIFIED");
  } finally {
    await page.close();
  }
});
