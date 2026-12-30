// Actual synthetic PDF and normal reader path; only numeric fresh-tracker sideband.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { root, requireRepo, profileFactory } from "./profile-helpers.mjs";
const { createServer } = requireRepo("vite"),
  { chromium } = requireRepo("playwright");
test("normal synthetic PDF reader creates native tracker with configured profile through bridge and glyph", async () => {
  const profile = await profileFactory(),
    cache = await mkdtemp(join(tmpdir(), "p8-profile-bridge-"));
  let server, browser;
  const bytes = await readFile(
      join(root, "tests/fixtures/record-extract/pdf/synthetic-native-mode2-small-2022.pdf"),
    ),
    hash = createHash("sha256").update(bytes).digest("hex");
  const sideband = {
    name: "public-profile-native-creation",
    enforce: "pre",
    transform(source, id) {
      if (!id.split("?")[0].endsWith("/lib/trace/record-extract/glyph-ink-observer.ts")) return;
      const a = "          // Normalize only the fresh owned canvas's native defaults, before the";
      assert.equal(source.split(a).length, 2);
      return {
        code: source.replace(
          a,
          "          globalThis.__profileNativeFresh?.(input.nativeTransformLifetime?.limits?.visits);\n" +
            a,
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
      plugins: [...(profile ? [profile.plugin] : []), sideband],
      server: { host: "127.0.0.1", port: 0 },
    });
    await server.listen();
    browser = await chromium.launch({ headless: true });
    const p = await browser.newPage(),
      origin = server.resolvedUrls.local[0];
    let external = 0,
      writes = 0;
    await p.route("**/*", (r) => {
      const q = r.request(),
        u = new URL(q.url());
      if (q.method() !== "GET") {
        writes++;
        return r.abort();
      }
      if (u.origin !== new URL(origin).origin) {
        external++;
        return r.abort();
      }
      if (u.pathname === "/")
        return r.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public normal reader profile</title>",
        });
      if (u.pathname === "/api/trace/files")
        return r.fulfill({ contentType: "application/pdf", body: bytes });
      return r.continue();
    });
    await p.goto(origin);
    const result = await p.evaluate(
      async ({ size, hash }) => {
        globalThis.__nativeFresh = [];
        globalThis.__profileNativeFresh = (n) => globalThis.__nativeFresh.push(n);
        const B = await import("/lib/trace/record-extract/browser.ts");
        const s = B.browserRecordSession("public-student", {
          id: "public-file",
          bytes: size,
          contentType: "application/pdf",
          sha256: hash,
        });
        let accepted = false,
          code;
        try {
          await s.read({
            studentId: "public-student",
            attachmentId: "public-file",
            sha256: hash,
            extractorVersion: "TRACE-extract-2",
            layoutVersion: "TRACE-auto-2",
            curriculum: 2022,
          });
          accepted = true;
        } catch (e) {
          code = String(e.message).match(/\[([A-Z_]+)\]/)?.[1] ?? "PUBLIC_READ_REFUSED";
        } finally {
          await s.destroy();
        }
        return { fresh: globalThis.__nativeFresh, accepted, code };
      },
      { size: bytes.length, hash },
    );
    assert.ok(
      result.fresh.length > 0,
      "actual normal-reader bridge->glyph native construction reached",
    );
    assert.ok(
      result.fresh.every((n) => n === (profile ? 64000000 : 32000000)),
      "native profile request delivered through actual pipeline",
    );
    assert.equal(external, 0);
    assert.equal(writes, 0);
    profile?.assertAllTargetsLoaded();
    console.log(
      JSON.stringify({
        normalReaderProfile: result,
        privateData: false,
        fieldReconciliation: false,
        profileManifest: profile?.getManifest(),
      }),
    );
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cache, { recursive: true, force: true });
  }
});
