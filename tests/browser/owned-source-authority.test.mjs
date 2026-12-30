// Public native admission pretests. Run outside the macOS Codex sandbox only.
// No PDF/real records; the actual candidate factory and actual region budget run.
import { viteZodAssets } from "./vite-zod-path.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const apiURL = new URL("../../scripts/p8-owned-source-candidate.mjs", import.meta.url);
let available = true;
try {
  await access(apiURL);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  available = false;
}

if (!available) {
  test.todo(
    "API_ABSENT: native source page rejects foreign roots, signal, reuse after revoke and document disposal",
  );
} else
  test(
    "actual native owned-source page rejects foreign input before core admission",
    { timeout: 60000 },
    async () => {
      const { createOwnedSourceCandidate } = await import(apiURL.href);
      const candidate = await createOwnedSourceCandidate({ root, enabled: true });
      const cache = await mkdtemp(resolve(tmpdir(), "trace-owned-authority-"));
      let server, browser, context;
      try {
        const { zod, prefix: zodPrefix } = await viteZodAssets(root);
        const applied = new Set();
        server = await createServer({
          root,
          configFile: false,
          cacheDir: cache,
          logLevel: "silent",
          server: { host: "127.0.0.1", port: 0, hmr: false, fs: { allow: [root, zod] } },
          optimizeDeps: { noDiscovery: true, include: [] },
          plugins: [
            {
              name: "owned-source-admission-only",
              enforce: "pre",
              configResolved(config) {
                candidate.configResolved?.(config);
              },
              transform(raw, id) {
                const result = candidate.transform(raw, id);
                if (!result) return;
                applied.add(id);
                if (id === resolve(root, "lib/trace/record-extract/glyph-ink-observer.ts")) {
                  const anchor = "      async observePage(input: PageInput) {";
                  const addition = "\n        globalThis.__OWNED_CORE_ENTRIES__++;";
                  assert.equal(result.code.split(anchor).length, 2);
                  const changed = result.code.replace(anchor, anchor + addition);
                  assert.equal(changed.replace(addition, ""), result.code);
                  return { code: changed, map: null };
                }
                return result;
              },
            },
          ],
        });
        await server.listen();
        const origin = server.resolvedUrls.local[0];
        browser = await chromium.launch({ headless: true });
        context = await browser.newContext({ serviceWorkers: "block" });
        const page = await context.newPage(),
          blocked = [],
          errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await context.route("**/*", (route) => {
          const request = route.request(),
            url = new URL(request.url());
          if (request.method() !== "GET" || url.origin !== new URL(origin).origin || url.search) {
            blocked.push(url.pathname);
            return route.abort();
          }
          if (url.pathname === "/")
            return route.fulfill({
              contentType: "text/html",
              headers: {
                "Content-Security-Policy":
                  "default-src 'none'; script-src 'self'; connect-src 'self'; font-src 'self' data: blob:; base-uri 'none'; form-action 'none'; frame-src 'none'",
              },
              body: "<!doctype html><title>Synthetic source authority test</title>",
            });
          if (url.pathname.startsWith("/lib/trace/") || url.pathname.startsWith(zodPrefix))
            return route.continue();
          blocked.push(url.pathname);
          return route.abort();
        });
        await page.goto(origin);
        const report = await page.evaluate(async () => {
          const { createOwnedSourceGlyphCandidateDocument } =
            await import("/lib/trace/record-extract/glyph-ink-observer.ts");
          const pixel = await import("/lib/trace/record-extract/pixel-region-index.ts");
          globalThis.__OWNED_CORE_ENTRIES__ = 0;
          const originalFontFace = globalThis.FontFace;
          const factory = createOwnedSourceGlyphCandidateDocument(document);
          const budget = pixel.createPixelRegionBudget();
          let working = 0,
            visits = 0;
          const accounting = {
            regionBudget: budget,
            reserve(n) {
              working += n;
            },
            release(n) {
              working -= n;
              if (working < 0) throw Error("UNDERFLOW");
            },
            visit() {
              visits++;
            },
          };
          const signal = new AbortController().signal;
          const roots = {
            operators: { fnArray: [1], argsArray: [[7]] },
            OPS: { show: 1 },
            viewport: { width: 1, height: 1, transform: [1, 0, 0, 1, 0, 0] },
          };
          const a = factory.createSourcePage(roots, accounting, signal);
          const b = factory.createSourcePage(roots, accounting, signal);
          const aliases = [
            a.operators === roots.operators,
            a.OPS === roots.OPS,
            a.viewport === roots.viewport,
          ];
          const forbidden = Object.keys(a).filter((key) =>
            /metadata|register|adopt|lookup/iu.test(key),
          );
          let renderCalls = 0;
          const input = () => ({
            operators: a.operators,
            OPS: a.OPS,
            viewport: a.viewport,
            signal,
            render() {
              renderCalls++;
              throw Error("UNEXPECTED_RENDER");
            },
          });
          const failures = [];
          async function denied(name, value) {
            const before = globalThis.__OWNED_CORE_ENTRIES__;
            let refused = false;
            try {
              await a.observeCandidatePage(value);
            } catch {
              refused = true;
            }
            failures.push({
              name,
              refused,
              coreEntries: globalThis.__OWNED_CORE_ENTRIES__ - before,
            });
          }
          await denied("caller original operators", { ...input(), operators: roots.operators });
          await denied("equal copied operators", {
            ...input(),
            operators: structuredClone(a.operators),
          });
          await denied("equal copied OPS", { ...input(), OPS: structuredClone(a.OPS) });
          await denied("equal copied viewport", {
            ...input(),
            viewport: structuredClone(a.viewport),
          });
          await denied("another owned page", {
            ...input(),
            operators: b.operators,
            OPS: b.OPS,
            viewport: b.viewport,
          });
          await denied("another signal", { ...input(), signal: new AbortController().signal });
          const retainedBefore = pixel.getPixelRegionStats(budget).retainedBytes;
          const revokedInput = input();
          const disposedInput = {
            operators: b.operators,
            OPS: b.OPS,
            viewport: b.viewport,
            signal,
          };
          a.revoke();
          await denied("revoked page", revokedInput);
          factory.dispose();
          let disposedPage = false,
            disposedFactory = false;
          const before = globalThis.__OWNED_CORE_ENTRIES__;
          try {
            await b.observeCandidatePage(disposedInput);
          } catch {
            disposedPage = true;
          }
          try {
            factory.createSourcePage(roots, accounting, signal);
          } catch {
            disposedFactory = true;
          }
          const disposedCoreEntries = globalThis.__OWNED_CORE_ENTRIES__ - before;
          b.revoke();
          factory.dispose();
          const final = {
            working,
            retained: pixel.getPixelRegionStats(budget).retainedBytes,
            fontFaceRestored: globalThis.FontFace === originalFontFace,
          };
          pixel.disposePixelRegionBudget(budget);
          return {
            aliases,
            forbidden,
            failures,
            renderCalls,
            retainedBefore,
            disposedPage,
            disposedFactory,
            disposedCoreEntries,
            final,
            visits,
          };
        });
        assert.deepEqual(blocked, []);
        assert.deepEqual(errors, []);
        assert.ok(applied.has(resolve(root, "lib/trace/record-extract/glyph-ink-observer.ts")));
        assert.deepEqual(report.aliases, [false, false, false]);
        assert.deepEqual(report.forbidden, []);
        assert.equal(report.failures.length, 7);
        for (const row of report.failures) {
          assert.equal(row.refused, true, row.name);
          assert.equal(row.coreEntries, 0, row.name);
        }
        assert.equal(report.renderCalls, 0);
        // Two independent pages: 2 * (1640 - (64 + 8 * 1)) = 3136.
        assert.equal(report.retainedBefore, 3136);
        assert.equal(report.disposedPage, true);
        assert.equal(report.disposedFactory, true);
        assert.equal(report.disposedCoreEntries, 0);
        assert.deepEqual(report.final, { working: 0, retained: 0, fontFaceRestored: true });
        assert.ok(report.visits >= 82);
      } finally {
        await context?.close();
        await browser?.close();
        await server?.close();
        await rm(cache, { recursive: true, force: true });
      }
    },
  );
