import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:https";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { chromium } from "playwright";
import "../register.mjs";

const { fixture } = await import("../trace-fixture.mjs");
const { d1Fixture } = await import("../trace-d1-fixture.mjs");
const { GET: start } = await import("../../app/api/trace/auth/start/route.ts");
const { GET: callback } = await import("../../app/api/trace/auth/callback/route.ts");
const { POST: finish } = await import("../../app/api/trace/auth/finish/route.ts");
const { GET: school } = await import("../../app/api/trace/school/route.ts");

// This is an offline HTTPS cookie regression, not a live Google or real-device
// login test. Only Google's consent/token/JWKS boundary is simulated. The app's
// actual route handlers and Chromium cookie jar carry every authentication step.
test(
  "two clean HTTPS browsers complete real auth routes with isolated secure cookies and simultaneous sessions",
  { timeout: 60000 },
  async (t) => {
    const { db, store } = d1Fixture(t),
      f = await fixture(store);
    const savedEnv = { ...globalThis.__portalTestEnv },
      savedFetch = globalThis.fetch;
    const directory = await mkdtemp(join(tmpdir(), "trace-auth-cookie-"));
    let server, browser;
    t.after(async () => {
      await browser?.close();
      if (server) {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
      globalThis.fetch = savedFetch;
      for (const key of Object.keys(globalThis.__portalTestEnv))
        delete globalThis.__portalTestEnv[key];
      Object.assign(globalThis.__portalTestEnv, savedEnv);
      await rm(directory, { recursive: true, force: true });
    });
    const certificate = join(directory, "certificate.pem"),
      tlsKey = join(directory, "key.pem");
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        tlsKey,
        "-out",
        certificate,
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
      ],
      { stdio: "ignore" },
    );
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = {
      ...publicKey.export({ format: "jwk" }),
      kid: "cookie-fixture",
      alg: "RS256",
      use: "sig",
    };
    const clientId = "cookie-fixture.apps.googleusercontent.com",
      clientSecret = "synthetic-cookie-fixture-secret";
    const codes = new Map(),
      serverFailures = [],
      rejectedNetwork = [],
      requests = [];
    let origin,
      providerOrigin,
      exchanges = 0;
    globalThis.fetch = async (target, init) => {
      if (String(target) === "https://www.googleapis.com/oauth2/v3/certs")
        return Response.json({ keys: [jwk] });
      assert.equal(
        String(target),
        "https://oauth2.googleapis.com/token",
        "No other server-side network access is allowed",
      );
      assert.equal(init.method, "POST");
      assert.equal(init.redirect, "manual");
      const body = new URLSearchParams(init.body),
        authorization = codes.get(body.get("code"));
      assert.ok(authorization, "Authorization code is issued locally and is single use");
      codes.delete(body.get("code"));
      assert.equal(body.get("client_id"), clientId);
      assert.equal(body.get("client_secret"), clientSecret);
      assert.equal(body.get("redirect_uri"), origin + "/api/trace/auth/callback");
      assert.equal(
        createHash("sha256").update(body.get("code_verifier")).digest("base64url"),
        authorization.challenge,
      );
      const now = Math.floor(Date.now() / 1000);
      const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: jwk.kid })).toString(
        "base64url",
      );
      const claims = Buffer.from(
        JSON.stringify({
          iss: "https://accounts.google.com",
          aud: clientId,
          exp: now + 3600,
          iat: now,
          nonce: authorization.nonce,
          email_verified: true,
          ...f.adminIdentity,
        }),
      ).toString("base64url");
      const message = header + "." + claims;
      exchanges++;
      return Response.json({
        id_token:
          message +
          "." +
          sign("RSA-SHA256", Buffer.from(message), privateKey).toString("base64url"),
      });
    };
    server = createServer(
      { key: await readFile(tlsKey), cert: await readFile(certificate) },
      async (incoming, outgoing) => {
        try {
          const currentOrigin = "https://" + incoming.headers.host;
          const url = new URL(incoming.url, currentOrigin);
          if (currentOrigin === providerOrigin && url.pathname === "/authorize") {
            assert.equal((incoming.headers.cookie || "").includes("__Host-trace-"), false);
            assert.equal(url.searchParams.get("client_id"), clientId);
            assert.equal(url.searchParams.get("redirect_uri"), origin + "/api/trace/auth/callback");
            const code = randomUUID();
            codes.set(code, {
              nonce: url.searchParams.get("nonce"),
              challenge: url.searchParams.get("code_challenge"),
            });
            const destination =
              origin +
              "/api/trace/auth/callback?" +
              new URLSearchParams({ code, state: url.searchParams.get("state") });
            outgoing.writeHead(200, {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
            });
            outgoing.end(
              '<!doctype html><title>Synthetic Google</title><a href="' +
                destination.replaceAll("&", "&amp;") +
                '">Complete synthetic consent</a>',
            );
            return;
          }
          assert.equal(currentOrigin, origin);
          if (url.pathname === "/school" || url.pathname === "/favicon.ico") {
            outgoing.writeHead(200, {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
            });
            outgoing.end(
              '<!doctype html><title>Cookie regression</title><a href="/api/trace/auth/start?role=auto">Google account</a>',
            );
            return;
          }
          const chunks = [];
          for await (const chunk of incoming) chunks.push(chunk);
          const request = new Request(url, {
            method: incoming.method,
            headers: incoming.headers,
            ...(incoming.method === "POST" ? { body: Buffer.concat(chunks) } : {}),
          });
          requests.push({
            path: url.pathname,
            method: request.method,
            fetchSite: request.headers.get("sec-fetch-site"),
            hasOAuth: (request.headers.get("cookie") || "").includes("__Host-trace-oauth="),
            hasPending: (request.headers.get("cookie") || "").includes("__Host-trace-pending="),
            hasSession: (request.headers.get("cookie") || "").includes("__Host-trace-session="),
          });
          const handler = new Map([
            ["/api/trace/auth/start", start],
            ["/api/trace/auth/callback", callback],
            ["/api/trace/auth/finish", finish],
            ["/api/trace/school", school],
          ]).get(url.pathname);
          assert.ok(handler, "Only listed application routes may be requested");
          const response = await handler(request);
          outgoing.statusCode = response.status;
          for (const [key, value] of response.headers)
            if (key !== "set-cookie") outgoing.setHeader(key, value);
          if (url.pathname === "/api/trace/auth/start") {
            // A Playwright route does not intercept every hop of an HTTP redirect
            // chain. Substitute ONLY the external provider at the HTTPS adapter;
            // preserve the actual app's status, OAuth parameters and Set-Cookie.
            const consent = new URL(response.headers.get("location"));
            assert.equal(
              consent.origin + consent.pathname,
              "https://accounts.google.com/o/oauth2/v2/auth",
            );
            outgoing.setHeader("Location", providerOrigin + "/authorize" + consent.search);
          }
          if (response.headers.getSetCookie().length)
            outgoing.setHeader("Set-Cookie", response.headers.getSetCookie());
          outgoing.end(Buffer.from(await response.arrayBuffer()));
        } catch (error) {
          serverFailures.push(error);
          outgoing.writeHead(500);
          outgoing.end("Synthetic test server failure");
        }
      },
    );
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    origin = "https://127.0.0.1:" + server.address().port;
    providerOrigin = "https://localhost:" + server.address().port;
    Object.assign(globalThis.__portalTestEnv, {
      TRACE_AUTH_MODE: "google",
      TRACE_PUBLIC_ORIGIN: origin,
      TRACE_AUTH_SECRET: f.secret,
      TRACE_GOOGLE_CLIENT_ID: clientId,
      TRACE_GOOGLE_CLIENT_SECRET: clientSecret,
      TRACE_SCHOOL_STORAGE: "d1",
      TRACE_SCHOOL_STORAGE_ID: randomUUID(),
      TRACE_SCHOOL_DB: db,
    });
    // Fail closed for any redirect that might evade request interception. Only
    // these loopback hosts bypass the deliberately unavailable proxy.
    browser = await chromium.launch({
      headless: true,
      proxy: { server: "http://127.0.0.1:9", bypass: "127.0.0.1,localhost" },
    });
    const contexts = await Promise.all([
      browser.newContext({ ignoreHTTPSErrors: true }),
      browser.newContext({
        ignoreHTTPSErrors: true,
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/145.0.0.0 Safari/537.36",
      }),
    ]);
    const pages = [];
    for (const context of contexts) {
      context.on("request", (request) => {
        const url = new URL(request.url());
        if (![origin, providerOrigin].includes(url.origin))
          rejectedNetwork.push(url.origin + url.pathname);
      });
      await context.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if ([origin, providerOrigin].includes(url.origin)) return route.continue();
        rejectedNetwork.push(url.origin + url.pathname);
        return route.abort();
      });
      assert.deepEqual(await context.cookies(), []);
      const page = await context.newPage();
      pages.push(page);
      await page.goto(origin + "/school");
      assert.equal(await page.evaluate(async () => (await fetch("/api/trace/school")).status), 401);
    }
    const secureCookie = async (context, name, lifetime) => {
      const found = (await context.cookies(origin)).find((cookie) => cookie.name === name);
      assert.ok(found, name + " accepted by Chromium");
      assert.equal(found.domain, "127.0.0.1");
      assert.equal(found.path, "/");
      assert.equal(found.secure, true);
      assert.equal(found.httpOnly, true);
      assert.equal(found.sameSite, "Lax");
      assert.ok(
        found.expires > Date.now() / 1000 && found.expires <= Date.now() / 1000 + lifetime + 2,
      );
      assert.equal(
        (await context.cookies(providerOrigin)).some((cookie) =>
          cookie.name.startsWith("__Host-trace-"),
        ),
        false,
      );
      return found.value;
    };
    const sessions = [];
    for (let index = 0; index < pages.length; index++) {
      const page = pages[index],
        context = contexts[index];
      if (index === 1) {
        // A copied post-Google URL carries no identity on another browser.
        await page.goto(origin + "/school?verify=teacher");
        const missing = await page.evaluate(async (key) => {
          const response = await fetch("/api/trace/auth/finish", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ key }),
          });
          return { status: response.status, code: (await response.json()).code };
        }, f.issued.issuedKey);
        assert.deepEqual(missing, { status: 401, code: "LOGIN_GOOGLE_REQUIRED" });
      }
      await page.getByRole("link", { name: "Google account", exact: true }).click();
      assert.deepEqual(serverFailures, []);
      assert.deepEqual(rejectedNetwork, []);
      assert.equal(
        new URL(page.url()).origin + new URL(page.url()).pathname,
        providerOrigin + "/authorize",
      );
      await secureCookie(context, "__Host-trace-oauth", 600);
      await page.getByRole("link", { name: "Complete synthetic consent", exact: true }).click();
      await page.waitForURL(origin + "/school?verify=teacher");
      await secureCookie(context, "__Host-trace-pending", 600);
      assert.equal(
        (await context.cookies(origin)).some((cookie) => cookie.name === "__Host-trace-oauth"),
        false,
      );
      assert.equal(await page.evaluate(() => document.cookie.includes("__Host-trace-")), false);
      const result = await page.evaluate(async (key) => {
        const response = await fetch("/api/trace/auth/finish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key }),
        });
        return { status: response.status, body: await response.json() };
      }, f.issued.issuedKey);
      assert.deepEqual(result, { status: 200, body: { ok: true } });
      sessions.push(await secureCookie(context, "__Host-trace-session", 8 * 3600));
      assert.equal(
        (await context.cookies(origin)).some((cookie) => cookie.name === "__Host-trace-pending"),
        false,
      );
    }
    assert.notEqual(sessions[0], sessions[1]);
    for (const page of pages) {
      await page.reload();
      const result = await page.evaluate(async () => {
        const response = await fetch("/api/trace/school");
        const body = await response.json();
        return { status: response.status, role: body.viewer?.role, id: body.viewer?.id };
      });
      assert.deepEqual(result, { status: 200, role: "admin", id: f.admin.id });
      assert.equal(await page.evaluate(() => document.cookie.includes("__Host-trace-")), false);
    }
    assert.equal(exchanges, 2);
    assert.equal(codes.size, 0);
    assert.equal(
      requests.filter((request) => request.path === "/api/trace/auth/callback" && request.hasOAuth)
        .length,
      2,
    );
    assert.equal(
      requests.filter(
        (request) =>
          request.path === "/api/trace/auth/callback" && request.fetchSite === "cross-site",
      ).length,
      2,
    );
    assert.equal(
      requests.filter((request) => request.path === "/api/trace/auth/finish" && request.hasPending)
        .length,
      2,
    );
    assert.equal(
      requests.filter(
        (request) =>
          request.path === "/api/trace/auth/finish" &&
          request.hasPending &&
          request.fetchSite === "same-origin",
      ).length,
      2,
    );
    assert.equal(
      requests.filter((request) => request.path === "/api/trace/school" && request.hasSession)
        .length,
      2,
    );
    assert.deepEqual(serverFailures, []);
    assert.deepEqual(rejectedNetwork, []);
  },
);
