import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { GoogleStore } from "../lib/trace/store.ts";

const endpoint = "https://script.google.com/macros/s/synthetic-commit-recovery-0001/exec";
const content =
  "https://script.googleusercontent.com/macros/echo?user_content_key=synthetic-recovery-response";
const bridgeSecret = "synthetic-commit-bridge-secret-".repeat(3);
const commit = () => ({
  id: randomUUID(),
  changes: [{ key: "synthetic/document", revision: 0, value: { count: 1 } }],
});
const accepted = () => Response.json({ ok: true, data: { committed: true } });
const redirect = () => new Response(null, { status: 302, headers: { Location: content } });
function setup(t, respond) {
  const saved = { ...globalThis.__portalTestEnv };
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: "https://commit.example.test",
    TRACE_AUTH_SECRET: "synthetic-auth-secret-".repeat(3),
    TRACE_GOOGLE_CLIENT_ID: "synthetic-commit.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: "synthetic-oauth-secret",
    TRACE_SCHOOL_GOOGLE_ENDPOINT: endpoint,
    TRACE_SCHOOL_GOOGLE_SECRET: bridgeSecret,
    TRACE_SCHOOL_STORAGE_ID: "synthetic-school-spreadsheet-001",
    TRACE_SCHOOL_STORAGE: "google",
  });
  t.after(() => {
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, saved);
  });
  const requests = [],
    posts = [],
    logs = [];
  t.mock.method(console, "warn", (line) => logs.push(JSON.parse(line)));
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push({ url, init });
    assert.equal(init.redirect, "manual");
    if (init.method === "POST") {
      assert.equal(url, endpoint);
      const envelope = JSON.parse(init.body);
      assert.equal(
        envelope.signature,
        createHmac("sha256", bridgeSecret).update(envelope.payload).digest("base64"),
      );
      posts.push(JSON.parse(envelope.payload));
    } else {
      assert.equal(url, content);
      assert.equal(init.method, "GET");
      assert.equal(init.body, undefined);
      assert.equal(init.headers, undefined);
    }
    return respond({
      number: requests.length,
      postNumber: posts.length,
      method: init.method,
      posts,
    });
  });
  return { store: new GoogleStore(), requests, posts, logs };
}

test("valid commits recover only ambiguous ContentService results with the same immutable request", async (t) => {
  for (const mode of ["404", "429", "502", "503", "504", "html", "network", "body"])
    await t.test(mode, async (t) => {
      const input = commit(),
        expected = structuredClone(input),
        timeouts = [],
        sharedSignal = new AbortController().signal;
      t.mock.method(AbortSignal, "timeout", (milliseconds) => {
        timeouts.push(milliseconds);
        return sharedSignal;
      });
      const { store, requests, posts, logs } = setup(t, ({ method, postNumber }) => {
        if (method === "POST") {
          if (postNumber === 1) {
            input.id = randomUUID();
            input.changes[0].value.count = 900;
            input.changes.push({ key: "unexpected", revision: 0, value: true });
          }
          return redirect();
        }
        if (postNumber === 2) return accepted();
        if (mode === "network") throw new TypeError("synthetic-private-response");
        if (mode === "body")
          return new Response(
            new ReadableStream({
              start(controller) {
                controller.error(new TypeError("synthetic-private-body"));
              },
            }),
          );
        if (mode === "html")
          return new Response("<html>synthetic provider error</html>", {
            headers: { "Content-Type": "text/html" },
          });
        return new Response("synthetic unavailable result", { status: Number(mode) });
      });
      await store.commit(input);
      assert.deepEqual(
        posts.map((post) => post.data),
        [expected, expected],
      );
      assert.notEqual(posts[0].nonce, posts[1].nonce);
      assert.ok(posts[1].timestamp >= posts[0].timestamp);
      assert.deepEqual(
        requests.map((request) => request.init.method),
        ["POST", "GET", "POST", "GET"],
      );
      assert.ok(requests.every((request) => request.init.signal === sharedSignal));
      assert.deepEqual(timeouts, [55000]);
      assert.deepEqual(logs, []);
    });
});

test("the same commit result may be recovered once but a persistent result failure stops", async (t) => {
  const { store, posts, requests, logs } = setup(t, ({ method }) =>
    method === "POST" ? redirect() : new Response("private-body", { status: 404 }),
  );
  await assert.rejects(
    () => store.commit(commit()),
    (error) => error.status === 503 && !error.message.includes("private-body"),
  );
  assert.equal(posts.length, 2);
  assert.equal(requests.length, 4);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].attempts, 2);
  assert.equal(logs[0].phase, "content");
  assert.equal(logs[0].status, 404);
  assert.equal(JSON.stringify(logs).includes("private-body"), false);
});

test("initial commit failures, including network and transient HTTP, are never automatically repeated", async (t) => {
  for (const mode of ["network", "404", "429", "502", "503", "504", "html"])
    await t.test(mode, async (t) => {
      const { store, posts, requests } = setup(t, () => {
        if (mode === "network") throw new TypeError("synthetic first-send loss");
        if (mode === "html")
          return new Response("<html>unavailable</html>", {
            headers: { "Content-Type": "text/html" },
          });
        return new Response("unavailable", { status: Number(mode) });
      });
      await assert.rejects(
        () => store.commit(commit()),
        (error) => error.status === 503,
      );
      assert.equal(posts.length, 1);
      assert.equal(requests.length, 1);
    });
});

test("invalid commit shapes are not given the durable retry contract", async (t) => {
  for (const [index, data] of [
    {},
    { id: "short", changes: [{ key: "synthetic", revision: 0, value: 1 }] },
    { id: randomUUID(), changes: [] },
    { id: randomUUID(), changes: [{ key: "bad.key", revision: 0 }] },
    {
      id: randomUUID(),
      changes: [
        { key: "same", revision: 0 },
        { key: "same", revision: 0 },
      ],
    },
    { id: randomUUID(), changes: [{ key: "synthetic", revision: -1 }] },
    {
      id: randomUUID(),
      changes: [{ key: "synthetic", revision: Number.MAX_SAFE_INTEGER, value: 1 }],
    },
    { id: randomUUID(), changes: [{ key: "synthetic", revision: 0, restoreRevision: 4 }] },
  ].entries())
    await t.test("invalid-shape-" + index, async (t) => {
      const { store, posts } = setup(t, ({ method }) =>
        method === "POST" ? redirect() : new Response("unavailable", { status: 404 }),
      );
      await assert.rejects(
        () => store.rpc("trace.commit", data),
        (error) => error.status === 503,
      );
      assert.equal(posts.length, 1);
    });
});

test("explicit bridge rejections, permanent HTTP and malformed success never become commit recovery", async (t) => {
  for (const code of [
    "CONFLICT",
    "INVALID_STATE",
    "FORBIDDEN",
    "INVALID_SIGNATURE",
    "WRONG_SCHOOL",
    "GOOGLE_ERROR",
    "PRIVATE_STORAGE_REQUIRED",
  ]) {
    await t.test(code, async (t) => {
      const { store, posts } = setup(t, ({ method }) =>
        method === "POST" ? redirect() : Response.json({ ok: false, code }, { status: 503 }),
      );
      await assert.rejects(
        () => store.commit(commit()),
        (error) => error.status === ({ CONFLICT: 409, FORBIDDEN: 403 }[code] || 503),
      );
      assert.equal(posts.length, 1);
    });
  }
  for (const status of [400, 401, 403, 409, 500])
    await t.test("http-" + status, async (t) => {
      const { store, posts } = setup(t, ({ method }) =>
        method === "POST" ? redirect() : new Response("<html>denied</html>", { status }),
      );
      await assert.rejects(
        () => store.commit(commit()),
        (error) => error.status === 503,
      );
      assert.equal(posts.length, 1);
    });
  for (const body of [
    { ok: false },
    { ok: false, code: 503 },
    { ok: false, code: { private: "synthetic" } },
  ]) {
    await t.test("structured-rejection-" + JSON.stringify(body), async (t) => {
      const { store, posts } = setup(t, ({ method }) =>
        method === "POST" ? redirect() : Response.json(body, { status: 503 }),
      );
      await assert.rejects(
        () => store.commit(commit()),
        (error) => error.status === 503,
      );
      assert.equal(posts.length, 1);
    });
  }
  for (const body of [
    { ok: true },
    { ok: true, data: {} },
    { ok: true, data: { committed: false } },
    { ok: true, data: { committed: "true" } },
  ]) {
    await t.test("missing-commit-confirmation-" + JSON.stringify(body), async (t) => {
      const { store, posts } = setup(t, ({ method }) =>
        method === "POST" ? redirect() : Response.json(body),
      );
      await assert.rejects(
        () => store.commit(commit()),
        (error) => error.status === 503,
      );
      assert.equal(posts.length, 1);
    });
  }
});

test("unsafe result redirects, oversized bodies and exhausted deadlines do not retry commits", async (t) => {
  for (const mode of ["redirect", "oversize", "deadline", "aborted"])
    await t.test(mode, async (t) => {
      const controller = new AbortController();
      let now = Date.now();
      t.mock.method(AbortSignal, "timeout", () => controller.signal);
      t.mock.method(Date, "now", () => now);
      const { store, posts } = setup(t, ({ method }) => {
        if (method === "POST") return redirect();
        if (mode === "redirect")
          return new Response(null, {
            status: 302,
            headers: { Location: "https://unexpected.example/result" },
          });
        if (mode === "oversize") return new Response(new Uint8Array(32 * 1024 * 1024 + 1));
        if (mode === "deadline") now += 54900;
        if (mode === "aborted") controller.abort();
        return new Response("unavailable", { status: 404 });
      });
      await assert.rejects(
        () => store.commit(commit()),
        (error) => error.status === 503,
      );
      assert.equal(posts.length, 1);
    });
});
