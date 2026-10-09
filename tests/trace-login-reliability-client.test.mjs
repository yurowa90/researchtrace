import test from "node:test";
import assert from "node:assert/strict";
const client = () => import("../lib/trace/client-request.ts");

const flush = () => new Promise((r) => setImmediate(r));

test("the deadline covers a stalled response body, not only headers", async (t) => {
  const { requestJson, RESULT_UNKNOWN } = await client();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push(init);
    return new Response(new ReadableStream({ start() {} }), { status: 200 });
  });
  const p = requestJson(
    "/api/trace/auth/finish",
    { method: "POST", body: '{"key":"synthetic-key"}' },
    { timeoutMs: 45000 },
  );
  await flush();
  t.mock.timers.tick(45000);
  await assert.rejects(
    p,
    (e) => e.code === RESULT_UNKNOWN && !String(e.message).includes("synthetic-key"),
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].signal.aborted, true);
});

test("stalled headers time out once without retry", async (t) => {
  const { requestJson, RESULT_UNKNOWN } = await client();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let n = 0;
  t.mock.method(globalThis, "fetch", (url, init) => {
    n++;
    return new Promise((_, rej) =>
      init.signal.addEventListener("abort", () => rej(init.signal.reason)),
    );
  });
  const p = requestJson("/api/trace/school", {}, { timeoutMs: 45000 });
  await flush();
  t.mock.timers.tick(45000);
  await assert.rejects(p, (e) => e.code === RESULT_UNKNOWN);
  t.mock.timers.tick(120000);
  assert.equal(n, 1);
});

test("401 is a real answer, not result-unknown; non-JSON errors get a fixed message", async (t) => {
  const { requestJson, RESULT_UNKNOWN } = await client();
  t.mock.method(globalThis, "fetch", async (url) =>
    url.endsWith("html")
      ? new Response("<html>synthetic-proxy</html>", { status: 502 })
      : Response.json({ error: "인증키 오류", code: "BAD_KEY" }, { status: 401 }),
  );
  await assert.rejects(
    requestJson("/api/trace/auth/finish", { method: "POST" }, { timeoutMs: 45000 }),
    (e) => e.status === 401 && e.code === "BAD_KEY" && e.code !== RESULT_UNKNOWN,
  );
  await assert.rejects(
    requestJson("/x.html", {}, { timeoutMs: 45000 }),
    (e) =>
      e.status === 502 && !e.message.includes("synthetic-proxy") && !(e instanceof SyntaxError),
  );
});

test("late fetch and body fulfillment cannot turn a timed out request into success", async (t) => {
  const { requestJson, RESULT_UNKNOWN } = await client();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const stage of ["headers", "body"]) {
    let release,
      calls = 0;
    t.mock.method(globalThis, "fetch", () => {
      calls++;
      if (stage === "headers")
        return new Promise((resolve) => {
          release = () => resolve(Response.json({ ok: true }));
        });
      return Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              release = () => {
                controller.enqueue(new TextEncoder().encode('{"ok":true}'));
                controller.close();
              };
            },
          }),
        ),
      );
    });
    let successes = 0;
    const result = requestJson("/api/trace/auth/finish", { method: "POST" }, { timeoutMs: 45000 });
    const rejected = assert.rejects(
      result.then((value) => {
        successes++;
        return value;
      }),
      (error) => error.code === RESULT_UNKNOWN,
    );
    await flush();
    t.mock.timers.tick(45000);
    await rejected;
    release();
    await flush();
    assert.equal(successes, 0);
    assert.equal(calls, 1);
  }
});

test("a response finishing before the deadline succeeds and timeout timers are cleared", async (t) => {
  const { requestJson } = await client();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal;
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    signal = init.signal;
    return Response.json({ ok: true });
  });
  assert.deepEqual(
    await requestJson("/api/trace/auth/finish", { method: "POST" }, { timeoutMs: 45000 }),
    { ok: true },
  );
  t.mock.timers.tick(90000);
  assert.equal(signal.aborted, false);
});
