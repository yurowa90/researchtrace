import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { checkDirectory } from "../lib/trace/directory-check.ts";

// 3-A1: 명부의 학생·계정 연결과 재적 이력 불변식. 백업 예행연습·인증복원·관리자 쓰기 전 점검이 같은 규칙을 쓴다.
// 사례 파일은 3-A2의 Apps Script 하네스도 함께 쓴다. 결과는 정렬·중복 제거한 위반 코드이며
// 이름·학번·계정 값은 담지 않는다. 학번 재사용 금지는 서비스 쓰기 점검 전용이라 여기서는 위반이 아니다.

const { cases } = JSON.parse(
  readFileSync(new URL("./directory-invariant-cases.json", import.meta.url), "utf8"),
);

test("directory invariant cases produce the expected violation codes", () => {
  assert.ok(cases.length >= 20);
  for (const c of cases) {
    const codes = checkDirectory(c.directory, c.archiveIndex);
    assert.deepEqual(codes, c.expected, c.name);
    assert.deepEqual(codes, [...new Set(codes)].sort(), c.name);
    const text = JSON.stringify(codes);
    for (const s of [...c.directory.students, ...c.archiveIndex]) {
      assert.ok(!text.includes(s.number) && !text.includes(s.name), c.name);
      if (s.accountId) assert.ok(!text.includes(s.accountId), c.name);
    }
  }
});

test("violation codes come from a fixed vocabulary", () => {
  const vocabulary = new Set([
    "student_id_duplicate",
    "account_id_invalid",
    "account_shared",
    "student_member_missing",
    "member_student_mismatch",
    "member_orphan",
    "member_link_mismatch",
    "enrollment_order",
    "enrollment_duplicate",
    "enrollment_invalid",
    "archive_enrollment_mismatch",
  ]);
  const used = new Set(cases.flatMap((c) => c.expected));
  assert.deepEqual([...used].sort(), [...vocabulary].sort());
});

test("checkDirectory does not mutate its input", () => {
  for (const c of cases) {
    const before = JSON.stringify(c);
    checkDirectory(c.directory, c.archiveIndex);
    assert.equal(JSON.stringify(c), before, c.name);
  }
});
