import test from "node:test";
import assert from "node:assert/strict";
import { fetchGoogleResponse, GoogleResponseError } from "../lib/trace/google-response.ts";
import { limitedText } from "../lib/trace/store.ts";

const endpoint = "https://script.google.com/macros/s/synthetic-deployment-0001/exec";
const content =
  "https://script.googleusercontent.com/macros/echo?user_content_key=synthetic-private-content-token";
const envelope = JSON.stringify({
  payload: "synthetic-private-signed-payload",
  signature: "synthetic-private-signature",
});
const redirect = (location = content, status = 302) =>
  new Response("synthetic-private-redirect-body", {
    status,
    headers: location === null ? {} : { Location: location },
  });
function fixture(t, respond) {
  const requests = [],
    logs = [],
    controller = new AbortController();
  t.mock.method(console, "warn", (...args) => logs.push(args));
  t.mock.method(console, "error", (...args) => logs.push(args));
  t.mock.method(AbortSignal, "timeout", () => {
    throw new Error("The caller owns the shared deadline");
  });
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push({ url, init });
    assert.equal(init.signal, controller.signal);
    assert.equal(init.redirect, "manual");
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    return respond(requests.length, controller);
  });
  return {
    requests,
    logs,
    controller,
    run: (url = endpoint) => fetchGoogleResponse(url, envelope, controller.signal),
  };
}
function opaque(error, phase, status, hops, kind = "redirect") {
  assert.ok(error instanceof GoogleResponseError);
  assert.equal(error.message, "Google storage transport failed.");
  assert.equal(error.kind, kind);
  assert.equal(error.phase, phase);
  assert.equal(error.status, status);
  assert.equal(error.redirectHops, hops);
  assert.equal(error.redirected, hops > 0);
  assert.equal(error.cause, undefined);
  assert.deepEqual(Object.keys(error).sort(), [
    "elapsedMs",
    "kind",
    "name",
    "phase",
    "reason",
    "redirectHops",
    "redirected",
    "status",
  ]);
  assert.equal(JSON.stringify(error).includes("private"), false);
  assert.equal(error.stack.includes("private"), false);
  return true;
}

test("direct responses return untouched without reading the body or extra logging", async (t) => {
  for (const status of [200, 403, 404, 503])
    await t.test(String(status), async (t) => {
      const response = new Response("synthetic-private-response", { status });
      const { run, requests, logs } = fixture(t, () => response);
      const result = await run();
      assert.equal(result.response, response);
      assert.equal(response.bodyUsed, false);
      assert.deepEqual(
        { ...result, response: undefined },
        { response: undefined, phase: "initial", redirected: false, redirectHops: 0 },
      );
      assert.equal(requests.length, 1);
      assert.equal(requests[0].url, endpoint);
      assert.equal(requests[0].init.method, "POST");
      assert.equal(requests[0].init.body, envelope);
      assert.deepEqual(requests[0].init.headers, { "Content-Type": "application/json" });
      assert.deepEqual(logs, []);
    });
});

test("301, 302 and 303 follow ContentService with one signed POST and a body-free GET", async (t) => {
  for (const status of [301, 302, 303])
    await t.test(String(status), async (t) => {
      const finalResponse = Response.json({ ok: true });
      const { run, requests, logs } = fixture(t, (n) =>
        n === 1 ? redirect(content, status) : finalResponse,
      );
      const result = await run();
      assert.equal(result.response, finalResponse);
      assert.equal(result.phase, "content");
      assert.equal(result.redirected, true);
      assert.equal(result.redirectHops, 1);
      assert.equal(requests.length, 2);
      assert.equal(requests.filter((r) => r.init.method === "POST").length, 1);
      assert.equal(requests[1].url, content);
      assert.equal(requests[1].init.method, "GET");
      assert.equal(requests[1].init.body, undefined);
      assert.equal(requests[1].init.headers, undefined);
      assert.equal(
        JSON.stringify(requests.slice(1)).includes("synthetic-private-signed-payload"),
        false,
      );
      assert.equal(
        JSON.stringify(requests.slice(1)).includes("synthetic-private-signature"),
        false,
      );
      assert.equal(finalResponse.bodyUsed, false);
      assert.deepEqual(logs, []);
    });
});

test("unsafe or unexpected redirects are rejected before a second request", async (t) => {
  for (const location of [
    null,
    endpoint,
    "https://evil.example/macros/echo?secret=synthetic-private-token",
    "https://script.googleusercontent.com.evil.example/macros/echo",
    "https://script.googleusercontent.com@evil.example/macros/echo",
    "https://user:synthetic-private-password@script.googleusercontent.com/macros/echo",
    "https://script.googleusercontent.com:443/macros/echo",
    "https://script.googleusercontent.com:8443/macros/echo",
    "http://script.googleusercontent.com/macros/echo",
    "https://script.googleusercontent.com/macros/echo#synthetic-private-fragment",
    "https://script.googleusercontent.com/macros/exec",
    "https://script.googleusercontent.com/macros/%65cho",
    "https://script.googleusercontent.com/macros/echo/../echo",
    "/macros/echo?secret=synthetic-private-relative",
    "//script.googleusercontent.com/macros/echo",
    "https://script.googleusercontent.com/macros/echo?value=bad\\value",
  ])
    await t.test(String(location), async (t) => {
      const { run, requests, logs } = fixture(t, () => redirect(location));
      await assert.rejects(run, (error) => opaque(error, "initial", 302, 0));
      assert.equal(requests.length, 1);
      assert.deepEqual(logs, []);
    });
});

test("method-preserving and other unsupported 3xx responses never forward signed data", async (t) => {
  for (const status of [300, 304, 305, 307, 308])
    await t.test(String(status), async (t) => {
      const { run, requests } = fixture(
        t,
        () => new Response(null, { status, headers: { Location: content } }),
      );
      await assert.rejects(run, (error) => opaque(error, "initial", status, 0));
      assert.equal(requests.length, 1);
    });
});

test("content redirects are capped at two hops and never repeat the POST", async (t) => {
  const { run, requests } = fixture(t, (n) => redirect(content + "&hop=" + n));
  await assert.rejects(run, (error) => opaque(error, "content", 302, 2));
  assert.equal(requests.length, 3);
  assert.deepEqual(
    requests.map((r) => r.init.method),
    ["POST", "GET", "GET"],
  );
});

test("a repeated content target is rejected as a loop", async (t) => {
  const { run, requests } = fixture(t, () => redirect());
  await assert.rejects(run, (error) => opaque(error, "content", 302, 1));
  assert.equal(requests.length, 2);
});

test("a content redirect cannot return to the original exec endpoint", async (t) => {
  const { run, requests } = fixture(t, (n) => (n === 1 ? redirect() : redirect(endpoint)));
  await assert.rejects(run, (error) => opaque(error, "content", 302, 1));
  assert.equal(requests.length, 2);
});

test("network failures retain only safe phase and last HTTP status without retry", async (t) => {
  for (const phase of ["initial", "content"])
    await t.test(phase, async (t) => {
      const { run, requests, logs } = fixture(t, (n) => {
        if (phase === "content" && n === 1) return redirect();
        throw new Error(content + " " + envelope);
      });
      await assert.rejects(run, (error) =>
        opaque(
          error,
          phase,
          phase === "initial" ? 0 : 302,
          phase === "initial" ? 0 : 1,
          "transport",
        ),
      );
      assert.equal(requests.length, phase === "initial" ? 1 : 2);
      assert.equal(requests.filter((r) => r.init.method === "POST").length, 1);
      assert.deepEqual(logs, []);
    });
});

test("an already aborted shared signal sends no request and hides the abort reason", async (t) => {
  const { run, requests, controller } = fixture(t, () => Response.json({ ok: true }));
  controller.abort(new Error("synthetic-private-abort-reason"));
  await assert.rejects(run, (error) => opaque(error, "initial", 0, 0, "transport"));
  assert.equal(requests.length, 0);
});

test("aborting between stages cannot issue a content GET", async (t) => {
  const { run, requests } = fixture(t, (_n, controller) => {
    controller.abort("synthetic-private-abort-reason");
    return redirect();
  });
  await assert.rejects(run, (error) => opaque(error, "initial", 302, 0, "transport"));
  assert.equal(requests.length, 1);
});

test("a pending content GET observes the original shared signal and cannot restart POST", async (t) => {
  const { run, requests, controller } = fixture(t, (n) => {
    if (n === 1) return redirect();
    return new Promise((_resolve, reject) =>
      controller.signal.addEventListener("abort", () => reject(controller.signal.reason), {
        once: true,
      }),
    );
  });
  const result = run();
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort(new Error("synthetic-private-abort-reason"));
  await assert.rejects(result, (error) => opaque(error, "content", 302, 1, "transport"));
  assert.equal(requests.length, 2);
});

test("the existing caller still owns final response reading and oversize rejection", async (t) => {
  const response = new Response("synthetic-private-oversize-body");
  const { run, requests } = fixture(t, (n) => (n === 1 ? redirect() : response));
  const result = await run();
  assert.equal(response.bodyUsed, false);
  await assert.rejects(
    () => limitedText(result.response, 4),
    (error) => error.status === 503 && !error.message.includes("private"),
  );
  assert.equal(requests.length, 2);
});

test("invalid initial endpoints never receive a signed envelope", async (t) => {
  for (const url of [
    content,
    endpoint + "?token=private",
    endpoint + "#private",
    endpoint.replace("https:", "http:"),
    endpoint.replace("script.google.com", "evil.example"),
  ])
    await t.test(url, async (t) => {
      const { run, requests } = fixture(t, () => Response.json({ ok: true }));
      await assert.rejects(
        () => run(url),
        (error) => opaque(error, "initial", 0, 0),
      );
      assert.equal(requests.length, 0);
    });
});
