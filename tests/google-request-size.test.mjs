import assert from "node:assert/strict";
import test from "node:test";
import {
  assertGoogleRequestSize,
  bridgeCall,
  GoogleRequestSizeError,
  MAX_GOOGLE_REQUEST_CHARACTERS,
} from "../lib/google-bridge.ts";

const connection = {
  endpoint: "https://script.google.com/macros/s/" + "s".repeat(32) + "/exec",
  secret: "synthetic-request-key-".repeat(4),
};

test("Google preflight counts the actual nested JSON envelope including Unicode and escaping", async (t) => {
  t.mock.method(Date, "now", () => 1_800_000_000_000);
  const data = { text: '한글😀"\\\n\r\t\u0000\ud800', rows: [{ title: '"\\', value: null }] };
  const expectedCharacters = assertGoogleRequestSize("commit", data);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    calls++;
    assert.equal(options.body.length, expectedCharacters);
    assert.ok(new TextEncoder().encode(options.body).length > expectedCharacters);
    const envelope = JSON.parse(options.body);
    assert.equal(envelope.signature.length, 44);
    assert.deepEqual(JSON.parse(envelope.payload).data, data);
    return Response.json({ ok: true, data: { accepted: true } });
  });
  assert.deepEqual(await bridgeCall("commit", data, connection), { accepted: true });
  assert.equal(calls, 1);
});

test("Google request accepts the exact Apps Script character limit and rejects one more before fetch", async (t) => {
  t.mock.method(Date, "now", () => 1_800_000_000_000);
  const overhead = assertGoogleRequestSize("commit", { text: "" });
  const data = { text: "x".repeat(MAX_GOOGLE_REQUEST_CHARACTERS - overhead) };
  assert.equal(assertGoogleRequestSize("commit", data), MAX_GOOGLE_REQUEST_CHARACTERS);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    calls++;
    assert.equal(options.body.length, MAX_GOOGLE_REQUEST_CHARACTERS);
    return Response.json({ ok: true, data: {} });
  });
  await bridgeCall("commit", data, connection);
  data.text += "x";
  const isOversized = (error) =>
    error instanceof GoogleRequestSizeError &&
    error.characters === MAX_GOOGLE_REQUEST_CHARACTERS + 1;
  assert.throws(() => assertGoogleRequestSize("commit", data), isOversized);
  await assert.rejects(() => bridgeCall("commit", data, connection), isOversized);
  assert.equal(calls, 1);
});
