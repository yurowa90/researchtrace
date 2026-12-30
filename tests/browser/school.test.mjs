import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, readdir, cp, symlink, writeFile, readFile, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import "../register.mjs";
const { fixture } = await import("../trace-fixture.mjs");
const { seedIdStudent } = await import("../trace-id-student-fixture.mjs");

// Real Vinext browser UI + actual SchoolService with a synthetic Store.
// OAuth/Drive HTTP boundaries are intercepted; this is not live Google E2E.
const root = fileURLToPath(new URL("../../", import.meta.url));
let directory,
  server,
  browser,
  baseURL,
  log = "";
before(
  async () => {
    await mkdir(resolve(root, "work"), { recursive: true });
    directory = await mkdtemp(resolve(tmpdir(), "trace-school-browser-"));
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
      // Vite regenerates the pinned PDF.js distribution during startup.
      // Copying its hundreds of cached files first can exhaust the setup timeout.
      await cp(resolve(root, name), resolve(directory, name), {
        recursive: true,
        filter: (path) => path !== resolve(root, "public/trace-pdfjs"),
      });
    }
    // Parallel disposable schools must not invalidate each other's Vite dependency cache.
    const modules = resolve(directory, "node_modules");
    await mkdir(modules);
    for (const name of await readdir(resolve(root, "node_modules"))) {
      if (name.startsWith(".vite")) continue;
      await symlink(resolve(root, "node_modules", name), resolve(modules, name));
    }
    await mkdir(resolve(directory, "app/pilot-check"), { recursive: true });
    await writeFile(
      resolve(directory, "app/pilot-check/page.tsx"),
      `import { SchoolPortal } from '../school/portal'; export default function Page(){return <SchoolPortal enabled pilot feedback/>;}`,
    );
    await mkdir(resolve(directory, "app/feedback-check"), { recursive: true });
    await writeFile(
      resolve(directory, "app/feedback-check/page.tsx"),
      `import { SchoolPortal } from '../school/portal'; export default function Page(){return <SchoolPortal enabled feedback/>;}`,
    );
    await mkdir(resolve(directory, "app/student-feedback-check"), { recursive: true });
    await writeFile(
      resolve(directory, "app/student-feedback-check/page.tsx"),
      `import { SchoolPortal } from '../school/portal'; export default function Page(){return <SchoolPortal enabled feedback studentFeedback/>;}`,
    );
    // 3-A6: 학생 아이디 로그인 플래그가 켜진 화면(개발 서버의 환경값과 무관하게 확인).
    await mkdir(resolve(directory, "app/student-login-check"), { recursive: true });
    await writeFile(
      resolve(directory, "app/student-login-check/page.tsx"),
      `import { SchoolPortal } from '../school/portal'; export default function Page(){return <SchoolPortal enabled studentLogin/>;}`,
    );
    await writeFile(resolve(directory, ".dev.vars"), "TRACE_AUTH_MODE=google\n", { mode: 0o600 });
    await mkdir(resolve(directory, "app/portfolio-grade-check"), { recursive: true });
    await writeFile(
      resolve(directory, "app/portfolio-grade-check/page.tsx"),
      `import { StudentPortfolio } from '../school/student-portfolio'; export default function Page(){return <StudentPortfolio data={{student:{name:'가상학생',number:'10101',year:2026},entries:Array.from({length:40},(_,i)=>({id:'synthetic-'+i,kind:'activity' as const,title:'합성 인쇄 기록 '+i,body:'가상 활동 과정을 기록합니다. '.repeat(20),year:2026,revision:1,createdAt:'2026-10-10T00:00:00Z',updatedAt:'2026-10-10T00:00:00Z',authorName:'가상학생'})),generatedAt:'2026-10-10T00:00:00Z',sourceVersion:'synthetic-v1'}} syntheticGrades={{synthetic:true,semesters:[{label:'1학년 1학기',overall:3.2},{label:'1학년 2학기',overall:2.8},{label:'2학년 1학기',overall:2.4}]}}/>;}`,
    );
    // Scope controls live only in the disposable test app. Keep the real
    // component mounted without a wrapper key so its own scope boundary is tested.
    await mkdir(resolve(directory, "app/local-joint-scope-check"), { recursive: true });
    await writeFile(
      resolve(directory, "app/local-joint-scope-check/page.tsx"),
      `"use client";
import { useEffect, useState } from 'react';
import { LocalCandidateReview } from '../school/local-candidate-review';
export default function Page() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [viewerId, setViewerId] = useState('synthetic-local-viewer');
  const [studentId, setStudentId] = useState('synthetic-local-student');
  return <main>
    <output data-local-scope-ready={ready}>가상 준비:{String(ready)}</output>
    <button onClick={() => setStudentId('synthetic-local-student')}>가상 학생 A</button>
    <button onClick={() => setStudentId('synthetic-local-student-b')}>가상 학생 B</button>
    <button onClick={() => setViewerId('synthetic-local-viewer')}>가상 검수자 A</button>
    <button onClick={() => setViewerId('synthetic-local-viewer-b')}>가상 검수자 B</button>
    <output aria-label="현재 가상 학생">{studentId}</output>
    <output aria-label="현재 가상 검수자">{viewerId}</output>
    <LocalCandidateReview viewerId={viewerId} studentId={studentId}/>
  </main>;
}`,
    );
    const listener = createServer();
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    const port = listener.address().port;
    await new Promise((r) => listener.close(r));
    const env = {
      ...process.env,
      NODE_ENV: "development",
      CHOKIDAR_USEPOLLING: "true",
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
async function ui(f, actor, path = "") {
  const page = await browser.newPage({ viewport: { width: 1360, height: 1100 } }),
    errors = [],
    requests = [];
  let failSave = false,
    loseImportResponse = false;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/trace/**", async (route) => {
    const request = route.request(),
      u = new URL(request.url());
    requests.push({ path: u.pathname, method: request.method() });
    try {
      let data;
      if (u.pathname === "/api/trace/school") {
        if (request.method() === "GET")
          data = await f.service.view(
            actor,
            u.searchParams.get("student") || undefined,
            u.searchParams.get("perspective") || undefined,
            Number(u.searchParams.get("page") || 0),
            u.searchParams.get("archive") === "true",
          );
        else {
          if (failSave) {
            failSave = false;
            return route.fulfill({ status: 409, json: { error: "동시 저장 충돌" } });
          }
          const v = request.postDataJSON();
          if (v.action === "saveEntry" && v.viewerId !== actor.id)
            return route.fulfill({ status: 403, json: { error: "화면 계정이 바뀌었습니다." } });
          data = await f.service.write(actor.id, v.requestId, v.action, v.input);
        }
      } else if (u.pathname === "/api/trace/portfolio") {
        data = await f.service.portfolio(actor, u.searchParams.get("student"));
      } else if (u.pathname === "/api/trace/student-grades") {
        const { StudentGradeService } = await import("../../lib/trace/student-grade-service.ts");
        const grades = new StudentGradeService(f.store);
        if (request.method() === "GET")
          data =
            u.searchParams.get("manage") === "true"
              ? await grades.manage(actor, u.searchParams.get("student"))
              : await grades.view(actor, u.searchParams.get("student"));
        else {
          const v = request.postDataJSON();
          data = await grades.write(actor, v.studentId, v.requestId, v.input);
        }
      } else if (u.pathname === "/api/trace/student-files") {
        const body =
          request.method() === "POST" ? request.postDataJSON() : Object.fromEntries(u.searchParams);
        if (body.year !== undefined) body.year = Number(body.year);
        data = f.studentFilesRpc ? await f.studentFilesRpc(actor, body) : { available: false };
        // The real service has committed; only the browser response is lost.
        if (body.action === "import" && loseImportResponse) {
          loseImportResponse = false;
          return route.abort("connectionreset");
        }
      } else if (u.pathname === "/api/trace/files") {
        if (request.method() === "POST")
          data = await f.service.attach(
            actor.id,
            u.searchParams.get("requestId"),
            u.searchParams.get("student"),
            Number(u.searchParams.get("year")),
            u.searchParams.get("name"),
            new Uint8Array(request.postDataBuffer()),
            "application/pdf",
          );
        else {
          const { bytes } = await f.service.file(
            actor,
            u.searchParams.get("student"),
            u.searchParams.get("id"),
          );
          return route.fulfill({
            status: 200,
            contentType: "application/pdf",
            body: Buffer.from(bytes),
          });
        }
      } else if (u.pathname === "/api/trace/library") {
        const cursor = u.searchParams.get("cursor") || "2";
        const body =
          request.method() === "POST"
            ? request.postDataJSON()
            : {
                action: u.searchParams.get("action") || "list",
                cursor: /^\d+$/.test(cursor) ? Number(cursor) : cursor,
                query: u.searchParams.get("q") || "",
                year: Number(u.searchParams.get("year") || 0),
                id: u.searchParams.get("id"),
                number: Number(u.searchParams.get("number") || 0),
                perspective: u.searchParams.get("perspective") || "",
                state: u.searchParams.get("state") || "",
              };
        data = f.libraryRpc
          ? await f.libraryRpc(actor, body)
          : { items: [], nextCursor: null, scan: null };
      } else if (u.pathname === "/api/trace/review") {
        const { ReviewService } = await import("../../lib/trace/review-service.ts");
        const reviews = new ReviewService(f.store, f.secret);
        if (request.method() === "GET")
          data = await reviews.view(
            actor,
            u.searchParams.get("student"),
            u.searchParams.get("archive") === "true",
          );
        else {
          const v = request.postDataJSON();
          data = await reviews.write(actor.id, v.requestId, v.studentId, v.action, v.input);
        }
      } else if (u.pathname === "/api/trace/record-map") {
        const { RecordMapService } = await import("../../lib/trace/record-map-service.ts");
        const maps = new RecordMapService(f.store, f.secret);
        if (request.method() === "GET")
          data = await maps.view(
            actor,
            u.searchParams.get("student"),
            u.searchParams.get("archive") === "true",
          );
        else {
          const v = request.postDataJSON();
          assert.equal(v.viewerId, actor.id);
          data = await maps.write(actor.id, v.requestId, v.studentId, v.action, v.input, actor);
        }
      } else if (u.pathname === "/api/trace/review/evidence") {
        const { EvidenceService } = await import("../../lib/trace/review-evidence.ts");
        data = await new EvidenceService(f.store).view(
          actor,
          u.searchParams.get("student"),
          Number(u.searchParams.get("revision")),
          u.searchParams.get("id"),
          u.searchParams.get("archive") === "true",
        );
      } else if (u.pathname === "/api/trace/pilot-feedback") {
        const { PilotFeedbackService } = await import("../../lib/trace/pilot-feedback.ts");
        const feedback = new PilotFeedbackService(f.store, f.secret);
        if (request.method() === "GET") data = await feedback.list(actor);
        else {
          const v = request.postDataJSON();
          data = await feedback.submit(actor, v.requestId, v.input);
        }
      } else if (u.pathname === "/api/trace/prompt") {
        const v = request.postDataJSON();
        data = { prompt: await f.service.prompt(actor, v.studentId, v.entryIds) };
      } else if (u.pathname === "/api/trace/history")
        data = await f.service.history(
          actor,
          u.searchParams.get("student"),
          u.searchParams.get("entry"),
          Number(u.searchParams.get("revision")),
        );
      else return route.fulfill({ status: 401, json: { error: "로그인이 필요합니다." } });
      await route.fulfill({ status: 200, json: data });
    } catch (e) {
      await route.fulfill({ status: e.status || 500, json: { error: e.message, code: e.code } });
    }
  });
  await page.goto(baseURL + path);
  return {
    page,
    errors,
    requests,
    failNextSave: () => {
      failSave = true;
    },
    loseNextImportResponse: () => {
      loseImportResponse = true;
    },
  };
}

async function defaultSchoolApi(route) {
  const request = route.request(),
    url = new URL(request.url());
  if (
    url.pathname === "/api/trace/student-files" &&
    request.method() === "GET" &&
    (url.searchParams.get("action") || "capabilities") === "capabilities"
  )
    return route.fulfill({ status: 200, json: { available: false } });
  if (url.pathname === "/api/trace/library" && request.method() === "GET")
    return route.fulfill({ status: 200, json: { items: [], nextCursor: null, scan: null } });
  return route.fulfill({ status: 401, json: { error: "로그인이 필요합니다." } });
}

// Browser requests exercise SchoolService and the synthetic Apps Script/Drive
// implementation. Hooks delay responses; they do not invent successful writes.
async function studentImportFixture(count = 1) {
  const { ready } = await import("../trace-student-import-helper.mjs");
  const x = await ready(count);
  x.calls = [];
  x.f.studentFilesRpc = async (actor, input) => {
    x.calls.push(structuredClone(input));
    await x.beforeStudentFiles?.(input);
    const { action, ...value } = input;
    let result;
    if (action === "list") result = await x.svc.studentFileSources(actor, input.year);
    else if (action === "import") result = await x.svc.importDriveFile(actor, value);
    else if (action === "detach") result = await x.svc.detachFile(actor, value);
    else result = x.call(actor, { ...input, action: action === "status" ? "scan-status" : action });
    await x.afterStudentFiles?.(input, result);
    return result;
  };
  return x;
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function studentImportPanel(page) {
  const panel = page.getByRole("region", { name: "Drive 학생부 가져오기", exact: true });
  await panel.getByRole("button", { name: "목록 새로 불러오기", exact: true }).waitFor();
  await panel.getByRole("spinbutton", { name: "가져올 학년도", exact: true }).fill("2026");
  return panel;
}

async function loadStudentCandidates(panel, count) {
  await panel.getByRole("button", { name: "목록 새로 불러오기", exact: true }).click();
  await panel
    .getByRole("heading", { name: `후보 상태 요약 · 전체 ${count}개`, exact: true })
    .waitFor();
}

async function confirmStudentImport(panel) {
  await panel.getByRole("button", { name: "선택한 파일 가져오기 확인", exact: true }).click();
  const confirmation = panel.getByRole("region", { name: "학생부 가져오기 확인", exact: true });
  await verifyStudentImportMobile(panel.page(), confirmation, "student-import-confirmation");
  assert.equal(
    await confirmation.getByRole("button", { name: "확인하고 가져오기", exact: true }).isDisabled(),
    true,
  );
  await confirmation
    .getByRole("checkbox", { name: "선택한 파일과 학생의 연결을 확인했습니다.", exact: true })
    .check();
  await confirmation.getByRole("button", { name: "확인하고 가져오기", exact: true }).click();
}

async function captureStudentImport(page, name) {
  if (process.env.TRACE_UI_CAPTURE_DIR) {
    await mkdir(process.env.TRACE_UI_CAPTURE_DIR, { recursive: true });
    await page.screenshot({
      path: resolve(process.env.TRACE_UI_CAPTURE_DIR, name + "-desktop.png"),
    });
  }
  await verifyStudentImportMobile(
    page,
    page.getByRole("region", { name: "학생부 후보 표", exact: true }),
    name + "-table",
  );
}

// Layout assertions always run in CI. Only image files require an opt-in path.
async function verifyStudentImportMobile(page, area, name) {
  const viewport = page.viewportSize();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await area.scrollIntoViewIfNeeded();
    if (process.env.TRACE_UI_CAPTURE_DIR) {
      await mkdir(process.env.TRACE_UI_CAPTURE_DIR, { recursive: true });
      await page.screenshot({
        path: resolve(process.env.TRACE_UI_CAPTURE_DIR, name + "-mobile.png"),
      });
    }
    const width = await area.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        viewport: innerWidth,
        page: document.documentElement.scrollWidth,
        left: rect.left,
        right: rect.right,
      };
    });
    assert.equal(
      width.page <= width.viewport + 1,
      true,
      "mobile document must not overflow horizontally",
    );
    assert.equal(
      width.left >= -1 && width.right <= width.viewport + 1,
      true,
      name + " must fit the mobile viewport",
    );
  } finally {
    await page.setViewportSize(viewport);
  }
}

test(
  "Drive student import pauses steps, distinguishes cancellation and resumes the same scan",
  { timeout: 90000 },
  async (t) => {
    const x = await studentImportFixture(45),
      u = await ui(x.f, x.adminAcc),
      page = u.page;
    t.after(() => page.close());
    const panel = await studentImportPanel(page);
    let entered = deferred(),
      release = deferred(),
      held = false;
    t.after(() => release.resolve());
    x.afterStudentFiles = async (input) => {
      if (input.action === "scan-step" && !held) {
        held = true;
        entered.resolve();
        await release.promise;
      }
    };
    await panel.getByRole("button", { name: "탐색 시작", exact: true }).click();
    await entered.promise;
    await panel.getByRole("button", { name: "탐색 일시 중지", exact: true }).click();
    release.resolve();
    await panel
      .getByText("탐색을 일시 중지했습니다. 같은 탐색을 재개할 수 있습니다.", { exact: true })
      .waitFor();
    assert.equal(x.calls.filter((c) => c.action === "scan-step").length, 1);
    assert.equal(x.calls.filter((c) => c.action === "list").length, 0);
    const cancelledId = x.calls.find((c) => c.action === "scan-start").id;
    page.once("dialog", (dialog) => dialog.accept());
    await panel.getByRole("button", { name: "탐색 취소", exact: true }).click();
    await panel
      .getByText("탐색을 취소했습니다. 원본 파일은 변경하지 않았습니다.", { exact: true })
      .waitFor();
    assert.equal(x.admin({ action: "scan-status", id: cancelledId }).status, "cancelled");
    assert.equal(await panel.getByRole("button", { name: "탐색 재개", exact: true }).count(), 0);

    entered = deferred();
    release = deferred();
    held = false;
    await panel.getByRole("button", { name: "탐색 시작", exact: true }).click();
    await entered.promise;
    await panel.getByRole("button", { name: "탐색 일시 중지", exact: true }).click();
    release.resolve();
    await panel
      .getByText("탐색을 일시 중지했습니다. 같은 탐색을 재개할 수 있습니다.", { exact: true })
      .waitFor();
    const newId = x.calls.filter((c) => c.action === "scan-start")[1].id;
    assert.notEqual(newId, cancelledId);
    // Recover the durable job through the real capability RPC, not localStorage
    // or an ID that only the previous React component remembered.
    await page.reload();
    await panel.getByRole("button", { name: "탐색 재개", exact: true }).waitFor();
    assert.equal(
      await panel.getByRole("spinbutton", { name: "가져올 학년도", exact: true }).inputValue(),
      "2026",
    );
    assert.equal(
      await panel.getByRole("button", { name: "탐색 취소", exact: true }).isEnabled(),
      true,
    );
    await panel.getByRole("button", { name: "탐색 재개", exact: true }).click();
    await panel.getByRole("heading", { name: "후보 상태 요약 · 전체 45개", exact: true }).waitFor();
    assert.equal(x.calls.find((c) => c.action === "status").id, newId);
    assert.equal(x.calls.filter((c) => c.action === "scan-step" && c.id === cancelledId).length, 1);
    assert.equal(x.admin({ action: "scan-status", id: newId }).status, "complete");
    assert.equal(x.calls.filter((c) => c.action === "list").length, 1);
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Drive student import requires full classification, folder matches and manual confirmation",
  { timeout: 90000 },
  async (t) => {
    const x = await studentImportFixture();
    const mismatch = await x.f.register("가상학생2", "student", { number: "20302", year: 2026 });
    await x.f.register("폴더미확인학생", "student", { number: "20303", year: 2026 });
    x.pdf("20302 이름오류.pdf");
    x.pdf("20303 폴더미확인학생.pdf", x.source);
    x.pdf("20304 중복학생.pdf");
    x.pdf("20304 중복학생 (1).pdf");
    x.pdf("학급통합.pdf");
    x.scan();
    const u = await ui(x.f, x.adminAcc),
      page = u.page;
    t.after(() => page.close());
    const panel = await studentImportPanel(page);
    await loadStudentCandidates(panel, 6);
    await panel.scrollIntoViewIfNeeded();
    await captureStudentImport(page, "student-import-candidates");
    assert.equal(
      await panel.getByRole("checkbox", { name: "20302 이름오류 선택", exact: true }).isDisabled(),
      true,
    );
    assert.equal(
      await panel
        .getByRole("checkbox", { name: "20303 폴더미확인학생 선택", exact: true })
        .isDisabled(),
      true,
    );
    await panel
      .getByRole("button", { name: "전체 중 폴더까지 일치한 항목 선택", exact: true })
      .click();
    assert.equal(
      await panel.getByRole("checkbox", { name: "20301 가상학생1 선택", exact: true }).isChecked(),
      true,
    );
    assert.equal(await panel.locator('tbody input[type="checkbox"]:checked').count(), 1);
    assert.equal(
      await panel.getByRole("checkbox", { name: "20304 중복학생 선택", exact: true }).count(),
      2,
    );
    for (const checkbox of await panel
      .getByRole("checkbox", { name: "20304 중복학생 선택", exact: true })
      .all())
      assert.equal(await checkbox.isDisabled(), true);
    await panel.getByRole("button", { name: "20302 이름오류 개별 연결 검토", exact: true }).click();
    await panel
      .getByRole("combobox", { name: "20302 이름오류 연결 학생", exact: true })
      .selectOption(mismatch.student.id);
    await verifyStudentImportMobile(
      page,
      panel.getByRole("combobox", { name: "20302 이름오류 연결 학생", exact: true }),
      "student-import-manual-target",
    );
    assert.equal(
      await panel.getByRole("checkbox", { name: "20302 이름오류 선택", exact: true }).isDisabled(),
      true,
    );
    await panel
      .getByRole("checkbox", {
        name: "20302 이름오류 원본과 선택한 학생의 연결을 확인했습니다.",
        exact: true,
      })
      .check();
    assert.equal(
      await panel.getByRole("checkbox", { name: "20302 이름오류 선택", exact: true }).isChecked(),
      true,
    );
    assert.equal(
      x.calls.some((c) => c.action === "import"),
      false,
    );
    await confirmStudentImport(panel);
    await panel.getByText("가져오기 완료 2 / 2개", { exact: true }).waitFor();
    const calls = x.calls.filter((c) => c.action === "import");
    assert.equal(calls.length, 2);
    assert.equal(calls.find((c) => c.studentId === mismatch.student.id).mode, "manual");
    assert.equal(calls.find((c) => c.studentId === mismatch.student.id).confirmed, true);
    assert.equal(calls.find((c) => c.studentId === x.st.student.id).mode, "exact");
    assert.equal((await x.attachments()).length, 1);
    assert.equal((await x.attachments(mismatch.student)).length, 1);
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Drive student import exposes no source controls or requests to teachers, students, previews and pilot",
  { timeout: 90000 },
  async (t) => {
    const x = await studentImportFixture();
    await x.f.group([x.t], [x.st]);
    await x.svc.importDriveFile(x.adminAcc, x.input());
    for (const scenario of [
      { actor: x.st.account },
      { actor: x.t.account },
      { actor: x.adminAcc, preview: "student" },
      { actor: x.adminAcc, preview: "teacher:" + x.t.account.id },
      { actor: x.adminAcc, pilot: true },
    ]) {
      const u = await ui(x.f, scenario.actor, scenario.pilot ? "/pilot-check" : ""),
        page = u.page;
      t.after(() => page.close());
      await page.getByRole("button", { name: /가상학생1/ }).click();
      if (scenario.preview) {
        await page
          .getByRole("combobox", { name: "화면 검토", exact: true })
          .selectOption(scenario.preview);
        await page
          .getByText("선택한 역할에 허용된 내용만 확인하는 읽기 전용 화면입니다.", { exact: true })
          .waitFor();
        // An administrator may check capability before entering a preview. All
        // subsequent requests must remain inside the read-only perspective.
        u.requests.length = 0;
      } else
        await page.getByRole("heading", { name: "가상학생1의 연구 공간", exact: true }).waitFor();
      assert.equal(
        await page.getByRole("region", { name: "Drive 학생부 가져오기", exact: true }).count(),
        0,
      );
      assert.equal(
        await page.getByRole("button", { name: "학생부 연결 해제", exact: true }).count(),
        0,
      );
      const filesTab = page
        .getByRole("navigation", { name: "학생 작업 공간", exact: true })
        .getByRole("button", { name: "학생부 PDF", exact: true });
      if (scenario.actor.role === "teacher" || scenario.preview?.startsWith("teacher:")) {
        await filesTab.click();
        await page.getByRole("link", { name: /2026학년도 학생부.pdf/ }).waitFor();
        assert.equal(
          await page.getByRole("button", { name: "학생부 연결 해제", exact: true }).count(),
          0,
        );
      } else assert.equal(await filesTab.count(), 0);
      assert.equal((await page.locator("body").innerText()).includes(x.made[0].name), false);
      assert.equal(u.requests.filter((r) => r.path === "/api/trace/student-files").length, 0);
      assert.deepEqual(u.errors, []);
      await page.close();
    }
  },
);

test(
  "Drive student import capability fallback leaves direct PDF registration available",
  { timeout: 60000 },
  async (t) => {
    const f = await fixture(),
      student = await f.register("준비중학생", "student", { number: "20301", year: 2026 });
    const pdf = "%PDF-1.7\nsynthetic-unavailable-drive-file\n%%EOF";
    await f.service.attach(
      f.admin.id,
      crypto.randomUUID(),
      student.student.id,
      2026,
      "가상-직접등록.pdf",
      new TextEncoder().encode(pdf),
      "application/pdf",
    );
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const panel = page.getByRole("region", { name: "Drive 학생부 가져오기", exact: true });
    await panel.getByRole("status").filter({ hasText: "준비 중" }).waitFor();
    assert.equal(await panel.getByRole("button", { name: "탐색 시작", exact: true }).count(), 0);
    await page.getByRole("button", { name: /준비중학생/ }).click();
    await page
      .getByRole("navigation", { name: "학생 작업 공간", exact: true })
      .getByRole("button", { name: "학생부 PDF", exact: true })
      .click();
    await page.getByRole("form", { name: "학생부 PDF 등록", exact: true }).waitFor();
    const link = page.getByRole("link", { name: /가상-직접등록.pdf/ });
    await link.waitFor();
    const fileResponse = await page.evaluate(
      async (href) => {
        const response = await fetch(href);
        return {
          status: response.status,
          contentType: response.headers.get("content-type"),
          body: await response.text(),
        };
      },
      await link.getAttribute("href"),
    );
    assert.deepEqual(fileResponse, { status: 200, contentType: "application/pdf", body: pdf });
    assert.equal((await f.service.view(f.admin, student.student.id)).document.files.length, 1);
    assert.equal(
      await page.getByRole("button", { name: "학생부 연결 해제", exact: true }).count(),
      0,
    );
    assert.equal(
      u.requests.filter((r) => r.path === "/api/trace/student-files" && r.method === "POST").length,
      0,
    );
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Drive student import paginates 900 real classified sources without partial-page duplicate decisions",
  { timeout: 120000 },
  async (t) => {
    const x = await studentImportFixture(0);
    const folders = new Map();
    for (let grade = 1; grade <= 3; grade++) {
      const parent = x.source.createFolder(`${grade}학년`);
      for (let klass = 1; klass <= 10; klass++)
        folders.set(`${grade}-${klass}`, parent.createFolder(`${klass}반`));
    }
    for (let i = 0; i < 900; i++) {
      const grade = Math.floor(i / 300) + 1,
        klass = Math.floor((i % 300) / 30) + 1,
        number =
          String(grade) + String(klass).padStart(2, "0") + String((i % 30) + 1).padStart(2, "0");
      x.pdf(
        i === 899
          ? "10101 다른중복후보.pdf"
          : `${number} ${number === "20301" ? "가상학생1" : "대량가상" + String(i).padStart(3, "0")}.pdf`,
        folders.get(i === 899 ? "1-1" : `${grade}-${klass}`),
      );
    }
    x.scan();
    const u = await ui(x.f, x.adminAcc),
      page = u.page;
    t.after(() => page.close());
    const panel = await studentImportPanel(page);
    await loadStudentCandidates(panel, 900);
    const table = panel.getByRole("table");
    assert.equal(await table.getByRole("row").count(), 51);
    await table.getByText("학생부 후보 900개 · 페이지 1 / 18", { exact: true }).waitFor();
    await panel.scrollIntoViewIfNeeded();
    await captureStudentImport(page, "student-import-900-first-page");
    for (let i = 0; i < 17; i++)
      await panel.getByRole("button", { name: "후보 다음 페이지", exact: true }).click();
    await table.getByText("학생부 후보 900개 · 페이지 18 / 18", { exact: true }).waitFor();
    assert.equal(await table.getByRole("row").count(), 51);
    assert.equal(
      await panel.getByRole("button", { name: "후보 다음 페이지", exact: true }).isDisabled(),
      true,
    );
    assert.equal(
      x.calls.filter((c) => c.action === "list").length,
      1,
      "browser paging reuses one whole-snapshot classification",
    );
    await panel.getByRole("combobox", { name: "후보 상태", exact: true }).selectOption("exact");
    await table.getByText("학생부 후보 1개 · 페이지 1 / 1", { exact: true }).waitFor();
    await panel
      .getByRole("button", { name: "전체 중 폴더까지 일치한 항목 선택", exact: true })
      .click();
    assert.equal(
      await table.getByRole("checkbox", { name: "20301 가상학생1 선택", exact: true }).isChecked(),
      true,
    );
    await panel.getByRole("combobox", { name: "후보 상태", exact: true }).selectOption("duplicate");
    await table.getByText("학생부 후보 2개 · 페이지 1 / 1", { exact: true }).waitFor();
    for (const checkbox of await table.getByRole("checkbox").all())
      assert.equal(await checkbox.isDisabled(), true);
    await panel
      .getByRole("button", { name: "전체 중 폴더까지 일치한 항목 선택", exact: true })
      .click();
    assert.equal(await table.locator('input[type="checkbox"]:checked').count(), 0);
    await panel.getByText("선택 1개.", { exact: false }).waitFor();
    assert.equal(
      x.calls.some((c) => c.action === "import"),
      false,
    );
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Drive student import stops its queue on a stale fingerprint and requires a fresh selection",
  { timeout: 90000 },
  async (t) => {
    const x = await studentImportFixture(2);
    const second = await x.f.register("가상학생2", "student", { number: "20302", year: 2026 });
    const u = await ui(x.f, x.adminAcc),
      page = u.page;
    t.after(() => page.close());
    const panel = await studentImportPanel(page);
    await loadStudentCandidates(panel, 2);
    await panel
      .getByRole("button", { name: "전체 중 폴더까지 일치한 항목 선택", exact: true })
      .click();
    // A newer completed scan changes the real source fingerprint after preview.
    // The UI still submits the reviewed value; the service must reject it.
    x.made[0].version = "2";
    x.scan();
    await confirmStudentImport(panel);
    await panel
      .getByRole("alert")
      .filter({ hasText: "명부 또는 원본 목록이 바뀌었습니다" })
      .waitFor();
    assert.equal(x.calls.filter((c) => c.action === "import").length, 1);
    assert.equal((await x.attachments()).length, 0);
    assert.equal((await x.attachments(second.student)).length, 0);
    assert.equal(
      await panel.getByRole("button", { name: "같은 작업 이어서 가져오기", exact: true }).count(),
      0,
    );
    await panel.getByRole("button", { name: "목록 새로 불러오기", exact: true }).click();
    await panel
      .getByRole("button", { name: "전체 중 폴더까지 일치한 항목 선택", exact: true })
      .waitFor();
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll('[role="alert"]')).some((el) =>
          el.textContent.includes("명부 또는 원본 목록이 바뀌었습니다"),
        ),
    );
    assert.equal(await panel.locator('tbody input[type="checkbox"]:checked').count(), 0);
    assert.equal(
      await panel.getByRole("button", { name: "같은 작업 이어서 가져오기", exact: true }).count(),
      0,
    );
    assert.equal(x.calls.filter((c) => c.action === "import").length, 1);
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Drive student import replays an ambiguous committed response without duplicate files and detaches",
  { timeout: 90000 },
  async (t) => {
    const x = await studentImportFixture(2);
    const second = await x.f.register("가상학생2", "student", { number: "20302", year: 2026 });
    const u = await ui(x.f, x.adminAcc),
      page = u.page;
    t.after(() => page.close());
    const panel = await studentImportPanel(page);
    await loadStudentCandidates(panel, 2);
    await panel
      .getByRole("button", { name: "전체 중 폴더까지 일치한 항목 선택", exact: true })
      .click();
    u.loseNextImportResponse();
    await confirmStudentImport(panel);
    await panel.getByRole("alert").filter({ hasText: "같은 작업 번호로 재시도" }).waitFor();
    assert.equal(x.calls.filter((c) => c.action === "import").length, 1);
    assert.equal((await x.attachments()).length, 1);
    assert.equal((await x.attachments(second.student)).length, 0);
    await panel.getByRole("button", { name: "같은 작업 이어서 가져오기", exact: true }).click();
    await panel.getByText("가져오기 완료 2 / 2개", { exact: true }).waitFor();
    const imports = x.calls.filter((c) => c.action === "import");
    assert.equal(imports.length, 3);
    assert.deepEqual(
      imports[1],
      imports[0],
      "replay retains request ID, student, fingerprint and confirmation",
    );
    assert.notEqual(imports[2].requestId, imports[0].requestId);
    assert.equal((await x.attachments()).length, 1);
    assert.equal((await x.attachments(second.student)).length, 1);
    assert.equal(x.copies().length, 2);

    await page.getByRole("button", { name: /20301.*가상학생1|가상학생1.*20301/ }).click();
    await page
      .getByRole("navigation", { name: "학생 작업 공간", exact: true })
      .getByRole("button", { name: "학생부 PDF", exact: true })
      .click();
    await page.getByRole("button", { name: "학생부 연결 해제", exact: true }).click();
    assert.equal(
      await page.getByRole("button", { name: "확인하고 연결 해제", exact: true }).isDisabled(),
      true,
    );
    await page
      .getByRole("checkbox", { name: "이 파일의 연결 해제를 확인했습니다.", exact: true })
      .check();
    await page.getByRole("button", { name: "확인하고 연결 해제", exact: true }).click();
    await page.getByText("아직 등록된 학생부 PDF가 없습니다.", { exact: true }).waitFor();
    assert.equal((await x.attachments()).length, 0);
    assert.equal(x.copies().length, 2, "detach keeps original and stored copies");
    assert.equal(x.calls.filter((c) => c.action === "detach").length, 1);
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Drive student import bridges missing students to reviewed batch registration and reclassifies",
  { timeout: 90000 },
  async (t) => {
    const x = await studentImportFixture();
    x.pdf("20302 등록대기학생.pdf");
    x.scan();
    const u = await ui(x.f, x.adminAcc),
      page = u.page;
    t.after(() => page.close());
    const panel = await studentImportPanel(page);
    await loadStudentCandidates(panel, 2);
    const candidate = panel.getByRole("row").filter({ hasText: "20302 등록대기학생" });
    await candidate.getByRole("cell", { name: /^명부에 없음/ }).waitFor({ timeout: 10000 });
    await panel.getByRole("button", { name: "명부에 없는 학생 묶음 등록", exact: true }).click();
    await verifyStudentImportMobile(
      page,
      panel.locator(".trace-drive-registration"),
      "student-import-registration",
    );
    assert.equal(
      await panel
        .getByRole("textbox", { name: "학번,이름 붙여넣기 (쉼표 또는 탭 구분)", exact: true })
        .inputValue(),
      "20302\t등록대기학생",
    );
    assert.equal(
      (await x.svc.directory()).value.students.some((s) => s.number === "20302"),
      false,
    );
    await panel.getByRole("button", { name: "미리보기", exact: true }).click();
    await panel.getByText("추가 1명 · 건너뛰기 0명", { exact: true }).waitFor();
    await panel.getByRole("button", { name: "등록 / 같은 작업 재시도", exact: true }).click();
    await candidate.getByRole("cell", { name: /^정확 일치/ }).waitFor({ timeout: 10000 });
    assert.equal(
      await panel
        .getByRole("alert")
        .filter({ hasText: "명부 또는 원본 목록이 바뀌었습니다" })
        .count(),
      0,
    );
    const selection = panel.getByRole("checkbox", { name: "20302 등록대기학생 선택", exact: true });
    assert.equal(await selection.isEnabled(), true);
    const registered = (await x.svc.directory()).value.students.find((s) => s.number === "20302");
    assert.equal(registered.name, "등록대기학생");
    assert.equal(x.calls.filter((c) => c.action === "list").length >= 2, true);
    assert.equal(
      x.calls.some((c) => c.action === "import"),
      false,
    );
    // The refreshed classification must be usable immediately, without an
    // extra user refresh to repair a stale pre-registration directory revision.
    const listsBeforeImport = x.calls.filter((c) => c.action === "list").length;
    await selection.check();
    await confirmStudentImport(panel);
    await panel.getByText("가져오기 완료 1 / 1개", { exact: true }).waitFor();
    assert.equal((await x.attachments(registered)).length, 1);
    assert.equal(x.calls.filter((c) => c.action === "import").length, 1);
    assert.equal(
      x.calls.filter((c) => c.action === "list").length,
      listsBeforeImport + 1,
      "only the post-import refresh follows registration classification",
    );
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Drive student import adopts concurrent scans and releases definitively rejected starts",
  { timeout: 90000 },
  async (t) => {
    const x = await studentImportFixture(),
      otherScan = crypto.randomUUID();
    const u = await ui(x.f, x.adminAcc),
      page = u.page;
    t.after(() => page.close());
    const panel = await studentImportPanel(page);
    const capabilityCalls = x.calls.filter((c) => c.action === "capabilities").length;
    x.admin({ action: "scan-start", id: otherScan, year: 2026 });
    await panel.getByRole("button", { name: "탐색 시작", exact: true }).click();
    await panel.getByRole("alert").waitFor();
    await panel.getByRole("button", { name: "탐색 취소", exact: true }).waitFor({ timeout: 10000 });
    assert.equal(
      x.calls.filter((c) => c.action === "capabilities").length > capabilityCalls,
      true,
      "a rejected start discovers the other administrator's active scan",
    );
    assert.equal(
      await panel.getByRole("spinbutton", { name: "가져올 학년도", exact: true }).isDisabled(),
      true,
    );
    const freshStart = panel.getByRole("button", { name: "탐색 시작", exact: true });
    if (await freshStart.count()) assert.equal(await freshStart.isDisabled(), true);
    assert.equal(x.calls.filter((c) => c.action === "scan-start").length, 1);
    assert.equal(
      x.calls.filter((c) => c.action === "scan-step" || c.action === "status").length,
      0,
    );
    const rejectedId = x.calls.find((c) => c.action === "scan-start").id;
    assert.notEqual(rejectedId, otherScan);
    page.once("dialog", (dialog) => dialog.accept());
    await panel.getByRole("button", { name: "탐색 취소", exact: true }).click();
    await panel
      .getByText("탐색을 취소했습니다. 원본 파일은 변경하지 않았습니다.", { exact: true })
      .waitFor();
    assert.equal(x.calls.find((c) => c.action === "scan-cancel").id, otherScan);
    assert.equal(x.admin({ action: "scan-status", id: otherScan }).status, "cancelled");
    await panel.getByRole("button", { name: "탐색 시작", exact: true }).click();
    await panel.getByRole("heading", { name: "후보 상태 요약 · 전체 1개", exact: true }).waitFor();
    assert.notEqual(x.calls.filter((c) => c.action === "scan-start")[1].id, rejectedId);

    // A definitive validation refusal has no durable scan to adopt. It must
    // release the draft ID so a corrected start can use a fresh request.
    let rejectStart = true;
    x.beforeStudentFiles = async (input) => {
      if (input.action === "scan-start" && rejectStart) {
        rejectStart = false;
        throw Object.assign(new Error("가상 탐색 입력 거부"), { status: 400 });
      }
    };
    const stepsBeforeRefusal = x.calls.filter(
      (c) => c.action === "scan-step" || c.action === "status",
    ).length;
    await panel.getByRole("button", { name: "탐색 시작", exact: true }).click();
    await panel.getByRole("alert").filter({ hasText: "가상 탐색 입력 거부" }).waitFor();
    assert.equal(
      await panel.getByRole("button", { name: "탐색 시작", exact: true }).isEnabled(),
      true,
    );
    assert.equal(
      await panel.getByRole("spinbutton", { name: "가져올 학년도", exact: true }).isEnabled(),
      true,
    );
    assert.equal(await panel.getByRole("button", { name: "탐색 재개", exact: true }).count(), 0);
    assert.equal(await panel.getByRole("button", { name: "탐색 취소", exact: true }).count(), 0);
    assert.equal(
      x.calls.filter((c) => c.action === "scan-step" || c.action === "status").length,
      stepsBeforeRefusal,
    );
    const refusedId = x.calls.filter((c) => c.action === "scan-start").at(-1).id;
    await panel.getByRole("button", { name: "탐색 시작", exact: true }).click();
    await panel.getByRole("heading", { name: "후보 상태 요약 · 전체 1개", exact: true }).waitFor();
    assert.notEqual(x.calls.filter((c) => c.action === "scan-start").at(-1).id, refusedId);

    // A completed scan survives a classification conflict. Only its preview
    // needs another read; discovering or resuming scans would lose completion.
    let rejectList = true;
    x.beforeStudentFiles = async (input) => {
      if (input.action === "list" && rejectList) {
        rejectList = false;
        throw Object.assign(new Error("가상 분류 목록 충돌"), { status: 409 });
      }
    };
    const capabilitiesBeforeList = x.calls.filter((c) => c.action === "capabilities").length;
    await panel.getByRole("button", { name: "탐색 시작", exact: true }).click();
    await panel.getByRole("alert").filter({ hasText: "가상 분류 목록 충돌" }).waitFor();
    await panel.getByRole("status").filter({ hasText: "탐색 완료" }).waitFor();
    assert.equal(x.calls.filter((c) => c.action === "capabilities").length, capabilitiesBeforeList);
    assert.equal(await panel.getByRole("button", { name: "탐색 재개", exact: true }).count(), 0);
    const scanCalls = x.calls.filter((c) =>
      ["scan-start", "scan-step", "status"].includes(c.action),
    ).length;
    await loadStudentCandidates(panel, 1);
    assert.equal(
      x.calls.filter((c) => ["scan-start", "scan-step", "status"].includes(c.action)).length,
      scanCalls,
      "preview retry does not start or resume another scan",
    );
    await panel.getByRole("status").filter({ hasText: "탐색 완료" }).waitFor();
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Drive student import preserves a known scan after configuration conflict and failed recovery",
  { timeout: 90000 },
  async (t) => {
    for (const recovery of ["active", "failed", "unavailable"]) {
      const x = await studentImportFixture(),
        id = crypto.randomUUID();
      x.admin({ action: "scan-start", id, year: 2026 });
      const u = await ui(x.f, x.adminAcc),
        page = u.page;
      t.after(() => page.close());
      const panel = page.getByRole("region", { name: "Drive 학생부 가져오기", exact: true });
      await panel.getByRole("button", { name: "탐색 재개", exact: true }).waitFor();
      const before = x.calls.filter((c) => c.action === "capabilities").length;
      x.h.config.studentSourceFolderId = x.drive.createFolder("변경된 가상 원본").id;
      x.beforeStudentFiles = async (input) => {
        if (recovery === "failed" && input.action === "capabilities")
          throw Object.assign(new Error("가상 탐색 상태 조회 지연"), { status: 503 });
      };
      x.afterStudentFiles = async (input, result) => {
        if (recovery === "unavailable" && input.action === "capabilities") {
          result.available = false;
          delete result.activeScan;
        }
      };
      await panel.getByRole("button", { name: "탐색 재개", exact: true }).click();
      await panel.getByRole("alert").waitFor();
      await panel
        .getByRole("button", { name: "탐색 취소", exact: true })
        .waitFor({ timeout: 10000 });
      assert.equal(x.calls.find((c) => c.action === "status").id, id);
      assert.equal(x.calls.filter((c) => c.action === "capabilities").length, before + 1);
      assert.equal(
        x.calls.filter((c) => c.action === "scan-start" || c.action === "scan-step").length,
        0,
      );
      const resume = panel.getByRole("button", { name: "탐색 재개", exact: true });
      if (await resume.count()) assert.equal(await resume.isDisabled(), true);
      const freshStart = panel.getByRole("button", { name: "탐색 시작", exact: true });
      if (await freshStart.count()) assert.equal(await freshStart.isDisabled(), true);
      if (recovery !== "active")
        assert.match(
          (await panel.getByRole("status").or(panel.getByRole("alert")).allTextContents()).join(
            "\n",
          ),
          /다시|새로|재시도/,
          "status or alert explains recovery retry; toolbar labels alone do not satisfy this",
        );
      else
        await panel
          .getByText("설정이 변경된 탐색입니다. 취소 후 새로 탐색하세요.", { exact: true })
          .waitFor();
      page.once("dialog", (dialog) => dialog.accept());
      await panel.getByRole("button", { name: "탐색 취소", exact: true }).click();
      await panel
        .getByText("탐색을 취소했습니다. 원본 파일은 변경하지 않았습니다.", { exact: true })
        .waitFor();
      assert.equal(x.calls.find((c) => c.action === "scan-cancel").id, id);
      // Cancellation accepts the old job after a configuration change, but
      // scan-status still requires its original source configuration.
      x.h.config.studentSourceFolderId = x.source.id;
      assert.equal(x.admin({ action: "scan-status", id }).status, "cancelled");
      assert.deepEqual(u.errors, []);
      await page.close();
    }
  },
);

test(
  "Drive student import limits folder-unknown targets and explains already connected archived files",
  { timeout: 90000 },
  async (t) => {
    const x = await studentImportFixture();
    await x.svc.importDriveFile(x.adminAcc, x.input());
    await x.graduate();
    const target = await x.f.register("폴더미확인학생", "student", { number: "20302", year: 2026 });
    const unrelated = await x.f.register("다른가상학생", "student", {
      number: "20303",
      year: 2026,
    });
    const source = x.pdf("20302 폴더미확인학생.pdf", x.source);
    x.scan();
    const classified = await x.svc.studentFileSources(x.adminAcc, 2026);
    assert.equal(
      classified.items.find((item) => item.sourceId === x.made[0].id).studentId,
      undefined,
    );
    const u = await ui(x.f, x.adminAcc),
      page = u.page;
    t.after(() => page.close());
    const panel = await studentImportPanel(page);
    await loadStudentCandidates(panel, 2);
    const archived = panel.getByRole("row").filter({ hasText: "20301 가상학생1" });
    assert.equal(await archived.getByRole("checkbox").isDisabled(), true);
    assert.equal(await archived.getByRole("button", { name: /개별 연결 검토/ }).count(), 0);
    await archived.getByText("이미 연결된 파일", { exact: false }).waitFor({ timeout: 10000 });
    assert.equal(await archived.getByText("개별 검토 필요", { exact: true }).count(), 0);
    await panel
      .getByRole("button", { name: "20302 폴더미확인학생 개별 연결 검토", exact: true })
      .click();
    const select = panel.getByRole("combobox", {
      name: "20302 폴더미확인학생 연결 학생",
      exact: true,
    });
    assert.equal(await select.inputValue(), target.student.id);
    assert.deepEqual(
      await select
        .locator("option")
        .evaluateAll((options) => options.map((option) => option.value).filter(Boolean)),
      [target.student.id],
    );
    assert.equal(await select.locator(`option[value="${unrelated.student.id}"]`).count(), 0);
    const selection = panel.getByRole("checkbox", {
      name: "20302 폴더미확인학생 선택",
      exact: true,
    });
    assert.equal(await selection.isDisabled(), true);
    const confirmation = panel.getByRole("checkbox", {
      name: "20302 폴더미확인학생 원본과 선택한 학생의 연결을 확인했습니다.",
      exact: true,
    });
    assert.equal(await confirmation.isChecked(), false);
    assert.equal(x.calls.filter((c) => c.action === "import").length, 0);
    await confirmation.check();
    assert.equal(await selection.isChecked(), true);
    await confirmStudentImport(panel);
    await panel.getByText("가져오기 완료 1 / 1개", { exact: true }).waitFor();
    const imported = x.calls.find((c) => c.action === "import");
    assert.equal(imported.sourceId, source.id);
    assert.equal(imported.studentId, target.student.id);
    assert.equal(imported.mode, "manual");
    assert.equal(imported.confirmed, true);
    assert.equal((await x.attachments(target.student)).length, 1);
    assert.equal((await x.attachments(unrelated.student)).length, 0);
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Drive student import refreshes a rejected detach for reconfirmation and preserves ambiguous retry IDs",
  { timeout: 90000 },
  async (t) => {
    for (const { status, refreshFailure, archived } of [
      { status: 409 },
      { status: 503 },
      { status: 409, refreshFailure: 503 },
      { status: 409, refreshFailure: 403 },
      { status: 409, archived: true },
    ]) {
      const x = await studentImportFixture();
      await x.svc.importDriveFile(x.adminAcc, x.input());
      if (archived) await x.graduate();
      const attachments = () =>
        x.attachments(archived ? { ...x.st.student, status: "graduated" } : x.st.student);
      let attempts = 0;
      x.beforeStudentFiles = async (input) => {
        if (input.action === "detach" && ++attempts === 1)
          throw Object.assign(new Error("가상 연결 해제 충돌"), { status });
      };
      const u = await ui(x.f, x.adminAcc),
        page = u.page;
      t.after(() => page.close());
      if (archived)
        await page.getByRole("checkbox", { name: "졸업·교체 보관 자료 포함", exact: true }).check();
      await page.getByRole("button", { name: /20301.*가상학생1|가상학생1.*20301/ }).click();
      await page
        .getByRole("navigation", { name: "학생 작업 공간", exact: true })
        .getByRole("button", { name: "학생부 PDF", exact: true })
        .click();
      await page.getByRole("button", { name: "학생부 연결 해제", exact: true }).click();
      const confirmed = page.getByRole("checkbox", {
        name: "이 파일의 연결 해제를 확인했습니다.",
        exact: true,
      });
      const submit = page.getByRole("button", { name: "확인하고 연결 해제", exact: true });
      await confirmed.check();
      await submit.click();
      await page.getByRole("status").filter({ hasText: "가상 연결 해제 충돌" }).waitFor();
      assert.equal((await attachments()).length, 1);
      assert.equal(x.calls.filter((c) => c.action === "detach").length, 1);
      if (status === 409) {
        assert.equal(await submit.isDisabled(), true);
        const reads = u.requests.filter(
          (r) => r.path === "/api/trace/school" && r.method === "GET",
        ).length;
        const refreshUrls = [];
        page.on("request", (request) => {
          const url = new URL(request.url());
          if (request.method() === "GET" && url.pathname === "/api/trace/school")
            refreshUrls.push(url);
        });
        let failedReads = 0;
        const refreshError =
          refreshFailure === 403 ? "가상 연결 해제 권한 회수" : "가상 연결 상태 조회 지연";
        if (refreshFailure)
          await page.route("**/api/trace/school**", async (route) => {
            if (route.request().method() !== "GET") return route.fallback();
            failedReads++;
            return route.fulfill({ status: refreshFailure, json: { error: refreshError } });
          });
        await page
          .getByRole("button", { name: "연결 상태 새로 확인", exact: true })
          .click({ timeout: 10000 });
        if (refreshFailure) {
          if (refreshFailure === 403) {
            // Revocation unmounts the private file panel and rechecks the roster once.
            await page.getByRole("button", { name: "접속 상태 다시 확인" }).waitFor();
            assert.equal(failedReads, 2);
            assert.equal(await page.locator(".trace-drive-detach").count(), 0);
            assert.doesNotMatch(await page.locator("body").innerText(), /가상학생1|20301/);
            await page.getByRole("alert").filter({ hasText: refreshError }).waitFor();
          } else {
            await page
              .locator(".trace-drive-detach")
              .getByRole("status")
              .filter({ hasText: refreshError })
              .waitFor();
            assert.equal(
              failedReads,
              1,
              "do not start a second student read after a failed refresh",
            );
          }
          assert.equal(
            failedReads > 0,
            true,
            "refresh actually requests current authorization and connection state",
          );
          const reopen = page.getByRole("button", { name: "학생부 연결 해제", exact: true });
          if (await reopen.count()) assert.equal(await reopen.isDisabled(), true);
          if (await submit.count()) assert.equal(await submit.isDisabled(), true);
          assert.equal(
            x.calls.filter((c) => c.action === "detach").length,
            1,
            "failed or unauthorized refresh cannot retry the detach",
          );
          assert.equal((await attachments()).length, 1);
          assert.deepEqual(u.errors, []);
          await page.close();
          continue;
        }
        await page.getByRole("button", { name: "학생부 연결 해제", exact: true }).click();
        assert.equal(
          u.requests.filter((r) => r.path === "/api/trace/school" && r.method === "GET").length >
            reads,
          true,
        );
        if (archived) {
          assert.equal(refreshUrls.length > 0, true);
          assert.equal(
            refreshUrls.every(
              (url) =>
                url.searchParams.get("archive") === "true" &&
                url.searchParams.get("student") === x.st.student.id,
            ),
            true,
            "archived attachment refresh keeps the administrator's archive scope",
          );
        }
        assert.equal(await confirmed.isChecked(), false);
        assert.equal(await submit.isDisabled(), true);
        assert.equal(
          x.calls.filter((c) => c.action === "detach").length,
          1,
          "refresh alone never retries a write",
        );
        await confirmed.check();
      } else {
        assert.equal(await submit.isEnabled(), true);
        await page.getByRole("status").filter({ hasText: "같은 작업 번호로 재시도" }).waitFor();
      }
      await submit.click();
      await page.getByText("아직 등록된 학생부 PDF가 없습니다.", { exact: true }).waitFor();
      const detaches = x.calls.filter((c) => c.action === "detach");
      assert.equal(detaches.length, 2);
      assert.equal(detaches[1].requestId === detaches[0].requestId, status === 503);
      assert.equal(detaches[1].studentId, detaches[0].studentId);
      assert.equal(detaches[1].fileId, detaches[0].fileId);
      assert.equal((await attachments()).length, 0);
      assert.equal(x.copies().length, 1);
      assert.deepEqual(u.errors, []);
      await page.close();
    }
  },
);

test(
  "Drive student import abandons a failed queue while preserving committed files and distinguishes terminal errors",
  { timeout: 120000 },
  async (t) => {
    for (const status of [503, 400]) {
      const x = await studentImportFixture(3);
      const second = await x.f.register("가상학생2", "student", { number: "20302", year: 2026 });
      const third = await x.f.register("가상학생3", "student", { number: "20303", year: 2026 });
      let attempts = 0;
      x.beforeStudentFiles = async (input) => {
        if (input.action === "import" && ++attempts === 2)
          throw Object.assign(
            new Error(status === 503 ? "가상 저장소 일시 오류" : "가상 연결 확인 오류"),
            { status, ...(status === 400 ? { code: "CONFIRM_REQUIRED" } : {}) },
          );
      };
      const u = await ui(x.f, x.adminAcc),
        page = u.page;
      t.after(() => page.close());
      const panel = await studentImportPanel(page);
      await loadStudentCandidates(panel, 3);
      await panel
        .getByRole("button", { name: "전체 중 폴더까지 일치한 항목 선택", exact: true })
        .click();
      await confirmStudentImport(panel);
      const error = panel
        .getByRole("alert")
        .filter({ hasText: status === 503 ? "가상 저장소 일시 오류" : "가상 연결 확인 오류" });
      await error.waitFor();
      assert.equal(x.calls.filter((c) => c.action === "import").length, 2);
      assert.equal((await x.attachments()).length, 1);
      assert.equal((await x.attachments(second.student)).length, 0);
      assert.equal((await x.attachments(third.student)).length, 0);
      if (status === 400) {
        assert.equal(/재시도|같은 작업 번호/.test(await error.innerText()), false);
        const resume = panel.getByRole("button", {
          name: "같은 작업 이어서 가져오기",
          exact: true,
        });
        if (await resume.count()) assert.equal(await resume.isDisabled(), true);
      }
      page.once("dialog", (dialog) => dialog.accept());
      await panel.getByRole("button", { name: "남은 가져오기 중단", exact: true }).click();
      await panel
        .getByRole("row")
        .filter({ hasText: "20301 가상학생1" })
        .getByRole("cell", { name: /^가져오기 완료/ })
        .waitFor({ timeout: 10000 });
      assert.equal(
        await panel.getByRole("button", { name: "같은 작업 이어서 가져오기", exact: true }).count(),
        0,
      );
      assert.equal(x.copies().length, 1);
      await panel
        .getByRole("button", { name: "전체 중 폴더까지 일치한 항목 선택", exact: true })
        .click();
      await confirmStudentImport(panel);
      await panel.getByText("가져오기 완료 2 / 2개", { exact: true }).waitFor();
      assert.equal(
        x.calls.filter((c) => c.action === "import" && c.sourceId === x.made[0].id).length,
        1,
      );
      assert.equal((await x.attachments()).length, 1);
      assert.equal((await x.attachments(second.student)).length, 1);
      assert.equal((await x.attachments(third.student)).length, 1);
      assert.equal(x.copies().length, 3);
      assert.deepEqual(u.errors, []);
      await page.close();
    }
  },
);

test(
  "Drive student import requires separate acknowledgment for exact and manual files targeting one student",
  { timeout: 90000 },
  async (t) => {
    const x = await studentImportFixture();
    const second = await x.f.register("가상학생2", "student", { number: "20302", year: 2026 });
    x.pdf("20302 이름오류.pdf");
    x.scan();
    const u = await ui(x.f, x.adminAcc),
      page = u.page;
    t.after(() => page.close());
    const panel = await studentImportPanel(page);
    await loadStudentCandidates(panel, 2);
    await panel
      .getByRole("button", { name: "전체 중 폴더까지 일치한 항목 선택", exact: true })
      .click();
    await panel.getByRole("button", { name: "20302 이름오류 개별 연결 검토", exact: true }).click();
    await panel
      .getByRole("combobox", { name: "20302 이름오류 연결 학생", exact: true })
      .selectOption(x.st.student.id);
    await panel
      .getByRole("checkbox", {
        name: "20302 이름오류 원본과 선택한 학생의 연결을 확인했습니다.",
        exact: true,
      })
      .check();
    await panel.getByRole("button", { name: "선택한 파일 가져오기 확인", exact: true }).click();
    const confirmation = panel.getByRole("region", { name: "학생부 가져오기 확인", exact: true });
    await confirmation.getByText("정확 일치 1개 · 개별 지정 1개", { exact: true }).waitFor();
    await confirmation
      .getByText("같은 학생에게 여러 파일이 연결됩니다.", { exact: false })
      .waitFor();
    await verifyStudentImportMobile(page, confirmation, "student-import-target-collision");
    await confirmation
      .getByRole("checkbox", { name: "선택한 파일과 학생의 연결을 확인했습니다.", exact: true })
      .check();
    assert.equal(
      await confirmation
        .getByRole("button", { name: "확인하고 가져오기", exact: true })
        .isDisabled(),
      true,
    );
    assert.equal(x.calls.filter((c) => c.action === "import").length, 0);
    await confirmation
      .getByRole("checkbox", { name: "같은 학생의 여러 PDF가 맞는지 확인했습니다.", exact: true })
      .check();
    await confirmation.getByRole("button", { name: "확인하고 가져오기", exact: true }).click();
    await panel.getByText("가져오기 완료 2 / 2개", { exact: true }).waitFor();
    assert.equal(
      (await x.attachments()).length,
      2,
      "multiple PDFs remain supported after explicit acknowledgment",
    );
    assert.equal((await x.attachments(second.student)).length, 0);
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Drive student import blocks selections above twenty files and accepts a reviewed smaller batch",
  { timeout: 90000 },
  async (t) => {
    const x = await studentImportFixture(21);
    for (let i = 2; i <= 21; i++)
      await x.f.register("가상학생" + i, "student", {
        number: "203" + String(i).padStart(2, "0"),
        year: 2026,
      });
    const u = await ui(x.f, x.adminAcc),
      page = u.page;
    t.after(() => page.close());
    const panel = await studentImportPanel(page);
    await loadStudentCandidates(panel, 21);
    await panel
      .getByRole("button", { name: "전체 중 폴더까지 일치한 항목 선택", exact: true })
      .click();
    await panel
      .getByText(
        "한 번에 최대 20개까지 가져올 수 있습니다. 한 학급 표본을 확인한 뒤 나누어 선택하세요.",
        { exact: true },
      )
      .waitFor();
    assert.equal(await panel.locator('tbody input[type="checkbox"]:checked').count(), 21);
    const confirm = panel.getByRole("button", { name: "선택한 파일 가져오기 확인", exact: true });
    assert.equal(await confirm.isDisabled(), true);
    assert.equal(x.calls.filter((c) => c.action === "import").length, 0);
    await panel.getByRole("checkbox", { name: "20321 가상학생21 선택", exact: true }).uncheck();
    assert.equal(await confirm.isEnabled(), true);
    await confirm.click();
    const region = panel.getByRole("region", { name: "학생부 가져오기 확인", exact: true });
    await region
      .getByRole("checkbox", { name: "선택한 파일과 학생의 연결을 확인했습니다.", exact: true })
      .check();
    assert.equal(
      await region.getByRole("button", { name: "확인하고 가져오기", exact: true }).isEnabled(),
      true,
    );
    assert.equal(x.calls.filter((c) => c.action === "import").length, 0);
    assert.deepEqual(u.errors, []);
  },
);

test(
  "D1 library keyset pagination and search work in the school browser UI",
  { timeout: 60000 },
  async (t) => {
    const { d1Fixture } = await import("../trace-d1-fixture.mjs"),
      { D1Library } = await import("../../lib/trace/d1-library.ts");
    const { store } = d1Fixture(t),
      f = await fixture(store),
      library = new D1Library(store, {});
    const changes = [];
    for (let i = 0; i < 26; i++) {
      const id = "synthetic-material-" + String(i).padStart(3, "0");
      changes.push(
        {
          key: "library/" + id,
          revision: 0,
          value: { id, latest: 1, published: true, audience: "school" },
        },
        {
          key: "library-version/" + id + "/1",
          revision: 0,
          value: {
            id,
            number: 1,
            title: "가상 대입자료 " + String(i).padStart(3, "0"),
            university: "가상 대학",
            category: "모집요강",
            admissionYear: 2027,
            sourceUrl: "https://university.example.test",
            checkedAt: "2026-09-20",
            notes: "합성 검증 문서",
            audience: "school",
            publishedAt: "2026-09-20T00:00:00.000Z",
          },
        },
      );
    }
    await store.commit({ id: crypto.randomUUID(), changes });
    f.libraryRpc = (actor, { id, number, ...body }) => {
      assert.equal(body.action, "list");
      void id;
      void number;
      return library.rpc({ ...body, actorId: actor.id, version: actor.credentialVersion });
    };
    const u = await ui(f, f.admin),
      page = u.page;
    await page.getByRole("heading", { name: "가상 대입자료 024", exact: true }).waitFor();
    assert.equal(
      await page.getByRole("heading", { name: "가상 대입자료 025", exact: true }).count(),
      0,
    );
    await page.getByRole("button", { name: "다음 자료", exact: true }).click();
    await page.getByRole("heading", { name: "가상 대입자료 025", exact: true }).waitFor();
    assert.equal(
      await page.getByRole("heading", { name: "가상 대입자료 000", exact: true }).count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "다음 자료", exact: true }).isDisabled(),
      true,
    );
    await page.getByRole("button", { name: "처음으로", exact: true }).click();
    await page.getByRole("heading", { name: "가상 대입자료 000", exact: true }).waitFor();
    await page.getByLabel("자료·대학 검색", { exact: true }).fill("025");
    await page.getByRole("button", { name: "자료 검색", exact: true }).click();
    await page.getByRole("heading", { name: "가상 대입자료 025", exact: true }).waitFor();
    assert.equal(
      await page.getByRole("heading", { name: "가상 대입자료 000", exact: true }).count(),
      0,
    );
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "logout immediately hides private records, blocks new OAuth and ignores stale reads while revocation is pending",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("로그아웃검토학생"),
      t = await f.register("로그아웃검토교사", "teacher");
    await f.group([t], [s]);
    await f.write(t, s, "counseling", { body: "로그아웃 직후 사라져야 하는 비공개 상담" });
    const u = await ui(f, t.account),
      page = u.page;
    await page.getByRole("button", { name: /로그아웃검토학생/ }).click();
    await page.getByText("로그아웃 직후 사라져야 하는 비공개 상담", { exact: true }).waitFor();
    const lateView = await f.service.view(t.account, s.student.id);
    let releaseRead, releaseLogout, startedRead, startedLogout;
    const readStarted = new Promise((r) => {
        startedRead = r;
      }),
      logoutStarted = new Promise((r) => {
        startedLogout = r;
      });
    const readGate = new Promise((r) => {
        releaseRead = r;
      }),
      logoutGate = new Promise((r) => {
        releaseLogout = r;
      });
    await page.route("**/api/trace/school?*", async (route) => {
      startedRead(route.request());
      await readGate;
      await route.fulfill({ status: 200, json: lateView });
    });
    await page.route("**/api/trace/auth/logout", async (route) => {
      startedLogout();
      await logoutGate;
      await route.fulfill({
        status: 200,
        json: { ok: true, cookiesCleared: true, revocationConfirmed: false },
      });
    });
    await page.getByRole("button", { name: "새로 불러오기", exact: true }).click();
    const staleRead = await readStarted;
    // Logout may abort this request before the held response is released.
    // Observe both outcomes before logout so an early abort cannot be missed.
    const readDone = new Promise((resolve) => {
      const finish = (outcome) => {
        page.off("response", responded);
        page.off("requestfailed", failed);
        resolve(outcome);
      };
      const responded = (response) => {
        if (response.request() === staleRead) finish("response");
      };
      const failed = (request) => {
        if (request === staleRead) finish("requestfailed");
      };
      page.on("response", responded);
      page.on("requestfailed", failed);
    });
    await page.getByRole("button", { name: "로그아웃", exact: true }).click();
    await logoutStarted;
    await page
      .getByRole("status")
      .filter({ hasText: "화면의 개인정보를 지웠습니다. 로그아웃을 처리하고 있습니다." })
      .waitFor();
    assert.equal(
      await page.getByRole("link", { name: "1. Google 계정 확인", exact: true }).count(),
      0,
    );
    assert.equal(await page.getByRole("button", { name: "로그인", exact: true }).count(), 0);
    assert.equal((await page.locator("body").innerText()).includes("비공개 상담"), false);
    assert.equal((await page.locator("body").innerText()).includes("로그아웃검토학생"), false);
    releaseRead();
    assert.ok(["response", "requestfailed"].includes(await readDone));
    assert.equal(await page.getByRole("button", { name: "로그아웃", exact: true }).count(), 0);
    assert.equal(
      await page.getByRole("link", { name: "1. Google 계정 확인", exact: true }).count(),
      0,
    );
    assert.equal(
      u.requests.some((request) => request.path === "/api/trace/auth/start"),
      false,
    );
    releaseLogout();
    await page
      .getByRole("status")
      .filter({
        hasText: "이 브라우저에서 로그아웃했습니다. 서버의 세션 종료는 확인하지 못했습니다.",
      })
      .waitFor();
    await page.getByRole("link", { name: "1. Google 계정 확인", exact: true }).waitFor();
    assert.equal((await page.locator("body").innerText()).includes("비공개 상담"), false);
    assert.equal(
      await page.getByRole("button", { name: "로그아웃 다시 확인", exact: true }).count(),
      0,
    );
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "logout response loss clears issued credentials from the UI and offers an explicit retry without false cookie confirmation",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      t = await f.register("발급정보삭제교사", "teacher"),
      u = await ui(f, f.admin),
      page = u.page;
    await page.getByText("등록 계정 관리 (2)", { exact: true }).click();
    await page
      .locator(".trace-account")
      .filter({ hasText: t.account.email })
      .getByRole("button", { name: "키 재발급", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "발급정보를 안전하게 전달하세요", exact: true })
      .waitFor();
    let attempts = 0;
    await page.route("**/api/trace/auth/logout", async (route) => {
      if (++attempts === 1) return route.abort("failed");
      return route.fulfill({
        status: 200,
        json: { ok: true, cookiesCleared: true, revocationConfirmed: false },
      });
    });
    await page.getByRole("button", { name: "로그아웃", exact: true }).click();
    await page
      .getByRole("status")
      .filter({ hasText: "화면의 개인정보는 지웠지만 로그아웃 완료를 확인하지 못했습니다." })
      .waitFor();
    assert.equal(
      await page
        .getByRole("heading", { name: "발급정보를 안전하게 전달하세요", exact: true })
        .count(),
      0,
    );
    assert.equal(await page.locator("code").count(), 0);
    assert.equal(
      await page.getByRole("heading", { name: "계정 등록과 발급", exact: true }).count(),
      0,
    );
    assert.equal(attempts, 1);
    await page.getByRole("button", { name: "로그아웃 다시 확인", exact: true }).click();
    await page
      .getByRole("status")
      .filter({
        hasText: "이 브라우저에서 로그아웃했습니다. 서버의 세션 종료는 확인하지 못했습니다.",
      })
      .waitFor();
    assert.equal(attempts, 2);
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "failed Google login shows a recovery step and does not render arbitrary query details",
  { timeout: 60000 },
  async () => {
    const page = await browser.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/trace/**", (route) =>
      route.fulfill({ status: 401, json: { error: "로그인이 필요합니다." } }),
    );
    await page.goto(baseURL + "/school?login=failed&reason=storage");
    await page
      .getByRole("alert")
      .filter({ hasText: "학교 저장소에 연결하지 못했습니다." })
      .waitFor();
    assert.equal(
      await page.getByRole("link", { name: "1. Google 계정 확인" }).getAttribute("href"),
      "/api/trace/auth/start?role=auto",
    );
    await page.getByText("관리자 설정 · 계정 인계", { exact: true }).click();
    await page.getByRole("button", { name: "관리자 최초 설정", exact: true }).click();
    assert.ok(
      (await page.locator("body").innerText()).includes("해당 관리자 Google 계정을 먼저 확인"),
    );
    assert.equal((await page.locator("body").innerText()).includes("교육청 관리자 계정"), false);
    for (const reason of ["private-google-error-token", "__proto__"]) {
      await page.goto(baseURL + "/school?login=failed&reason=" + reason);
      await page
        .getByRole("alert")
        .filter({ hasText: "Google 계정 확인을 완료하지 못했습니다." })
        .waitFor();
      assert.equal((await page.locator("body").innerText()).includes(reason), false);
    }
    assert.deepEqual(errors, []);
    await page.close();
  },
);
test(
  "student can write without a school record, retains failed draft, retries and reads saved history",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("브라우저학생"),
      u = await ui(f, s.account),
      page = u.page;
    await page.getByRole("button", { name: /브라우저학생/ }).click();
    await page.getByRole("heading", { name: "새 기록 작성", exact: true }).waitFor();
    assert.match(await page.locator("body").innerText(), /학생부 없이 시작/);
    await page.getByLabel("제목", { exact: true }).fill("온도와 발아의 관계");
    const body = page.locator("textarea[name=body]");
    await body.fill("온도를 달리해 발아율을 비교한다.");
    u.failNextSave();
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await page.getByRole("alert").waitFor();
    assert.equal(await body.inputValue(), "온도를 달리해 발아율을 비교한다.");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await page
      .locator("section.trace-card")
      .filter({ has: page.getByRole("heading", { name: "기록과 피드백", exact: true }) })
      .getByRole("heading", { name: "온도와 발아의 관계", exact: true })
      .waitFor();
    assert.equal(await body.inputValue(), "");
    await page.getByRole("button", { name: "수정", exact: true }).click();
    await body.fill("대조군을 추가한다.");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await page.getByRole("button", { name: "직전 버전 확인" }).click();
    await page.getByRole("status").filter({ hasText: "온도를 달리해" }).waitFor();
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);
test(
  "teacher private counseling is absent from student view and switching students cannot mix drafts",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      a = await f.register("학생가"),
      b = await f.register("학생나"),
      t = await f.register("교사", "teacher");
    await f.group([t], [a, b]);
    await f.write(t, a, "counseling", { body: "비공개 상담 원문" });
    const student = await ui(f, a.account);
    await student.page.getByRole("button", { name: /학생가/ }).click();
    await student.page.getByRole("heading", { name: "새 기록 작성" }).waitFor();
    assert.equal(
      (await student.page.locator("body").innerText()).includes("비공개 상담 원문"),
      false,
    );
    await student.page.close();
    const u = await ui(f, t.account),
      page = u.page;
    await page.getByRole("button", { name: /학생가/ }).click();
    await page.locator("textarea[name=body]").fill("학생가 상담 초안");
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "전체 목록", exact: true }).click();
    await page.getByRole("button", { name: /학생나/ }).click();
    await page.getByRole("heading", { name: "학생나의 연구 공간" }).waitFor();
    assert.equal(await page.locator("textarea[name=body]").inputValue(), "");
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);
test(
  "administrator student preview is read-only and masks counseling, files controls and AI actions",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("검토학생");
    await f.write(f.admin, s, "counseling", { body: "관리자 상담 비공개" });
    const u = await ui(f, f.admin),
      page = u.page;
    await page.getByRole("button", { name: /검토학생/ }).click();
    await page.getByRole("heading", { name: "검토학생의 연구 공간" }).waitFor();
    await page.getByRole("combobox", { name: "화면 검토" }).selectOption("student");
    await page.getByText("선택한 역할에 허용된 내용만 확인하는 읽기 전용 화면입니다.").waitFor();
    assert.equal(await page.getByRole("button", { name: "저장", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "파일 보관", exact: true }).count(), 0);
    assert.equal((await page.locator("body").innerText()).includes("관리자 상담 비공개"), false);
    assert.deepEqual(
      u.requests.filter((r) => r.method === "POST"),
      [],
    );
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "administrator teacher password form validates, retains failed input and clears a successful change",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      t = await f.register("비밀번호검토교사", "teacher"),
      u = await ui(f, f.admin),
      page = u.page,
      posts = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/trace/school" && request.method() === "POST")
        posts.push(request.postDataJSON());
    });
    await page.getByText("등록 계정 관리 (2)", { exact: true }).click();
    const row = page.locator(".trace-account").filter({ hasText: t.account.email });
    await row.getByText("교사 인증키 지정", { exact: true }).click();
    const password = row.getByLabel("새 인증키", { exact: true }),
      confirmation = row.getByLabel("새 인증키 확인", { exact: true }),
      submit = row.getByRole("button", { name: "교사 인증키 변경", exact: true });
    for (const input of [password, confirmation]) {
      assert.equal(await input.getAttribute("type"), "password");
      assert.equal(await input.getAttribute("minlength"), "6");
      assert.equal(await input.getAttribute("maxlength"), "128");
    }
    const next = "fixture-teacher-next-42";
    await password.fill(next);
    await confirmation.fill("fixture-teacher-different");
    await submit.click();
    await row
      .getByRole("alert")
      .filter({ hasText: "두 인증키가 일치하지 않습니다. 다시 확인해 주세요." })
      .waitFor();
    assert.equal(posts.length, 0);
    await password.fill("");
    await password.pressSequentially("x!2");
    await confirmation.fill("");
    await confirmation.pressSequentially("x!2");
    await submit.click();
    assert.equal(posts.length, 0);
    assert.equal(await password.evaluate((input) => input.checkValidity()), false);
    await password.fill(next);
    await confirmation.fill(next);
    u.failNextSave();
    await submit.click();
    await page.getByRole("alert").filter({ hasText: "동시 저장 충돌" }).waitFor();
    assert.equal(await password.inputValue(), next);
    assert.equal(await confirmation.inputValue(), next);
    assert.equal(posts.length, 1);
    await submit.click();
    await page
      .getByRole("status")
      .filter({ hasText: "교사 인증키를 변경했습니다. 새 인증키로 다시 로그인하세요." })
      .waitFor();
    assert.equal(posts.length, 2);
    assert.deepEqual(posts[1], posts[0]);
    assert.equal(posts[0].action, "account");
    assert.deepEqual(posts[0].input, { id: t.account.id, reissue: true, personalPassword: next });
    assert.equal(await password.inputValue(), "");
    assert.equal(await confirmation.inputValue(), "");
    assert.equal((await page.locator("body").innerText()).includes(next), false);
    assert.equal(
      await page
        .getByRole("heading", { name: "발급정보를 안전하게 전달하세요", exact: true })
        .count(),
      0,
    );
    const changed = (await f.service.actor(t.account.id)).value;
    assert.equal(changed.credentialVersion, t.account.credentialVersion + 1);
    assert.equal(changed.role, "teacher");
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "administrator group editor opens visibly, resets new drafts and preserves assignments after a failed save",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      a = await f.register("그룹학생가", "student", { number: "10101" }),
      b = await f.register("그룹학생나", "student", { number: "11030" }),
      t = await f.register("그룹담당교사", "teacher");
    const originalId = await f.group([t], [a]),
      u = await ui(f, f.admin),
      page = u.page,
      posts = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/trace/school" && request.method() === "POST")
        posts.push(request.postDataJSON());
    });
    const section = page
      .locator("section.trace-card")
      .filter({ has: page.getByRole("heading", { name: "그룹과 담당 교사 배정", exact: true }) });
    const start = section.getByRole("button", { name: "새 그룹", exact: true }),
      form = section.getByRole("form", { name: "그룹 작성", exact: true });
    const name = form.getByLabel("그룹 이름", { exact: true }),
      kind = form.locator('select[name="kind"]');
    await start.waitFor();
    assert.equal(await form.count(), 0);
    await start.click();
    await form.getByRole("heading", { name: "새 그룹 만들기", exact: true }).waitFor();
    await page.waitForFunction(() =>
      document.activeElement?.matches('form[aria-label="그룹 작성"] input[name="name"]'),
    );
    assert.equal(await name.inputValue(), "");
    assert.equal(await kind.inputValue(), "class");
    assert.equal(await form.locator('input[type="checkbox"]:checked').count(), 0);
    const box = await name.boundingBox();
    assert.ok(
      box && box.y >= 0 && box.y + box.height <= page.viewportSize().height,
      "group name is visible in the viewport after opening",
    );
    await name.fill("초기화할 그룹 초안");
    await kind.selectOption("club");
    await form.getByRole("checkbox", { name: t.account.name, exact: true }).check();
    await form.getByRole("checkbox", { name: /10101 그룹학생가/ }).check();
    await start.click();
    await page.waitForFunction(() =>
      document.activeElement?.matches('form[aria-label="그룹 작성"] input[name="name"]'),
    );
    assert.equal(await name.inputValue(), "");
    assert.equal(await kind.inputValue(), "class");
    assert.equal(await form.locator('input[type="checkbox"]:checked').count(), 0);
    await section.getByRole("button", { name: "1학사 · 검증 그룹", exact: true }).click();
    await form.getByRole("heading", { name: "그룹 수정", exact: true }).waitFor();
    assert.equal(await name.inputValue(), "검증 그룹");
    assert.equal(await kind.inputValue(), "first_academy");
    assert.equal(
      await form.getByRole("checkbox", { name: t.account.name, exact: true }).isChecked(),
      true,
    );
    assert.equal(await form.getByRole("checkbox", { name: /10101 그룹학생가/ }).isChecked(), true);
    assert.equal(await form.getByRole("checkbox", { name: /11030 그룹학생나/ }).isChecked(), false);
    await name.fill("저장하지 않을 수정");
    await form.getByRole("button", { name: "취소", exact: true }).click();
    assert.equal(await form.count(), 0);
    assert.equal(posts.length, 0);
    await section.getByRole("button", { name: "1학사 · 검증 그룹", exact: true }).click();
    assert.equal(await name.inputValue(), "검증 그룹");
    await start.click();
    await form.getByRole("heading", { name: "새 그룹 만들기", exact: true }).waitFor();
    assert.equal(await name.inputValue(), "");
    assert.equal(await kind.inputValue(), "class");
    assert.equal(await form.locator('input[type="checkbox"]:checked').count(), 0);
    await name.fill("가상 진로 그룹");
    await kind.selectOption("career");
    await form.getByRole("checkbox", { name: t.account.name, exact: true }).check();
    await form.getByRole("checkbox", { name: /11030 그룹학생나/ }).check();
    await page.screenshot({ path: resolve(root, "work/group-editor-draft.png") });
    u.failNextSave();
    await form.getByRole("button", { name: "그룹 저장", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "동시 저장 충돌" }).waitFor();
    assert.equal(await name.inputValue(), "가상 진로 그룹");
    assert.equal(await kind.inputValue(), "career");
    assert.equal(
      await form.getByRole("checkbox", { name: t.account.name, exact: true }).isChecked(),
      true,
    );
    assert.equal(await form.getByRole("checkbox", { name: /11030 그룹학생나/ }).isChecked(), true);
    assert.equal((await f.service.directory()).value.groups.length, 1);
    assert.equal(posts.length, 1);
    await form.getByRole("button", { name: "그룹 저장", exact: true }).click();
    await section.getByRole("status").filter({ hasText: "그룹을 저장했습니다." }).waitFor();
    assert.equal(await form.count(), 0);
    await section
      .getByRole("button", { name: "희망 진로 · 가상 진로 그룹", exact: true })
      .waitFor();
    assert.equal(posts.length, 2);
    assert.equal(posts[0].requestId, posts[1].requestId);
    assert.deepEqual(posts[0].input, posts[1].input);
    assert.equal(posts[1].input.id, undefined);
    const saved = (await f.service.directory()).value.groups;
    assert.equal(saved.length, 2);
    assert.equal(saved.find((g) => g.id === originalId).name, "검증 그룹");
    const created = saved.find((g) => g.name === "가상 진로 그룹");
    assert.equal(created.kind, "career");
    assert.deepEqual(created.teachers, [t.account.id]);
    assert.deepEqual(created.students, [b.student.id]);
    await section.getByRole("button", { name: "1학사 · 검증 그룹", exact: true }).click();
    await name.fill("수정한 검증 그룹");
    await form.getByRole("checkbox", { name: /11030 그룹학생나/ }).check();
    await form.getByRole("button", { name: "그룹 저장", exact: true }).click();
    await section.getByRole("button", { name: "1학사 · 수정한 검증 그룹", exact: true }).waitFor();
    assert.equal(await form.count(), 0);
    const edited = (await f.service.directory()).value.groups;
    assert.equal(edited.length, 2);
    assert.deepEqual(edited.find((g) => g.id === originalId).students, [
      a.student.id,
      b.student.id,
    ]);
    assert.equal(posts[2].input.id, originalId);
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "administrator group editor prevents changes during save and maintenance",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("배정잠금학생", "student", { number: "10102" }),
      t = await f.register("배정잠금교사", "teacher");
    await f.group([t], [s]);
    const u = await ui(f, f.admin),
      page = u.page;
    const section = page
        .locator("section.trace-card")
        .filter({ has: page.getByRole("heading", { name: "그룹과 담당 교사 배정", exact: true }) }),
      start = section.getByRole("button", { name: "새 그룹", exact: true });
    await start.click();
    const form = section.getByRole("form", { name: "그룹 작성", exact: true });
    await form.getByLabel("그룹 이름", { exact: true }).fill("저장 중 가상 그룹");
    let releaseSave, startedSave;
    const saveGate = new Promise((resolve) => {
        releaseSave = resolve;
      }),
      saveStarted = new Promise((resolve) => {
        startedSave = resolve;
      });
    await page.route("**/api/trace/school", async (route) => {
      startedSave();
      await saveGate;
      return route.fallback();
    });
    try {
      await form.getByRole("button", { name: "그룹 저장", exact: true }).click();
      await saveStarted;
      assert.equal(await start.isDisabled(), true);
      assert.equal(
        await section.getByRole("button", { name: "1학사 · 검증 그룹", exact: true }).isDisabled(),
        true,
      );
      assert.equal(await form.getByLabel("그룹 이름", { exact: true }).isDisabled(), true);
      assert.equal(await form.locator('select[name="kind"]').isDisabled(), true);
      assert.equal(
        await form.getByRole("checkbox", { name: t.account.name, exact: true }).isDisabled(),
        true,
      );
      assert.equal(
        await form.getByRole("checkbox", { name: /10102 배정잠금학생/ }).isDisabled(),
        true,
      );
      assert.equal(
        await form.getByRole("button", { name: "취소", exact: true }).isDisabled(),
        true,
      );
    } finally {
      releaseSave();
    }
    await section.getByRole("button", { name: "학급 · 저장 중 가상 그룹", exact: true }).waitFor();
    await page.unroute("**/api/trace/school");
    await start.click();
    await form.getByLabel("그룹 이름", { exact: true }).fill("점검 중 보존할 초안");
    await page.getByRole("button", { name: "점검 시작 · 저장 일시 중지", exact: true }).click();
    await page.getByRole("button", { name: "점검 종료 · 저장 재개", exact: true }).waitFor();
    assert.equal(await start.isDisabled(), true);
    assert.equal(
      await section.getByRole("button", { name: "1학사 · 검증 그룹", exact: true }).isDisabled(),
      true,
    );
    assert.equal(
      await form.getByLabel("그룹 이름", { exact: true }).inputValue(),
      "점검 중 보존할 초안",
    );
    assert.equal(await form.getByLabel("그룹 이름", { exact: true }).isDisabled(), true);
    assert.equal(
      await form.getByRole("button", { name: "그룹 저장", exact: true }).isDisabled(),
      true,
    );
    await page.getByRole("button", { name: "점검 종료 · 저장 재개", exact: true }).click();
    await page.getByRole("button", { name: "점검 시작 · 저장 일시 중지", exact: true }).waitFor();
    assert.equal(await start.isDisabled(), false);
    assert.equal(
      await form.getByLabel("그룹 이름", { exact: true }).inputValue(),
      "점검 중 보존할 초안",
    );
    assert.equal(await form.getByLabel("그룹 이름", { exact: true }).isDisabled(), false);
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "student PDF tab lets administrators find upload, reject oversized files and retry retained drafts for the selected student",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("PDF등록학생", "student", { number: "10101" }),
      other = await f.register("PDF별도학생", "student", { number: "10102" }),
      u = await ui(f, f.admin),
      page = u.page,
      posts = [];
    let failUpload = true;
    await page.route("**/api/trace/files?**", async (route) => {
      const request = route.request();
      if (request.method() !== "POST") return route.fallback();
      posts.push({
        query: new URL(request.url()).searchParams,
        contentType: request.headers()["content-type"],
        bytes: request.postDataBuffer(),
      });
      if (failUpload) {
        failUpload = false;
        return route.fulfill({ status: 503, json: { error: "가상 PDF 저장 연결 오류" } });
      }
      return route.fallback();
    });
    await page.getByRole("button", { name: /PDF등록학생/ }).click();
    const nav = page.getByRole("navigation", { name: "학생 작업 공간", exact: true });
    await nav.getByRole("button", { name: "학생부 PDF", exact: true }).waitFor();
    await nav.getByRole("button", { name: "모의 서류평가", exact: true }).click();
    await page.getByText("학생부 원문 파일", { exact: true }).click();
    await page.getByRole("button", { name: "학생부 PDF 등록·확인", exact: true }).click();
    await page.getByRole("heading", { name: "학생부 PDF", exact: true }).waitFor();
    assert.equal(
      await nav
        .getByRole("button", { name: "학생부 PDF", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await page.getByText("아직 등록된 학생부 PDF가 없습니다.", { exact: true }).waitFor();
    const form = page.getByRole("form", { name: "학생부 PDF 등록", exact: true }),
      file = form.getByLabel("학생부 PDF", { exact: true }),
      year = form.getByLabel("학년도", { exact: true });
    await year.fill("2025");
    await file.setInputFiles({
      name: "가상-용량초과.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.alloc(20 * 1024 * 1024 + 1),
    });
    await form.getByRole("button", { name: "파일 보관", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "20MiB(20,971,520바이트)" }).waitFor();
    assert.equal(posts.length, 0);
    const bytes = Buffer.from("%PDF-1.7\nsynthetic-school-record-only\n%%EOF"),
      filename = "가상 학생부.pdf";
    await file.setInputFiles({ name: filename, mimeType: "application/pdf", buffer: bytes });
    await form.getByRole("button", { name: "파일 보관", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "가상 PDF 저장 연결 오류" }).waitFor();
    assert.equal(await year.inputValue(), "2025");
    assert.equal(await file.evaluate((input) => input.files[0]?.name), filename);
    assert.equal(posts.length, 1);
    assert.equal((await f.service.view(f.admin, s.student.id)).document.files.length, 0);
    const reads = u.requests.filter(
      (r) => r.path === "/api/trace/school" && r.method === "GET",
    ).length;
    await form.getByRole("button", { name: "파일 보관", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "학생부 PDF를 보관했습니다." }).waitFor();
    await page.getByRole("heading", { name: "등록된 PDF (1)", exact: true }).waitFor();
    assert.equal(posts.length, 2);
    assert.equal(posts[0].query.get("requestId"), posts[1].query.get("requestId"));
    for (const post of posts) {
      assert.equal(post.query.get("student"), s.student.id);
      assert.equal(post.query.get("year"), "2025");
      assert.equal(post.query.get("name"), filename);
      assert.equal(post.contentType, "application/pdf");
      assert.deepEqual(post.bytes, bytes);
    }
    assert.ok(
      u.requests.filter((r) => r.path === "/api/trace/school" && r.method === "GET").length > reads,
    );
    assert.equal(await file.evaluate((input) => input.files.length), 0);
    const stored = (await f.service.view(f.admin, s.student.id)).document.files;
    assert.equal(stored.length, 1);
    assert.equal(stored[0].name, filename);
    assert.equal(stored[0].year, 2025);
    assert.deepEqual(
      Buffer.from((await f.service.file(f.admin, s.student.id, stored[0].id)).bytes),
      bytes,
    );
    assert.equal((await f.service.view(f.admin, other.student.id)).document.files.length, 0);
    const link = page.getByRole("link", { name: new RegExp(filename.replace(".", "\\.")) }),
      href = await link.getAttribute("href");
    assert.equal(new URL(href, baseURL).searchParams.get("student"), s.student.id);
    assert.equal(new URL(href, baseURL).searchParams.get("id"), stored[0].id);
    await page.getByRole("heading", { name: "학생부 PDF", exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(root, "work/student-pdf-tab.png") });
    await page.getByRole("button", { name: "전체 목록", exact: true }).click();
    await page.getByRole("button", { name: /PDF별도학생/ }).click();
    await nav.getByRole("button", { name: "학생부 PDF", exact: true }).click();
    await page.getByText("아직 등록된 학생부 PDF가 없습니다.", { exact: true }).waitFor();
    assert.equal(
      await page.getByRole("link", { name: new RegExp(filename.replace(".", "\\.")) }).count(),
      0,
    );
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "student PDF tab permits assigned teachers and teacher preview to read files without upload controls",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("PDF열람학생", "student", { number: "10201" }),
      t = await f.register("PDF담당교사", "teacher");
    await f.group([t], [s]);
    const filename = "가상-열람용.pdf",
      id = crypto.randomUUID();
    await f.service.attach(
      f.admin.id,
      id,
      s.student.id,
      2026,
      filename,
      new TextEncoder().encode("%PDF-1.7\nsynthetic-teacher-file\n%%EOF"),
      "application/pdf",
    );
    for (const preview of [false, true]) {
      const u = await ui(f, preview ? f.admin : t.account),
        page = u.page;
      await page.getByRole("button", { name: /PDF열람학생/ }).click();
      if (preview) {
        await page
          .getByRole("combobox", { name: "화면 검토" })
          .selectOption("teacher:" + t.account.id);
        await page
          .getByText("선택한 역할에 허용된 내용만 확인하는 읽기 전용 화면입니다.", { exact: true })
          .waitFor();
      }
      const nav = page.getByRole("navigation", { name: "학생 작업 공간", exact: true });
      if (!preview) {
        await nav.getByRole("button", { name: "모의 서류평가", exact: true }).click();
        await page.getByText("학생부 원문 파일", { exact: true }).click();
        await page.getByRole("button", { name: "학생부 PDF 확인", exact: true }).click();
      } else await nav.getByRole("button", { name: "학생부 PDF", exact: true }).click();
      await page.getByRole("heading", { name: "학생부 PDF", exact: true }).waitFor();
      await page.getByRole("link", { name: new RegExp(filename.replace(".", "\\.")) }).waitFor();
      await page
        .getByText(
          preview
            ? "현재는 읽기 전용입니다. 등록된 PDF를 확인할 수 있습니다."
            : "PDF 등록은 관리자에게 요청하세요.",
          { exact: true },
        )
        .waitFor();
      assert.equal(
        await page.getByRole("form", { name: "학생부 PDF 등록", exact: true }).count(),
        0,
      );
      assert.equal(await page.locator('input[type="file"]').count(), 0);
      assert.equal(await page.getByRole("button", { name: "파일 보관", exact: true }).count(), 0);
      assert.equal(
        u.requests.some((r) => r.path === "/api/trace/files" && r.method === "POST"),
        false,
      );
      assert.deepEqual(u.errors, []);
      await page.close();
    }
  },
);

test(
  "student PDF tab and source file names stay hidden from students, student preview and pilot screens",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("PDF보호학생", "student", { number: "10301" }),
      t = await f.register("PDF보호교사", "teacher");
    await f.group([t], [s]);
    const filename = "가상-교사전용원문.pdf";
    await f.service.attach(
      f.admin.id,
      crypto.randomUUID(),
      s.student.id,
      2026,
      filename,
      new TextEncoder().encode("%PDF-1.7\nsynthetic-private-source\n%%EOF"),
      "application/pdf",
    );
    for (const scenario of [
      { actor: s.account },
      { actor: f.admin, preview: true },
      { actor: t.account, pilot: true },
      { actor: f.admin, pilot: true },
    ]) {
      const u = await ui(f, scenario.actor, scenario.pilot ? "/pilot-check" : ""),
        page = u.page;
      await page.getByRole("button", { name: /PDF보호학생/ }).click();
      if (scenario.preview) {
        await page.getByRole("combobox", { name: "화면 검토" }).selectOption("student");
        await page
          .getByText("선택한 역할에 허용된 내용만 확인하는 읽기 전용 화면입니다.", { exact: true })
          .waitFor();
      } else
        await page.getByRole("heading", { name: "PDF보호학생의 연구 공간", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "학생부 PDF", exact: true }).count(), 0);
      assert.equal(await page.getByRole("heading", { name: "학생부 PDF", exact: true }).count(), 0);
      assert.equal(
        await page.getByRole("form", { name: "학생부 PDF 등록", exact: true }).count(),
        0,
      );
      assert.equal((await page.locator("body").innerText()).includes(filename), false);
      if (scenario.pilot) {
        await page.getByRole("button", { name: "모의 서류평가", exact: true }).click();
        await page.getByRole("tab", { name: "종합현황", exact: true }).waitFor();
        assert.equal(await page.getByText("학생부 원문 파일", { exact: true }).count(), 0);
        assert.equal(
          await page.getByRole("button", { name: /학생부 PDF (등록·확인|확인)/ }).count(),
          0,
        );
        assert.equal((await page.locator("body").innerText()).includes(filename), false);
      }
      assert.equal(
        u.requests.some((r) => r.path === "/api/trace/files"),
        false,
      );
      assert.deepEqual(u.errors, []);
      await page.close();
    }
  },
);

test(
  "teacher password form is absent for student accounts, non-administrators and role previews",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("암호범위학생"),
      t = await f.register("암호범위교사", "teacher");
    await f.group([t], [s]);
    for (const actor of [s.account, t.account]) {
      const u = await ui(f, actor);
      await u.page.getByRole("button", { name: "로그아웃", exact: true }).waitFor();
      assert.equal(await u.page.getByText("교사 인증키 지정", { exact: true }).count(), 0);
      assert.equal(await u.page.getByLabel("새 인증키", { exact: true }).count(), 0);
      assert.equal(
        await u.page.getByRole("button", { name: "교사 인증키 변경", exact: true }).count(),
        0,
      );
      assert.deepEqual(u.errors, []);
      await u.page.close();
    }
    const u = await ui(f, f.admin),
      page = u.page;
    await page.getByText("등록 계정 관리 (3)", { exact: true }).click();
    assert.equal(
      await page
        .locator(".trace-account")
        .filter({ hasText: s.account.email })
        .getByText("교사 인증키 지정", { exact: true })
        .count(),
      0,
    );
    assert.equal(
      await page
        .locator(".trace-account")
        .filter({ hasText: t.account.email })
        .getByText("교사 인증키 지정", { exact: true })
        .count(),
      1,
    );
    await page
      .getByRole("combobox", { name: "화면 검토", exact: true })
      .selectOption("teacher:" + t.account.id);
    await page.getByText("등록 계정 관리 (3)", { exact: true }).waitFor({ state: "hidden" });
    assert.equal(await page.getByText("교사 인증키 지정", { exact: true }).count(), 0);
    assert.equal(await page.getByLabel("새 인증키", { exact: true }).count(), 0);
    assert.deepEqual(
      u.requests.filter((request) => request.method === "POST"),
      [],
    );
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "teacher preview cannot open private history or retain previously displayed administrator history",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("이력검토학생"),
      t = await f.register("열람교사", "teacher");
    await f.group([t], [s]);
    await f.write(f.admin, s, "counseling", { body: "이전 비공개 상담" });
    const e = (await f.service.view(f.admin, s.student.id)).document.entries[0];
    await f.write(f.admin, s, "counseling", {
      id: e.id,
      revision: 1,
      body: "공유 가능한 현재 상담",
      sharedWith: [t.account.id],
    });
    const u = await ui(f, f.admin),
      page = u.page;
    await page.getByRole("button", { name: /이력검토학생/ }).click();
    await page.getByRole("button", { name: "직전 버전 확인" }).click();
    await page.getByRole("status").filter({ hasText: "이전 비공개 상담" }).waitFor();
    await page.getByRole("combobox", { name: "화면 검토" }).selectOption("teacher:" + t.account.id);
    await page.getByText("선택한 역할에 허용된 내용만 확인하는 읽기 전용 화면입니다.").waitFor();
    assert.equal((await page.locator("body").innerText()).includes("이전 비공개 상담"), false);
    assert.equal(await page.getByRole("button", { name: "직전 버전 확인" }).count(), 0);
    if (process.env.TRACE_BROWSER_ARTIFACTS) {
      await mkdir(process.env.TRACE_BROWSER_ARTIFACTS, { recursive: true });
      await page.screenshot({
        path: resolve(process.env.TRACE_BROWSER_ARTIFACTS, "teacher-preview.png"),
        fullPage: true,
      });
    }
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);
test(
  "starting a new backup after completion creates a distinct snapshot id",
  { timeout: 60000 },
  async () => {
    const f = await fixture();
    await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: true });
    const u = await ui(f, f.admin),
      page = u.page,
      ids = [];
    await page.route("**/api/trace/backup", async (route) => {
      const v = route.request().postDataJSON();
      if (v.action === "start") ids.push(v.id);
      await route.fulfill({
        status: 200,
        json: {
          id: v.id,
          status: v.action === "start" ? "metadata" : "complete",
          done: 1,
          total: 1,
        },
      });
    });
    await page.getByRole("button", { name: "새 백업 시작", exact: true }).click();
    await page.getByRole("button", { name: "다음 묶음 백업 · 중단 지점부터 재개" }).click();
    await page.getByRole("button", { name: "암호화 로컬 백업 연결키 발급" }).waitFor();
    await page.getByRole("button", { name: "새 백업 시작", exact: true }).click();
    await page.getByRole("button", { name: "다음 묶음 백업 · 중단 지점부터 재개" }).waitFor();
    assert.equal(ids.length, 2);
    assert.notEqual(ids[0], ids[1]);
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "initial session check waits for the server and retries temporary errors without requesting login",
  { timeout: 60000 },
  async () => {
    const page = await browser.newPage(),
      f = await fixture();
    let calls = 0,
      release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    await page.route("**/api/trace/**", defaultSchoolApi);
    await page.route(
      (url) => url.pathname === "/api/trace/school",
      async (route) => {
        const path = new URL(route.request().url()).pathname;
        assert.equal(path, "/api/trace/school");
        if (++calls === 1) {
          await pending;
          return route.fulfill({ status: 503, json: { error: "일시적인 저장소 오류" } });
        }
        return route.fulfill({ status: 200, json: await f.service.view(f.admin) });
      },
    );
    await page.goto(baseURL);
    await page.getByText("접속 상태를 확인하고 있습니다.", { exact: true }).waitFor();
    assert.equal(
      await page.getByRole("link", { name: "1. Google 계정 확인", exact: true }).count(),
      0,
    );
    release();
    await page.getByRole("button", { name: "접속 상태 다시 확인", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "로그인", exact: true }).count(), 0);
    await page.getByRole("button", { name: "접속 상태 다시 확인", exact: true }).click();
    await page.getByRole("button", { name: "로그아웃", exact: true }).waitFor();
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.equal(calls, 2);
    await page.close();
  },
);

test(
  "administrator transfer loads on demand, retries issuance with the same request id and hides issued keys",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      u = await ui(f, f.admin),
      page = u.page;
    await page.getByText("이 페이지에 표시할 자료가 없습니다.", { exact: true }).waitFor();
    const summary = page.getByText("관리자 계정 변경", { exact: true });
    await summary.waitFor();
    assert.deepEqual(
      u.requests.filter((r) => r.path === "/api/trace/admin-transfer"),
      [],
    );
    let invitation = null,
      reads = 0,
      loseResponse = true;
    const posts = [],
      issued = new Map();
    await page.route("**/api/trace/admin-transfer", async (route) => {
      if (route.request().method() === "GET") {
        reads++;
        return route.fulfill({ status: 200, json: { pending: invitation } });
      }
      const body = route.request().postDataJSON();
      posts.push(body);
      if (body.action === "cancel") {
        invitation = null;
        return route.fulfill({ status: 200, json: { cancelled: true } });
      }
      assert.equal(body.action, "create");
      if (!issued.has(body.requestId))
        issued.set(body.requestId, {
          email: body.email,
          name: body.name,
          expiresAt: Date.now() + 3600000,
          issuedKey: "fixture-transfer-key-" + issued.size,
        });
      const result = issued.get(body.requestId);
      invitation = { email: result.email, name: result.name, expiresAt: result.expiresAt };
      if (loseResponse) {
        loseResponse = false;
        return route.abort("failed");
      }
      return route.fulfill({ status: 200, json: result });
    });
    await summary.click();
    const form = page.getByRole("form", { name: "새 관리자 초대", exact: true });
    await form.waitFor();
    assert.equal(reads, 1);
    async function fill() {
      await form
        .getByLabel("새 관리자 Google 이메일", { exact: true })
        .fill(" NEXT-ADMIN@example.test ");
      await form.getByLabel("새 관리자 이름", { exact: true }).fill(" 새 관리자 ");
    }
    const submit = page.getByRole("button", { name: "새 관리자 초대 발급", exact: true });
    await fill();
    page.once("dialog", (dialog) => dialog.dismiss());
    await submit.click();
    assert.equal(posts.length, 0);
    page.once("dialog", (dialog) => dialog.accept());
    await submit.click();
    await page.getByRole("alert").waitFor();
    assert.equal(
      await form.getByLabel("새 관리자 이름", { exact: true }).inputValue(),
      " 새 관리자 ",
    );
    page.once("dialog", (dialog) => dialog.accept());
    await submit.click();
    await page.getByRole("heading", { name: "새 관리자 발급정보", exact: true }).waitFor();
    assert.equal(posts.length, 2);
    assert.deepEqual(posts[1], posts[0]);
    assert.deepEqual(Object.keys(posts[0]).sort(), ["action", "email", "name", "requestId"]);
    assert.match(posts[0].requestId, /^[a-f0-9-]{36}$/);
    assert.equal(posts[0].email, "next-admin@example.test");
    assert.equal(posts[0].name, "새 관리자");
    assert.equal(
      await page.locator("code").filter({ hasText: "fixture-transfer-key-0" }).count(),
      1,
    );
    await page.getByRole("button", { name: "보관 완료 · 발급정보 숨기기", exact: true }).click();
    assert.equal(
      await page.getByRole("heading", { name: "새 관리자 발급정보", exact: true }).count(),
      0,
    );
    await page.getByRole("button", { name: "인계 상태 다시 확인", exact: true }).click();
    await page
      .getByRole("button", { name: "관리자 초대 취소", exact: true })
      .waitFor({ state: "visible" });
    await page.waitForFunction(
      () => !document.querySelector("details.trace-card[open] button:disabled"),
    );
    assert.equal(reads, 2);
    assert.equal(
      (await page.locator("body").innerText()).includes("fixture-transfer-key-0"),
      false,
    );
    await page.getByRole("button", { name: "관리자 초대 취소", exact: true }).click();
    await form.waitFor();
    assert.equal(posts[2].action, "cancel");
    assert.notEqual(posts[2].requestId, posts[1].requestId);
    await fill();
    page.once("dialog", (dialog) => dialog.accept());
    await submit.click();
    await page.getByRole("heading", { name: "새 관리자 발급정보", exact: true }).waitFor();
    assert.equal(
      await page.locator("code").filter({ hasText: "fixture-transfer-key-1" }).count(),
      1,
    );
    assert.notEqual(posts[3].requestId, posts[1].requestId);
    await page.getByRole("button", { name: "관리자 초대 취소", exact: true }).click();
    await form.waitFor();
    assert.equal(posts[4].action, "cancel");
    assert.equal(invitation, null);
    assert.equal(reads, 4, "Each completed cancellation reloads the server invitation status");
    assert.equal(
      await page.getByRole("heading", { name: "새 관리자 발급정보", exact: true }).count(),
      0,
    );
    assert.equal(
      (await page.locator("body").innerText()).includes("fixture-transfer-key-1"),
      false,
    );
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "retrying a lost cancellation response reloads and retains a newer administrator invitation",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      u = await ui(f, f.admin),
      page = u.page;
    await page.getByText("이 페이지에 표시할 자료가 없습니다.", { exact: true }).waitFor();
    const original = {
      email: "original-admin@example.test",
      name: "이전 초대",
      expiresAt: Date.now() + 3600000,
    };
    const newer = {
      email: "newer-admin@example.test",
      name: "새로 발급한 초대",
      expiresAt: Date.now() + 3600000,
    };
    let invitation = original,
      reads = 0;
    const cancellations = [];
    await page.route("**/api/trace/admin-transfer", async (route) => {
      if (route.request().method() === "GET") {
        reads++;
        return route.fulfill({ status: 200, json: { pending: invitation } });
      }
      const body = route.request().postDataJSON();
      assert.equal(body.action, "cancel");
      cancellations.push(body);
      if (cancellations.length === 1) {
        invitation = null;
        return route.abort("failed");
      }
      // This request already cancelled the old invitation; its receipt is a no-op.
      assert.deepEqual(body, cancellations[0]);
      return route.fulfill({ status: 200, json: { cancelled: true } });
    });
    await page.getByText("관리자 계정 변경", { exact: true }).click();
    await page
      .getByText("수락 대기: 이전 초대 · original-admin@example.test", { exact: true })
      .waitFor();
    const cancel = page.getByRole("button", { name: "관리자 초대 취소", exact: true });
    await cancel.click();
    await page.getByRole("alert").waitFor();
    assert.equal(invitation, null);
    // Another completed issuance becomes the current server state before retry.
    invitation = newer;
    await cancel.click();
    await page
      .getByText("수락 대기: 새로 발급한 초대 · newer-admin@example.test", { exact: true })
      .waitFor();
    assert.equal(reads, 2);
    assert.equal(cancellations.length, 2);
    assert.deepEqual(cancellations[1], cancellations[0]);
    assert.equal(invitation, newer);
    assert.equal(await cancel.isVisible(), true);
    assert.equal(await page.getByRole("form", { name: "새 관리자 초대", exact: true }).count(), 0);
    assert.equal(
      await page.getByRole("heading", { name: "새 관리자 발급정보", exact: true }).count(),
      0,
    );
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "teacher, student and administrator student preview do not expose administrator transfer controls",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("인계검토학생"),
      t = await f.register("인계검토교사", "teacher");
    await f.group([t], [s]);
    for (const actor of [s.account, t.account]) {
      const u = await ui(f, actor);
      await u.page.getByRole("button", { name: "로그아웃", exact: true }).waitFor();
      assert.equal(await u.page.getByText("관리자 계정 변경", { exact: true }).count(), 0);
      assert.equal(await u.page.getByText("새 관리자 초대 수락", { exact: true }).count(), 0);
      assert.deepEqual(
        u.requests.filter((r) => r.path === "/api/trace/admin-transfer"),
        [],
      );
      assert.deepEqual(u.errors, []);
      await u.page.close();
    }
    const u = await ui(f, f.admin),
      page = u.page;
    await page.getByRole("button", { name: /인계검토학생/ }).click();
    await page.getByRole("heading", { name: "인계검토학생의 연구 공간", exact: true }).waitFor();
    await page.getByRole("combobox", { name: "화면 검토" }).selectOption("student");
    await page
      .getByText("선택한 역할에 허용된 내용만 확인하는 읽기 전용 화면입니다.", { exact: true })
      .waitFor();
    assert.equal(await page.getByText("관리자 계정 변경", { exact: true }).count(), 0);
    assert.deepEqual(
      u.requests.filter((r) => r.path === "/api/trace/admin-transfer"),
      [],
    );
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "invited administrator uses inline confirmation without browser dialogs and prevents duplicate acceptance",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      page = await browser.newPage(),
      errors = [],
      requests = [],
      bodies = [];
    let signedIn = false,
      release,
      started;
    const pending = new Promise((resolve) => {
        release = resolve;
      }),
      requested = new Promise((resolve) => {
        started = resolve;
      });
    await page.addInitScript(() => {
      window.confirm = () => false;
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/trace/**", defaultSchoolApi);
    await page.route(
      (url) => ["/api/trace/school", "/api/trace/auth/transfer"].includes(url.pathname),
      async (route) => {
        const request = route.request(),
          path = new URL(request.url()).pathname;
        requests.push({ path, method: request.method() });
        if (path === "/api/trace/school")
          return route.fulfill(
            signedIn
              ? { status: 200, json: await f.service.view(f.admin) }
              : { status: 401, json: { error: "로그인이 필요합니다." } },
          );
        assert.equal(path, "/api/trace/auth/transfer");
        assert.equal(request.method(), "POST");
        bodies.push(request.postDataJSON());
        if (bodies.length === 1)
          return route.fulfill({
            status: 403,
            json: { error: "초대 계정과 발급키를 다시 확인하세요." },
          });
        started();
        await pending;
        signedIn = true;
        return route.fulfill({ status: 200, json: { signedIn: true } });
      },
    );
    await page.goto(baseURL + "/school?verify=teacher");
    await page.getByText("관리자 설정 · 계정 인계", { exact: true }).click();
    const summary = page.getByText("새 관리자 초대 수락", { exact: true });
    await summary.click();
    const form = page.getByRole("form", { name: "관리자 초대 수락", exact: true }),
      key = form.getByLabel("관리자 인계 발급키", { exact: true }),
      submit = form.getByRole("button", { name: "확인하고 관리자 인계 수락", exact: true });
    const confirmation = form.getByRole("group", { name: "관리자 인계 최종 확인", exact: true }),
      confirm = confirmation.getByRole("button", { name: "관리자 인계 확정", exact: true }),
      back = confirmation.getByRole("button", { name: "입력으로 돌아가기", exact: true });
    await key.fill("fixture-accept-transfer-key");
    await submit.click();
    await confirmation.waitFor();
    assert.equal(bodies.length, 0);
    await back.click();
    await confirmation.waitFor({ state: "hidden" });
    assert.equal(bodies.length, 0);
    assert.equal(await key.inputValue(), "fixture-accept-transfer-key");
    await submit.click();
    await confirm.click();
    await form
      .getByRole("alert")
      .filter({ hasText: "초대 계정과 발급키를 다시 확인하세요." })
      .waitFor();
    assert.equal(bodies.length, 1);
    assert.equal(await key.inputValue(), "fixture-accept-transfer-key");
    if (!(await confirmation.isVisible())) await submit.click();
    await confirm.evaluate((button) => {
      button.click();
      button.click();
    });
    await requested;
    await form
      .getByRole("status")
      .filter({ hasText: "관리자 권한을 인계하고 있습니다. 잠시 기다려 주세요." })
      .waitFor();
    assert.equal(await key.isDisabled(), true);
    assert.equal(await confirm.isDisabled(), true);
    assert.equal(await back.isDisabled(), true);
    assert.equal(
      bodies.length,
      2,
      "Two clicks during an in-flight acceptance must send one request",
    );
    release();
    await page.getByRole("button", { name: "로그아웃", exact: true }).waitFor();
    assert.deepEqual(bodies, [
      { key: "fixture-accept-transfer-key" },
      { key: "fixture-accept-transfer-key" },
    ]);
    assert.equal(requests.filter((r) => r.path === "/api/trace/school").length, 2);
    assert.equal(await summary.count(), 0);
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.equal(new URL(page.url()).search, "");
    assert.deepEqual(errors, []);
    await page.close();
  },
);

test(
  "accepted administrator can retry a failed school view without submitting the invitation again",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      page = await browser.newPage(),
      errors = [];
    let schoolReads = 0,
      acceptances = 0;
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/trace/**", defaultSchoolApi);
    await page.route(
      (url) => ["/api/trace/school", "/api/trace/auth/transfer"].includes(url.pathname),
      async (route) => {
        const request = route.request(),
          path = new URL(request.url()).pathname;
        if (path === "/api/trace/school") {
          assert.equal(request.method(), "GET");
          schoolReads++;
          if (schoolReads === 1)
            return route.fulfill({ status: 401, json: { error: "로그인이 필요합니다." } });
          if (schoolReads === 2)
            return route.fulfill({
              status: 503,
              json: { error: "관리자 화면을 일시적으로 불러오지 못했습니다." },
            });
          return route.fulfill({ status: 200, json: await f.service.view(f.admin) });
        }
        assert.equal(path, "/api/trace/auth/transfer");
        assert.equal(request.method(), "POST");
        assert.deepEqual(request.postDataJSON(), { key: "fixture-accepted-transfer-key" });
        acceptances++;
        return route.fulfill({ status: 200, json: { signedIn: true } });
      },
    );
    await page.goto(baseURL + "/school?verify=teacher");
    await page.getByText("관리자 설정 · 계정 인계", { exact: true }).click();
    await page.getByText("새 관리자 초대 수락", { exact: true }).click();
    const form = page.getByRole("form", { name: "관리자 초대 수락", exact: true });
    await form
      .getByLabel("관리자 인계 발급키", { exact: true })
      .fill("fixture-accepted-transfer-key");
    await form.getByRole("button", { name: "확인하고 관리자 인계 수락", exact: true }).click();
    await form.getByRole("button", { name: "관리자 인계 확정", exact: true }).click();
    await page
      .getByRole("alert")
      .filter({ hasText: "관리자 화면을 일시적으로 불러오지 못했습니다." })
      .waitFor();
    await form.getByRole("status").filter({ hasText: "관리자 인계가 완료되었습니다." }).waitFor();
    assert.equal(acceptances, 1);
    assert.equal(schoolReads, 2);
    assert.equal(await form.getByRole("alert").count(), 0);
    assert.equal(await form.getByLabel("관리자 인계 발급키", { exact: true }).count(), 0);
    assert.equal(
      await form.getByRole("button", { name: "관리자 인계 확정", exact: true }).count(),
      0,
    );
    await form.getByRole("button", { name: "관리자 화면 다시 불러오기", exact: true }).click();
    await page.getByText("관리자 계정 변경", { exact: true }).waitFor();
    assert.equal(acceptances, 1);
    assert.equal(schoolReads, 3);
    assert.equal(
      await page.getByRole("form", { name: "관리자 초대 수락", exact: true }).count(),
      0,
    );
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
  },
);

test(
  "library read retry shows loading and clears the previous failure after success",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      u = await ui(f, f.admin),
      page = u.page;
    await page.getByText("이 페이지에 표시할 자료가 없습니다.", { exact: true }).waitFor();
    let calls = 0,
      release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    await page.route("**/api/trace/library?**", async (route) => {
      if (++calls === 1)
        return route.fulfill({
          status: 503,
          json: { error: "Google 저장소 요청을 완료하지 못했습니다." },
        });
      await pending;
      return route.fulfill({ status: 200, json: { items: [], nextCursor: null, scan: null } });
    });
    const refresh = page.getByRole("button", { name: "자료 새로 불러오기", exact: true });
    await refresh.click();
    await page
      .getByRole("alert")
      .filter({ hasText: "Google 저장소 요청을 완료하지 못했습니다." })
      .waitFor();
    await refresh.click();
    await page.getByRole("status").filter({ hasText: "자료를 불러오는 중입니다." }).waitFor();
    assert.equal(await refresh.isDisabled(), true);
    release();
    await page.getByText("이 페이지에 표시할 자료가 없습니다.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.equal(
      await page.getByRole("status").filter({ hasText: "자료를 불러오는 중입니다." }).count(),
      0,
    );
    assert.equal(await refresh.isEnabled(), true);
    assert.equal(calls, 2);
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "library search submits drafts once and keeps applied filters across pagination",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      calls = [];
    f.libraryRpc = (_actor, input) => {
      calls.push(structuredClone(input));
      return {
        items: input.query
          ? [
              {
                id: "search-fixture",
                revision: 1,
                number: 0,
                title: `조회 ${input.query} ${input.year} ${input.cursor} ${input.state}`,
                university: "가상대",
                category: "모집요강",
                admissionYear: input.year,
                audience: "school",
                published: false,
              },
            ]
          : [],
        nextCursor: input.query && input.cursor === 2 ? 27 : null,
        scan: null,
      };
    };
    const u = await ui(f, f.admin),
      page = u.page;
    await page.getByText("이 페이지에 표시할 자료가 없습니다.", { exact: true }).waitFor();
    calls.length = 0;
    const query = page.getByLabel("자료·대학 검색", { exact: true }),
      year = page.getByLabel("적용 입학연도", { exact: true }),
      submit = page.getByRole("button", { name: "자료 검색", exact: true });
    await query.pressSequentially("university");
    await year.fill("2027");
    await page.waitForTimeout(200);
    assert.equal(calls.length, 0, "Draft typing must not send library reads");
    await submit.click();
    await page.getByRole("heading", { name: "조회 university 2027 2", exact: true }).waitFor();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].query, "university");
    assert.equal(calls[0].year, 2027);
    assert.equal(calls[0].cursor, 2);

    await query.fill("  next university  ");
    await year.fill("2028");
    await page.waitForTimeout(200);
    assert.equal(calls.length, 1);
    await page.getByRole("button", { name: "다음 자료", exact: true }).click();
    await page.getByRole("heading", { name: "조회 university 2027 27", exact: true }).waitFor();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].query, "university");
    assert.equal(calls[1].year, 2027);
    assert.equal(calls[1].cursor, 27);
    await query.press("Enter");
    await page.getByRole("heading", { name: "조회 next university 2028 2", exact: true }).waitFor();
    assert.equal(calls.length, 3);
    assert.equal(calls[2].query, "next university");
    assert.equal(calls[2].year, 2028);
    assert.equal(calls[2].cursor, 2);

    for (const invalid of ["1999", "2101", "2028.5"]) {
      await year.fill(invalid);
      await submit.click();
      assert.equal(await year.evaluate((input) => input.validity.valid), false);
      await page.waitForTimeout(100);
      assert.equal(calls.length, 3, "Invalid years must be blocked before a request");
    }
    await page.getByText("관리자 · Drive 자료 가져오기와 게시", { exact: true }).click();
    await page.getByRole("checkbox", { name: "확인이 필요한 자료만", exact: true }).check();
    await page
      .getByRole("heading", { name: "조회 next university 2028 2 pending", exact: true })
      .waitFor();
    assert.equal(calls.length, 4);
    assert.equal(calls[3].query, "next university");
    assert.equal(calls[3].year, 2028);
    assert.equal(calls[3].state, "pending");
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "an old library response cannot restore administrator materials after a perspective switch",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      teacher = await f.register("자료실검토교사", "teacher"),
      u = await ui(f, f.admin),
      page = u.page;
    await page.getByText("이 페이지에 표시할 자료가 없습니다.", { exact: true }).waitFor();
    let release, started, finished;
    const delayed = new Promise((resolve) => {
        release = resolve;
      }),
      requested = new Promise((resolve) => {
        started = resolve;
      }),
      fulfilled = new Promise((resolve) => {
        finished = resolve;
      }),
      perspectives = [];
    await page.route("**/api/trace/library?**", async (route) => {
      const perspective = new URL(route.request().url()).searchParams.get("perspective");
      perspectives.push(perspective);
      if (!perspective) {
        started();
        await delayed;
      }
      await route.fulfill({
        status: 200,
        json: {
          items: [
            {
              id: "perspective-fixture",
              revision: 1,
              number: 0,
              title: perspective ? "교사에게 공개된 자료" : "관리자에게만 보이는 대기 자료",
              university: "가상대",
              category: "모집요강",
              admissionYear: 2027,
              audience: "teachers",
              published: !!perspective,
            },
          ],
          nextCursor: null,
          scan: null,
        },
      });
      if (!perspective) finished();
    });
    await page.getByRole("button", { name: "자료 새로 불러오기", exact: true }).click();
    await requested;
    await page
      .getByRole("combobox", { name: "화면 검토" })
      .selectOption("teacher:" + teacher.account.id);
    await page.getByRole("heading", { name: "교사에게 공개된 자료", exact: true }).waitFor();
    assert.equal(
      await page.getByText("관리자 · Drive 자료 가져오기와 게시", { exact: true }).count(),
      0,
    );
    release();
    await fulfilled;
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    assert.equal(
      await page
        .getByRole("heading", { name: "관리자에게만 보이는 대기 자료", exact: true })
        .count(),
      0,
    );
    assert.equal(
      await page.getByRole("heading", { name: "교사에게 공개된 자료", exact: true }).count(),
      1,
    );
    assert.deepEqual(perspectives, ["", "teacher:" + teacher.account.id]);
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "administrator imports Drive material, reviews and publishes it; student saves a versioned reference",
  { timeout: 60000 },
  async () => {
    const { libraryFixture } = await import("../trace-library-fixture.mjs");
    const { f, s, rpc, upload } = await libraryFixture();
    f.libraryRpc = rpc;
    upload();
    const admin = await ui(f, f.admin),
      page = admin.page;
    await page.getByText("관리자 · Drive 자료 가져오기와 게시", { exact: true }).click();
    await page.getByRole("button", { name: "Drive에서 새 자료 확인", exact: true }).click();
    await page.getByRole("button", { name: "남은 자료 계속 가져오기", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "가져오기: complete" }).waitFor();
    await page.getByRole("button", { name: "검토하고 게시", exact: true }).click();
    await page.getByLabel("자료 제목", { exact: true }).fill("2027 가상대 모집요강");
    await page.getByLabel("대학·발행기관", { exact: true }).fill("가상대");
    await page
      .getByLabel("원본의 공식 출처 URL", { exact: true })
      .fill("https://university.example.test/2027");
    await page.getByRole("button", { name: "확인한 자료 게시", exact: true }).click();
    await page.getByRole("link", { name: "보관된 1판 받기", exact: true }).waitFor();
    const student = await ui(f, s.account);
    await student.page.getByRole("button", { name: /library-student/ }).click();
    await student.page.getByRole("button", { name: "작성 중인 기록의 참고자료로 선택" }).click();
    await student.page.getByLabel("제목", { exact: true }).fill("학과별 평가 기준 비교");
    await student.page
      .locator("textarea[name=body]")
      .fill("모집요강을 읽고 관련 탐구 질문을 정한다.");
    await student.page.getByRole("button", { name: "저장", exact: true }).click();
    await student.page
      .locator("section.trace-card")
      .filter({ has: student.page.getByRole("heading", { name: "기록과 피드백", exact: true }) })
      .getByRole("heading", { name: "학과별 평가 기준 비교", exact: true })
      .waitFor();
    const entries = (await f.service.view(s.account, s.student.id)).document.entries;
    assert.equal(entries[0].references[0].number, 1);
    assert.equal(
      await student.page.getByRole("button", { name: "검토하고 게시", exact: true }).count(),
      0,
    );
    assert.deepEqual(admin.errors, []);
    assert.deepEqual(student.errors, []);
    await page.close();
    await student.page.close();
  },
);

test(
  "preview selection immediately hides administrator library actions while the scoped view is pending",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      t = await f.register("미리보기교사", "teacher"),
      u = await ui(f, f.admin),
      page = u.page;
    await page.getByText("관리자 · Drive 자료 가져오기와 게시", { exact: true }).waitFor();
    assert.equal(await page.getByText("관리자 계정 변경", { exact: true }).count(), 1);
    let release;
    const pending = new Promise((r) => {
      release = r;
    });
    await page.route("**/api/trace/school?**", async (route) => {
      if (new URL(route.request().url()).searchParams.get("perspective")) {
        await pending;
        return route.fulfill({ status: 503, json: { error: "검토 화면 연결 지연" } });
      }
      return route.fallback();
    });
    await page.getByRole("combobox", { name: "화면 검토" }).selectOption("teacher:" + t.account.id);
    assert.equal(
      await page.getByText("관리자 · Drive 자료 가져오기와 게시", { exact: true }).count(),
      0,
    );
    assert.equal(await page.getByText("관리자 계정 변경", { exact: true }).count(), 0);
    assert.equal(
      await page.getByRole("button", { name: "Drive에서 새 자료 확인", exact: true }).count(),
      0,
    );
    release();
    await page.getByRole("alert").waitFor();
    assert.equal(await page.getByRole("button", { name: "검토하고 게시", exact: true }).count(), 0);
    assert.equal(await page.getByText("관리자 계정 변경", { exact: true }).count(), 0);
    assert.deepEqual(
      u.requests.filter((r) => r.method === "POST"),
      [],
    );
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

async function openReview(u, name) {
  await u.page.getByRole("button", { name: new RegExp(name) }).click();
  await u.page.getByRole("button", { name: "모의 서류평가", exact: true }).click();
}
test(
  "mock review starts empty, offers sheet formats and imports only reviewed administrator data",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("서류양식학생"),
      u = await ui(f, f.admin),
      page = u.page;
    const { reviewSheetTemplate } = await import("../../lib/trace/review-sheets.ts");
    await openReview(u, "서류양식학생");
    await page.getByText("관리자 · 시트 양식과 자료 가져오기", { exact: true }).click();
    assert.equal(await page.getByRole("button", { name: /양식 받기$/ }).count(), 4);
    assert.equal((await f.store.get("review-data/" + s.student.id)).value, null);
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "교과 성적 양식 받기", exact: true }).click();
    const download = await downloadPromise;
    const chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    assert.equal(Buffer.concat(chunks).toString("utf8"), reviewSheetTemplate("grades"));
    await page.getByLabel("CSV 내용", { exact: true }).fill(reviewSheetTemplate("grades"));
    await page.getByRole("button", { name: "형식 검사와 미리보기", exact: true }).click();
    await page.getByText("형식 검사 완료: 0행.", { exact: false }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "검토한 시트 반영", exact: true }).isDisabled(),
      true,
    );
    const csv =
      reviewSheetTemplate("grades") + "1,1,가상 수학,수학,4,5등급제,2,A,90,예,예,예,2\r\n";
    await page.getByLabel("자료 출처", { exact: true }).fill("브라우저 합성 검증");
    await page.getByLabel("자료 버전", { exact: true }).fill("v1");
    await page.getByLabel("CSV 내용", { exact: true }).fill(csv);
    await page.getByRole("button", { name: "형식 검사와 미리보기", exact: true }).click();
    await page.getByText("형식 검사 완료: 1행.", { exact: false }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "검토한 시트 반영", exact: true }).isDisabled(),
      true,
    );
    await page.getByLabel("자료·대상 학생·교체 범위와 교사 전용 공개 범위를 확인했습니다.").check();
    await page.getByRole("button", { name: "검토한 시트 반영", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "자료를 반영했습니다." }).waitFor();
    assert.equal((await f.store.get("review-data/" + s.student.id)).value.grades[0].core, true);
    await page.reload();
    await openReview(u, "서류양식학생");
    await page.getByText("가상 수학", { exact: true }).first().waitFor();
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "students never see mock review or original records and trigger no review requests",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("서류비공개학생");
    await f.write(f.admin, s, "analysis", { body: "교사 전용 모의 분석 원문" });
    const u = await ui(f, s.account),
      page = u.page;
    await page.getByRole("button", { name: /서류비공개학생/ }).click();
    await page.getByRole("heading", { name: "새 기록 작성", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "모의 서류평가", exact: true }).count(), 0);
    assert.equal(await page.getByRole("heading", { name: "학생부 자료", exact: true }).count(), 0);
    assert.equal(
      (await page.locator("body").innerText()).includes("교사 전용 모의 분석 원문"),
      false,
    );
    assert.equal(
      u.requests.some((r) => r.path === "/api/trace/review"),
      false,
    );
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

async function syntheticReview(f, s, extraSubjects = []) {
  const { ReviewService } = await import("../../lib/trace/review-service.ts"),
    { emptyReviewData } = await import("../../lib/trace/review-model.ts"),
    service = new ReviewService(f.store, f.secret);
  const data = {
    ...emptyReviewData(),
    sourceLabel: "합성 학생부",
    sourceVersion: "v1",
    courseBasis: "가상 대학 수학과 기준",
    grades: [
      {
        id: "math1",
        grade: 1,
        semester: 1,
        subject: "수학",
        subjectGroup: "수학",
        credits: 4,
        scale: "rank5",
        rank: 2,
        achievement: "A",
        rawScore: 90,
        major: true,
        recommended: true,
        core: true,
        sourcePage: "2",
      },
      {
        id: "lang1",
        grade: 1,
        semester: 1,
        subject: "국어",
        subjectGroup: "국어",
        credits: 2,
        scale: "rank5",
        rank: 4,
        achievement: "B",
        rawScore: 75,
        major: true,
        recommended: false,
        core: false,
        sourcePage: "3",
      },
      {
        id: "math2",
        grade: 1,
        semester: 2,
        subject: "수학",
        subjectGroup: "수학",
        credits: 4,
        scale: "rank5",
        rank: 1,
        achievement: "A",
        rawScore: 95,
        major: true,
        recommended: true,
        core: true,
        sourcePage: "4",
      },
    ],
    attendance: [
      {
        grade: 1,
        schoolDays: 190,
        illness: 1,
        unexcused: 0,
        other: 0,
        late: 0,
        early: 0,
        missed: 0,
        note: "합성 출결",
      },
    ],
    activities: [
      {
        id: "creative1",
        kind: "creative",
        grade: 1,
        semester: null,
        area: "자율활동",
        subject: "",
        subjectGroup: "",
        credits: null,
        text: "합성 자율활동 관찰 기록",
        sourcePage: "5",
      },
      {
        id: "creative2",
        kind: "creative",
        grade: 2,
        semester: null,
        area: "자율활동",
        subject: "",
        subjectGroup: "",
        credits: null,
        text: "합성 2학년 자율활동 기록",
        sourcePage: "6",
      },
      {
        id: "subject1",
        kind: "subject",
        grade: 1,
        semester: 1,
        area: "",
        subject: "수학",
        subjectGroup: "수학",
        credits: 4,
        text: "조건을 바꾼 실험의 결과를 비교했다.",
        sourcePage: "7",
      },
    ],
  };
  data.activities.push(...extraSubjects);
  await service.write(f.admin.id, crypto.randomUUID(), s.student.id, "saveData", {
    revision: 0,
    data,
  });
  const rows = [2023, 2024, 2025].map((year, i) => ({
    id: "bench" + year,
    population: "applicants",
    year,
    university: "가상 대학",
    department: "수학과",
    admission: "가상 전형",
    grade: 1,
    semester: 1,
    scope: "all",
    scale: "rank5",
    mean: 3 - i / 5,
    sampleSize: 30 + i,
    source: "합성 집계표",
    definition: "합성 지원자 학점가중 평균",
    courseBasis: "가상 대학 수학과 기준",
  }));
  await service.write(f.admin.id, crypto.randomUUID(), s.student.id, "saveBenchmarks", {
    revision: 0,
    rows,
  });
  return { service, data, rows };
}

test(
  "mock review drafts stay private, shared evaluations and discussion persist for assigned colleagues",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("공동평가학생"),
      a = await f.register("평가교사갑", "teacher"),
      b = await f.register("평가교사을", "teacher");
    await f.group([a, b], [s]);
    const { service } = await syntheticReview(f, s),
      u = await ui(f, a.account),
      page = u.page;
    await openReview(u, "공동평가학생");
    await page.getByText("평가·토론", { exact: true }).click();
    await page.getByLabel("종합 의견", { exact: true }).fill("갑 교사의 독립 관점");
    await page.getByLabel("확인할 질문", { exact: true }).fill("실험 조건 선정 이유");
    await page.getByRole("button", { name: "초안 저장", exact: true }).click();
    await page
      .getByRole("button", { name: "초안 저장", exact: true })
      .waitFor({ state: "visible" });
    await page.getByRole("status").filter({ hasText: "평가가 저장되었습니다." }).waitFor();
    assert.equal((await service.view(b.account, s.student.id)).evaluations.length, 0);
    assert.equal(
      (await service.view(a.account, s.student.id)).evaluations[0].summary,
      "갑 교사의 독립 관점",
    );
    await page.getByRole("button", { name: "평가 공유", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "평가가 저장되었습니다." }).waitFor();
    assert.equal((await service.view(b.account, s.student.id)).evaluations[0].status, "shared");
    const colleague = await ui(f, b.account);
    await openReview(colleague, "공동평가학생");
    await colleague.page.getByText("평가·토론", { exact: true }).click();
    await colleague.page.locator(".review-shared-list summary").first().click();
    await colleague.page.getByText("갑 교사의 독립 관점", { exact: true }).waitFor();
    await colleague.page.getByLabel("댓글 대상 평가", { exact: true }).selectOption({ index: 1 });
    await colleague.page
      .getByLabel("토론 의견", { exact: true })
      .fill("을 교사 관점: 조건 통제 근거를 함께 확인하겠습니다.");
    await colleague.page.getByRole("button", { name: "댓글 등록", exact: true }).click();
    await colleague.page
      .getByText("을 교사 관점: 조건 통제 근거를 함께 확인하겠습니다.", { exact: true })
      .waitFor();
    await colleague.page.reload();
    await openReview(colleague, "공동평가학생");
    await colleague.page.getByText("평가·토론", { exact: true }).click();
    await colleague.page
      .getByText("을 교사 관점: 조건 통제 근거를 함께 확인하겠습니다.", { exact: true })
      .waitFor();
    assert.deepEqual(u.errors, []);
    assert.deepEqual(colleague.errors, []);
    await page.close();
    await colleague.page.close();
  },
);

test(
  "mock review shows sourced semester charts and keeps activity evidence while regrouping",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("시각화학생"),
      t = await f.register("시각화교사", "teacher");
    await f.group([t], [s]);
    await syntheticReview(f, s);
    const u = await ui(f, t.account),
      page = u.page;
    await openReview(u, "시각화학생");
    const legacy = page
      .locator(".review-card")
      .filter({ has: page.getByRole("heading", { name: "학업 기초 · 6학기 추이", exact: true }) });
    await page.getByText("가상 대학 수학과 기준", { exact: false }).first().waitFor();
    await page.getByLabel("성적 체계", { exact: true }).selectOption("rank5");
    await legacy.locator('svg[role="img"]').first().waitFor();
    assert.equal(await legacy.locator('svg[role="img"]').count(), 1);
    assert.equal(await legacy.getByRole("cell", { name: "2.67", exact: true }).count(), 1);
    await page.getByLabel("비교 대학", { exact: true }).selectOption("가상 대학");
    await page.getByLabel("비교 학과", { exact: true }).selectOption("수학과");
    await page.getByLabel("비교 전형", { exact: true }).selectOption("가상 전형");
    assert.equal(await page.locator(".review-dataset-list article").count(), 3);
    for (const checkbox of await page.locator(".review-dataset-list input[type=checkbox]").all())
      await checkbox.check();
    assert.equal(await legacy.locator('svg[role="img"]').count(), 2);
    assert.equal(await legacy.locator('svg[role="img"]').nth(1).locator("circle").count(), 5);
    await page.getByLabel("교과 범위", { exact: true }).selectOption("core");
    assert.equal(await legacy.getByRole("cell", { name: "2.67", exact: true }).count(), 0);
    await page.getByLabel("교과 범위", { exact: true }).selectOption("all");
    assert.equal(
      await page.getByText("관리자 · 시트 양식과 자료 가져오기", { exact: true }).count(),
      0,
    );
    await page.screenshot({
      path: resolve(root, "work/review-overview-desktop.png"),
      fullPage: true,
    });
    await page.getByText("창체", { exact: true }).click();
    await page.getByText("합성 자율활동 관찰 기록", { exact: true }).waitFor();
    await page.getByText("합성 2학년 자율활동 기록", { exact: true }).waitFor();
    await page.getByLabel("창체 묶음 기준", { exact: true }).selectOption("area");
    assert.equal(await page.locator(".review-activity-group:visible").count(), 1);
    await page.getByText("세특", { exact: true }).click();
    await page.getByText("조건을 바꾼 실험의 결과를 비교했다.", { exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByText("종합현황", { exact: true }).click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({
      path: resolve(root, "work/review-overview-mobile.png"),
      fullPage: true,
    });
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "mock review sheet recheck is required when the underlying data changes",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("시트충돌학생"),
      { service, data } = await syntheticReview(f, s),
      u = await ui(f, f.admin),
      page = u.page;
    const { reviewSheetTemplate } = await import("../../lib/trace/review-sheets.ts");
    await openReview(u, "시트충돌학생");
    await page.getByText("관리자 · 시트 양식과 자료 가져오기", { exact: true }).click();
    const csv =
      reviewSheetTemplate("grades") + "1,1,가상 수학,수학,4,5등급제,2,A,90,예,예,예,2\r\n";
    await page.getByLabel("CSV 내용", { exact: true }).fill(csv);
    await page.getByRole("button", { name: "형식 검사와 미리보기", exact: true }).click();
    await page.getByLabel("자료·대상 학생·교체 범위와 교사 전용 공개 범위를 확인했습니다.").check();
    await service.write(f.admin.id, crypto.randomUUID(), s.student.id, "saveData", {
      revision: 1,
      data: { ...data, sourceVersion: "v2" },
    });
    await page.getByRole("button", { name: "평가 자료 새로 불러오기", exact: true }).click();
    await page
      .getByRole("alert")
      .filter({ hasText: "검사 이후 저장된 자료가 변경되었습니다." })
      .waitFor();
    assert.equal(
      await page.getByRole("button", { name: "검토한 시트 반영", exact: true }).isDisabled(),
      true,
    );
    assert.equal(
      await page.getByLabel("CSV 내용", { exact: true }).inputValue(),
      csv.replace(/\r\n/g, "\n"),
    );
    assert.equal(await page.getByLabel("자료 버전", { exact: true }).inputValue(), "v2");
    await page.getByRole("button", { name: "형식 검사와 미리보기", exact: true }).click();
    assert.equal(
      await page
        .getByLabel("자료·대상 학생·교체 범위와 교사 전용 공개 범위를 확인했습니다.")
        .isChecked(),
      false,
    );
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "mock review clears private unsaved input when another Google session replaces the viewer",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("세션교체학생"),
      a = await f.register("이전교사", "teacher"),
      b = await f.register("새교사", "teacher");
    await f.group([a, b], [s]);
    const { service } = await syntheticReview(f, s),
      u = await ui(f, a.account),
      page = u.page;
    await openReview(u, "세션교체학생");
    await page.getByRole("tab", { name: "평가·토론", exact: true }).click();
    await page.getByLabel("종합 의견", { exact: true }).fill("이전 교사의 미저장 비공개 의견");
    await page.route("**/api/trace/review?*", async (route) =>
      route.fulfill({ status: 200, json: await service.view(b.account, s.student.id) }),
    );
    await page.getByRole("button", { name: "평가 자료 새로 불러오기", exact: true }).click();
    await page.getByText("계정 또는 접근 권한이 바뀌어 이전 화면을 닫았습니다.").waitFor();
    assert.equal(await page.getByRole("tab", { name: "평가·토론" }).count(), 0);
    assert.equal(await page.getByLabel("종합 의견", { exact: true }).count(), 0);
    assert.equal(
      (await page.locator("body").innerText()).includes("이전 교사의 미저장 비공개 의견"),
      false,
    );
    await page.unroute("**/api/trace/review?*");
    await openReview(u, "세션교체학생");
    await page.getByRole("tab", { name: "평가·토론", exact: true }).click();
    await page.getByLabel("종합 의견", { exact: true }).waitFor();
    assert.equal(await page.getByLabel("종합 의견", { exact: true }).inputValue(), "");
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "mock review keeps draft content on a concurrent save and requires an explicit refresh",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("평가충돌학생"),
      t = await f.register("평가충돌교사", "teacher");
    await f.group([t], [s]);
    await syntheticReview(f, s);
    const u = await ui(f, t.account),
      page = u.page;
    await openReview(u, "평가충돌학생");
    await page.getByRole("tab", { name: "평가·토론", exact: true }).click();
    await page.getByLabel("종합 의견", { exact: true }).fill("보존할 평가 초안");
    await page.route("**/api/trace/review", (route) =>
      route.fulfill({ status: 409, json: { error: "동시 저장 충돌" } }),
    );
    await page.getByRole("button", { name: "초안 저장", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "동시 저장 충돌" }).waitFor();
    assert.equal(
      await page.getByLabel("종합 의견", { exact: true }).inputValue(),
      "보존할 평가 초안",
    );
    assert.equal(
      await page.getByRole("button", { name: "초안 저장", exact: true }).isDisabled(),
      true,
    );
    await page.unroute("**/api/trace/review");
    await page.getByRole("button", { name: "평가 자료 새로 불러오기", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "최신 자료를 불러왔습니다." }).waitFor();
    assert.equal(
      await page.getByLabel("종합 의견", { exact: true }).inputValue(),
      "보존할 평가 초안",
    );
    await page.getByRole("button", { name: "초안 저장", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "평가가 저장되었습니다." }).waitFor();
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "feedback mode shows teacher feedback and file features without a pilot banner and hides feedback from students",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상의견학생"),
      t = await f.register("가상의견교사", "teacher");
    await f.group([t], [s]);
    for (const actor of [t.account, f.admin, s.account]) {
      const u = await ui(f, actor, "/feedback-check"),
        p = u.page;
      try {
        await p.getByRole("button", { name: /가상의견학생/ }).click();
        await p.getByRole("heading", { name: "가상의견학생의 연구 공간", exact: true }).waitFor();
        await p.getByRole("heading", { name: "대입 자료실", exact: true }).waitFor();
        assert.equal(await p.getByRole("region", { name: "교사 시험판 안내" }).count(), 0);
        assert.equal(await p.getByText("시험판 사용 의견 보내기", { exact: true }).count(), 0);
        if (actor.role === "student") {
          assert.equal(await p.getByText("테스터 의견 보내기", { exact: true }).count(), 0);
        } else {
          await p.getByText("테스터 의견 보내기", { exact: true }).click();
          await p.getByRole("button", { name: "사용 의견 저장", exact: true }).waitFor();
          await p.getByRole("button", { name: "학생부 PDF", exact: true }).click();
          await p.getByRole("heading", { name: "학생부 PDF", exact: true }).waitFor();
          if (actor.role === "admin") {
            await p.getByRole("form", { name: "학생부 PDF 등록", exact: true }).waitFor();
            await p.getByRole("combobox", { name: "화면 검토" }).selectOption("student");
            await p
              .getByText("선택한 역할에 허용된 내용만 확인하는 읽기 전용 화면입니다.", {
                exact: true,
              })
              .waitFor();
            assert.equal(await p.getByText("테스터 의견 보내기", { exact: true }).count(), 0);
          }
        }
        assert.deepEqual(u.errors, []);
      } finally {
        await p.close();
      }
    }
  },
);

test(
  "student feedback saves privately, remains visible to teachers and is hidden in admin student preview",
  { timeout: 60000 },
  async () => {
    const previous = { ...globalThis.__portalTestEnv };
    const saved = process.env.TRACE_PILOT_MODE;
    delete process.env.TRACE_PILOT_MODE;
    globalThis.__portalTestEnv.TRACE_PILOT_MODE = "";
    globalThis.__portalTestEnv.TRACE_FEEDBACK_MODE = "open";
    try {
      const f = await fixture(),
        s = await f.register("가상학생의견"),
        t = await f.register("가상교사의견", "teacher");
      await f.group([t], [s]);
      for (const actor of [s.account, t.account, f.admin]) {
        const u = await ui(f, actor, "/student-feedback-check"),
          p = u.page;
        try {
          await p.getByText("테스터 의견 보내기", { exact: true }).click();
          await p.getByRole("button", { name: "사용 의견 저장", exact: true }).waitFor();
          if (actor.role === "student") {
            await p.getByText("이 의견은 관리자만 봅니다.", { exact: false }).waitFor();
            assert.deepEqual(
              await p
                .getByRole("combobox", { name: /^해본 작업/ })
                .locator("option")
                .evaluateAll((options) => options.map((option) => option.value)),
              ["overview", "activity"],
            );
            await p.getByRole("combobox", { name: /^해본 작업/ }).selectOption("activity");
            await p
              .getByLabel("어려웠거나 도움이 된 부분", { exact: true })
              .fill("가상 학생 의견: 활동 기록이 편리했습니다.");
            await p.getByRole("button", { name: "사용 의견 저장", exact: true }).click();
            await p
              .getByText("의견을 저장했습니다. 관리자만 확인할 수 있습니다.", { exact: true })
              .waitFor();
            const row = await f.store.get("pilot-feedback");
            assert.equal(row.value.length, 1);
            assert.equal(row.value[0].authorId, s.account.id);
            assert.equal(row.value[0].task, "activity");
          }
          if (actor.role !== "admin") {
            assert.equal(
              await p
                .getByRole("button", { name: "관리자: 수집한 의견 보기", exact: true })
                .count(),
              0,
            );
          } else {
            await p.getByRole("button", { name: "관리자: 수집한 의견 보기", exact: true }).click();
            await p
              .getByText("가상 학생 의견: 활동 기록이 편리했습니다.", { exact: true })
              .waitFor();
            await p.getByRole("button", { name: /가상학생의견/ }).click();
            await p.getByRole("combobox", { name: "화면 검토" }).selectOption("student");
            await p
              .getByText("선택한 역할에 허용된 내용만 확인하는 읽기 전용 화면입니다.", {
                exact: true,
              })
              .waitFor();
            assert.equal(await p.getByText("테스터 의견 보내기", { exact: true }).count(), 0);
          }
          assert.deepEqual(u.errors, []);
        } finally {
          await p.close();
        }
      }
    } finally {
      for (const key of Object.keys(globalThis.__portalTestEnv))
        delete globalThis.__portalTestEnv[key];
      Object.assign(globalThis.__portalTestEnv, previous);
      if (saved === undefined) delete process.env.TRACE_PILOT_MODE;
      else process.env.TRACE_PILOT_MODE = saved;
    }
  },
);

test(
  "teacher pilot shows its scope, hides PDF actions and persists private tester feedback",
  { timeout: 60000 },
  async () => {
    const prior = globalThis.__portalTestEnv.TRACE_PILOT_MODE;
    globalThis.__portalTestEnv.TRACE_PILOT_MODE = "teacher-review";
    try {
      const f = await fixture(),
        s = await f.register("가상체험학생"),
        t = await f.register("가상체험교사", "teacher");
      await f.group([t], [s]);
      const u = await ui(f, t.account, "/pilot-check"),
        p = u.page;
      await p.getByRole("heading", { name: "교사 시험판 · 0.1", exact: true }).waitFor();
      await p.getByRole("button", { name: /가상체험학생/ }).click();
      await p.getByRole("button", { name: "모의 서류평가", exact: true }).click();
      await p.getByRole("tab", { name: "종합현황", exact: true }).waitFor();
      assert.equal(await p.getByText("학생부 원문 파일", { exact: true }).count(), 0);
      assert.equal(await p.locator("input[type=file]").count(), 0);
      await p.getByText("시험판 사용 의견 보내기", { exact: true }).click();
      await p
        .getByLabel("어려웠거나 도움이 된 부분", { exact: true })
        .fill("가상 체험: 교과군 필터가 도움이 되었습니다.");
      await p.getByRole("button", { name: "사용 의견 저장", exact: true }).click();
      await p
        .getByText("의견을 저장했습니다. 관리자만 확인할 수 있습니다.", { exact: true })
        .waitFor();
      assert.equal(
        await p.getByRole("button", { name: "관리자: 수집한 의견 보기", exact: true }).count(),
        0,
      );
      assert.deepEqual(u.errors, []);
      await p.close();
      const a = await ui(f, f.admin, "/pilot-check");
      await a.page.getByText("시험판 사용 의견 보내기", { exact: true }).click();
      await a.page.getByRole("button", { name: "관리자: 수집한 의견 보기", exact: true }).click();
      await a.page
        .getByText("가상 체험: 교과군 필터가 도움이 되었습니다.", { exact: true })
        .waitFor();
      assert.deepEqual(a.errors, []);
      await a.page.close();
      const student = await ui(f, s.account, "/pilot-check");
      await student.page.getByRole("button", { name: /가상체험학생/ }).click();
      assert.equal(
        await student.page.getByText("시험판 사용 의견 보내기", { exact: true }).count(),
        0,
      );
      assert.equal(
        await student.page.getByRole("button", { name: "모의 서류평가", exact: true }).count(),
        0,
      );
      await student.page.close();
    } finally {
      if (prior === undefined) delete globalThis.__portalTestEnv.TRACE_PILOT_MODE;
      else globalThis.__portalTestEnv.TRACE_PILOT_MODE = prior;
    }
  },
);

test(
  "evidence drawer opens the exact historical source, supports Escape and rejects mismatched identities",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("過去근거학생"),
      t = await f.register("근거교사", "teacher");
    await f.group([t], [s]);
    const { service, data } = await syntheticReview(f, s),
      id = crypto.randomUUID();
    await service.write(t.account.id, id, s.student.id, "saveEvaluation", {
      revision: 0,
      evaluation: {
        status: "shared",
        dataRevision: 1,
        ratings: [
          {
            criterionId: "inquiry",
            score: 4,
            reason: "이전 실험 방법 비교",
            evidenceIds: ["subject1"],
          },
        ],
        summary: "이전 판본 평가",
        questions: "",
        nextSteps: "",
      },
    });
    const next = structuredClone(data);
    next.sourceVersion = "v2";
    next.activities.find((r) => r.id === "subject1").text =
      "새 판본에서는 결과 대신 실험 한계를 기록했다.";
    await service.write(f.admin.id, crypto.randomUUID(), s.student.id, "saveData", {
      revision: 1,
      data: next,
    });
    const u = await ui(f, t.account),
      page = u.page;
    await openReview(u, "過去근거학생");
    await page.getByRole("tab", { name: "평가·토론", exact: true }).click();
    await page.locator(".review-shared-list summary").click();
    const source = page
      .locator(".review-shared-list")
      .getByRole("button", { name: /이전 자료 v1.*근거 열기/ });
    await source.click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByText(data.activities.find((r) => r.id === "subject1").text, { exact: true })
      .waitFor();
    assert.equal(
      (await dialog.innerText()).includes(next.activities.find((r) => r.id === "subject1").text),
      false,
    );
    await page.keyboard.press("Escape");
    assert.equal(await dialog.count(), 0);
    assert.equal(await source.evaluate((e) => document.activeElement === e), true);
    await page.getByRole("tab", { name: "세특", exact: true }).click();
    await page
      .locator(".review-activity:visible")
      .getByRole("button", { name: /근거 열기/ })
      .click();
    await page
      .getByRole("dialog")
      .getByText(next.activities.find((r) => r.id === "subject1").text, { exact: true })
      .waitFor();
    await page.keyboard.press("Escape");
    await page.route("**/api/trace/review/evidence?**", (route) =>
      route.fulfill({
        status: 200,
        json: {
          studentId: "other-student",
          viewerId: t.account.id,
          evidenceId: "subject1",
          dataRevision: 2,
          currentRevision: 2,
          kind: "activity",
          row: { text: "다른 학생 본문" },
        },
      }),
    );
    await page
      .locator(".review-activity:visible")
      .getByRole("button", { name: /근거 열기/ })
      .click();
    await page.getByRole("dialog").getByRole("alert").waitFor();
    assert.equal((await page.getByRole("dialog").innerText()).includes("다른 학생 본문"), false);
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "record map authors link evidence, share perspectives, discuss and reuse one source across visual views",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("지도검토학생"),
      a = await f.register("지도교사갑", "teacher"),
      b = await f.register("지도교사을", "teacher");
    await f.group([a, b], [s]);
    await syntheticReview(f, s);
    const { RecordMapService } = await import("../../lib/trace/record-map-service.ts"),
      maps = new RecordMapService(f.store, f.secret);
    const u = await ui(f, a.account),
      page = u.page;
    await openReview(u, "지도검토학생");
    await page.getByRole("tab", { name: "기록 지도", exact: true }).click();
    await page.getByLabel("지도 제목", { exact: true }).fill("실험 방법의 변화");
    async function addNode(label, reason, type, grade, semester, stage, evidence) {
      await page.getByRole("button", { name: "항목 추가", exact: true }).click();
      await page.getByLabel("항목 이름", { exact: true }).fill(label);
      await page.getByLabel("종류", { exact: true }).selectOption(type);
      await page.getByLabel("해석 · 관찰 이유", { exact: true }).fill(reason);
      await page.getByLabel("학년", { exact: true }).selectOption(grade);
      if (semester) await page.getByLabel("학기", { exact: true }).selectOption(semester);
      await page.getByLabel("탐구 장면 단계", { exact: true }).selectOption(stage);
      await page.getByLabel("교사 검토 상태", { exact: true }).selectOption("confirmed");
      const picker = page.locator(".map-evidence-picker");
      if ((await picker.getAttribute("open")) === null) await picker.locator("summary").click();
      await picker.getByRole("checkbox", { name: new RegExp("^" + evidence + " ") }).check();
    }
    await addNode(
      "조건 비교 실험",
      "기록에 실험 조건 비교가 나타남",
      "activity",
      "1",
      "1",
      "explore",
      "subject1",
    );
    await addNode(
      "후속 질문 검토",
      "다른 활동에서 질문을 구체화한 것으로 해석함",
      "question",
      "2",
      "",
      "next",
      "creative2",
    );
    await page.locator(".map-graph-node").first().click();
    await page.getByRole("button", { name: "연결 추가", exact: true }).click();
    await page.getByLabel("연결 관계", { exact: true }).selectOption("follows");
    await page
      .getByLabel("연결 이유", { exact: true })
      .fill("두 활동의 방법을 비교해 상담할 질문으로 연결");
    await page.getByRole("button", { name: "비공개 초안 저장", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "기록 지도를 저장했습니다." }).waitFor();
    assert.equal((await maps.view(b.account, s.student.id)).layers.length, 0);
    await page.getByRole("button", { name: "담당 교사와 지도 공유", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "기록 지도를 저장했습니다." }).waitFor();
    const saved = (await maps.view(a.account, s.student.id)).layers[0];
    assert.equal(saved.nodes.length, 2);
    assert.equal(saved.edges.length, 1);
    assert.equal(saved.status, "shared");
    await page.getByRole("button", { name: "근거 위키", exact: true }).click();
    const wiki = page.getByRole("region", { name: "기록 근거 위키" });
    await wiki.getByRole("button", { name: "위키 항목 조건 비교 실험", exact: true }).click();
    assert.match(await wiki.innerText(), /기록에 실험 조건 비교가 나타남/);
    await wiki
      .getByRole("region", { name: "선택 항목 주변 연결" })
      .getByRole("button", { name: /탐구 질문: 후속 질문 검토/ })
      .focus();
    await page.keyboard.press("Enter");
    assert.match(await wiki.innerText(), /다른 활동에서 질문을 구체화한 것으로 해석함/);
    await wiki.getByRole("button", { name: "위키 항목 조건 비교 실험", exact: true }).click();

    assert.match(await wiki.innerText(), /나가는 연결/);
    const neighborhood = wiki.getByRole("region", { name: "선택 항목 주변 연결" });
    await neighborhood.waitFor();
    assert.equal(await neighborhood.locator(".map-graph-node").count(), 2);
    assert.equal(await neighborhood.locator(".map-graph-edge").count(), 1);
    assert.equal(await neighborhood.locator(".map-graph-edge").getAttribute("role"), "img");
    assert.equal(await neighborhood.locator(".map-graph-edge").getAttribute("tabindex"), null);
    await neighborhood.locator(".map-graph-edge").click();
    assert.match(await wiki.innerText(), /기록에 실험 조건 비교가 나타남/);
    assert.equal(
      await wiki
        .getByRole("heading", { name: "나가는 연결", exact: true })
        .locator("..")
        .getByRole("button", { name: "연결 항목 후속 질문 검토", exact: true })
        .count(),
      1,
    );
    assert.equal(
      await wiki
        .getByRole("heading", { name: "들어오는 연결", exact: true })
        .locator("..")
        .getByRole("button", { name: /^연결 항목 / })
        .count(),
      0,
    );
    await wiki
      .locator(".map-source-buttons")
      .first()
      .getByRole("button", { name: /근거 subject1 / })
      .click();
    await page
      .getByRole("dialog")
      .getByText("조건을 바꾼 실험의 결과를 비교했다.", { exact: true })
      .waitFor();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await wiki.screenshot({ path: resolve(root, "work/p3-evidence-wiki-mobile.png") });
    await page.setViewportSize({ width: 1360, height: 1100 });

    await wiki.getByRole("button", { name: "연결 항목 후속 질문 검토", exact: true }).click();
    assert.match(await wiki.innerText(), /다른 활동에서 질문을 구체화한 것으로 해석함/);
    assert.match(await wiki.innerText(), /들어오는 연결/);
    assert.equal(
      await wiki
        .getByRole("heading", { name: "들어오는 연결", exact: true })
        .locator("..")
        .getByRole("button", { name: "연결 항목 조건 비교 실험", exact: true })
        .count(),
      1,
    );
    assert.equal(
      await wiki
        .getByRole("heading", { name: "나가는 연결", exact: true })
        .locator("..")
        .getByRole("button", { name: /^연결 항목 / })
        .count(),
      0,
    );
    await wiki.getByRole("button", { name: "연결 항목 조건 비교 실험", exact: true }).click();
    const filterWrites = [];
    const collectFilterWrite = (request) => {
      if (request.method() === "POST") filterWrites.push(request.url());
    };
    page.on("request", collectFilterWrite);
    await page.getByLabel("지도 검토 상태 필터", { exact: true }).selectOption("unreviewed");
    assert.equal(await neighborhood.count(), 0);
    assert.equal(await wiki.getByRole("button", { name: /^위키 항목 / }).count(), 0);
    assert.equal(
      await page.locator(".map-detail").getByLabel("항목 이름", { exact: true }).count(),
      0,
    );
    await page.getByLabel("지도 검토 상태 필터", { exact: true }).selectOption("confirmed");
    assert.equal(await wiki.getByRole("button", { name: /^위키 항목 / }).count(), 2);
    await page.getByLabel("지도 근거 연결 필터", { exact: true }).selectOption("missing");
    assert.equal(await wiki.getByRole("button", { name: /^위키 항목 / }).count(), 0);
    await page.getByLabel("지도 근거 연결 필터", { exact: true }).selectOption("linked");
    assert.equal(await wiki.getByRole("button", { name: /^위키 항목 / }).count(), 2);
    await page.getByLabel("지도 검토 상태 필터", { exact: true }).selectOption("");
    await page.getByLabel("지도 근거 연결 필터", { exact: true }).selectOption("");
    assert.deepEqual(filterWrites, []);
    page.off("request", collectFilterWrite);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page
      .locator(".map-toolbar")
      .filter({ has: page.getByLabel("지도 검토 상태 필터", { exact: true }) })
      .screenshot({ path: resolve(root, "work/p6-filters-mobile.png") });
    await page.setViewportSize({ width: 1360, height: 1100 });

    await wiki.getByRole("button", { name: "위키 항목 조건 비교 실험", exact: true }).click();

    await page.getByLabel("지도 학년 필터", { exact: true }).selectOption("1");
    assert.equal(await neighborhood.locator(".map-graph-node").count(), 1);
    assert.equal(await neighborhood.locator(".map-graph-edge").count(), 0);
    await page.getByLabel("지도 학년 필터", { exact: true }).selectOption("2");
    assert.equal(await neighborhood.count(), 0);
    assert.doesNotMatch(await wiki.innerText(), /기록에 실험 조건 비교가 나타남/);
    await page.getByLabel("지도 학년 필터", { exact: true }).selectOption("");
    await page.getByRole("button", { name: "연결 지도", exact: true }).click();
    await page.getByLabel("지도 학년 필터", { exact: true }).selectOption("1");
    assert.equal(await page.locator(".map-graph-node").count(), 1);
    await page.getByLabel("지도 학년 필터", { exact: true }).selectOption("");
    await page
      .locator(".map-detail")
      .getByRole("button", { name: /근거 subject1 / })
      .click();
    await page
      .getByRole("dialog")
      .getByText("조건을 바꾼 실험의 결과를 비교했다.", { exact: true })
      .waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "성장 흐름", exact: true }).click();
    assert.equal(await page.locator(".map-timeline-year").count(), 4);
    await page.getByRole("button", { name: "탐구 장면", exact: true }).click();
    assert.equal(await page.locator(".map-stage").count(), 7);
    assert.ok((await page.getByText("기록 없음", { exact: true }).count()) > 0);
    await page.getByRole("button", { name: "연결 지도", exact: true }).click();
    await page.getByRole("button", { name: "목록으로 보기", exact: true }).click();
    assert.equal(await page.locator(".map-node-card").count(), 2);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: resolve(root, "work/record-map-mobile.png"), fullPage: true });
    await page.setViewportSize({ width: 1360, height: 1100 });
    await page.getByRole("button", { name: "그림으로 보기", exact: true }).click();
    await page
      .locator(".record-map")
      .screenshot({ path: resolve(root, "work/record-map-desktop.png") });
    const colleague = await ui(f, b.account),
      other = colleague.page;
    await openReview(colleague, "지도검토학생");
    await other.getByRole("tab", { name: "기록 지도", exact: true }).click();
    await other.getByLabel("교사별 기록 지도", { exact: true }).selectOption(saved.id);
    assert.equal(
      await other.getByRole("button", { name: "항목 추가", exact: true }).isDisabled(),
      true,
    );
    await other
      .getByLabel("기록 지도 토론 의견", { exact: true })
      .fill("질문을 심화한 근거는 더 확인해 보겠습니다.");
    await other.getByRole("button", { name: "지도 의견 등록", exact: true }).click();
    await other.getByText("질문을 심화한 근거는 더 확인해 보겠습니다.", { exact: true }).waitFor();
    const board = await maps.view(b.account, s.student.id);
    await maps.write(b.account.id, crypto.randomUUID(), s.student.id, "saveLayer", {
      revision: board.revision,
      layer: {
        title: "과정 점검 관점",
        dataRevision: 1,
        status: "shared",
        nodes: [
          { ...saved.nodes[0], note: "과정 설명보다 통제 변인 근거를 더 살펴볼 필요가 있음" },
        ],
        edges: [],
      },
    });
    await other.getByRole("button", { name: "지도 새로 불러오기", exact: true }).click();
    await other.getByRole("status").filter({ hasText: "최신 저장본을 확인했습니다." }).waitFor();
    const views = (await maps.view(b.account, s.student.id)).layers;
    await other.getByLabel("비교할 지도 1", { exact: true }).selectOption(views[0].id);
    await other.getByLabel("비교할 지도 2", { exact: true }).selectOption(views[1].id);
    assert.equal(await other.locator(".map-compare-column").count(), 2);
    const perspectives = other.getByRole("region", { name: "같은 근거의 교사 관점 비교" });
    await perspectives.waitFor();
    assert.match(
      await perspectives.innerText(),
      /과정 설명보다 통제 변인 근거를 더 살펴볼 필요가 있음/,
    );
    assert.match(await perspectives.innerText(), /기록에 실험 조건 비교가 나타남/);
    assert.equal(
      await perspectives.getByRole("button", { name: "근거 subject1 v1", exact: true }).count(),
      1,
    );

    await other
      .locator(".map-compare-column")
      .getByText("과정 설명보다 통제 변인 근거를 더 살펴볼 필요가 있음", { exact: true })
      .waitFor();
    await other.getByLabel("지도 검토 상태 필터", { exact: true }).selectOption("unreviewed");
    assert.match(
      await perspectives.innerText(),
      /과정 설명보다 통제 변인 근거를 더 살펴볼 필요가 있음/,
    );
    assert.match(await perspectives.innerText(), /기록에 실험 조건 비교가 나타남/);
    await perspectives.getByRole("button", { name: "근거 subject1 v1", exact: true }).click();
    await other
      .getByRole("dialog")
      .getByText("조건을 바꾼 실험의 결과를 비교했다.", { exact: true })
      .waitFor();
    await other.keyboard.press("Escape");
    await other.setViewportSize({ width: 390, height: 844 });
    assert.ok(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await perspectives.screenshot({ path: resolve(root, "work/p5-perspectives-mobile.png") });
    await other.setViewportSize({ width: 1360, height: 1100 });
    await other.getByLabel("비교할 지도 2", { exact: true }).selectOption("");
    assert.doesNotMatch(
      await perspectives.innerText(),
      /과정 설명보다 통제 변인 근거를 더 살펴볼 필요가 있음/,
    );
    assert.match(await perspectives.innerText(), /지도 두 개를 선택/);
    await page.reload();
    await openReview(u, "지도검토학생");
    await page.getByRole("tab", { name: "기록 지도", exact: true }).click();
    await page.getByLabel("지도 제목", { exact: true }).waitFor();
    assert.equal(
      await page.getByLabel("지도 제목", { exact: true }).inputValue(),
      "실험 방법의 변화",
    );
    assert.deepEqual(u.errors, []);
    assert.deepEqual(colleague.errors, []);
    await page.close();
    await other.close();
  },
);

test(
  "record map conflict retains draft and late account mismatch removes private interpretations",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("지도충돌학생"),
      t = await f.register("지도충돌교사", "teacher");
    await f.group([t], [s]);
    await syntheticReview(f, s);
    const u = await ui(f, t.account),
      page = u.page;
    await openReview(u, "지도충돌학생");
    await page.getByRole("tab", { name: "기록 지도", exact: true }).click();
    await page.getByLabel("지도 제목", { exact: true }).fill("보존할 비공개 지도");
    let failed = true;
    await page.route("**/api/trace/record-map", async (route) => {
      if (route.request().method() === "POST" && failed) {
        failed = false;
        return route.fulfill({ status: 409, json: { error: "다른 교사 저장과 충돌" } });
      }
      return route.fallback();
    });
    await page.getByRole("button", { name: "비공개 초안 저장", exact: true }).click();
    await page.locator(".record-map").getByRole("alert").waitFor();
    assert.equal(
      await page.getByLabel("지도 제목", { exact: true }).inputValue(),
      "보존할 비공개 지도",
    );
    await page.getByRole("tab", { name: "세특", exact: true }).click();
    await page.getByRole("tab", { name: "기록 지도", exact: true }).click();
    assert.equal(
      await page.getByLabel("지도 제목", { exact: true }).inputValue(),
      "보존할 비공개 지도",
    );
    await page.getByRole("button", { name: "지도 새로 불러오기", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "최신 저장본을 확인했습니다." }).waitFor();
    await page.getByRole("button", { name: "비공개 초안 저장", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "기록 지도를 저장했습니다." }).waitFor();
    await page.route("**/api/trace/record-map?**", (route) =>
      route.fulfill({
        status: 200,
        json: {
          student: { id: s.student.id },
          viewer: { id: "other-account", role: "teacher" },
          layers: [],
        },
      }),
    );
    await page.getByRole("button", { name: "지도 새로 불러오기", exact: true }).click();
    await page.getByText("계정 또는 접근 권한이 바뀌어 이전 화면을 닫았습니다.").waitFor();
    assert.equal(await page.locator(".record-map").count(), 0);
    assert.equal(await page.getByLabel("지도 제목", { exact: true }).count(), 0);
    assert.doesNotMatch(await page.locator("body").textContent(), /보존할 비공개 지도/);
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "unified entry removes school credentials and role choice while keeping issued passwords and student checks",
  { timeout: 60000 },
  async () => {
    const page = await browser.newPage({ viewport: { width: 1360, height: 1000 } }),
      errors = [],
      posts = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/trace/**", async (route) => {
      if (route.request().method() === "POST") {
        posts.push(route.request().postDataJSON());
        return route.fulfill({ status: 403, json: { error: "합성 시험의 잘못된 발급정보" } });
      }
      return route.fulfill({ status: 401, json: { error: "로그인이 필요합니다." } });
    });
    await page.goto(baseURL + "/school");
    await page.getByRole("heading", { name: "등록된 계정으로 접속", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "교사", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "학생", exact: true }).count(), 0);
    assert.equal(await page.locator("input[name=schoolId],input[name=schoolKey]").count(), 0);
    assert.equal(
      await page.getByRole("button", { name: "로그인", exact: true }).isDisabled(),
      true,
    );
    assert.equal(
      await page
        .getByRole("link", { name: "1. Google 계정 확인", exact: true })
        .getAttribute("href"),
      "/api/trace/auth/start?role=auto",
    );
    await page.screenshot({
      path: resolve(root, "work/unified-login-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: resolve(root, "work/unified-login-mobile.png"), fullPage: true });
    await page.goto(baseURL + "/school?verify=teacher");
    const key = page.getByLabel("인증키", { exact: true });
    await key.fill("synthetic-password-only");
    await page.getByRole("button", { name: "로그인", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "잘못된 발급정보" }).waitFor();
    assert.equal(await key.inputValue(), "synthetic-password-only");
    assert.deepEqual(posts[0], { key: "synthetic-password-only" });
    await page.goto(baseURL + "/school?verify=student");
    await page.getByLabel("이름", { exact: true }).fill("가상 학생");
    await page.getByLabel("학번", { exact: true }).fill("10101");
    await page.getByLabel("생년월일", { exact: true }).fill("2010-01-02");
    await page.getByLabel("인증키", { exact: true }).fill("synthetic-student-key");
    await page.getByRole("button", { name: "로그인", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "잘못된 발급정보" }).waitFor();
    assert.deepEqual(posts[1], {
      name: "가상 학생",
      number: "10101",
      birthDate: "2010-01-02",
      key: "synthetic-student-key",
    });
    assert.equal(await page.getByText("관리자 설정 · 계정 인계", { exact: true }).count(), 0);
    await page.goto(baseURL + "/school?verify=teacher");
    await page.getByText("관리자 설정 · 계정 인계", { exact: true }).click();
    await page.getByRole("button", { name: "관리자 최초 설정", exact: true }).click();
    assert.equal(await page.locator("input[name=schoolId],input[name=schoolKey]").count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
  },
);

test(
  "with student ID login enabled the entry shows both methods without a role choice and posts only loginId and key",
  { timeout: 60000 },
  async () => {
    const f = await fixture();
    const s = await seedIdStudent(f, { number: "10101", name: "가상아이디학생", key: "q8?vend!w" });
    const page = await browser.newPage({ viewport: { width: 1360, height: 1000 } }),
      errors = [],
      posts = [];
    let loggedIn = false;
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/trace/**", async (route) => {
      const request = route.request(),
        u = new URL(request.url());
      if (u.pathname === "/api/trace/auth/student-login") {
        posts.push(request.postDataJSON());
        if (posts.length === 1)
          return route.fulfill({
            status: 403,
            json: {
              error:
                "아이디 또는 인증키가 맞지 않거나 잠시 로그인이 제한되었습니다. 15분 뒤 다시 시도하고, 계속 안 되면 담임 선생님께 문의하세요. 문의 코드: 00000000-0000-4000-8000-000000000000",
              code: "LOGIN_REJECTED",
              diagnosticId: "00000000-0000-4000-8000-000000000000",
            },
          });
        loggedIn = true;
        return route.fulfill({ status: 200, json: { ok: true } });
      }
      if (u.pathname === "/api/trace/school" && loggedIn)
        return route.fulfill({ status: 200, json: await f.service.view(s.account) });
      return route.fulfill({ status: 401, json: { error: "로그인이 필요합니다." } });
    });
    await page.goto(baseURL + "/student-login-check");
    const student = page.locator("section", {
      has: page.getByRole("heading", { name: "학생 아이디 로그인", exact: true }),
    });
    const staff = page.locator("section", {
      has: page.getByRole("heading", { name: "교직원 로그인(Google)", exact: true }),
    });
    await student.waitFor();
    await staff.waitFor();
    assert.equal(await page.getByRole("button", { name: "교사", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "학생", exact: true }).count(), 0);
    assert.equal(
      await staff
        .getByRole("link", { name: "1. Google 계정 확인", exact: true })
        .getAttribute("href"),
      "/api/trace/auth/start?role=auto",
    );
    const id = student.getByLabel("학생 아이디", { exact: true }),
      key = student.getByLabel("인증키", { exact: true });
    assert.equal(await id.getAttribute("inputmode"), "numeric");
    assert.equal(await key.getAttribute("type"), "password");
    assert.equal(await key.getAttribute("autocapitalize"), "none");
    assert.equal(await key.getAttribute("spellcheck"), "false");
    // 입력값만으로 계산한 학적 미리보기(존재 여부와 무관).
    await id.fill("2026 10101");
    await student.getByText("2026학년도 1학년 1반 1번", { exact: true }).waitFor();
    await id.fill("2026-40101");
    assert.equal(await student.getByText(/\d{4}학년도 \d학년 \d+반 \d+번/).count(), 0);
    // 키 보기 전환
    await key.fill("q8?vend!w");
    await student.getByRole("button", { name: "키 보기", exact: true }).click();
    assert.equal(await key.getAttribute("type"), "text");
    await student.getByRole("button", { name: "키 숨기기", exact: true }).click();
    assert.equal(await key.getAttribute("type"), "password");
    // 390px에서도 가로로 넘치지 않는다.
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.setViewportSize({ width: 1360, height: 1000 });
    // 실패: 공통 문구, 아이디 보존, 키 비움
    await id.fill("202610101");
    await key.fill("wrong-key!2");
    await student.getByRole("button", { name: "학생 로그인", exact: true }).click();
    await student.getByRole("alert").filter({ hasText: "담임 선생님께 문의하세요" }).waitFor();
    assert.equal(await id.inputValue(), "202610101");
    assert.equal(await key.inputValue(), "");
    assert.deepEqual(posts[0], { loginId: "202610101", key: "wrong-key!2" });
    // 성공: 본문은 아이디와 키뿐이고, 학생 화면으로 넘어간다.
    await key.fill("Q8?VEND!W");
    await student.getByRole("button", { name: "학생 로그인", exact: true }).click();
    await student.waitFor({ state: "detached" });
    assert.deepEqual(posts[1], { loginId: "202610101", key: "Q8?VEND!W" });
    assert.deepEqual(errors, []);
    await page.close();
  },
);

test(
  "with the student ID login flag off the entry keeps only the Google method",
  { timeout: 60000 },
  async () => {
    const page = await browser.newPage({ viewport: { width: 1360, height: 1000 } }),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/trace/**", (route) =>
      route.fulfill({ status: 401, json: { error: "로그인이 필요합니다." } }),
    );
    await page.goto(baseURL + "/school");
    await page.getByRole("heading", { name: "등록된 계정으로 접속", exact: true }).waitFor();
    assert.equal(
      await page.getByRole("heading", { name: "학생 아이디 로그인", exact: true }).count(),
      0,
    );
    assert.equal(await page.getByLabel("학생 아이디", { exact: true }).count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
  },
);

test(
  "five-digit student registration derives placement, clears stale fields and resets after saving",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      u = await ui(f, f.admin),
      page = u.page,
      posts = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/trace/school" && request.method() === "POST")
        posts.push(request.postDataJSON());
    });
    const section = page
        .locator("section.trace-card")
        .filter({ has: page.getByRole("heading", { name: "계정 등록과 발급", exact: true }) }),
      form = section.locator("form").first();
    await form.getByLabel("학번", { exact: true }).fill("10101");
    assert.equal(await form.getByLabel("학년", { exact: true }).inputValue(), "1");
    assert.equal(await form.getByLabel("학급", { exact: true }).inputValue(), "1반");
    assert.equal(await form.getByLabel("번호", { exact: true }).inputValue(), "1번");
    assert.equal(await form.getByLabel("학년", { exact: true }).getAttribute("readonly"), "");
    assert.equal(await form.getByLabel("학급", { exact: true }).getAttribute("readonly"), "");
    await form.getByLabel("학번", { exact: true }).fill("11030");
    assert.equal(await form.getByLabel("학급", { exact: true }).inputValue(), "10반");
    assert.equal(await form.getByLabel("번호", { exact: true }).inputValue(), "30번");
    await form.getByLabel("학번", { exact: true }).fill("1103");
    for (const label of ["학년", "학급", "번호"])
      assert.equal(await form.getByLabel(label, { exact: true }).inputValue(), "");
    assert.equal(
      await form.getByRole("button", { name: "등록하고 개인 키 발급", exact: true }).isDisabled(),
      true,
    );
    await form.getByLabel("학번", { exact: true }).fill("10000");
    await form.getByRole("alert").filter({ hasText: "학급과 번호는 각각 01~99" }).waitFor();
    assert.equal(
      await form.getByRole("button", { name: "등록하고 개인 키 발급", exact: true }).isDisabled(),
      true,
    );
    assert.equal(posts.length, 0);
    await form.getByLabel("학번", { exact: true }).fill("11030");
    await form
      .getByLabel("사전 등록할 Google 이메일", { exact: true })
      .fill("placement-browser@example.test");
    await form.getByLabel("이름", { exact: true }).fill("학번자동학생");
    await form.getByLabel("생년월일", { exact: true }).fill("2010-01-02");
    u.failNextSave();
    await form.getByRole("button", { name: "등록하고 개인 키 발급", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "동시 저장 충돌" }).waitFor();
    assert.equal(await form.getByLabel("학번", { exact: true }).inputValue(), "11030");
    assert.equal(await form.getByLabel("학급", { exact: true }).inputValue(), "10반");
    await form.getByRole("button", { name: "등록하고 개인 키 발급", exact: true }).click();
    await page
      .getByRole("heading", { name: "발급정보를 안전하게 전달하세요", exact: true })
      .waitFor();
    await page.waitForFunction(
      () => document.querySelector('form input[name="number"]')?.value === "",
    );
    for (const label of ["학번", "학년", "학급", "번호"])
      assert.equal(await form.getByLabel(label, { exact: true }).inputValue(), "");
    const student = (await f.service.directory()).value.students.find(
      (student) => student.number === "11030",
    );
    assert.equal(student.grade, 1);
    assert.equal(student.className, "10반");
    assert.equal((await f.service.directory()).value.groups.length, 0);
    assert.deepEqual(posts.at(-1).input, {
      email: "placement-browser@example.test",
      name: "학번자동학생",
      role: "student",
      allStudents: false,
      year: new Date().getFullYear(),
      number: "11030",
      birthDate: "2010-01-02",
      grade: 1,
      className: "10반",
    });
    await form.getByLabel("학번", { exact: true }).fill("20101");
    await form.getByLabel("구분").selectOption("teacher");
    assert.equal(await form.getByLabel("학번", { exact: true }).count(), 0);
    await form
      .getByLabel("사전 등록할 Google 이메일", { exact: true })
      .fill("placement-teacher@goedu.kr");
    await form.getByLabel("이름", { exact: true }).fill("학번자동교사");
    await form.getByLabel("모든 재학생 조회 허용").check();
    const teacherSaved = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/trace/school" && r.request().method() === "POST",
    );
    await form.getByRole("button", { name: "등록하고 개인 키 발급", exact: true }).click();
    assert.equal((await teacherSaved).status(), 200);
    assert.equal(posts.at(-1).input.role, "teacher");
    assert.equal(posts.at(-1).input.allStudents, true);
    for (const field of ["number", "grade", "className", "birthDate"])
      assert.equal(Object.hasOwn(posts.at(-1).input, field), false);
    await form.getByLabel("구분").selectOption("student");
    assert.equal(await form.getByLabel("학번", { exact: true }).inputValue(), "");
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "legacy student placement remains editable until converted to a valid five-digit number",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("기존학번학생", "student", {
        number: "legacy-number",
        grade: 2,
        className: "기존반",
      }),
      u = await ui(f, f.admin),
      page = u.page;
    await page.getByRole("button", { name: /기존학번학생/ }).click();
    const panel = page
      .locator("details.trace-card")
      .filter({ has: page.getByText("관리자 · 학적 관리", { exact: true }) });
    await panel.locator("summary").click();
    assert.equal(await panel.getByLabel("학년", { exact: true }).getAttribute("readonly"), null);
    assert.equal(await panel.getByLabel("학급", { exact: true }).getAttribute("readonly"), null);
    await panel.getByLabel("학년", { exact: true }).fill("3");
    await panel.getByLabel("학급", { exact: true }).fill("새반");
    const legacySaved = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/trace/school" && r.request().method() === "POST",
    );
    const legacyReload = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/trace/school" && r.request().method() === "GET",
    );
    await panel.getByRole("button", { name: "학적 저장", exact: true }).click();
    assert.equal((await legacySaved).status(), 200);
    await legacyReload;
    await page.getByText("3학년 · legacy-number · 새반", { exact: true }).waitFor();
    await panel.locator("summary").click();
    assert.equal(await panel.getByLabel("학년", { exact: true }).inputValue(), "3");
    await panel.getByLabel("학번", { exact: true }).fill("11030");
    assert.equal(await panel.getByLabel("학년", { exact: true }).inputValue(), "1");
    assert.equal(await panel.getByLabel("학급", { exact: true }).inputValue(), "10반");
    assert.equal(await panel.getByLabel("번호", { exact: true }).inputValue(), "30번");
    assert.equal(await panel.getByLabel("학년", { exact: true }).getAttribute("readonly"), "");
    await panel.getByLabel("학번", { exact: true }).fill("1103");
    assert.equal(
      await panel.getByRole("button", { name: "학적 저장", exact: true }).isDisabled(),
      true,
    );
    assert.equal(await panel.getByLabel("학년", { exact: true }).inputValue(), "");
    assert.equal(await panel.getByLabel("학급", { exact: true }).inputValue(), "");
    await panel.getByLabel("학번", { exact: true }).fill("11030");
    await panel.getByLabel("변경 시 생년월일 재확인", { exact: true }).fill("2010-01-02");
    const saved = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/trace/school" && r.request().method() === "POST",
    );
    await panel.getByRole("button", { name: "학적 저장", exact: true }).click();
    assert.equal((await saved).status(), 200);
    const student = (await f.service.directory()).value.students.find(
      (student) => student.id === s.student.id,
    );
    assert.equal(student.number, "11030");
    assert.equal(student.grade, 1);
    assert.equal(student.className, "10반");
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "each browser must complete Google verification and only a missing pending login resets the login step",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      contexts = [],
      errors = [];
    async function isolatedBrowser() {
      const context = await browser.newContext(),
        page = await context.newPage();
      contexts.push(context);
      let pending = "",
        session = "",
        googleChecks = 0;
      const finishes = [];
      page.on("pageerror", (e) => errors.push(e.message));
      // Synthetic Google completion is scoped to this isolated browser. SchoolAuth
      // still validates real pending tokens, credentials and sessions from MemoryStore.
      await page.route("**/api/trace/**", async (route) => {
        const request = route.request(),
          path = new URL(request.url()).pathname;
        try {
          if (path === "/api/trace/auth/start") {
            const result = await f.auth.createPendingForLogin(f.adminIdentity);
            pending = result.token;
            googleChecks++;
            return route.fulfill({
              status: 302,
              headers: { location: "/school?verify=" + result.role },
              body: "",
            });
          }
          if (path === "/api/trace/auth/finish") {
            try {
              session = await f.auth.finish(pending, request.postDataJSON());
              pending = "";
              finishes.push({ status: 200 });
              return route.fulfill({ status: 200, json: { ok: true } });
            } catch (error) {
              finishes.push({ status: error.status, code: error.code });
              return route.fulfill({
                status: error.status || 500,
                json: { error: error.message, ...(error.code ? { code: error.code } : {}) },
              });
            }
          }
          if (path === "/api/trace/school") {
            const actor = await f.auth.session(session);
            return route.fulfill({ status: 200, json: await f.service.view(actor) });
          }
          if (path === "/api/trace/library")
            return route.fulfill({
              status: 200,
              json: { items: [], nextCursor: null, scan: null },
            });
          return route.fulfill({ status: 401, json: { error: "로그인이 필요합니다." } });
        } catch (error) {
          return route.fulfill({ status: error.status || 500, json: { error: error.message } });
        }
      });
      return { page, finishes, checks: () => googleChecks };
    }
    try {
      const first = await isolatedBrowser(),
        second = await isolatedBrowser();
      await first.page.goto(baseURL + "/school");
      await first.page.getByRole("link", { name: "1. Google 계정 확인", exact: true }).click();
      await first.page.waitForURL("**/school?verify=teacher");
      await first.page.getByLabel("인증키", { exact: true }).fill(f.issued.issuedKey);
      await first.page.getByRole("button", { name: "로그인", exact: true }).click();
      await first.page.getByRole("heading", { name: "계정 등록과 발급", exact: true }).waitFor();
      assert.equal(first.checks(), 1);
      // Opening the copied callback URL on a different computer carries no Google proof.
      await second.page.goto(baseURL + "/school?verify=teacher");
      await second.page.getByLabel("인증키", { exact: true }).fill(f.issued.issuedKey);
      await second.page.getByRole("button", { name: "로그인", exact: true }).click();
      await second.page
        .getByRole("alert")
        .filter({ hasText: "이 브라우저에서 확인되지 않았습니다" })
        .waitFor();
      assert.deepEqual(second.finishes, [{ status: 401, code: "LOGIN_GOOGLE_REQUIRED" }]);
      assert.equal(new URL(second.page.url()).search, "");
      assert.equal(
        await second.page.getByRole("button", { name: "로그인", exact: true }).isDisabled(),
        true,
      );
      await second.page
        .getByRole("status")
        .filter({ hasText: "먼저 '1. Google 계정 확인'을 진행하세요" })
        .waitFor();
      assert.equal(second.checks(), 0);
      await first.page.reload();
      await first.page.getByRole("heading", { name: "계정 등록과 발급", exact: true }).waitFor();
      await second.page.getByRole("link", { name: "1. Google 계정 확인", exact: true }).click();
      await second.page.waitForURL("**/school?verify=teacher");
      const key = second.page.getByLabel("인증키", { exact: true });
      await key.fill("synthetic-incorrect-key");
      await second.page.getByRole("button", { name: "로그인", exact: true }).click();
      await second.page
        .getByRole("alert")
        .filter({ hasText: "로그인 정보를 확인하거나 관리자에게 발급정보를 문의하세요." })
        .waitFor();
      assert.equal(second.finishes.at(-1).status, 403);
      assert.equal(second.checks(), 1);
      assert.equal(new URL(second.page.url()).search, "?verify=teacher");
      assert.equal(await key.inputValue(), "synthetic-incorrect-key");
      assert.equal(
        await second.page.getByRole("button", { name: "로그인", exact: true }).isDisabled(),
        false,
      );
      await key.fill(f.issued.issuedKey);
      await second.page.getByRole("button", { name: "로그인", exact: true }).click();
      await second.page.getByRole("heading", { name: "계정 등록과 발급", exact: true }).waitFor();
      assert.equal(second.finishes.at(-1).status, 200);
      assert.equal(second.checks(), 1);
      assert.deepEqual(errors, []);
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  },
);

test(
  "roster accepts CSV, TSV and pasted table previews before explicitly registering synthetic students",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      u = await ui(f, f.admin),
      page = u.page;
    const panel = page
      .locator("details.trace-card")
      .filter({ has: page.getByText("명부 파일·붙여넣기로 여러 명 등록", { exact: true }) });
    await panel.locator("summary").click();
    const header = ["구분", "이메일", "이름", "학번", "생년월일", "학년도", "전교조회"];
    const csv = [
      header.join(","),
      ["학생", "csv-ui@example.test", "CSV가상학생", "10101", "2010-01-02", "2026", "아니오"].join(
        ",",
      ),
    ].join("\n");
    const file = panel.getByLabel("명부 파일 · CSV 또는 TSV", { exact: true });
    await file.setInputFiles({
      name: "synthetic-roster.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("\uFEFF" + csv),
    });
    await panel.getByRole("status").filter({ hasText: "검사 완료: 1명 · 등록 완료 0명" }).waitFor();
    await panel.getByText("CSV가상학생 · 10101 · 1학년 1반", { exact: false }).waitFor();
    const tsv = [
      header.join("\t"),
      ["학생", "tsv-ui@example.test", "TSV가상학생", "20102", "2010-01-02", "2026", "아니오"].join(
        "\t",
      ),
    ].join("\n");
    await file.setInputFiles({
      name: "synthetic-roster.tsv",
      mimeType: "text/tab-separated-values",
      buffer: Buffer.from(tsv),
    });
    await panel.getByText("TSV가상학생 · 20102 · 2학년 1반", { exact: false }).waitFor();
    assert.equal((await panel.innerText()).includes("CSV가상학생"), false);
    const paste = panel.getByRole("textbox", { name: "명부 표 붙여넣기", exact: true });
    const pasted = [
      header.join("\t"),
      [
        "학생",
        "pasted-ui@example.test",
        "붙여넣기가상학생",
        "11030",
        "2010-01-02",
        "2026",
        "아니오",
      ].join("\t"),
    ].join("\n");
    await paste.fill(pasted);
    await panel.getByRole("button", { name: "붙여넣은 명부 검사", exact: true }).click();
    await panel.getByText("붙여넣기가상학생 · 11030 · 1학년 10반", { exact: false }).waitFor();
    assert.equal((await panel.innerText()).includes("TSV가상학생"), false);
    assert.equal(u.requests.filter((request) => request.method === "POST").length, 0);
    await panel
      .getByRole("button", { name: "등록 시작 · 중단 지점부터 재개", exact: true })
      .click();
    await panel.getByRole("status").filter({ hasText: "검사 완료: 1명 · 등록 완료 1명" }).waitFor();
    const students = (await f.service.directory()).value.students;
    assert.equal(students.length, 1);
    assert.equal(students[0].name, "붙여넣기가상학생");
    assert.equal(students[0].grade, 1);
    assert.equal(students[0].className, "10반");
    assert.equal(await file.isDisabled(), true);
    assert.equal(await paste.isDisabled(), true);
    assert.equal(u.requests.filter((request) => request.method === "POST").length, 1);
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

// Post-implementation UI regressions. The official Opus server pretests were
// committed RED in fac1125 before implementation; these are not pretests.
const replacementSummary = "이메일 테스트 명부를 새 학생 명부로 교체";
async function replacementPanel(page, name) {
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.getByText("관리자 · 학적 관리", { exact: true }).click();
  const panel = page
    .locator("details")
    .filter({
      has: page.locator("summary", { hasText: replacementSummary }),
    })
    .last();
  await panel.locator("summary").click();
  return panel;
}
async function replacementPreview(panel) {
  await panel.getByLabel("새 학생 이름", { exact: true }).fill("새가상명부");
  await panel.getByRole("button", { name: "교체 미리보기", exact: true }).click();
  await panel.getByLabel("명부 교체 확인 문구", { exact: true }).fill("2026-20307 새가상명부");
}
function observeReplacements(f) {
  const calls = [],
    original = f.service.write.bind(f.service);
  f.service.write = async (actorId, requestId, action, input) => {
    if (action !== "replaceLegacyTestStudent") return original(actorId, requestId, action, input);
    const call = { actorId, requestId, input: structuredClone(input) };
    calls.push(call);
    try {
      call.result = await original(actorId, requestId, action, input);
      return call.result;
    } catch (error) {
      call.status = error.status || 500;
      throw error;
    }
  };
  return calls;
}
function replacementResponse(page) {
  return page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/api/trace/school" &&
      r.request().method() === "POST" &&
      r.request().postDataJSON().action === "replaceLegacyTestStudent",
  );
}

test(
  "replacement UI exact confirmation preserves 24 peers and selects a new unissued identity",
  { timeout: 60000 },
  async () => {
    const f = await fixture();
    const old = await f.register("교체가상명부", "student", { number: "20307" });
    await f.service.write(f.admin.id, crypto.randomUUID(), "registerStudents", {
      year: 2026,
      students: Array.from({ length: 24 }, (_, i) => ({
        number: "201" + String(i + 1).padStart(2, "0"),
        name: `보존가상학생${String.fromCharCode(0xac00 + i)}`,
      })),
    });
    const before = (await f.service.directory()).value.students.filter(
      (s) => s.id !== old.student.id,
    );
    const calls = observeReplacements(f),
      u = await ui(f, f.admin),
      page = u.page;
    try {
      const panel = await replacementPanel(page, "교체가상명부");
      await replacementPreview(panel);
      const confirm = panel.getByLabel("명부 교체 확인 문구", { exact: true });
      const submit = panel.getByRole("button", {
        name: "이전 명부 보관 후 새 명부 만들기",
        exact: true,
      });
      await confirm.fill("2026-20307 새가상명부 ");
      assert.equal(await submit.isDisabled(), true);
      assert.equal(calls.length, 0);
      await confirm.fill("2026-20307 새가상명부");
      const response = replacementResponse(page);
      await submit.click();
      assert.equal((await response).status(), 200);
      await page.getByRole("heading", { name: "새가상명부의 연구 공간", exact: true }).waitFor();
      assert.equal(calls.length, 1);
      const freshId = calls[0].result.newStudentId;
      assert.notEqual(freshId, old.student.id);
      const after = (await f.service.directory()).value;
      assert.deepEqual(
        after.students.filter((s) => s.id !== freshId),
        before,
      );
      assert.equal(after.students.length, 25);
      assert.equal(after.students.find((s) => s.id === freshId).accountId, null);
      assert.equal((await f.store.get("account/" + old.account.id)).value.active, false);
      assert.equal(await page.getByText(replacementSummary, { exact: true }).count(), 0);
      const archive = (await f.store.get("archive-index")).value;
      assert.equal(archive.length, 1);
      assert.equal(archive[0].replacement.newStudentId, freshId);
      await page.getByRole("checkbox", { name: "졸업·교체 보관 자료 포함", exact: true }).check();
      const oldButton = page.getByRole("button", { name: /교체가상명부/ });
      await oldButton.waitFor();
      assert.match(await oldButton.innerText(), /교체 보관된 이전 명부/);
      assert.equal((await oldButton.innerText()).includes("졸업 자료"), false);
      assert.deepEqual(u.errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "replacement UI hides controls from teachers students and unissued targets and blocks visible records",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      old = await f.register("권한가상명부", "student", { number: "20307" });
    const teacher = await f.register("replacement-teacher", "teacher");
    await f.group([teacher], [old]);
    const calls = observeReplacements(f);
    for (const actor of [teacher.account, old.account]) {
      const u = await ui(f, actor);
      try {
        await u.page.getByRole("button", { name: /권한가상명부/ }).click();
        await u.page
          .getByRole("heading", { name: "권한가상명부의 연구 공간", exact: true })
          .waitFor();
        assert.equal(await u.page.getByText(replacementSummary, { exact: true }).count(), 0);
        assert.deepEqual(u.errors, []);
      } finally {
        await u.page.close();
      }
    }
    await f.write(old, old);
    const u = await ui(f, f.admin);
    try {
      const panel = await replacementPanel(u.page, "권한가상명부");
      await panel
        .getByRole("alert")
        .filter({ hasText: "현재 자료가 있어 자동 교체할 수 없습니다" })
        .waitFor();
      assert.equal(await panel.getByLabel("새 학생 이름", { exact: true }).isDisabled(), true);
      assert.equal(
        await panel.getByRole("button", { name: "교체 미리보기", exact: true }).isDisabled(),
        true,
      );
      assert.equal(calls.length, 0);
      const result = await f.service.write(f.admin.id, crypto.randomUUID(), "registerStudents", {
        year: 2026,
        students: [{ number: "20401", name: "미발급가상명부" }],
      });
      assert.ok(result);
      await u.page.reload();
      await u.page.getByRole("button", { name: /미발급가상명부/ }).click();
      await u.page
        .getByRole("heading", { name: "미발급가상명부의 연구 공간", exact: true })
        .waitFor();
      assert.equal(await u.page.getByText(replacementSummary, { exact: true }).count(), 0);
      assert.deepEqual(u.errors, []);
    } finally {
      await u.page.close();
    }
  },
);

test(
  "replacement UI stale directory preview receives a real conflict without replacement writes",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      old = await f.register("충돌가상명부", "student", { number: "20307" });
    const calls = observeReplacements(f),
      u = await ui(f, f.admin),
      page = u.page;
    try {
      const panel = await replacementPanel(page, "충돌가상명부");
      await replacementPreview(panel);
      await f.register("동시등록가상명부", "student", { number: "20401" });
      const before = await f.service.directory(),
        account = await f.store.get("account/" + old.account.id);
      const response = replacementResponse(page);
      await panel
        .getByRole("button", { name: "이전 명부 보관 후 새 명부 만들기", exact: true })
        .click();
      assert.equal((await response).status(), 409);
      await page.getByRole("alert").waitFor();
      assert.equal(calls.length, 1);
      assert.ok(calls[0].input.directoryRevision < before.revision);
      assert.deepEqual(await f.service.directory(), before);
      assert.deepEqual(await f.store.get("account/" + old.account.id), account);
      assert.equal((await f.store.get("archive-index")).value, null);
      assert.equal(
        (await f.store.get(`secure-result/${f.admin.id}_${calls[0].requestId}`)).value,
        null,
      );
      assert.equal(
        await panel.getByRole("button", { name: "다시 준비", exact: true }).isDisabled(),
        false,
      );
      assert.deepEqual(u.errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "replacement UI lost commit response replays the same request once without duplicate identity",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      old = await f.register("재시도가상명부", "student", { number: "20307" });
    const calls = observeReplacements(f),
      u = await ui(f, f.admin),
      page = u.page;
    try {
      const panel = await replacementPanel(page, "재시도가상명부");
      await replacementPreview(panel);
      f.store.lost = true;
      const failed = replacementResponse(page);
      await panel
        .getByRole("button", { name: "이전 명부 보관 후 새 명부 만들기", exact: true })
        .evaluate((button) => {
          button.click();
          button.click();
        });
      assert.equal((await failed).status(), 500);
      await page.getByRole("alert").filter({ hasText: "simulated response loss" }).waitFor();
      assert.equal(calls.length, 1);
      const afterCommit = await f.service.directory();
      assert.equal(afterCommit.value.students.length, 1);
      assert.notEqual(afterCommit.value.students[0].id, old.student.id);
      assert.equal(
        await panel.getByLabel("명부 교체 확인 문구", { exact: true }).isDisabled(),
        true,
      );
      assert.equal(
        await panel.getByRole("button", { name: "다시 준비", exact: true }).isDisabled(),
        true,
      );
      const replay = replacementResponse(page);
      await panel
        .getByRole("button", { name: "같은 작업 번호로 교체 결과 확인", exact: true })
        .click();
      assert.equal((await replay).status(), 200);
      await page.getByRole("heading", { name: "새가상명부의 연구 공간", exact: true }).waitFor();
      assert.equal(calls.length, 2);
      assert.equal(calls[1].requestId, calls[0].requestId);
      assert.deepEqual(calls[1].input, calls[0].input);
      assert.equal(calls[1].result.newStudentId, afterCommit.value.students[0].id);
      assert.deepEqual(await f.service.directory(), afterCommit);
      assert.equal((await f.store.get("archive-index")).value.length, 1);
      assert.deepEqual(u.errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "replacement UI administrator credential race is rejected atomically by the real service",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      old = await f.register("인증경합가상명부", "student", { number: "20307" });
    const calls = observeReplacements(f),
      u = await ui(f, f.admin),
      page = u.page;
    try {
      const panel = await replacementPanel(page, "인증경합가상명부");
      await replacementPreview(panel);
      const before = await f.service.directory(),
        account = await f.store.get("account/" + old.account.id);
      const commit = f.store.commit.bind(f.store);
      let concurrent,
        injected = false;
      f.store.commit = async (request) => {
        if (!injected && request.changes.some((c) => c.key === "archive/" + old.student.id)) {
          injected = true;
          const row = await f.store.get("account/" + f.admin.id);
          await commit({
            id: crypto.randomUUID(),
            changes: [
              {
                key: row.key,
                revision: row.revision,
                value: { ...row.value, credentialVersion: row.value.credentialVersion + 1 },
              },
            ],
          });
          concurrent = await f.store.get(row.key);
        }
        return commit(request);
      };
      const response = replacementResponse(page);
      await panel
        .getByRole("button", { name: "이전 명부 보관 후 새 명부 만들기", exact: true })
        .click();
      assert.equal((await response).status(), 409);
      await page.getByRole("alert").waitFor();
      assert.equal(injected, true);
      assert.deepEqual(await f.store.get("account/" + f.admin.id), concurrent);
      assert.deepEqual(await f.service.directory(), before);
      assert.deepEqual(await f.store.get("account/" + old.account.id), account);
      assert.equal((await f.store.get("archive-index")).value, null);
      assert.equal(
        (await f.store.get(`secure-result/${f.admin.id}_${calls[0].requestId}`)).value,
        null,
      );
      assert.deepEqual(u.errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "replacement UI keeps the completed replacement and separate PDF handoff notice visible",
  { timeout: 60000 },
  async () => {
    const f = await fixture();
    await f.register("완료안내가상명부", "student", { number: "20307" });
    const calls = observeReplacements(f),
      u = await ui(f, f.admin),
      page = u.page;
    try {
      const panel = await replacementPanel(page, "완료안내가상명부");
      await replacementPreview(panel);
      const response = replacementResponse(page);
      await panel
        .getByRole("button", { name: "이전 명부 보관 후 새 명부 만들기", exact: true })
        .click();
      assert.equal((await response).status(), 200);
      await page.getByRole("heading", { name: "새가상명부의 연구 공간", exact: true }).waitFor();
      assert.equal(calls.length, 1);
      assert.equal(calls[0].result.saved, true);
      assert.equal(
        await page
          .getByText(
            "이전 명부를 보관하고 새 명부를 만들었습니다. PDF 연결은 학생부 가져오기에서 별도로 진행하세요.",
            { exact: true },
          )
          .isVisible(),
        true,
        "Successful replacement must retain its completion and separate PDF handoff notice after selecting the new identity",
      );
      assert.deepEqual(u.errors, []);
    } finally {
      await page.close();
    }
  },
);

for (const timing of ["before preview", "after preview"])
  test(
    `replacement UI blocks unsaved draft ${timing} before any mutation`,
    { timeout: 60000 },
    async () => {
      const f = await fixture();
      const old = await f.register("미저장가상명부", "student", { number: "20307" });
      const calls = observeReplacements(f),
        u = await ui(f, f.admin),
        page = u.page;
      page.on("dialog", (dialog) => dialog.dismiss());
      try {
        const panel = await replacementPanel(page, "미저장가상명부");
        if (timing === "after preview") await replacementPreview(panel);
        await page.getByLabel("제목", { exact: true }).fill("보존할 가상 초안");
        const draft = page.locator("textarea[name=body]");
        await draft.fill("교체하기 전에 처리해야 할 미저장 가상 내용");
        const before = structuredClone(f.store.rows);
        if (timing === "before preview") {
          await panel.getByLabel("새 학생 이름", { exact: true }).fill("새가상명부");
          await panel.getByRole("button", { name: "교체 미리보기", exact: true }).click();
          assert.equal(
            await panel.getByLabel("명부 교체 확인 문구", { exact: true }).count(),
            0,
            "An unsaved draft must block replacement preview",
          );
        } else {
          const guard = page.getByRole("alert").filter({ hasText: /미저장|저장하지 않은|작성 중/ });
          const settled = Promise.race([
            guard.waitFor({ timeout: 3000 }),
            replacementResponse(page),
          ]);
          await panel
            .getByRole("button", { name: "이전 명부 보관 후 새 명부 만들기", exact: true })
            .click();
          await settled;
          assert.equal(calls.length, 0, "The final dirty-draft guard must run before the POST");
          assert.equal(await guard.isVisible(), true);
        }
        assert.equal(
          calls.length,
          0,
          "An unsaved draft must stop the POST, not just cancel selection after commit",
        );
        assert.deepEqual(f.store.rows, before);
        assert.equal((await f.service.directory()).value.students[0].id, old.student.id);
        assert.equal(await draft.inputValue(), "교체하기 전에 처리해야 할 미저장 가상 내용");
        assert.deepEqual(u.errors, []);
      } finally {
        await page.close();
      }
    },
  );

// Extraction acceptance contracts were written before the extraction UI.
// Real PDF.js/parser and real service calls; only Google I/O uses synthetic data.
async function recordExtractionFixture(
  pdfName = "synthetic-2022.pdf",
  transform = (source) => source,
) {
  const f = await fixture();
  const student = await f.register("합성학생가", "student", {
    number: "20101",
    grade: 2,
    className: "1반",
    year: 2026,
  });
  const teacher = await f.register("합성추출교사", "teacher");
  await f.group([teacher], [student]);
  const bytes = new Uint8Array(
    transform(await readFile(resolve(root, "tests/fixtures/record-extract/pdf", pdfName))),
  );
  await f.service.attach(
    f.admin.id,
    crypto.randomUUID(),
    student.student.id,
    2026,
    "TEST_ONLY_2022.pdf",
    bytes,
    "application/pdf",
  );
  return { f, student, teacher };
}

async function openRecordExtraction(page, alreadyOnFiles = false) {
  if (!alreadyOnFiles) {
    await page.getByRole("button", { name: /합성학생가/ }).click();
    await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
  }
  await page.getByRole("button", { name: "성적·활동 추출", exact: true }).click({ timeout: 5000 });
  const panel = page.getByRole("region", { name: "학생부 추출 검토", exact: true });
  await panel.getByRole("combobox", { name: "교육과정", exact: true }).selectOption("2022");
  await panel.getByRole("button", { name: "PDF 읽기", exact: true }).click();
  // Allow the real 60 s session deadline and UI cleanup to settle.
  // Never print extracted fields or alert text in public CI.
  const scores = panel.locator('[data-extract-field$="/rawScore"]');
  await scores
    .first()
    .waitFor({ timeout: 65_000 })
    .catch(async (error) => {
      const [fields, alerts, busy] = await Promise.all([
        scores.count(),
        panel.getByRole("alert").count(),
        panel.getByRole("status").filter({ hasText: "PDF 읽기 또는 자료 반영 중" }).count(),
      ]);
      throw new Error(
        `Synthetic extraction did not open (${error.name}, fields=${fields}, alerts=${alerts}, busy=${busy})`,
      );
    });
  return panel;
}

for (const [empty, pdfName, label] of [
  [false, "synthetic-native-2022.pdf", "courses"],
  [true, "synthetic-native-empty-liberal-2022.pdf", "empty liberal"],
  [false, "synthetic-native-ink-gap.pdf", "ink gap"],
  [false, "synthetic-native-pending-title-2022.pdf", "pending title"],
])
  test(
    `P8 native synthetic PDF completes the real browser read and keeps draft unsaved (${label})`,
    { timeout: 90000 },
    async (t) => {
      const { f } = await recordExtractionFixture(pdfName);
      const u = await ui(f, f.admin);
      t.after(() => u.page.close());
      const panel = await openRecordExtraction(u.page);
      assert.deepEqual(
        await panel
          .locator('[data-extract-field$="/rawScore"]')
          .evaluateAll((fields) => fields.map((field) => field.value)),
        empty ? ["90", "82", ""] : ["90", "82", "", ""],
      );
      assert.deepEqual(
        await panel
          .locator('[data-extract-field$="/schoolDays"]')
          .evaluateAll((fields) => fields.map((field) => field.value)),
        ["190", "110"],
      );
      if (label === "pending title") {
        const texts = await panel
          .locator('[data-extract-field$="/text"]')
          .evaluateAll((fields) => fields.map((field) => field.value));
        assert.ok(texts.includes("자료를 비교함.\n결론: 결과를 설명함."), JSON.stringify(texts));
        assert.equal(
          texts.some((text) => text.includes("가상 수학:")),
          false,
        );
      }
      assert.equal(
        await panel.getByRole("button", { name: "확인한 자료 반영", exact: true }).isDisabled(),
        true,
      );
      assert.equal(
        u.requests.filter((r) => r.path === "/api/trace/review" && r.method === "POST").length,
        0,
      );
      assert.deepEqual(u.errors, []);
      await u.page.screenshot({
        path: resolve(root, `work/p8-review/native-read-${label.replaceAll(" ", "-")}-ui.png`),
        fullPage: true,
      });
      await panel.getByRole("button", { name: "추출 취소", exact: true }).click();
      assert.equal(await u.page.locator("[data-extract-field]").count(), 0);
    },
  );

test(
  "record extraction: actual synthetic PDF needs source review and cancel discards the draft",
  { timeout: 90000 },
  async (t) => {
    const { f } = await recordExtractionFixture();
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const panel = await openRecordExtraction(page);
    const canvas = panel.locator('canvas[aria-label="학생부 원문 1쪽"]');
    assert.equal(await canvas.count(), 1);
    assert.ok(await canvas.evaluate((c) => c.width > 0 && c.height > 0));
    const save = panel.getByRole("button", { name: "확인한 자료 반영", exact: true });
    assert.equal(await save.isDisabled(), true);
    await panel.locator("[data-extract-confirm]").first().check();
    assert.equal(await save.isDisabled(), true, "One confirmation cannot approve the whole PDF");
    assert.equal(
      u.requests.filter((r) => r.path === "/api/trace/review" && r.method === "POST").length,
      0,
    );
    await panel.getByRole("button", { name: "추출 취소", exact: true }).click();
    assert.equal(await page.locator("[data-extract-field]").count(), 0);
    await page.getByRole("button", { name: "성적·활동 추출", exact: true }).click();
    assert.equal(
      await page.locator("[data-extract-field]").count(),
      0,
      "Reopening must not recover a RAM draft",
    );
    assert.deepEqual(u.errors, []);
  },
);

for (const role of ["admin", "teacher"])
  test(
    `G33 ${role}: distinguish PDF storage and reading at 1 MB, 15 MB and over 16 MiB`,
    { timeout: 60000 },
    async (t) => {
      const f = await fixture(),
        student = await f.register("가상용량학생", "student", { number: "20101", grade: 2 }),
        teacher = await f.register("가상용량교사", "teacher");
      await f.group([teacher], [student]);
      const sample = resolve(root, "tests/fixtures/record-extract/pdf/synthetic-2022.pdf");
      const pdf = await readFile(sample);
      const studentId = student.student.id;
      const files = [
        { size: 16_777_217, name: "G33-over.pdf", disabled: true },
        { size: 1_000_000, name: "G32-limit.pdf", disabled: false },
        { size: 15_000_000, name: "G32-large.pdf", disabled: false },
      ].map((file) => ({ ...file, id: crypto.randomUUID() }));
      for (const { size, name, id } of files) {
        // Only attachment metadata should be used. No PDF engine or download is needed.
        const bytes = new Uint8Array(size).fill(32);
        bytes.set(pdf);
        await f.service.attach(f.admin.id, id, studentId, 2026, name, bytes, "application/pdf");
      }
      const { page, requests, errors } = await ui(f, role === "admin" ? f.admin : teacher.account);
      t.after(() => page.close());
      await page.getByRole("button", { name: /가상용량학생/ }).click();
      const reads = () =>
        requests.filter((r) => r.path === "/api/trace/review" || r.path === "/api/trace/files");
      const before = reads();
      await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
      const tab = page.getByRole("region", { name: "학생부 PDF", exact: true });
      await tab.getByRole("heading", { name: "등록된 PDF (3)", exact: true }).waitFor();
      const extract = { name: "성적·활동 추출", exact: true };
      for (const { size, name, id, disabled } of files) {
        const link = tab.getByRole("link").filter({ hasText: name });
        assert.equal(await link.isVisible(), true);
        const url = new URL(await link.getAttribute("href"), page.url());
        assert.equal(url.origin, new URL(page.url()).origin);
        assert.equal(url.pathname, "/api/trace/files");
        assert.equal(url.searchParams.get("student"), studentId);
        assert.equal(url.searchParams.get("id"), id);
        const row = link.locator("..");
        const exactSize = new RegExp(size.toLocaleString("ko-KR") + "\\s*바이트");
        assert.match(await row.innerText(), exactSize);
        if (role === "teacher") continue;
        await row.getByRole("button", extract).click();
        const panel = row.getByRole("region", { name: "학생부 추출 검토", exact: true });
        const read = panel.getByRole("button", { name: "PDF 읽기", exact: true });
        assert.equal(await read.isDisabled(), disabled, name);
        if (disabled) {
          const description = await read.evaluate(
            (button) =>
              document.getElementById(button.getAttribute("aria-describedby"))?.textContent,
          );
          assert.match(description, /16,777,216바이트 이하/);
          assert.match(description, /JSON.*반영하지 않습니다/);
          await read.evaluate((button) => button.click());
          await panel.getByText("로컬 후보 검수", { exact: true }).click();
          const input = panel.getByLabel("kordoc 결과 JSON", { exact: true });
          assert.equal(await input.isVisible(), true);
          assert.equal(await input.isEnabled(), true);
        }
        await panel.getByRole("button", { name: "추출 취소", exact: true }).click();
        assert.deepEqual(reads(), before, name);
      }
      const guidance = await tab.innerText();
      if (role === "admin") {
        assert.match(guidance, /20MiB\(20,971,520바이트\)/);
        assert.match(guidance, /모의 서류평가/);
        assert.match(guidance, /관리자 · 시트 양식과 자료 가져오기/);
      } else {
        const lines = guidance.split(".");
        const request = lines.some((s) => /관리자.*요청/s.test(s) && /CSV|자료 반영/.test(s));
        assert.equal(request, true, "Teachers need instructions to ask an admin for data entry");
        assert.doesNotMatch(guidance, /관리자 · 시트 양식과 자료 가져오기/);
        assert.equal(await tab.getByRole("button", extract).count(), 0);
        assert.equal(await tab.getByText("로컬 후보 검수", { exact: true }).count(), 0);
      }
      assert.deepEqual(reads(), before);
      assert.deepEqual(errors, []);
    },
  );

test(
  "record extraction: teacher can read assigned PDF but cannot start extraction, student cannot see it",
  { timeout: 60000 },
  async () => {
    const { f, student, teacher } = await recordExtractionFixture();
    for (const actor of [teacher.account, student.account]) {
      const u = await ui(f, actor),
        page = u.page;
      try {
        await page.getByRole("button", { name: /합성학생가/ }).click();
        if (actor.role === "teacher") {
          await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
          assert.equal(await page.getByRole("link", { name: /TEST_ONLY_2022/ }).count(), 1);
        } else {
          await page
            .getByRole("heading", { name: "합성학생가의 연구 공간", exact: true })
            .waitFor();
          assert.equal(
            await page.getByRole("button", { name: "학생부 PDF", exact: true }).count(),
            0,
          );
        }
        assert.equal(
          await page.getByRole("button", { name: "성적·활동 추출", exact: true }).count(),
          0,
        );
        assert.equal(
          await page.getByRole("region", { name: "학생부 추출 검토", exact: true }).count(),
          0,
        );
        assert.deepEqual(u.errors, []);
      } finally {
        await page.close();
      }
    }
  },
);

// Independent integration contracts. Only this appended extraction section is
// extended; the two acceptance tests above remain frozen. No parser-derived goldens.
async function confirmRecordExtraction(panel, { requiresWarnings = false } = {}) {
  const save = panel.getByRole("button", { name: "확인한 자료 반영", exact: true });
  for (const attribute of ["data-extract-confirm", "data-extract-warning", "data-extract-sample"]) {
    const checks = panel.locator(`[${attribute}]`);
    if (attribute !== "data-extract-warning" || requiresWarnings)
      assert.ok(await checks.count(), `${attribute} must expose actual review controls`);
    for (const check of await checks.all()) await check.check();
    assert.equal(await save.isDisabled(), true, "Identity confirmation is still required");
  }
  await panel
    .getByRole("checkbox", { name: "대상 학생과 원문 신원 일치 확인", exact: true })
    .check();
  await save.waitFor();
  assert.equal(await save.isDisabled(), false);
  // Each gate must independently prevent saving; identity alone must not mask
  // missing field, warning or sample enforcement.
  for (const attribute of ["data-extract-confirm", "data-extract-warning", "data-extract-sample"]) {
    const checks = panel.locator(`[${attribute}]`);
    if (!(await checks.count())) continue;
    await checks.first().uncheck();
    assert.equal(await save.isDisabled(), true, `${attribute} is a mandatory gate`);
    await checks.first().check();
    assert.equal(await save.isDisabled(), false);
  }
}

async function extractionReviewPost(page, click) {
  const pending = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/trace/review" &&
      response.request().method() === "POST",
  );
  await click();
  assert.equal((await pending).status(), 200);
}

async function captureExtractionLayouts(page, target, name) {
  const original = page.viewportSize();
  for (const [size, viewport] of [
    ["desktop", { width: 1440, height: 1000 }],
    ["mobile", { width: 390, height: 844 }],
  ]) {
    await page.setViewportSize(viewport);
    await target.evaluate((element) => element.scrollIntoView({ block: "start" }));
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `${name} must keep wide tables inside their own scroll container at ${size}`,
    );
    await page.screenshot({ path: resolve(root, `work/extraction-${name}-${size}.png`) });
  }
  if (original) await page.setViewportSize(original);
}

test(
  "record extraction integration: reviewed PDF preserves golden v2 values, teacher analysis and forward restore",
  { timeout: 120000 },
  async (t) => {
    const { f, student, teacher } = await recordExtractionFixture();
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const { emptyReviewData } = await import("../../lib/trace/review-model.ts");
    const { GOLDEN, ATTENDANCE, MATH_TEXT, SCIENCE_TEXT, INDIVIDUAL_TEXT, BEHAVIOR_TEXT } =
      await import("../fixtures/record-extract/golden.mjs");
    const { CANARIES } = await import("../fixtures/record-extract/corpus.mjs");
    const review = new ReviewService(f.store, f.secret),
      sid = student.student.id;
    const previous = {
      ...emptyReviewData(),
      sourceLabel: "TEST ONLY 이전 자료",
      sourceVersion: "before-extraction",
    };
    await review.write(f.admin.id, crypto.randomUUID(), sid, "saveData", {
      revision: 0,
      data: previous,
    });
    const admin = await ui(f, f.admin),
      page = admin.page;
    t.after(() => page.close());
    const panel = await openRecordExtraction(page);
    await captureExtractionLayouts(page, panel.getByRole("heading").first(), "source-review");
    await confirmRecordExtraction(panel);
    await extractionReviewPost(page, () =>
      panel.getByRole("button", { name: "확인한 자료 반영", exact: true }).click(),
    );

    const saved = await review.view(f.admin, sid),
      data = saved.data;
    assert.equal(saved.dataRevision, 2);
    assert.equal(data.format, "TRACE-review-data-v2");
    assert.equal(data.sourceVersion, "2026학년도 · TRACE-extract-2");
    assert.equal(data.grades.length, 4);
    for (const expected of GOLDEN[2022].grades) {
      const row = data.grades.find((value) => value.subject === expected.subject);
      assert.ok(row);
      assert.deepEqual(
        Object.fromEntries(Object.keys(expected).map((key) => [key, row[key]])),
        expected,
      );
      assert.equal(row.creditUnit, "credit");
    }
    assert.equal(data.attendance.length, 1);
    assert.deepEqual(
      Object.fromEntries(Object.keys(ATTENDANCE).map((key) => [key, data.attendance[0][key]])),
      ATTENDANCE,
    );
    assert.equal(data.attendance[0].note, "");
    assert.equal(data.activities.length, 7);
    for (const expected of GOLDEN[2022].creative) {
      const row = data.activities.find(
        (value) => value.kind === "creative" && value.originalArea === expected.area,
      );
      assert.ok(row);
      assert.equal(row.hours, expected.hours);
      assert.equal(row.text, expected.text);
    }
    const math = data.activities.find(
      (row) => row.kind === "subject" && row.subject === "가상 수학",
    );
    assert.equal(math.text, MATH_TEXT);
    assert.deepEqual([...new Set(math.sourceRef.map((source) => source.page))].sort(), [2, 3]);
    assert.equal(
      data.activities.find((row) => row.kind === "subject" && row.subject === "가상 과학").text,
      SCIENCE_TEXT,
    );
    assert.equal(data.activities.find((row) => row.kind === "individual").text, INDIVIDUAL_TEXT);
    assert.equal(data.activities.find((row) => row.kind === "behavior").text, BEHAVIOR_TEXT);
    const attachment = (await f.store.get("student/" + sid)).value.files[0];
    for (const row of [...data.grades, ...data.attendance, ...data.activities]) {
      assert.ok(row.sourceRef.length > 0);
      for (const source of row.sourceRef) {
        assert.equal(source.attachmentId, attachment.id);
        assert.equal(source.sha256, attachment.sha256);
        assert.equal(source.method, "pdf-text");
        assert.equal(source.extractorVersion, "TRACE-extract-2");
        assert.equal(source.layoutVersion, "TRACE-nais-2");
        assert.ok(source.page >= 1 && source.page <= 3);
        assert.equal(source.bbox.length, 4);
        assert.ok(source.bbox.every((value) => Number.isFinite(value) && value >= 0 && value <= 1));
      }
    }
    for (const canary of Object.values(CANARIES))
      assert.equal(JSON.stringify(data).includes(canary), false);
    await review.write(teacher.account.id, crypto.randomUUID(), sid, "saveEvaluation", {
      revision: 0,
      evaluation: {
        status: "shared",
        dataRevision: 2,
        ratings: [
          {
            criterionId: "inquiry",
            score: null,
            reason: "TEST ONLY 원문 대조",
            evidenceIds: [math.id],
          },
        ],
        summary: "TEST ONLY 추출 판본 평가",
        questions: "",
        nextSteps: "",
      },
    });
    const teacherUI = await ui(f, teacher.account);
    t.after(() => teacherUI.page.close());
    await openReview(teacherUI, "합성학생가");
    const teacherPage = teacherUI.page;
    await teacherPage.getByLabel("성적 체계", { exact: true }).waitFor();
    assert.equal(await teacherPage.getByLabel("성적 체계", { exact: true }).inputValue(), "rank5");
    const dashboard = teacherPage.getByRole("region", { name: "성적 대시보드" });
    assert.match(await dashboard.innerText(), /검수한 학생부 PDF · 판본 v2 · 성적 4행/);
    assert.equal(await dashboard.getByText(/비고 미확인/).count(), 0);
    await teacherPage.locator('svg[role="img"]').first().waitFor();
    await teacherPage
      .locator(".review-card")
      .filter({
        has: teacherPage.getByRole("heading", { name: "학업 기초 · 6학기 추이", exact: true }),
      })
      .getByRole("cell", { name: "2.43", exact: true })
      .waitFor();
    const courses = teacherPage.locator(".course-analysis");
    await courses
      .getByRole("table", { name: "6학기 평균과 산정 범위", exact: true })
      .getByRole("cell", { name: "2.43", exact: true })
      .waitFor();
    await courses
      .getByRole("table", { name: /교과 범위별 누적 성적/ })
      .getByRole("row", { name: /^전 교과 / })
      .getByRole("cell", { name: "2.43", exact: true })
      .waitFor();
    await captureExtractionLayouts(
      teacherPage,
      teacherPage.locator('svg[role="img"]').first(),
      "teacher-grades",
    );
    await teacherPage.getByText("창체", { exact: true }).click();
    for (const row of GOLDEN[2022].creative)
      await teacherPage.getByText(row.text, { exact: true }).waitFor();
    await teacherPage.getByText("세특", { exact: true }).click();
    await teacherPage.getByText(MATH_TEXT, { exact: true }).waitFor();
    await teacherPage.getByText(SCIENCE_TEXT, { exact: true }).waitFor();
    await teacherPage.getByText("개인별 세특", { exact: true }).click();
    await teacherPage.getByText(INDIVIDUAL_TEXT, { exact: true }).waitFor();
    await teacherPage.getByText("행특", { exact: true }).click();
    await teacherPage.getByText(BEHAVIOR_TEXT, { exact: true }).waitFor();
    assert.deepEqual(
      (await review.view(teacher.account, sid)).data,
      data,
      "Viewing cannot rewrite original values",
    );

    await page.getByRole("button", { name: "모의 서류평가", exact: true }).click();
    await page.getByText("관리자 · 이전 자료 복원", { exact: true }).click();
    await page.getByRole("combobox", { name: "복원할 자료 판본", exact: true }).selectOption("1");
    await page
      .getByRole("combobox", { name: "복원 사유", exact: true })
      .selectOption("EXTRACTION_ERROR");
    const restore = page.getByRole("button", { name: "이전 자료 복원", exact: true });
    assert.equal(await restore.isDisabled(), true);
    await page
      .getByRole("checkbox", {
        name: "현재 판본 철회와 이전 자료 복원을 확인했습니다.",
        exact: true,
      })
      .check();
    await extractionReviewPost(page, () => restore.click());
    const restored = await review.view(f.admin, sid);
    assert.equal(restored.dataRevision, 3, "Restore must create a forward revision");
    assert.deepEqual(restored.data, previous);
    assert.deepEqual((await f.store.get(`review-data-history/${sid}/2`)).value, data);
    assert.equal(restored.evaluations[0].dataRevision, 2);
    assert.equal(restored.evaluations[0].retracted, true);
    await teacherPage.reload();
    await openReview(teacherUI, "합성학생가");
    await teacherPage.getByText("평가·토론", { exact: true }).click();
    await teacherPage
      .getByText("철회된 자료에 근거한 평가입니다. 재검토가 필요합니다.", { exact: true })
      .first()
      .waitFor();
    assert.deepEqual(admin.errors, []);
    assert.deepEqual(teacherUI.errors, []);
  },
);

test(
  "record extraction integration: 2015 scale warnings and an edited value require fresh confirmation",
  { timeout: 90000 },
  async (t) => {
    const f = await fixture();
    const student = await f.register("합성학생가", "student", {
      number: "30101",
      grade: 3,
      className: "1반",
      year: 2026,
    });
    await f.service.attach(
      f.admin.id,
      crypto.randomUUID(),
      student.student.id,
      2026,
      "TEST_ONLY_2015.pdf",
      new Uint8Array(
        await readFile(resolve(root, "tests/fixtures/record-extract/pdf/synthetic-2015.pdf")),
      ),
      "application/pdf",
    );
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    await page.getByRole("button", { name: /합성학생가/ }).click();
    await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
    await page.getByRole("button", { name: "성적·활동 추출", exact: true }).click();
    const panel = page.getByRole("region", { name: "학생부 추출 검토", exact: true });
    await panel.getByRole("combobox", { name: "교육과정", exact: true }).selectOption("2015");
    await panel.getByRole("button", { name: "PDF 읽기", exact: true }).click();
    await panel.locator('[data-extract-field$="/rawScore"]').first().waitFor({ timeout: 30000 });
    const summary = panel.getByRole("region", { name: "경고 원인별 확인" });
    assert.equal(await summary.count(), 1);
    assert.match(await summary.innerText(), /성적 체계/);
    await summary
      .getByRole("button", { name: /성적 체계.*미확인 항목으로 이동/ })
      .click({ timeout: 4000 });
    assert.equal(await panel.locator("[data-extract-warning]:focus").count(), 1);
    assert.match(
      await panel
        .locator("[data-extract-warning]:focus")
        .evaluate(
          (el) => document.getElementById(el.getAttribute("aria-describedby"))?.textContent ?? "",
        ),
      /성적 체계.*쪽/,
    );
    assert.equal(await panel.locator("[data-extract-warning]:checked").count(), 0);
    await confirmRecordExtraction(panel, { requiresWarnings: true });
    const score = panel.locator('[data-extract-field$="/rawScore"]').first();
    const path = await score.getAttribute("data-extract-field");
    assert.equal(await score.inputValue(), "90");
    await score.fill("91");
    assert.equal(await panel.locator(`[data-extract-confirm="${path}"]`).isChecked(), false);
    assert.equal(
      await panel.getByRole("button", { name: "확인한 자료 반영", exact: true }).isDisabled(),
      true,
    );
    assert.equal((await f.store.get("review-data/" + student.student.id)).revision, 0);
    assert.equal(
      u.requests.filter((r) => r.path === "/api/trace/review" && r.method === "POST").length,
      0,
    );
    await panel.getByRole("button", { name: "추출 취소", exact: true }).click();
    assert.equal(await page.locator("[data-extract-field]").count(), 0);
    assert.deepEqual(u.errors, []);
  },
);

test(
  "record extraction integration: perspective and student switches dispose drafts without external requests, storage or body logs",
  { timeout: 120000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture();
    const other = await f.register("합성학생나", "student", {
      number: "20102",
      grade: 2,
      className: "1반",
      year: 2026,
    });
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    page.on("dialog", (dialog) => dialog.accept());
    const { CANARIES } = await import("../fixtures/record-extract/corpus.mjs");
    const { MATH_TEXT, SCIENCE_TEXT, INDIVIDUAL_TEXT, BEHAVIOR_TEXT } =
      await import("../fixtures/record-extract/golden.mjs");
    const protectedText = [
      ...Object.values(CANARIES),
      MATH_TEXT.split("\n")[0],
      SCIENCE_TEXT,
      INDIVIDUAL_TEXT,
      BEHAVIOR_TEXT,
      "합성학생가",
    ];
    let externalRequests = 0,
      bodyLogs = 0;
    page.on("console", (message) => {
      if (protectedText.some((text) => message.text().includes(text))) {
        bodyLogs++;
      }
    });
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (/^https?:$/.test(url.protocol) && url.origin !== new URL(baseURL).origin) {
        externalRequests++;
        return route.abort();
      }
      return route.fallback();
    });
    page.on("websocket", (socket) => {
      if (new URL(socket.url()).host !== new URL(baseURL).host) externalRequests++;
    });
    // Complete app hydration before measuring extraction operations. Otherwise
    // the development-only React DevTools startup notice races this counter.
    await page.getByRole("button", { name: /합성학생가/ }).click();
    await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
    // Count operations only. Do not retain raw text, network bodies, storage
    // values, metadata or source hashes in browser diagnostics.
    await page.evaluate(() => {
      const counts = {
        storageWrites: 0,
        indexedDBOpens: 0,
        cacheOpens: 0,
        consoleCalls: 0,
        workerStarts: 0,
        activeWorkers: 0,
      };
      window.__extractionPrivacyCounts = counts;
      for (const method of ["log", "info", "warn", "error", "debug"]) {
        const original = console[method];
        console[method] = function (...args) {
          counts.consoleCalls++;
          return original.apply(this, args);
        };
      }
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (...args) {
        counts.storageWrites++;
        return setItem.apply(this, args);
      };
      const openDatabase = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (...args) {
        counts.indexedDBOpens++;
        return openDatabase.apply(this, args);
      };
      const openCache = CacheStorage.prototype.open;
      CacheStorage.prototype.open = function (...args) {
        counts.cacheOpens++;
        return openCache.apply(this, args);
      };
      const OriginalWorker = window.Worker;
      const terminated = new WeakSet();
      window.Worker = class extends OriginalWorker {
        constructor(...args) {
          super(...args);
          counts.workerStarts++;
          counts.activeWorkers++;
        }
        terminate() {
          if (!terminated.has(this)) {
            terminated.add(this);
            counts.activeWorkers--;
          }
          return super.terminate();
        }
      };
    });
    const panel = await openRecordExtraction(page, true);
    await panel.locator('[data-extract-field$="/rawScore"]').first().fill("91");
    assert.ok(
      (await page.evaluate(() => window.__extractionPrivacyCounts.workerStarts)) > 0,
      "Actual PDF.js worker must run",
    );
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    t.after(() => release());
    await page.route("**/api/trace/school?**", async (route) => {
      if (new URL(route.request().url()).searchParams.get("perspective") === "student")
        await pending;
      return route.fallback();
    });
    await page.getByRole("combobox", { name: "화면 검토", exact: true }).selectOption("student");
    assert.equal(
      await page.getByRole("region", { name: "학생부 추출 검토", exact: true }).count(),
      0,
      "Hide before the scoped view resolves",
    );
    assert.equal(await page.locator("[data-extract-field]").count(), 0);
    await page.waitForFunction(() => window.__extractionPrivacyCounts.activeWorkers === 0);
    release();
    await page.getByRole("heading", { name: "합성학생가의 연구 공간", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "학생부 PDF", exact: true }).count(), 0);
    await page.getByRole("combobox", { name: "화면 검토", exact: true }).selectOption("");
    await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
    await page.getByRole("button", { name: "성적·활동 추출", exact: true }).click();
    assert.equal(
      await page.locator("[data-extract-field]").count(),
      0,
      "Perspective switch cannot restore a draft",
    );
    await page.getByRole("button", { name: "추출 취소", exact: true }).click();
    await page.getByRole("button", { name: "전체 목록", exact: true }).click();
    await openRecordExtraction(page);
    await page.getByRole("button", { name: "전체 목록", exact: true }).click();
    await page.getByRole("button", { name: /합성학생나/ }).click();
    assert.equal(await page.locator("[data-extract-field]").count(), 0);
    await page.waitForFunction(() => window.__extractionPrivacyCounts.activeWorkers === 0);
    await page.getByRole("button", { name: "전체 목록", exact: true }).click();
    await page.getByRole("button", { name: /합성학생가/ }).click();
    await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
    await page.getByRole("button", { name: "성적·활동 추출", exact: true }).click();
    assert.equal(
      await page.locator("[data-extract-field]").count(),
      0,
      "Student switch cannot restore a draft",
    );
    const counts = await page.evaluate(() => window.__extractionPrivacyCounts);
    assert.equal(counts.storageWrites, 0);
    assert.equal(counts.indexedDBOpens, 0);
    assert.equal(counts.cacheOpens, 0);
    assert.equal(counts.consoleCalls, 0, "Extraction must not log original text or metadata");
    assert.equal(counts.activeWorkers, 0);
    assert.equal(externalRequests, 0);
    assert.equal(bodyLogs, 0);
    for (const target of [student, other])
      assert.equal((await f.store.get("review-data/" + target.student.id)).revision, 0);
    assert.equal(
      u.requests.filter((r) => r.path === "/api/trace/review" && r.method === "POST").length,
      0,
    );
    assert.deepEqual(u.errors, []);
  },
);

test(
  "record extraction regression: cancellation while save SHA is pending prevents the POST",
  { timeout: 90000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture();
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const panel = await openRecordExtraction(page);
    await confirmRecordExtraction(panel);
    // Install only after PDF hashing and deterministic sample selection finish.
    // Hold the next SHA boundary without replacing its real digest result.
    // Instrument counts only, never retaining or returning request bodies.
    await page.evaluate(() => {
      const state = { entered: false, savePosts: 0 };
      window.__extractionSaveRace = state;
      let release, finish;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      const finished = new Promise((resolve) => {
        finish = resolve;
      });
      const originalDigest = crypto.subtle.digest.bind(crypto.subtle);
      crypto.subtle.digest = async function (...args) {
        if (state.entered) return originalDigest(...args);
        state.entered = true;
        await gate;
        try {
          return await originalDigest(...args);
        } finally {
          finish();
        }
      };
      const originalFetch = window.fetch.bind(window);
      window.fetch = function (input, init) {
        const url = new URL(input instanceof Request ? input.url : String(input), location.href);
        const method = init?.method || (input instanceof Request ? input.method : "GET");
        if (url.pathname === "/api/trace/review" && method === "POST") state.savePosts++;
        return originalFetch(input, init);
      };
      window.__releaseExtractionSaveSHA = async () => {
        release();
        await finished;
        // Let the digest/hash/save promise continuations run before counting
        // synchronous fetch attempts; no network-idle or arbitrary long sleep.
        await new Promise((resolve) => setTimeout(resolve, 0));
      };
    });
    await panel.getByRole("button", { name: "확인한 자료 반영", exact: true }).click();
    await page.waitForFunction(() => window.__extractionSaveRace.entered);
    await panel.getByRole("button", { name: "추출 취소", exact: true }).click();
    assert.equal(
      await page.getByRole("region", { name: "학생부 추출 검토", exact: true }).count(),
      0,
    );
    await page.evaluate(() => window.__releaseExtractionSaveSHA());
    assert.equal(
      await page.evaluate(() => window.__extractionSaveRace.savePosts),
      0,
      "A cancelled draft must not start saving when its pending digest completes",
    );
    assert.equal(
      u.requests.filter(
        (request) => request.path === "/api/trace/review" && request.method === "POST",
      ).length,
      0,
    );
    assert.equal((await f.store.get("review-data/" + student.student.id)).revision, 0);
    assert.deepEqual(u.errors, []);
  },
);

test(
  "record extraction regression: corrected attendance grade can be reconfirmed and saved",
  { timeout: 90000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture();
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const panel = await openRecordExtraction(page);
    await confirmRecordExtraction(panel);
    const grade = panel.locator('[data-extract-field="attendance/1/grade"]');
    assert.equal(await grade.inputValue(), "1");
    await grade.fill("2");
    await panel.locator('[data-extract-field="attendance/2/grade"]').waitFor();
    assert.equal(
      await panel.getByRole("button", { name: "확인한 자료 반영", exact: true }).isDisabled(),
      true,
    );
    await panel
      .getByRole("checkbox", { name: "대상 학생과 원문 신원 일치 확인", exact: true })
      .uncheck();
    await confirmRecordExtraction(panel);
    await extractionReviewPost(page, () =>
      panel.getByRole("button", { name: "확인한 자료 반영", exact: true }).click(),
    );
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const { ATTENDANCE, GOLDEN } = await import("../fixtures/record-extract/golden.mjs");
    const view = await new ReviewService(f.store, f.secret).view(f.admin, student.student.id);
    assert.equal(view.dataRevision, 1);
    assert.equal(view.data.format, "TRACE-review-data-v2");
    assert.equal(view.data.attendance.length, 1);
    assert.deepEqual(
      Object.fromEntries(Object.keys(ATTENDANCE).map((key) => [key, view.data.attendance[0][key]])),
      { ...ATTENDANCE, grade: 2 },
    );
    assert.equal(view.data.attendance[0].note, "");
    assert.ok(view.data.attendance[0].sourceRef.length > 0);
    for (const expected of GOLDEN[2022].grades) {
      const row = view.data.grades.find((value) => value.subject === expected.subject);
      assert.ok(row);
      assert.deepEqual(
        Object.fromEntries(Object.keys(expected).map((key) => [key, row[key]])),
        expected,
      );
    }
    assert.deepEqual(u.errors, []);
  },
);

test(
  "record extraction regression: a late source page cannot overwrite the newly selected canvas",
  { timeout: 90000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture();
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const originalModule = await readFile(resolve(root, "public/trace-pdfjs/6.3.289/pdf.mjs"));
    await page.route("**/trace-pdfjs/6.3.289/pdf-render-race-original.mjs", (route) =>
      route.fulfill({ status: 200, contentType: "text/javascript", body: originalModule }),
    );
    // Keep the real bundled PDF.js, worker, synthetic PDF and rendering pipeline.
    // Only delay one getPage(2) after extraction finishes. The same-origin alias
    // prevents this wrapper from importing itself; no production file is changed.
    await page.route("**/trace-pdfjs/6.3.289/pdf.mjs", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/javascript",
        body: `
export * from "./pdf-render-race-original.mjs";
import * as actual from "./pdf-render-race-original.mjs";
const race = { armed: false, held: false, completed: {}, renders: [] };
window.__extractionRenderRace = race;
let release, delivered;
const gate = new Promise(resolve => { release = resolve; });
const delivery = new Promise(resolve => { delivered = resolve; });
race.release = async () => {
  release();
  await delivery;
  await new Promise(resolve => setTimeout(resolve, 0));
  await Promise.all(race.renders);
  await new Promise(resolve => setTimeout(resolve, 0));
};
export function getDocument(...args) {
  const loading = actual.getDocument(...args);
  const ready = loading.promise.then(document => {
    const getPage = document.getPage.bind(document);
    const wrapped = new WeakSet();
    document.getPage = async number => {
      const held = race.armed && !race.held && number === 2;
      if (held) { race.held = true; await gate; }
      const page = await getPage(number);
      if (!wrapped.has(page)) {
        wrapped.add(page);
        const render = page.render.bind(page);
        page.render = (...renderArgs) => {
          const task = render(...renderArgs);
          race.renders.push(task.promise.then(() => {
            race.completed[number] = (race.completed[number] || 0) + 1;
          }, () => {}));
          return task;
        };
      }
      if (held) delivered();
      return page;
    };
    return document;
  });
  return new Proxy(loading, {
    get(target, key) {
      if (key === "promise") return ready;
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
}
`,
      }),
    );
    const panel = await openRecordExtraction(page);
    await page.waitForFunction(() => window.__extractionRenderRace.completed[1] > 0);
    await page.evaluate(() => {
      window.__extractionRenderRace.armed = true;
    });
    await panel.getByRole("button", { name: "원문 2쪽 확인", exact: true }).first().click();
    await page.waitForFunction(() => window.__extractionRenderRace.held);
    await panel.getByRole("button", { name: "원문 3쪽 확인", exact: true }).first().click();
    await page.waitForFunction(() => window.__extractionRenderRace.completed[3] > 0);
    const canvas = panel.locator('canvas[aria-label="학생부 원문 3쪽"]');
    assert.equal(await canvas.count(), 1);
    await canvas.evaluate((element) => {
      // Synthetic pixels stay inside this browser page; no screenshot, data URL,
      // source text or PDF metadata is printed or returned to the test runner.
      window.__extractionCanvasBeforeLatePage = element.toDataURL();
    });
    await page.evaluate(() => window.__extractionRenderRace.release());
    assert.equal(await canvas.count(), 1);
    assert.equal(
      await canvas.evaluate(
        (element) => element.toDataURL() === window.__extractionCanvasBeforeLatePage,
      ),
      true,
      "A late page 2 result must not replace the canvas already labelled and rendered as page 3",
    );
    assert.equal(await panel.getByRole("alert").count(), 0);
    assert.equal(
      u.requests.filter(
        (request) => request.path === "/api/trace/review" && request.method === "POST",
      ).length,
      0,
    );
    assert.equal((await f.store.get("review-data/" + student.student.id)).revision, 0);
    assert.deepEqual(u.errors, []);
  },
);

test(
  "P8 extraction disposal barrier waits before a reopened PDF read starts",
  { timeout: 90000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture();
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(async () => {
      if (!page.isClosed()) {
        await page.evaluate(() => window.__extractionDisposalRace?.release()).catch(() => {});
        await page.close();
      }
    });
    const originalModule = await readFile(resolve(root, "public/trace-pdfjs/6.3.289/pdf.mjs"));
    await page.route("**/trace-pdfjs/6.3.289/pdf-disposal-original.mjs", (route) =>
      route.fulfill({ status: 200, contentType: "text/javascript", body: originalModule }),
    );
    // Keep the actual module, worker, synthetic PDF, parser and native rendering.
    // Only the first loading task's destroy return is held, after its real
    // destruction has completed. The same-origin alias prevents self-import.
    await page.route("**/trace-pdfjs/6.3.289/pdf.mjs", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/javascript",
        body: `
export * from "./pdf-disposal-original.mjs";
import * as actual from "./pdf-disposal-original.mjs";
const race = {
  armed: false, held: false, released: false, cleanupReturned: false,
  documents: 0, actualDestroyed: 0, startsBeforeCleanup: 0, events: []
};
window.__extractionDisposalRace = race;
let release;
const gate = new Promise(resolve => { release = resolve; });
race.release = () => {
  if (race.released) return;
  race.released = true;
  race.events.push("release");
  release();
};
export function getDocument(...args) {
  const number = ++race.documents;
  race.events.push("getDocument:" + number);
  if (number > 1 && !race.cleanupReturned) race.startsBeforeCleanup++;
  const loading = actual.getDocument(...args);
  const actualDestroy = loading.destroy.bind(loading);
  let closing;
  const destroy = (...destroyArgs) => {
    if (!closing) closing = (async () => {
      await actualDestroy(...destroyArgs);
      race.actualDestroyed++;
      race.events.push("actual-destroy:" + number);
      if (number === 1 && race.armed) {
        race.held = true;
        race.events.push("held");
        await gate;
        race.cleanupReturned = true;
        race.events.push("cleanup-return");
      }
    })();
    return closing;
  };
  return new Proxy(loading, {
    get(target, key) {
      if (key === "destroy") return destroy;
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
}
`,
      }),
    );
    const panel = await openRecordExtraction(page);
    const firstScore = panel.locator('[data-extract-field$="/rawScore"]').first();
    const originalScore = await firstScore.inputValue();
    assert.equal(originalScore, "90", "the first actual synthetic extraction completed");
    await firstScore.fill("91");
    await panel.locator("[data-extract-confirm]").first().check();
    await page.evaluate(() => {
      window.__extractionDisposalRace.armed = true;
    });
    await panel.getByRole("button", { name: "추출 취소", exact: true }).click();
    await page.waitForFunction(() => window.__extractionDisposalRace.held);
    assert.equal(
      await page.getByRole("region", { name: "학생부 추출 검토", exact: true }).count(),
      0,
    );
    assert.equal(await page.locator("[data-extract-field]").count(), 0);

    await page.getByRole("button", { name: "성적·활동 추출", exact: true }).click();
    const reopened = page.getByRole("region", { name: "학생부 추출 검토", exact: true });
    assert.equal(await reopened.locator("[data-extract-field]").count(), 0);
    await reopened.getByRole("combobox", { name: "교육과정", exact: true }).selectOption("2022");
    await reopened.getByRole("button", { name: "PDF 읽기", exact: true }).click();
    const waiting = reopened.getByText("이전 작업을 정리하는 중입니다. 잠시만 기다려 주세요.", {
      exact: true,
    });
    await waiting.waitFor({ state: "visible", timeout: 10000 });
    // The explicit waiting phase and held destroy gate are causal checkpoints.
    // Two animation frames observe that phase across UI commits; they are not
    // a claim to prove arbitrary async scheduling. Review of the real await
    // barrier complements this assertion. No timer sleep or network-idle wait.
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        }),
    );
    assert.equal(await waiting.isVisible(), true);
    assert.deepEqual(
      await page.evaluate(() => {
        const state = window.__extractionDisposalRace;
        return {
          held: state.held,
          released: state.released,
          cleanupReturned: state.cleanupReturned,
          actualDestroyed: state.actualDestroyed,
          documents: state.documents,
          startsBeforeCleanup: state.startsBeforeCleanup,
        };
      }),
      {
        held: true,
        released: false,
        cleanupReturned: false,
        actualDestroyed: 1,
        documents: 1,
        startsBeforeCleanup: 0,
      },
    );
    assert.equal(await reopened.locator("[data-extract-field]").count(), 0);
    await page.evaluate(() => window.__extractionDisposalRace.release());
    await page.waitForFunction(() => {
      const state = window.__extractionDisposalRace;
      return state.cleanupReturned && state.documents === 2;
    });
    await reopened.locator('[data-extract-field$="/rawScore"]').first().waitFor({ timeout: 30000 });
    await waiting.waitFor({ state: "hidden" });
    assert.equal(
      await reopened.locator('[data-extract-field$="/rawScore"]').first().inputValue(),
      originalScore,
      "the reopened candidate must not recover the cancelled 91-point edit",
    );
    assert.equal(await reopened.locator("[data-extract-confirm]").first().isChecked(), false);
    assert.equal(
      await reopened.getByRole("button", { name: "확인한 자료 반영", exact: true }).isDisabled(),
      true,
    );
    assert.equal(await reopened.getByRole("alert").count(), 0);
    assert.deepEqual(
      await page.evaluate(() => {
        const state = window.__extractionDisposalRace;
        return {
          documents: state.documents,
          startsBeforeCleanup: state.startsBeforeCleanup,
          firstDestroyedBeforeHold:
            state.events.indexOf("actual-destroy:1") < state.events.indexOf("held"),
          releasedBeforeCleanupReturn:
            state.events.indexOf("release") < state.events.indexOf("cleanup-return"),
          cleanupBeforeSecondStart:
            state.events.indexOf("cleanup-return") < state.events.indexOf("getDocument:2"),
        };
      }),
      {
        documents: 2,
        startsBeforeCleanup: 0,
        firstDestroyedBeforeHold: true,
        releasedBeforeCleanupReturn: true,
        cleanupBeforeSecondStart: true,
      },
    );
    assert.equal(
      u.requests.filter(
        (request) => request.path === "/api/trace/review" && request.method === "POST",
      ).length,
      0,
    );
    assert.equal((await f.store.get("review-data/" + student.student.id)).revision, 0);
    assert.deepEqual(u.errors, []);
  },
);

// Official Opus UI review: independent regressions, without changing earlier expectations.
test(
  "Opus UI regression: clearing an edited null field retains the extracted value state",
  { timeout: 90000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture();
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const panel = await openRecordExtraction(page);
    const math = panel
      .locator("fieldset")
      .filter({ has: page.locator("legend").filter({ hasText: "가상 수학" }) });
    const field = math.locator('[data-extract-field$="/stdDev"]');
    assert.equal(await field.inputValue(), "");
    const originalState = (
      await math.locator('[data-extract-confirm$="/stdDev"]').locator("..").innerText()
    ).match(/상태: ([a-z-]+)/)?.[1];
    assert.ok(["not-calculated", "not-applicable"].includes(originalState));
    await field.fill("12");
    await field.fill("");
    await confirmRecordExtraction(panel);
    await extractionReviewPost(page, () =>
      panel.getByRole("button", { name: "확인한 자료 반영", exact: true }).click(),
    );
    const saved = await new ReviewService(f.store, f.secret).view(f.admin, student.student.id);
    const row = saved.data.grades.find((item) => item.subject === "가상 수학");
    assert.equal(row.stdDev, null);
    assert.equal(
      row.valueStates.stdDev,
      originalState,
      "Clearing a temporary correction must preserve the source-derived null state",
    );
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Opus UI regression: teacher tables and evidence show distinct null value states",
  { timeout: 60000 },
  async (t) => {
    const { f, student, teacher } = await recordExtractionFixture();
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const { emptyReviewData } = await import("../../lib/trace/review-model.ts");
    const data = {
      ...emptyReviewData(),
      format: "TRACE-review-data-v2",
      sourceLabel: "TEST ONLY 상태 표시",
      sourceVersion: "opus-ui-states",
      grades: [
        {
          id: "opus-ui-grade",
          grade: 1,
          semester: 1,
          subject: "가상 상태 과목",
          subjectGroup: "수학",
          credits: 4,
          scale: "rank5",
          rank: null,
          achievement: "",
          rawScore: null,
          major: false,
          recommended: false,
          core: false,
          sourcePage: "1",
          subjectMean: null,
          stdDev: null,
          enrollmentCount: null,
          valueStates: {
            rank: "not-applicable",
            rawScore: "invalid",
            subjectMean: "not-calculated",
            stdDev: "missing",
            enrollmentCount: "not-applicable",
          },
        },
      ],
      attendance: [
        {
          grade: 1,
          schoolDays: 190,
          illness: null,
          unexcused: null,
          other: null,
          late: null,
          early: 0,
          missed: 0,
          note: "",
          valueStates: {
            illness: "invalid",
            unexcused: "not-calculated",
            other: "not-applicable",
            late: "missing",
          },
        },
      ],
    };
    await new ReviewService(f.store, f.secret).write(
      f.admin.id,
      crypto.randomUUID(),
      student.student.id,
      "saveData",
      { revision: 0, data },
    );
    const u = await ui(f, teacher.account),
      page = u.page;
    t.after(() => page.close());
    await openReview(u, "합성학생가");
    const gradeTable = page
      .locator("table")
      .filter({ has: page.locator("caption").filter({ hasText: "성적 원자료" }) });
    const gradeRow = gradeTable.getByRole("row").filter({ hasText: "가상 상태 과목" });
    await gradeRow.waitFor();
    const readCells = async (table, row, columns) => {
      const headers = await table.locator("thead th").allTextContents();
      const cells = row.locator("th, td");
      const result = {};
      for (const column of columns) {
        assert.ok(headers.includes(column), `Expected table column ${column}`);
        result[column] = (await cells.nth(headers.indexOf(column)).innerText()).trim();
      }
      return result;
    };
    const grades = await readCells(gradeTable, gradeRow, [
      "등급 / 성취도",
      "원점수",
      "과목평균",
      "표준편차",
      "수강자수",
    ]);
    const attendanceTable = page.getByRole("table", {
      name: "학년별 출결 원자료 · 결석은 일수, 지각·조퇴·결과는 횟수",
      exact: true,
    });
    const attendance = await readCells(attendanceTable, attendanceTable.locator("tbody tr"), [
      "질병 결석",
      "미인정 결석",
      "기타 결석",
      "지각",
    ]);
    await gradeRow.getByRole("button", { name: /근거 열기/ }).click();
    const dialog = page.getByRole("dialog");
    const details = dialog.getByRole("region", { name: "과목 성적 상세" });
    // The labelled section is exposed as a region; inspect visible primary metadata,
    // not the optional collapsed raw-value details.
    await details.waitFor();
    const evidence = {};
    for (const label of ["석차 등급", "원점수", "과목평균", "표준편차", "수강자수"])
      evidence[label] = (
        await details
          .locator("dl > div")
          .filter({ has: page.locator("dt").filter({ hasText: new RegExp(`^${label}$`) }) })
          .locator("dd")
          .innerText()
      ).trim();
    assert.deepEqual(
      { grades, attendance, evidence },
      {
        grades: {
          "등급 / 성취도": "해당 없음",
          원점수: "판독 불가",
          과목평균: "미산출",
          표준편차: "미기재",
          수강자수: "해당 없음",
        },
        attendance: {
          "질병 결석": "판독 불가",
          "미인정 결석": "미산출",
          "기타 결석": "해당 없음",
          지각: "미기재",
        },
        evidence: {
          "석차 등급": "해당 없음",
          원점수: "판독 불가",
          과목평균: "미산출",
          표준편차: "미기재",
          수강자수: "해당 없음",
        },
      },
    );
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Opus UI regression: disposing extraction releases the rendered source canvas",
  { timeout: 90000 },
  async (t) => {
    const { f } = await recordExtractionFixture();
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const panel = await openRecordExtraction(page);
    await page.waitForFunction(() => {
      const element = document.querySelector('[aria-label="학생부 추출 검토"] canvas');
      return element && element.width > 300 && element.height > 150;
    });
    const canvas = await panel.locator("canvas").elementHandle();
    assert.ok(await canvas.evaluate((element) => element.width * element.height > 0));
    await panel.getByRole("button", { name: "추출 취소", exact: true }).click();
    assert.equal(await panel.count(), 0);
    // The panel disappears immediately; bitmap release must wait for native
    // render settlement. Retaining this handle also rules out GC as the cleanup.
    await page.waitForFunction((element) => element.width === 0 && element.height === 0, canvas);
    assert.deepEqual(
      await canvas.evaluate((element) => ({ width: element.width, height: element.height })),
      { width: 0, height: 0 },
      "Disposed source pixels must be explicitly released before garbage collection",
    );
    await canvas.dispose();
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Opus UI regression: cancellation after a committed save cannot leave the portal at the old revision",
  { timeout: 90000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture();
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const review = new ReviewService(f.store, f.secret);
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const panel = await openRecordExtraction(page);
    await confirmRecordExtraction(panel);
    let markCommitted, release;
    const committed = new Promise((resolve) => {
      markCommitted = resolve;
    });
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    t.after(() => release());
    await page.route("**/api/trace/review", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const v = route.request().postDataJSON();
      const result = await review.write(f.admin.id, v.requestId, v.studentId, v.action, v.input);
      markCommitted();
      await gate;
      await route.fulfill({ status: 200, json: result });
    });
    const response = page.waitForResponse(
      (result) =>
        new URL(result.url()).pathname === "/api/trace/review" &&
        result.request().method() === "POST",
    );
    await panel.getByRole("button", { name: "확인한 자료 반영", exact: true }).click();
    await committed;
    assert.equal((await review.view(f.admin, student.student.id)).dataRevision, 1);
    const cancel = panel.getByRole("button", { name: "추출 취소", exact: true });
    // Both disabling cancellation and completing a cancelled in-flight save are
    // acceptable. The committed revision must reach the user without a manual reload.
    if (await cancel.isEnabled()) await cancel.click();
    const refreshed = page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname === "/api/trace/school" && request.method() === "GET",
      { timeout: 10000 },
    );
    release();
    assert.equal((await response).status(), 200);
    await refreshed;
    await page.getByRole("button", { name: "모의 서류평가", exact: true }).click();
    await page.getByText("자료 v1", { exact: true }).waitFor({ timeout: 10000 });
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Opus UI regression: restore success remains visible after the new revision loads",
  { timeout: 60000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture();
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const { emptyReviewData } = await import("../../lib/trace/review-model.ts");
    const review = new ReviewService(f.store, f.secret);
    for (const revision of [0, 1])
      await review.write(f.admin.id, crypto.randomUUID(), student.student.id, "saveData", {
        revision,
        data: {
          ...emptyReviewData(),
          sourceLabel: "TEST ONLY 복원",
          sourceVersion: `opus-ui-${revision + 1}`,
        },
      });
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    await openReview(u, "합성학생가");
    await page.getByText("자료 v2", { exact: true }).waitFor();
    await page.getByText("관리자 · 이전 자료 복원", { exact: true }).click();
    await page.getByRole("combobox", { name: "복원할 자료 판본", exact: true }).selectOption("1");
    await page
      .getByRole("checkbox", {
        name: "현재 판본 철회와 이전 자료 복원을 확인했습니다.",
        exact: true,
      })
      .check();
    await extractionReviewPost(page, () =>
      page.getByRole("button", { name: "이전 자료 복원", exact: true }).click(),
    );
    await page.getByText("자료 v3", { exact: true }).waitFor();
    const notice = page.getByRole("status").filter({
      hasText:
        "이전 자료를 새 판본으로 복원했습니다. 기존 평가·토론은 작성 당시 근거를 유지합니다.",
    });
    assert.equal(
      await notice.count(),
      1,
      "Restoring must leave a success notice after reloading the committed revision",
    );
    assert.equal(await notice.isVisible(), true);
    assert.equal((await review.view(f.admin, student.student.id)).dataRevision, 3);
    assert.deepEqual(u.errors, []);
  },
);

// Official r1 regressions. All records and PDF bytes are hand-authored fixtures.
// This helper satisfies the existing gates without assuming that they suffice.
async function confirmExistingExtractionGates(panel) {
  for (const attribute of ["data-extract-confirm", "data-extract-warning", "data-extract-sample"]) {
    const checks = panel.locator(`[${attribute}]`);
    if (attribute !== "data-extract-warning") assert.ok(await checks.count());
    for (const check of await checks.all()) await check.check();
  }
  await panel
    .getByRole("checkbox", { name: "대상 학생과 원문 신원 일치 확인", exact: true })
    .check();
}

function opusR1PriorGrade(id, grade) {
  return {
    id,
    grade,
    semester: 1,
    subject: "TEST ONLY 이전 과목",
    subjectGroup: "수학",
    credits: 4,
    scale: "rank5",
    rank: 2,
    achievement: "A",
    rawScore: 70,
    major: false,
    recommended: false,
    core: false,
    sourcePage: "1",
  };
}

test(
  "Opus UI r1 regression: restore approval expires when refreshed current data changes",
  { timeout: 60000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture();
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const { emptyReviewData } = await import("../../lib/trace/review-model.ts");
    const review = new ReviewService(f.store, f.secret);
    const write = (revision) =>
      review.write(f.admin.id, crypto.randomUUID(), student.student.id, "saveData", {
        revision,
        data: {
          ...emptyReviewData(),
          sourceLabel: "TEST ONLY",
          sourceVersion: `r1-${revision + 1}`,
        },
      });
    await write(0);
    await write(1);
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    await openReview(u, "합성학생가");
    await page.getByText("자료 v2", { exact: true }).waitFor();
    await page.getByText("관리자 · 이전 자료 복원", { exact: true }).click();
    await page.getByRole("combobox", { name: "복원할 자료 판본", exact: true }).selectOption("1");
    const confirmation = page.getByRole("checkbox", {
      name: "현재 판본 철회와 이전 자료 복원을 확인했습니다.",
      exact: true,
    });
    await confirmation.check();
    assert.equal(
      await page.getByRole("button", { name: "이전 자료 복원", exact: true }).isEnabled(),
      true,
    );
    await write(2);
    await page.getByRole("button", { name: "평가 자료 새로 불러오기", exact: true }).click();
    await page.getByText("자료 v3", { exact: true }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "이전 자료 복원", exact: true }).isDisabled(),
      true,
      "Approval of withdrawal of v2 must not authorize withdrawal of the refreshed v3",
    );
    assert.equal((await review.view(f.admin, student.student.id)).dataRevision, 3);
    assert.equal(
      u.requests.filter((r) => r.path === "/api/trace/review" && r.method === "POST").length,
      0,
    );
    const refreshedTarget = page.getByRole("combobox", { name: "복원할 자료 판본", exact: true });
    if (!(await refreshedTarget.isVisible()))
      await page.getByText("관리자 · 이전 자료 복원", { exact: true }).click();
    await refreshedTarget.selectOption("1");
    await confirmation.check();
    await extractionReviewPost(page, () =>
      page.getByRole("button", { name: "이전 자료 복원", exact: true }).click(),
    );
    await page.getByText("자료 v4", { exact: true }).waitFor();
    assert.equal((await review.view(f.admin, student.student.id)).dataRevision, 4);
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Opus UI r1 regression: extracting a nonempty kind cannot silently remove its prior rows",
  { timeout: 90000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture();
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const { emptyReviewData } = await import("../../lib/trace/review-model.ts");
    const review = new ReviewService(f.store, f.secret);
    await review.write(f.admin.id, crypto.randomUUID(), student.student.id, "saveData", {
      revision: 0,
      data: {
        ...emptyReviewData(),
        format: "TRACE-review-data-v2",
        sourceLabel: "TEST ONLY",
        sourceVersion: "prior-r1",
        grades: [opusR1PriorGrade("prior-year-two", 2), opusR1PriorGrade("prior-year-three", 3)],
      },
    });
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const panel = await openRecordExtraction(page);
    await confirmExistingExtractionGates(panel);
    assert.equal(
      await panel.getByRole("button", { name: "확인한 자료 반영", exact: true }).isDisabled(),
      true,
      "Candidate review does not acknowledge removal of the existing second/third-year rows",
    );
    assert.equal((await review.view(f.admin, student.student.id)).dataRevision, 1);
    assert.equal(
      u.requests.filter((r) => r.path === "/api/trace/review" && r.method === "POST").length,
      0,
    );
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Opus UI r1 regression: excluding a retained attendance row cannot erase a document blocker",
  { timeout: 90000 },
  async (t) => {
    const { f } = await recordExtractionFixture("synthetic-2022-inconsistent-attendance.pdf");
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    // This real synthetic PDF duplicates the 14 required attendance cells;
    // its second schoolDays is 0. PDF text and paint remain consistent, so
    // the real parser's document blocker can be tested without bypassing
    // the new text/paint coverage guard.
    const panel = await openRecordExtraction(page);
    const blocker = panel
      .getByRole("alert")
      .filter({ hasText: "반영 중단: INCONSISTENT_TOTAL · attendance/1" });
    assert.equal(
      await blocker.count(),
      1,
      "The real parser must emit the matching blocker before exclusion",
    );
    const attendance = panel
      .locator("fieldset")
      .filter({ has: page.locator('[data-extract-field="attendance/1/schoolDays"]') });
    assert.equal(
      await attendance.count(),
      1,
      "The earlier valid row must also remain in the candidate",
    );
    await confirmExistingExtractionGates(panel);
    assert.equal(
      await panel.getByRole("button", { name: "확인한 자료 반영", exact: true }).isDisabled(),
      true,
      "The independently emitted blocker must be the remaining save gate before exclusion",
    );
    await attendance.getByRole("button", { name: "이 행 제외", exact: true }).click();
    await confirmExistingExtractionGates(panel);
    assert.deepEqual(
      {
        blockerRetained: (await blocker.count()) === 1,
        saveBlocked: await panel
          .getByRole("button", { name: "확인한 자료 반영", exact: true })
          .isDisabled(),
      },
      { blockerRetained: true, saveBlocked: true },
      "Exclusion must not convert a document with a blocker into a saveable partial extraction",
    );
    assert.equal(
      u.requests.filter((r) => r.path === "/api/trace/review" && r.method === "POST").length,
      0,
    );
    assert.deepEqual(u.errors, []);
  },
);

test(
  "Opus UI r1 regression: activity list and evidence preserve semester and credits value-state labels",
  { timeout: 60000 },
  async (t) => {
    const { f, student, teacher } = await recordExtractionFixture();
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const { emptyReviewData } = await import("../../lib/trace/review-model.ts");
    const cases = [
      {
        id: "state-activity-one",
        subject: "가상 상태 과목 하나",
        semester: "invalid",
        credits: "not-calculated",
        semesterLabel: "판독 불가",
        creditsLabel: "미산출",
      },
      {
        id: "state-activity-two",
        subject: "가상 상태 과목 둘",
        semester: "missing",
        credits: "not-applicable",
        semesterLabel: "미기재",
        creditsLabel: "해당 없음",
      },
    ];
    await new ReviewService(f.store, f.secret).write(
      f.admin.id,
      crypto.randomUUID(),
      student.student.id,
      "saveData",
      {
        revision: 0,
        data: {
          ...emptyReviewData(),
          format: "TRACE-review-data-v2",
          sourceLabel: "TEST ONLY",
          sourceVersion: "activity-states-r1",
          activities: cases.map((row) => ({
            id: row.id,
            kind: "subject",
            grade: 1,
            semester: null,
            area: "",
            subject: row.subject,
            subjectGroup: "수학",
            credits: null,
            text: "TEST ONLY 합성 관찰",
            sourcePage: "1",
            valueStates: { semester: row.semester, credits: row.credits },
          })),
        },
      },
    );
    const u = await ui(f, teacher.account),
      page = u.page;
    t.after(() => page.close());
    await openReview(u, "합성학생가");
    await page.getByRole("tab", { name: "세특", exact: true }).click();
    const observed = [],
      expected = [];
    for (const row of cases) {
      const article = page
        .locator(".review-activity")
        .filter({ has: page.getByRole("heading", { name: row.subject, exact: true }) });
      await article.waitFor();
      const list = await article.locator(".review-section-heading span").innerText();
      await article.getByRole("button", { name: /근거 열기/ }).click();
      const dialog = page.getByRole("dialog");
      await dialog
        .getByRole("heading", { name: row.subject + " 세부능력 및 특기사항", exact: true })
        .waitFor();
      const metadata = (label) =>
        dialog
          .locator("dl > div")
          .filter({ has: page.locator("dt").filter({ hasText: new RegExp(`^${label}$`) }) })
          .locator("dd");
      observed.push({
        listSemester: list.includes(row.semesterLabel),
        listCredits: list.includes(row.creditsLabel),
        drawerSemester: (await metadata("학년·학기").innerText()).includes(row.semesterLabel),
        drawerCredits: (await metadata("이수 학점").innerText()).trim(),
      });
      expected.push({
        listSemester: true,
        listCredits: true,
        drawerSemester: true,
        drawerCredits: row.creditsLabel,
      });
      await dialog.getByRole("button", { name: "평가 근거 닫기", exact: true }).click();
    }
    assert.deepEqual(
      observed,
      expected,
      "Both surfaces must distinguish each explicit non-value state",
    );
    assert.deepEqual(u.errors, []);
  },
);
// Frozen removal-consent flow: all prior labels, one consent per kind and invalidation.
test(
  "removal pretest UI: prior labels and every kind checkbox permit acknowledged replacement",
  { timeout: 90000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture();
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const { emptyReviewData } = await import("../../lib/trace/review-model.ts");
    const review = new ReviewService(f.store, f.secret);
    await review.write(f.admin.id, crypto.randomUUID(), student.student.id, "saveData", {
      revision: 0,
      data: {
        ...emptyReviewData(),
        format: "TRACE-review-data-v2",
        sourceLabel: "TEST ONLY",
        sourceVersion: "removal-positive",
        grades: [opusR1PriorGrade("prior-two", 2), opusR1PriorGrade("prior-three", 3)],
        attendance: [
          {
            grade: 2,
            schoolDays: 190,
            illness: 0,
            unexcused: 0,
            other: 0,
            late: 0,
            early: 0,
            missed: 0,
            note: "",
          },
        ],
        activities: [
          {
            id: "prior-behavior",
            kind: "behavior",
            grade: 2,
            semester: null,
            area: "행동특성 및 종합의견",
            subject: "",
            subjectGroup: "",
            credits: null,
            text: "TEST ONLY 이전 관찰",
            sourcePage: "1",
            hours: null,
          },
        ],
      },
    });
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const panel = await openRecordExtraction(page);
    await confirmExistingExtractionGates(panel);
    const save = panel.getByRole("button", { name: "확인한 자료 반영", exact: true });
    for (const [kind, label, count] of [
      ["grades", "성적", 1],
      ["attendance", "출결", 1],
      ["activities", "활동", 1],
    ]) {
      const checks = panel.locator(`input[data-extract-removal-kind="${kind}"]`);
      assert.equal(await checks.count(), count, `${kind} has one grouped removal consent`);
      assert.equal(
        await panel
          .getByRole("checkbox", { name: new RegExp(`기존 ${label} 행 제외 확인`) })
          .count(),
        count,
      );
      for (const check of await checks.all()) {
        const text = await check.locator("..").innerText();
        assert.match(text, /[23]학년/, "Previous grade is visible in the confirmation label");
        if (kind === "grades") {
          assert.match(text, /2학년/);
          assert.match(text, /3학년/);
          assert.equal(
            (text.match(/TEST ONLY 이전 과목/g) || []).length,
            2,
            "Both prior grade rows remain visible",
          );
        }
        if (kind === "activities") assert.match(text, /행동특성 및 종합의견/);
      }
    }
    const checks = panel.locator("input[data-extract-removal-kind]");
    assert.equal(await checks.count(), 3, "Each affected kind requires exactly one checkbox");
    assert.equal(await save.isDisabled(), true);
    for (const check of (await checks.all()).slice(0, -1)) await check.check();
    assert.equal(await save.isDisabled(), true, "One remaining kind still requires consent");
    await checks.last().check();
    assert.equal(await save.isEnabled(), true);
    await extractionReviewPost(page, () => save.click());
    const saved = await review.view(f.admin, student.student.id);
    assert.equal(saved.dataRevision, 2);
    assert.ok(saved.data.grades.every((row) => !row.id.startsWith("prior-")));
    assert.ok(saved.data.attendance.every((row) => row.grade !== 2));
    assert.ok(saved.data.activities.every((row) => row.id !== "prior-behavior"));
    assert.deepEqual(u.errors, []);
  },
);

test(
  "removal pretest UI: candidate semantic change expires the whole prior removal consent set",
  { timeout: 90000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture();
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const { emptyReviewData } = await import("../../lib/trace/review-model.ts");
    const review = new ReviewService(f.store, f.secret);
    await review.write(f.admin.id, crypto.randomUUID(), student.student.id, "saveData", {
      revision: 0,
      data: {
        ...emptyReviewData(),
        format: "TRACE-review-data-v2",
        sourceLabel: "TEST ONLY",
        sourceVersion: "removal-invalidation",
        grades: [
          { ...opusR1PriorGrade("prior-math", 1), subject: "가상 수학" },
          opusR1PriorGrade("prior-two", 2),
        ],
      },
    });
    const u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const panel = await openRecordExtraction(page);
    await confirmExistingExtractionGates(panel);
    const checks = panel.locator('input[data-extract-removal-kind="grades"]');
    assert.equal(await checks.count(), 1, "Only the second-year prior row is initially removed");
    assert.match(await checks.first().locator("..").innerText(), /TEST ONLY 이전 과목/);
    assert.doesNotMatch(await checks.first().locator("..").innerText(), /가상 수학/);
    await checks.first().check();
    const save = panel.getByRole("button", { name: "확인한 자료 반영", exact: true });
    assert.equal(await save.isEnabled(), true);
    const subject = panel.locator('[data-extract-field$="/subject"]');
    let math;
    for (const input of await subject.all())
      if ((await input.inputValue()) === "가상 수학") {
        math = input;
        break;
      }
    assert.ok(math, "Synthetic math candidate exists before semantic mutation");
    await math.fill("TEST ONLY 새 과목");
    assert.equal(
      await checks.count(),
      1,
      "Changing semantic identity keeps one grouped checkbox for the changed removal set",
    );
    const changedLabel = await checks.first().locator("..").innerText();
    assert.match(changedLabel, /가상 수학/);
    assert.match(changedLabel, /TEST ONLY 이전 과목/);
    assert.match(changedLabel, /1학년/);
    assert.match(changedLabel, /2학년/);
    for (const check of await checks.all())
      assert.equal(await check.isChecked(), false, "Consent binds the exact prior-removal set");
    await confirmExistingExtractionGates(panel);
    assert.equal(
      await save.isDisabled(),
      true,
      "Reconfirming candidate fields cannot restore expired removal consent",
    );
    assert.equal((await review.view(f.admin, student.student.id)).dataRevision, 1);
    assert.equal(
      u.requests.filter((r) => r.path === "/api/trace/review" && r.method === "POST").length,
      0,
    );
    for (const check of await checks.all()) await check.check();
    assert.equal(await save.isEnabled(), true);
    await extractionReviewPost(page, () => save.click());
    assert.equal((await review.view(f.admin, student.student.id)).dataRevision, 2);
    assert.deepEqual(u.errors, []);
  },
);

// Second official-review follow-up: all staged sheet inputs participate in the
// same portal dirty guard. Explicit discard contract: "시트 입력 취소".
async function replacementSheetUI() {
  const f = await fixture();
  const old = await f.register("시트보호가상명부", "student", { number: "20307" });
  const calls = observeReplacements(f),
    u = await ui(f, f.admin),
    page = u.page;
  const replacement = await replacementPanel(page, "시트보호가상명부");
  await page.getByRole("button", { name: "모의 서류평가", exact: true }).click();
  await page.getByText("관리자 · 시트 양식과 자료 가져오기", { exact: true }).click();
  const sheet = page.locator("details.review-import");
  return { f, old, calls, u, page, replacement, sheet };
}
async function syntheticSheetCSV() {
  const { reviewSheetTemplate } = await import("../../lib/trace/review-sheets.ts");
  return reviewSheetTemplate("grades") + "1,1,가상 수학,수학,4,5등급제,2,A,90,예,예,예,2\r\n";
}
async function assertSheetDraftBlocks(x, timing) {
  const before = structuredClone(x.f.store.rows);
  const guard = x.page.getByRole("alert").filter({ hasText: /미저장|저장하지 않은|작성 중/ });
  if (timing === "before preview") {
    await x.replacement.getByLabel("새 학생 이름", { exact: true }).fill("새가상명부");
    await x.replacement.getByRole("button", { name: "교체 미리보기", exact: true }).click();
    assert.equal(
      await x.replacement.getByLabel("명부 교체 확인 문구", { exact: true }).count(),
      0,
      "A staged sheet must block replacement preview",
    );
  } else {
    const settled = Promise.race([guard.waitFor({ timeout: 3000 }), replacementResponse(x.page)]);
    await x.replacement
      .getByRole("button", { name: "이전 명부 보관 후 새 명부 만들기", exact: true })
      .click();
    await settled;
  }
  assert.equal(x.calls.length, 0, "Sheet staging must block the POST before any replacement write");
  assert.equal(await guard.isVisible(), true);
  assert.deepEqual(x.f.store.rows, before);
  assert.equal((await x.f.service.directory()).value.students[0].id, x.old.student.id);
}

for (const timing of ["before preview", "after preview"])
  test(`replacement sheet guard preserves checked CSV ${timing}`, { timeout: 60000 }, async () => {
    const x = await replacementSheetUI();
    try {
      if (timing === "after preview") await replacementPreview(x.replacement);
      const csv = await syntheticSheetCSV();
      await x.sheet.getByLabel("CSV 내용", { exact: true }).fill(csv);
      await x.sheet.getByRole("button", { name: "형식 검사와 미리보기", exact: true }).click();
      await x.sheet.getByRole("status").filter({ hasText: "형식 검사 완료: 1행" }).waitFor();
      await assertSheetDraftBlocks(x, timing);
      // textarea.value normalizes CRLF/CR to LF; compare all content in that DOM form.
      assert.equal(
        await x.sheet.getByLabel("CSV 내용", { exact: true }).inputValue(),
        csv.replace(/\r\n?/g, "\n"),
      );
      assert.equal(
        await x.sheet.getByRole("status").filter({ hasText: "형식 검사 완료: 1행" }).isVisible(),
        true,
      );
      assert.deepEqual(x.u.errors, []);
    } finally {
      await x.page.close();
    }
  });

test(
  "replacement sheet guard covers each metadata-only edit before and after preview",
  { timeout: 60000 },
  async () => {
    for (const timing of ["before preview", "after preview"])
      for (const label of ["자료 출처", "자료 버전", "주요·권장·핵심과목 분류 기준"]) {
        const x = await replacementSheetUI();
        try {
          if (timing === "after preview") await replacementPreview(x.replacement);
          const value = "보존할 가상 시트 메타정보";
          await x.sheet.getByLabel(label, { exact: true }).fill(value);
          assert.equal(await x.sheet.getByLabel("CSV 내용", { exact: true }).inputValue(), "");
          await assertSheetDraftBlocks(x, timing);
          assert.equal(await x.sheet.getByLabel(label, { exact: true }).inputValue(), value);
          assert.deepEqual(x.u.errors, []);
        } finally {
          await x.page.close();
        }
      }
  },
);

test(
  "replacement sheet guard clears only after explicit discard or successful sheet save",
  { timeout: 60000 },
  async () => {
    const x = await replacementSheetUI();
    try {
      const csv = await syntheticSheetCSV();
      await x.sheet.getByLabel("자료 출처", { exact: true }).fill("취소할 가상 출처");
      await x.sheet.getByLabel("CSV 내용", { exact: true }).fill(csv);
      await x.sheet.getByRole("button", { name: "형식 검사와 미리보기", exact: true }).click();
      const discard = x.sheet.getByRole("button", { name: "시트 입력 취소", exact: true });
      assert.equal(await discard.count(), 1, "Staged sheet inputs need an explicit discard action");
      await discard.click();
      assert.equal(await x.sheet.getByLabel("CSV 내용", { exact: true }).inputValue(), "");
      assert.equal(await x.sheet.getByLabel("자료 출처", { exact: true }).inputValue(), "");
      assert.equal(
        await x.sheet.getByRole("status").filter({ hasText: "형식 검사 완료" }).count(),
        0,
      );
      await replacementPreview(x.replacement);
      assert.equal(
        await x.replacement.getByLabel("명부 교체 확인 문구", { exact: true }).isVisible(),
        true,
      );
      assert.equal(x.calls.length, 0);
      await x.replacement.getByRole("button", { name: "다시 준비", exact: true }).click();
      await x.sheet.getByLabel("자료 출처", { exact: true }).fill("저장할 가상 출처");
      await x.sheet.getByLabel("자료 버전", { exact: true }).fill("가상 버전");
      await x.sheet.getByLabel("CSV 내용", { exact: true }).fill(csv);
      await x.sheet.getByRole("button", { name: "형식 검사와 미리보기", exact: true }).click();
      await x.sheet
        .getByLabel("자료·대상 학생·교체 범위와 교사 전용 공개 범위를 확인했습니다.")
        .check();
      await x.sheet.getByRole("button", { name: "검토한 시트 반영", exact: true }).click();
      await x.sheet.getByRole("status").filter({ hasText: "자료를 반영했습니다." }).waitFor();
      assert.equal((await x.f.store.get("review-data/" + x.old.student.id)).value.grades.length, 1);
      assert.equal(await x.sheet.getByLabel("CSV 내용", { exact: true }).inputValue(), "");
      await replacementPreview(x.replacement);
      assert.equal(
        await x.replacement.getByLabel("명부 교체 확인 문구", { exact: true }).isVisible(),
        true,
      );
      assert.equal(
        x.calls.length,
        0,
        "Preparing a preview after saving must not itself replace the student",
      );
      assert.deepEqual(x.u.errors, []);
    } finally {
      await x.page.close();
    }
  },
);

test(
  "replacement sheet guard disables CSV and metadata inputs while portal mutation is pending",
  { timeout: 60000 },
  async () => {
    const x = await replacementSheetUI();
    let release, entered;
    const hold = new Promise((resolve) => {
      release = resolve;
    });
    const started = new Promise((resolve) => {
      entered = resolve;
    });
    const original = x.f.service.write.bind(x.f.service);
    x.f.service.write = async (...args) => {
      if (args[2] === "replaceLegacyTestStudent") {
        entered();
        await hold;
      }
      return original(...args);
    };
    let response;
    try {
      await replacementPreview(x.replacement);
      response = replacementResponse(x.page);
      await x.replacement
        .getByRole("button", { name: "이전 명부 보관 후 새 명부 만들기", exact: true })
        .click();
      await started;
      for (const label of [
        "CSV 내용",
        "시트 CSV 파일",
        "자료 출처",
        "자료 버전",
        "주요·권장·핵심과목 분류 기준",
        "가져올 시트 종류",
      ])
        assert.equal(
          await x.sheet.getByLabel(label, { exact: true }).isDisabled(),
          true,
          `${label} must respect portal busy`,
        );
      release();
      assert.equal((await response).status(), 200);
      await x.page.getByRole("heading", { name: "새가상명부의 연구 공간", exact: true }).waitFor();
      assert.equal(x.calls.length, 1);
      assert.deepEqual(x.u.errors, []);
    } finally {
      release();
      if (response) await response.catch(() => {});
      await x.page.close();
    }
  },
);

// Login reliability: synthetic requests only; virtual time controls the 8s/45s contract.
async function reliabilityLogin(t, { heldPost = false, finishStatus = 200 } = {}) {
  const page = await browser.newPage(),
    state = { posts: 0, gets: 0, held: null, errors: [], logs: [] };
  t.after(() => page.close());
  page.on("pageerror", (error) => state.errors.push(error.message));
  page.on("console", (message) => state.logs.push(message.text()));
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await page.route("**/api/trace/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/trace/auth/finish") {
      state.posts++;
      if (heldPost) {
        state.held = route;
        return;
      }
      return route.fulfill({
        status: finishStatus,
        json: finishStatus === 200 ? { ok: true } : { error: "인증키가 올바르지 않습니다." },
      });
    }
    state.gets++;
    return route.fulfill({ status: 401, json: { error: "로그인이 필요합니다." } });
  });
  await page.goto(baseURL + "/school?verify=teacher");
  const key = page.getByLabel("인증키", { exact: true }),
    link = page.getByRole("link", { name: "1. Google 계정 확인", exact: true });
  await key.waitFor();
  async function submit() {
    await key.fill("synthetic-reliability-key");
    await page.getByRole("button", { name: "로그인", exact: true }).click();
    await page.getByRole("button", { name: "확인 중…", exact: true }).waitFor();
    // The route callback is observed before advancing the request deadline.
    for (let n = 0; n < 100 && !state.posts; n++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(state.posts, 1);
  }
  return { page, key, link, state, submit };
}

test(
  "login reliability: Google return focuses the real key input and instructions remain plain and associated",
  { timeout: 60000 },
  async (t) => {
    const { page, key } = await reliabilityLogin(t);
    assert.equal(await key.evaluate((input) => document.activeElement === input), true);
    assert.equal(await page.getByText("인증키를 입력해 주세요.", { exact: true }).count(), 0);
    await page.goto(baseURL + "/school");
    const guidance = page
      .getByRole("status")
      .filter({ hasText: "먼저 '1. Google 계정 확인'을 진행하세요" });
    await guidance.waitFor();
    const guidanceId = await guidance.getAttribute("id");
    assert.ok(guidanceId, "unverified guidance must be associated with a real control");
    const associated = await page
      .locator("[aria-describedby]")
      .evaluateAll(
        (controls, id) =>
          controls.some((control) =>
            (control.getAttribute("aria-describedby") || "").split(/\s+/).includes(id),
          ),
        guidanceId,
      );
    assert.equal(associated, true);
    const style = await guidance.evaluate((element) => {
      const s = getComputedStyle(element);
      return { background: s.backgroundColor, border: s.borderTopWidth };
    });
    assert.equal(style.background, "rgba(0, 0, 0, 0)");
    assert.equal(style.border, "0px");
  },
);

test(
  "login reliability: busy key remains readonly and focusable and Google navigation explains its lock",
  { timeout: 60000 },
  async (t) => {
    const { page, key, link, state, submit } = await reliabilityLogin(t, { heldPost: true });
    await submit();
    assert.equal(await key.isDisabled(), false);
    assert.equal(await key.evaluate((input) => input.readOnly), true);
    await key.focus();
    assert.equal(await key.evaluate((input) => document.activeElement === input), true);
    assert.equal(await key.inputValue(), "synthetic-reliability-key");
    assert.equal(await link.getAttribute("aria-disabled"), "true");
    const descriptionIds = ((await link.getAttribute("aria-describedby")) || "")
      .split(/\s+/)
      .filter(Boolean);
    assert.ok(descriptionIds.length);
    let explanation = "";
    for (const id of descriptionIds) {
      const description = page.locator("[id=" + JSON.stringify(id) + "]");
      assert.equal(await description.isVisible(), true);
      explanation += await description.innerText();
    }
    assert.match(explanation, /로그인|확인/);
    assert.notEqual(await link.evaluate((element) => getComputedStyle(element).cursor), "pointer");
    const url = page.url();
    await link.click({ force: true });
    assert.equal(page.url(), url);
    await key.press("Enter");
    await page.clock.runFor(1000);
    assert.equal(state.posts, 1);
  },
);

test(
  "login reliability: eight seconds exposes a delayed status while preserving the 45 second deadline",
  { timeout: 60000 },
  async (t) => {
    const { page, key, submit } = await reliabilityLogin(t, { heldPost: true });
    await submit();
    const before = await page.getByRole("status").allTextContents();
    await page.clock.runFor(8000);
    const after = await page.getByRole("status").allTextContents();
    assert.notDeepEqual(
      after,
      before,
      "8 seconds must expose an accessible delayed-request status",
    );
    assert.match(after.join(" "), /지연|오래|시간|기다/);
    assert.equal(
      await page.getByRole("button", { name: "확인 중…", exact: true }).isDisabled(),
      true,
    );
    assert.equal(await key.inputValue(), "synthetic-reliability-key");
    await page.clock.runFor(36999);
    assert.equal(
      await page.getByRole("alert").filter({ hasText: "결과를 알 수 없습니다" }).count(),
      0,
    );
    await page.clock.runFor(1);
    await page
      .getByRole("alert")
      .filter({ hasText: "결과를 알 수 없습니다" })
      .waitFor({ timeout: 1500 });
  },
);

test(
  "login reliability: a stalled POST releases at 45 seconds without replay and ignores late success",
  { timeout: 60000 },
  async (t) => {
    const { page, key, link, state, submit } = await reliabilityLogin(t, { heldPost: true });
    await submit();
    await page.clock.runFor(45000);
    const alert = page.getByRole("alert").filter({ hasText: "결과를 알 수 없습니다" });
    await alert.waitFor({ timeout: 1500 });
    assert.equal(await page.getByRole("button", { name: "로그인", exact: true }).isEnabled(), true);
    assert.equal(await key.evaluate((input) => input.readOnly), false);
    assert.equal(await key.inputValue(), "synthetic-reliability-key");
    assert.notEqual(await link.getAttribute("aria-disabled"), "true");
    const gets = state.gets;
    await state.held.fulfill({ status: 200, json: { ok: true } }).catch(() => {});
    await page.clock.runFor(90000);
    assert.equal(state.posts, 1);
    assert.equal(state.gets, gets, "late success must not trigger the authenticated status load");
    assert.equal(
      await page.getByRole("heading", { name: "등록된 계정으로 접속", exact: true }).count(),
      1,
    );
    assert.equal(await alert.count(), 1);
    assert.equal(
      state.logs.some((text) => text.includes("synthetic-reliability-key")),
      false,
    );
    assert.equal(
      await page.evaluate(() =>
        JSON.stringify({ ...localStorage, ...sessionStorage }).includes(
          "synthetic-reliability-key",
        ),
      ),
      false,
    );
    assert.deepEqual(state.errors, []);
  },
);

test(
  "login reliability: a stalled POST body shares the same 45 second deadline",
  { timeout: 60000 },
  async (t) => {
    const { page, key } = await reliabilityLogin(t);
    await page.evaluate(() => {
      const original = window.fetch;
      window.__reliabilityPosts = 0;
      window.fetch = (url, init) => {
        if (String(url).includes("/api/trace/auth/finish")) {
          window.__reliabilityPosts++;
          window.__reliabilitySignal = init.signal;
          return Promise.resolve(new Response(new ReadableStream({ start() {} }), { status: 200 }));
        }
        return original(url, init);
      };
    });
    await key.fill("synthetic-body-key");
    await page.getByRole("button", { name: "로그인", exact: true }).click();
    await page.getByRole("button", { name: "확인 중…", exact: true }).waitFor();
    await page.clock.runFor(45000);
    await page
      .getByRole("alert")
      .filter({ hasText: "결과를 알 수 없습니다" })
      .waitFor({ timeout: 1500 });
    assert.equal(await key.inputValue(), "synthetic-body-key");
    assert.equal(await page.evaluate(() => window.__reliabilityPosts), 1);
    assert.equal(await page.evaluate(() => window.__reliabilitySignal.aborted), true);
  },
);

test(
  "login reliability: a definite 401 preserves the key and does not become timeout or success",
  { timeout: 60000 },
  async (t) => {
    const { page, key, state } = await reliabilityLogin(t, { finishStatus: 401 });
    await key.fill("synthetic-rejected-key");
    const gets = state.gets;
    await page.getByRole("button", { name: "로그인", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "인증키가 올바르지 않습니다." }).waitFor();
    assert.equal(await key.inputValue(), "synthetic-rejected-key");
    assert.equal(await page.getByRole("button", { name: "로그인", exact: true }).isEnabled(), true);
    await page.clock.runFor(90000);
    assert.equal(await page.getByText("결과를 알 수 없습니다", { exact: false }).count(), 0);
    assert.equal(state.posts, 1);
    assert.equal(state.gets, gets);
    assert.equal(
      await page.getByRole("heading", { name: "등록된 계정으로 접속", exact: true }).count(),
      1,
    );
  },
);

test(
  "login reliability: a stalled status GET is bounded and only an explicit retry starts another request",
  { timeout: 60000 },
  async (t) => {
    const page = await browser.newPage();
    t.after(() => page.close());
    let gets = 0,
      held;
    await page.clock.install();
    await page.clock.pauseAt(new Date());
    await page.route("**/api/trace/school**", (route) => {
      gets++;
      held = route;
    });
    await page.goto(baseURL + "/school");
    await page.getByText("접속 상태를 확인하고 있습니다.", { exact: true }).waitFor();
    await page.clock.runFor(45000);
    await page
      .getByRole("alert")
      .filter({ hasText: "결과를 알 수 없습니다" })
      .waitFor({ timeout: 1500 });
    assert.equal(gets, 1);
    const f = await fixture();
    await held.fulfill({ status: 200, json: await f.service.view(f.admin) }).catch(() => {});
    await page.clock.runFor(90000);
    assert.equal(await page.getByRole("button", { name: "로그아웃", exact: true }).count(), 0);
    assert.equal(gets, 1);
    await page.getByRole("button", { name: "접속 상태 다시 확인", exact: true }).click();
    for (let n = 0; n < 100 && gets < 2; n++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(gets, 2);
  },
);

test(
  "portfolio round trip: student records, teacher draft and publication, student revision, print and withdrawal",
  { timeout: 90000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상포트폴리오학생"),
      t = await f.register("가상포트폴리오교사", "teacher");
    await f.group([t], [s]);
    const student = await ui(f, s.account),
      page = student.page;
    await page
      .getByRole("button", { name: /가상포트폴리오학생/ })
      .click({ timeout: 15000 })
      .catch(async (error) => {
        await page.screenshot({
          path: resolve(root, "work/p1-review/portfolio-failure.png"),
          fullPage: true,
        });
        await writeFile(
          resolve(root, "work/p1-review/portfolio-failure.txt"),
          await page.locator("body").innerText(),
        );
        throw error;
      });
    for (const [kind, title, body] of [
      ["plan", "가상 탐구 계획", "온도 조건을 비교한다."],
      ["activity", "가상 탐구 활동", "반복 측정 결과를 기록한다."],
      ["reflection", "가상 탐구 성찰", "대조군을 추가할 필요가 있다."],
    ]) {
      await page.locator("form.trace-card select").first().selectOption(kind);
      await page.getByLabel("제목", { exact: true }).fill(title);
      await page.locator("textarea[name=body]").fill(body);
      await page.getByRole("button", { name: "저장", exact: true }).click();
      await page
        .locator(".trace-student-portfolio")
        .getByRole("heading", { name: title, exact: true })
        .waitFor();
    }
    const teacher = await ui(f, t.account),
      tp = teacher.page;
    await tp.getByRole("button", { name: /가상포트폴리오학생/ }).click();
    await tp.locator("form.trace-card select").first().selectOption("feedback");
    await tp.getByLabel("제목", { exact: true }).fill("가상 교사 의견");
    await tp.locator("textarea[name=body]").fill("대조군을 계획에 명시하세요.");
    await tp.getByRole("button", { name: "저장", exact: true }).click();
    await tp.getByRole("heading", { name: "가상 교사 의견", exact: true }).waitFor();
    assert.equal((await f.service.portfolio(s.account, s.student.id)).entries.length, 3);
    await tp.getByRole("button", { name: "수정", exact: true }).click();
    await tp.locator("form.trace-card select").last().selectOption("published");
    await tp.getByRole("button", { name: "저장", exact: true }).click();
    await page.reload();
    await page
      .getByRole("button", { name: /가상포트폴리오학생/ })
      .click({ timeout: 15000 })
      .catch(async (error) => {
        await page.screenshot({
          path: resolve(root, "work/p1-review/portfolio-failure.png"),
          fullPage: true,
        });
        await writeFile(
          resolve(root, "work/p1-review/portfolio-failure.txt"),
          await page.locator("body").innerText(),
        );
        throw error;
      });
    await page
      .locator(".trace-student-portfolio")
      .getByRole("heading", { name: "가상 교사 의견", exact: true })
      .waitFor();
    const activity = page
      .locator("article.trace-entry")
      .filter({ has: page.getByRole("heading", { name: "가상 탐구 활동", exact: true }) })
      .filter({ has: page.getByRole("button", { name: "수정", exact: true }) });
    await activity.getByRole("button", { name: "수정", exact: true }).click();
    await page.locator("textarea[name=body]").fill("대조군을 포함해 반복 측정했다.");
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await page
      .locator(".trace-student-portfolio")
      .getByText("대조군을 포함해 반복 측정했다.", { exact: true })
      .waitFor();
    await page.evaluate(() => {
      window.__printCalled = false;
      window.print = () => {
        window.__printCalled = true;
      };
    });
    await page.getByRole("button", { name: "포트폴리오 인쇄", exact: true }).click();
    await page.waitForFunction(() => window.__printCalled === true);
    await mkdir(resolve(root, "work/p1-review"), { recursive: true });
    await page
      .locator(".trace-student-portfolio")
      .screenshot({ path: resolve(root, "work/p1-review/portfolio-browser.png") });
    await tp.getByRole("button", { name: "수정", exact: true }).click();
    await tp.locator("form.trace-card select").last().selectOption("withdrawn");
    await tp.getByRole("button", { name: "저장", exact: true }).click();
    await page.reload();
    await page
      .getByRole("button", { name: /가상포트폴리오학생/ })
      .click({ timeout: 15000 })
      .catch(async (error) => {
        await page.screenshot({
          path: resolve(root, "work/p1-review/portfolio-failure.png"),
          fullPage: true,
        });
        await writeFile(
          resolve(root, "work/p1-review/portfolio-failure.txt"),
          await page.locator("body").innerText(),
        );
        throw error;
      });
    await page.getByRole("heading", { name: "내 포트폴리오", exact: true }).waitFor();
    assert.equal(
      (await page.locator(".trace-student-portfolio").innerText()).includes("가상 교사 의견"),
      false,
    );
    assert.deepEqual(student.errors, []);
    assert.deepEqual(teacher.errors, []);
    await page.close();
    await tp.close();
  },
);

test(
  "portfolio frozen synthetic grades render a labelled graph and table without a student grade API",
  { timeout: 60000 },
  async () => {
    const page = await browser.newPage();
    const api = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/trace")) api.push(request.url());
    });
    await page.goto(baseURL + "/portfolio-grade-check");
    await page.getByRole("heading", { name: /가상 성적/ }).waitFor();
    assert.match(await page.locator("body").innerText(), /실제 학생 성적 아님/);
    assert.match(await page.locator("table").innerText(), /3.2/);
    assert.equal(await page.locator("svg").count(), 1);
    assert.deepEqual(api, []);
    await page.screenshot({
      path: resolve(root, "work/p1-review/synthetic-grade-browser.png"),
      fullPage: true,
    });
    await page.close();
  },
);

test(
  "portfolio limit response explains 300 records and does not offer an ineffective retry",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상한도학생"),
      u = await ui(f, s.account),
      page = u.page;
    await page.route("**/api/trace/portfolio?*", (route) =>
      route.fulfill({ status: 413, json: { error: "포트폴리오는 300건까지 출력할 수 있습니다." } }),
    );
    await page.getByRole("button", { name: /가상한도학생/ }).click();
    const alert = page.getByRole("alert").filter({ hasText: "300건" });
    await alert.waitFor();
    assert.equal(
      await alert.locator("..").getByRole("button", { name: "다시 불러오기", exact: true }).count(),
      0,
    );
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "P2 grades: administrator publishes weighted grades and student sees identical portfolio projection",
  { timeout: 90000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상성적학생");
    await f.store.commit({
      id: crypto.randomUUID(),
      changes: [
        {
          key: "review-data/" + s.student.id,
          revision: 0,
          value: {
            format: "TRACE-review-data-v1",
            sourceLabel: "PRIVATE_SOURCE",
            sourceVersion: "v1",
            courseBasis: "가상",
            attendance: [],
            activities: [],
            grades: [2, 4].map((rank, i) => ({
              id: "g" + i,
              grade: 1,
              semester: 1,
              subject: "가상수학" + i,
              subjectGroup: "수학",
              credits: i ? 1 : 3,
              creditUnit: "credit",
              scale: "rank5",
              rank,
              achievement: "A",
              rawScore: 90,
              major: true,
              recommended: false,
              core: false,
              sourcePage: "PRIVATE_SOURCE",
            })),
          },
        },
      ],
    });
    const admin = await ui(f, f.admin);
    await admin.page.getByRole("button", { name: /가상성적학생/ }).click();
    await admin.page.getByRole("checkbox", { name: /과목별 성적과 제외 과목/ }).check();
    await admin.page.getByRole("button", { name: "검수한 성적 발행", exact: true }).click();
    await admin.page.getByRole("button", { name: "성적 공개 철회", exact: true }).waitFor();
    const student = await ui(f, s.account),
      page = student.page;
    await page.getByRole("button", { name: /가상성적학생/ }).click();
    await page
      .locator(".trace-student-portfolio")
      .getByText("2.50", { exact: true })
      .first()
      .waitFor();
    assert.equal((await page.locator("body").innerText()).includes("PRIVATE_SOURCE"), false);
    assert.equal(
      await page.getByRole("button", { name: "검수한 성적 발행", exact: true }).count(),
      0,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
    );
    assert.deepEqual(student.errors, []);
    const portfolio = page.locator(".trace-student-portfolio");
    assert.match(await portfolio.locator("svg > title").textContent(), /성적/);
    assert.match(await portfolio.locator("svg").textContent(), /2\.50/);
    await mkdir(resolve(root, "work/p2-review"), { recursive: true });
    await portfolio.screenshot({ path: resolve(root, "work/p2-review/grades-browser.png") });
    await page.emulateMedia({ media: "print" });
    const pdfBytes = await page.pdf({ format: "A4", printBackground: true });
    await writeFile(resolve(root, "work/p2-review/grades-portfolio.pdf"), pdfBytes);
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const loading = getDocument({ data: new Uint8Array(pdfBytes), useSystemFonts: true });
    const pdf = await loading.promise;
    let printed = "";
    for (let i = 1; i <= pdf.numPages; i++)
      printed += (await (await pdf.getPage(i)).getTextContent()).items.map((x) => x.str).join(" ");
    assert.match(printed, /2\.50/);
    assert.equal(printed.includes("PRIVATE_SOURCE"), false);
    await loading.destroy();
    await page.emulateMedia({ media: "screen" });
    for (const status of [401, 403, 409, 503]) {
      await page.evaluate(() => {
        window.__printCalled = false;
        window.print = () => {
          window.__printCalled = true;
        };
      });
      await page.route(
        "**/api/trace/portfolio?*",
        (route) => route.fulfill({ status, json: { error: "가상 실패" } }),
        { times: 1 },
      );
      await page.getByRole("button", { name: "포트폴리오 인쇄", exact: true }).click();
      await page
        .getByRole("alert")
        .filter({ hasText: "인쇄 전 공개 자료를 확인하지 못했습니다." })
        .waitFor();
      assert.equal(await page.locator(".trace-student-portfolio").count(), 0);
      assert.equal(await page.evaluate(() => window.__printCalled), false);
      await page.getByRole("button", { name: "다시 불러오기", exact: true }).click();
      await page
        .locator(".trace-student-portfolio")
        .getByText("2.50", { exact: true })
        .first()
        .waitFor();
    }
    await admin.page.getByRole("button", { name: "성적 공개 철회", exact: true }).click();
    await admin.page.getByText("현재 공개된 성적이 없습니다.", { exact: true }).waitFor();
    await page.evaluate(() => {
      window.__printCalled = false;
      window.print = () => {
        window.__printCalled = true;
      };
    });
    await page.getByRole("button", { name: "포트폴리오 인쇄", exact: true }).click();
    await page
      .getByText(
        "공개 자료가 변경되었습니다. 갱신된 내용을 검토한 뒤 인쇄 버튼을 다시 눌러 주세요.",
        { exact: true },
      )
      .waitFor();
    assert.equal(await page.evaluate(() => window.__printCalled), false);
    await page.reload();
    await page.getByRole("button", { name: /가상성적학생/ }).click();
    await page
      .locator(".trace-student-portfolio")
      .getByText("성적 자료는 아직 공개되지 않았습니다.", { exact: true })
      .waitFor();
  },
);

async function seedP2PublishedGrade(f, student, subject) {
  const { StudentGradeService } = await import("../../lib/trace/student-grade-service.ts");
  const key = "review-data/" + student.student.id;
  const prior = await f.store.get(key);
  await f.store.commit({
    id: crypto.randomUUID(),
    changes: [
      {
        key,
        revision: prior.revision,
        value: {
          format: "TRACE-review-data-v1",
          sourceLabel: "SYNTHETIC_ONLY",
          sourceVersion: "synthetic-v1",
          courseBasis: "가상",
          attendance: [],
          activities: [],
          grades: [
            {
              id: "synthetic-grade",
              grade: 1,
              semester: 1,
              subject,
              subjectGroup: "수학",
              credits: 3,
              creditUnit: "credit",
              scale: "rank5",
              rank: 2,
              achievement: "A",
              rawScore: 90,
              major: false,
              recommended: false,
              core: false,
              sourcePage: "SYNTHETIC_ONLY",
            },
          ],
        },
      },
    ],
  });
  const grades = new StudentGradeService(f.store);
  const managed = await grades.manage(f.admin, student.student.id);
  await grades.write(f.admin, student.student.id, crypto.randomUUID(), {
    action: "publish",
    confirmed: true,
    dataRevision: managed.dataRevision,
    publicationRevision: managed.publicationRevision,
  });
  return grades;
}
function p2Deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

for (const heldKind of ["public", "manage"]) {
  test(
    `P2 grades race: late ${heldKind} A response cannot restore A after selecting B`,
    { timeout: 60000 },
    async () => {
      const f = await fixture();
      const a = await f.register("가상지연학생A", "student", { number: "10101" });
      const b = await f.register("가상지연학생B", "student", { number: "10102" });
      const grades = await seedP2PublishedGrade(f, a, "지연A전용과목");
      await seedP2PublishedGrade(f, b, "현재B전용과목");
      const u = await ui(f, f.admin),
        page = u.page;
      const captured = p2Deferred(),
        release = p2Deferred(),
        delivered = p2Deferred();
      await page.route("**/api/trace/student-grades?*", async (route) => {
        const url = new URL(route.request().url());
        if (
          url.searchParams.get("student") !== a.student.id ||
          (url.searchParams.get("manage") === "true") !== (heldKind === "manage")
        )
          return route.fallback();
        const data =
          heldKind === "manage"
            ? await grades.manage(f.admin, a.student.id)
            : await grades.view(f.admin, a.student.id);
        captured.resolve();
        await release.promise;
        try {
          await route.fulfill({ status: 200, json: data });
        } catch {
          /* Selected scope already canceled this HTTP request. */
        }
        delivered.resolve();
      });
      try {
        await page.getByRole("button", { name: /가상지연학생A/ }).click();
        await captured.promise;
        await page.getByRole("button", { name: "전체 목록", exact: true }).click();
        await page.getByRole("button", { name: /가상지연학생B/ }).click();
        const panel = page.locator(".trace-student-grades");
        await panel
          .getByRole("rowheader", { name: "현재B전용과목", exact: true })
          .first()
          .waitFor();
        release.resolve();
        await delivered.promise;
        await page.evaluate(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
        );
        assert.equal(await panel.getByText("지연A전용과목", { exact: true }).count(), 0);
        assert.ok((await panel.innerText()).includes("현재B전용과목"));
        assert.equal(
          await panel.getByRole("checkbox", { name: /과목별 성적과 제외 과목/ }).isChecked(),
          false,
        );
        assert.deepEqual(u.errors, []);
      } finally {
        release.resolve();
        await page.close();
      }
    },
  );
}

test(
  "P2 portfolio race: held print verification is discarded after record refresh",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상인쇄지연학생");
    await seedP2PublishedGrade(f, s, "인쇄지연과목");
    const u = await ui(f, s.account),
      page = u.page;
    await page.getByRole("button", { name: /가상인쇄지연학생/ }).click();
    await page.getByRole("heading", { name: "내 포트폴리오", exact: true }).waitFor();
    await page.evaluate(() => {
      window.__p2PrintCount = 0;
      window.print = () => {
        window.__p2PrintCount++;
      };
    });
    const captured = p2Deferred(),
      release = p2Deferred(),
      delivered = p2Deferred();
    let held = false;
    await page.route("**/api/trace/portfolio?*", async (route) => {
      if (held) return route.fallback();
      held = true;
      const data = await f.service.portfolio(s.account, s.student.id);
      captured.resolve();
      await release.promise;
      try {
        await route.fulfill({ status: 200, json: data });
      } catch {
        /* Refresh canceled the old verification. */
      }
      delivered.resolve();
    });
    try {
      await page.getByRole("button", { name: "포트폴리오 인쇄", exact: true }).click();
      await captured.promise;
      await f.write(s, s, "activity", { title: "새판본기록", body: "가상 갱신 자료" });
      await page.getByRole("button", { name: "새로 불러오기", exact: true }).click();
      await page
        .locator(".trace-student-portfolio")
        .getByRole("heading", { name: "새판본기록", exact: true })
        .waitFor();
      release.resolve();
      await delivered.promise;
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      );
      assert.equal(await page.evaluate(() => window.__p2PrintCount), 0);
      assert.ok(
        (await page.locator(".trace-student-portfolio").innerText()).includes("새판본기록"),
      );
      assert.deepEqual(u.errors, []);
    } finally {
      release.resolve();
      await page.close();
    }
  },
);

test(
  "P2 teacher report retries immutable committed request after 503 and student never requests manage",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상제보학생"),
      t = await f.register("가상제보교사", "teacher");
    await f.group([t], [s]);
    const grades = await seedP2PublishedGrade(f, s, "제보검사과목");
    const teacher = await ui(f, t.account),
      page = teacher.page;
    await page.getByRole("button", { name: /가상제보학생/ }).click();
    await page.getByLabel("성적 오류제보", { exact: true }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "검수한 성적 발행", exact: true }).count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "성적 공개 철회", exact: true }).count(),
      0,
    );
    const posted = [];
    await page.route("**/api/trace/student-grades", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const body = route.request().postDataJSON();
      posted.push(body);
      const result = await grades.write(t.account, body.studentId, body.requestId, body.input);
      await route.fulfill(
        posted.length === 1
          ? { status: 503, json: { error: "가상 응답 유실" } }
          : { status: 200, json: result },
      );
    });
    await page
      .getByLabel("성적 오류제보", { exact: true })
      .fill("가상 과목의 학점을 확인해 주세요.");
    await page.getByRole("button", { name: "오류제보 보내기", exact: true }).click();
    await page.getByRole("button", { name: "같은 요청 재시도", exact: true }).waitFor();
    assert.equal(
      await page.getByLabel("성적 오류제보", { exact: true }).inputValue(),
      "가상 과목의 학점을 확인해 주세요.",
    );
    assert.equal(await page.getByLabel("성적 오류제보", { exact: true }).isDisabled(), true);
    await page.getByRole("button", { name: "같은 요청 재시도", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "오류제보를 접수했습니다." }).waitFor();
    assert.equal(posted.length, 2);
    assert.deepEqual(posted[1], posted[0]);
    const managed = await grades.manage(f.admin, s.student.id);
    assert.equal(managed.reports.length, 1);
    assert.equal(managed.reports[0].message, posted[0].input.message);
    const student = await ui(f, s.account),
      sp = student.page,
      studentGradeRequests = [];
    sp.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/trace/student-grades")
        studentGradeRequests.push({ method: request.method(), url: request.url() });
    });
    await sp.getByRole("button", { name: /가상제보학생/ }).click();
    await sp
      .locator(".trace-student-grades")
      .getByRole("rowheader", { name: "제보검사과목", exact: true })
      .waitFor();
    assert.ok(studentGradeRequests.length > 0);
    assert.ok(
      studentGradeRequests.every(
        (request) =>
          request.method === "GET" && new URL(request.url).searchParams.get("manage") !== "true",
      ),
    );
    assert.equal(await sp.getByLabel("성적 오류제보", { exact: true }).count(), 0);
    assert.equal(
      await sp.getByRole("button", { name: "검수한 성적 발행", exact: true }).count(),
      0,
    );
    assert.deepEqual(teacher.errors, []);
    assert.deepEqual(student.errors, []);
    await page.close();
    await sp.close();
  },
);

test(
  "P2 graph preserves missing semesters without joining across gaps",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상결측학생"),
      grades = await seedP2PublishedGrade(f, s, "가상첫학기과목");
    const source = await f.store.get("review-data/" + s.student.id);
    source.value.grades.push({
      ...source.value.grades[0],
      id: "g-later",
      grade: 2,
      rank: 3,
      subject: "가상다음학년과목",
    });
    await f.store.commit({
      id: crypto.randomUUID(),
      changes: [{ key: source.key, revision: source.revision, value: source.value }],
    });
    await grades.write(f.admin, s.student.id, crypto.randomUUID(), {
      action: "publish",
      dataRevision: source.revision + 1,
      publicationRevision: 1,
      confirmed: true,
    });
    const u = await ui(f, s.account),
      page = u.page;
    try {
      await page.getByRole("button", { name: /가상결측학생/ }).click();
      const panel = page.locator(".trace-student-grades");
      await panel.getByRole("rowheader", { name: "가상다음학년과목", exact: true }).waitFor();
      assert.equal(await panel.locator('svg line[stroke="#126a70"]').count(), 0);
      assert.equal(await panel.locator("svg circle").count(), 2);
      const view = await grades.view(s.account, s.student.id);
      const titles = await panel.locator("svg circle title").allTextContents();
      for (const point of view.publication.summary.semesters) {
        const label = `${point.grade}학년 ${point.semester}학기`;
        const tr = panel.getByRole("rowheader", { name: label, exact: true }).locator("..");
        assert.match(await tr.innerText(), new RegExp(point.display.replace(".", "\\.")));
        if (point.average !== null) assert.ok(titles.includes(`${label}: ${point.display}`));
      }
      assert.deepEqual(u.errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "P7 course analysis filters, direct selection and CSV share sourced values",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("교과분석가상학생"),
      t = await f.register("교과분석가상교사", "teacher");
    await f.group([t], [s]);
    const { service, data } = await syntheticReview(f, s);
    const u = await ui(f, t.account),
      page = u.page;
    await openReview(u, "교과분석가상학생");
    const panel = page.locator(".course-analysis");
    await panel.getByRole("heading", { name: "교과 이수·성취 분석", exact: true }).waitFor();
    await panel.getByLabel("분석 성적 체계", { exact: true }).selectOption("rank5");
    const scopes = panel.getByRole("table", { name: /교과 범위별 누적 성적/ });
    const scopeRow = (label) =>
      scopes
        .locator("tbody tr")
        .filter({ has: page.getByRole("rowheader", { name: label, exact: true }) });
    await scopes.waitFor({ timeout: 5000 });
    assert.equal(await scopes.locator("tbody tr").count(), 5);
    assert.match(await scopeRow("전 교과").innerText(), /2\.00\s+10 \/ 10/);
    assert.match(await scopeRow("권장 과목").innerText(), /1\.50\s+8 \/ 8/);
    assert.match(await scopeRow("선택 교과군").innerText(), /교과군 미선택/);
    await panel.getByLabel("관련 교과군 예시", { exact: true }).selectOption("engineering");
    assert.match(await scopeRow("선택 교과군").innerText(), /1\.50/);
    assert.match(await panel.innerText(), /예시 중 제공 기록에 없는 교과군[^(]+\(과학/);
    await panel.getByRole("checkbox", { name: "국어", exact: true }).check();
    assert.equal(
      await panel.getByLabel("관련 교과군 예시", { exact: true }).inputValue(),
      "custom",
    );
    await panel.getByLabel("관련 교과군 예시", { exact: true }).selectOption("custom");
    assert.equal(
      await panel.getByRole("checkbox", { name: "국어", exact: true }).isChecked(),
      true,
    );
    assert.equal(
      await panel.getByRole("checkbox", { name: "수학", exact: true }).isChecked(),
      true,
    );
    await panel.getByLabel("분석 평균 방식", { exact: true }).selectOption("simple");
    assert.match(await scopeRow("선택 교과군").innerText(), /2\.33/);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const viewport = scopes.locator("..");
      await viewport.screenshot({ path: resolve(root, "work/g25-" + width + ".png") });
      assert.ok(
        await viewport.evaluate((el) => el.getBoundingClientRect().right <= innerWidth + 1),
      );
    }
    await panel.getByLabel("분석 학년 범위", { exact: true }).selectOption("1");
    const downloadPending = page.waitForEvent("download");
    await panel.getByRole("button", { name: "분석 CSV 내보내기", exact: true }).click();
    const download = await downloadPending,
      chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    const csv = Buffer.concat(chunks).toString("utf8");
    assert.ok(csv.includes('"평균 방식","simple"'));
    assert.ok(csv.includes('"1-1","3","3"'));
    assert.ok(csv.includes('"3-2","",""'));
    assert.ok(csv.includes("math1"));
    assert.ok(csv.includes('"출처","합성 학생부"'));
    assert.ok(csv.includes('"원자료 판본","v1"'));
    assert.equal(await panel.locator(".course-trend [tabindex]").count(), 0);
    await page.screenshot({
      path: resolve(root, "work/p7-course-analysis-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
      true,
    );
    await panel.screenshot({ path: resolve(root, "work/p7-course-analysis-mobile.png") });
    await page.setViewportSize({ width: 1360, height: 1100 });
    await panel.getByLabel("분석 학년 범위", { exact: true }).selectOption("3");
    await panel.getByLabel("추이 이수 단위", { exact: true }).selectOption("unit");
    data.sourceVersion = "v2";
    data.grades[0].subjectGroup = "과학";
    await service.write(f.admin.id, crypto.randomUUID(), s.student.id, "saveData", {
      revision: 1,
      data,
    });
    await page.getByRole("button", { name: "평가 자료 새로 불러오기", exact: true }).click();
    await panel.getByRole("checkbox", { name: "과학", exact: true }).waitFor();
    assert.equal(await panel.getByLabel("분석 학년 범위", { exact: true }).inputValue(), "all");
    assert.equal(await panel.getByLabel("추이 이수 단위", { exact: true }).inputValue(), "credit");
    assert.equal(
      await panel.getByRole("checkbox", { name: "국어", exact: true }).isChecked(),
      false,
    );
    assert.equal(
      await panel.getByLabel("분석 평균 방식", { exact: true }).inputValue(),
      "weighted",
    );
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "P7 teacher averages exclude numeric P placeholders without changing completed credits",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("이수검증가상학생"),
      t = await f.register("이수검증가상교사", "teacher");
    await f.group([t], [s]);
    const { service, data } = await syntheticReview(f, s);
    data.grades.push({
      ...data.grades[0],
      id: "pass-extra",
      subject: "가상 P과목",
      credits: 10,
      rank: 1,
      achievement: "P",
    });
    await service.write(f.admin.id, crypto.randomUUID(), s.student.id, "saveData", {
      revision: 1,
      data,
    });
    const u = await ui(f, t.account),
      page = u.page;
    await openReview(u, "이수검증가상학생");
    const legacy = page
      .locator(".review-card")
      .filter({ has: page.getByRole("heading", { name: "학업 기초 · 6학기 추이", exact: true }) });
    await page.getByLabel("성적 체계", { exact: true }).selectOption("rank5");
    assert.equal(await legacy.getByRole("cell", { name: "2.67", exact: true }).count(), 1);
    const panel = page.locator(".course-analysis");
    await panel.getByLabel("분석 성적 체계", { exact: true }).selectOption("rank5");
    const downloadPending = page.waitForEvent("download");
    await panel.getByRole("button", { name: "분석 CSV 내보내기", exact: true }).click();
    const download = await downloadPending,
      chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    const csv = Buffer.concat(chunks).toString("utf8");
    assert.ok(csv.includes('"credit","20"'));
    assert.ok(csv.includes("성취도·P 과목"));
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "P8 unresolved remarks require separate row confirmations and reset after edits",
  { timeout: 90000 },
  async (t) => {
    const { f } = await recordExtractionFixture("synthetic-native-unresolved-remark-2022.pdf");
    const u = await ui(f, f.admin);
    t.after(() => u.page.close());
    const panel = await openRecordExtraction(u.page);
    const acknowledgements = panel.locator("[data-extract-remark-ack]");
    await acknowledgements.first().waitFor();
    assert.equal(await acknowledgements.count(), 2);
    const overview = panel.getByRole("region", { name: "경고 원인별 확인" });
    const go = overview.getByRole("button", { name: "성적 비고 미확인 항목으로 이동" });
    for (const width of [390, 1280]) {
      await u.page.setViewportSize({ width, height: 900 });
      await overview.screenshot({ path: resolve(root, "work/g24-" + width + ".png") });
      assert.ok(
        await overview.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            el.getBoundingClientRect().right <= innerWidth + 1,
        ),
      );
    }
    await go.click({ timeout: 4000 });
    assert.ok(await acknowledgements.first().evaluate((el) => el === document.activeElement));
    assert.match(
      await acknowledgements
        .first()
        .evaluate(
          (el) => document.getElementById(el.getAttribute("aria-describedby"))?.textContent ?? "",
        ),
      /가상\s+표기/,
    );
    assert.match(await overview.innerText(), /성적 비고 2건 · 미확인 2건/);
    const rows = panel.locator("fieldset:has([data-extract-remark-ack])");
    assert.equal(await rows.count(), 2);
    assert.match(await rows.first().innerText(), /가상\s+표기/);
    await rows
      .first()
      .screenshot({ path: resolve(root, "work/p8-review/unresolved-remark-row-ui.png") });
    assert.equal(await panel.locator('[data-extract-field$="/remark"]').count(), 0);
    await confirmExistingExtractionGates(panel);
    assert.deepEqual(
      await acknowledgements.evaluateAll((inputs) => inputs.map((input) => input.checked)),
      [false, false],
    );
    assert.equal(await panel.getByRole("button", { name: /모두 확인|전체 확인/ }).count(), 0);
    const save = panel.getByRole("button", { name: "확인한 자료 반영", exact: true });
    assert.equal(await save.isDisabled(), true);
    await acknowledgements.first().check();
    assert.match(await overview.innerText(), /성적 비고 2건 · 미확인 1건/);
    await go.click();
    assert.ok(await acknowledgements.nth(1).evaluate((el) => el === document.activeElement));
    assert.equal(await save.isDisabled(), true);
    await acknowledgements.nth(1).check();
    assert.equal(await go.count(), 0);
    assert.equal(await save.isDisabled(), false);
    const bound = await acknowledgements.first().getAttribute("data-extract-remark-ack");
    await panel.locator('[data-extract-field$="/rawScore"]').first().fill("89");
    await u.page.waitForFunction((old) => {
      const input = document.querySelector("[data-extract-remark-ack]");
      return input && input.getAttribute("data-extract-remark-ack") !== old && !input.checked;
    }, bound);
    assert.match(await overview.innerText(), /성적 비고 2건 · 미확인 2건/);
    assert.equal(await save.isDisabled(), true);
    assert.equal(
      u.requests.filter((r) => r.path === "/api/trace/review" && r.method === "POST").length,
      0,
    );
    assert.deepEqual(u.errors, []);
    await u.page.screenshot({
      path: resolve(root, "work/p8-review/unresolved-remark-ui.png"),
      fullPage: true,
    });
  },
);

test(
  "P8 unresolved remark row source and explicit exclusion remain saveable",
  { timeout: 90000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture(
      "synthetic-native-unresolved-remark-2022.pdf",
    );
    const u = await ui(f, f.admin);
    t.after(() => u.page.close());
    const panel = await openRecordExtraction(u.page);
    const rows = panel.locator("fieldset:has([data-extract-remark-ack])");
    await rows.first().waitFor();
    assert.equal(await rows.count(), 2);
    for (const row of await rows.all()) {
      await row.getByRole("button", { name: "원문 2쪽 확인", exact: true }).click();
      await panel.locator('canvas[aria-label="학생부 원문 2쪽"]').waitFor();
    }
    await rows.first().getByRole("button", { name: "이 행 제외", exact: true }).click();
    assert.equal(await panel.locator("[data-extract-remark-ack]").count(), 1);
    await confirmExistingExtractionGates(panel);
    const save = panel.getByRole("button", { name: "확인한 자료 반영", exact: true });
    assert.equal(await save.isDisabled(), true);
    await panel.locator("[data-extract-remark-ack]").check();
    assert.equal(await save.isDisabled(), false);
    await extractionReviewPost(u.page, () => save.click());
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const saved = await new ReviewService(f.store, f.secret).view(f.admin, student.student.id);
    assert.equal(saved.dataRevision, 1);
    assert.equal(
      saved.data.grades.some((g) => g.subject === "가상 수학"),
      false,
    );
    const remaining = saved.data.grades.find((g) => g.subject === "가상 과학");
    assert.equal(remaining.remarkState, "unresolved");
    assert.equal(remaining.rawValues.remark, "확인\n필요");
    await u.page.getByRole("button", { name: "검수한 성적 대시보드 열기", exact: true }).click();
    const trends = u.page.getByRole("table", { name: "학기별 가중평균과 산정 학점" });
    await trends.waitFor();
    const index = (remaining.grade - 1) * 2 + remaining.semester - 1;
    for (const row of await trends.locator("tbody tr").all()) {
      assert.equal(await row.locator("td").nth(index).innerText(), "보류");
    }
    const summary = u.page.getByRole("region", { name: "성적 대시보드" });
    assert.match(await summary.innerText(), /비고 미확인 1행/);
    const semester = u.page
      .getByRole("table", { name: "6학기 평균과 산정 범위" })
      .locator("tbody tr")
      .nth(index);
    assert.equal(await semester.locator("td").first().innerText(), "보류");
    assert.match(await semester.locator("td").last().innerText(), /비고 미확인/);
    assert.deepEqual(u.errors, []);
  },
);

test(
  "local kordoc candidate stays isolated in the actual TRACE extraction panel",
  { timeout: 120000 },
  async (t) => {
    const { f, student } = await recordExtractionFixture(),
      u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const previous = JSON.stringify(await f.store.get("review-data/" + student.student.id));
    await page.getByRole("button", { name: /합성학생가/ }).click();
    await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
    await page.getByRole("button", { name: "성적·활동 추출", exact: true }).click();
    await page.getByText("로컬 후보 검수", { exact: true }).click();
    const local = page
      .locator("details")
      .filter({ has: page.locator("summary", { hasText: "로컬 후보 검수" }) });
    const ir = {
      success: true,
      fileType: "pdf",
      pageCount: 1,
      pages: [{ pageNumber: 1, markdown: "가상 원문" }],
      blocks: [
        { type: "paragraph", pageNumber: 1, text: "<img src=x onerror=alert(1)> 가상 세특" },
        {
          type: "table",
          pageNumber: 1,
          table: { rows: 1, cols: 2, cells: [[{ text: "0" }, { text: "" }]], hasHeader: false },
        },
        { type: "image", pageNumber: 1, src: "https://invalid.example/no.png" },
      ],
      outline: [],
      warnings: [],
    };
    // Reject forged operational provenance before accepting any candidate.
    await local.getByLabel("kordoc 결과 JSON").setInputFiles({
      name: "synthetic.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ ...ir, metadata: { source_ref: [] } })),
    });
    await local
      .getByText("로컬 후보를 처리하지 못했습니다. 형식·용량·판본을 확인하세요.", { exact: true })
      .waitFor();
    assert.equal(await page.locator("[data-local-summary]").count(), 0);
    await local.getByLabel("kordoc 결과 JSON").setInputFiles({
      name: "synthetic.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(ir)),
    });
    await page.locator("[data-local-summary]").waitFor();
    assert.equal(await local.locator("img").count(), 0);
    await local.getByRole("button", { name: "이 블록 직접 확인 표시", exact: true }).click();
    await local.getByText(/직접 확인 표시 1개/).waitFor();
    await local.getByLabel("추출 내용", { exact: true }).fill("가상 수정");
    assert.equal(
      await local.getByRole("button", { name: "로컬 초안 저장", exact: true }).isDisabled(),
      true,
    );
    assert.equal(await local.getByLabel("검수 블록", { exact: true }).isDisabled(), true);
    await local.getByRole("button", { name: "수정 적용", exact: true }).click();
    await local.getByText(/직접 확인 표시 0개/).waitFor();
    await local.getByRole("button", { name: "로컬 초안 저장", exact: true }).click();
    await local.getByText(/초안 v1/).waitFor();
    await local.getByLabel("추출 내용", { exact: true }).fill("저장하지 않은 가상 변경");
    await local.getByRole("button", { name: "수정 적용", exact: true }).click();
    await local.getByRole("button", { name: "로컬 초안 다시 불러오기", exact: true }).click();
    assert.equal(await local.getByLabel("추출 내용", { exact: true }).inputValue(), "가상 수정");
    await local.getByLabel("검수 블록", { exact: true }).selectOption("1");
    await local.getByLabel("표 항목", { exact: true }).selectOption("1");
    assert.equal(await local.getByLabel("추출 내용", { exact: true }).inputValue(), "");
    await local.getByLabel("추출 내용", { exact: true }).fill("0");
    assert.equal(await local.getByLabel("표 항목", { exact: true }).isDisabled(), true);
    await local.getByRole("button", { name: "수정 적용", exact: true }).click();
    await local.getByRole("button", { name: "로컬 초안 저장", exact: true }).click();
    await local.getByText(/초안 v2/).waitFor();
    await page.screenshot({ path: resolve(root, "work/local-candidate-synthetic-desktop.png") });
    await page.getByRole("button", { name: "추출 취소", exact: true }).click();
    await page.getByRole("button", { name: "성적·활동 추출", exact: true }).click();
    await page.getByText("로컬 후보 검수", { exact: true }).click();
    assert.equal(await page.locator("[data-local-summary]").count(), 0);
    assert.equal(
      await page.getByRole("button", { name: "로컬 초안 다시 불러오기", exact: true }).isDisabled(),
      true,
    );
    assert.equal(JSON.stringify(await f.store.get("review-data/" + student.student.id)), previous);
    assert.equal(
      u.requests.filter((r) => r.path === "/api/trace/review" && r.method === "POST").length,
      0,
    );
    assert.deepEqual(u.errors, []);
  },
);

test(
  "local analysis saves and restores candidate plus contexts without operational writes",
  { timeout: 120000 },
  async (t) => {
    const { localNarrativeFixture } =
      await import("../fixtures/record-extract/local-narrative-corpus.mjs");
    const { fingerprintLocalNarrativeInput } =
      await import("../../lib/trace/record-extract/local-narrative.ts");
    const { f, student } = await recordExtractionFixture(),
      u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const before = JSON.stringify(await f.store.get("review-data/" + student.student.id));
    const fixture = localNarrativeFixture();
    const dataJson = JSON.stringify(fixture.data);
    const contexts = {
      grade: JSON.stringify(fixture.proposedContext.courseContext),
      attendance: JSON.stringify({ tableKinds: {} }),
      narrative: JSON.stringify({
        ...fixture.proposedContext,
        parentDataDigest: await fingerprintLocalNarrativeInput(dataJson),
      }),
    };
    await page.getByRole("button", { name: /합성학생가/ }).click();
    await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
    await page.getByRole("button", { name: "성적·활동 추출", exact: true }).click();
    await page.getByText("로컬 후보 검수", { exact: true }).click();
    const local = page.locator("details").filter({
      has: page.locator("summary", { hasText: "로컬 후보 검수" }),
    });
    await local.getByLabel("kordoc 결과 JSON").setInputFiles({
      name: "synthetic-local-analysis.json",
      mimeType: "application/json",
      buffer: Buffer.from(dataJson),
    });
    await local.locator("[data-local-summary]").waitFor();
    for (const [kind, json] of Object.entries(contexts))
      await local.locator(`[data-local-analysis-context='${kind}']`).fill(json);
    const results = local.locator("[data-local-analysis-results]");
    await local.getByRole("button", { name: "분석", exact: true }).click();
    await results.waitFor({ state: "attached" });
    const initial = JSON.parse(await results.textContent());
    assert.equal(initial.grade.kind, "trace.local-semantic-unverified");
    assert.ok(initial.grade.gradeTables.length > 0);
    assert.equal(initial.narrative.kind, "trace.local-narrative-unverified");
    assert.ok(initial.narrative.narratives.length > 0);
    for (const kind of ["grade", "attendance", "narrative"]) {
      assert.equal(initial[kind].identity, "unknown");
      assert.equal(initial[kind].sourceVerification, "unverified");
    }
    await local.getByRole("button", { name: "로컬 초안 저장", exact: true }).click();
    await local.getByText(/초안 v1/).waitFor();
    await local.getByLabel("검수 블록", { exact: true }).selectOption("4");
    await local.getByLabel("표 항목", { exact: true }).selectOption("1");
    const originalBody = fixture.data.blocks[4].table.cells[1][0].text;
    await local.getByLabel("추출 내용", { exact: true }).fill("가상 편집 본문");
    await local.getByRole("button", { name: "수정 적용", exact: true }).click();
    await results.waitFor({ state: "detached" });
    // Change context too: reload must restore the saved pair, not only raw blocks.
    await local
      .locator("[data-local-analysis-context='grade']")
      .fill(JSON.stringify({ curriculum: 2015, tableKinds: {} }));
    await local.getByRole("button", { name: "로컬 초안 다시 불러오기", exact: true }).click();
    for (const [kind, json] of Object.entries(contexts))
      assert.deepEqual(
        JSON.parse(await local.locator(`[data-local-analysis-context='${kind}']`).inputValue()),
        JSON.parse(json),
      );
    await local.getByLabel("검수 블록", { exact: true }).selectOption("4");
    await local.getByLabel("표 항목", { exact: true }).selectOption("1");
    // DOM textarea value normalizes CRLF to LF; the result JSON below must
    // still restore exact raw slices and the saved fingerprints.
    assert.equal(
      await local.getByLabel("추출 내용", { exact: true }).inputValue(),
      originalBody.replace(/\r\n?/gu, "\n"),
    );
    await results.waitFor({ state: "attached" });
    assert.deepEqual(JSON.parse(await results.textContent()), initial);
    assert.equal(JSON.stringify(await f.store.get("review-data/" + student.student.id)), before);
    assert.equal(
      u.requests.filter((r) => r.path === "/api/trace/review" && r.method === "POST").length,
      0,
    );
    assert.deepEqual(u.errors, []);
  },
);

test(
  "local continuation analysis restores four contexts and invalidates results on body input",
  { timeout: 120000 },
  async (t) => {
    const { localNarrativeLinkFixture } =
      await import("../fixtures/record-extract/local-narrative-link-corpus.mjs");
    const { analyzeLocalNarratives, fingerprintLocalNarrativeInput } =
      await import("../../lib/trace/record-extract/local-narrative.ts");
    const { f, student } = await recordExtractionFixture(),
      u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    const before = JSON.stringify(await f.store.get("review-data/" + student.student.id));
    const fixture = localNarrativeLinkFixture();
    const dataJson = JSON.stringify(fixture.data);
    const narrative = JSON.stringify({
      ...fixture.context,
      parentDataDigest: await fingerprintLocalNarrativeInput(dataJson),
    });
    const base = await analyzeLocalNarratives(dataJson, narrative);
    assert.ok(
      base.narratives.some((n) =>
        n.segments.some((s) => JSON.stringify(s.input) === JSON.stringify(fixture.source.input)),
      ),
      "PREMISE: fixture source exists in base output",
    );
    const contexts = {
      grade: JSON.stringify(fixture.context.courseContext),
      attendance: JSON.stringify({ tableKinds: {} }),
      narrative,
      narrativeLinks: JSON.stringify({
        parentDataDigest: base.parentDataDigest,
        narrativeContextDigest: base.contextDigest,
        links: [
          { from: fixture.source.input, to: fixture.fragments[0].input },
          { from: fixture.fragments[0].input, to: fixture.fragments[1].input },
        ],
      }),
    };
    await page.getByRole("button", { name: /합성학생가/ }).click();
    await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
    await page.getByRole("button", { name: "성적·활동 추출", exact: true }).click();
    await page.getByText("로컬 후보 검수", { exact: true }).click();
    const local = page
      .locator("details")
      .filter({ has: page.locator("summary", { hasText: "로컬 후보 검수" }) });
    await local.getByLabel("kordoc 결과 JSON").setInputFiles({
      name: "synthetic-local-continuation.json",
      mimeType: "application/json",
      buffer: Buffer.from(dataJson),
    });
    await local.locator("[data-local-summary]").waitFor();
    for (const [kind, json] of Object.entries(contexts))
      await local.locator(`[data-local-analysis-context='${kind}']`).fill(json);
    const results = local.locator("[data-local-analysis-results]");
    await local.getByRole("button", { name: "분석", exact: true }).click();
    await results.waitFor({ state: "attached" });
    const initial = JSON.parse(await results.textContent());
    assert.equal(initial.narrativeLinks.kind, "trace.local-narrative-frame-links-unverified");
    assert.equal(initial.narrativeLinks.coverage.acceptedLinks, 2);
    assert.equal(initial.narrativeLinks.coverage.rejectedLinks, 0);
    assert.equal(initial.narrativeLinks.identity, "unknown");
    assert.equal(initial.narrativeLinks.sourceVerification, "unverified");
    await local.getByRole("button", { name: "로컬 초안 저장", exact: true }).click();
    await local.getByText(/초안 v1/).waitFor();
    await local.getByLabel("검수 블록", { exact: true }).selectOption("4");
    await local.getByLabel("표 항목", { exact: true }).selectOption("1");
    const originalBody = fixture.data.blocks[4].table.cells[1][0].text;
    await local.getByLabel("추출 내용", { exact: true }).fill(originalBody + " 가상 수정");
    // Invalidate at input time, before applying the raw edit.
    await results.waitFor({ state: "detached" });
    await local.getByRole("button", { name: "수정 적용", exact: true }).click();
    await local.getByRole("button", { name: "분석", exact: true }).click();
    await results.waitFor({ state: "attached" });
    const changed = JSON.parse(await results.textContent()).narrativeLinks;
    assert.equal(changed.coverage.acceptedLinks, 0);
    assert.deepEqual(changed.chains, []);
    assert.ok(
      changed.issues.some((i) => ["LINK_BINDING_MISMATCH", "LINK_BASE_STALE"].includes(i.code)),
    );
    await local.getByRole("button", { name: "로컬 초안 다시 불러오기", exact: true }).click();
    for (const [kind, json] of Object.entries(contexts))
      assert.deepEqual(
        JSON.parse(await local.locator(`[data-local-analysis-context='${kind}']`).inputValue()),
        JSON.parse(json),
      );
    await local.getByLabel("검수 블록", { exact: true }).selectOption("4");
    await local.getByLabel("표 항목", { exact: true }).selectOption("1");
    // Textarea displays LF; the full raw result equality below preserves CRLF.
    assert.equal(
      await local.getByLabel("추출 내용", { exact: true }).inputValue(),
      originalBody.replace(/\r\n?/gu, "\n"),
    );
    await results.waitFor({ state: "attached" });
    assert.deepEqual(JSON.parse(await results.textContent()), initial);
    assert.equal(JSON.stringify(await f.store.get("review-data/" + student.student.id)), before);
    assert.equal(
      u.requests.filter((r) => r.path === "/api/trace/review" && r.method === "POST").length,
      0,
    );
    assert.deepEqual(u.errors, []);
  },
);

test(
  "local joint scope disposal clears saved five-context drafts on student and viewer changes without revival",
  { timeout: 120000 },
  async (t) => {
    const { localFiveContextFixture } =
      await import("../fixtures/record-extract/local-five-context-corpus.mjs");
    const fixture = await localFiveContextFixture();
    // Deliberate whitespace makes restoration check the five exact input strings.
    const contexts = Object.fromEntries(
      Object.entries(fixture.contexts).map(([kind, json]) => [
        kind,
        "\n  " + JSON.stringify(JSON.parse(json), null, 2) + "\n ",
      ]),
    );
    const page = await browser.newPage({ viewport: { width: 1360, height: 1100 } });
    t.after(() => page.close());
    const errors = [],
      requests = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // Never forward an accidental operational call from this isolated component.
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith("/api/trace/")) requests.push({ path, method: request.method() });
    });
    await page.route("**/api/trace/**", (route) => route.abort());
    await page.goto(baseURL + "/local-joint-scope-check");
    // A standalone server-rendered form can be visible before React effects.
    // Wait for the disposable wrapper effect before dispatching native file events.
    await page.locator("[data-local-scope-ready='true']").waitFor();
    const local = page.locator("details").filter({
      has: page.locator("summary", { hasText: "로컬 후보 검수" }),
    });
    const reload = local.getByRole("button", { name: "로컬 초안 다시 불러오기", exact: true }),
      save = local.getByRole("button", { name: "로컬 초안 저장", exact: true }),
      results = local.locator("[data-local-analysis-results]"),
      summary = local.locator("[data-local-summary]");
    async function assertEmptyScope(studentId, viewerId) {
      assert.equal(
        await page.getByLabel("현재 가상 학생", { exact: true }).textContent(),
        studentId,
      );
      assert.equal(
        await page.getByLabel("현재 가상 검수자", { exact: true }).textContent(),
        viewerId,
      );
      if (!(await local.evaluate((element) => element.open)))
        await local.locator("summary").click();
      // Count DOM nodes, not just visibility: closed <details> must not hide a leak.
      assert.equal(await summary.count(), 0, "no candidate survives a scope change");
      assert.equal(await reload.isDisabled(), true, "previous draft cannot be reloaded");
      assert.equal(await save.isDisabled(), true);
      assert.equal(await local.locator("[data-local-analysis-context]").count(), 0);
      for (const kind of Object.keys(contexts))
        assert.equal(await local.locator(`[data-local-analysis-context='${kind}']`).count(), 0);
      assert.equal(await results.count(), 0);
      assert.equal(await local.getByLabel("검수 블록", { exact: true }).count(), 0);
      assert.equal(await local.getByLabel("추출 내용", { exact: true }).count(), 0);
      assert.equal(await local.getByRole("status").textContent(), "");
      assert.equal(await local.getByLabel("kordoc 결과 JSON").isEnabled(), true);
      assert.ok((await local.textContent()).includes("신원·원본 PDF 해시는 미확인입니다."));
    }
    async function uploadFreshCandidate() {
      await local.getByLabel("kordoc 결과 JSON").setInputFiles({
        name: "synthetic-local-joint-scope.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(fixture.f.data)),
      });
      await summary.waitFor();
      assert.match(await summary.textContent(), /^초안 v0 ·/u);
      assert.equal(await reload.isDisabled(), true);
      assert.equal(await local.locator("[data-local-analysis-context]").count(), 5);
      for (const kind of Object.keys(contexts))
        assert.equal(
          await local.locator(`[data-local-analysis-context='${kind}']`).inputValue(),
          "",
        );
      assert.equal(await results.count(), 0);
    }
    async function saveAndRestorePopulatedDraft() {
      await uploadFreshCandidate();
      for (const [kind, json] of Object.entries(contexts))
        await local.locator(`[data-local-analysis-context='${kind}']`).fill(json);
      await save.click();
      await local
        .getByText("로컬 초안을 저장했습니다. 운영 자료는 변경되지 않았습니다.", { exact: true })
        .waitFor();
      assert.match(await summary.textContent(), /^초안 v1 ·/u);
      assert.ok(
        (await summary.textContent()).includes(`${fixture.candidate.blocks.length}개 블록`),
      );
      assert.equal(await reload.isEnabled(), true);
      // Clear every current input, then restore: populated saved state must exist
      // before testing disposal, rather than merely testing an empty upload.
      for (const kind of Object.keys(contexts))
        await local.locator(`[data-local-analysis-context='${kind}']`).fill("");
      await reload.click();
      await results.waitFor({ state: "attached" });
      for (const [kind, json] of Object.entries(contexts))
        assert.equal(
          await local.locator(`[data-local-analysis-context='${kind}']`).inputValue(),
          json,
        );
      const restored = JSON.parse(await results.textContent());
      for (const kind of Object.keys(contexts)) assert.ok(restored[kind], `${kind} was analyzed`);
      assert.deepEqual(restored.narrative, fixture.base);
      assert.deepEqual(restored.narrativeJoint, fixture.joint);
      assert.equal(restored.narrativeLinks.coverage.acceptedLinks, 2);
      assert.equal(restored.narrativeJoint.kind, "trace.local-joint-narratives-unverified");
      assert.equal(
        restored.narrativeLinks.kind,
        "trace.local-joint-narrative-frame-links-unverified",
      );
      assert.ok((await local.textContent()).includes("원문 위치 미검증"));
    }
    const { studentId, viewerId } = fixture.scope;
    await assertEmptyScope(studentId, viewerId);
    await saveAndRestorePopulatedDraft();
    // Only studentId changes; the wrapper does not remount the component for us.
    await page.getByRole("button", { name: "가상 학생 B", exact: true }).click();
    await assertEmptyScope("synthetic-local-student-b", viewerId);
    await saveAndRestorePopulatedDraft();
    // Save a fresh v1 in student B before changing only viewerId.
    await page.getByRole("button", { name: "가상 검수자 B", exact: true }).click();
    await assertEmptyScope("synthetic-local-student-b", "synthetic-local-viewer-b");
    await page.getByRole("button", { name: "가상 검수자 A", exact: true }).click();
    await assertEmptyScope("synthetic-local-student-b", viewerId);
    await page.getByRole("button", { name: "가상 학생 A", exact: true }).click();
    await assertEmptyScope(studentId, viewerId);
    // Even reimporting the same public file cannot revive the original v1/contexts.
    await uploadFreshCandidate();
    assert.equal(requests.filter((request) => request.method === "POST").length, 0);
    assert.deepEqual(requests, [], "local draft flow must not call operational APIs");
    assert.deepEqual(errors, []);
  },
);

test(
  "local joint analysis restores five contexts and atomically rejects malformed joint saves",
  { timeout: 120000 },
  async (t) => {
    const { localJointContinuationFixture } =
      await import("../fixtures/record-extract/local-joint-continuation-corpus.mjs");
    const { analyzeLocalNarratives, fingerprintLocalNarrativeInput } =
      await import("../../lib/trace/record-extract/local-narrative.ts");
    const { analyzeLocalJointNarratives } =
      await import("../../lib/trace/record-extract/local-joint-narratives.ts");
    const { f, student } = await recordExtractionFixture(),
      u = await ui(f, f.admin),
      page = u.page;
    t.after(() => page.close());
    // The kordoc draft path must work without the browser PDF reader.
    let pdfDownloadAttempts = 0;
    await page.route(
      (url) => url.pathname === "/api/trace/files" || url.pathname.endsWith(".pdf"),
      (route) => {
        pdfDownloadAttempts++;
        return route.abort("blockedbyclient");
      },
    );
    const before = JSON.stringify(await f.store.get("review-data/" + student.student.id));
    const fixture = localJointContinuationFixture({ page: "next-page" });
    // A whole-cell source statement in a selected narrative profile is only a
    // position-addressable, unverified marker, never an approved empty record.
    const markerIndex = fixture.data.blocks.length;
    const markerBlock = structuredClone(fixture.data.blocks.at(-1));
    markerBlock.table.cells[1][0].text = "해당 사항 없음";
    markerBlock.bbox.y = 200;
    fixture.data.blocks.push(markerBlock);
    const markerBlockId = `p${markerBlock.pageNumber}-b${markerIndex}`;
    fixture.context.blockKinds[markerBlockId] = "subject";
    const dataJson = JSON.stringify(fixture.data);
    // Noncanonical whitespace makes context round trips check exact strings.
    const jsonText = (value) => "\n  " + JSON.stringify(value, null, 2) + "\n ";
    const narrative = jsonText({
      ...fixture.context,
      parentDataDigest: await fingerprintLocalNarrativeInput(dataJson),
    });
    const base = await analyzeLocalNarratives(dataJson, narrative);
    const narrativeJoint = jsonText({
      parentDataDigest: base.parentDataDigest,
      narrativeContextDigest: base.contextDigest,
      excludedCatalogueTables: fixture.excludedCatalogueTables,
    });
    const joint = await analyzeLocalJointNarratives(dataJson, narrative, narrativeJoint);
    const contexts = {
      grade: jsonText(fixture.context.courseContext),
      attendance: jsonText({ tableKinds: {} }),
      narrative,
      narrativeJoint,
      narrativeLinks: jsonText({
        parentDataDigest: base.parentDataDigest,
        narrativeContextDigest: base.contextDigest,
        jointDigest: joint.jointDigest,
        links: [
          { from: fixture.source.input, to: fixture.fragments[0].input },
          { from: fixture.fragments[0].input, to: fixture.fragments[1].input },
        ],
        pageFrameHints: fixture.frameIds.map((blockId) => ({
          blockId,
          profile: "kordoc-bottom-left-footer-1",
        })),
      }),
    };
    await page.getByRole("button", { name: /합성학생가/ }).click();
    await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
    await page.getByRole("button", { name: "성적·활동 추출", exact: true }).click();
    await page.getByText("로컬 후보 검수", { exact: true }).click();
    const local = page.locator("details").filter({
      has: page.locator("summary", { hasText: "로컬 후보 검수" }),
    });
    await local.getByLabel("kordoc 결과 JSON").setInputFiles({
      name: "synthetic-local-joint-analysis.json",
      mimeType: "application/json",
      buffer: Buffer.from(dataJson),
    });
    await local.locator("[data-local-summary]").waitFor();
    const jointField = local.locator("[data-local-analysis-context='narrativeJoint']");
    // First assertion: old UI must fail by field absence, never a fill timeout.
    assert.equal(await jointField.count(), 1, "joint analysis context field must exist");
    for (const [kind, json] of Object.entries(contexts))
      await local.locator(`[data-local-analysis-context='${kind}']`).fill(json);
    const results = local.locator("[data-local-analysis-results]");
    await local.getByRole("button", { name: "분석", exact: true }).click();
    await results.waitFor({ state: "attached" });
    const initialRaw = await results.textContent();
    const initial = JSON.parse(initialRaw);
    assert.deepEqual(initial.narrative, base, "joint overlay must preserve base output");
    assert.deepEqual(initial.narrativeJoint, joint);
    const markerInput = {
      blockId: markerBlockId,
      row: 1,
      col: 0,
      start: 0,
      end: "해당 사항 없음".length,
    };
    const markerNarrativeIndex = base.narratives.findIndex(
      (narrative) =>
        narrative.segments.length === 1 &&
        Object.entries(markerInput).every(
          ([key, value]) => narrative.segments[0].input[key] === value,
        ),
    );
    assert.ok(markerNarrativeIndex >= 0, "PREMISE: selected whole-cell marker exists in base");
    assert.deepEqual(initial.sourceRecordMarkers, [
      {
        narrativeIndex: markerNarrativeIndex,
        input: markerInput,
        state: "source-states-no-record",
        verification: "unverified",
      },
    ]);
    assert.equal(initial.narrativeJoint.kind, "trace.local-joint-narratives-unverified");
    assert.equal(initial.narrativeJoint.joints.length, 1);
    assert.equal(initial.narrativeLinks.kind, "trace.local-joint-narrative-frame-links-unverified");
    assert.equal(initial.narrativeLinks.coverage.acceptedLinks, 2);
    assert.equal(initial.narrativeLinks.coverage.rejectedLinks, 0);
    assert.equal(initial.narrativeLinks.chains.length, 1);
    assert.deepEqual(initial.narrativeLinks.chains[0].rootAttribution, {
      kind: "joint",
      narrativeIndex: joint.joints[0].narrativeIndex,
      jointIndex: 0,
    });
    assert.deepEqual(
      initial.narrativeLinks.chains[0].segments.map((segment) => segment.text),
      [fixture.body, ...fixture.fragments.map((fragment) => fragment.text)],
    );
    for (const kind of Object.keys(contexts)) {
      assert.equal(initial[kind].identity, "unknown");
      assert.equal(initial[kind].sourceVerification, "unverified");
    }
    await local.getByRole("button", { name: "로컬 초안 저장", exact: true }).click();
    await local.getByText(/초안 v1/).waitFor();
    await local.getByRole("button", { name: "분석", exact: true }).click();
    await results.waitFor({ state: "attached" });
    assert.equal(await results.textContent(), initialRaw);
    await local.getByLabel("검수 블록", { exact: true }).selectOption("4");
    await local.getByLabel("표 항목", { exact: true }).selectOption("1");
    const originalBody = fixture.data.blocks[4].table.cells[1][0].text;
    const editedBody = originalBody.replace(/\r\n?/gu, "\n") + " 가상 수정";
    await local.getByLabel("추출 내용", { exact: true }).fill(editedBody);
    assert.equal(await results.count(), 0, "body input immediately invalidates results");
    await local.getByRole("button", { name: "수정 적용", exact: true }).click();
    await local.getByRole("button", { name: "분석", exact: true }).click();
    await results.waitFor({ state: "attached" });
    const changed = JSON.parse(await results.textContent());
    assert.deepEqual(changed.narrativeJoint.joints, []);
    assert.equal(changed.narrativeLinks.coverage.acceptedLinks, 0);
    assert.deepEqual(changed.narrativeLinks.chains, []);
    assert.deepEqual(changed.sourceRecordMarkers, [], "stale global context cannot emit markers");
    assert.ok(
      changed.narrativeLinks.issues.some((issue) =>
        ["LINK_BINDING_MISMATCH", "LINK_BASE_STALE"].includes(issue.code),
      ),
    );
    await local.getByRole("button", { name: "로컬 초안 다시 불러오기", exact: true }).click();
    await results.waitFor({ state: "attached" });
    for (const [kind, json] of Object.entries(contexts))
      assert.equal(
        await local.locator(`[data-local-analysis-context='${kind}']`).inputValue(),
        json,
      );
    await local.getByLabel("검수 블록", { exact: true }).selectOption("4");
    await local.getByLabel("표 항목", { exact: true }).selectOption("1");
    // Only the DOM textarea normalizes CRLF. Full serialized results stay exact.
    assert.equal(
      await local.getByLabel("추출 내용", { exact: true }).inputValue(),
      originalBody.replace(/\r\n?/gu, "\n"),
    );
    assert.equal(await results.textContent(), initialRaw);
    // A failed save must retain both the previous revision/pair and current input.
    await local.getByLabel("추출 내용", { exact: true }).fill(editedBody);
    await local.getByRole("button", { name: "수정 적용", exact: true }).click();
    // Applying an edit remounts the existing BlockEditor at its header cell.
    // Re-select the edited body before asserting that a failed save retains it.
    await local.getByLabel("표 항목", { exact: true }).selectOption("1");
    assert.equal(await local.getByLabel("추출 내용", { exact: true }).inputValue(), editedBody);
    const changedGrade = jsonText({ curriculum: 2015, tableKinds: {} });
    await local.locator("[data-local-analysis-context='grade']").fill(changedGrade);
    await jointField.fill("{");
    await local.getByRole("button", { name: "로컬 초안 저장", exact: true }).click();
    await local
      .getByText("로컬 후보를 처리하지 못했습니다. 형식·용량·판본을 확인하세요.", { exact: true })
      .waitFor();
    assert.match(await local.locator("[data-local-summary]").textContent(), /^초안 v1 ·/u);
    assert.equal(await jointField.inputValue(), "{");
    assert.equal(
      await local.locator("[data-local-analysis-context='grade']").inputValue(),
      changedGrade,
    );
    assert.equal(await local.getByLabel("추출 내용", { exact: true }).inputValue(), editedBody);
    assert.equal(await results.count(), 0);
    await local.getByRole("button", { name: "로컬 초안 다시 불러오기", exact: true }).click();
    await results.waitFor({ state: "attached" });
    assert.match(await local.locator("[data-local-summary]").textContent(), /^초안 v1 ·/u);
    for (const [kind, json] of Object.entries(contexts))
      assert.equal(
        await local.locator(`[data-local-analysis-context='${kind}']`).inputValue(),
        json,
      );
    await local.getByLabel("검수 블록", { exact: true }).selectOption("4");
    await local.getByLabel("표 항목", { exact: true }).selectOption("1");
    assert.equal(
      await local.getByLabel("추출 내용", { exact: true }).inputValue(),
      originalBody.replace(/\r\n?/gu, "\n"),
    );
    assert.equal(await results.textContent(), initialRaw);
    await page.screenshot({ path: resolve(root, "work/local-joint-analysis-synthetic.png") });
    // A different block count proves replacement, beyond resetting the requests.
    const replacement = structuredClone(fixture.data);
    replacement.blocks.push(structuredClone(replacement.blocks.at(-1)));
    // A replacement file must clear all five requests and all derived output.
    await local.getByLabel("kordoc 결과 JSON").setInputFiles({
      name: "synthetic-local-joint-replacement.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(replacement)),
    });
    await local
      .getByText("로컬 후보를 불러왔습니다. 원문을 대조하세요.", { exact: true })
      .waitFor();
    assert.ok(
      (await local.locator("[data-local-summary]").textContent()).includes(
        `${replacement.blocks.length}개 블록`,
      ),
    );
    assert.equal(await results.count(), 0);
    for (const kind of Object.keys(contexts))
      assert.equal(await local.locator(`[data-local-analysis-context='${kind}']`).inputValue(), "");
    assert.equal(JSON.stringify(await f.store.get("review-data/" + student.student.id)), before);
    assert.equal(
      u.requests.filter(
        (request) => request.path === "/api/trace/review" && request.method === "POST",
      ).length,
      0,
    );
    assert.equal(pdfDownloadAttempts, 0, "local JSON analysis must not download a PDF");
    assert.deepEqual(u.errors, []);
  },
);

test(
  "local analysis tables navigate exact extraction inputs and retain isolated draft lifecycle",
  { timeout: 120000 },
  async (t) => {
    const { localNarrativeLinkFixture } =
      await import("../fixtures/record-extract/local-narrative-link-corpus.mjs");
    const { fingerprintLocalNarrativeInput, analyzeLocalNarratives } =
      await import("../../lib/trace/record-extract/local-narrative.ts");
    const { analyzeLocalJointNarratives } =
      await import("../../lib/trace/record-extract/local-joint-narratives.ts");
    const f = localNarrativeLinkFixture({ page: "next-page" });
    f.data.blocks[2].table.cells[3][2].text = "<img src=x onerror=alert(1)>";
    const unsupported = f.data.blocks[2].table.cells[3].map((c) => ({ ...c }));
    unsupported[2].text = "가".repeat(121);
    f.data.blocks[2].table.cells.push(unsupported);
    f.data.blocks[2].table.rows++;
    const cell = (text, rowSpan = 1, colSpan = 1) => ({ text, rowSpan, colSpan });
    const markerId = `p2-b${f.data.blocks.length}`;
    f.data.blocks.push({
      type: "table",
      pageNumber: 2,
      table: {
        rows: 2,
        cols: 1,
        cells: [[cell("과목/세부능력및특기사항")], [cell("해당 사항 없음")]],
      },
    });
    f.context.blockKinds[markerId] = "subject";
    f.data.blocks.push({ type: "heading", pageNumber: 2, text: "2. 출결상황" });
    const attendanceId = `p2-b${f.data.blocks.length}`;
    const top = Array.from({ length: 15 }, () => cell(""));
    top[0] = cell("학년", 2);
    top[1] = cell("수업일수", 2);
    top[14] = cell("특기사항", 2);
    ["결석일수", "지각", "조퇴", "결과"].forEach((name, i) => {
      top[2 + i * 3] = cell(name, 1, 3);
    });
    const sub = Array.from({ length: 15 }, (_, i) =>
      cell(i >= 2 && i < 14 ? ["질병", "미인정", "기타"][(i - 2) % 3] : ""),
    );
    const row = ["1", "190", ...Array(12).fill("0"), "PRIVATE_NOTE_CANARY"].map((x) => cell(x));
    row[3].text = "";
    row[4].text = "BAD";
    f.data.blocks.push({
      type: "table",
      pageNumber: 2,
      table: { rows: 3, cols: 15, cells: [top, sub, row], hasHeader: true },
    });
    const dataJson = JSON.stringify(f.data);
    const narrative = JSON.stringify({
      ...f.context,
      parentDataDigest: await fingerprintLocalNarrativeInput(dataJson),
    });
    const base = await analyzeLocalNarratives(dataJson, narrative);
    const jointContext = {
      parentDataDigest: base.parentDataDigest,
      narrativeContextDigest: base.contextDigest,
      excludedCatalogueTables: [],
    };
    const joint = await analyzeLocalJointNarratives(
      dataJson,
      narrative,
      JSON.stringify(jointContext),
    );
    const contexts = {
      grade: JSON.stringify(f.context.courseContext),
      attendance: JSON.stringify({ tableKinds: { [attendanceId]: "attendance" } }),
      narrative,
      narrativeJoint: JSON.stringify(jointContext),
      narrativeLinks: JSON.stringify({
        parentDataDigest: base.parentDataDigest,
        narrativeContextDigest: base.contextDigest,
        jointDigest: joint.jointDigest,
        links: [
          { from: f.source.input, to: f.fragments[0].input },
          { from: f.fragments[0].input, to: f.fragments[1].input },
        ],
        pageFrameHints: [],
      }),
    };
    const page = await browser.newPage({ viewport: { width: 1360, height: 1100 } });
    t.after(() => page.close());
    const errors = [],
      requests = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (
        !["localhost", "127.0.0.1"].includes(url.hostname) ||
        url.pathname.startsWith("/api/trace/") ||
        url.pathname.endsWith(".pdf")
      ) {
        requests.push(url.pathname);
        return route.abort();
      }
      return route.continue();
    });
    await page.addInitScript(() => {
      globalThis.__localViewIo = { active: false, calls: 0 };
      const wrap = (owner, key) => {
        const original = owner[key];
        owner[key] = function (...args) {
          if (globalThis.__localViewIo.active) globalThis.__localViewIo.calls++;
          return Reflect.apply(original, this, args);
        };
      };
      wrap(globalThis, "fetch");
      wrap(XMLHttpRequest.prototype, "send");
      wrap(Navigator.prototype, "sendBeacon");
      wrap(Storage.prototype, "setItem");
      wrap(IDBFactory.prototype, "open");
    });
    await page.goto(baseURL + "/local-joint-scope-check");
    await page.locator("[data-local-scope-ready='true']").waitFor();
    await page.evaluate(() => {
      globalThis.__localViewIo.active = true;
    });
    const local = page
      .locator("details")
      .filter({ has: page.locator("summary", { hasText: "로컬 후보 검수" }) });
    await local.locator("summary").click();
    await local.getByLabel("kordoc 결과 JSON").setInputFiles({
      name: "synthetic-local-view.json",
      mimeType: "application/json",
      buffer: Buffer.from(dataJson),
    });
    await local.locator("[data-local-summary]").waitFor();
    for (const [kind, json] of Object.entries(contexts))
      await local.locator(`[data-local-analysis-context='${kind}']`).fill(json);
    const analyze = local.getByRole("button", { name: "분석", exact: true });
    const raw = local.locator("[data-local-analysis-results]");
    await analyze.click();
    await raw.waitFor({ state: "attached" });
    const initial = JSON.parse(await raw.textContent());
    assert.equal(
      initial.grade.gradeTables[0].rows.find((r) => r.row === 2).fields.rawScore.value,
      0,
      "PREMISE: synthetic zero grade survives parser",
    );
    assert.equal(initial.attendance.attendanceTables[0].rows[0].fields["absence.illness"].value, 0);
    assert.equal(initial.sourceRecordMarkers.length, 1);
    assert.equal(
      await local.locator("[data-local-result-view]").count(),
      1,
      "UI_RED: local candidate analysis needs structured comparison view",
    );
    const view = local.locator("[data-local-result-view]");
    assert.ok((await view.textContent()).includes("미검증"));
    assert.ok((await view.textContent()).includes("PDF 원본 위치 아님"));
    const grade = view.locator("[data-local-grade-table='p1-b2']");
    const zero = grade.locator("[data-local-result-row='2'] [data-local-field='rawScore']");
    assert.equal(await zero.locator("[data-local-field-value]").textContent(), "0");
    const attendance = view.locator(`[data-local-attendance-table='${attendanceId}']`);
    assert.equal(
      await attendance
        .locator("[data-local-field='absence.illness'] [data-local-field-value]")
        .textContent(),
      "0",
    );
    assert.equal(
      await attendance
        .locator("[data-local-field='absence.unexcused'] [data-local-field-value]")
        .textContent(),
      "",
    );
    assert.equal(
      await attendance
        .locator("[data-local-field='absence.unexcused'] [data-local-field-state]")
        .textContent(),
      "누락",
    );
    assert.equal(
      await attendance
        .locator("[data-local-field='absence.other'] [data-local-field-state]")
        .textContent(),
      "형식 오류",
    );
    assert.ok((await grade.textContent()).includes("학점"));
    assert.ok((await grade.textContent()).includes("등급 체계"));
    assert.equal(
      await grade
        .locator(
          "[data-local-result-row='2'] [data-local-field='credits'] [data-local-field-value]",
        )
        .textContent(),
      "3",
    );
    assert.equal(
      await grade
        .locator("[data-local-result-row='2'] [data-local-field='rank'] [data-local-field-value]")
        .textContent(),
      "",
    );
    assert.equal(
      await grade
        .locator("[data-local-result-row='2'] [data-local-field='scale'] [data-local-field-value]")
        .textContent(),
      "rank5",
    );
    assert.equal(
      await view.locator(`[aria-label="추출 원문 표기"] [data-local-source='${markerId}']`).count(),
      1,
    );
    assert.equal(await view.locator("img").count(), 0);
    assert.ok(!(await view.textContent()).includes("PRIVATE_NOTE_CANARY"));
    assert.ok(
      initial.grade.issues.some((issue) => issue.code === "ROW_TEXT_UNSUPPORTED"),
      "PREMISE: overlong synthetic row is rejected by the unchanged parser",
    );
    assert.ok(
      (await view.textContent()).includes("ROW_TEXT_UNSUPPORTED"),
      "unsupported grade ledger/issue stays visible",
    );
    for (const kind of ["narrative", "narrativeJoint", "narrativeLinks"])
      assert.equal(await view.locator(`[data-local-kind='${kind}']`).count(), 1);
    assert.equal(
      await view.locator("[data-local-narrative-segment]").count(),
      initial.narrative.narratives.reduce((n, row) => n + row.segments.length, 0),
    );
    assert.ok((await view.textContent()).includes("해당 사항 없음"));
    const summaryBefore = await local.locator("[data-local-summary]").textContent();
    await zero.locator("[data-local-source]").first().click();
    assert.equal(await local.getByLabel("검수 블록", { exact: true }).inputValue(), "2");
    assert.equal(await local.getByLabel("추출 내용", { exact: true }).inputValue(), "0/61.2");
    const credits = grade.locator("[data-local-result-row='2'] [data-local-field='credits']");
    await credits.locator("[data-local-source]").first().click();
    assert.equal(await local.getByLabel("추출 내용", { exact: true }).inputValue(), "3");
    for (let i = 0; i < 2; i++) {
      const segment = initial.narrative.narratives[i].segments[0];
      assert.equal(segment.input.blockId, "p1-b4", "PREMISE: two ranges share a raw cell");
      const link = view.locator(`[data-local-narrative-index='${i}'] [data-local-source]`).first();
      await link.click();
      const source = f.data.blocks[4].table.cells[1][0].text;
      assert.equal(await local.getByLabel("검수 블록", { exact: true }).inputValue(), "4");
      // Native textarea values normalize CRLF; the read-only highlight retains raw offsets.
      assert.equal(
        await local.getByLabel("추출 내용", { exact: true }).inputValue(),
        source.replace(/\r\n?/g, "\n"),
      );
      const expected = source
        .slice(segment.input.start, segment.input.end)
        .replace(
          /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u202A-\u202E\u2066-\u2069]/gu,
          (c) => "[U+" + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0") + "]",
        );
      assert.equal(await local.locator("[data-local-highlight]").textContent(), expected);
    }
    assert.equal(
      await local
        .locator('[aria-label="추출 근거 입력"]')
        .evaluate((el) => el === document.activeElement),
      true,
    );
    await page.screenshot({ path: resolve(root, "work/local-analysis-view-public-desktop.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await view.locator("[data-local-narrative-index='1'] [data-local-source]").first().click();
    const highlightedBox = await local.locator("[data-local-highlight]").boundingBox();
    assert.ok(
      highlightedBox && highlightedBox.y >= 0 && highlightedBox.y + highlightedBox.height <= 844,
      "mobile navigation reveals the highlighted range",
    );
    await page.screenshot({ path: resolve(root, "work/local-analysis-view-public-mobile.png") });
    await page.setViewportSize({ width: 1360, height: 1100 });
    assert.equal(await raw.textContent(), JSON.stringify(initial, null, 2));
    assert.equal(await local.locator("[data-local-summary]").textContent(), summaryBefore);
    for (const [kind, json] of Object.entries(contexts))
      assert.equal(
        await local.locator(`[data-local-analysis-context='${kind}']`).inputValue(),
        json,
      );
    await zero.locator("[data-local-source]").first().click();
    const oversizedEdit = "가".repeat(100001); // local-candidate scan's unchanged per-string limit.
    await local.getByLabel("추출 내용", { exact: true }).fill(oversizedEdit);
    await local.getByRole("button", { name: "수정 적용", exact: true }).click();
    await local
      .getByText("로컬 후보를 처리하지 못했습니다. 형식·용량·판본을 확인하세요.", { exact: true })
      .waitFor();
    assert.equal(
      (await local.getByLabel("추출 내용", { exact: true }).inputValue()) === oversizedEdit,
      true,
      "REJECTED_EDIT_RED: failed source edit must retain unsaved input",
    );
    assert.equal(
      await local.getByRole("button", { name: "수정 적용", exact: true }).isDisabled(),
      false,
    );
    assert.equal(
      await local.getByRole("button", { name: "이 블록 직접 확인 표시", exact: true }).isDisabled(),
      true,
    );
    assert.equal(
      await local.getByRole("button", { name: "로컬 초안 저장", exact: true }).isDisabled(),
      true,
    );
    assert.equal(await local.getByLabel("검수 블록", { exact: true }).isDisabled(), true);
    assert.equal(await local.locator("[data-local-summary]").textContent(), summaryBefore);
    await local.getByLabel("추출 내용", { exact: true }).fill("1/61.2");
    assert.equal(await view.count(), 0, "dirty edit removes stale navigation");
    assert.equal(await raw.count(), 0);
    await local.getByRole("button", { name: "수정 적용", exact: true }).click();
    await analyze.click();
    await raw.waitFor({ state: "attached" });
    const changed = JSON.parse(await raw.textContent());
    assert.equal(
      changed.grade.gradeTables[0].rows.find((r) => r.row === 2).fields.rawScore.value,
      1,
    );
    assert.ok(
      (await local.locator("[data-local-result-view]").textContent()).includes("HINTS_STALE"),
      "edited source invalidates previous narrative context",
    );
    await local.getByRole("button", { name: "로컬 초안 저장", exact: true }).click();
    await local
      .getByText("로컬 초안을 저장했습니다. 운영 자료는 변경되지 않았습니다.", { exact: true })
      .waitFor();
    await local.getByRole("button", { name: "로컬 초안 다시 불러오기", exact: true }).click();
    await raw.waitFor({ state: "attached" });
    assert.deepEqual(JSON.parse(await raw.textContent()), changed);
    assert.equal(
      await local.locator("[data-local-highlight]").count(),
      0,
      "requery cannot retain a stale range",
    );
    await page.getByRole("button", { name: "가상 학생 B", exact: true }).click();
    assert.equal(await local.locator("[data-local-result-view]").count(), 0);
    assert.equal(await raw.count(), 0);
    assert.equal(await local.locator("[data-local-highlight]").count(), 0);
    assert.equal(await local.evaluate((element) => element.open), false);
    await local.locator("summary").first().click();
    await local.getByLabel("kordoc 결과 JSON").setInputFiles({
      name: "same-ids-new-candidate.json",
      mimeType: "application/json",
      buffer: Buffer.from(dataJson),
    });
    await local.locator("[data-local-summary]").waitFor();
    assert.equal(
      await local.locator("[data-local-result-view]").count(),
      0,
      "same block IDs cannot revive previous results",
    );
    assert.equal(
      await local
        .getByRole("button", { name: "로컬 초안 다시 불러오기", exact: true })
        .isDisabled(),
      true,
    );
    assert.deepEqual(requests, []);
    assert.equal(await page.evaluate(() => globalThis.__localViewIo.calls), 0);
    assert.deepEqual(errors, []);
  },
);

test(
  "G10 teacher explores a pattern, consults the student's own entry and saves only subject evidence",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("연결검토학생"),
      a = await f.register("연결교사", "teacher");
    await f.group([a], [s]);
    await syntheticReview(f, s, [
      {
        id: "subject2",
        kind: "subject",
        grade: 1,
        semester: 2,
        area: "",
        subject: "과학탐구실험1",
        subjectGroup: "과학",
        credits: 1,
        sourcePage: "8",
        text: "공을 같은 높이에서 떨어뜨려 바닥 재질에 따라 되튀는 높이를 비교했다. 바닥의 탄성 차이를 가능한 설명으로 제안했다.",
      },
    ]);
    await f.service.write(s.account.id, crypto.randomUUID(), "saveEntry", {
      studentId: s.student.id,
      revision: 0,
      kind: "activity",
      title: "가상 관찰표",
      body: "같은 높이에서 놓은 공이 천 위에서 더 낮게 튀었다. 다음에는 바닥의 탄성 이외에 어떤 조건을 같게 해야 할까?",
      year: 2026,
    });
    const u = await ui(f, a.account),
      page = u.page;
    await openReview(u, "연결검토학생");
    await page.getByRole("tab", { name: "기록 지도", exact: true }).click();
    await page.getByRole("button", { name: "탐구 연결", exact: true }).click({ timeout: 8000 });
    const panel = page.getByRole("region", { name: "세특과 탐구 연결" });
    const selector = panel.getByLabel("세특 선택", { exact: true });
    await selector.selectOption("subject2");
    const chip = panel.locator(".inq-chips button").filter({ hasText: "바닥별 공의 튀어 오름" });
    await chip.click();
    await panel.getByLabel("학생 탐구 기록", { exact: true }).selectOption({ index: 1 });
    await panel.getByText(/세특과 학생 기록의 공통어/).waitFor();
    await panel.getByRole("button", { name: "3-B 현상 분류형", exact: true }).click();
    const wiki = panel.locator(".inq-wiki");
    assert.match(await wiki.innerText(), /세특에서 찾은 사례 개념 · 탄성/);
    assert.match(await wiki.innerText(), /같은 표현을 찾지 못한 개념 · 에너지 전환/);
    const related = wiki.getByLabel("관련 활동 비교", { exact: true });
    await related.selectOption("02-01", { timeout: 4000 });
    const travel = wiki.getByRole("button", { name: "비교한 활동으로 이동" });
    assert.match(await wiki.innerText(), /같은 패턴/);
    assert.ok(await travel.isEnabled());
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await wiki.screenshot({ path: resolve(root, "work/g26-" + width + ".png") });
      assert.ok(
        await wiki.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            el.getBoundingClientRect().right <= innerWidth + 1,
        ),
      );
    }
    const reason = panel.getByRole("textbox", { name: "연결을 검토하는 이유", exact: true });
    await reason.fill("바닥의 차이를 설명한 부분과 아직 확인하지 않은 원인을 구분한다.");
    assert.ok(await travel.isDisabled());
    await reason.fill("");
    await travel.click();
    assert.match(await wiki.locator("h5").first().innerText(), /02-01/);
    assert.ok(
      await wiki
        .locator("h5")
        .first()
        .evaluate((el) => document.activeElement === el),
    );
    assert.notEqual(await panel.getByLabel("학생 탐구 기록", { exact: true }).inputValue(), "");
    await chip.click();
    await reason.fill("바닥의 차이를 설명한 부분과 아직 확인하지 않은 원인을 구분한다.");
    await chip.click();
    assert.ok((await reason.inputValue()).includes("바닥의 차이"));
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 860 });
      await panel.screenshot({ path: resolve(root, "work/g10-" + width + ".png") });
      assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    }
    await selector.selectOption("subject1");
    assert.equal(await panel.locator(".inq-wiki").count(), 0);
    assert.equal(await panel.getByLabel("학생 탐구 기록", { exact: true }).inputValue(), "");
    await panel.getByLabel("활동 검색", { exact: true }).fill("03-02");
    await panel.getByRole("button", { name: /03-02 바닥별 공의 튀어 오름/ }).click();
    await panel.getByRole("button", { name: "3-B 현상 분류형", exact: true }).waitFor();
    await panel
      .getByText(/결과를 조건별로 나열함/)
      .first()
      .waitFor();
    await panel.getByLabel("학생 탐구 기록", { exact: true }).selectOption({ index: 1 });
    await panel.getByText(/같은 높이에서 놓은 공이/).waitFor();
    await panel.getByRole("button", { name: /비교용 · 활동/ }).click();
    await panel.getByText(/학생 작성 · 활동/).waitFor();
    await panel.getByLabel("학생 탐구 기록", { exact: true }).selectOption({ index: 0 });
    assert.equal(
      await panel
        .getByRole("button", { name: "3-B 현상 분류형", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await panel.getByLabel("학생 탐구 기록", { exact: true }).selectOption({ index: 1 });
    const network = panel.getByRole("group", { name: "탐구 지식 그래프" });
    await network.getByText("학생 기록과 겹치는 사례 단어 없음").waitFor();
    await network.getByRole("button", { name: "탄성, 에너지 전환" }).click();
    await panel.getByText(/^사례의 개념 · 탄성, 에너지 전환/).waitFor();
    await panel.getByRole("button", { name: "같은 패턴의 활동 모아보기" }).click();
    assert.equal(await panel.locator(".inq-list button").count(), 2);
    await panel.getByRole("button", { name: "세특 원문 열기" }).click();
    await page
      .getByRole("dialog")
      .getByText("조건을 바꾼 실험의 결과를 비교했다.", { exact: false })
      .first()
      .waitFor();
    await page.keyboard.press("Escape");
    const add = panel.getByRole("button", { name: "미검토 연결을 초안에 추가" });
    assert.ok(await add.isDisabled());
    await panel
      .getByLabel("연결을 검토하는 이유", { exact: true })
      .fill("실험 조건을 비교한 이유를 물어본다.");
    await add.click();
    await page.getByRole("button", { name: "비공개 초안 저장", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "기록 지도를 저장했습니다." }).waitFor();
    const { RecordMapService } = await import("../../lib/trace/record-map-service.ts");
    const board = await new RecordMapService(f.store, f.secret).view(a.account, s.student.id);
    const [layer] = board.layers;
    assert.equal(layer.nodes.length, 3);
    assert.equal(layer.edges.length, 2);
    assert.ok(!JSON.stringify(layer).includes("천 위에서"));
    for (const item of [...layer.nodes, ...layer.edges])
      assert.deepEqual(item.evidenceIds, ["subject1"]);
    await page.getByRole("button", { name: "근거 위키", exact: true }).click();
    await page
      .getByRole("region", { name: "기록 근거 위키" })
      .getByText(/3-B 현상 분류형/)
      .first()
      .waitFor();
    assert.deepEqual(u.errors, []);
    await page.close();
  },
);

test(
  "G11 teacher follows exact concept evidence across subjects and grades without writing",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("흐름검토학생"),
      a = await f.register("흐름교사", "teacher");
    await f.group([a], [s]);
    const subject = (id, grade, semester, name, text) => ({
      id,
      kind: "subject",
      grade,
      semester,
      area: "",
      subject: name,
      subjectGroup: "과학",
      credits: 2,
      text,
      sourcePage: "8",
    });
    await syntheticReview(f, s, [
      subject("a1", 1, 2, "통합과학1", "열전달을 관찰하고 탄성 차이를 기록했다."),
      subject("a2", 2, null, "물리학", "탄성과 충격량을 함께 설명했다."),
      subject("a3", 3, 1, "체육", "충격량을 줄이는 자세를 비교했다."),
      subject("a4", 2, 2, "과학탐구실험1", "탄성을 측정하는 방법을 수정했다."),
      ...Array.from({ length: 7 }, (_, i) =>
        subject("p" + i, 1, 1, "생명과학", "세포호흡을 살펴봤다. 기록 " + (i + 1)),
      ),
    ]);
    const { page, errors, requests } = await ui(f, a.account);
    await openReview({ page }, "흐름검토학생");
    await page.getByRole("tab", { name: "기록 지도", exact: true }).click();
    await page.getByRole("button", { name: "탐구 연결", exact: true }).click();
    await page
      .getByRole("button", { name: "학년·교과 흐름", exact: true })
      .click({ timeout: 6000 });
    const trail = page.getByRole("region", { name: "학년·교과 탐구 흐름" });
    await trail.getByRole("button", { name: /^탄성 · 3건/ }).click();
    await trail
      .getByText(/학기 미기재/)
      .first()
      .waitFor();
    assert.equal(await trail.getByRole("button", { name: /^근거 확인 / }).count(), 3);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await trail.screenshot({ path: resolve(root, "work/g11-" + width + ".png") });
      assert.ok(await trail.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    }
    await trail.getByRole("button", { name: /^세포 호흡 · 7건/ }).click();
    assert.equal(await trail.locator(".trail-points button").count(), 6);
    await trail.getByRole("button", { name: "다음 묶음" }).click();
    await trail
      .locator(".trail-inspector article")
      .getByText(/기록 7/)
      .waitFor();
    assert.equal(await trail.locator(".trail-inspector mark").textContent(), "세포호흡");
    await trail.getByRole("button", { name: "근거 목록 보기" }).click();
    assert.equal(await trail.locator(".trail-all button").count(), 7);
    await trail.locator(".trail-all button").first().click();
    await trail.getByRole("button", { name: "그림으로 보기" }).click();
    assert.ok(await trail.getByRole("button", { name: "이전 묶음" }).isDisabled());
    for (const scope of [/^여러 학년/, /^여러 과목/]) {
      await trail.getByRole("button", { name: scope }).click();
      assert.equal(await trail.getByRole("button", { name: /^세포 호흡/ }).count(), 0);
    }
    await trail.getByRole("button", { name: /^탄성 · 3건/ }).click();
    await trail.getByRole("button", { name: /^근거 확인 .*물리학/ }).click();
    await page.getByRole("dialog").getByText("탄성과 충격량을 함께 설명했다.").waitFor();
    await page.keyboard.press("Escape");
    await trail.getByRole("button", { name: /^충격량 · 2건/ }).click();
    assert.equal(await trail.getByRole("button", { name: /^근거 확인 / }).count(), 2);
    assert.equal(await trail.getByRole("button", { name: /^근거 확인 .*통합과학1/ }).count(), 0);
    await trail.getByRole("button", { name: /^탐구 연결로 보기 .*체육/ }).click();
    const selector = page.getByLabel("세특 선택", { exact: true });
    assert.equal(await selector.inputValue(), "a3");
    assert.ok(await selector.evaluate((el) => el === document.activeElement));
    assert.deepEqual(errors, []);
    assert.equal(requests.filter((r) => r.method === "POST").length, 0);
    await page.close();
  },
);

test(
  "G12 teachers check suggestions and compare questions without copying student notes",
  { timeout: 90000 },
  async () => {
    const f = await fixture(),
      s = await f.register("질문검토학생"),
      a = await f.register("판단교사", "teacher"),
      b = await f.register("동료교사", "teacher");
    await f.group([a, b], [s]);
    await syntheticReview(f, s, [
      {
        id: "topic2",
        kind: "subject",
        grade: 2,
        semester: 1,
        area: "",
        subject: "과학탐구실험1",
        subjectGroup: "과학",
        credits: 1,
        sourcePage: "8",
        text: "높이를 달리하여 바닥별로 공의 탄성을 비교했다.",
      },
    ]);
    const ids = [crypto.randomUUID(), crypto.randomUUID()];
    for (const [i, year] of [2025, 2026].entries())
      await f.service.write(s.account.id, ids[i], "saveEntry", {
        studentId: s.student.id,
        revision: 0,
        kind: "question",
        year,
        title: i ? "두 번째 질문" : "첫 질문",
        body: i ? "탄성은 바닥 재질에 따라 어떻게 다를까?" : "높이에 따라 얼마나 튈까?",
      });
    const u = await ui(f, a.account),
      { page, errors } = u;
    page.setDefaultTimeout(6000);
    try {
      await openReview(u, "질문검토학생");
      await page.getByRole("tab", { name: "기록 지도", exact: true }).click();
      const panel = page.getByRole("region", { name: "세특과 탐구 연결" });
      await page.getByRole("button", { name: "탐구 연결", exact: true }).click();
      const source = panel.getByLabel("세특 선택", { exact: true });
      await source.selectOption("topic2");
      const timeline = panel.getByRole("region", { name: "학생 질문 타임라인" });
      await timeline.getByRole("button", { name: /2026.*두 번째 질문/ }).click();
      await panel.getByText(/두 기록의 공통 개념.*탄성/).waitFor();
      await timeline.getByLabel("다른 연도 질문").selectOption(ids[0]);
      const pair = timeline.getByRole("region", { name: "연도별 질문 비교" });
      await pair.getByText("높이에 따라 얼마나 튈까?").waitFor();
      await pair.getByText("탄성은 바닥 재질에 따라 어떻게 다를까?").waitFor();
      await panel.locator(".inq-chips button").filter({ hasText: "바닥별 공의 튀어 오름" }).click();
      const field = panel.getByRole("region", { name: "추천 검토" });
      await field.getByRole("button", { name: "적합", exact: true }).click();
      await page.getByRole("button", { name: "비공개 초안 저장", exact: true }).click();
      await page
        .getByText(/판단 이유를 입력/)
        .first()
        .waitFor();
      await field.getByLabel("판단 이유", { exact: true }).fill("바닥과 높이를 함께 비교했다.");
      await field
        .getByLabel("후속 상담 질문", { exact: true })
        .fill("조건 하나만 바꾼다면 무엇을 바꿀까요?");
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 950 });
        await panel.screenshot({ path: resolve(root, "work/g12-" + width + ".png") });
        assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      }
      const rationale = panel.getByRole("textbox", { name: "연결을 검토하는 이유" });
      await rationale.fill("아직 추가하지 않은 연결 이유");
      await panel.locator(".inq-reviews summary").click();
      await panel.locator(".inq-reviews button").first().click();
      assert.equal(await rationale.inputValue(), "아직 추가하지 않은 연결 이유");
      await source.selectOption("subject1");
      await panel.getByLabel("활동 검색", { exact: true }).fill("03-02");
      await panel
        .locator(".inq-list")
        .getByRole("button", { name: /03-02 바닥별 공의 튀어 오름/ })
        .click();
      await field.getByRole("button", { name: "추천 누락" }).click();
      await field.getByLabel("판단 이유", { exact: true }).fill("조건별 비교를 수업 중 확인했다.");
      await source.selectOption("topic2");
      await panel.locator(".inq-chips button").filter({ hasText: "바닥별 공의 튀어 오름" }).click();
      assert.equal(
        await field.getByLabel("판단 이유", { exact: true }).inputValue(),
        "바닥과 높이를 함께 비교했다.",
      );
      assert.equal(u.requests.filter((x) => x.method === "POST").length, 0);
      await page.getByRole("button", { name: "비공개 초안 저장", exact: true }).click();
      await page.getByRole("status").filter({ hasText: "기록 지도를 저장했습니다." }).waitFor();
      const { RecordMapService } = await import("../../lib/trace/record-map-service.ts");
      const service = new RecordMapService(f.store, f.secret);
      const [saved] = (await service.view(a.account, s.student.id)).layers;
      assert.deepEqual(saved.judgments.map((j) => j.verdict).sort(), ["fit", "missed"]);
      for (const token of [...ids, "두 번째 질문", "탄성은 바닥", "높이에 따라 얼마나"])
        assert.ok(!JSON.stringify(saved).includes(token));
      assert.equal((await service.view(b.account, s.student.id)).layers.length, 0);
      await page.getByRole("button", { name: "담당 교사와 지도 공유", exact: true }).click();
      await page.getByRole("button", { name: "공유 철회하고 초안 저장" }).waitFor();
      assert.equal((await service.view(b.account, s.student.id)).layers[0].judgments.length, 2);
      const peerId = crypto.randomUUID();
      await service.write(b.account.id, peerId, s.student.id, "saveLayer", {
        revision: 2,
        layer: {
          title: "두 번째 관점",
          nodes: [],
          edges: [],
          status: "shared",
          dataRevision: 1,
          judgments: [
            {
              evidenceId: "topic2",
              activityId: "03-02",
              verdict: "hold",
              reason: "높이 통제 여부를 확인한다.",
              question: "기준 높이는 어떻게 정했나요?",
            },
          ],
        },
      });
      await page.reload();
      await openReview(u, "질문검토학생");
      await page.getByRole("tab", { name: "기록 지도", exact: true }).click();
      await page.getByLabel("비교할 지도 1", { exact: true }).selectOption(saved.id);
      await page.getByLabel("비교할 지도 2", { exact: true }).selectOption(peerId);
      const both = page.getByRole("region", { name: "탐구 추천 판단 비교" });
      for (const text of [
        "바닥과 높이를 함께 비교했다.",
        "높이 통제 여부를 확인한다.",
        "기준 높이는 어떻게 정했나요?",
        "조건 하나만 바꾼다면 무엇을 바꿀까요?",
      ])
        await both.getByText(text, { exact: true }).waitFor();
      assert.equal(await both.locator("article").count(), 1);
      const filter = both.getByLabel("판단 비교 필터", { exact: true });
      for (const option of ["different", "hold", "missed", "noQuestion", "all"]) {
        await filter.selectOption(option, { timeout: 4000 });
        assert.equal(
          await both.locator("article").count(),
          ["missed", "noQuestion"].includes(option) ? 0 : 1,
        );
      }
      await both.getByText("교사 토론에서 확인할 근거", { exact: true }).click();
      assert.match(await both.innerText(), /판단을 보류한 이유/);
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 950 });
        await both.screenshot({ path: resolve(root, "work/g12-compare-" + width + ".png") });
        assert.ok(await both.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      }
      await both.getByRole("button", { name: /세특 원문 열기/ }).click();
      await page
        .getByRole("dialog")
        .getByText("높이를 달리하여 바닥별로 공의 탄성을 비교했다.")
        .waitFor();
      await page.keyboard.press("Escape");
      assert.equal(u.requests.filter((x) => x.method === "POST").length, 2);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "G12 same-map conflicts keep both teachers' inputs and old shared judgments can be withdrawn",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("지도수정학생"),
      a = await f.register("지도수정교사", "teacher"),
      b = await f.register("다른교사", "teacher");
    await f.group([a, b], [s]);
    await syntheticReview(f, s);
    const { RecordMapService } = await import("../../lib/trace/record-map-service.ts");
    const svc = new RecordMapService(f.store, f.secret),
      sid = s.student.id;
    const layer = {
      title: "검토 중인 지도",
      dataRevision: 1,
      status: "draft",
      nodes: [],
      edges: [],
      judgments: [
        {
          evidenceId: "subject1",
          activityId: "03-02",
          verdict: "hold",
          reason: "첫 판단",
          question: "",
        },
      ],
    };
    const id = crypto.randomUUID();
    await svc.write(a.account.id, id, sid, "saveLayer", { revision: 0, layer });
    const u = await ui(f, a.account),
      { page } = u;
    const enter = async () => {
      await openReview(u, "지도수정학생");
      await page.getByRole("tab", { name: "기록 지도", exact: true }).click();
    };
    try {
      page.setDefaultTimeout(5500);
      await enter();
      await page.getByLabel("지도 제목", { exact: true }).fill("내 입력");
      await page.route(
        "**/api/trace/review?**",
        (route) => route.fulfill({ status: 503, json: { error: "가상 일시 장애" } }),
        { times: 1 },
      );
      const reload = page.getByRole("button", { name: "평가 자료 새로 불러오기", exact: true });
      await reload.click();
      await page.getByText(/가상 일시 장애/).waitFor();
      await reload.click();
      await page.getByLabel("지도 제목", { exact: true }).waitFor();
      assert.equal(await page.getByLabel("지도 제목", { exact: true }).inputValue(), "내 입력");
      const updated = {
        ...layer,
        id,
        status: "shared",
        judgments: [
          ...layer.judgments,
          { ...layer.judgments[0], activityId: "03-03", reason: "다른 탭에서 추가한 판단" },
        ],
      };
      await svc.write(a.account.id, crypto.randomUUID(), sid, "saveLayer", {
        revision: 1,
        layer: updated,
      });
      const save = page.getByRole("button", { name: "비공개 초안 저장", exact: true });
      await save.click();
      await page.locator(".record-map").getByRole("alert").waitFor();
      for (let i = 0; i < 2; i++) {
        await page.getByRole("button", { name: "지도 새로 불러오기" }).click();
        await page.getByRole("button", { name: "내 입력을 새 초안으로 분리" }).waitFor();
        assert.ok(await save.isDisabled());
      }
      await page.getByRole("button", { name: "내 입력을 새 초안으로 분리" }).click();
      await save.click();
      await page.getByRole("status").filter({ hasText: "기록 지도를 저장했습니다." }).waitFor();
      const board = await svc.view(a.account, sid);
      assert.equal(board.layers.length, 2);
      assert.equal(board.layers.find((l) => l.id === id).judgments.length, 2);
      assert.equal(board.layers.find((l) => l.id !== id).title, "내 입력");
      const { ReviewService } = await import("../../lib/trace/review-service.ts");
      const r = new ReviewService(f.store, f.secret),
        { data } = await r.view(f.admin, sid);
      await r.write(f.admin.id, crypto.randomUUID(), sid, "saveData", {
        revision: 1,
        data: { ...data, sourceVersion: "v2" },
      });
      await page.reload();
      await enter();
      await page.getByLabel("교사별 기록 지도", { exact: true }).selectOption(id);
      await page.getByLabel("비교할 지도 1", { exact: true }).selectOption(id);
      await page
        .locator(".map-compare-column")
        .getByText("다른 탭에서 추가한 판단", { exact: true })
        .waitFor();
      await page.getByRole("button", { name: "이전 판본 공유 철회", exact: true }).click();
      await page.getByRole("status").filter({ hasText: "기록 지도를 저장했습니다." }).waitFor();
      assert.equal((await svc.view(b.account, sid)).layers.length, 0);
      assert.deepEqual(
        (await svc.view(a.account, sid)).layers.find((l) => l.id === id).judgments,
        updated.judgments,
      );
      assert.deepEqual(u.errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "G13 student compares only personal questions across years, independently of print filters",
  { timeout: 90000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상질문학생"),
      other = await f.register("가상다른학생"),
      t = await f.register("가상담당교사", "teacher");
    await f.group([t], [s]);
    await f.write(other, other, "question", { title: "다른 학생의 질문" });
    await f.write(t, s, "feedback", {
      title: "공개 질문형 피드백",
      feedbackPublication: "published",
    });
    await f.write(t, s, "counseling", { title: "비공개 상담" });
    await f.write(s, s, "question", {
      year: 2024,
      title: "공이 튀는 높이",
      body: "공을 떨어뜨리는 높이에 따라 다시 튀는 높이가 달라질까?",
    });
    for (let n = 0; n < 31; n++) await f.write(s, s, "activity", { title: "활동 " + n });
    const firstId = crypto.randomUUID(),
      nextId = crypto.randomUUID();
    await f.write(
      s,
      s,
      "question",
      {
        year: 2026,
        title: "바닥의 재질",
        body: "출발 높이를 고정하면 바닥의 재질에 따라 공이 튀는 높이는 어떻게 달라질까?",
      },
      firstId,
    );
    await f.write(
      s,
      s,
      "question",
      {
        year: 2026,
        title: "바닥의 재질",
        body: "마찰이 다르면 결과도 다를까?",
      },
      nextId,
    );
    const u = await ui(f, s.account),
      { page } = u;
    page.setDefaultTimeout(5500);
    try {
      await page.getByRole("button", { name: /가상질문학생/ }).click({ timeout: 15000 });
      const portfolio = page.locator(".trace-student-portfolio");
      await portfolio.getByText("공개 질문형 피드백", { exact: true }).waitFor();
      const panel = portfolio.getByRole("region", { name: "내 탐구 질문 비교" });
      await panel.waitFor();
      const one = panel.getByRole("combobox", { name: "기준 질문", exact: true }),
        two = panel.getByRole("combobox", { name: "다른 학년도 질문", exact: true }),
        pair = panel.locator("article");
      assert.equal(await two.isDisabled(), true);
      assert.equal(await pair.count(), 0);
      const labels = await one.locator("option").allTextContents();
      assert.deepEqual(labels.slice(1), [
        "2024학년도 · 공이 튀는 높이",
        "2026학년도 · 바닥의 재질 (1)",
        "2026학년도 · 바닥의 재질 (2)",
      ]);
      assert.doesNotMatch(await portfolio.innerText(), /다른 학생의 질문|비공개 상담/);
      const before = u.requests.length;
      await one.selectOption(firstId);
      assert.equal(await two.locator("option").count(), 2);
      await two.selectOption({ index: 1 });
      assert.equal(await pair.count(), 2);
      assert.match(await pair.first().innerText(), /2024학년도/);
      assert.match(await pair.first().innerText(), /떨어뜨리는/);
      assert.match(await pair.last().innerText(), /출발 높이/);
      const overview = portfolio.getByRole("region", { name: "학년도별 탐구 기록" });
      const firstQuestion = overview.getByRole("button", { name: "2024학년도 질문 1건" });
      await firstQuestion.click();
      assert.equal(await portfolio.getByLabel("포트폴리오 학년도").inputValue(), "2024");
      assert.equal(await portfolio.getByLabel("포트폴리오 기록 종류").inputValue(), "question");
      assert.equal(await pair.count(), 2);
      await page.emulateMedia({ media: "print" });
      assert.equal(await overview.isVisible(), false);
      await page.emulateMedia({ media: "screen" });
      await firstQuestion.click();
      assert.equal(await portfolio.getByLabel("포트폴리오 기록 종류").inputValue(), "");
      await portfolio.getByRole("button", { name: "전체 기록 보기", exact: true }).click();
      assert.equal(await portfolio.getByLabel("포트폴리오 학년도").inputValue(), "");
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 950 });
        await overview.screenshot({ path: resolve(root, "work/g28-" + width + ".png") });
        assert.ok(await overview.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        await panel.screenshot({ path: resolve(root, "work/g13-" + width + ".png") });
        assert.ok(
          await panel.evaluate(
            (el) =>
              el.scrollWidth <= el.clientWidth + 1 &&
              el.getBoundingClientRect().right <= window.innerWidth + 1,
          ),
        );
      }
      await portfolio.getByLabel("포트폴리오 학년도").selectOption("2024");
      assert.equal(await portfolio.locator(".trace-entry").count(), 1);
      assert.equal(await pair.count(), 2);
      await page.emulateMedia({ media: "print" });
      assert.equal(await panel.isVisible(), false);
      assert.match(await portfolio.innerText(), /떨어뜨리는/);
      assert.doesNotMatch(await portfolio.innerText(), /출발 높이|내 탐구 질문 비교/);
      const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const loading = getDocument({
        data: new Uint8Array(await page.pdf({ format: "A4" })),
        useSystemFonts: true,
      });
      try {
        const pdf = await loading.promise;
        let text = "";
        for (let i = 1; i <= pdf.numPages; i++)
          text += (await (await pdf.getPage(i)).getTextContent()).items
            .map((item) => item.str)
            .join("");
        const printed = text.replace(/\s/g, "");
        assert.match(printed, /떨어뜨리는/);
        assert.doesNotMatch(printed, /출발높이|내탐구질문비교|바닥의재질/);
      } finally {
        await loading.destroy();
      }
      await page.emulateMedia({ media: "screen" });
      await one.selectOption(nextId);
      assert.equal(await pair.count(), 0);
      assert.equal(await two.inputValue(), "");
      await two.selectOption({ index: 1 });
      assert.match(await pair.last().innerText(), /마찰/);
      assert.equal(u.requests.length, before);
      assert.ok(
        !u.requests.some((r) => r.method !== "GET" || /review|evidence|record-map/.test(r.path)),
      );
      await f.write(s, s, "question", { year: 2025, title: "새로운 질문" });
      await portfolio.getByRole("button", { name: "포트폴리오 인쇄" }).click();
      await portfolio.getByText(/공개 자료가 변경/).waitFor();
      assert.equal(await pair.count(), 0);
      assert.equal(await one.inputValue(), "");
      assert.equal(await portfolio.getByLabel("포트폴리오 학년도").inputValue(), "2024");
      assert.deepEqual(u.errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "G13 student comparison guides empty and single-year portfolios without inventing a pair",
  { timeout: 90000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상새질문학생");
    for (const count of [0, 1]) {
      if (count) await f.write(s, s, "question", { title: "내가 관찰한 현상" });
      const u = await ui(f, s.account),
        { page } = u;
      try {
        await page.getByRole("button", { name: /가상새질문학생/ }).click({ timeout: 15000 });
        const panel = page.getByRole("region", { name: "내 탐구 질문 비교" });
        await panel.waitFor({ timeout: 5500 });
        assert.match(await panel.innerText(), count ? /한 학년도/ : /첫 질문/);
        assert.equal(await panel.locator("select,article").count(), 0);
        assert.deepEqual(u.errors, []);
      } finally {
        await page.close();
      }
    }
  },
);

test(
  "G13 explicit refresh rechecks the whole portfolio when the visible page is unchanged",
  { timeout: 90000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상질문갱신학생");
    await f.write(s, s, "question", { year: 2025, title: "관찰한 조건" });
    const u = await ui(f, s.account),
      { page } = u;
    try {
      await page.getByRole("button", { name: /가상질문갱신학생/ }).click({ timeout: 15000 });
      await page.getByRole("heading", { name: "내 포트폴리오", exact: true }).waitFor();
      await Promise.all([
        page.waitForResponse((r) => new URL(r.url()).pathname === "/api/trace/portfolio", {
          timeout: 4000,
        }),
        page.getByRole("button", { name: "새로 불러오기", exact: true }).click({ timeout: 4000 }),
      ]);
      await page.getByRole("heading", { name: "내 포트폴리오", exact: true }).waitFor();
      assert.deepEqual(u.errors, []);
    } finally {
      await page.close();
    }
  },
);

for (const reason of ["last group", "403", "account", "write", "null denial"]) {
  test(
    "G14 drops the open student and private draft after " + reason,
    { timeout: 60000 },
    async () => {
      const f = await fixture(),
        s = await f.register("검증대상학생"),
        a = await f.register("이전담당", "teacher"),
        b = await f.register("다음담당", "teacher");
      const g = await f.group([a, b], [s]),
        second = await f.group([a], [s]);
      await f.write(s, s, "plan", { title: "연구기록보호검증" });
      const u = await ui(f, a.account),
        { page } = u;
      page.setDefaultTimeout(5000);
      try {
        const card = page.getByRole("button", { name: /검증대상학생/ });
        await card.click({ timeout: 15000 });
        const record = page.getByRole("heading", { name: "연구기록보호검증" }),
          refresh = page.getByRole("button", { name: "새로 불러오기", exact: true });
        await record.waitFor();
        const body = page.locator("textarea[name=body]");
        await page.getByLabel("제목", { exact: true }).fill("상담 임시 입력");
        await body.fill("이전 담당자의 미저장 기록");
        await f.group([b], [s], g);
        await Promise.all([
          page.waitForResponse((r) => r.url().includes("/api/trace/school?") && r.status() === 200),
          refresh.click(),
        ]);
        assert.equal(await body.inputValue(), "이전 담당자의 미저장 기록");
        if (reason === "account") {
          await page.route("**/api/trace/school?*", async (route) =>
            route.fulfill({
              json: await f.service.view(
                b.account,
                new URL(route.request().url()).searchParams.get("student") || undefined,
              ),
            }),
          );
        } else if (reason === "403") {
          await page.route("**/api/trace/school?*", (route) =>
            new URL(route.request().url()).searchParams.get("student")
              ? route.fulfill({ status: 403, json: { error: "가상 권한 회수" } })
              : route.fallback(),
          );
        } else await f.group([], [s], second);
        if (reason === "null denial")
          await page.route("**/api/trace/school", (route) =>
            route.fulfill({ status: 403, body: "null", contentType: "application/json" }),
          );
        if (reason === "write" || reason === "null denial")
          await page.getByRole("button", { name: "저장", exact: true }).click();
        else await refresh.click();
        await record.waitFor({ state: "detached" });
        await page.getByRole("button", { name: "전체 목록", exact: true }).waitFor();
        if (reason === "last group" || reason === "write" || reason === "null denial") {
          await page
            .getByText("현재 배정된 학생이 없습니다. 관리자에게 배정을 요청하세요.")
            .waitFor();
          assert.doesNotMatch(
            await page.locator("body").innerText(),
            /검증대상학생|연구기록보호검증/,
          );
          if (reason === "last group") {
            await page.screenshot({ path: resolve(root, "work/g14-revoked.png") });
            await f.group([a], [s], second);
            await refresh.click();
          }
        }
        if (reason === "account")
          await page.getByText("다음담당 · 교사", { exact: true }).waitFor();
        assert.equal(await body.count(), 0);
        if (reason === "account" || reason === "last group") {
          await card.click();
          await record.waitFor();
          assert.equal(await body.inputValue(), "");
        }
        assert.deepEqual(u.errors, []);
      } finally {
        await page.close();
      }
    },
  );
}

test(
  "G14 withdrawal clears standalone grades, selected material and generated text on refresh",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("공개범위학생"),
      a = await f.register("자료교사", "teacher"),
      id = crypto.randomUUID();
    await f.group([a], [s]);
    await f.write(
      a,
      s,
      "feedback",
      { title: "연구질문 점검", body: "공개를철회할내용", feedbackPublication: "published" },
      id,
    );
    const grades = await seedP2PublishedGrade(f, s, "공개철회과목");
    const u = await ui(f, s.account),
      { page } = u;
    page.setDefaultTimeout(5000);
    try {
      await page.getByRole("button", { name: /공개범위학생/ }).click({ timeout: 15000 });
      await page.getByText("공개철회과목", { exact: true }).first().waitFor();
      await page.getByLabel("도움말에 포함").check();
      const generate = page.getByRole("button", { name: "선택 기록으로 질문 문구 만들기" });
      await generate.click();
      const prompt = page.getByLabel("보낼 내용을 직접 검토하고 수정하세요");
      assert.match(await prompt.inputValue(), /공개를철회할내용/);
      await f.write(a, s, "feedback", { id, revision: 1, feedbackPublication: "withdrawn" });
      const managed = await grades.manage(f.admin, s.student.id);
      await grades.write(f.admin, s.student.id, crypto.randomUUID(), {
        action: "retract",
        publicationRevision: managed.publicationRevision,
      });
      await page.getByRole("button", { name: "새로 불러오기", exact: true }).click();
      await page.getByText("성적 자료는 아직 공개되지 않았습니다.", { exact: true }).waitFor();
      assert.equal(await page.getByText("공개철회과목", { exact: true }).count(), 0);
      assert.equal(await prompt.count(), 0);
      assert.equal(await generate.isDisabled(), true);
      assert.doesNotMatch(await page.locator("body").innerText(), /공개를철회할내용/);
      assert.deepEqual(u.errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "G14 transient errors keep input but a denied roster refresh clears every private control once",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상회수검증"),
      a = await f.register("가상회수담당", "teacher");
    await f.group([a], [s]);
    const u = await ui(f, a.account),
      { page } = u;
    page.setDefaultTimeout(5000);
    try {
      await page.getByRole("button", { name: /가상회수검증/ }).click({ timeout: 15000 });
      const body = page.locator("textarea[name=body]"),
        refresh = page.getByRole("button", { name: "새로 불러오기", exact: true });
      await body.fill("가상 초안 유지");
      let calls = 0;
      await page.route("**/api/trace/school?*", (route) => {
        calls++;
        return route.fulfill({
          status: calls === 1 ? 503 : 403,
          json: { error: "가상 조회 거부" },
        });
      });
      await refresh.click();
      await page.getByRole("alert").filter({ hasText: "가상 조회 거부" }).waitFor();
      assert.equal(await body.inputValue(), "가상 초안 유지");
      await refresh.click();
      await page.getByRole("button", { name: "접속 상태 다시 확인" }).waitFor();
      assert.equal(await body.count(), 0);
      assert.doesNotMatch(await page.locator("body").innerText(), /가상회수검증|가상회수담당/);
      assert.equal(calls, 3);
      assert.deepEqual(u.errors, []);
    } finally {
      await page.close();
    }
  },
);

test(
  "G14 rechecking access locks old history and prompts, then session expiry clears private UI",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상세션확인"),
      id = crypto.randomUUID();
    await f.write(s, s, "question", { body: "첫 번째 기록" }, id);
    await f.write(s, s, "question", { id, revision: 1, body: "수정한 질문 기록" });
    const u = await ui(f, s.account),
      { page } = u;
    page.setDefaultTimeout(5000);
    const started = p2Deferred(),
      release = p2Deferred();
    try {
      await page.getByRole("button", { name: /가상세션확인/ }).click({ timeout: 15000 });
      const history = page.getByRole("button", { name: "직전 버전 확인" }),
        prompt = page.getByRole("button", { name: "선택 기록으로 질문 문구 만들기" });
      await page.getByLabel("도움말에 포함").check();
      assert.ok((await history.isEnabled()) && (await prompt.isEnabled()));
      await page.route("**/api/trace/school?*", async (route) => {
        started.resolve();
        await release.promise;
        await route.fulfill({ status: 401, json: { error: "로그인이 필요합니다." } });
      });
      await page.getByRole("button", { name: "새로 불러오기", exact: true }).click();
      await started.promise;
      assert.deepEqual([await history.isDisabled(), await prompt.isDisabled()], [true, true]);
      release.resolve();
      await page.locator(".trace-public").waitFor();
      assert.equal(await page.locator(".trace-student-portfolio").count(), 0);
      assert.doesNotMatch(await page.locator("body").innerText(), /가상세션확인|수정한 질문 기록/);
      assert.deepEqual(u.errors, []);
    } finally {
      release.resolve();
      await page.close();
    }
  },
);

test(
  "G14 citation-only denial preserves writing, empty 403 on admin save drops the roster",
  { timeout: 60000 },
  async () => {
    const f = await fixture(),
      s = await f.register("가상입력보호");
    const student = await ui(f, s.account),
      admin = await ui(f, f.admin);
    try {
      for (const { page } of [student, admin]) page.setDefaultTimeout(5000);
      const page = student.page;
      await page.getByRole("button", { name: /가상입력보호/ }).click({ timeout: 15000 });
      const body = page.locator("textarea[name=body]");
      await page.getByLabel("제목", { exact: true }).fill("자료 확인");
      await body.fill("참고자료만 다시 선택할 글");
      await page.route("**/api/trace/school", (route) =>
        route.fulfill({
          status: 404,
          json: { error: "자료를 다시 선택하세요.", code: "CITATION_UNAVAILABLE" },
        }),
      );
      await page.getByRole("button", { name: "저장", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "자료를 다시 선택" }).waitFor();
      assert.equal(await body.inputValue(), "참고자료만 다시 선택할 글");
      const panel = admin.page;
      await panel.getByRole("button", { name: "새 그룹", exact: true }).click();
      const form = panel.getByRole("form", { name: "그룹 작성" });
      await form.getByLabel("그룹 이름", { exact: true }).fill("가상임시그룹");
      await panel.route("**/api/trace/school", (route) => route.fulfill({ status: 403, body: "" }));
      await panel.route("**/api/trace/school?*", async (route) =>
        route.fulfill({ json: await f.service.view(s.account) }),
      );
      await form.getByRole("button", { name: "그룹 저장", exact: true }).click();
      await panel.getByText("가상입력보호 · 학생", { exact: true }).waitFor();
      assert.equal(await form.count(), 0);
      assert.deepEqual([...admin.errors, ...student.errors], []);
    } finally {
      await student.page.close();
      await admin.page.close();
    }
  },
);

test(
  "G15 one school connects group assignment, grade trends, inquiry evidence and student questions offline",
  { timeout: 90000 },
  async () => {
    const { renderGallery } = await import("./g15-gallery.mjs");
    const folder = await mkdtemp(resolve(root, "work/g15-"));
    const index = resolve(folder, "index.html");
    await writeFile(index, renderGallery());
    await captureG15School(folder);
    const { pathToFileURL } = await import("node:url");
    const view = await browser.newPage();
    const errors = [];
    view.on("pageerror", (e) => errors.push(e.message));
    await view.route(/^https?:/, (route) => {
      errors.push("unexpected network");
      return route.abort();
    });
    try {
      await view.goto(pathToFileURL(index).href);
      const photo = view.locator("img#capture");
      for (const [device, width] of [
        ["desktop", 1360],
        ["mobile", 390],
      ]) {
        await view.setViewportSize({ width, height: 880 });
        await view.locator('button[data-device="' + device + '"]').click({ timeout: 4000 });
        for (const scene of ["admin", "teacher", "evidence", "student"]) {
          await view.locator('button[data-scene="' + scene + '"]').click({ timeout: 4000 });
          const name = scene + "-" + device + ".png";
          await photo.evaluate((el) => el.decode());
          assert.equal(await photo.evaluate((el) => el.src.split("/").pop()), name);
          assert.equal(
            await view.locator("a#original").evaluate((el) => el.href.split("/").pop()),
            name,
          );
          assert.ok(
            await view.evaluate(
              () => document.documentElement.scrollWidth <= window.innerWidth + 1,
            ),
          );
        }
        await view.screenshot({ path: resolve(folder, device + "-preview.png") });
        await view.keyboard.press("ArrowLeft");
        assert.match(await photo.getAttribute("src"), /evidence-/);
        await view.locator("button#zoom").click();
        await view.locator("button#zoom").click();
      }
      assert.deepEqual(errors, []);
      console.log("G15", index);
    } finally {
      await view.close();
    }
  },
);

async function captureG15School(folder) {
  const { teacherPilotData, teacherPilotBenchmarks } =
    await import("../../scripts/teacher-pilot-fixture.mjs");
  const { ReviewService } = await import("../../lib/trace/review-service.ts");
  const f = await fixture(),
    s = await f.register("가상하늘", "student", { number: "20101", grade: 2 }),
    t = await f.register("가상담임", "teacher");
  const review = teacherPilotData();
  const sourceText = "높이를 달리하여 바닥별로 공의 탄성을 비교했다.";
  review.activities.push({
    id: "topic2",
    kind: "subject",
    grade: 2,
    semester: 1,
    area: "",
    subject: "과학탐구실험1",
    subjectGroup: "과학",
    credits: 1,
    sourcePage: "가상 8쪽",
    text: sourceText,
  });
  const reviewService = new ReviewService(f.store, f.secret);
  await reviewService.write(f.admin.id, crypto.randomUUID(), s.student.id, "saveData", {
    revision: 0,
    data: review,
  });
  const rows = teacherPilotBenchmarks().map((row) =>
    row.population === "school" ? { ...row, year: 2025 } : row,
  );
  await reviewService.write(f.admin.id, crypto.randomUUID(), s.student.id, "saveBenchmarks", {
    revision: 0,
    rows,
  });
  const first = crypto.randomUUID(),
    last = crypto.randomUUID();
  const earlier = "공을 놓는 높이에 따라 얼마나 튈까?",
    later = "탄성은 바닥 재질에 따라 어떻게 다를까?";
  await f.write(s, s, "question", { year: 2025, title: "공이 튀는 높이", body: earlier }, first);
  await f.write(s, s, "question", { year: 2026, title: "바닥 재질과 탄성", body: later }, last);
  const sessions = [];
  async function open(actor) {
    const u = await ui(f, actor);
    sessions.push(u);
    u.page.setDefaultTimeout(8500);
    return u.page;
  }
  async function capture(panel, scene) {
    const page = panel.page();
    for (const [device, width] of [
      ["mobile", 390],
      ["desktop", 1360],
    ]) {
      await page.setViewportSize({ width, height: 950 });
      await page.evaluate(() => document.fonts.ready);
      await panel.screenshot({
        path: resolve(folder, scene + "-" + device + ".png"),
        animations: "disabled",
      });
      if (scene === "teacher") {
        const subjectRows = panel
          .getByRole("table", { name: "전 교과 성적 원자료" })
          .locator("tbody tr");
        assert.equal(await subjectRows.count(), 12);
        const maxRow = await subjectRows.evaluateAll((rows) =>
          Math.max(...rows.map((r) => r.getBoundingClientRect().height)),
        );
        assert.ok(maxRow < 145, device + " grade table row " + maxRow);
      }
      if (scene === "evidence") {
        const nodes = panel.locator(".inq-network button");
        assert.equal(await nodes.count(), 5);
        assert.deepEqual(
          await nodes.evaluateAll((buttons) =>
            buttons
              .filter((b) => b.scrollWidth > b.clientWidth + 1)
              .map((b) => [getComputedStyle(b).whiteSpace, b.scrollWidth, b.clientWidth]),
          ),
          [],
        );
      }
      assert.ok(
        await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        scene + " overflow on " + device,
      );
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        scene + " page overflow on " + device,
      );
    }
  }
  const button = (scope, name) => scope.getByRole("button", { name, exact: true });
  try {
    const teacher = await open(t.account);
    await teacher
      .getByText("현재 배정된 학생이 없습니다. 관리자에게 배정을 요청하세요.")
      .waitFor({ timeout: 15000 });
    const admin = await open(f.admin);
    const group = admin
      .locator("section.trace-card")
      .filter({ has: admin.getByRole("heading", { name: "그룹과 담당 교사 배정" }) });
    await button(group, "새 그룹").click();
    const form = group.getByRole("form", { name: "그룹 작성" });
    await form.getByLabel("그룹 이름", { exact: true }).fill("2학년 1반");
    await form.getByRole("checkbox", { name: t.account.name }).check();
    await form.getByRole("checkbox", { name: /20101 가상하늘/ }).check();
    await capture(group, "admin");
    await button(form, "그룹 저장").click();
    await group.getByRole("status").filter({ hasText: "그룹을 저장했습니다." }).waitFor();
    const [saved] = (await f.service.directory()).value.groups;
    assert.deepEqual(saved.teachers, [t.account.id]);
    assert.deepEqual(saved.students, [s.student.id]);
    await button(teacher, "새로 불러오기").click();
    await teacher.getByRole("button", { name: /가상하늘/ }).click();
    await button(teacher, "모의 서류평가").click();
    const chart = teacher
      .locator(".review-card")
      .filter({ has: teacher.getByRole("heading", { name: "학업 기초 · 6학기 추이" }) });
    await chart.getByLabel("성적 체계", { exact: true }).selectOption("rank5");
    await chart.locator('svg[role="img"]').waitFor();
    for (const result of ["3.39", "2.39"])
      await chart.getByRole("cell", { name: result, exact: true }).waitFor();
    await chart.getByLabel("비교 대학", { exact: true }).selectOption("가상 체험대학");
    await chart.getByLabel("비교 학과", { exact: true }).selectOption("가상 환경학과");
    await chart.getByLabel("비교 전형", { exact: true }).selectOption("가상 종합전형");
    const comparisons = chart.locator(".review-dataset-list input[type=checkbox]");
    assert.equal(await comparisons.count(), 4);
    for (const checkbox of await comparisons.all()) await checkbox.check();
    assert.equal(await chart.locator(".review-comparison svg circle").count(), 10);
    await capture(chart, "teacher");
    await teacher.getByRole("tab", { name: "기록 지도", exact: true }).click();
    await button(teacher, "탐구 연결").click();
    const panel = teacher.getByRole("region", { name: "세특과 탐구 연결" });
    await panel.getByLabel("세특 선택", { exact: true }).selectOption("topic2");
    const timeline = panel.getByRole("region", { name: "학생 질문 타임라인" });
    await timeline.getByRole("button", { name: /2026.*바닥 재질과 탄성/ }).click();
    await timeline.getByLabel("다른 연도 질문").selectOption(first);
    const pair = timeline.getByRole("region", { name: "연도별 질문 비교" });
    for (const text of [earlier, later]) await pair.getByText(text).waitFor();
    await panel.locator(".inq-chips button").filter({ hasText: "바닥별 공의 튀어 오름" }).click();
    await button(panel, "3-B 현상 분류형").click();
    await panel
      .locator(".inq-wiki")
      .getByText(/결과를 조건별로 나열함/)
      .first()
      .waitFor();
    await capture(panel.locator(".inq-layout"), "evidence");
    await button(teacher, "연구 기록").click();
    const advice = "바닥만 바꾸려면 어떤 조건을 같게 두면 좋을까요?";
    for (const [kind, title, text] of [
      ["counseling", "비공개 지도 메모", "통제 변인을 구분하는 과정 관찰"],
      ["feedback", "다음 실험을 설계할 때", advice],
    ]) {
      await teacher.getByRole("combobox", { name: /기록 종류/ }).selectOption(kind);
      await teacher.getByLabel("제목", { exact: true }).fill(title);
      await teacher.locator("textarea[name=body]").fill(text);
      if (kind === "feedback")
        await teacher.getByRole("combobox", { name: /학생 공개 상태/ }).selectOption("published");
      await button(teacher, "저장").click();
      await teacher.getByRole("heading", { name: title, exact: true }).waitFor();
    }
    const student = await open(s.account);
    await student.getByRole("button", { name: /가상하늘/ }).click();
    const portfolio = student.locator(".trace-student-portfolio");
    await portfolio.getByText(advice, { exact: true }).waitFor();
    const comparison = portfolio.getByRole("region", { name: "내 탐구 질문 비교" });
    await comparison.getByRole("combobox", { name: "기준 질문", exact: true }).selectOption(last);
    await comparison
      .getByRole("combobox", { name: "다른 학년도 질문", exact: true })
      .selectOption(first);
    const questions = comparison.locator("article");
    assert.equal(await questions.count(), 2);
    assert.ok((await questions.first().innerText()).includes(earlier));
    assert.ok((await questions.last().innerText()).includes(later));
    assert.doesNotMatch(
      await student.locator("body").innerText(),
      /비공개 지도 메모|통제 변인을 구분하는 과정 관찰|높이를 달리하여 바닥별로|모의 서류평가/,
    );
    assert.ok(
      !sessions
        .at(-1)
        .requests.some((r) =>
          /^\/api\/trace\/(review|record-map|files|student-files)/.test(r.path),
        ),
    );
    await capture(comparison, "student");
    assert.deepEqual(
      sessions.flatMap((u) => u.errors),
      [],
    );
  } finally {
    await Promise.all(sessions.map((u) => u.page.close()));
  }
}

for (const action of ["record map save", "record map refresh", "evaluation refresh"]) {
  test(
    `G16 revoked assignment clears the entire workspace on ${action}`,
    { timeout: 60000 },
    async (t) => {
      const f = await fixture();
      const s = await f.register("가상인계대상");
      const a = await f.register("이전담당", "teacher");
      const b = await f.register("새담당", "teacher");
      const group = await f.group([a], [s]);
      const { data } = await syntheticReview(f, s);
      const u = await ui(f, a.account);
      const { page } = u;
      t.after(() => page.close());
      page.setDefaultTimeout(10000);
      await openReview(u, "가상인계대상");
      await page.getByRole("tab", { name: "기록 지도" }).click();
      await page.getByLabel("지도 제목", { exact: true }).fill("인계 전 미저장 해석");
      await f.group([b], [s], group);
      const name =
        action === "record map save"
          ? "비공개 초안 저장"
          : action === "record map refresh"
            ? "지도 새로 불러오기"
            : "평가 자료 새로 불러오기";
      const path = action === "evaluation refresh" ? "/api/trace/review" : "/api/trace/record-map";
      const denied = page.waitForResponse(
        (r) => new URL(r.url()).pathname === path && r.status() === 404,
      );
      await page.getByRole("button", { name, exact: true }).click();
      await denied;
      await page
        .getByText("현재 배정된 학생이 없습니다. 관리자에게 배정을 요청하세요.")
        .waitFor({ timeout: 5000 });
      assert.equal(await page.getByLabel("지도 제목", { exact: true }).count(), 0);
      const body = await page.locator("body").textContent();
      assert.doesNotMatch(body, /가상인계대상|인계 전 미저장 해석/);
      assert.ok(!body.includes(data.activities[0].text));
      assert.equal((await f.store.get("review-map/" + s.student.id)).revision, 0);
      assert.deepEqual(u.errors, []);
    },
  );
}

test(
  "G16 evidence lookup closes a revoked workspace but preserves a draft for a missing row",
  { timeout: 60000 },
  async (t) => {
    const f = await fixture(),
      s = await f.register("근거회수검증"),
      a = await f.register("근거담당", "teacher"),
      b = await f.register("근거인계", "teacher");
    const group = await f.group([a], [s]);
    await syntheticReview(f, s);
    const u = await ui(f, a.account),
      { page } = u;
    t.after(() => page.close());
    page.setDefaultTimeout(8000);
    await openReview(u, "근거회수검증");
    const tab = (name) => page.getByRole("tab", { name, exact: true }).click();
    await tab("평가·토론");
    const summary = page.getByLabel("종합 의견", { exact: true });
    await summary.fill("가상 비공개 의견");
    await tab("세특");
    const open = () =>
      page
        .locator(".review-activity:visible")
        .getByRole("button", { name: /근거 열기/ })
        .first()
        .click();
    for (const reply of [
      { status: 200, contentType: "application/json", body: "{" },
      {
        status: 404,
        json: { error: "근거 자료를 찾을 수 없습니다.", code: "REVIEW_TARGET_MISSING" },
      },
    ]) {
      await page.route("**/api/trace/review/evidence?**", (route) => route.fulfill(reply), {
        times: 1,
      });
      await open();
      await page.getByRole("dialog").getByRole("alert").waitFor();
      await page.keyboard.press("Escape");
      await tab("평가·토론");
      assert.equal(await summary.inputValue(), "가상 비공개 의견");
      await tab("세특");
    }
    await f.group([b], [s], group);
    await open();
    await page.getByText("현재 배정된 학생이 없습니다. 관리자에게 배정을 요청하세요.").waitFor();
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.equal(await summary.count(), 0);
    assert.doesNotMatch(await page.locator("body").textContent(), /근거회수검증/);
    assert.deepEqual(u.errors, []);
  },
);

for (const [removed, width] of [
  ["node", 1280],
  ["layer", 390],
  ["layer", 1280],
  ["last shared layer", 390],
]) {
  test(
    `G16 map comments never follow a removed ${removed} on refresh at ${width}px`,
    { timeout: 60000 },
    async (t) => {
      const f = await fixture(),
        s = await f.register("가상의견검증"),
        a = await f.register("첫관점", "teacher"),
        b = await f.register("둘째관점", "teacher");
      await f.group([a, b], [s]);
      await syntheticReview(f, s);
      const { RecordMapService } = await import("../../lib/trace/record-map-service.ts");
      const maps = new RecordMapService(f.store, f.secret);
      const shared = {
        title: "첫 번째 지도",
        status: "shared",
        dataRevision: 1,
        nodes: [
          {
            id: "item1",
            label: "의견 대상",
            type: "activity",
            note: "해석 근거",
            grade: 1,
            semester: 1,
            stage: "explore",
            evidenceIds: ["subject1"],
            reviewStatus: "unreviewed",
          },
        ],
        edges: [],
      };
      const id = crypto.randomUUID();
      await maps.write(a.account.id, id, s.student.id, "saveLayer", { revision: 0, layer: shared });
      if (removed !== "last shared layer")
        await maps.write(b.account.id, crypto.randomUUID(), s.student.id, "saveLayer", {
          revision: 1,
          layer: { ...shared, title: "둘째 지도" },
        });
      const u = await ui(f, b.account),
        { page } = u;
      t.after(() => page.close());
      page.setDefaultTimeout(8000);
      await page.setViewportSize({ width, height: 850 });
      await openReview(u, "가상의견검증");
      await page.getByRole("tab", { name: "기록 지도" }).click();
      await page.getByLabel("교사별 기록 지도", { exact: true }).selectOption(id);
      const target = page.getByLabel("토론 대상 항목", { exact: true }),
        text = page.getByLabel("기록 지도 토론 의견", { exact: true }),
        post = page.getByRole("button", { name: "지도 의견 등록" });
      if (removed === "node") await target.selectOption("item1");
      await text.fill("첫 번째 지도만을 위한 의견");
      await maps.write(a.account.id, crypto.randomUUID(), s.student.id, "saveLayer", {
        revision: removed === "last shared layer" ? 1 : 2,
        layer: {
          ...shared,
          id,
          ...(removed === "node"
            ? { nodes: [{ ...shared.nodes[0], id: "item2", label: "대체 항목" }] }
            : { status: "draft" }),
        },
      });
      await page.getByRole("button", { name: "지도 새로 불러오기", exact: true }).press("Enter");
      await page.getByRole("status").filter({ hasText: "최신 저장본을 확인했습니다." }).waitFor();
      if (removed !== "node") {
        await page.getByRole("status").filter({ hasText: "공유가 종료" }).waitFor();
        assert.equal(await text.count(), 0);
        assert.equal(await target.count(), 0);
        const parked = page.getByLabel("보관한 기록 지도 토론 의견");
        assert.equal(await parked.inputValue(), "첫 번째 지도만을 위한 의견");
        assert.ok(!(await parked.isEditable()));
        assert.equal(await post.count(), 0);
        await parked.focus();
        await page.keyboard.press("Tab");
        const discard = page.getByRole("button", { name: "의견 지우기" });
        assert.ok(await discard.evaluate((el) => el === document.activeElement));
        for (const field of [parked, discard]) {
          const box = await field.boundingBox();
          assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1);
        }
        page.once("dialog", (d) => d.dismiss());
        await page.keyboard.press("Enter");
        assert.equal(await parked.inputValue(), "첫 번째 지도만을 위한 의견");
        page.once("dialog", (d) => d.accept());
        await discard.press("Enter");
        await parked.waitFor({ state: "detached" });
        if (removed === "layer") {
          assert.equal(await text.inputValue(), "");
          assert.ok(await post.isDisabled());
        }
        assert.equal(u.requests.filter((r) => r.method === "POST").length, 0);
        assert.deepEqual(u.errors, []);
        return;
      }
      assert.equal(await text.inputValue(), "첫 번째 지도만을 위한 의견");
      assert.ok(await post.isDisabled());
      assert.equal(await target.locator("option:checked").textContent(), "대상을 다시 선택하세요");
      await target.selectOption({ label: "지도 전체" });
      assert.ok(await post.isEnabled());
      assert.equal(u.requests.filter((r) => r.method === "POST").length, 0);
      assert.deepEqual(u.errors, []);
    },
  );
}

// Exercise byte transport, hashing, real three-page text parsing and storage.
// PDF comments before xref change file size without increasing rendering complexity.
test(
  "G33 15 MB text PDF survives review, save and assigned teacher readback",
  { timeout: 120000 },
  async (t) => {
    const { f, student, teacher } = await recordExtractionFixture(
      "synthetic-2022.pdf",
      (source) => {
        const tail = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(source.toString("latin1"));
        const pos = Number(tail[1]);
        assert.equal(source.subarray(pos, pos + 4).toString(), "xref");
        const target = 15_000_000;
        const shift = target - source.length - (String(target).length - tail[1].length);
        const comments = Buffer.alloc(shift, "% TEST ONLY G33 PDF byte capacity\n");
        comments[comments.length - 1] = 10;
        const out = Buffer.concat([
          source.subarray(0, pos),
          comments,
          Buffer.from(
            source
              .subarray(pos)
              .toString("latin1")
              .replace(/startxref\s+\d+/, "startxref\n" + (pos + shift)),
            "latin1",
          ),
        ]);
        assert.equal(out.length, target);
        return out;
      },
    );
    const { ReviewService } = await import("../../lib/trace/review-service.ts");
    const { GOLDEN, ATTENDANCE, MATH_TEXT, SCIENCE_TEXT } =
      await import("../fixtures/record-extract/golden.mjs");
    const service = new ReviewService(f.store, f.secret);
    const sid = student.student.id;
    const { page, errors } = await ui(f, f.admin);
    t.after(() => page.close());
    const start = performance.now();
    const panel = await openRecordExtraction(page);
    t.diagnostic("read and open ms " + Math.round(performance.now() - start));
    assert.equal((await service.view(f.admin, sid)).dataRevision, 0);
    await confirmRecordExtraction(panel);
    await extractionReviewPost(page, () =>
      panel.getByRole("button", { name: "확인한 자료 반영", exact: true }).click(),
    );
    const saved = await service.view(f.admin, sid);
    assert.equal(saved.dataRevision, 1);
    const { data } = await service.view(teacher.account, sid);
    assert.deepEqual(data, saved.data);
    const file = (await f.store.get("student/" + sid)).value.files[0];
    assert.equal(file.bytes, 15_000_000);
    assert.equal(data.extractionProvenance.sha256, file.sha256);
    assert.equal(data.grades.length, GOLDEN[2022].grades.length);
    for (const expected of GOLDEN[2022].grades) {
      const row = data.grades.find((r) => r.subject === expected.subject);
      for (const [k, v] of Object.entries(expected)) assert.deepEqual(row[k], v);
    }
    assert.equal(data.attendance.length, 1);
    for (const [k, v] of Object.entries(ATTENDANCE)) assert.deepEqual(data.attendance[0][k], v);
    for (const [subject, text] of [
      ["가상 수학", MATH_TEXT],
      ["가상 과학", SCIENCE_TEXT],
    ]) {
      const row = data.activities.find((r) => r.kind === "subject" && r.subject === subject);
      assert.equal(row.text, text);
      assert.ok(
        row.sourceRef.length > 0 && row.sourceRef.every((ref) => ref.sha256 === file.sha256),
      );
      if (text === MATH_TEXT)
        assert.deepEqual([...new Set(row.sourceRef.map((ref) => ref.page))].sort(), [2, 3]);
    }
    assert.deepEqual(errors, []);
  },
);
