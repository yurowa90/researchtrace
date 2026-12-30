import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { recordFixture, CANARIES } from "../fixtures/record-extract/corpus.mjs";
import { ruledRecordFixture } from "../fixtures/record-extract/ruled-corpus.mjs";

// TEST ONLY: actual browser session, pinned PDF.js and public synthetic PDFs.
// Every API response is intercepted locally; no school service or private file is used.
// Run only from the coordinator's permitted local browser environment.
const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, origin, cache, dependencyPrefix;
before(async () => {
  dependencyPrefix = "/@fs" + (await realpath(resolve(root, "node_modules"))) + "/";
  cache = await mkdtemp(resolve(tmpdir(), "trace-record-session-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0, forwardConsole: false },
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

async function fixture(name, { native = false, curriculum = 2022, failure } = {}) {
  const bytes = await readFile(resolve(root, "tests/fixtures/record-extract/pdf", name));
  const base = native ? ruledRecordFixture().context : recordFixture(curriculum).context;
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const attachment = {
    id: base.attachmentId,
    name: "TEST_ONLY_session.pdf",
    year: 2026,
    contentType: "application/pdf",
    bytes: bytes.length,
    sha256: failure === "hash" ? "0".repeat(64) : sha256,
  };
  const context = { ...base, sha256: attachment.sha256, layoutVersion: "TRACE-auto-2" };
  const page = await browser.newPage();
  const errors = [],
    blocked = [],
    api = [],
    assets = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.origin !== new URL(origin).origin) {
      blocked.push(url.origin);
      return route.abort();
    }
    if (url.pathname.startsWith("/api/")) {
      api.push({ method: request.method(), path: url.pathname, query: url.search });
      if (
        url.pathname !== "/api/trace/files" ||
        request.method() !== "GET" ||
        url.searchParams.get("student") !== context.studentId ||
        url.searchParams.get("id") !== attachment.id
      )
        return route.abort();
      return route.fulfill({
        status: failure === "permission" ? 403 : 200,
        contentType: failure === "content-type" ? "text/plain" : "application/pdf",
        body: failure === "permission" ? "TEST ONLY forbidden response" : bytes,
      });
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public record session test</title>",
      });
    if (url.pathname.startsWith("/trace-pdfjs/")) assets.push(url.pathname);
    const allowed = [
      "/lib/trace/record-extract/",
      "/lib/trace/review-model",
      "/lib/trace/crypto.ts",
      "/trace-pdfjs/6.3.289/",
      "/node_modules/",
      "/@vite/",
      "/@id/",
    ];
    if (
      url.pathname.startsWith(dependencyPrefix) ||
      allowed.some((prefix) => url.pathname.startsWith(prefix))
    )
      return route.continue();
    blocked.push(url.pathname);
    return route.abort();
  });
  await page.goto(origin);
  return { page, context, attachment, errors, blocked, api, assets };
}

for (const [name, native, curriculum] of [
  ["synthetic-native-2022.pdf", true, 2022],
  ["synthetic-native-ink-gap.pdf", true, 2022],
  ["synthetic-native-ink-cover.pdf", true, 2022],
  ["synthetic-2015.pdf", false, 2015],
  ["synthetic-2022.pdf", false, 2022],
]) {
  test(`browserRecordSession reads public ${name}, previews and disposes without writes`, async () => {
    const h = await fixture(name, { native, curriculum });
    try {
      const value = await h.page.evaluate(
        async ({ context, attachment }) => {
          const { browserRecordSession } = await import("/lib/trace/record-extract/browser.ts");
          const canvases = [],
            keys = [
              "fillText",
              "strokeText",
              "clip",
              "save",
              "restore",
              "letterSpacing",
              "wordSpacing",
            ];
          const original = Object.getOwnPropertyDescriptor(Document.prototype, "createElement");
          Object.defineProperty(Document.prototype, "createElement", {
            ...original,
            value: function (...args) {
              const element = Reflect.apply(original.value, this, args);
              if (this === document && element instanceof HTMLCanvasElement) canvases.push(element);
              return element;
            },
          });
          const preview = Reflect.apply(original.value, document, ["canvas"]);
          const session = browserRecordSession(context.studentId, attachment);
          try {
            const result = await session.read(context);
            const restored = () =>
              canvases.every((canvas) => {
                const ctx = canvas.getContext("2d");
                return !ctx || keys.every((key) => !Object.hasOwn(ctx, key));
              });
            const restoredAfterRead = restored();
            await session.render(preview, 1);
            const ctx = preview.getContext("2d");
            const pixels = ctx.getImageData(0, 0, preview.width, preview.height).data;
            const visiblePreview =
              pixels.some((channel, index) => index % 4 === 3 && channel > 0) &&
              pixels.some((channel, index) => index % 4 !== 3 && channel < 240);
            await Promise.all([session.destroy(), session.destroy()]);
            await session.destroy();
            let disposedReadRejected = false,
              disposedPreviewRejected = false;
            try {
              await session.read(context);
            } catch {
              disposedReadRejected = true;
            }
            try {
              await session.render(preview, 1);
            } catch {
              disposedPreviewRejected = true;
            }
            return {
              result,
              visiblePreview,
              restoredAfterRead,
              restoredAfterDestroy: restored(),
              disposedReadRejected,
              disposedPreviewRejected,
            };
          } finally {
            try {
              await session.destroy();
            } finally {
              preview.width = 0;
              preview.height = 0;
              Object.defineProperty(Document.prototype, "createElement", original);
            }
          }
        },
        { context: h.context, attachment: h.attachment },
      );
      assert.equal(value.result.identity, "matched");
      assert.ok(value.result.diagnostics);
      if (name.includes("ink-cover")) {
        assert.ok(
          value.result.issues.some(
            (issue) => issue.code === "UNSUPPORTED_CONTENT" && issue.severity === "blocking",
          ),
        );
        assert.equal(value.result.data.grades.length, 0);
        assert.equal(value.result.data.activities.length, 0);
      } else if (native) {
        assert.deepEqual(
          value.result.data.grades.map((row) => row.rawScore),
          [90, 82, null, null],
        );
        assert.deepEqual(
          value.result.data.attendance.map((row) => row.schoolDays),
          [190, 110],
        );
      } else assert.ok(value.result.data.grades.length > 0);
      assert.equal(value.visiblePreview, true);
      assert.equal(value.restoredAfterRead, true);
      assert.equal(value.restoredAfterDestroy, true);
      assert.equal(value.disposedReadRejected, true);
      assert.equal(value.disposedPreviewRejected, true);
      for (const secret of Object.values(CANARIES))
        assert.equal(JSON.stringify(value.result).includes(secret), false);
      assert.equal(h.api.length, 1, "read once; disposed sessions do not refetch");
      assert.equal(h.api[0].method, "GET", "no automatic save or other API write");
      assert.deepEqual(h.blocked, []);
      assert.deepEqual(h.errors, []);
    } finally {
      await h.page.close();
    }
  });
}

for (const failure of ["permission", "hash", "content-type"]) {
  test(`browserRecordSession rejects synthetic ${failure} failure before PDF runtime load`, async () => {
    const h = await fixture("synthetic-2022.pdf", { failure });
    try {
      const result = await h.page.evaluate(
        async ({ context, attachment }) => {
          const { browserRecordSession } = await import("/lib/trace/record-extract/browser.ts");
          const session = browserRecordSession(context.studentId, attachment);
          try {
            await session.read(context);
            return { rejected: false, message: "" };
          } catch (error) {
            return { rejected: true, message: error.message };
          } finally {
            await session.destroy();
            await session.destroy();
          }
        },
        { context: h.context, attachment: h.attachment },
      );
      assert.equal(result.rejected, true);
      assert.match(result.message, failure === "hash" ? /판본이 변경/ : /권한과 연결 상태/);
      assert.equal(result.message.includes("TEST ONLY forbidden response"), false);
      assert.deepEqual(h.assets, [], "rejected transport/integrity never opens PDF.js");
      assert.equal(h.api.length, 1);
      assert.equal(h.api[0].method, "GET");
      assert.deepEqual(h.blocked, []);
      assert.deepEqual(h.errors, []);
    } finally {
      await h.page.close();
    }
  });
}

test("G33 default reader enforces 60 seconds and rejects over 16 MiB before fetching", async () => {
  const h = await fixture("synthetic-2022.pdf");
  try {
    const result = await h.page.evaluate(
      async ({ context, attachment }) => {
        const { browserRecordSession } = await import("/lib/trace/record-extract/browser.ts");
        const waits = [];
        const original = window.setTimeout;
        const originalFetch = window.fetch;
        let requests = 0;
        window.setTimeout = (fn, delay, ...args) => {
          waits.push(delay);
          return original.call(window, fn, 0, ...args);
        };
        window.fetch = (_url, init) => {
          requests++;
          return new Promise((_, reject) =>
            init.signal.addEventListener("abort", () => reject(new Error("late"))),
          );
        };
        const messages = [];
        try {
          for (const bytes of [16_777_217, attachment.bytes]) {
            const session = browserRecordSession(context.studentId, { ...attachment, bytes });
            try {
              await session.read(context);
            } catch (e) {
              messages.push(e.message);
            } finally {
              await session.destroy();
            }
          }
        } finally {
          window.fetch = originalFetch;
          window.setTimeout = original;
        }
        return { requests, waits, messages };
      },
      { context: h.context, attachment: h.attachment },
    );
    assert.equal(result.requests, 1);
    assert.equal(result.waits.at(-1), 60000);
    assert.match(result.messages[0], /16,777,216바이트 이하/);
    assert.match(result.messages[1], /PDF_TIMEOUT/);
    assert.deepEqual([...h.errors, ...h.blocked, ...h.api], []);
  } finally {
    await h.page.close();
  }
});
