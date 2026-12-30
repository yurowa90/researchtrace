import assert from "node:assert/strict";
import test from "node:test";
import { recordPdfBlock, recordPdfSize } from "../lib/trace/record-extract/readiness.ts";

const pdf = (bytes) => ({ bytes, contentType: "application/pdf" });

test("G33 file info uses the same inclusive 16 MiB boundary as PDF extraction", () => {
  assert.equal(recordPdfSize(999_999), "999,999바이트");
  assert.equal(recordPdfSize(1_000_000), "1,000,000바이트");
  assert.equal(recordPdfSize(15_000_000), "15,000,000바이트");
  for (const n of [1, 900_000, 999_999, 1_000_000, 1_000_001, 15_000_000, 16_777_216])
    assert.equal(recordPdfBlock(pdf(n)), null);
  for (const n of [16_777_217, 20 * 1024 * 1024]) {
    assert.match(recordPdfBlock(pdf(n)), /16,777,216바이트 이하/);
  }
});

test("G32 malformed metadata never grants eligibility or echoes arbitrary values", () => {
  for (const invalid of [0, -1, 1.2, NaN, Infinity, 2 ** 53, "TEST_ONLY", null, undefined]) {
    assert.match(recordPdfBlock(pdf(invalid)), /정보/);
    assert.equal(recordPdfSize(invalid), "크기 미확인");
  }
  assert.match(recordPdfBlock({ ...pdf(123), contentType: "text/plain" }), /정보/);
});
