// Synthetic loader tests only: timer/abort/cleanup, not PDF parsing quality.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root, profileFactory, requireRepo } from "./profile-helpers.mjs";
const { createServer } = requireRepo("vite"),
  { chromium } = requireRepo("playwright");
test("reader timeout uses exactly one configured timer and releases loading resources once", async () => {
  const profile = await profileFactory(),
    cache = await mkdtemp(join(tmpdir(), "p8-profile-timer-"));
  let server, browser;
  const cleanup = {
    name: "public-timer-cleanup-observation",
    enforce: "pre",
    transform(source, id) {
      if (!id.split("?")[0].endsWith("/lib/trace/record-extract/browser.ts")) return;
      const a = "Promise.resolve().then(() => observedReader?.destroy())";
      assert.equal(source.split(a).length, 2);
      return {
        code: source.replace(
          a,
          "Promise.resolve().then(() => { globalThis.__timerReaderDestroy=(globalThis.__timerReaderDestroy||0)+1; return observedReader?.destroy(); })",
        ),
        map: null,
      };
    },
  };
  try {
    server = await createServer({
      root,
      configFile: false,
      cacheDir: cache,
      optimizeDeps: { noDiscovery: true },
      logLevel: "error",
      plugins: [...(profile ? [profile.plugin] : []), cleanup],
      server: { host: "127.0.0.1", port: 0 },
    });
    await server.listen();
    browser = await chromium.launch({ headless: true });
    const p = await browser.newPage(),
      origin = server.resolvedUrls.local[0];
    let external = 0;
    const bytes = Buffer.from("%PDF-public-timer-only"),
      hash = createHash("sha256").update(bytes).digest("hex");
    await p.route("**/*", (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== new URL(origin).origin) {
        external++;
        return r.abort();
      }
      if (u.pathname === "/")
        return r.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public timer boundary</title>",
        });
      if (u.pathname === "/api/trace/files")
        return r.fulfill({ contentType: "application/pdf", body: bytes });
      if (u.pathname === "/trace-pdfjs/6.3.289/pdf.mjs")
        return r.fulfill({
          contentType: "application/javascript",
          body: `export const GlobalWorkerOptions={};export function getDocument(){globalThis.__timerTaskCreated=(globalThis.__timerTaskCreated||0)+1;let reject;const promise=new Promise((a,b)=>{reject=b});return{promise,async destroy(){globalThis.__timerTaskDestroy=(globalThis.__timerTaskDestroy||0)+1;reject(Error('PUBLIC_LOADING_CANCELLED'));}};}`,
        });
      return r.continue();
    });
    await p.goto(origin);
    const instant = new Date("2026-10-01T00:00:00Z");
    await p.clock.install({ time: instant });
    await p.clock.pauseAt(instant);
    await p.evaluate(
      async ({ size, hash }) => {
        const B = await import("/lib/trace/record-extract/browser.ts");
        const native = window.setTimeout;
        globalThis.__timerDelays = [];
        window.setTimeout = function (fn, delay, ...args) {
          if (delay === 60000 || delay === 300000) globalThis.__timerDelays.push(delay);
          return native(fn, delay, ...args);
        };
        globalThis.__timerSession = B.browserRecordSession("public-student", {
          id: "public-file",
          bytes: size,
          contentType: "application/pdf",
          sha256: hash,
        });
        globalThis.__timerSession.read({}).then(
          () => (globalThis.__timerResult = "UNEXPECTED_SUCCESS"),
          (e) => (globalThis.__timerResult = e.message),
        );
      },
      { size: bytes.length, hash },
    );
    let created = false;
    for (let i = 0; i < 100; i++) {
      created = await p.evaluate(() => globalThis.__timerTaskCreated === 1);
      if (created) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(created, true, "actual loading task reached");
    const expected = profile ? 300000 : 60000;
    assert.deepEqual(await p.evaluate(() => globalThis.__timerDelays), [expected]);
    await p.clock.runFor(expected - 1);
    assert.equal(await p.evaluate(() => globalThis.__timerResult), undefined, "no early timeout");
    assert.equal(await p.evaluate(() => globalThis.__timerTaskDestroy || 0), 0);
    await p.clock.runFor(1);
    let result;
    for (let i = 0; i < 100; i++) {
      result = await p.evaluate(() => globalThis.__timerResult);
      if (result) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.match(result, /PDF_TIMEOUT/);
    await p.evaluate(async () => {
      await globalThis.__timerSession.destroy();
      await globalThis.__timerSession.destroy();
    });
    assert.equal(await p.evaluate(() => globalThis.__timerTaskDestroy), 1);
    assert.equal(await p.evaluate(() => globalThis.__timerReaderDestroy), 1);
    assert.equal(
      await p.evaluate(async () => {
        try {
          await globalThis.__timerSession.read({});
          return false;
        } catch {
          return true;
        }
      }),
      true,
    );
    assert.equal(external, 0);
    profile?.assertAllTargetsLoaded();
    console.log(
      JSON.stringify({
        timerWiring: {
          delay: expected,
          taskDestroy: 1,
          readerDestroy: 1,
          noEarlyTimeout: true,
          rereadRejected: true,
          hardInterruptVerified: false,
        },
        profileManifest: profile?.getManifest(),
      }),
    );
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cache, { recursive: true, force: true });
  }
});
