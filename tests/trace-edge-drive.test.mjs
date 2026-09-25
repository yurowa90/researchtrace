import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { driveFixture, syntheticToken } from "./trace-drive-fixture.mjs";

const requireWrangler = createRequire(import.meta.resolve("wrangler"));
const { Miniflare, Response: EdgeResponse } = requireWrangler("miniflare");
const { build } = requireWrangler("esbuild");
const root = fileURLToPath(new URL("../", import.meta.url));
const credentials = {
  clientId: "edge-drive.apps.googleusercontent.com",
  clientSecret: "synthetic-client-secret",
  refreshToken: "synthetic-refresh-token",
};
const config = driveFixture().config;
const bundle = await build({
  stdin: {
    contents: `
      import { createOwnerTokenProvider, DirectDriveClient } from './lib/trace/drive.ts';
      const credentials = ${JSON.stringify(credentials)};
      const config = ${JSON.stringify(config)};
      const token = createOwnerTokenProvider(credentials);
      const legacyFetch = (url, init) => fetch(url, { ...init, redirect: 'error' });
      export default { async fetch(request) {
        const action = new URL(request.url).pathname;
        try {
          if (action === '/legacy-token') {
            await createOwnerTokenProvider(credentials, legacyFetch)();
            return Response.json({ unexpected: true });
          }
          if (action === '/legacy-read') {
            await new DirectDriveClient(config, async () => 'synthetic-token', legacyFetch).getSourceMetadata('source-file-0001');
            return Response.json({ unexpected: true });
          }
          if (action === '/token') {
            const first = await token(), second = await token();
            return Response.json({ tokenVerified: first === ${JSON.stringify(syntheticToken)}, cacheReused: first === second });
          }
          const drive = new DirectDriveClient(config, token).forRequest();
          if (action === '/upload') {
            const bytes = new Uint8Array(await request.arrayBuffer());
            const uploaded = await drive.uploadPDF('edge-synthetic-record', bytes);
            const read = await drive.readFile(uploaded.id, { scope: 'records', sha256: uploaded.sha256 });
            return Response.json({ bytes: read.bytes.length, sha256: read.sha256 });
          }
          const metadata = await drive.getSourceMetadata('source-file-0001');
          return Response.json({ bytes: metadata.bytes, privateSourceVerified: metadata.parentId === config.references });
        } catch (error) { return Response.json({ code: error.code || 'unexpected' }, { status: 503 }); }
      }};
    `,
    resolveDir: root,
    loader: "ts",
  },
  absWorkingDir: root,
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  logLevel: "silent",
});

async function fixture(t, redirectAt, redirectStatus = 302) {
  const f = driveFixture(),
    calls = [],
    foreign = [];
  const runtime = new Miniflare({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-05-15",
    compatibilityFlags: ["nodejs_compat"],
    // Replace every outgoing request, including unexpected/redirected targets.
    // No branch invokes native fetch or accesses Google credentials.
    outboundService: async (request) => {
      const url = new URL(request.url);
      calls.push({ host: url.hostname, path: url.pathname, method: request.method });
      const redirect = () =>
        new EdgeResponse(null, {
          status: redirectStatus,
          headers: { Location: "https://foreign.example.test/credential-sink" },
        });
      if (request.url === "https://oauth2.googleapis.com/token") {
        assert.equal(request.method, "POST");
        const form = new URLSearchParams(await request.text());
        assert.equal(form.get("grant_type"), "refresh_token");
        assert.equal(form.get("client_id"), credentials.clientId);
        assert.equal(form.get("client_secret"), credentials.clientSecret);
        assert.equal(form.get("refresh_token"), credentials.refreshToken);
        if (redirectAt === "token") return redirect();
        return new EdgeResponse(
          JSON.stringify({ access_token: syntheticToken, token_type: "Bearer", expires_in: 3600 }),
        );
      }
      if (url.hostname !== "www.googleapis.com") {
        foreign.push(url.hostname);
        return new EdgeResponse("Offline test blocks unexpected targets", { status: 502 });
      }
      assert.equal(request.headers.get("authorization"), "Bearer " + syntheticToken);
      if (redirectAt === "read") return redirect();
      if (redirectAt === "write" && request.method === "POST") return redirect();
      if (redirectAt === "upload" && request.method === "PUT") return redirect();
      const response = await f.fetcher(request.url, {
        // The service-binding Request is reconstructed by Miniflare. Its
        // redirect member is not the original Worker's fetch option; the
        // redirect scenarios below verify that option through actual behavior.
        method: request.method,
        redirect: "manual",
        credentials: "omit",
        signal: new AbortController().signal,
        headers: { Authorization: request.headers.get("authorization") },
        ...(request.method === "PUT"
          ? { body: new Uint8Array(await request.arrayBuffer()) }
          : request.method === "POST"
            ? { body: await request.text() }
            : {}),
      });
      return new EdgeResponse(await response.arrayBuffer(), {
        status: response.status,
        headers: Object.fromEntries(response.headers),
      });
    },
  });
  t.after(() => runtime.dispose());
  return { runtime, calls, foreign, f };
}

test("workerd reproduces the former redirect:error failure before owner refresh or Drive network I/O", async (t) => {
  const f = await fixture(t);
  for (const [path, code] of [
    ["/legacy-token", "AUTH_REQUIRED"],
    ["/legacy-read", "UNAVAILABLE"],
  ]) {
    const response = await f.runtime.dispatchFetch("https://worker.example.test" + path);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { code });
  }
  assert.deepEqual(f.calls, []);
});

test("workerd refreshes and caches the owner token with actual RequestInit handling", async (t) => {
  const f = await fixture(t);
  const response = await f.runtime.dispatchFetch("https://worker.example.test/token");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { tokenVerified: true, cacheReused: true });
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.foreign, []);
});

test("workerd verifies private Drive metadata after owner refresh", async (t) => {
  const f = await fixture(t);
  const response = await f.runtime.dispatchFetch("https://worker.example.test/read");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).privateSourceVerified, true);
  assert.equal(f.calls.filter((call) => call.host === "oauth2.googleapis.com").length, 1);
  assert.ok(f.calls.some((call) => call.path.endsWith("/permissions")));
  assert.deepEqual(f.foreign, []);
});

test("workerd uploads and verifies 15 MB raw PDF bytes with the owner token and private ACL checks", async (t) => {
  const f = await fixture(t),
    bytes = new Uint8Array(15_000_000).fill(42);
  bytes.set(new TextEncoder().encode("%PDF-1.4\nSYNTHETIC TEST ONLY\n"));
  const response = await f.runtime.dispatchFetch("https://worker.example.test/upload", {
    method: "POST",
    body: bytes,
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("base64url"),
  });
  assert.deepEqual(
    f.calls.filter((call) => call.path.startsWith("/upload/")).map((call) => call.method),
    ["POST", "PUT"],
  );
  assert.equal(f.calls.filter((call) => call.host === "oauth2.googleapis.com").length, 1);
  assert.deepEqual(f.foreign, []);
});

for (const status of [302, 307])
  for (const stage of ["token", "read", "write", "upload"]) {
    test(`workerd rejects ${status} at ${stage} without following or retrying credentials or PDF bytes`, async (t) => {
      const f = await fixture(t, stage, status),
        upload = stage === "write" || stage === "upload";
      const response = await f.runtime.dispatchFetch(
        "https://worker.example.test/" + (upload ? "upload" : stage),
        upload ? { method: "POST", body: "%PDF-1.4\nSYNTHETIC TEST ONLY\n%%EOF" } : {},
      );
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), {
        code: stage === "token" ? "AUTH_REQUIRED" : upload ? "UNKNOWN_WRITE" : "UNAVAILABLE",
      });
      assert.deepEqual(f.foreign, []);
      assert.equal(f.calls.filter((call) => call.host === "oauth2.googleapis.com").length, 1);
      if (stage === "token") assert.equal(f.calls.length, 1);
      if (stage === "read") assert.equal(f.calls.length, 2);
      if (stage === "write")
        assert.deepEqual(
          f.calls.filter((call) => call.path.startsWith("/upload/")).map((call) => call.method),
          ["POST"],
        );
      if (stage === "upload")
        assert.deepEqual(
          f.calls.filter((call) => call.path.startsWith("/upload/")).map((call) => call.method),
          ["POST", "PUT"],
        );
    });
  }
