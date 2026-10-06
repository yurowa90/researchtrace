import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { GoogleStore } from "../lib/trace/store.ts";

const bridgeSecret = "synthetic-bridge-secret-".repeat(3);
function setup(t, respond) {
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: "https://trace.example.test",
    TRACE_AUTH_SECRET: "synthetic-auth-secret-".repeat(3),
    TRACE_GOOGLE_CLIENT_ID: "resilience-test.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: "synthetic-oauth-secret",
    TRACE_SCHOOL_GOOGLE_ENDPOINT:
      "https://script.google.com/macros/s/resilience-test-script-0001/exec",
    TRACE_SCHOOL_GOOGLE_SECRET: bridgeSecret,
    TRACE_SCHOOL_STORAGE_ID: "school-spreadsheet-0001",
  });
  const requests = [],
    logs = [];
  t.mock.method(console, "warn", (...args) => logs.push(args));
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const envelope = JSON.parse(init.body),
      payload = JSON.parse(envelope.payload);
    assert.equal(
      envelope.signature,
      createHmac("sha256", bridgeSecret).update(envelope.payload).digest("base64"),
    );
    requests.push({ url, init, envelope, payload });
    return respond(requests.length);
  });
  return { store: new GoogleStore(), requests, logs };
}
const html = () =>
  new Response("<!DOCTYPE html><html>temporary provider page</html>", {
    headers: { "Content-Type": "text/html" },
  });
const success = (data) => Response.json({ ok: true, data });

test("ContentService results use one signed POST and a body-free result GET", async (t) => {
  const { store, logs } = setup(t, () => {}),
    requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push({ url, init });
    return requests.length === 1
      ? new Response(null, {
          status: 302,
          headers: {
            Location:
              "https://script.googleusercontent.com/macros/echo?user_content_key=synthetic-result-token",
          },
        })
      : success({ key: "directory", revision: 1, value: null });
  });
  assert.equal((await store.get("directory")).revision, 1);
  assert.deepEqual(
    requests.map((r) => r.init.method),
    ["POST", "GET"],
  );
  assert.equal(requests[1].init.body, undefined);
  assert.equal(requests[1].init.headers, undefined);
  assert.equal(requests[0].init.signal, requests[1].init.signal);
  assert.deepEqual(logs, []);
});

test("an invalid commit contract identifies lost ContentService output without resending the write", async (t) => {
  const { store, logs } = setup(t, () => {}),
    methods = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    methods.push(init.method);
    if (methods.length === 1)
      return new Response(null, {
        status: 302,
        headers: {
          Location:
            "https://script.googleusercontent.com/macros/echo?user_content_key=synthetic-private-result",
        },
      });
    throw new TypeError("synthetic-private-result");
  });
  await assert.rejects(
    () => store.commit({ id: "fixture-commit", changes: [] }),
    (e) => e.status === 503,
  );
  assert.deepEqual(methods, ["POST", "GET"]);
  const record = diagnostic(logs);
  assert.equal(record.phase, "content");
  assert.equal(record.redirectHops, 1);
  assert.equal(record.status, 302);
  assert.equal(record.redirected, true);
  assert.equal(record.attempts, 1);
  assert.equal(JSON.stringify(logs).includes("synthetic-private-result"), false);
});

test("unexpected Google result redirects stop pure reads without an automatic second signed request", async (t) => {
  const { store, requests, logs } = setup(
    t,
    () =>
      new Response(null, {
        status: 302,
        headers: { Location: "https://unexpected.example/private" },
      }),
  );
  await assert.rejects(
    () => store.get("directory"),
    (e) => e.status === 503,
  );
  assert.equal(requests.length, 1);
  const record = diagnostic(logs);
  assert.equal(record.phase, "initial");
  assert.equal(record.redirectHops, 0);
  assert.equal(record.category, "format");
  assert.equal(record.status, 302);
  assert.equal(JSON.stringify(logs).includes("unexpected.example"), false);
});
function withFinalResponse(response, url, redirected = false) {
  Object.defineProperties(response, { url: { value: url }, redirected: { value: redirected } });
  return response;
}

test("pure reads recover from HTML with one newly signed request and a shared timeout", async (t) => {
  for (const operation of ["trace.get", "trace.getMany"])
    await t.test(operation, async (t) => {
      const timeouts = [],
        signal = new AbortController().signal;
      t.mock.method(AbortSignal, "timeout", (milliseconds) => {
        timeouts.push(milliseconds);
        return signal;
      });
      const expected =
        operation === "trace.get"
          ? { key: "directory", revision: 1, value: { schoolId: "fixture" } }
          : [];
      const { store, requests, logs } = setup(t, (n) => (n === 1 ? html() : success(expected)));
      assert.deepEqual(
        await store.rpc(
          operation,
          operation === "trace.get" ? { key: "directory" } : { keys: ["directory"] },
        ),
        expected,
      );
      assert.equal(requests.length, 2);
      assert.notEqual(requests[0].payload.nonce, requests[1].payload.nonce);
      assert.ok(requests[1].payload.timestamp > requests[0].payload.timestamp);
      assert.notEqual(requests[0].envelope.signature, requests[1].envelope.signature);
      assert.equal(requests[0].init.signal, requests[1].init.signal);
      assert.deepEqual(timeouts, [55000]);
      assert.deepEqual(logs, []);
    });
});

test("pure reads recover once from network failures and transient HTTP statuses", async (t) => {
  for (const status of ["network", 429, 502, 503, 504])
    await t.test(String(status), async (t) => {
      const { store, requests } = setup(t, (n) => {
        if (n === 2) return success({ key: "directory", revision: 0, value: null });
        if (status === "network") throw new TypeError("synthetic confidential provider details");
        return new Response("temporarily unavailable", { status });
      });
      assert.equal((await store.get("directory")).value, null);
      assert.equal(requests.length, 2);
    });
});

test("pure reads recover from an unstructured HTTP 404 with a newly signed request and the same deadline", async (t) => {
  for (const operation of ["trace.get", "trace.getMany"])
    await t.test(operation, async (t) => {
      const timeouts = [],
        signal = new AbortController().signal;
      t.mock.method(AbortSignal, "timeout", (milliseconds) => {
        timeouts.push(milliseconds);
        return signal;
      });
      const expected =
        operation === "trace.get"
          ? { key: "directory", revision: 1, value: { schoolId: "fixture" } }
          : [];
      const { store, requests, logs } = setup(t, (n) =>
        n === 1
          ? new Response("<html>provider page not found</html>", {
              status: 404,
              headers: { "Content-Type": "text/html" },
            })
          : success(expected),
      );
      assert.deepEqual(
        await store.rpc(
          operation,
          operation === "trace.get" ? { key: "directory" } : { keys: ["directory"] },
        ),
        expected,
      );
      assert.equal(requests.length, 2);
      assert.notEqual(requests[0].payload.nonce, requests[1].payload.nonce);
      assert.notEqual(requests[0].envelope.signature, requests[1].envelope.signature);
      assert.equal(requests[0].init.signal, requests[1].init.signal);
      assert.deepEqual(timeouts, [55000]);
      assert.deepEqual(logs, []);
    });
});

test("persistent HTTP 404 reads stop after two sends and produce only sanitized final diagnostics", async (t) => {
  const marker = "synthetic-private-not-found";
  const { store, requests, logs } = setup(t, () => new Response(marker, { status: 404 }));
  await assert.rejects(
    () => store.getMany(["directory"]),
    (error) => error.status === 503 && !error.message.includes(marker),
  );
  assert.equal(requests.length, 2);
  const record = diagnostic(logs);
  assert.equal(record.category, "http");
  assert.equal(record.status, 404);
  assert.equal(record.attempts, 2);
  assert.equal(JSON.stringify(logs).includes(marker), false);
});

test("a persistent temporary read failure stops after two sends without exposing provider text", async (t) => {
  const { store, requests } = setup(
    t,
    () =>
      new Response("<html>synthetic-private-provider-details</html>", {
        status: 503,
        headers: { "Content-Type": "text/html" },
      }),
  );
  await assert.rejects(
    () => store.getMany(["directory"]),
    (error) =>
      error.status === 503 && !error.message.includes("synthetic-private-provider-details"),
  );
  assert.equal(requests.length, 2);
});

test("initial write requests and other RPCs never retry a network failure", async (t) => {
  for (const [operation, data] of [
    [
      "trace.commit",
      {
        id: "synthetic-write",
        changes: [{ key: "synthetic/document", revision: 0, value: { count: 1 } }],
      },
    ],
    ["trace.putBlob", { id: "synthetic-file" }],
    ["trace.library", { action: "publish" }],
    ["trace.library", { action: "scan-start" }],
    ["trace.library", { action: "list" }],
    ["trace.backup", { action: "start" }],
    ["trace.getBlob", { id: "synthetic-file" }],
  ])
    await t.test(operation + "/" + (data.action || ""), async (t) => {
      const { store, requests } = setup(t, () => {
        throw new TypeError("private upstream text");
      });
      await assert.rejects(
        () => store.rpc(operation, data),
        (error) => error.status === 503 && !error.message.includes("private upstream text"),
      );
      assert.equal(requests.length, 1);
    });
});

test("initial HTTP 404 never retries a write or a non-pure-read RPC", async (t) => {
  for (const [operation, data] of [
    [
      "trace.commit",
      {
        id: "synthetic-write",
        changes: [{ key: "synthetic/document", revision: 0, value: { count: 1 } }],
      },
    ],
    ["trace.putBlob", { id: "synthetic-file" }],
    ["trace.library", { action: "publish" }],
    ["trace.library", { action: "list" }],
    ["trace.backup", { action: "start" }],
    ["trace.restoreAuth", {}],
    ["trace.getBlob", { id: "synthetic-file" }],
  ])
    await t.test(operation + "/" + (data.action || ""), async (t) => {
      const { store, requests, logs } = setup(
        t,
        () => new Response("<html>provider page not found</html>", { status: 404 }),
      );
      await assert.rejects(
        () => store.rpc(operation, data),
        (error) => error.status === 503,
      );
      assert.equal(requests.length, 1);
      const record = diagnostic(logs);
      assert.equal(record.category, "http");
      assert.equal(record.status, 404);
      assert.equal(record.attempts, 1);
    });
});

test("explicit bridge failures never retry, even under a transient HTTP status", async (t) => {
  for (const upstreamStatus of [503, 404])
    for (const code of [
      "SIGNED_POST_REQUIRED",
      "NOT_CONFIGURED",
      "INVALID_REQUEST",
      "INVALID_SIGNATURE",
      "EXPIRED_REQUEST",
      "REPLAY",
      "CONFLICT",
      "INVALID_STATE",
      "MISSING_FILE",
      "HASH_MISMATCH",
      "UNKNOWN_OPERATION",
      "SHEET_EDITED",
      "STORAGE_LIMIT",
      "WRONG_SCHOOL",
      "PRIVATE_STORAGE_REQUIRED",
      "DRIVE_ACCESS_CHECK_FAILED",
      "FORBIDDEN",
      "GOOGLE_ERROR",
    ])
      await t.test(upstreamStatus + "/" + code, async (t) => {
        const { store, requests, logs } = setup(t, () =>
          Response.json({ ok: false, code }, { status: upstreamStatus }),
        );
        const status = { CONFLICT: 409, FORBIDDEN: 403, MISSING_FILE: 404 }[code] || 503;
        await assert.rejects(
          () => store.get("directory"),
          (error) => error.status === status,
        );
        assert.equal(requests.length, 1);
        assert.equal(diagnostic(logs).bridgeCode, code);
      });
});

test("permanent HTTP failures and malformed JSON do not become retryable HTML errors", async (t) => {
  for (const status of [400, 401, 403, 409, 500])
    await t.test(String(status), async (t) => {
      const { store, requests } = setup(
        t,
        () =>
          new Response("<html>denied</html>", { status, headers: { "Content-Type": "text/html" } }),
      );
      await assert.rejects(() => store.get("directory"));
      assert.equal(requests.length, 1);
    });
  await t.test("malformed JSON", async (t) => {
    const { store, requests } = setup(
      t,
      () => new Response("{incomplete", { headers: { "Content-Type": "application/json" } }),
    );
    await assert.rejects(() => store.get("directory"));
    assert.equal(requests.length, 1);
  });
});

test("a read with insufficient time left does not begin another attempt", async (t) => {
  for (const status of ["network", 404])
    await t.test(String(status), async (t) => {
      let now = Date.now();
      const timeouts = [];
      t.mock.method(Date, "now", () => now);
      t.mock.method(AbortSignal, "timeout", (milliseconds) => {
        timeouts.push(milliseconds);
        return new AbortController().signal;
      });
      const { store, requests } = setup(t, () => {
        now += 54900;
        if (status === 404) return new Response("not found", { status: 404 });
        throw new TypeError("timeout");
      });
      await assert.rejects(
        () => store.get("directory"),
        (error) => error.status === 503,
      );
      assert.equal(requests.length, 1);
      assert.deepEqual(timeouts, [55000]);
    });
});

test("an unreadable error body cannot make an HTTP authorization denial retryable", async (t) => {
  const { store, requests } = setup(
    t,
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new TypeError("interrupted denial"));
          },
        }),
        { status: 403 },
      ),
  );
  await assert.rejects(
    () => store.get("directory"),
    (error) => error.status === 503,
  );
  assert.equal(requests.length, 1);
});

function diagnostic(logs) {
  assert.equal(logs.length, 1, "Only the final failure is logged");
  assert.equal(logs[0].length, 1);
  const record = JSON.parse(logs[0][0]);
  assert.deepEqual(Object.keys(record).sort(), [
    "attempts",
    "bridgeCode",
    "category",
    "elapsedMs",
    "event",
    "finalHost",
    "finalPath",
    "operation",
    "phase",
    "redirectHops",
    "redirected",
    "status",
    "transportElapsedMs",
    "transportReason",
  ]);
  assert.equal(record.event, "trace_storage_failure");
  assert.ok(Number.isInteger(record.elapsedMs) && record.elapsedMs >= 0);
  assert.ok(["script", "content", "other", "unknown"].includes(record.finalHost));
  assert.ok(["exec", "echo", "other", "unknown"].includes(record.finalPath));
  assert.equal(typeof record.redirected, "boolean");
  assert.ok(
    record.transportReason === null ||
      ["endpoint", "status", "location", "loop", "hop_limit", "network", "aborted"].includes(
        record.transportReason,
      ),
  );
  assert.ok(
    record.transportElapsedMs === null ||
      (Number.isInteger(record.transportElapsedMs) && record.transportElapsedMs >= 0),
  );
  return record;
}

test("final failure diagnostics contain only fixed categories and numeric metadata", async (t) => {
  const marker = "SENSITIVE-STUDENT-AND-PROVIDER-DETAILS";
  for (const [name, category, status, respond] of [
    [
      "network",
      "transport",
      0,
      () => {
        throw new TypeError(marker);
      },
    ],
    [
      "upstream HTTP",
      "http",
      503,
      () => new Response("<html>" + marker + "</html>", { status: 503 }),
    ],
    [
      "HTML body",
      "format",
      200,
      () =>
        new Response("<html>" + marker + "</html>", { headers: { "Content-Type": "text/html" } }),
    ],
    [
      "bridge rejection",
      "bridge",
      200,
      () => Response.json({ ok: false, code: "FORBIDDEN", email: marker, error: marker }),
    ],
    ["oversize body", "oversize", 200, () => new Response(new Uint8Array(32 * 1024 * 1024 + 1))],
  ])
    await t.test(name, async (t) => {
      const { store, requests, logs } = setup(t, respond);
      await assert.rejects(() => store.getMany([marker]));
      const record = diagnostic(logs);
      assert.equal(record.operation, "trace.getMany");
      assert.equal(record.category, category);
      assert.equal(record.status, status);
      assert.equal(record.bridgeCode, category === "bridge" ? "FORBIDDEN" : null);
      assert.equal(record.finalHost, "unknown");
      assert.equal(record.finalPath, "unknown");
      assert.equal(record.redirected, false);
      assert.equal(record.attempts, requests.length);
      assert.equal(record.attempts, ["bridge", "oversize"].includes(category) ? 1 : 2);
      const serialized = JSON.stringify(logs);
      const forbidden = [
        marker,
        ...Object.values(globalThis.__portalTestEnv),
        ...requests.flatMap((r) => [r.envelope.signature, r.payload.nonce, r.url]),
      ];
      for (const value of forbidden) assert.equal(serialized.includes(value), false);
    });
});

test("unknown operation input is replaced by a fixed diagnostic label", async (t) => {
  const marker = "private-operation@example.test";
  const { store, requests, logs } = setup(t, () => {
    throw Error("private response details");
  });
  await assert.rejects(() => store.rpc(marker, { privateKey: "hidden" }));
  const record = diagnostic(logs);
  assert.equal(record.operation, "unknown");
  assert.equal(record.attempts, 1);
  assert.equal(requests.length, 1);
  assert.equal(JSON.stringify(logs).includes(marker), false);
  assert.equal(JSON.stringify(logs).includes("private response details"), false);
  assert.equal(JSON.stringify(logs).includes("hidden"), false);
});

test("successful storage requests emit no failure diagnostic", async (t) => {
  const { store, logs } = setup(t, () =>
    withFinalResponse(
      success([]),
      "https://script.googleusercontent.com/macros/echo?token=private-success-token",
      true,
    ),
  );
  assert.deepEqual(await store.getMany([]), []);
  assert.deepEqual(logs, []);
});

test("failed-response URL diagnostics contain only final response categories", async (t) => {
  const marker = "synthetic-private-url-token";
  for (const [url, host, path, redirected] of [
    [
      "https://script.google.com/macros/s/" + marker + "/exec?key=" + marker,
      "script",
      "exec",
      false,
    ],
    [
      "https://script.googleusercontent.com/macros/echo?user_content_key=" + marker,
      "content",
      "echo",
      true,
    ],
    ["https://script.google.com/" + marker + "?secret=" + marker, "script", "other", true],
    [
      "https://script.google.com.evil.example/macros/s/" + marker + "/exec?key=" + marker,
      "other",
      "exec",
      true,
    ],
    [
      "https://script.googleusercontent.com@evil.example/" + marker + "?key=" + marker,
      "other",
      "other",
      true,
    ],
    ["invalid-url-" + marker, "unknown", "unknown", false],
    ["", "unknown", "unknown", false],
  ])
    await t.test(host + "/" + path + "/" + redirected, async (t) => {
      const { store, requests, logs } = setup(t, () =>
        withFinalResponse(
          Response.json({ ok: false, code: "SIGNED_POST_REQUIRED", details: marker }),
          url,
          redirected,
        ),
      );
      await assert.rejects(
        () => store.getMany([marker]),
        (error) => error.status === 503 && !error.message.includes(marker),
      );
      assert.equal(requests.length, 1);
      const record = diagnostic(logs);
      assert.equal(record.bridgeCode, "SIGNED_POST_REQUIRED");
      assert.equal(record.finalHost, host);
      assert.equal(record.finalPath, path);
      assert.equal(record.redirected, redirected);
      assert.equal(JSON.stringify(logs).includes(marker), false);
      assert.equal(JSON.stringify(logs).includes("https://"), false);
    });
});

test("unrecognized and malicious bridge codes never appear in diagnostic output", async (t) => {
  const marker = "private-student@example.test";
  for (const code of [
    marker,
    "FORBIDDEN\n" + marker,
    "SIGNED_POST_REQUIRED?secret=" + marker,
    { secret: marker },
    [marker],
    null,
  ])
    await t.test(typeof code + "/" + JSON.stringify(code), async (t) => {
      const { store, requests, logs } = setup(t, () =>
        Response.json({ ok: false, code, error: marker }),
      );
      await assert.rejects(
        () => store.get("directory"),
        (error) => error.status === 503 && !error.message.includes(marker),
      );
      assert.equal(requests.length, 1);
      const record = diagnostic(logs);
      assert.equal(record.bridgeCode, typeof code === "string" ? "other" : null);
      assert.equal(JSON.stringify(logs).includes(marker), false);
    });
});

test("retried failures classify the final response without retaining an earlier redirect", async (t) => {
  for (const final of ["response", "network"])
    await t.test(final, async (t) => {
      const { store, requests, logs } = setup(t, (n) => {
        if (n === 1)
          return withFinalResponse(
            html(),
            "https://script.googleusercontent.com/macros/echo?token=earlier-private-token",
            true,
          );
        if (final === "network") throw new TypeError("final-private-network-details");
        return withFinalResponse(
          new Response("final-private-response-body", { status: 404 }),
          "https://script.google.com/macros/s/final-private-deployment/exec",
          false,
        );
      });
      await assert.rejects(
        () => store.getMany(["directory"]),
        (error) => error.status === 503,
      );
      assert.equal(requests.length, 2);
      const record = diagnostic(logs);
      assert.equal(record.bridgeCode, null);
      assert.equal(record.finalHost, final === "network" ? "unknown" : "script");
      assert.equal(record.finalPath, final === "network" ? "unknown" : "exec");
      assert.equal(record.redirected, false);
      assert.equal(JSON.stringify(logs).includes("private"), false);
    });
});
