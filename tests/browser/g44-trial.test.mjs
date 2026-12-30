import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

const file = new URL("../../docs/g44-school-trial.html", import.meta.url).href;
for (const width of [390, 1360]) {
  test(`G44 가상 PDF 시범 기록과 중지·초기화 (${width}px)`, async () => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width, height: 880 } });
      page.setDefaultTimeout(2500);
      const requests = [],
        errors = [];
      page.on("request", (request) => {
        if (request.url() !== file) requests.push(request.url());
      });
      await page.context().route(/^https?:/, (route) => route.abort());
      page.on("pageerror", (error) => errors.push(error.message));
      const button = (name) => page.getByRole("button", { name, exact: true });
      const record = button("기록 마치기");
      const stop = button("즉시 중지");
      const clear = button("초기화");
      const report = page.getByRole("region", { name: "관찰 결과" });
      const choose = (name, label) =>
        page.getByLabel(name, { exact: true }).selectOption({ label });
      const timing = page.getByLabel("PDF 판독 시간", { exact: true });
      const rating = (index, name) =>
        page.locator("fieldset").nth(index).getByText(name, { exact: true }).click();
      const fit = async () =>
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        );
      const clean = async () => {
        assert.equal(await page.locator("input:checked").count(), 0);
        assert.deepEqual(
          await page.locator("select").evaluateAll((rows) => rows.map((r) => r.value)),
          ["", "", ""],
        );
        assert.ok(await timing.isDisabled());
        assert.ok(await record.isDisabled());
        assert.ok(!(await report.isVisible()));
        await fit();
      };
      await page.goto(file);
      assert.equal(
        await page
          .locator("textarea, input:not([type=radio]), [contenteditable], iframe, a[href]")
          .count(),
        0,
      );
      assert.equal(await page.locator("fieldset").count(), 4);
      await clean();
      await choose("기기 종류", "학교 PC");
      await choose("브라우저", "Chrome");
      await rating(0, "성공");
      assert.ok(await timing.isEnabled());
      await choose("PDF 판독 시간", "60초 이내");
      await rating(1, "도움");
      await rating(2, "실패");
      assert.ok(await record.isDisabled());
      await rating(3, "미실시");
      assert.ok(await record.isEnabled());
      assert.ok(!(await report.isVisible()));
      await record.click();
      assert.match(await report.innerText(), /학교 PC · Chrome/);
      assert.match(await report.innerText(), /60초 이내/);
      assert.match(await report.innerText(), /성공 1 · 도움 1 · 실패 1 · 미실시 1/);
      await fit();
      await clear.click();
      await clean();

      await choose("기기 종류", "태블릿");
      await choose("브라우저", "Safari");
      await rating(0, "도움");
      await choose("PDF 판독 시간", "60초 초과");
      await stop.click();
      assert.match(await report.innerText(), /기록 중지/);
      assert.match(await report.innerText(), /60초 초과/);
      assert.match(await report.innerText(), /미실시 0 · 미판정 3/);
      await fit();
      await clear.click();
      await clean();

      await choose("기기 종류", "학교 PC");
      await choose("브라우저", "Edge");
      await rating(0, "성공");
      await choose("PDF 판독 시간", "60초 이내");
      await rating(0, "실패");
      assert.ok(await timing.isDisabled());
      assert.equal(await timing.inputValue(), "");
      for (let i = 1; i < 4; i++) await rating(i, "미실시");
      await record.click();
      assert.doesNotMatch(await report.innerText(), /60초 이내/);
      assert.match(await report.innerText(), /실패 1 · 미실시 3/);
      await clear.click();
      await rating(0, "성공");
      await choose("PDF 판독 시간", "미측정");
      await page.reload();
      await clean();
      await stop.click();
      assert.match(await report.innerText(), /미실시 0 · 미판정 4/);
      assert.deepEqual(
        await page.evaluate(() => [localStorage.length, sessionStorage.length]),
        [0, 0],
      );
      assert.deepEqual(requests, []);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
}
