import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

for (const width of [390, 1360]) {
  test(`G31 교사 체험 판정 수정과 중지 후 집계 (${width}px)`, async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width, height: 860 } });
      page.setDefaultTimeout(2500);
      const requests = [];
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.context().route(/^https?:/, (route) => {
        requests.push(route.request().method());
        return route.abort();
      });
      const button = (name) => page.getByRole("button", { name, exact: true });
      const previous = button("이전 판정 수정");
      const last = button("마지막 판정 수정");
      const solo = button("혼자 완료");
      const report = page.getByRole("region", { name: "체험 결과" });
      const checkWidth = async () => {
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        );
      };
      const checkTask = async (number, helped = false) => {
        assert.ok((await page.locator("#count").innerText()).includes(`${number} / 4`));
        assert.equal(await solo.isDisabled(), helped);
        assert.equal(await previous.isVisible(), number > 1);
        await checkWidth();
      };
      const useHint = async () => {
        const hint = page.locator("summary");
        await hint.click();
        await checkWidth();
        await hint.click();
        assert.ok(await solo.isDisabled());
      };
      const checkReport = async (labels, totals) => {
        const text = await report.innerText();
        assert.ok(text.includes(totals), text);
        const rows = await report.getByRole("listitem").allInnerTexts();
        assert.equal(rows.length, 4);
        labels.forEach((label, index) => assert.ok(rows[index].includes(label), rows[index]));
        await checkWidth();
      };

      await page.goto(new URL("../../docs/teacher-trial.html", import.meta.url).href);
      await button("체험 시작").click();
      await checkTask(1);
      await button("도움받음").click();
      await checkTask(2);
      await useHint();
      // 아직 판정하지 않은 2번의 도움 이력도 1번을 수정하는 동안 유지한다.
      await previous.click();
      await checkTask(1);
      await solo.click();
      await checkTask(2, true);
      await button("막힘").click();
      await checkTask(3);
      await previous.click();
      await checkTask(2, true);
      await button("도움받음").click();
      await checkTask(3);
      await solo.click();
      await checkTask(4);
      await previous.click();
      await checkTask(3);
      await button("미실시").click();
      await checkTask(4);
      await useHint();
      await button("미실시").click();
      await checkReport(
        ["혼자 완료", "도움받음", "미실시", "미실시"],
        "직접 수행 2건 · 미실시 2건",
      );
      assert.match(await report.innerText(), /혼자 완료 1\/4/);
      await last.click();
      await checkTask(4, true);
      await button("막힘").click();
      await checkReport(["혼자 완료", "도움받음", "미실시", "막힘"], "직접 수행 3건 · 미실시 1건");
      assert.match(await report.innerText(), /혼자 완료 1\/4/);

      await button("기록 지우기").click();
      assert.equal(await page.locator("#report li").count(), 0);
      assert.doesNotMatch(await page.locator("#report").textContent(), /직접 수행|혼자 완료|막힘/);
      await button("체험 시작").click();
      await checkTask(1);
      await solo.click();
      await checkTask(2);
      await solo.click();
      await checkTask(3);
      await button("즉시 중지").click();
      await checkReport(
        ["혼자 완료", "혼자 완료", "미실시", "미실시"],
        "직접 수행 2건 · 미실시 2건",
      );
      assert.match(await report.innerText(), /혼자 완료 2\/4/);
      assert.equal(await previous.isVisible(), false);
      assert.equal(await last.isVisible(), false);
      await button("기록 지우기").click();
      await page.clock.install({ time: new Date("2026-01-01T10:00:00Z") });
      await page.clock.pauseAt(new Date("2026-01-01T10:01:00Z"));
      await button("체험 시작").click();
      for (let i = 1; i <= 4; i++) {
        await checkTask(i);
        await page.clock.runFor(2000);
        await solo.click();
      }
      await page.clock.runFor(30000);
      await last.click();
      await page.clock.runFor(1000);
      await button("즉시 중지").click();
      await checkReport(Array(4).fill("혼자 완료"), "직접 수행 4건 · 미실시 0건");
      assert.match(await report.innerText(), /전체 0분 9초/);
      assert.match(await report.getByRole("listitem").last().innerText(), /0분 3초/);
      assert.equal(await last.isVisible(), false);
      assert.deepEqual(errors, []);
      assert.deepEqual(requests, []);
    } finally {
      await browser.close();
    }
  });
}
