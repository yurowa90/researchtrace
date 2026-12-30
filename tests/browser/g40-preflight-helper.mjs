import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";
import "../register.mjs";

const { fixture } = await import("../trace-fixture.mjs");
const { ReviewService } = await import("../../lib/trace/review-service.ts");
const { StudentGradeService } = await import("../../lib/trace/student-grade-service.ts");
const root = fileURLToPath(new URL("../../", import.meta.url));

// Load the unmodified school reader, without the G37 local plugin or any environment files.
export async function localSchool() {
  const cacheDir = await mkdtemp(resolve(root, "node_modules/.g40-vite-"));
  let server, browser;
  async function close() {
    await browser?.close();
    await server?.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
  try {
    server = await createServer({
      root,
      cacheDir,
      configFile: false,
      envDir: false,
      logLevel: "silent",
      resolve: { alias: { "@": root } },
      plugins: [
        {
          name: "g40-school-entry",
          resolveId(id) {
            if (id === "/g40-entry.js") return id;
          },
          load(id) {
            if (id === "/g40-entry.js")
              return `import {createElement} from "react";
              import {createRoot} from "react-dom/client";
              import {SchoolPortal} from "/app/school/portal.tsx";
              createRoot(document.querySelector("#root")).render(createElement(SchoolPortal,{enabled:true}));`;
          },
        },
      ],
      optimizeDeps: {
        noDiscovery: true,
        include: [
          "react",
          "react-dom",
          "react-dom/client",
          "react/jsx-runtime",
          "react/jsx-dev-runtime",
          "zod",
        ],
      },
      server: {
        host: "127.0.0.1",
        port: 0,
        hmr: false,
        forwardConsole: false,
        watch: null,
        fs: { deny: ["**/work/**", "**/.env*", "**/.dev.vars*", "**/.git/**"] },
      },
    });
    await server.listen();
    browser = await chromium.launch();
    const origin = new URL(server.resolvedUrls.local[0]).origin;
    return { close, open: (t) => openExtraction(t, browser, origin) };
  } catch (error) {
    await close();
    throw error;
  }
}

async function openExtraction(t, browser, origin) {
  const f = await fixture();
  const { student } = await f.register("합성학생가", "student", {
    number: "20101",
    grade: 2,
    className: "1반",
    year: 2026,
  });
  const bytes = await readFile(
    resolve(root, "tests/fixtures/record-extract/pdf/synthetic-2022.pdf"),
  );
  const sid = student.id;
  await f.service.attach(
    f.admin.id,
    crypto.randomUUID(),
    sid,
    2026,
    "G40_TEST.pdf",
    bytes,
    "application/pdf",
  );
  const service = new ReviewService(f.store, f.secret);
  const grades = new StudentGradeService(f.store);
  const page = await browser.newPage({ serviceWorkers: "block", acceptDownloads: false });
  const errors = [],
    calls = [],
    posts = [];
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(12000);
  page.on("pageerror", () => errors.push("page error"));
  await page.context().routeWebSocket("**/*", (ws) => {
    const url = new URL(ws.url());
    if (url.protocol !== "ws:" || ![new URL(origin).host, "127.0.0.1:0"].includes(url.host))
      errors.push("external socket");
    return ws.close();
  });
  const fault = {};
  await page.context().route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== origin) {
      errors.push("external request");
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="/g40-entry.js"></script>',
      });
    if (!url.pathname.startsWith("/api/") && req.method() === "GET") return route.continue();
    const kind = req.method() + " " + url.pathname;
    calls.push(kind);
    const target = url.searchParams.get("student") || undefined;
    const json = (value, status = 200) =>
      route.fulfill({ status, json: value, headers: { "cache-control": "no-store" } });
    try {
      if (kind === "POST /api/trace/review") posts.push(req.postData());
      if (kind === fault.deny) return route.fulfill({ status: fault.status, body: "" });
      switch (kind) {
        case "GET /api/trace/school":
          if (fault.deny) return route.fulfill({ status: 401, body: "" });
          return json(await f.service.view(f.admin, target));
        case "GET /api/trace/student-files":
          return json({ available: false });
        case "GET /api/trace/student-grades":
          return json(
            url.searchParams.get("manage") === "true"
              ? await grades.manage(f.admin, target)
              : await grades.view(f.admin, target),
          );
        case "GET /api/trace/library":
          return json({ items: [], nextCursor: null, scan: null });
        case "GET /api/trace/review":
          return json(await service.view(f.admin, target));
        case "GET /api/trace/files": {
          const file = await f.service.file(f.admin, target, url.searchParams.get("id"));
          return route.fulfill({
            contentType: "application/pdf",
            body: Buffer.from(file.bytes),
            headers: { "cache-control": "no-store" },
          });
        }
        case "POST /api/trace/review": {
          if (fault.beforeSave) return json({ error: "가상 저장 지연" }, 503);
          const { requestId, studentId, action, input } = req.postDataJSON();
          const saved = await service.write(
            f.admin.id,
            requestId,
            studentId,
            action,
            input,
            f.admin,
          );
          if (fault.afterSave) return route.abort("connectionreset");
          return json(saved);
        }
        default:
          throw new Error("unexpected route");
      }
    } catch {
      errors.push(kind);
      return json({ error: "가상 학교 요청 오류" }, 500);
    }
  });
  await page.goto(origin);
  await page.locator("button.trace-student").click();
  await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
  const open = page.getByRole("button", { name: "성적·활동 추출", exact: true });
  await open.click();
  const panel = page.getByRole("region", { name: "학생부 추출 검토", exact: true });
  const button = (name) => panel.getByRole("button", { name, exact: true });
  return {
    page,
    open,
    panel,
    fault,
    calls,
    posts,
    read: button("PDF 읽기"),
    cancel: button("추출 취소"),
    save: button("확인한 자료 반영"),
    revision: async () => (await service.view(f.admin, sid)).dataRevision,
    audits: () =>
      [...f.store.rows.keys()].filter((k) => k.startsWith("audit/review-extraction/" + sid + "/")),
  };
}
