import test from "node:test";
import assert from "node:assert/strict";
import { personalAI } from "../lib/trace/ai.ts";
import { randomKey } from "../lib/trace/crypto.ts";

const key = randomKey();
const prompt = "가상 탐구 기록: 빛의 세기와 새싹 성장의 관계를 조사하려 합니다.";
const input = (model = "gpt-6-luna", provider = "openai") => ({
  provider,
  model,
  key,
  prompt,
  confirmed: true,
});
const message = (content) => ({ type: "message", status: "completed", content });
const completed = (text = "빛 이외의 조건을 일정하게 유지할 방법을 생각해 보세요.") => ({
  status: "completed",
  error: null,
  output: [message([{ type: "output_text", text }])],
});
function mock(response) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return typeof response === "function" ? response() : Response.json(response);
  };
  return { calls, fetcher };
}
async function safeFailure(response, status, provider = "openai") {
  const model = provider === "openai" ? "gpt-6-luna" : "synthetic-gemini";
  const { calls, fetcher } = mock(response);
  await assert.rejects(personalAI(input(model, provider), fetcher), (error) => {
    assert.equal(error.status, status);
    for (const value of [key, prompt, "private-provider-detail"])
      assert.equal(error.message.includes(value), false);
    return true;
  });
  assert.equal(calls.length, 1);
  if (provider === "openai") assert.equal(calls[0].body.model, model);
  else {
    assert.equal(
      calls[0].url,
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    );
    assert.equal(calls[0].init.headers.Authorization, undefined);
    assert.equal(calls[0].init.headers["x-goog-api-key"], key);
    assert.deepEqual(calls[0].body.contents, [{ role: "user", parts: [{ text: prompt }] }]);
  }
}

test("GPT-6 presets explicitly use low effort and a bounded output budget", async () => {
  for (const model of ["gpt-6-luna", "gpt-6.1-sol"]) {
    const { calls, fetcher } = mock(completed());
    assert.deepEqual(await personalAI(input(model), fetcher), {
      answer: completed().output[0].content[0].text,
    });
    assert.deepEqual(calls[0].body, {
      model,
      input: prompt,
      max_output_tokens: 4096,
      store: false,
      reasoning: { effort: "low" },
    });
    assert.equal(calls[0].url, "https://api.openai.com/v1/responses");
    assert.equal(calls[0].init.redirect, "manual");
    assert.ok(calls[0].init.signal instanceof AbortSignal);
  }
});
test("custom models preserve the existing payload and Gemini stays isolated", async () => {
  for (const model of ["custom-model", "GPT-6-LUNA", "gpt-6-luna-custom"]) {
    const { calls, fetcher } = mock(completed());
    await personalAI(input(model), fetcher);
    assert.deepEqual(calls[0].body, {
      model,
      input: prompt,
      max_output_tokens: 1500,
      store: false,
    });
  }
  const { calls, fetcher } = mock({ candidates: [{ content: { parts: [{ text: "제안" }] } }] });
  await personalAI(input("gpt-6-luna", "gemini"), fetcher);
  assert.equal(calls[0].init.headers.Authorization, undefined);
  assert.equal(calls[0].init.headers["x-goog-api-key"], key);
  assert.deepEqual(calls[0].body, {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { maxOutputTokens: 1500 },
  });
});
test("partial text is never returned for incomplete or unknown completion states", async () => {
  for (const status of ["incomplete", "failed", "in_progress", "queued", "cancelled", undefined])
    await safeFailure({ ...completed("private-provider-detail"), status }, 502);
});
test("refusals or provider errors cannot be hidden alongside completed text", async () => {
  await safeFailure({ ...completed(), error: { message: "private-provider-detail" } }, 502);
  for (const content of [
    [{ type: "refusal", refusal: "private-provider-detail" }],
    [
      { type: "output_text", text: "一部" },
      { type: "refusal", refusal: "private-provider-detail" },
    ],
  ])
    await safeFailure({ status: "completed", output: [message(content)] }, 502);
});
test("malformed items, unfinished messages and whitespace output fail closed", async () => {
  for (const value of [
    null,
    [],
    {},
    { status: "completed", output: [] },
    completed("  \n"),
    { status: "completed", output: [null] },
    {
      status: "completed",
      output: [{ ...message([{ type: "output_text", text: "partial" }]), status: "incomplete" }],
    },
    { status: "completed", output: [message([{ type: "output_text", text: { secret: key } }])] },
    {
      status: "completed",
      output: [message([{ type: "unknown", text: "private-provider-detail" }])],
    },
  ])
    await safeFailure(value, 502);
});
test("reasoning content is not exposed and complete text blocks retain order", async () => {
  const { fetcher } = mock({
    status: "completed",
    output: [
      { type: "reasoning", summary: [{ text: "private-provider-detail" }] },
      message([
        { type: "output_text", text: "질문" },
        { type: "output_text", text: "개선" },
      ]),
      message([{ type: "output_text", text: "확인" }]),
    ],
  });
  assert.deepEqual(await personalAI(input(), fetcher), { answer: "질문\n개선\n확인" });
});
test("upstream errors are classified without retry or leaking provider bodies", async () => {
  for (const provider of ["openai", "gemini"])
    for (const [upstream, expected] of [
      [400, 400],
      [401, 400],
      [403, 400],
      [429, 429],
      [500, 502],
      [503, 502],
      [302, 400],
      [307, 400],
    ])
      await safeFailure(
        () => new Response(key + prompt + "private-provider-detail", { status: upstream }),
        expected,
        provider,
      );
});
test("Gemini invalid JSON is rejected without reflecting private details or retrying", async () => {
  await safeFailure(() => new Response(key + prompt + "private-provider-detail"), 502, "gemini");
});
test("Gemini absent and whitespace-only output are safe failures, never empty successes", async () => {
  for (const response of [
    {},
    { candidates: [] },
    { candidates: [{ content: { parts: [] } }] },
    { candidates: [{ content: { parts: [{ text: "  \n" }] } }] },
  ])
    await safeFailure(response, 502, "gemini");
});
test("invalid, oversized, or broken response bodies have safe errors", async () => {
  for (const response of [
    () => new Response("private-provider-detail"),
    () => new Response(JSON.stringify(completed("x".repeat(256001)))),
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new Error(key));
          },
        }),
      ),
  ])
    await safeFailure(response, 502);
});
test("network failures and aborts are not retried or silently upgraded", async () => {
  for (const error of [
    new Error(key + prompt),
    new DOMException("private-provider-detail", "TimeoutError"),
  ])
    await safeFailure(() => {
      throw error;
    }, 503);
});
test("confirmation and model settings cannot be bypassed by extra client fields", async () => {
  for (const change of [
    { confirmed: false },
    { reasoning: { effort: "max" } },
    { max_output_tokens: 99999 },
    { model: "../../outside" },
  ]) {
    const { calls, fetcher } = mock(completed());
    await assert.rejects(personalAI({ ...input(), ...change }, fetcher));
    assert.equal(calls.length, 0);
  }
});
