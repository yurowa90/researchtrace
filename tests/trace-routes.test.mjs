import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, randomUUID, createHash } from "node:crypto";
import { traceHarness } from "./trace-script-harness.mjs";
import { fixture } from "./trace-fixture.mjs";
import { randomKey, seal } from "../lib/trace/crypto.ts";
import { GET as start } from "../app/api/trace/auth/start/route.ts";
import { GET as callback } from "../app/api/trace/auth/callback/route.ts";
import { POST as finish } from "../app/api/trace/auth/finish/route.ts";
import { POST as logout } from "../app/api/trace/auth/logout/route.ts";
import { GET as school, POST as save } from "../app/api/trace/school/route.ts";
import { GET as library, POST as libraryWrite } from "../app/api/trace/library/route.ts";

test("actual route handlers connect OAuth, pending/session cookies, signed storage, protected APIs and logout", async () => {
  const h = traceHarness(),
    f = await fixture(h.store),
    s = await f.register("route-student");
  const origin = "https://trace.example.test",
    clientId = "route.apps.googleusercontent.com",
    endpoint = "https://script.google.com/macros/s/abcdefghijklmnopqrstuvwx/exec";
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: clientId,
    TRACE_GOOGLE_CLIENT_SECRET: "fixture-client-secret",
    TRACE_SCHOOL_GOOGLE_ENDPOINT: endpoint,
    TRACE_SCHOOL_GOOGLE_SECRET: h.config.secret,
    TRACE_SCHOOL_STORAGE_ID: h.config.spreadsheetId,
  });
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 }),
    jwk = { ...publicKey.export({ format: "jwk" }), kid: "fixture-key", alg: "RS256", use: "sig" };
  let googleURL,
    exchanged = false;
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url) === endpoint) {
      const envelope = JSON.parse(init.body);
      assert.ok(envelope.signature);
      return Response.json(
        JSON.parse(h.context.doPost({ postData: { contents: init.body } }).text),
      );
    }
    if (String(url) === "https://www.googleapis.com/oauth2/v3/certs") {
      assert.equal(init.redirect, "manual");
      return Response.json({ keys: [jwk] });
    }
    if (String(url) === "https://oauth2.googleapis.com/token") {
      assert.equal(init.redirect, "manual");
      assert.equal(exchanged, false);
      exchanged = true;
      const body = new URLSearchParams(init.body);
      assert.equal(body.get("code"), "fixture-code");
      assert.equal(
        createHash("sha256").update(body.get("code_verifier")).digest("base64url"),
        googleURL.searchParams.get("code_challenge"),
      );
      const head = Buffer.from(JSON.stringify({ alg: "RS256", kid: jwk.kid })).toString(
        "base64url",
      );
      const payload = Buffer.from(
        JSON.stringify({
          iss: "https://accounts.google.com",
          aud: clientId,
          exp: Date.now() / 1000 + 3600,
          iat: Date.now() / 1000,
          nonce: googleURL.searchParams.get("nonce"),
          email_verified: true,
          email: s.account.email,
          sub: "route-student-sub",
        }),
      ).toString("base64url");
      return Response.json({
        id_token:
          head +
          "." +
          payload +
          "." +
          sign("RSA-SHA256", Buffer.from(head + "." + payload), privateKey).toString("base64url"),
      });
    }
    throw Error("Unexpected external request");
  };
  const getCookie = (r, name) =>
    r.headers
      .getSetCookie()
      .find((v) => v.startsWith(name + "="))
      .split(";")[0];
  const req = (path, cookie = "", body) =>
    new Request(
      origin + path,
      body
        ? {
            method: "POST",
            headers: { origin, cookie, "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : { headers: { cookie } },
    );
  try {
    const begin = await start(req("/api/trace/auth/start?role=student"));
    assert.equal(begin.status, 302);
    googleURL = new URL(begin.headers.get("location"));
    const authCookie = getCookie(begin, "__Host-trace-oauth");
    const returned = await callback(
      req(
        "/api/trace/auth/callback?code=fixture-code&state=" + googleURL.searchParams.get("state"),
        authCookie,
      ),
    );
    assert.equal(returned.status, 303);
    assert.equal(new URL(returned.headers.get("location")).searchParams.get("verify"), "student");
    const pending = getCookie(returned, "__Host-trace-pending");
    assert.equal((await school(req("/api/trace/school", pending))).status, 401);
    const credentials = {
      name: s.account.name,
      number: s.student.number,
      birthDate: "2010-01-02",
      key: s.key,
    };
    const completed = await finish(req("/api/trace/auth/finish", pending, credentials));
    assert.equal(completed.status, 200);
    assert.match(completed.headers.getSetCookie().join("\n"), /Secure; HttpOnly; SameSite=Lax/);
    const session = getCookie(completed, "__Host-trace-session");
    const view = await school(req("/api/trace/school?student=" + s.student.id, session));
    assert.equal(view.status, 200);
    assert.equal((await view.json()).viewer.role, "student");
    const saved = await save(
      req("/api/trace/school", session, {
        requestId: randomUUID(),
        action: "saveEntry",
        viewerId: s.account.id,
        input: {
          studentId: s.student.id,
          revision: 0,
          kind: "plan",
          title: "연구 질문",
          body: "관찰하고 비교한다.",
          year: 2026,
          sharedWith: [],
        },
      }),
    );
    assert.equal(saved.status, 200);
    assert.equal((await library(req("/api/trace/library", session))).status, 200);
    assert.equal(
      (
        await libraryWrite(
          req("/api/trace/library", session, { action: "scan-start", id: randomUUID() }),
        )
      ).status,
      403,
    );
    assert.notEqual(
      (await finish(req("/api/trace/auth/finish", pending, credentials))).status,
      200,
    );
    const ended = await logout(req("/api/trace/auth/logout", session, {}));
    assert.equal(ended.status, 200);
    assert.equal((await school(req("/api/trace/school", session))).status, 401);
    assert.equal((await library(req("/api/trace/library", session))).status, 401);
  } finally {
    globalThis.fetch = original;
  }
});

const callbackOrigin = "https://trace.example.test";
const callbackClientId = "callback.apps.googleusercontent.com";
const callbackEndpoint = "https://script.google.com/macros/s/abcdefghijklmnopqrstuvwx/exec";
const callbackEmail = "private-admin@goedu.kr";
const callbackDetail = "provider-private-error-do-not-reflect";
const callbackKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const callbackJwk = {
  ...callbackKeys.publicKey.export({ format: "jwk" }),
  kid: "callback-key",
  alg: "RS256",
  use: "sig",
};

async function callbackFixture() {
  const secret = randomKey(),
    clientSecret = randomKey(),
    bridgeSecret = randomKey();
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: callbackOrigin,
    TRACE_AUTH_SECRET: secret,
    TRACE_GOOGLE_CLIENT_ID: callbackClientId,
    TRACE_GOOGLE_CLIENT_SECRET: clientSecret,
    TRACE_SCHOOL_GOOGLE_ENDPOINT: callbackEndpoint,
    TRACE_SCHOOL_GOOGLE_SECRET: bridgeSecret,
    TRACE_SCHOOL_STORAGE_ID: "callback-school-spreadsheet-0001",
  });
  const state = {
    state: randomKey(),
    nonce: randomKey(),
    verifier: randomKey(),
    role: "teacher",
    expires: Date.now() + 600000,
  };
  const sealed = await seal(secret, "oauth", state),
    code = "private-authorization-code";
  const jwt = (claims = {}) => {
    const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: callbackJwk.kid })).toString(
      "base64url",
    );
    const payload = Buffer.from(
      JSON.stringify({
        iss: "https://accounts.google.com",
        aud: callbackClientId,
        exp: Date.now() / 1000 + 3600,
        iat: Date.now() / 1000,
        nonce: state.nonce,
        email_verified: true,
        email: callbackEmail,
        hd: "goedu.kr",
        sub: "private-google-subject",
        ...claims,
      }),
    ).toString("base64url");
    return (
      header +
      "." +
      payload +
      "." +
      sign("RSA-SHA256", Buffer.from(header + "." + payload), callbackKeys.privateKey).toString(
        "base64url",
      )
    );
  };
  const token = jwt();
  const request = (query = new URLSearchParams({ state: state.state, code }), oauth = sealed) =>
    new Request(callbackOrigin + "/api/trace/auth/callback?" + query, {
      headers: {
        cookie:
          (oauth ? "__Host-trace-oauth=" + oauth + "; " : "") +
          "__Host-trace-pending=stale-pending-credential",
      },
    });
  const assertFailure = async (response, reason) => {
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "/school?login=failed&reason=" + reason);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    assert.deepEqual(
      response.headers.getSetCookie().sort(),
      [
        "__Host-trace-oauth=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0",
        "__Host-trace-pending=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0",
      ].sort(),
    );
    const body = await response.text();
    assert.equal(body, "");
    const wire = JSON.stringify([...response.headers]) + body;
    for (const value of [
      secret,
      clientSecret,
      bridgeSecret,
      sealed,
      state.state,
      state.nonce,
      state.verifier,
      code,
      token,
      callbackEmail,
      callbackDetail,
      "private-google-subject",
      "stale-pending-credential",
    ])
      assert.ok(!wire.includes(value), "Failure response must not contain private callback data");
  };
  return { secret, state, sealed, code, jwt, token, request, assertFailure };
}

test("callback state failures clear both cookies before any token or storage request", async () => {
  const f = await callbackFixture(),
    original = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    throw Error(callbackDetail);
  };
  try {
    const expired = await seal(f.secret, "oauth", { ...f.state, expires: Date.now() - 1 });
    for (const [query, oauth] of [
      [undefined, ""],
      [undefined, expired],
      [new URLSearchParams({ state: "mismatched-state", code: f.code }), f.sealed],
      [new URLSearchParams({ code: f.code }), f.sealed],
      [new URLSearchParams({ state: f.state.state }), f.sealed],
      [
        new URLSearchParams([
          ["state", f.state.state],
          ["state", f.state.state],
          ["code", f.code],
        ]),
        f.sealed,
      ],
      [
        new URLSearchParams([
          ["state", f.state.state],
          ["code", f.code],
          ["code", f.code],
        ]),
        f.sealed,
      ],
      [
        new URLSearchParams({ state: f.state.state, code: f.code, error: callbackDetail }),
        f.sealed,
      ],
      [
        new URLSearchParams({
          state: f.state.state,
          code: f.code,
          iss: "https://untrusted.example.test",
        }),
        f.sealed,
      ],
    ])
      await f.assertFailure(await callback(f.request(query, oauth)), "state");
    assert.equal(requests, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test("callback token exchange failures expose fixed allowlisted reasons without provider details or downstream access", async () => {
  const f = await callbackFixture(),
    original = globalThis.fetch;
  try {
    for (const [failure, reason] of [
      [
        () =>
          Response.json(
            { error: "invalid_client", error_description: callbackDetail, email: callbackEmail },
            { status: 401 },
          ),
        "exchange_invalid_client",
      ],
      [
        () =>
          Response.json(
            { error: "invalid_grant", error_description: callbackDetail, id_token: f.token },
            { status: 400 },
          ),
        "exchange_invalid_grant",
      ],
      [
        () =>
          Response.json(
            { error: "invalid_request", error_description: callbackDetail, email: callbackEmail },
            { status: 400 },
          ),
        "exchange_invalid_request",
      ],
      [
        () =>
          Response.json(
            { error: callbackDetail, error_description: callbackEmail },
            { status: 400 },
          ),
        "exchange_response",
      ],
      [
        () => Response.json({ error: "invalid_grant&email=" + callbackEmail }, { status: 400 }),
        "exchange_response",
      ],
      [
        () => {
          throw Error(callbackDetail + " " + callbackEmail);
        },
        "exchange_network",
      ],
      [() => new Response(callbackDetail), "exchange_response"],
      [() => new Response(callbackDetail, { status: 502 }), "exchange_response"],
      [() => Response.json({ access_token: f.token }), "exchange_response"],
      [
        () => Response.json({ error: "invalid_client", error_description: callbackDetail }),
        "exchange_response",
      ],
      [() => Response.json(null, { status: 400 }), "exchange_response"],
      [() => Response.json("invalid_grant", { status: 400 }), "exchange_response"],
      [() => new Response(" ".repeat(32001)), "exchange_response"],
      [
        () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.error(Error(callbackDetail));
              },
            }),
          ),
        "exchange_response",
      ],
    ]) {
      let requests = 0;
      globalThis.fetch = async (url) => {
        assert.equal(String(url), "https://oauth2.googleapis.com/token");
        requests++;
        return failure();
      };
      await f.assertFailure(await callback(f.request()), reason);
      assert.equal(requests, 1);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("callback refuses token endpoint redirects without forwarding code or client credentials", async () => {
  const f = await callbackFixture(),
    original = globalThis.fetch;
  try {
    for (const status of [302, 307]) {
      const requests = [];
      globalThis.fetch = async (url, init) => {
        requests.push({ url: String(url), init });
        return Response.json(
          { id_token: f.token },
          { status, headers: { Location: "https://untrusted.example.test/token" } },
        );
      };
      await f.assertFailure(await callback(f.request()), "exchange_response");
      assert.equal(requests.length, 1);
      assert.equal(requests[0].url, "https://oauth2.googleapis.com/token");
      assert.equal(requests[0].init.redirect, "manual");
      assert.equal(requests[0].init.method, "POST");
      assert.equal(new URLSearchParams(requests[0].init.body).get("code"), f.code);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("callback invalid Google identity claims and signatures remain identity failures without storage access", async () => {
  const f = await callbackFixture(),
    original = globalThis.fetch;
  try {
    for (const token of [
      f.jwt({ nonce: "wrong-nonce" }),
      f.jwt({ email_verified: false }),
      f.token.slice(0, f.token.lastIndexOf(".") + 1) + "AAAA",
    ]) {
      let exchanges = 0,
        storageRequests = 0;
      globalThis.fetch = async (url) => {
        if (String(url) === "https://oauth2.googleapis.com/token") {
          exchanges++;
          return Response.json({ id_token: token });
        }
        if (String(url) === "https://www.googleapis.com/oauth2/v3/certs")
          return Response.json({ keys: [callbackJwk] });
        storageRequests++;
        throw Error(callbackDetail);
      };
      await f.assertFailure(await callback(f.request()), "identity");
      assert.equal(exchanges, 1);
      assert.equal(storageRequests, 0);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("callback separates denied pending access from storage failures on pending reads and writes", async () => {
  const f = await callbackFixture(),
    original = globalThis.fetch;
  try {
    for (const [failure, reason, expectedOperations] of [
      ["unregistered", "access", ["trace.get", "trace.getMany"]],
      ["forbidden", "access", ["trace.get"]],
      ["read-unavailable", "storage", ["trace.get", "trace.get"]],
      ["write-unavailable", "storage", ["trace.get", "trace.getMany", "trace.commit"]],
    ]) {
      const operations = [];
      globalThis.fetch = async (url, init) => {
        if (String(url) === "https://oauth2.googleapis.com/token")
          return Response.json({ id_token: f.token });
        if (String(url) === "https://www.googleapis.com/oauth2/v3/certs")
          return Response.json({ keys: [callbackJwk] });
        assert.equal(String(url), callbackEndpoint);
        const envelope = JSON.parse(init.body),
          payload = JSON.parse(envelope.payload);
        assert.ok(envelope.signature);
        operations.push(payload.operation);
        if (failure === "forbidden")
          return Response.json({
            ok: false,
            code: "FORBIDDEN",
            error: callbackDetail,
            email: callbackEmail,
          });
        if (failure === "read-unavailable" || payload.operation === "trace.commit")
          return Response.json(
            { ok: false, error: callbackDetail, email: callbackEmail },
            { status: 503 },
          );
        const row = (key) => ({
          key,
          revision: 0,
          value:
            failure === "unregistered" && key === "directory"
              ? { schoolId: "registered-school" }
              : null,
        });
        if (payload.operation === "trace.getMany") {
          assert.deepEqual(payload.data.keys, ["directory", "secure-result/admin-transfer"]);
          return Response.json({ ok: true, data: payload.data.keys.map(row) });
        }
        assert.equal(payload.operation, "trace.get");
        return Response.json({ ok: true, data: row(payload.data.key) });
      };
      await f.assertFailure(await callback(f.request()), reason);
      assert.deepEqual(operations, expectedOperations);
    }
  } finally {
    globalThis.fetch = original;
  }
});
