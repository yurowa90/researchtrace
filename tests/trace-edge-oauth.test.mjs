import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";

// Exercise workerd's RequestInit and crypto implementation, which Node fetch
// mocks cannot validate. Wrangler supplies the matching runtime and bundler.
const requireWrangler = createRequire(import.meta.resolve("wrangler"));
const { Miniflare, Response: EdgeResponse } = requireWrangler("miniflare");
const { build } = requireWrangler("esbuild");
const root = fileURLToPath(new URL("../", import.meta.url));
const origin = "https://trace.example.test";
const clientId = "edge-test.apps.googleusercontent.com";
const endpoint = "https://script.google.com/macros/s/edge-test-script-00001/exec";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "edge-test", alg: "RS256", use: "sig" };

const bundle = await build({
  stdin: {
    contents: `
      import { GET as start } from './app/api/trace/auth/start/route.ts';
      import { GET as callback } from './app/api/trace/auth/callback/route.ts';
      export default { fetch(request) {
        return new URL(request.url).pathname.endsWith('/start') ? start(request) : callback(request);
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
  external: ["cloudflare:workers", "node:*"],
  logLevel: "silent",
});

function jwt(nonce, identity) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: jwk.kid })).toString("base64url");
  const claims = Buffer.from(
    JSON.stringify({
      iss: "https://accounts.google.com",
      aud: clientId,
      iat: now,
      exp: now + 3600,
      nonce,
      email_verified: true,
      ...identity,
    }),
  ).toString("base64url");
  const message = header + "." + claims;
  return message + "." + sign("RSA-SHA256", Buffer.from(message), privateKey).toString("base64url");
}

async function scenario(t, mode) {
  const harness = traceHarness();
  const f = await fixture(harness.store);
  const teacher = await f.register("edge-teacher", "teacher");
  const identity = { sub: "edge-google-subject", email: teacher.account.email, hd: "goedu.kr" };
  const calls = [];
  const unexpected = [];
  let nonce, challenge;
  const runtime = new Miniflare({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-05-15",
    compatibilityFlags: ["nodejs_compat"],
    bindings: {
      TRACE_AUTH_MODE: "google",
      TRACE_PUBLIC_ORIGIN: origin,
      TRACE_AUTH_SECRET: f.secret,
      TRACE_GOOGLE_CLIENT_ID: clientId,
      TRACE_GOOGLE_CLIENT_SECRET: "synthetic-oauth-secret",
      TRACE_SCHOOL_GOOGLE_ENDPOINT: endpoint,
      TRACE_SCHOOL_GOOGLE_SECRET: harness.config.secret,
      TRACE_SCHOOL_STORAGE_ID: harness.config.spreadsheetId,
    },
    // This service replaces ALL outgoing network access. Never fall through to
    // native fetch, even for Google or a redirected URL.
    outboundService: async (request) => {
      const url = new URL(request.url);
      calls.push(url.origin + url.pathname);
      if (request.url === "https://oauth2.googleapis.com/token") {
        assert.equal(request.method, "POST");
        const form = new URLSearchParams(await request.text());
        assert.equal(form.get("client_id"), clientId);
        assert.equal(form.get("client_secret"), "synthetic-oauth-secret");
        assert.equal(form.get("redirect_uri"), origin + "/api/trace/auth/callback");
        assert.equal(form.get("code"), "synthetic-single-use-code");
        assert.equal(
          createHash("sha256").update(form.get("code_verifier")).digest("base64url"),
          challenge,
        );
        const token = jwt(nonce, identity);
        return new EdgeResponse(
          JSON.stringify({
            id_token:
              mode === "bad-signature"
                ? token.slice(0, token.lastIndexOf(".") + 1) + "AAAA"
                : token,
          }),
          {
            status: mode === "token-redirect" ? 302 : 200,
            headers:
              mode === "token-redirect" ? { Location: "https://foreign.example.test/token" } : {},
          },
        );
      }
      if (request.url === "https://www.googleapis.com/oauth2/v3/certs") {
        assert.equal(request.method, "GET");
        return new EdgeResponse(JSON.stringify({ keys: [jwk] }), {
          status: mode === "jwks-redirect" ? 302 : 200,
          headers:
            mode === "jwks-redirect" ? { Location: "https://foreign.example.test/certs" } : {},
        });
      }
      if (request.url === endpoint) {
        assert.equal(request.method, "POST");
        // Real Apps Script handler checks the Worker's HMAC and durable CAS.
        const result = harness.context.doPost({ postData: { contents: await request.text() } });
        return new EdgeResponse(result.text, { headers: { "Content-Type": "application/json" } });
      }
      unexpected.push(url.origin);
      return new EdgeResponse("Network access denied by offline test", { status: 502 });
    },
  });
  t.after(() => runtime.dispose());

  const start = await runtime.dispatchFetch(origin + "/api/trace/auth/start?role=teacher", {
    redirect: "manual",
  });
  assert.equal(start.status, 302);
  assert.equal(calls.length, 0, "OAuth start must not contact Google or storage");
  const consent = new URL(start.headers.get("location"));
  assert.equal(consent.origin, "https://accounts.google.com");
  assert.equal(consent.searchParams.get("scope"), "openid email");
  assert.equal(consent.searchParams.get("code_challenge_method"), "S256");
  nonce = consent.searchParams.get("nonce");
  challenge = consent.searchParams.get("code_challenge");
  assert.ok(nonce && challenge);
  const cookie = start.headers.get("set-cookie");
  assert.match(
    cookie,
    /__Host-trace-oauth=.+; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=600/,
  );
  const query = new URLSearchParams({
    state: consent.searchParams.get("state"),
    code: "synthetic-single-use-code",
  });
  const callback = await runtime.dispatchFetch(origin + "/api/trace/auth/callback?" + query, {
    headers: { Cookie: cookie.split(";")[0] },
    redirect: "manual",
  });
  assert.equal(callback.status, 303);
  assert.deepEqual(unexpected, [], "No credential or request may follow a foreign redirect");
  assert.equal(callback.headers.get("cache-control"), "no-store");
  assert.equal(callback.headers.get("referrer-policy"), "no-referrer");
  if (mode === "success") {
    assert.equal(callback.headers.get("location"), origin + "/school?verify=teacher");
    const pendingCookie = callback.headers
      .getSetCookie()
      .find((value) => value.startsWith("__Host-trace-pending="));
    assert.match(pendingCookie, /; Secure; HttpOnly; SameSite=Lax; Max-Age=600/);
    const pendingToken = pendingCookie.split(";")[0].slice("__Host-trace-pending=".length);
    const key = "pending/" + createHash("sha256").update(pendingToken).digest("base64url");
    const pending = await harness.store.get(key);
    assert.deepEqual(pending.value.identity, identity);
    assert.equal(pending.value.role, "teacher");
    assert.ok(
      calls.includes(endpoint),
      "Successful authentication must persist a signed pending identity",
    );
  } else {
    assert.equal(
      callback.headers.get("location"),
      "/school?login=failed&reason=" +
        (mode === "token-redirect" ? "exchange_response" : "identity"),
    );
    assert.ok(callback.headers.getSetCookie().every((value) => value.includes("Max-Age=0")));
    assert.deepEqual(
      calls,
      mode === "token-redirect"
        ? ["https://oauth2.googleapis.com/token"]
        : ["https://oauth2.googleapis.com/token", "https://www.googleapis.com/oauth2/v3/certs"],
    );
  }
}

test("workerd completes Google OAuth with PKCE, RSA verification and signed pending storage", (t) =>
  scenario(t, "success"));
test("workerd rejects token endpoint redirects without forwarding credentials", (t) =>
  scenario(t, "token-redirect"));
test("workerd rejects Google signing-key redirects without following them", (t) =>
  scenario(t, "jwks-redirect"));
test("workerd rejects an invalid RSA signature before any storage request", (t) =>
  scenario(t, "bad-signature"));
