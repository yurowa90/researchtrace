import assert from "node:assert/strict";
import test from "node:test";
import {
  aliasIndex,
  normalizeStudentName,
  parseStudentPaste,
  planRegistration,
  splitRegistration,
} from "../lib/trace/student-roster.ts";

// 3-A1: 이메일·생년월일 없이 학번·이름·학년도로 학생을 묶어 등록하기 전의 순수 판정.
// 한 번 쓰인 (학년도, 학번)은 다른 학생에게 다시 주지 않는다(재학·보관 학생의 현재 값과 재적 이력 전체).
// 판정 순서: 학년도 범위 → 행 형식 → 묶음 안 중복 → 현재 재학생(같은 이름이면 건너뜀, 다르면 충돌) → 이력(재사용 금지) → 추가.
// 이름은 NFC로 비교하고, 오류 결과에는 학번이나 행 번호만 담는다. 모든 이름은 가상이다.

const at = "2026-03-02T00:00:00.000Z";
const enr = (year, number, status) => ({
  year,
  number,
  grade: Number(number[0]),
  className: Number(number.slice(1, 3)) + "반",
  status,
  at,
});
const student = (id, name, number, extra = {}) => ({
  id,
  name,
  number,
  grade: Number(number[0]),
  year: 2026,
  className: Number(number.slice(1, 3)) + "반",
  accountId: null,
  status: "active",
  ...extra,
});
const directory = {
  members: [],
  students: [
    student("s-a", "가상가".normalize("NFD"), "10101"),
    student("s-b", "가상나", "10102", {
      enrollments: [enr(2025, "10107", "retained"), enr(2026, "10108", "corrected")],
    }),
  ],
};
const archive = [
  student("s-g", "가상라", "10105", {
    status: "graduated",
    enrollments: [enr(2026, "10105", "left")],
  }),
];

test("normalizeStudentName trims, composes and rejects digits, underscores and control characters", () => {
  assert.equal(normalizeStudentName(" 가상 학생 "), "가상 학생");
  assert.equal(normalizeStudentName("가상".normalize("NFD")), "가상");
  assert.equal(normalizeStudentName("가".repeat(80)), "가".repeat(80));
  for (const raw of [
    "",
    "   ",
    "가".repeat(81),
    "학생1",
    "학생１",
    "학_생",
    "학\u0000생",
    "학\n생",
    "학​생",
    null,
    42,
  ])
    assert.equal(normalizeStudentName(raw), null, JSON.stringify(raw));
});

test("parseStudentPaste reads comma and tab rows, skips a header and reports only line numbers", () => {
  const text = [
    "학번,이름",
    "10101,가상 학생 가",
    "10102\t가상 학생 나\t비고",
    "",
    " 10103 , 가상 학생 다 \r",
    "구분 없는 줄",
    "10104,",
  ].join("\n");
  const result = parseStudentPaste(text);
  assert.deepEqual(result, {
    rows: [
      { number: "10101", name: "가상 학생 가" },
      { number: "10102", name: "가상 학생 나" },
      { number: "10103", name: "가상 학생 다" },
    ],
    errors: [6, 7],
  });
  assert.deepEqual(parseStudentPaste("10101,가상"), {
    rows: [{ number: "10101", name: "가상" }],
    errors: [],
  });
});

test("aliasIndex collects current values and every enrollment of current and archived students", () => {
  const index = aliasIndex(directory, archive);
  assert.ok(index instanceof Map);
  assert.deepEqual(
    [...index.entries()].sort(),
    [
      ["2025/10107", "s-b"],
      ["2026/10101", "s-a"],
      ["2026/10102", "s-b"],
      ["2026/10105", "s-g"],
      ["2026/10108", "s-b"],
    ].sort(),
  );
});

test("registration planning skips identical students, rejects conflicts and retired aliases, and compares names in NFC", () => {
  const rows = [
    { number: "10101", name: "가상가" },
    { number: "10102", name: "다른 이름" },
    { number: "10105", name: "가상라" },
    { number: "10108", name: "가상차" },
    { number: "10103", name: "가상마" },
    { number: "10103", name: "가상바" },
    { number: "40101", name: "가상사" },
    { number: "10104", name: "가상아" },
    { number: "10106", name: "학생7" },
    { number: "10109", name: "가상자".normalize("NFD") },
  ];
  const plan = planRegistration(directory, archive, 2026, rows);
  assert.deepEqual(plan, {
    yearOutOfRange: false,
    add: [
      { number: "10104", name: "가상아" },
      { number: "10109", name: "가상자" },
    ],
    skip: ["10101"],
    nameConflicts: ["10102"],
    retired: ["10105", "10108"],
    duplicates: ["10103"],
    invalid: [6, 8],
  });
  // 추가할 행을 뺀 나머지 결과에는 이름이 없어야 한다.
  const text = JSON.stringify({ ...plan, add: [] });
  for (const row of rows) assert.ok(!text.includes(row.name.normalize("NFC")), row.name);
});

test("registration years are limited to the current students' years and the next year", () => {
  const rows = [{ number: "10101", name: "가상가" }];
  // 신입생을 미리 등록하는 다음 학년도는 받는다. 같은 학번이라도 학년도가 다르면 다른 아이디다.
  assert.deepEqual(planRegistration(directory, archive, 2027, rows).add, rows);
  for (const year of [2024, 2025, 2028, 1999, 2101, 2026.5])
    assert.deepEqual(
      planRegistration(directory, archive, year, rows),
      {
        yearOutOfRange: true,
        add: [],
        skip: [],
        nameConflicts: [],
        retired: [],
        duplicates: [],
        invalid: [],
      },
      String(year),
    );
  // 재학생이 없으면 2000~2100 안의 어느 학년도든 받는다.
  assert.equal(
    planRegistration({ members: [], students: [] }, [], 2031, rows).yearOutOfRange,
    false,
  );
});

test("splitRegistration sorts by number and splits into deterministic 500-student requests", () => {
  const rows = [];
  for (let g = 1; g <= 3; g++)
    for (let c = 1; c <= 11; c++)
      for (let n = 1; n <= 40 && rows.length < 1201; n++)
        rows.push({
          number: `${g}${String(c).padStart(2, "0")}${String(n).padStart(2, "0")}`,
          name: "가상",
        });
  const shuffled = [...rows].reverse();
  const parts = splitRegistration(shuffled, "job-x");
  assert.deepEqual(
    parts.map((p) => [p.requestId, p.students.length]),
    [
      ["job-x_1", 500],
      ["job-x_2", 500],
      ["job-x_3", 201],
    ],
  );
  const numbers = parts.flatMap((p) => p.students.map((s) => s.number));
  assert.deepEqual(numbers, [...numbers].sort());
  assert.deepEqual(splitRegistration(rows, "job-x"), parts);
});
