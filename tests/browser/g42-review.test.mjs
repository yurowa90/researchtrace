import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { localSchool } from "./g40-preflight-helper.mjs";

let school;
before(async () => {
  school = await localSchool();
});
after(async () => school?.close());

test(
  "G42 pending checks lead to the unchecked row and PDF without approving or saving",
  { timeout: 90000 },
  async (t) => {
    const { page, panel, read, posts, save } = await school.open(t);
    await read.click();
    const fields = panel.locator("[data-extract-confirm]"),
      samples = panel.locator("[data-extract-sample]"),
      identity = panel.locator("[data-extract-identity]"),
      warnings = panel.locator("[data-extract-warning]");
    await samples.first().waitFor({ state: "attached", timeout: 45000 });
    const pending = panel.getByRole("region", { name: "남은 검수 항목", exact: true });
    assert.equal(await pending.count(), 1);
    const jump = (name) => pending.getByRole("button", { name, exact: true });
    const focused = (input) => input.evaluate((el) => el === document.activeElement && !el.checked);
    const total = await fields.count();
    const sampleCount = await samples.count();
    assert.ok(total > 2 && sampleCount > 1);
    await page.setViewportSize({ width: 390, height: 850 });
    await jump("학생 신원 확인으로 이동").click();
    assert.ok(await focused(identity));
    await jump("다음 미확인 원문 항목").click();
    assert.ok(await focused(fields.first()));
    assert.match(await pending.innerText(), new RegExp("원문 대조 " + total + "건"));
    await pending.getByRole("button", { name: /다음 미확인 경고/ }).click();
    assert.equal(await panel.locator("[data-extract-warning]:focus:not(:checked)").count(), 1);
    assert.equal(
      await warnings.count(),
      await panel.locator("[data-extract-warning]:not(:checked)").count(),
    );

    // Leave just the last field to check that navigation skips confirmed items.
    await fields.evaluateAll((nodes) => nodes.slice(0, -1).forEach((node) => node.click()));
    assert.match(await pending.innerText(), /원문 대조 1건/);
    const row = panel.locator("fieldset:has([data-extract-confirm]:not(:checked))");
    const pageLabel = await row
      .getByRole("button", { name: /원문 \d+쪽 확인/ })
      .first()
      .innerText();
    const pageNumber = pageLabel.match(/\d+/)[0];
    await jump("다음 미확인 원문 항목").click();
    assert.ok(await focused(fields.last()));
    assert.equal(
      await panel.locator("canvas").getAttribute("aria-label"),
      "학생부 원문 " + pageNumber + "쪽",
    );
    await fields.last().check();
    assert.equal(await jump("다음 미확인 원문 항목").count(), 0);
    await samples.first().check();
    const nextRow = panel.locator("fieldset:has([data-extract-sample]:not(:checked))").first();
    const rowKey = await samples.nth(1).getAttribute("data-extract-sample");
    const fieldKey = await nextRow
      .locator("[data-extract-confirm]")
      .first()
      .getAttribute("data-extract-confirm");
    assert.equal(rowKey, fieldKey.split("/").slice(0, 2).join("/"));
    const samplePage = (
      await nextRow
        .getByRole("button", { name: /원문 \d+쪽 확인/ })
        .first()
        .innerText()
    ).match(/\d+/)[0];
    assert.notEqual(pageNumber, samplePage);
    await jump("다음 미확인 지정 표본").click();
    assert.ok(await focused(samples.nth(1)));
    assert.equal(
      await panel.locator("canvas").getAttribute("aria-label"),
      "학생부 원문 " + samplePage + "쪽",
    );
    assert.match(await pending.innerText(), new RegExp("지정 표본 " + (sampleCount - 1) + "건"));
    const preview = panel.locator(".trace-extraction-preview");
    await preview.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    assert.ok(await preview.evaluate((el) => el.scrollTop > 0));
    await jump("학생 신원 확인으로 이동").click();
    assert.equal(await panel.locator("canvas").getAttribute("aria-label"), "학생부 원문 1쪽");
    assert.equal(await preview.evaluate((el) => el.scrollTop), 0);

    // Changing a reviewed field invalidates that field and renews sample bindings.
    const score = panel.locator('[data-extract-field$="/rawScore"]').first();
    const path = await score.getAttribute("data-extract-field");
    await score.fill("89");
    await samples.first().waitFor({ state: "attached" });
    await jump("다음 미확인 원문 항목").click();
    assert.equal(
      await panel.locator("[data-extract-confirm]:focus").getAttribute("data-extract-confirm"),
      path,
    );
    assert.match(await pending.innerText(), new RegExp("지정 표본 " + sampleCount + "건"));
    assert.equal(await panel.locator("[data-extract-sample]:checked").count(), 0);
    assert.ok(await save.isDisabled());
    assert.equal(posts.length, 0);
  },
);
