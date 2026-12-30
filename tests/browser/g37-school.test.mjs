import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";

test(
  "G37 direct PDF through SchoolPortal, review gates, isolated save and fresh teacher tabs",
  { timeout: 120000 },
  async () => {
    const { verifySchoolPdf } = await import("./g37-school-helper.mjs");
    const bytes = await readFile(
      new URL("../fixtures/record-extract/pdf/synthetic-2022.pdf", import.meta.url),
    );
    const result = await verifySchoolPdf({ bytes, name: "합성학생가", number: "20101" });
    assert.deepEqual(result, {
      grades: 4,
      attendance: 1,
      subject: 2,
      activities: 7,
      confirmed: 157,
      warnings: 1,
      remarks: 0,
      samples: 7,
      sources: 13,
    });
  },
);

test("G37 mismatched identity cannot acknowledge or save", { timeout: 120000 }, async () => {
  const { verifySchoolPdf } = await import("./g37-school-helper.mjs");
  const bytes = await readFile(
    new URL("../fixtures/record-extract/pdf/synthetic-2022.pdf", import.meta.url),
  );
  const result = await verifySchoolPdf({
    bytes,
    name: "다른가상학생",
    number: "20102",
    expectMismatch: true,
  });
  assert.deepEqual(result, { blocked: true });
});
