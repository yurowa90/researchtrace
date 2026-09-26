import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_STUDENT_FILE_BYTES,
  classifyStudentSources,
  parseStudentFileName,
  preregistrationCandidates,
} from "../lib/trace/student-files.ts";

// 로드맵 3-0: Drive 학생부 원본(파일명 "5자리 학번 + 이름.pdf")을 명부와 대조하는 순수 함수.
// 모든 이름·학번은 가상 자료다. 정확 일치(exact)만 관리자가 한 번에 승인할 수 있다.
// 폴더 이름에서 학년·반·학년도를 읽을 수 있으면 대조하고, 읽을 수 없으면 folder "unknown"으로 세되 exact는 허용한다.
// 졸업생·다른 학년도 학생은 명부에 없는 학생과 똑같이 보고해 존재가 드러나지 않게 한다.

const PDF = "application/pdf";
const YEAR = 2026;
let seq = 0;
const source = (name, extra = {}) => ({
  id: `src-${++seq}`,
  name,
  mimeType: PDF,
  size: 1000,
  fingerprint: `fp-${seq}`,
  path: ["2학년", "3반"],
  present: true,
  ...extra,
});
const student = (id, number, name, extra = {}) => ({
  id,
  name,
  number,
  grade: Number(number[0]),
  year: YEAR,
  className: `${Number(number.slice(1, 3))}반`,
  accountId: `acc-${id}`,
  status: "active",
  ...extra,
});
const classify = (sources, students, links = []) =>
  classifyStudentSources({ year: YEAR, sources, students, links });
const only = (result) => {
  assert.equal(result.items.length, 1);
  return result.items[0];
};

test("file names with a space, no space, underscore or hyphen parse to the same number and name", () => {
  for (const name of [
    "20305 가상학생.pdf",
    "20305가상학생.pdf",
    "20305_가상학생.pdf",
    "20305-가상학생.PDF",
  ]) {
    assert.deepEqual(parseStudentFileName(name), {
      number: "20305",
      name: "가상학생",
      grade: 2,
      classNumber: 3,
      copy: false,
    });
  }
});

test("names without a valid five-digit number or a person name are not parsed", () => {
  for (const name of [
    "2학년 3반 전체.pdf",
    "00305 가상학생.pdf",
    "20005 가상학생.pdf",
    "20300 가상학생.pdf",
    "40305 가상학생.pdf",
    "20305.pdf",
    "20305 가상학생.hwp",
    "2030 가상학생.pdf",
  ]) {
    assert.equal(parseStudentFileName(name), null, name);
  }
});

test("a copy suffix is parsed but marked as a copy", () => {
  assert.deepEqual(parseStudentFileName("20305 가상학생 (1).pdf"), {
    number: "20305",
    name: "가상학생",
    grade: 2,
    classNumber: 3,
    copy: true,
  });
});

test("a decomposed (NFD) file name matches the NFC roster name exactly", () => {
  const s = student("s1", "20305", "가상학생");
  const item = only(classify([source(`20305 ${"가상학생".normalize("NFD")}.pdf`)], [s]));
  assert.equal(item.status, "exact");
  assert.equal(item.studentId, "s1");
  assert.equal(item.name, "가상학생");
});

test("class-wide PDFs are excluded and non-PDF, shortcut, Google Docs or oversized files are unsupported", () => {
  const s = student("s1", "20305", "가상학생");
  const result = classify(
    [
      source("2학년 3반 전체.pdf"),
      source("20305 가상학생.pdf", { mimeType: "application/vnd.google-apps.document" }),
      source("20305 가상학생.pdf", { mimeType: "application/vnd.google-apps.shortcut" }),
      source("20305 가상학생.pdf", { mimeType: "image/png" }),
      source("20305 가상학생.pdf", { size: MAX_STUDENT_FILE_BYTES + 1 }),
    ],
    [s],
  );
  assert.deepEqual(
    result.items.map((i) => i.status),
    ["excluded", "unsupported", "unsupported", "unsupported", "unsupported"],
  );
  assert.equal(MAX_STUDENT_FILE_BYTES, 20 * 1024 * 1024);
  assert.equal(result.counts.exact, 0);
});

test("a matching number with a different name is a name mismatch and never exact", () => {
  const item = only(classify([source("20305 가상학생.pdf")], [student("s1", "20305", "다른학생")]));
  assert.equal(item.status, "name_mismatch");
  assert.equal(item.studentId, "s1");
});

test("two candidate files for one student, including a copy, are all duplicates", () => {
  const s = student("s1", "20305", "가상학생");
  const result = classify(
    [source("20305 가상학생.pdf"), source("20305_가상학생.pdf"), source("20305 가상학생 (1).pdf")],
    [s],
  );
  assert.deepEqual(
    result.items.map((i) => i.status),
    ["duplicate", "duplicate", "duplicate"],
  );
  assert.equal(result.counts.duplicate, 3);
});

test("a lone copy-suffixed file is still a duplicate, not exact", () => {
  const item = only(
    classify([source("20305 가상학생 (1).pdf")], [student("s1", "20305", "가상학생")]),
  );
  assert.equal(item.status, "duplicate");
});

test("unknown numbers, other-year students and graduates are reported identically as no student", () => {
  const result = classify(
    [source("20305 가상학생.pdf"), source("20306 작년학생.pdf"), source("20307 졸업학생.pdf")],
    [
      student("s2", "20306", "작년학생", { year: 2025 }),
      student("s3", "20307", "졸업학생", { status: "graduated", graduatedAt: "2026-02-10" }),
    ],
  );
  for (const item of result.items) {
    assert.equal(item.status, "no_student");
    assert.equal(item.studentId, undefined);
    assert.equal(item.reason, result.items[0].reason);
  }
  assert.equal(result.counts.no_student, 3);
});

test("folder grade, class or school year that contradicts the number is a folder mismatch", () => {
  const s = student("s1", "20305", "가상학생");
  const cases = [
    { path: ["3학년", "3반"], status: "folder_mismatch" },
    { path: ["2학년", "4반"], status: "folder_mismatch" },
    { path: ["2025학년도", "2학년", "3반"], status: "folder_mismatch" },
    { path: ["2-4"], status: "folder_mismatch" },
    { path: ["2학년 3반"], status: "exact" },
    { path: ["2026학년도", "2학년", "3반"], status: "exact" },
    { path: ["2-3"], status: "exact" },
  ];
  for (const c of cases) {
    const item = only(classify([source("20305 가상학생.pdf", { path: c.path })], [s]));
    assert.equal(item.status, c.status, c.path.join("/"));
  }
});

test("folders without readable grade or class still allow exact and are counted as unknown", () => {
  const s = student("s1", "20305", "가상학생");
  const result = classify([source("20305 가상학생.pdf", { path: ["학생부 원본"] })], [s]);
  assert.equal(only(result).status, "exact");
  assert.equal(only(result).folder, "unknown");
  assert.equal(result.counts.folderUnknown, 1);
});

test("an already linked source is imported and a changed fingerprint is changed, neither exact", () => {
  const s = student("s1", "20305", "가상학생");
  const same = source("20305 가상학생.pdf");
  const moved = source("20305 가상학생.pdf");
  const result = classify(
    [same, moved],
    [s],
    [
      { studentId: "s1", fileId: same.id, fingerprint: same.fingerprint },
      { studentId: "s1", fileId: moved.id, fingerprint: "fp-old" },
    ],
  );
  assert.deepEqual(
    result.items.map((i) => i.status),
    ["imported", "changed"],
  );
  assert.equal(result.counts.exact, 0);
});

test("sources no longer present in the latest scan are reported as missing", () => {
  const item = only(
    classify(
      [source("20305 가상학생.pdf", { present: false })],
      [student("s1", "20305", "가상학생")],
    ),
  );
  assert.equal(item.status, "missing");
});

test("counts cover every source exactly once", () => {
  const s = student("s1", "20305", "가상학생");
  const sources = [
    source("20305 가상학생.pdf"),
    source("20306 없는학생.pdf"),
    source("2학년 3반 전체.pdf"),
    source("20307 가상학생.hwp", { mimeType: "application/x-hwp" }),
  ];
  const result = classify(sources, [s]);
  const total = Object.entries(result.counts)
    .filter(([key]) => key !== "folderUnknown")
    .reduce((sum, [, n]) => sum + n, 0);
  assert.equal(total, sources.length);
});

test("preregistration candidates come only from unambiguous no-student files", () => {
  const result = classify(
    [
      source(`20306 ${"새학생".normalize("NFD")}.pdf`),
      source("20307 겹친학생.pdf"),
      source("20307_겹친학생.pdf"),
      source("20308 사본학생 (1).pdf"),
      source("2학년 3반 전체.pdf"),
      source("20305 가상학생.pdf"),
      source("20309 폴더학생.pdf", { path: ["3학년", "1반"] }),
    ],
    [student("s1", "20305", "가상학생")],
  );
  assert.deepEqual(preregistrationCandidates(result), [
    {
      sourceId: result.items[0].sourceId,
      number: "20306",
      name: "새학생",
      grade: 2,
      className: "3반",
      year: YEAR,
    },
  ]);
});

test("reasons are fixed codes that never contain a student name", () => {
  const s = student("s1", "20305", "다른학생");
  const result = classify(
    [
      source("20305 가상학생.pdf"),
      source("20306 없는학생.pdf"),
      source("2학년 3반 전체.pdf"),
      source("20307 겹침.pdf"),
      source("20307_겹침.pdf"),
    ],
    [s],
  );
  for (const item of result.items) {
    assert.match(item.reason, /^[A-Z_]+$/);
    for (const name of ["가상학생", "다른학생", "없는학생", "겹침"])
      assert.ok(!item.reason.includes(name));
  }
});

test("preregistration candidates carry the job year, not a fixed year", () => {
  const result = classifyStudentSources({
    year: 2027,
    sources: [source("20306 새학생.pdf", { path: ["2027학년도", "2학년", "3반"] })],
    students: [],
    links: [],
  });
  assert.equal(result.items[0].status, "no_student");
  assert.deepEqual(
    preregistrationCandidates(result).map((c) => c.year),
    [2027],
  );
});

test("folder-unknown counts only exact matches that lack folder corroboration", () => {
  const s = student("s1", "20305", "가상학생");
  const result = classify(
    [
      source("20305 가상학생.pdf", { path: ["학생부 원본"] }),
      source("2학년 3반 전체.pdf", { path: ["학생부 원본"] }),
      source("20306 가상학생.hwp", { mimeType: "application/x-hwp", path: ["학생부 원본"] }),
      source("20307 없는학생.pdf", { path: ["학생부 원본"] }),
      source("20308 사라진학생.pdf", { present: false, path: ["학생부 원본"] }),
    ],
    [s],
  );
  assert.deepEqual(
    result.items.map((i) => i.status),
    ["exact", "excluded", "unsupported", "no_student", "missing"],
  );
  assert.equal(result.counts.folderUnknown, 1);
});
