import { createServer } from "vite";
import { chromium } from "playwright";
import { localReader } from "../../scripts/g37-local-reader.mjs";
import { rm, mkdtemp } from "node:fs/promises";
import { resolve } from "node:path";

import { isDeepStrictEqual as same } from "node:util";
import "../../tests/register.mjs";
const { fixture } = await import("../../tests/trace-fixture.mjs");
const { ReviewService } = await import("../../lib/trace/review-service.ts");
const { extractionRows, requiredExtractionFields } =
  await import("../../lib/trace/record-extract/review.ts");
// Only in disposable local tests. No production accounts, network storage or screenshots.
// Simulated confirmations exercise controls and must never count as teacher review.
export async function verifySchoolPdf({ bytes, name, number, expectMismatch = false }) {
  const root = process.cwd(),
    plugin = await localReader(root);
  const cacheDir = await mkdtemp(resolve(root, "node_modules/.g37-vite-"));
  let browser,
    server,
    origin,
    phase = 0,
    external = 0,
    errors = 0,
    post,
    readback;

  function check(v) {
    if (!v) throw Error("CHECK");
  }
  async function ui(f, actor) {
    const page = await browser.newPage({
      serviceWorkers: "block",
      acceptDownloads: false,
      viewport: { width: 1360, height: 1100 },
    });
    page.setDefaultTimeout(12000);
    page.on("pageerror", () => {
      errors++;
    });
    await page.context().routeWebSocket("**/*", (ws) => {
      const url = new URL(ws.url());
      // Vite retries a blocked local socket on its configured port (0). Close both.
      if (
        url.protocol !== "ws:" ||
        (url.host !== new URL(origin).host && url.host !== "127.0.0.1:0")
      )
        external++;
      return ws.close();
    });
    await page.context().route("**/*", async (route) => {
      const req = route.request(),
        u = new URL(req.url());
      if (u.origin !== origin) {
        external++;
        return route.abort();
      }
      const isGet = req.method() === "GET";
      if (u.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><meta charset="utf-8"><main></main><script type="module" src="/g37-entry.js"></script>',
        });
      if (!u.pathname.startsWith("/api/")) return isGet ? route.continue() : route.abort();
      try {
        const sid = u.searchParams.get("student") || undefined;
        let data;
        if (u.pathname === "/api/trace/school" && isGet)
          data = await f.service.view(
            actor,
            sid,
            u.searchParams.get("perspective") || undefined,
            Number(u.searchParams.get("page") || 0),
            false,
          );
        else if (u.pathname === "/api/trace/files" && isGet) {
          const { bytes } = await f.service.file(actor, sid, u.searchParams.get("id"));
          return route.fulfill({
            contentType: "application/pdf",
            body: Buffer.from(bytes),
            headers: { "cache-control": "no-store" },
          });
        } else if (u.pathname === "/api/trace/review") {
          const service = new ReviewService(f.store, f.secret);
          if (isGet) {
            data = await service.view(actor, sid);
          } else {
            check(
              req.method() === "POST" &&
                !post &&
                actor.role === "admin" &&
                req.postDataBuffer().length <= 1024 * 1024,
            );
            const v = req.postDataJSON();
            post = v;
            data = await service.write(
              actor.id,
              v.requestId,
              v.studentId,
              v.action,
              v.input,
              actor,
            );
          }
        } else if (u.pathname === "/api/trace/student-grades" && isGet) {
          const { StudentGradeService } = await import("../../lib/trace/student-grade-service.ts");
          const gs = new StudentGradeService(f.store);
          data =
            u.searchParams.get("manage") === "true"
              ? await gs.manage(actor, sid)
              : await gs.view(actor, sid);
        } else if (u.pathname === "/api/trace/student-files" && isGet) data = { available: false };
        else if (u.pathname === "/api/trace/library" && isGet)
          data = { items: [], nextCursor: null, scan: null };
        else {
          errors++;
          return route.fulfill({ status: 403, json: { error: "unavailable" } });
        }
        return route.fulfill({ json: data, headers: { "cache-control": "no-store" } });
      } catch (e) {
        errors++;
        return route.fulfill({ status: e.status || 500, json: { error: "error" } });
      }
    });
    if (actor.role === "teacher") {
      page.on("response", async (response) => {
        if (
          new URL(response.url()).pathname === "/api/trace/review" &&
          response.request().method() === "GET"
        ) {
          try {
            readback = await response.json();
          } catch {
            errors++;
          }
        }
      });
    }
    await page.goto(origin);
    await page.locator("button.trace-student").click();
    await page.getByRole("button", { name: "학생부 PDF", exact: true }).click();
    return page;
  }
  async function main() {
    phase = 1;
    const f = await fixture(),
      student = await f.register(name, "student", {
        number,
        grade: 2,
        className: "1반",
        year: 2026,
      });
    const sid = student.student.id,
      teacher = await f.register("fakeTeacher", "teacher"),
      outsider = await f.register("noAssignment", "teacher");
    await f.group([teacher], [student]);
    await f.service.attach(
      f.admin.id,
      crypto.randomUUID(),
      sid,
      2026,
      "local.pdf",
      bytes,
      "application/pdf",
    );
    const file = (await f.store.get("student/" + sid)).value.files[0];
    const view = (a) => new ReviewService(f.store, f.secret).view(a, sid);
    phase = 2;
    server = await createServer({
      root,
      configFile: false,
      envDir: false,
      cacheDir,
      logLevel: "silent",
      resolve: { alias: { "@": root } },
      plugins: [
        plugin,
        {
          name: "entry",
          resolveId(id) {
            if (id === "/g37-entry.js") return id;
          },
          load(id) {
            if (id === "/g37-entry.js")
              return 'import {createElement} from "react";import {createRoot} from "react-dom/client";import {SchoolPortal} from "/app/school/portal.tsx";createRoot(document.querySelector("main")).render(createElement(SchoolPortal,{enabled:true}));';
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
    origin = new URL(server.resolvedUrls.local[0]).origin;
    browser = await chromium.launch();
    phase = 3;
    const page = await ui(f, f.admin);
    phase = 4;
    await page.getByRole("button", { name: "성적·활동 추출", exact: true }).click();
    const panel = page.getByRole("region", { name: "학생부 추출 검토", exact: true });
    await panel.getByRole("combobox", { name: "교육과정", exact: true }).selectOption("2022");

    check((await panel.innerText()).includes("300초"));
    await panel.getByRole("button", { name: "PDF 읽기", exact: true }).click();
    phase = 5;
    if (expectMismatch) {
      await panel
        .getByText(/IDENTITY_MISMATCH/)
        .first()
        .waitFor();
      plugin.assertApplied();
      check(await panel.locator("[data-extract-identity]").isDisabled());
      check(
        await panel.getByRole("button", { name: "확인한 자료 반영", exact: true }).isDisabled(),
      );
      check(!post && !external && !errors && (await view(f.admin)).dataRevision === 0);
      return { blocked: true };
    }
    const target = panel.locator("[data-extract-confirm]").first();
    await target
      .or(panel.getByRole("alert"))
      .first()
      .waitFor({ state: "attached", timeout: 325000 });
    check(await target.count());
    plugin.assertApplied();
    phase = 6;
    const save = panel.getByRole("button", { name: "확인한 자료 반영", exact: true });
    check((await save.isDisabled()) && (await view(f.admin)).dataRevision === 0);
    const fields = await panel
      .locator("[data-extract-field]")
      .evaluateAll((a) => a.map((i) => [i.getAttribute("data-extract-field"), i.value]));
    await panel.locator("[data-extract-sample]").first().waitFor({ state: "attached" });
    const counts = [];
    for (const kind of ["confirm", "warning", "remark-ack", "sample"]) {
      const sel = "[data-extract-" + kind + "]",
        items = panel.locator(sel),
        n = await items.count();
      counts.push(n);
      for (let i = 0; i < n; i += 20)
        await items.evaluateAll(
          (items, i) =>
            items.slice(i, i + 20).forEach((el) => {
              if (!el.checked) el.click();
            }),
          i,
        );
      check((await panel.locator(sel + ":checked").count()) === n && (await save.isDisabled()));
    }
    phase = 7;
    await panel
      .getByRole("checkbox", { name: "대상 학생과 원문 신원 일치 확인", exact: true })
      .check();
    const [resp] = await Promise.all([
      page.waitForResponse(
        (r) => new URL(r.url()).pathname === "/api/trace/review" && r.request().method() === "POST",
      ),
      save.click(),
    ]);
    check(resp.ok() && (await resp.json()).saved === true);
    phase = 8;
    const { data, dataRevision } = await view(f.admin);
    const rows = new Map(extractionRows(data).map(({ key, row }) => [key, row]));
    check(
      dataRevision === 1 &&
        data.format === "TRACE-review-data-v2" &&
        data.extractionProvenance.sha256 === file.sha256 &&
        data.extractionProvenance.attachmentId === file.id,
    );
    check(same(requiredExtractionFields(data).sort(), fields.map(([k]) => k).sort()));
    check(
      fields.every(([path, v]) => {
        const [k, id, ...parts] = path.split("/");
        return (
          v ===
          String(parts.reduce((o, p) => o[p], rows.get(k + "/" + id)) ?? "").replace(/\r\n?/g, "\n")
        );
      }),
    );
    const audit = (await f.store.get("audit/review-extraction/" + sid + "/" + post.requestId))
      .value;
    check(
      audit.warningCount === counts[1] + counts[2] &&
        audit.confirmedFieldCount === counts[0] &&
        !audit.excludedRowCount &&
        !audit.removedRowCount,
    );
    await page.close();
    phase = 9;
    const tp = await ui(f, teacher.account);
    check(!(await tp.getByRole("button", { name: "성적·활동 추출", exact: true }).count()));
    await tp.getByRole("button", { name: "검수한 성적 대시보드 열기", exact: true }).click();
    await tp.locator(".review-subject-grades tbody tr").first().waitFor({ state: "attached" });
    check(
      same(data, readback.data) &&
        readback.dataRevision === 1 &&
        readback.student.id === sid &&
        readback.viewer.id === teacher.account.id,
    );
    phase = 91;
    check((await tp.locator(".review-subject-grades tbody tr").count()) === data.grades.length);
    check(
      (await tp
        .getByRole("table", { name: /학년별 출결 원자료/ })
        .locator("tbody tr")
        .count()) === data.attendance.length,
    );

    const show = (row, key, fallback = "미기재") =>
      String(
        row[key] ??
          {
            missing: "미기재",
            invalid: "판독 불가",
            "not-calculated": "미산출",
            "not-applicable": "해당 없음",
          }[row.valueStates?.[key]] ??
          fallback,
      );
    const cards = await tp.locator(".review-subject-grades tbody tr").evaluateAll((rows) =>
      rows.map((tr) => {
        const c = Array.from(tr.cells, (cell) => cell.textContent);
        return [c[0], tr.cells[1].querySelector("strong").textContent, ...c.slice(5, 9)];
      }),
    );
    const byKey = (items) => items.map((row) => JSON.stringify(row)).sort();
    check(
      same(
        byKey(cards),
        byKey(
          data.grades.map((r) => [
            r.grade + "-" + r.semester,
            r.subject,
            show(r, "rawScore"),
            show(r, "subjectMean"),
            show(r, "stdDev", "미산출"),
            show(r, "enrollmentCount"),
          ]),
        ),
      ),
    );
    const attendance = await tp
      .getByRole("table", { name: /학년별 출결 원자료/ })
      .locator("tbody tr")
      .evaluateAll((rows) => rows.map((tr) => Array.from(tr.cells, (c) => c.textContent)));
    check(
      same(
        attendance,
        data.attendance.map((r) => [
          r.grade + "학년",
          ...["schoolDays", "illness", "unexcused", "other", "late", "early", "missed"].map((key) =>
            show(r, key),
          ),
          r.note || "—",
        ]),
      ),
    );
    for (const row of data.grades.filter((r) => r.remarkState === "unresolved")) {
      const index = (row.grade - 1) * 2 + row.semester - 1;
      const lines = await tp
        .getByRole("table", { name: "학기별 가중평균과 산정 학점" })
        .locator("tbody tr")
        .all();
      check(lines.length > 0);
      for (const line of lines) check((await line.locator("td").nth(index).innerText()) === "보류");
    }
    phase = 92;
    for (const [kind, tab] of [
      ["subject", "세특"],
      ["creative", "창체"],
      ["individual", "개인별 세특"],
      ["behavior", "행특"],
    ]) {
      const bodies = data.activities
        .filter((a) => a.kind === kind)
        .map((a) => a.text)
        .sort();
      if (!bodies.length) continue;
      await tp.getByRole("tab", { name: tab, exact: true }).click();
      const actual = await tp.locator(".review-activity .review-prose:visible").allTextContents();
      check(same(actual.sort(), bodies));
    }
    phase = 10;
    for (const actor of [student.account, outsider.account]) {
      check(
        await view(actor).then(
          () => false,
          (e) => [403, 404].includes(e.status),
        ),
      );
      check(
        await f.service.file(actor, sid, file.id).then(
          () => false,
          (e) => e.status === 404,
        ),
      );
    }
    check(!errors && !external);
    phase = 11;
    const refCount = [...rows.values()].reduce((s, r) => s + r.sourceRef.length, 0);
    check(
      [...rows.values()].every(
        (r) =>
          r.sourceRef?.length &&
          r.sourceRef.every((ref) => ref.sha256 === file.sha256 && ref.attachmentId === file.id),
      ),
    );
    const [confirmed, warnings, remarks, samples] = counts;
    return {
      grades: data.grades.length,
      attendance: data.attendance.length,
      subject: data.activities.filter((a) => a.kind === "subject").length,
      activities: data.activities.length,
      confirmed,
      warnings,
      remarks,
      samples,
      sources: refCount,
    };
  }
  try {
    return await main();
  } catch {
    throw Error("G37_PORTAL_PHASE_" + phase + "_" + errors + "_" + external);
  } finally {
    await browser?.close();
    await server?.close();
    await rm(cacheDir, { recursive: true, force: true });
  }
}
