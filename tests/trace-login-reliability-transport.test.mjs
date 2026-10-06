import test from "node:test";
import assert from "node:assert/strict";
import { fetchGoogleResponse, GoogleResponseError } from "../lib/trace/google-response.ts";

const endpoint = "https://script.google.com/macros/s/synthetic-deployment-0001/exec";
const content =
  "https://script.googleusercontent.com/macros/echo?user_content_key=synthetic-private-token";
const envelope = JSON.stringify({
  payload: "synthetic-private-payload",
  signature: "synthetic-private-signature",
});
const redirect = (location, status = 302) =>
  new Response("synthetic-private-body", { status, headers: { Location: location } });
const REASONS = ["endpoint", "status", "location", "loop", "hop_limit", "network", "aborted"];

async function reject(t, respond, { url = endpoint, abort = false, tick = 0 } = {}) {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const controller = new AbortController();
  let n = 0;
  t.mock.method(globalThis, "fetch", async () => {
    n++;
    if (tick) t.mock.timers.tick(tick);
    return respond(n);
  });
  if (abort) controller.abort(new Error("synthetic-private-abort"));
  try {
    await fetchGoogleResponse(url, envelope, controller.signal);
  } catch (e) {
    return e;
  }
  assert.fail("expected rejection");
}
function safe(e, reason) {
  assert.ok(e instanceof GoogleResponseError);
  assert.equal(e.reason, reason);
  assert.ok(REASONS.includes(e.reason));
  assert.ok(Number.isInteger(e.elapsedMs) && e.elapsedMs >= 0);
  assert.deepEqual(Object.keys(e).sort(), [
    "elapsedMs",
    "kind",
    "name",
    "phase",
    "reason",
    "redirectHops",
    "redirected",
    "status",
  ]);
  const text = JSON.stringify(e) + e.stack;
  for (const s of ["private", "googleusercontent", "script.google", "evil"])
    assert.equal(text.includes(s), false, s);
}

test("each rejection carries one fixed reason and nothing from URL, Location, body or token", async (t) => {
  const cases = [
    ["endpoint", () => Response.json({}), { url: content }],
    ["status", () => new Response(null, { status: 307, headers: { Location: content } })],
    ["location", () => redirect("https://evil.example/macros/echo?x=synthetic-private")],
    ["loop", () => redirect(content)],
    ["hop_limit", (n) => redirect(content + "&hop=" + n)],
    [
      "network",
      () => {
        throw new Error(envelope + content);
      },
    ],
    ["aborted", () => Response.json({}), { abort: true }],
  ];
  for (const [reason, respond, opts] of cases)
    await t.test(reason, async (t) => safe(await reject(t, respond, opts), reason));
});

test("elapsedMs measures the whole attempt across hops", async (t) => {
  const e = await reject(t, (n) => redirect(content + "&hop=" + n), { tick: 700 });
  safe(e, "hop_limit");
  assert.equal(e.elapsedMs, 2100);
});

test("storage failure logs carry only fixed transport reason and timing without exposing signed details", async (t) => {
  const { GoogleStore } = await import("../lib/trace/store.ts");
  const saved = { ...globalThis.__portalTestEnv },
    logs = [],
    requests = [];
  t.after(() => {
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, saved);
  });
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: "https://trace.example.test",
    TRACE_AUTH_SECRET: "synthetic-auth-secret-".repeat(3),
    TRACE_GOOGLE_CLIENT_ID: "reliability.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: "synthetic-private-client-secret",
    TRACE_SCHOOL_GOOGLE_ENDPOINT: endpoint,
    TRACE_SCHOOL_GOOGLE_SECRET: "synthetic-private-bridge-secret-".repeat(3),
    TRACE_SCHOOL_STORAGE_ID: "synthetic-private-school",
  });
  t.mock.method(console, "warn", (value) => logs.push(JSON.parse(value)));
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    requests.push(init);
    return redirect("https://evil.example/?token=synthetic-private-location");
  });
  await assert.rejects(
    () => new GoogleStore().get("directory"),
    (error) => error.status === 503,
  );
  assert.equal(requests.length, 1, "a rejected redirect must not add any signed POST replay");
  assert.equal(logs.length, 1);
  assert.equal(logs[0].transportReason, "location");
  assert.ok(Number.isInteger(logs[0].transportElapsedMs) && logs[0].transportElapsedMs >= 0);
  assert.ok(logs[0].elapsedMs >= logs[0].transportElapsedMs);
  assert.equal(logs[0].category, "format");
  for (const secret of ["synthetic-private", "evil.example", "https://", "signature", "payload"])
    assert.equal(JSON.stringify(logs).includes(secret), false, secret);
});
