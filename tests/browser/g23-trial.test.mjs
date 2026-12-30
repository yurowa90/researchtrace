import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

test("G23 trial distinguishes manual outcomes, resets and stops without transmitting observations", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const requests = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(/^https?:/, (r) => {
      requests.push(r.request().method());
      return r.abort();
    });
    page.setDefaultTimeout(2500);
    const btn = (name) => page.getByRole("button", { name, exact: true });
    for (const width of [390, 1360]) {
      await page.setViewportSize({ width, height: 860 });
      await page.goto(new URL("../../docs/teacher-trial.html", import.meta.url).href);
      const content = await page.locator("body").textContent();
      assert.doesNotMatch(content, /3\.39|2\.39/);
      assert.equal(await page.locator("textarea,input,[contenteditable]").count(), 0);
      await btn("체험 시작").click();
      for (const choice of ["혼자 완료", "도움받음", "막힘", "미실시"]) {
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          true,
        );
        if (choice === "도움받음") {
          await page.locator("summary").click();
          await page.locator("summary").click();
          assert.equal(await btn("혼자 완료").isDisabled(), true);
        }
        if (choice === "혼자 완료") {
          await btn(choice).dblclick();
          assert.match(await page.locator("#count").innerText(), /2 \/ 4/);
        } else await btn(choice).click();
      }
      const report = page.getByRole("region", { name: "체험 결과" });
      const output = await report.innerText();
      assert.match(output, /혼자 완료 1\/4/);
      assert.match(output, /재확인/);
      assert.equal(await report.locator("li").count(), 4);
      await btn("기록 지우기").click();
      await btn("체험 시작").click();
      await btn("즉시 중지").click();
      assert.match(await report.innerText(), /중지/);
      assert.match(await report.innerText(), /혼자 완료 0\/4/);
      assert.equal(await btn("혼자 완료").count(), 0);
      await page.reload();
      assert.equal(await report.isVisible(), false);
      assert.deepEqual(
        await page.evaluate(() => [localStorage.length, sessionStorage.length]),
        [0, 0],
      );
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
  } finally {
    await browser.close();
  }
});
