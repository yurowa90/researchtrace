// Local public synthetic benchmark. Does not read PDFs, records, Google, or model APIs.
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
let server, browser, cache;
let external = 0;
try {
  await mkdir(resolve(root, "work/p8-review"), { recursive: true });
  cache = await mkdtemp(resolve(root, "work/page-support-benchmark-cache-"));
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
  page.setDefaultTimeout(180_000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      external++;
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public page support benchmark</title>",
      });
    return route.continue();
  });
  await page.goto(origin);
  // Playwright evaluate has no action timeout; enforce the benchmark's own wall-clock cap.
  const timer = setTimeout(() => {
    void browser?.close();
  }, 180_000);
  let result;
  try {
    result = await page.evaluate(async () => {
      const proto = CanvasRenderingContext2D.prototype;
      const canvasProto = HTMLCanvasElement.prototype;
      const nativeGet = proto.getImageData,
        nativeDrawImage = proto.drawImage;
      const nativeGetContext = canvasProto.getContext;
      let reads = 0,
        drawImages = 0,
        surfaces = 0;
      proto.getImageData = function (...args) {
        const value = Reflect.apply(nativeGet, this, args);
        reads += value.width * value.height * 4;
        return value;
      };
      proto.drawImage = function (...args) {
        drawImages++;
        return Reflect.apply(nativeDrawImage, this, args);
      };
      canvasProto.getContext = function (...args) {
        surfaces++;
        return Reflect.apply(nativeGetContext, this, args);
      };
      let lease;
      try {
        const P = await import("/lib/trace/record-extract/page-support.ts");
        const width = 1024,
          height = 512,
          count = 3000;
        lease = P.createPageCapture({ width, height });
        const paints = [];
        for (let i = 0; i < count; i++)
          paints.push(
            lease.capture({
              id: i,
              method: "fillRect",
              args: [4 + (i % 100) * 10 + 0.25, 4 + Math.floor(i / 100) * 16 + 0.125, 3, 5],
            }),
          );
        const modes = {};
        let reference;
        for (const mode of ["reference", "partition"]) {
          reads = 0;
          drawImages = 0;
          surfaces = 0;
          const start = performance.now();
          const evidence = P.observePageSupport({
            width,
            height,
            paints,
            mode,
            limits: { readBytes: 16 * 2 ** 30, peakBytes: 128 * 2 ** 20 },
          });
          try {
            const support = evidence.paints.map((p) => ({
              id: p.id,
              support: [...p.support],
              clipped: [...p.clipped],
              clipLoss: p.clipLoss,
              pageBoundaryContact: p.pageBoundaryContact,
            }));
            const serialized = JSON.stringify(support);
            if (mode === "reference") reference = serialized;
            const exactReference = mode === "reference" || reference === serialized;
            modes[mode] = {
              wallMs: performance.now() - start,
              nativeReadBytes: reads,
              nativeDrawImages: drawImages,
              surfaces,
              stats: { ...evidence.stats },
              exactReference,
            };
          } finally {
            evidence.dispose();
          }
        }
        return {
          fixture: "public-synthetic-0.5Mpx-3000-rects",
          width,
          height,
          count,
          modes,
          processMemoryPeakMeasured: false,
        };
      } finally {
        lease?.dispose();
        proto.getImageData = nativeGet;
        proto.drawImage = nativeDrawImage;
        canvasProto.getContext = nativeGetContext;
      }
    });
  } finally {
    clearTimeout(timer);
  }
  result.externalRequests = external;
  await writeFile(
    resolve(root, "work/p8-review/page-support-benchmark.json"),
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result));
  if (external || !result.modes.partition.exactReference) process.exitCode = 1;
} finally {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
}
