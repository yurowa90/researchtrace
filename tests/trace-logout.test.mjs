import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";
import { hash } from "../lib/trace/crypto.ts";
import { POST as logout } from "../app/api/trace/auth/logout/route.ts";
import { requestSchoolLogout, logoutMessage } from "../app/school/logout.ts";

const origin = "https://trace.example.test",
  detail = "fixture-private-provider-error";
const cookieNames = ["__Host-trace-session", "__Host-trace-pending", "__Host-trace-oauth"];
async function setup(t, mode = "success") {
  const f = await fixture(),
    requests = [],
    logs = [];
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: "logout.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: "fixture-oauth-secret",
    TRACE_SCHOOL_GOOGLE_ENDPOINT:
      "https://script.google.com/macros/s/fixture-logout-script-0001/exec",
    TRACE_SCHOOL_GOOGLE_SECRET: "fixture-bridge-secret-".repeat(3),
    TRACE_SCHOOL_STORAGE_ID: "fixture-logout-spreadsheet-0001",
  });
  t.mock.method(console, "warn", (...args) => logs.push(args));
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const { operation, data } = JSON.parse(JSON.parse(init.body).payload);
    requests.push(operation);
    if (operation === "trace.get") {
      if (mode === "read-failed") throw new TypeError(detail);
      return Response.json({ ok: true, data: await f.store.get(data.key) });
    }
    assert.equal(operation, "trace.commit");
    if (mode === "commit-failed") throw new TypeError(detail);
    await f.store.commit(data);
    if (mode === "commit-response-lost") throw new TypeError(detail);
    return Response.json({ ok: true, data: { committed: true } });
  });
  const request = (headers = {}, token = f.adminToken) =>
    new Request(origin + "/api/trace/auth/logout", {
      method: "POST",
      headers: {
        origin,
        cookie: cookieNames
          .map((name, i) => name + "=" + (i === 0 ? token : "fixture-stale-auth"))
          .join("; "),
        ...headers,
      },
    });
  return { ...f, requests, logs, request };
}
async function assertLocalLogout(response, revocationConfirmed) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.deepEqual(await response.json(), { ok: true, cookiesCleared: true, revocationConfirmed });
  assert.deepEqual(
    response.headers.getSetCookie().sort(),
    cookieNames.map((name) => name + "=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0").sort(),
  );
}

test("logout revokes the server session and clears all three browser auth cookies", async (t) => {
  const f = await setup(t);
  await assertLocalLogout(await logout(f.request()), true);
  assert.deepEqual(f.requests, ["trace.get", "trace.commit"]);
  await assert.rejects(f.auth.session(f.adminToken), (error) => error.status === 401);
});

test("logout clears browser cookies when session reads or revocation writes fail without claiming server success", async (t) => {
  for (const mode of ["read-failed", "commit-failed", "commit-response-lost"])
    await t.test(mode, async (t) => {
      const f = await setup(t, mode),
        response = await logout(f.request()),
        wire = await response.clone().text();
      await assertLocalLogout(response, false);
      assert.equal(wire.includes(detail), false);
      assert.equal(wire.includes(f.adminToken), false);
      assert.equal(wire.includes(f.secret), false);
      assert.deepEqual(
        f.requests,
        mode === "read-failed" ? ["trace.get", "trace.get"] : ["trace.get", "trace.commit"],
      );
      const session = await f.store.get("session/" + (await hash(f.adminToken)));
      assert.equal(session.value.revoked, mode === "commit-response-lost");
      assert.equal(JSON.stringify(f.logs).includes(detail), false);
    });
});

test("logout rejects cross-origin or missing-origin requests without clearing cookies or contacting storage", async (t) => {
  const f = await setup(t);
  for (const headers of [
    { origin: "https://other.example.test" },
    { origin: "" },
    { "sec-fetch-site": "cross-site" },
  ]) {
    const response = await logout(f.request(headers));
    assert.equal(response.status, 403);
    assert.deepEqual(response.headers.getSetCookie(), []);
  }
  const differentHost = new Request("https://other.example.test/api/trace/auth/logout", {
    method: "POST",
    headers: { origin, cookie: "__Host-trace-session=" + f.adminToken },
  });
  const response = await logout(differentHost);
  assert.equal(response.status, 403);
  assert.deepEqual(response.headers.getSetCookie(), []);
  assert.deepEqual(f.requests, []);
  assert.equal((await f.auth.session(f.adminToken)).id, f.admin.id);
});

test("logout without a usable cookie clears stale browser state without inventing a remote revocation confirmation", async (t) => {
  const f = await setup(t);
  for (const token of ["", "malformed-token"])
    await assertLocalLogout(await logout(f.request({}, token)), false);
  assert.deepEqual(f.requests, []);
});

test("logout UI helper distinguishes confirmed cookie clearing from network and untrusted-response failures without retrying writes", async (t) => {
  for (const [name, respond, expected] of [
    [
      "complete",
      () => Response.json({ ok: true, cookiesCleared: true, revocationConfirmed: true }),
      { cookiesCleared: true, revocationConfirmed: true },
    ],
    [
      "local only",
      () => Response.json({ ok: true, cookiesCleared: true, revocationConfirmed: false }),
      { cookiesCleared: true, revocationConfirmed: false },
    ],
    [
      "missing response",
      () => {
        throw Error(detail);
      },
      { cookiesCleared: false, revocationConfirmed: false },
    ],
    [
      "HTTP denial",
      () => Response.json({ error: detail }, { status: 403 }),
      { cookiesCleared: false, revocationConfirmed: false },
    ],
    [
      "invalid body",
      () => new Response(detail),
      { cookiesCleared: false, revocationConfirmed: false },
    ],
    ["null body", () => Response.json(null), { cookiesCleared: false, revocationConfirmed: false }],
    [
      "unconfirmed cookies",
      () => Response.json({ ok: true, revocationConfirmed: true }),
      { cookiesCleared: false, revocationConfirmed: false },
    ],
  ])
    await t.test(name, async () => {
      let count = 0;
      const result = await requestSchoolLogout(async (url, init) => {
        count++;
        assert.equal(url, "/api/trace/auth/logout");
        assert.equal(init.method, "POST");
        assert.equal(init.redirect, "error");
        assert.equal(init.credentials, "same-origin");
        return respond();
      });
      assert.deepEqual(result, expected);
      assert.equal(count, 1);
      assert.equal(logoutMessage(result).includes(detail), false);
      if (!result.cookiesCleared)
        assert.match(
          logoutMessage(result),
          /화면의 개인정보는 지웠지만 로그아웃 완료를 확인하지 못했습니다/,
        );
      else if (!result.revocationConfirmed)
        assert.match(logoutMessage(result), /서버의 세션 종료는 확인하지 못했습니다/);
    });
});
