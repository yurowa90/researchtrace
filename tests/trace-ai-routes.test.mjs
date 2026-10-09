import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/trace/ai/route.ts";
import { fixture } from "./trace-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import { randomKey } from "../lib/trace/crypto.ts";

// Actual route, origin/session checks, signed GoogleStore and provider mapping.
// Every fetch terminates in a synthetic harness/stub; no live requests can escape.
for (const provider of ["openai", "gemini"])
  for (const status of [429, 502, 503])
    test(`AI route preserves ${provider} ${status} with one provider call and a valid session`, async (t) => {
      const h = traceHarness(),
        f = await fixture(h.store),
        origin = "https://trace.example.test",
        endpoint = "https://script.google.com/macros/s/synthetic-ai-route-endpoint/exec",
        key = randomKey(),
        prompt = "가상 탐구 질문: 조건을 통제하고 관찰을 비교한다.",
        previousEnv = { ...globalThis.__portalTestEnv },
        calls = [];
      Object.assign(globalThis.__portalTestEnv, {
        TRACE_AUTH_MODE: "google",
        TRACE_PUBLIC_ORIGIN: origin,
        TRACE_AUTH_SECRET: f.secret,
        TRACE_GOOGLE_CLIENT_ID: "synthetic-ai.apps.googleusercontent.com",
        TRACE_GOOGLE_CLIENT_SECRET: "synthetic-client-secret",
        TRACE_SCHOOL_GOOGLE_ENDPOINT: endpoint,
        TRACE_SCHOOL_GOOGLE_SECRET: h.config.secret,
        TRACE_SCHOOL_STORAGE_ID: h.config.spreadsheetId,
      });
      t.after(() => {
        for (const name of Object.keys(globalThis.__portalTestEnv))
          delete globalThis.__portalTestEnv[name];
        Object.assign(globalThis.__portalTestEnv, previousEnv);
      });
      const model = provider === "openai" ? "gpt-6-luna" : "synthetic-gemini",
        providerURL =
          provider === "openai"
            ? "https://api.openai.com/v1/responses"
            : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      t.mock.method(globalThis, "fetch", async (url, init) => {
        if (String(url) === endpoint)
          return Response.json(
            JSON.parse(h.context.doPost({ postData: { contents: init.body } }).text),
          );
        assert.equal(String(url), providerURL, "Only the chosen fixed provider endpoint is used");
        calls.push(init);
        if (status === 503) throw new Error(key + prompt + "private-provider-detail");
        return new Response(key + prompt + "private-provider-detail", {
          status: status === 502 ? 500 : 429,
        });
      });
      const response = await POST(
        new Request(origin + "/api/trace/ai", {
          method: "POST",
          headers: {
            origin,
            cookie: "__Host-trace-session=" + f.adminToken,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ provider, model, key, prompt, confirmed: true }),
        }),
      );
      assert.equal(response.status, status);
      const result = await response.json();
      assert.deepEqual(Object.keys(result), ["error"]);
      assert.match(
        result.error,
        status === 429
          ? /AI 사용 한도/
          : status === 502
            ? /AI 제공자에 일시적인 문제/
            : /AI 응답을 받지 못/,
      );
      for (const privateValue of [key, prompt, "private-provider-detail"])
        assert.equal(result.error.includes(privateValue), false);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].redirect, "manual");
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(response.headers.get("set-cookie"), null);
      assert.equal((await f.auth.session(f.adminToken)).id, f.admin.id);
    });
