import assert from "node:assert/strict";
import test from "node:test";
import { formatLoginId, loginIdOf, normalizeLoginId } from "../lib/trace/login-id.ts";

// 3-A1: 학생 아이디는 "학년도 4자리 + 5자리 학번"이다(예: 2026-10101). 모든 값은 가상이다.
// 화면과 서버가 같은 함수를 쓰므로 붙여 쓰기·띄어 쓰기·전각 입력을 같은 아이디로 읽고,
// 있을 수 없는 학번(학년 1~3, 반·번호 01~99 밖)이나 학년도(2000~2100 밖)는 저장소를 읽기 전에 거절한다.

const ID = { year: 2026, number: "10101" };

test("normalizeLoginId reads hyphenated, spaced and full-width forms as the same ID", () => {
  for (const raw of [
    "2026-10101",
    "202610101",
    " 2026 10101 ",
    "\t2026-10101\n",
    "２０２６－１０１０１",
    "2026‐10101",
    "2026 − 10101",
    "2026　10101",
    "2026" + " ".repeat(31) + "10101",
  ])
    assert.deepEqual(normalizeLoginId(raw), ID, JSON.stringify(raw));
  assert.deepEqual(normalizeLoginId("2027-31030"), { year: 2027, number: "31030" });
  assert.deepEqual(normalizeLoginId("2000-10101"), { year: 2000, number: "10101" });
  assert.deepEqual(normalizeLoginId("2100-39999"), { year: 2100, number: "39999" });
});

test("normalizeLoginId rejects impossible IDs and non-string input", () => {
  for (const raw of [
    "",
    "   ",
    "2026",
    "2026-1010",
    "2026-101011",
    "2026-40101",
    "2026-00101",
    "2026-10001",
    "2026-10100",
    "1999-10101",
    "2101-10101",
    "2026_10101",
    "2026.10101",
    "abcd-10101",
    "2026-1O1O1",
    "٢٠٢٦-١٠١٠١",
    "2026" + " ".repeat(32) + "10101",
  ])
    assert.equal(normalizeLoginId(raw), null, JSON.stringify(raw));
  for (const raw of [202610101, null, undefined, {}, ["2026-10101"]])
    assert.equal(normalizeLoginId(raw), null, String(raw));
});

test("formatLoginId and loginIdOf produce the display form only for standard numbers", () => {
  assert.equal(formatLoginId(2026, "10101"), "2026-10101");
  assert.deepEqual(normalizeLoginId(formatLoginId(2027, "31030")), { year: 2027, number: "31030" });
  assert.equal(loginIdOf({ year: 2026, number: "10101" }), "2026-10101");
  for (const student of [
    { year: 2026, number: "A-7" },
    { year: 2026, number: "" },
    { year: 2026, number: "40101" },
    { year: 1999, number: "10101" },
  ])
    assert.equal(loginIdOf(student), null, JSON.stringify(student));
});
