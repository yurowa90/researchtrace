import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { localSchool } from "./g40-preflight-helper.mjs";

let school;
before(async () => {
  school = await localSchool();
});
after(async () => school?.close());

async function readDraft({ panel, read, save }) {
  await read.click();
  await panel
    .locator("[data-extract-sample]")
    .first()
    .waitFor({ state: "attached", timeout: 45000 });
  assert.ok(await save.isDisabled());
  assert.equal(await panel.getByRole("alert").count(), 0);
}

// Simulate a reviewer on synthetic inputs only. Do not bypass the review gates.
async function confirmDraft(u) {
  await readDraft(u);
  const { panel, save } = u;
  for (const kind of ["confirm", "warning", "sample"]) {
    const checks = panel.locator("[data-extract-" + kind + "]");
    assert.ok(await checks.count());
    await checks.evaluateAll((nodes) => nodes.forEach((node) => node.click()));
    assert.ok(await save.isDisabled());
  }
  await panel
    .getByRole("checkbox", { name: "대상 학생과 원문 신원 일치 확인", exact: true })
    .check();
  assert.ok(await save.isEnabled());
}

for (const mode of ["cancel", "timeout"]) {
  test(
    "G40 " +
      mode +
      " aborts an in-flight PDF, then a retry rechecks access and opens a fresh draft",
    { timeout: 90000 },
    async (t) => {
      const u = await school.open(t);
      const { page, panel, read, cancel, open, calls, posts } = u;
      if (mode === "timeout") await page.clock.install();
      // Hold only the first file transfer. The next attempt reads the actual synthetic PDF.
      await page.evaluate(() => {
        const fetch = window.fetch;
        window.fetch = (url, init) => {
          if (new URL(url, location.href).pathname !== "/api/trace/files") return fetch(url, init);
          window.fetch = fetch;
          window.pendingPdf = init.signal;
          return new Promise((_, reject) =>
            init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }),
          );
        };
      });
      await read.click();
      await page.waitForFunction(() => window.pendingPdf && !window.pendingPdf.aborted);
      assert.ok(await read.isDisabled());
      if (mode === "cancel") {
        await cancel.click();
        await panel.waitFor({ state: "detached" });
        await open.click();
      } else {
        await page.clock.fastForward(60_001);
        await panel.getByRole("alert").filter({ hasText: "PDF_TIMEOUT" }).waitFor();
        assert.match(await panel.getByRole("alert").innerText(), /CSV/);
      }
      assert.ok(await page.evaluate(() => window.pendingPdf.aborted));
      assert.equal(await panel.locator("[data-extract-field],canvas").count(), 0);
      assert.ok(await read.isEnabled());
      assert.equal(await u.revision(), 0);
      await readDraft(u);
      assert.equal(calls.filter((k) => k === "GET /api/trace/review").length, 2);
      assert.equal(calls.filter((k) => k === "GET /api/trace/files").length, 1);
      assert.equal(posts.length, 0);
      assert.equal(await u.revision(), 0);
    },
  );
}

test(
  "G40 retry after a 503 and a lost commit response preserves approvals and writes exactly once",
  { timeout: 120000 },
  async (t) => {
    const u = await school.open(t);
    const { panel, save, posts, fault } = u;
    await confirmDraft(u);
    fault.beforeSave = true;
    await save.click();
    await panel.getByRole("alert").filter({ hasText: "가상 저장 지연" }).waitFor();
    assert.equal(await u.revision(), 0);
    assert.deepEqual(u.audits(), []);
    assert.ok(await save.isEnabled());
    fault.beforeSave = false;
    fault.afterSave = true;
    await save.click();
    await panel.getByRole("alert").filter({ hasNotText: "가상 저장 지연" }).waitFor();
    assert.equal(await u.revision(), 1);
    assert.ok(await save.isEnabled());
    assert.equal(posts.length, 2);
    assert.equal(new Set(posts).size, 1);
    fault.afterSave = false;
    await save.click();
    await panel.waitFor({ state: "detached" });
    assert.equal(posts.length, 3);
    assert.equal(new Set(posts).size, 1);
    assert.equal(await u.revision(), 1);
    assert.equal(u.audits().length, 1);
    assert.ok(u.audits()[0].endsWith("/" + JSON.parse(posts[0]).requestId));
  },
);

for (const [deny, status] of [
  ["GET /api/trace/review", 401],
  ["GET /api/trace/review", 404],
  ["GET /api/trace/files", 403],
  ["GET /api/trace/files", 404],
  ["POST /api/trace/review", 403],
]) {
  test(
    "G40 empty " +
      status +
      " on " +
      deny +
      " clears the private workspace and releases any rendered PDF",
    { timeout: 90000 },
    async (t) => {
      const u = await school.open(t);
      const { page, panel, read, save, calls, posts, fault } = u;
      const saving = deny.startsWith("POST");
      let canvas;
      if (saving) {
        await confirmDraft(u);
        canvas = await panel.locator("canvas").elementHandle();
        await page.waitForFunction((el) => el.width > 300 && el.height > 150, canvas);
      }
      Object.assign(fault, { deny, status });
      await (saving ? save : read).click();
      await page.locator(".trace-public").waitFor({ timeout: 5000 });
      assert.equal(calls.filter((k) => k === deny).length, 1);
      assert.equal(
        calls.filter((k) => k === "GET /api/trace/files").length,
        deny === "GET /api/trace/review" ? 0 : 1,
      );
      assert.equal(
        await page
          .locator("button.trace-student, [data-extract-field], a[href*='/api/trace/files'],canvas")
          .count(),
        0,
      );
      assert.doesNotMatch(await page.locator("body").textContent(), /합성학생가|G40_TEST/);
      if (canvas) {
        await page.waitForFunction((el) => el.width === 0 && el.height === 0, canvas);
        await canvas.dispose();
      }
      assert.equal(posts.length, Number(saving));
      assert.equal(await u.revision(), 0);
      assert.deepEqual(u.audits(), []);
    },
  );
}
