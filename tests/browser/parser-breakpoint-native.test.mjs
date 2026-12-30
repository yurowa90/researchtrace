// Public synthetic native rendering only. CDP observes the unchanged parser;
// execution belongs to the coordinator's permitted local browser environment.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { readFile, realpath, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import {
  attachParserDiagnostic,
  PARSER_SHA256,
} from "../../scripts/p8-parser-breakpoint-diagnostic.mjs";
import {
  EXPECTED_GRADES,
  EXPECTED_RAW,
  protectedPixelFilename,
  protectedPixelFixture,
} from "../fixtures/record-extract/protected-pixel-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const parserPath = "/lib/trace/record-extract/neis-parser.ts";
const source = await readFile(resolve(root, parserPath.slice(1)), "utf8");
const observedSource = await readFile(
  resolve(root, "lib/trace/record-extract/observed-read.ts"),
  "utf8",
);
let server, browser, cache, origin, dependencyPrefix;

before(async () => {
  dependencyPrefix = "/@fs" + (await realpath(resolve(root, "node_modules"))) + "/";
  cache = await mkdtemp(resolve(tmpdir(), "p8-parser-breakpoint-native-"));
  server = await createServer({
    configFile: false,
    envDir: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  try {
    await browser?.close();
  } finally {
    try {
      await server?.close();
    } finally {
      if (cache) await rm(cache, { recursive: true, force: true });
    }
  }
});

async function readNative(observed, covered = false) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  let diagnostic;
  try {
    const page = await context.newPage();
    const denied = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.origin !== new URL(origin).origin || request.method() !== "GET") {
        denied.push(url.origin + url.pathname);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public native parser breakpoint parity</title>",
        });
      const allowed = [
        "/lib/trace/record-extract/",
        "/lib/trace/review-model",
        "/trace-pdfjs/6.3.289/",
        "/tests/fixtures/record-extract/pdf/",
        "/node_modules/",
        "/@vite/",
        "/@id/",
      ];
      if (
        url.pathname.startsWith(dependencyPrefix) ||
        allowed.some((p) => url.pathname.startsWith(p))
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    // Attach before the import that loads neis-parser, then bind breakpoints to
    // the exact HTTP module response, rather than a separately transpiled copy.
    if (observed)
      diagnostic = await attachParserDiagnostic(page, {
        source,
        expectedSha256: PARSER_SHA256,
        maxEvents: 2000,
        conditionDetails: true,
        observedSource,
      });
    await page.evaluate(async () => {
      await import("/lib/trace/record-extract/observed-read.ts");
    });
    if (diagnostic) {
      const response = await fetch(new URL(parserPath, origin));
      assert.equal(response.ok, true, "EXACT_SERVED_PARSER_REQUIRED");
      await diagnostic.start({
        expectedCompiled: await response.text(),
        expectedObserved: await (
          await fetch(new URL("/lib/trace/record-extract/observed-read.ts", origin))
        ).text(),
      });
    }
    const value = await page.evaluate(
      async ({ name, parseContext }) => {
        const { createObservedRecordReader } =
          await import("/lib/trace/record-extract/observed-read.ts");
        const assets = "/trace-pdfjs/6.3.289/";
        const pdfjs = await import(assets + "pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const response = await fetch("/tests/fixtures/record-extract/pdf/" + name);
        if (!response.ok) throw new Error("PUBLIC_NATIVE_FIXTURE_REQUIRED");
        const bytes = await response.arrayBuffer();
        const hex = (buffer) =>
          [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
        parseContext.sha256 = hex(await crypto.subtle.digest("SHA-256", bytes));
        const reader = createObservedRecordReader(document, pdfjs);
        let loading;
        const captures = [],
          canvases = [],
          contexts = [];
        try {
          loading = pdfjs.getDocument({
            data: new Uint8Array(bytes),
            fontExtraProperties: true,
            isEvalSupported: false,
            verbosity: 0,
            cMapUrl: assets + "cmaps/",
            cMapPacked: true,
            standardFontDataUrl: assets + "standard_fonts/",
            wasmUrl: assets + "wasm/",
            iccUrl: assets + "iccs/",
          });
          const pdf = await loading.promise;
          const getPage = pdf.getPage.bind(pdf),
            wrapped = new WeakSet();
          pdf.getPage = async (number) => {
            const current = await getPage(number);
            if (!wrapped.has(current)) {
              wrapped.add(current);
              const render = current.render.bind(current);
              current.render = (options) => {
                const canvas = options.canvas;
                const ctx = options.canvasContext ?? canvas.getContext("2d");
                canvases.push(canvas);
                contexts.push(ctx);
                const task = render(options);
                // This handler is registered before the caller receives the
                // original task. Copy pixels synchronously at its completion,
                // before reader cleanup; hashing may finish asynchronously.
                const capture = task.promise.then(() => {
                  const width = canvas.width,
                    height = canvas.height;
                  if (!width || !height || !ctx) throw new Error("NATIVE_FRAME_MISSING");
                  const rgba = new Uint8Array(ctx.getImageData(0, 0, width, height).data);
                  return crypto.subtle
                    .digest("SHA-256", rgba)
                    .then((digest) => ({ page: number, width, height, sha256: hex(digest) }));
                });
                // Observe rejection immediately; Promise.all below still fails.
                capture.catch(() => {});
                captures.push(capture);
                return task;
              };
            }
            return current;
          };
          const result = await reader.read(
            pdf,
            { ...parseContext, layoutVersion: "TRACE-auto-2" },
            new AbortController().signal,
          );
          const frames = await Promise.all(captures);
          await reader.destroy();
          return {
            result,
            frames,
            released: canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0),
            restored: contexts.every((ctx) =>
              ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
                (key) => !Object.hasOwn(ctx, key),
              ),
            ),
          };
        } finally {
          try {
            await reader.destroy();
          } finally {
            await loading?.destroy();
          }
        }
      },
      {
        name: covered
          ? "synthetic-semantic-anchor-covered-year1.pdf"
          : protectedPixelFilename("base"),
        parseContext: { ...protectedPixelFixture().context, extractorVersion: "TRACE-extract-2" },
      },
    );
    await diagnostic?.stop();
    assert.deepEqual(denied, [], "ONLY_LOCAL_ALLOWLISTED_REQUESTS");
    assert.deepEqual(errors, []);
    return { ...value, report: diagnostic?.report() };
  } finally {
    try {
      await diagnostic?.stop();
    } finally {
      await context.close();
    }
  }
}

test("native public PDF off/on/off preserves complete parser JSON and ordered render RGBA", async () => {
  const offBefore = await readNative(false);
  const on = await readNative(true);
  const offAfter = await readNative(false);
  assert.equal(JSON.stringify(on.result), JSON.stringify(offBefore.result));
  assert.equal(JSON.stringify(offAfter.result), JSON.stringify(offBefore.result));
  assert.deepEqual(on.frames, offBefore.frames);
  assert.deepEqual(offAfter.frames, offBefore.frames);
  for (const value of [offBefore, on, offAfter]) {
    assert.equal(value.result.identity, "matched");
    assert.equal(value.result.issues.length, 0);
    assert.equal(
      value.result.issues.some((issue) => issue.severity === "blocking"),
      false,
    );
    assert.deepEqual(
      value.result.data.grades.map((row) => [
        row.grade,
        row.semester,
        row.subject,
        row.credits,
        row.achievement,
        row.rank,
        row.rawScore,
        row.subjectMean,
      ]),
      EXPECTED_GRADES,
    );
    assert.deepEqual(
      value.result.data.grades.map((row) => row.rawValues),
      EXPECTED_RAW,
    );
    assert.deepEqual(
      value.result.data.attendance.map((row) => row.schoolDays),
      [190, 110],
    );
    assert.equal(value.result.data.activities.length, 7);
    assert.deepEqual(
      value.frames.map((frame) => frame.page),
      [1, 1, 2, 2, 3, 3],
    );
    for (const frame of value.frames) {
      assert.ok(frame.width > 0 && frame.height > 0);
      assert.match(frame.sha256, /^[a-f0-9]{64}$/u);
    }
    assert.equal(value.released, true);
    assert.equal(value.restored, true);
  }
  assert.equal(offBefore.report, undefined);
  assert.equal(offAfter.report, undefined);
  assert.equal(on.report.ready, true);
  assert.equal(on.report.valid, true, JSON.stringify(on.report));
  assert.equal(on.report.stopped, true);
  assert.equal(on.report.events, 0);
  assert.deepEqual(on.report.sites, []);
  assert.deepEqual(on.report.snapshots, []);
  assert.deepEqual(on.report.errors, []);
  assert.deepEqual(on.report.anchorSites, []);
  assert.deepEqual(on.report.conditions, []);
});

test("covered synthetic year observes an actual anchor return, preserving native pixels and rejection", async () => {
  const off = await readNative(false, true),
    on = await readNative(true, true);
  assert.deepEqual(on.result, off.result);
  assert.deepEqual(on.frames, off.frames);
  assert.equal(on.report.valid, true, JSON.stringify(on.report));
  assert.ok(on.result.issues.some((i) => i.code === "UNSUPPORTED_CONTENT"));
  assert.deepEqual(on.report.anchorSites, [{ reason: "paint-status", count: 1 }]);
  assert.deepEqual(on.report.conditions, [
    { site: "anchor-paint-status", flags: [true, true, false, false, false] },
  ]);
  assert.equal(on.report.sites.find((s) => s.id.startsWith("fail:")).line, 1817);
  assert.ok(on.report.conditions.every((s) => s.flags.every((v) => typeof v === "boolean")));
  assert.equal(on.released, true);
  assert.equal(on.restored, true);
});
