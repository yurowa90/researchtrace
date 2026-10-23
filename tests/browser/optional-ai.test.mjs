import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, readdir, cp, symlink, writeFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import "../register.mjs";

// Real component in Vinext; every AI HTTP call is intercepted with synthetic responses.
// No API keys, student records or external model requests are used.
const root = fileURLToPath(new URL("../../", import.meta.url));
let directory,
  server,
  browser,
  baseURL,
  log = "";
before(
  async () => {
    await mkdir(resolve(root, "work"), { recursive: true });
    directory = await mkdtemp(resolve(root, "work/school-browser-"));
    const excluded = new Set([
      "node_modules",
      "work",
      "outputs",
      "dist",
      ".git",
      ".next",
      ".vinext",
      ".wrangler",
      ".sites-runtime",
    ]);
    for (const name of await readdir(root)) {
      if (excluded.has(name) || name.startsWith(".env") || name.startsWith(".dev.vars")) continue;
      await cp(resolve(root, name), resolve(directory, name), { recursive: true });
    }
    await symlink(resolve(root, "node_modules"), resolve(directory, "node_modules"), "dir");
    await mkdir(resolve(directory, "app/optional-ai-check"), { recursive: true });
    await writeFile(
      resolve(directory, "app/optional-ai-check/page.tsx"),
      `
      "use client";
      import { useEffect, useState } from 'react';
      import { OptionalAI } from '../school/optional-ai';
      export default function Page(){
        useEffect(()=>{document.documentElement.dataset.aiReady='true'},[]);
        const [prompt,setPrompt]=useState('가상 탐구: 빛과 새싹 성장');
        const [scope,setScope]=useState('synthetic-a');
        const [busy,setBusy]=useState(false);
        const [error,setError]=useState('');
        return <main>
          <label>검토 문구<textarea value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
          <button onClick={()=>setScope('synthetic-b')}>가상 대상 전환</button>
          <p role="alert">{error}</p>
          <OptionalAI prompt={prompt} scope={scope} busy={busy}
            run={async(work)=>{setBusy(true);setError('');try{await work()}catch(e){setError(e.message)}finally{setBusy(false)}}}
            send={async(input)=>{const r=await fetch('/api/trace/ai',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});const v=await r.json();if(!r.ok)throw Error(v.error);return v}}/>
        </main>;
      }`,
    );
    await writeFile(resolve(directory, ".dev.vars"), "TRACE_AUTH_MODE=google\n", { mode: 0o600 });
    const listener = createServer();
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    const port = listener.address().port;
    await new Promise((r) => listener.close(r));
    const env = {
      ...process.env,
      NODE_ENV: "development",
      CHOKIDAR_USEPOLLING: "true",
      // Match the existing school harness: always select Vite polling for this test.
      // This is a local watcher switch, not a permission or sandbox bypass.
      CODEX_SANDBOX: "seatbelt",
      CLOUDFLARE_CF_FETCH_ENABLED: "false",
      WRANGLER_SEND_METRICS: "false",
      WRANGLER_WRITE_LOGS: "false",
    };
    for (const key of Object.keys(env)) if (key.startsWith("TRACE_")) delete env[key];
    env.TRACE_BUILD_TARGET = "school";
    server = spawn(
      process.execPath,
      [resolve(root, "node_modules/vinext/dist/cli.js"), "dev", "--port", String(port)],
      { cwd: directory, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    server.stdout.on("data", (c) => {
      log = (log + c).slice(-10000);
    });
    server.stderr.on("data", (c) => {
      log = (log + c).slice(-10000);
    });
    baseURL = "http://localhost:" + port;
    const deadline = Date.now() + 60000;
    while (true) {
      if (server.exitCode !== null) throw new Error(log);
      try {
        if ((await fetch(baseURL, { signal: AbortSignal.timeout(2000) })).ok) break;
      } catch {}
      if (Date.now() > deadline) throw new Error(log);
      await new Promise((r) => setTimeout(r, 250));
    }
    browser = await chromium.launch({ headless: true });
  },
  { timeout: 90000 },
);
after(async () => {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await Promise.race([once(server, "exit"), new Promise((r) => setTimeout(r, 3000))]);
    if (server.exitCode === null) server.kill("SIGKILL");
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

const key = "synthetic-browser-key-only";
async function pageFixture(t) {
  const page = await browser.newPage();
  page.setDefaultTimeout(7000);
  const errors = [],
    calls = [];
  let respond = async (route) => route.fulfill({ json: { answer: "가상 피드백 결과" } });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/trace/ai", async (route) => {
    calls.push(route.request().postDataJSON());
    await respond(route);
  });
  await page.goto(baseURL + "/optional-ai-check");
  assert.match(
    await page.locator("body").innerText(),
    /개인 API 키가 있는 경우 직접 요청/,
    "fixture page failed: " + JSON.stringify({ url: page.url(), errors, log: log.slice(-1500) }),
  );
  await page.waitForFunction(() => document.documentElement.dataset.aiReady === "true");
  await page.getByText("개인 API 키가 있는 경우 직접 요청", { exact: true }).click();
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  return {
    page,
    calls,
    response: (handler) => {
      respond = handler;
    },
  };
}
async function consent(page) {
  await page.getByLabel("개인 API 키", { exact: true }).fill(key);
  await page.getByRole("checkbox").check();
}
const submit = (page) => page.getByRole("button", { name: "검토한 문구 전송", exact: true });
const shown = async (page) => page.getByText("가상 피드백 결과", { exact: true }).waitFor();

test("provider/model changes reset consent and credentials, keeping Gemini and custom inputs", async (t) => {
  const { page, calls } = await pageFixture(t);
  assert.equal(await page.getByLabel("제공자", { exact: true }).inputValue(), "gemini");
  await page.getByLabel("모델 이름", { exact: true }).fill("synthetic-gemini");
  await consent(page);
  await page.getByLabel("제공자", { exact: true }).selectOption("openai");
  assert.equal(await page.getByLabel("피드백 모델").inputValue(), "gpt-6-luna");
  assert.equal(await page.getByRole("checkbox").isChecked(), false);
  assert.equal(await page.getByLabel("개인 API 키", { exact: true }).inputValue(), "");
  assert.equal(await submit(page).isDisabled(), true);
  await consent(page);
  await page.getByLabel("피드백 모델").selectOption("gpt-6.1-sol");
  assert.equal(await page.getByRole("checkbox").isChecked(), false);
  await page.getByLabel("피드백 모델").selectOption("custom");
  await page.getByLabel("모델 이름", { exact: true }).fill("my-model");
  await consent(page);
  await submit(page).click();
  await shown(page);
  assert.deepEqual(calls[0], {
    provider: "openai",
    model: "my-model",
    key,
    prompt: "가상 탐구: 빛과 새싹 성장",
    confirmed: true,
  });
  await page.getByLabel("제공자", { exact: true }).selectOption("gemini");
  assert.equal(await page.getByText("가상 피드백 결과", { exact: true }).count(), 0);
  await page.getByLabel("모델 이름", { exact: true }).fill("synthetic-gemini");
  await consent(page);
  await submit(page).click();
  await shown(page);
  assert.equal(calls[1].provider, "gemini");
  assert.equal(calls[1].model, "synthetic-gemini");
});

test("presets send one reviewed request, clear the key and never save the result", async (t) => {
  const { page, calls } = await pageFixture(t);
  await page.getByLabel("제공자", { exact: true }).selectOption("openai");
  for (const model of ["gpt-6-luna", "gpt-6.1-sol"]) {
    await page.getByLabel("피드백 모델").selectOption(model);
    await consent(page);
    await submit(page).click();
    await shown(page);
    assert.equal(calls.at(-1).model, model);
    assert.equal(await page.getByLabel("개인 API 키", { exact: true }).inputValue(), "");
    assert.equal(await page.getByRole("checkbox").isChecked(), false);
    assert.equal(
      await page
        .getByText("사실을 확인하고 자신의 말로 기록하세요. 자동 저장되지 않습니다.")
        .count(),
      1,
    );
  }
  assert.equal(calls.length, 2);
  const storage = await page.evaluate(() => ({
    local: Object.values(localStorage),
    session: Object.values(sessionStorage),
  }));
  assert.equal(JSON.stringify(storage).includes(key), false);
  assert.equal(JSON.stringify(storage).includes("가상 피드백 결과"), false);
});

test("edited prompt and changed student clear consent, key and previous answer", async (t) => {
  const { page } = await pageFixture(t);
  await page.getByLabel("제공자", { exact: true }).selectOption("openai");
  await consent(page);
  await submit(page).click();
  await shown(page);
  await consent(page);
  await page.getByLabel("검토 문구").fill("다른 가상 탐구");
  assert.equal(await page.getByText("가상 피드백 결과", { exact: true }).count(), 0);
  await page.getByText("개인 API 키가 있는 경우 직접 요청", { exact: true }).click();
  assert.equal(await page.getByRole("checkbox").isChecked(), false);
  assert.equal(await page.getByLabel("개인 API 키", { exact: true }).inputValue(), "");
  await consent(page);
  await page.getByRole("button", { name: "가상 대상 전환" }).click();
  await page.getByText("개인 API 키가 있는 경우 직접 요청", { exact: true }).click();
  assert.equal(await page.getByRole("checkbox").isChecked(), false);
  assert.equal(await page.getByLabel("개인 API 키", { exact: true }).inputValue(), "");
});

test("double submission is blocked and a late answer cannot leak into edited context", async (t) => {
  const f = await pageFixture(t),
    { page, calls } = f;
  let release;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  f.response(async (route) => {
    await waiting;
    await route.fulfill({ json: { answer: "이전 문구의 늦은 응답" } });
  });
  await page.getByLabel("제공자", { exact: true }).selectOption("openai");
  await consent(page);
  const requested = page.waitForRequest("**/api/trace/ai");
  await page.locator("form").evaluate((form) => {
    form.requestSubmit();
    form.requestSubmit();
  });
  // Assert the observable single request after the response below; the request
  // event may precede our route handler. Native validity and local guards both apply.
  assert.equal((await requested).postDataJSON().model, "gpt-6-luna");
  assert.equal(await page.getByRole("button", { name: "AI 응답 기다리는 중…" }).isDisabled(), true);
  await page.getByLabel("검토 문구").fill("새로 검토하는 문구");
  const received = page.waitForResponse("**/api/trace/ai");
  release();
  await received;
  await page.getByText("개인 API 키가 있는 경우 직접 요청", { exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('input[name="key"]').disabled);
  assert.equal(await page.getByText("이전 문구의 늦은 응답", { exact: true }).count(), 0);
  assert.equal(calls.length, 1);
});

test("failed retries clear old answers without automatic retry or model escalation", async (t) => {
  const f = await pageFixture(t),
    { page, calls } = f;
  await page.getByLabel("제공자", { exact: true }).selectOption("openai");
  await consent(page);
  await submit(page).click();
  await shown(page);
  f.response((route) => route.fulfill({ status: 429, json: { error: "가상 한도 제한" } }));
  await consent(page);
  await submit(page).click();
  await page.getByRole("alert").filter({ hasText: "가상 한도 제한" }).waitFor();
  assert.equal(await page.getByText("가상 피드백 결과", { exact: true }).count(), 0);
  assert.equal(await page.getByLabel("개인 API 키", { exact: true }).inputValue(), "");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.model === "gpt-6-luna"));
});

test("a late provider error is suppressed after switching the reviewed context", async (t) => {
  const f = await pageFixture(t),
    { page, calls } = f;
  let release;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  f.response(async (route) => {
    await waiting;
    await route.fulfill({ status: 502, json: { error: "이전 문구 요청의 오류" } });
  });
  await page.getByLabel("제공자", { exact: true }).selectOption("openai");
  await consent(page);
  const requested = page.waitForRequest("**/api/trace/ai");
  await submit(page).click();
  await requested;
  await page.getByRole("button", { name: "가상 대상 전환" }).click();
  const received = page.waitForResponse("**/api/trace/ai");
  release();
  await received;
  await page.getByText("개인 API 키가 있는 경우 직접 요청", { exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('input[name="key"]').disabled);
  assert.equal(await page.getByRole("alert").innerText(), "");
  assert.equal(calls.length, 1);
});
