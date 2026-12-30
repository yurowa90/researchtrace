import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:net";
import { once } from "node:events";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

// Real browser + API + local D1. All writes are confined to a fresh fixture
// checkout. No cloud credentials, production files or mocked route responses.
const root = fileURLToPath(new URL("../../", import.meta.url));
const run = promisify(execFile);
let directory, server, browser, baseURL, siteId, serverEnv, serverPort;
let serverLog = "";

async function fixtureJSON(response) {
  const contentType = response.headers()["content-type"] || "";
  if (!contentType.includes("application/json")) {
    const text = await response.text();
    const diagnostic = {
      status: response.status(),
      path: new URL(response.url()).pathname,
      contentType,
      title: text.match(/<title[^>]*>([^<]{0,150})<\/title>/i)?.[1] || "",
      serverErrors: serverLog
        .split("\n")
        .filter((line) => /Error|ERR_|Failed|Parse|cannot|Cannot|D1|SQLITE/.test(line))
        .slice(-20),
    };
    await writeFile(
      resolve(root, "work/portal-response-diagnostic.json"),
      JSON.stringify(diagnostic, null, 2),
    );
    throw new Error("Fixture API returned a non-JSON response: " + JSON.stringify(diagnostic));
  }
  return response.json();
}

async function stopServer() {
  if (!server || server.exitCode !== null) return;
  server.kill("SIGTERM");
  await Promise.race([
    once(server, "exit"),
    new Promise((resolve) => {
      const timer = setTimeout(resolve, 5000);
      timer.unref();
    }),
  ]);
  if (server.exitCode === null) {
    server.kill("SIGKILL");
    await once(server, "exit");
  }
}
async function startPortal(mode) {
  await stopServer();
  await writeFile(
    resolve(directory, ".dev.vars"),
    `TRACE_PORTAL_MODE=${mode}\nTRACE_HOME_SITE_ID=${siteId}\n`,
    { mode: 0o600 },
  );
  serverLog = "";
  baseURL = `http://localhost:${serverPort}`;
  server = spawn(
    process.execPath,
    [resolve(root, "node_modules/vinext/dist/cli.js"), "dev", "--port", String(serverPort)],
    { cwd: directory, env: serverEnv, stdio: ["ignore", "pipe", "pipe"] },
  );
  server.stdout.on("data", (chunk) => {
    serverLog = (serverLog + chunk).slice(-12000);
  });
  server.stderr.on("data", (chunk) => {
    serverLog = (serverLog + chunk).slice(-12000);
  });
  const deadline = Date.now() + 60_000;
  while (true) {
    if (server.exitCode !== null) throw new Error(`Local server stopped: ${serverLog}`);
    try {
      const response = await fetch(baseURL, { signal: AbortSignal.timeout(2000) });
      if (response.ok) break;
    } catch {
      /* Wait for local startup only. */
    }
    if (Date.now() > deadline) throw new Error(`Local server did not start: ${serverLog}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

before(
  async () => {
    await mkdir(resolve(root, "work"), { recursive: true });
    directory = await mkdtemp(resolve(tmpdir(), "trace-portal-browser-"));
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
      // The dev server prepares these static assets. Avoid delayed copy events
      // restarting the Worker while the local database is being initialized.
      await cp(resolve(root, name), resolve(directory, name), {
        recursive: true,
        filter: (path) => path !== resolve(root, "public/trace-pdfjs"),
      });
    }
    await symlink(resolve(root, "node_modules"), resolve(directory, "node_modules"), "dir");
    // Fixture sources stay fixed. Delayed filesystem events from copying or
    // restarting the checkout must not restart Vite during Worker setup.
    await rename(resolve(directory, "vite.config.ts"), resolve(directory, "browser-app.vite.ts"));
    await writeFile(
      resolve(directory, "vite.config.ts"),
      `import config from './browser-app.vite';
import { mergeConfig } from 'vite';
export default async env => mergeConfig(await config(env), { server: { watch: null } });
`,
    );
    const hosting = JSON.parse(await readFile(resolve(root, ".openai/hosting.json"), "utf8"));
    await writeFile(
      resolve(directory, ".dev.vars"),
      `TRACE_PORTAL_MODE=admin\nTRACE_HOME_SITE_ID=${hosting.project_id}\n`,
      { mode: 0o600 },
    );
    const config = resolve(directory, "browser.wrangler.json");
    await writeFile(
      config,
      JSON.stringify({
        name: "trace-browser-test",
        compatibility_date: "2026-05-15",
        d1_databases: [
          {
            binding: "DB",
            database_name: "site-creator-d1",
            database_id: "00000000-0000-4000-8000-000000000000",
          },
        ],
      }),
    );
    const migrations = (await readdir(resolve(root, "drizzle")))
      .filter((name) => name.endsWith(".sql"))
      .sort();
    const sql = (
      await Promise.all(migrations.map((name) => readFile(resolve(root, "drizzle", name), "utf8")))
    ).join("\n");
    const schema = resolve(directory, "browser-schema.sql");
    await writeFile(schema, sql);
    const env = {
      ...process.env,
      NODE_ENV: "development",
      CHOKIDAR_USEPOLLING: "true",
      TRACE_ENABLE_LOCAL_DEMO: "true",
      CLOUDFLARE_CF_FETCH_ENABLED: "false",
      WRANGLER_SEND_METRICS: "false",
      WRANGLER_WRITE_LOGS: "false",
    };
    for (const key of Object.keys(env))
      if (key.startsWith("TRACE_") && key !== "TRACE_ENABLE_LOCAL_DEMO") delete env[key];
    await run(
      process.execPath,
      [
        resolve(root, "node_modules/wrangler/bin/wrangler.js"),
        "d1",
        "execute",
        "DB",
        "--local",
        "--config",
        config,
        "--persist-to",
        resolve(directory, ".wrangler/state"),
        "--file",
        schema,
      ],
      { cwd: directory, env, timeout: 60_000 },
    );
    const portServer = createServer();
    portServer.listen(0, "127.0.0.1");
    await once(portServer, "listening");
    const port = portServer.address().port;
    await new Promise((resolve) => portServer.close(resolve));
    siteId = hosting.project_id;
    serverEnv = env;
    serverPort = port;
    await startPortal("admin");
    browser = await chromium.launch({ headless: true });
  },
  { timeout: 120_000 },
);

after(async () => {
  await browser?.close();
  await stopServer();
  if (directory) await rm(directory, { recursive: true, force: true });
});

test(
  "admin navigation, student deep link and history keep the selected screen",
  { timeout: 60000 },
  async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${baseURL}/?tab=students`);
    await page.getByRole("heading", { name: "학생 관리", exact: true }).waitFor();
    await page.getByRole("link", { name: /TRACE.*학교 관리자/ }).click();
    await page
      .getByRole("heading", { name: "학교 운영 현황", exact: true })
      .waitFor({ timeout: 5000 });
    const response = await page.request.get(`${baseURL}/api/admin`);
    assert.equal(response.status(), 200);
    const report = await response.json();
    assert.equal(report.data.viewer.role, "admin");
    const student = report.data.students[0];
    assert.ok(student);
    await page.goto(`${baseURL}/workspace?view=records&student=${student.id}`);
    await page
      .getByRole("heading", { name: /학생부 원본/ })
      .first()
      .waitFor();
    assert.ok((await page.locator("body").innerText()).includes(student.name));
    await page.getByRole("link", { name: "관리자 운영 화면", exact: true }).click();
    await page.getByRole("heading", { name: "학교 운영 현황", exact: true }).waitFor();
    await page
      .getByRole("navigation", { name: "관리자 메뉴", exact: true })
      .getByRole("button", { name: "학생 관리", exact: true })
      .click();
    await page.getByRole("heading", { name: "학생 관리", exact: true }).waitFor();
    await page.goBack();
    await page.getByRole("heading", { name: "학교 운영 현황", exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await page.close();
  },
);

test(
  "administrator reviews teacher navigation and sample students without enabled write controls",
  { timeout: 60000 },
  async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [],
      writes = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (request.method() === "POST" && new URL(request.url()).pathname.startsWith("/api/"))
        writes.push(request.url());
    });
    await page.goto(baseURL);
    await page.getByRole("heading", { name: "학교 운영 현황", exact: true }).waitFor();
    await page.getByRole("link", { name: "교사 화면 검토", exact: true }).click();
    await page.getByRole("heading", { name: "오늘의 학급 지도", exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/review/teacher");
    const report = await (await page.request.get(`${baseURL}/api/teacher`)).json();
    const sample = report.data.students.find((student) => student.isExample);
    assert.ok(sample);
    await page.getByRole("checkbox", { name: "예시 학생 표시", exact: true }).check();
    const navigation = page.getByRole("navigation", { name: "교사 주요 메뉴", exact: true });
    await navigation.getByRole("button", { name: "담당 학생", exact: true }).click();
    await page.getByRole("heading", { name: sample.name, exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/review/teacher");
    for (const label of ["학생 한 명 등록", "엑셀로 여러 명 등록"])
      assert.equal(await page.getByRole("button", { name: label, exact: true }).isDisabled(), true);
    await navigation.getByRole("button", { name: "학생부 원본", exact: true }).click();
    await page
      .getByRole("heading", { name: /학생부 원본/ })
      .first()
      .waitFor();
    for (const button of await page
      .getByRole("button", { name: /^(여러 원본 등록|학생부 업로드|원본 추가)$/ })
      .all())
      assert.equal(await button.isDisabled(), true);
    for (const input of await page.locator('input[type="file"]').all())
      assert.equal(await input.isDisabled(), true);
    await navigation.getByRole("button", { name: "Work 결과", exact: true }).click();
    await page.getByRole("heading", { name: "Work 분석 결과 가져오기", exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/review/teacher");
    // Reading a local JSON file is allowed; saving an imported profile is not.
    for (const button of await page
      .getByRole("button", { name: "검토한 결과 저장", exact: true })
      .all())
      assert.equal(await button.isDisabled(), true);
    await navigation.getByRole("button", { name: "사용 안내", exact: true }).click();
    await page.getByRole("heading", { name: "교사 사용 안내", exact: true }).waitFor();
    await page.getByRole("link", { name: /TRACE.*교사 지도실/ }).click();
    await page.getByRole("heading", { name: "오늘의 학급 지도", exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/review/teacher");
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    await page.close();
  },
);

test(
  "administrator reviews a selected student with read-only navigation and rejects an unknown student",
  { timeout: 60000 },
  async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [],
      writes = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (request.method() === "POST" && new URL(request.url()).pathname.startsWith("/api/"))
        writes.push(request.url());
    });
    const portal = await (await page.request.get(`${baseURL}/api/portal`)).json();
    const sample = portal.students.find((student) => student.isExample);
    assert.ok(sample);
    await page.goto(baseURL);
    await page.getByRole("heading", { name: "학교 운영 현황", exact: true }).waitFor();
    await page.getByRole("link", { name: "학생 화면 검토", exact: true }).click();
    await page.getByRole("heading", { name: "열람할 학생을 선택하세요", exact: true }).waitFor();
    await page
      .getByRole("button")
      .filter({ hasText: `${sample.name} · ${sample.studentNumber}` })
      .click();
    await page.getByRole("heading", { name: `${sample.name}님의 오늘`, exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/review/student");
    assert.equal(new URL(page.url()).searchParams.get("student"), String(sample.id));
    assert.equal(
      await page.getByRole("combobox", { name: "열람할 학생", exact: true }).inputValue(),
      String(sample.id),
    );
    const report = await (
      await page.request.get(`${baseURL}/api/student?student=${sample.id}`)
    ).json();
    assert.equal(report.readOnly, true);
    assert.deepEqual(
      report.data.students.map((student) => student.id),
      [sample.id],
    );
    assert.equal(await page.getByRole("button", { name: "새 질문", exact: true }).count(), 0);
    await page
      .getByRole("navigation", { name: "학생 주요 메뉴", exact: true })
      .getByRole("button", { name: "내 질문·실행 기록", exact: true })
      .click();
    await page.getByRole("heading", { name: "내 질문·실행 기록", exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/review/student");
    assert.equal(
      await page
        .getByRole("button", { name: /^(기록 작성|기록 수정|실행 결과 제출|다음 질문 연결)$/ })
        .count(),
      0,
    );
    await page.goto(`${baseURL}/review/student?view=journal&entry=new&student=${sample.id}`);
    await page.getByRole("heading", { name: "내 질문·실행 기록", exact: true }).waitFor();
    assert.equal(
      await page.getByRole("dialog", { name: "나의 기록 작성", exact: true }).count(),
      0,
    );
    await page.getByRole("link", { name: /TRACE.*나의 탐구 기록/ }).click();
    await page.getByRole("heading", { name: `${sample.name}님의 오늘`, exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/review/student");
    assert.equal(new URL(page.url()).searchParams.get("student"), String(sample.id));
    const unknownId = Math.max(...portal.students.map((student) => student.id)) + 1;
    assert.equal(
      (await page.request.get(`${baseURL}/api/student?student=${unknownId}`)).status(),
      403,
    );
    await page.goto(`${baseURL}/review/student?student=${unknownId}`);
    await page.getByRole("heading", { name: "학생 접근 권한 확인", exact: true }).waitFor();
    assert.equal(
      await page.getByRole("navigation", { name: "학생 주요 메뉴", exact: true }).count(),
      0,
    );
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    await page.close();
  },
);

test(
  "pending local sign-in cannot render administrator review shells",
  { timeout: 60000 },
  async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${baseURL}/signin-with-chatgpt?return_to=%2F`);
    for (const route of ["teacher", "student"]) {
      await page.goto(`${baseURL}/review/${route}`);
      await page
        .getByRole("heading", { name: "관리자 전용 검토 화면입니다", exact: true })
        .waitFor();
      assert.equal(
        await page.getByRole("navigation", { name: /^(교사|학생) 주요 메뉴$/ }).count(),
        0,
      );
      assert.equal(
        await page.getByRole("heading", { name: "열람할 학생을 선택하세요", exact: true }).count(),
        0,
      );
    }
    await context.close();
  },
);

test(
  "local sign-in cannot inherit the privileged demo school role",
  { timeout: 60000 },
  async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${baseURL}/signin-with-chatgpt?return_to=%2F`);
    const response = await page.request.get(`${baseURL}/api/admin`);
    assert.equal(response.status(), 403);
    const portal = await page.request.get(`${baseURL}/api/portal`);
    const data = await portal.json();
    assert.equal(data.viewer.status, "pending");
    assert.deepEqual(data.students, []);
    const rejected = await page.request.post(`${baseURL}/api/admin`, {
      headers: { Origin: "https://other.example" },
      data: { action: "approveTeacher", userId: 1 },
    });
    assert.equal(rejected.status(), 403);
    await context.close();
  },
);

test(
  "approved student opens and cancels a deep-linked question without exposing another student",
  { timeout: 90000 },
  async () => {
    const admin = await browser.newContext();
    const portal = await (await admin.request.get(`${baseURL}/api/portal`)).json();
    // Create the local login before the administrator links the student roster.
    // This test also runs independently with --test-name-pattern.
    const pending = await browser.newContext();
    await pending.request.get(`${baseURL}/signin-with-chatgpt?return_to=%2F`);
    const pendingPortal = await fixtureJSON(await pending.request.get(`${baseURL}/api/portal`));
    assert.equal(pendingPortal.viewer.status, "pending");
    await pending.close();
    const registration = await admin.request.post(`${baseURL}/api/admin`, {
      data: {
        action: "addStudent",
        classId: portal.classes[0].id,
        studentNumber: "00999",
        name: "브라우저 검증 학생",
        email: "seedy@sites.test",
      },
    });
    assert.equal(registration.status(), 200);
    const { student } = await registration.json();
    await admin.close();
    await startPortal("student");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${baseURL}/signin-with-chatgpt?return_to=%2F`);
    await page.getByRole("heading", { name: "브라우저 검증 학생님의 오늘", exact: true }).waitFor();
    await page.goto(`${baseURL}/?view=journal&entry=new`);
    await page.getByRole("dialog", { name: "나의 기록 작성", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await page
      .getByRole("dialog", { name: "나의 기록 작성", exact: true })
      .waitFor({ state: "hidden" });
    await page.getByRole("link", { name: /TRACE.*나의 탐구 기록/ }).click();
    await page
      .getByRole("heading", { name: "브라우저 검증 학생님의 오늘", exact: true })
      .waitFor({ timeout: 5000 });
    const result = await (await page.request.get(`${baseURL}/api/student`)).json();
    assert.deepEqual(
      result.data.students.map((row) => row.id),
      [student.id],
    );
    const other = await page.request.get(`${baseURL}/api/student?student=${portal.students[0].id}`);
    assert.equal(other.status(), 403);
    assert.deepEqual(errors, []);
    await context.close();
  },
);

test(
  "teacher workspace navigation and logo return to the teaching home",
  { timeout: 90000 },
  async () => {
    await startPortal("teacher");
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${baseURL}/?view=guide`);
    await page.getByRole("heading", { name: "교사 사용 안내", exact: true }).waitFor();
    await page.getByRole("link", { name: /TRACE.*교사 지도실/ }).click();
    await page
      .getByRole("heading", { name: "교사 사용 안내", exact: true })
      .waitFor({ state: "hidden", timeout: 5000 });
    const response = await page.request.get(`${baseURL}/api/teacher`);
    assert.equal(response.status(), 200);
    assert.deepEqual(errors, []);
    await page.close();
  },
);
