import assert from "node:assert/strict";
import test from "node:test";
import { parseRosterCSV, rosterTemplate, rosterByteLimit } from "../lib/trace/roster.ts";

const header = "구분,이메일,이름,학번,생년월일,학년도,전교조회";
const legacyHeader = "구분,이메일,이름,학번,생년월일,학년,학년도,학급,전교조회";
const row = "학생,student@example.test,가상학생,11030,2010-01-02,2026,아니오";
const legacyRow = "학생,student@example.test,가상학생,11030,2010-01-02,1,2026,10반,아니오";

test("seven-column roster template derives student school fields and retains teacher access selection", () => {
  assert.equal(rosterTemplate.split("\n")[0], header);
  const result = parseRosterCSV(rosterTemplate);
  assert.equal(result.length, 2);
  assert.deepEqual(result[0], {
    role: "student",
    email: "student@example.test",
    name: "가상학생",
    number: "10101",
    birthDate: "2010-01-02",
    grade: 1,
    year: 2026,
    className: "1반",
    allStudents: false,
  });
  assert.equal(result[1].role, "teacher");
  assert.equal(result[1].allStudents, false);
  const teacher = parseRosterCSV(`${header}\n교사,teacher@goedu.kr,가상교사,,,2026,예`)[0];
  assert.equal(teacher.allStudents, true);
});

test("tab-separated spreadsheet paste, BOM and CRLF preserve numbers and quoted cell contents", () => {
  const tsv = `\uFEFF${header.replaceAll(",", "\t")}\r\n${row.replaceAll(",", "\t").replace("가상학생", '"가상,학생"')}\r\n`;
  const result = parseRosterCSV(tsv)[0];
  assert.equal(result.number, "11030");
  assert.equal(result.grade, 1);
  assert.equal(result.className, "10반");
  assert.equal(result.name, "가상,학생");
  const csv = `${header}\n${row.replace("가상학생", '"가상 ""학생"""')}`;
  assert.equal(parseRosterCSV(csv)[0].name, '가상 "학생"');
});

test("old nine-column roster accepts consistent or empty derived fields and rejects conflicts", () => {
  for (const fields of ["1,2026,10반", ",2026,", "01,2026,10", "1,2026,10 반"]) {
    const result = parseRosterCSV(
      `${legacyHeader}\n${legacyRow.replace("1,2026,10반", fields)}`,
    )[0];
    assert.equal(result.grade, 1);
    assert.equal(result.className, "10반");
  }
  for (const fields of ["2,2026,10반", "1,2026,1반", "1,2026,unknown"]) {
    assert.throws(
      () => parseRosterCSV(`${legacyHeader}\n${legacyRow.replace("1,2026,10반", fields)}`),
      /2행 학년·학급이 학번과 다릅니다/,
    );
  }
});

test("roster rejects invalid and nonstandard new student numbers", () => {
  for (const number of ["00101", "10001", "10100", "40101", "1010", "101010", "old-1"]) {
    assert.throws(() => parseRosterCSV(`${header}\n${row.replace("11030", number)}`), /2행 학번/);
    assert.throws(
      () => parseRosterCSV(`${legacyHeader}\n${legacyRow.replace("11030", number)}`),
      /2행 학번/,
    );
  }
});

test("roster enforces unique normalized email and student number within academic year", () => {
  assert.throws(
    () =>
      parseRosterCSV(
        `${header}\n${row}\n${row.replace("student@", "STUDENT@").replace("11030", "10101")}`,
      ),
    /3행 이메일이 중복/,
  );
  assert.throws(
    () => parseRosterCSV(`${header}\n${row}\n${row.replace("student@", "another@")}`),
    /3행 학번이 중복/,
  );
  const result = parseRosterCSV(
    `${header}\n${row}\n${row.replace("student@", "another@").replace("2026", "2027")}`,
  );
  assert.equal(result.length, 2);
});

test("roster validates teacher domain, birth dates, academic year and access flag", () => {
  for (const bad of [
    row.replace("2010-01-02", "2010-02-30"),
    row.replace("2010-01-02", "2099-01-01"),
    row.replace("2026", "1900"),
    row.replace("아니오", "true"),
    row.replace("student@", "student@@"),
  ]) {
    assert.throws(() => parseRosterCSV(`${header}\n${bad}`), /2행/);
  }
  assert.throws(
    () => parseRosterCSV(`${header}\n교사,teacher@gmail.com,가상교사,,,2026,아니오`),
    /2행/,
  );
});

test("roster rejects malformed quoting and wrong headers without treating partial data as valid", () => {
  for (const bad of [
    row.replace("가상학생", '"가상학생'),
    row.replace("가상학생", '가상"학생'),
    row.replace("가상학생", '"가상학생"oops'),
  ]) {
    assert.throws(() => parseRosterCSV(`${header}\n${bad}`), /따옴표/);
  }
  assert.throws(() => parseRosterCSV(row), /열 제목/);
  assert.throws(() => parseRosterCSV(`${header},추가\n${row}`), /열 제목/);
  assert.throws(() => parseRosterCSV(`${header}\n${row},추가`), /2행/);
  assert.throws(() => parseRosterCSV(header), /1~1,500명/);
});

test("quoted multiline cells retain physical line numbers in later validation errors", () => {
  const text = `${header}\n${row.replace("가상학생", '"가상\n학생"')}\n${row.replace("student@", "other@").replace("11030", "00101")}`;
  assert.throws(() => parseRosterCSV(text), /4행 학번/);
});

test("roster applies a byte limit for Korean text and rejects overlarge batches", () => {
  assert.throws(() => parseRosterCSV("가".repeat(Math.ceil(rosterByteLimit / 3) + 1)), /2MB/);
  const many = Array.from(
    { length: 1501 },
    (_, i) => `교사,teacher${i}@goedu.kr,가상교사,,,2026,아니오`,
  );
  assert.throws(() => parseRosterCSV(`${header}\n${many.join("\n")}`), /1~1,500명/);
  assert.equal(parseRosterCSV(`${header}\n${many.slice(0, 1500).join("\n")}`).length, 1500);
});
