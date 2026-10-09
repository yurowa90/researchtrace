// Independent pretests. All content is synthetic; no real PDFs or student records.
import test from "node:test";
import assert from "node:assert/strict";
import { parseRecord } from "../lib/trace/record-extract/parse.ts";
import { buildDiagnostics } from "../lib/trace/record-extract/diagnostics.ts";
import {
  CANARIES,
  item,
  recordFixture,
  replaceText,
  removeText,
  reverseDrawingOrder,
  splitIntoCodePoints,
  decomposedHangul,
} from "./fixtures/record-extract/corpus.mjs";
import {
  GOLDEN,
  ATTENDANCE,
  MATH_TEXT,
  SCIENCE_TEXT,
  INDIVIDUAL_TEXT,
  BEHAVIOR_TEXT,
} from "./fixtures/record-extract/golden.mjs";

const parse = (f) => parseRecord(f.pages, f.context);
const normalized = (text) => text.normalize("NFC").replace(/\s+/gu, " ").trim();
const pick = (value, keys) => Object.fromEntries(keys.map((key) => [key, value[key]]));
const sortSubjects = (rows) => [...rows].sort((a, b) => a.subject.localeCompare(b.subject));
const blocking = (result) => result.issues.some((issue) => issue.severity === "blocking");
const allRows = (result) => [
  ...result.data.grades,
  ...result.data.attendance,
  ...result.data.activities,
];
const near = (a, b) => Math.abs(a - b) < 1e-8;

function ownText(value, seen = new Set()) {
  if (value == null || typeof value !== "object") return String(value);
  if (seen.has(value)) return "";
  seen.add(value);
  return Reflect.ownKeys(value)
    .map((key) => {
      const d = Object.getOwnPropertyDescriptor(value, key);
      return String(key) + (d && "value" in d ? ownText(d.value, seen) : "");
    })
    .join("\n");
}

function noCanaries(value) {
  const text = ownText(value).normalize("NFC");
  for (const canary of Object.values(CANARIES)) {
    assert.equal(text.includes(canary), false, "Forbidden region leaked: " + canary);
  }
  assert.equal(text.includes("합성학생가"), false, "Identity must be ephemeral");
}

function freeze(value) {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) freeze(v);
    Object.freeze(value);
  }
  return value;
}

function gradeProjection(result, curriculum) {
  const keys = Object.keys(GOLDEN[curriculum].grades[0]);
  return sortSubjects(
    result.data.grades.map((row) => ({
      ...pick(row, keys),
      subject: row.subject.normalize("NFC"),
    })),
  );
}

function semanticProjection(result, curriculum) {
  return {
    identity: result.identity,
    grades: gradeProjection(result, curriculum),
    attendance: result.data.attendance.map((row) => pick(row, Object.keys(ATTENDANCE))),
    activities: result.data.activities.map((row) => ({
      kind: row.kind,
      grade: row.grade,
      semester: row.semester,
      subject: row.subject.normalize("NFC"),
      area: (row.originalArea ?? row.area).normalize("NFC"),
      hours: row.hours ?? null,
      text: normalized(row.text),
    })),
  };
}

function assertSource(ref, f) {
  assert.equal(ref.attachmentId, f.context.attachmentId);
  assert.equal(ref.sha256, f.context.sha256);
  assert.equal(ref.extractorVersion, f.context.extractorVersion);
  assert.equal(ref.layoutVersion, f.context.layoutVersion);
  assert.equal(ref.method, "pdf-text");
  assert.ok(Number.isInteger(ref.page));
  assert.ok(ref.page >= 1 && ref.page <= f.pages.length);
  assert.equal(ref.bbox.length, 4);
  assert.ok(ref.bbox.every(Number.isFinite));
  const [x, y, width, height] = ref.bbox;
  assert.ok(x >= 0 && y >= 0 && width > 0 && height > 0);
  assert.ok(x + width <= 1 + 1e-8 && y + height <= 1 + 1e-8);
}

for (const curriculum of [2015, 2022]) {
  test(`synthetic ${curriculum}: manual golden grades and source geometry`, () => {
    const f = recordFixture(curriculum);
    const before = structuredClone(f);
    const result = parse(freeze(f));
    assert.deepEqual(f, before, "Parser changed its input");
    assert.equal(result.data.format, "TRACE-review-data-v2");
    assert.equal(result.identity, "matched");
    assert.equal(blocking(result), false);
    assert.deepEqual(gradeProjection(result, curriculum), sortSubjects(GOLDEN[curriculum].grades));
    const evidenceRows = [...result.data.grades, ...result.data.activities];
    for (const row of evidenceRows) {
      assert.ok(row.id, "Every grade and activity evidence row needs an id");
    }
    for (const row of allRows(result)) {
      assert.ok(row.sourceRef.length > 0);
      row.sourceRef.forEach((ref) => assertSource(ref, f));
    }
    const rowKeys = [
      ...evidenceRows.map((row) => row.id),
      ...result.data.attendance.map((row) => `attendance/${row.grade}`),
    ];
    assert.equal(new Set(rowKeys).size, allRows(result).length);
    const math = result.data.grades.find((row) => row.subject === "가상 수학");
    assert.equal(math.major, false);
    assert.equal(math.recommended, false);
    assert.equal(math.core, false);
    assert.equal(math.creditUnit, "credit");
    assert.ok(math.sourceRef.every((ref) => ref.page === 2));
    const mathItem = f.pages[1].items.find((i) => i.text === "가상 수학");
    assert.ok(
      math.sourceRef.some((ref) => {
        const [x, y, w, h] = ref.bbox;
        return (
          x <= mathItem.x &&
          y <= mathItem.y &&
          x + w + 1e-8 >= mathItem.x + mathItem.width &&
          y + h + 1e-8 >= mathItem.y + mathItem.height
        );
      }),
      "Math source must cover the actual math cell",
    );
    noCanaries(result);
  });

  test(`synthetic ${curriculum}: attendance keeps all twelve reasons and real zero`, () => {
    const result = parse(recordFixture(curriculum));
    assert.equal(result.data.attendance.length, 1);
    assert.deepEqual(pick(result.data.attendance[0], Object.keys(ATTENDANCE)), ATTENDANCE);
    assert.equal(result.data.attendance[0].note, "");
    noCanaries(result);
  });

  test(`synthetic ${curriculum}: creative, individual and behavior remain distinct`, () => {
    const result = parse(recordFixture(curriculum));
    const creative = result.data.activities.filter((row) => row.kind === "creative");
    assert.deepEqual(
      creative.map((row) => ({
        grade: row.grade,
        area: row.originalArea ?? row.area,
        hours: row.hours,
        text: row.text,
      })),
      GOLDEN[curriculum].creative,
    );
    const individual = result.data.activities.filter((row) => row.kind === "individual");
    const behavior = result.data.activities.filter((row) => row.kind === "behavior");
    assert.equal(individual.length, 1);
    assert.equal(behavior.length, 1);
    assert.equal(individual[0].grade, 1);
    assert.equal(behavior[0].grade, 1);
    assert.equal(individual[0].subject, "");
    assert.equal(behavior[0].area, "");
    assert.equal(normalized(individual[0].text), normalized(INDIVIDUAL_TEXT));
    assert.equal(normalized(behavior[0].text), normalized(BEHAVIOR_TEXT));
    noCanaries(result);
  });

  test(`synthetic ${curriculum}: page continuation, inner colon and unknown semester`, () => {
    const result = parse(recordFixture(curriculum));
    const subjects = result.data.activities.filter((row) => row.kind === "subject");
    assert.equal(subjects.length, 2);
    const math = subjects.find((row) => row.subject === "가상 수학");
    const science = subjects.find((row) => row.subject === GOLDEN[curriculum].secondSubject);
    assert.equal(normalized(math.text), normalized(MATH_TEXT));
    assert.equal(normalized(science.text), normalized(SCIENCE_TEXT));
    assert.equal(math.semester, 1);
    assert.equal(science.semester, null, "Missing semester is not inherited from another subject");
    assert.deepEqual([...new Set(math.sourceRef.map((ref) => ref.page))].sort(), [2, 3]);
    assert.deepEqual([...new Set(science.sourceRef.map((ref) => ref.page))], [3]);
    assert.equal(math.text.includes("가상 생태"), false);
  });

  for (const [name, mutation] of [
    ["drawing order", reverseDrawingOrder],
    ["glyph splitting", splitIntoCodePoints],
    ["split reversed stream", (f) => reverseDrawingOrder(splitIntoCodePoints(f))],
    ["NFD Hangul", decomposedHangul],
  ]) {
    test(`synthetic ${curriculum}: ${name} keeps numeric values and attribution`, () => {
      const baseline = parse(recordFixture(curriculum));
      const altered = parse(mutation(recordFixture(curriculum)));
      assert.equal(blocking(altered), false);
      assert.deepEqual(
        semanticProjection(altered, curriculum),
        semanticProjection(baseline, curriculum),
      );
      noCanaries(altered);
    });
  }

  test(`synthetic ${curriculum}: unknown main table header never shifts columns`, () => {
    const f = recordFixture(curriculum);
    replaceText(f, "석차등급", "알수없는열");
    const result = parse(f);
    assert.equal(blocking(result), true);
    assert.equal(
      result.data.grades.some((row) => row.subject === "가상 수학"),
      false,
    );
    assert.equal(
      result.data.grades.some((row) => row.subject === "가상 체육"),
      true,
      "Recognized independent table remains available for review",
    );
    noCanaries(result);
  });

  test(`synthetic ${curriculum}: missing credits header fails the whole main table`, () => {
    const f = recordFixture(curriculum);
    removeText(f, curriculum === 2022 ? "학점" : "학점수", (i) => near(i.y, 130 / 1400));
    const result = parse(f);
    assert.equal(blocking(result), true);
    assert.equal(
      result.data.grades.some((row) => row.subject === "가상 수학"),
      false,
    );
  });
}

test("parser is deterministic and does not use a wall-clock-derived source version", () => {
  assert.deepEqual(parse(recordFixture()), parse(recordFixture()));
});

test("NFD input keeps narrative source text rather than normalizing stored prose", () => {
  const result = parse(decomposedHangul(recordFixture()));
  const math = result.data.activities.find(
    (row) => row.kind === "subject" && row.subject.normalize("NFC") === "가상 수학",
  );
  assert.ok(math.text.includes("가설".normalize("NFD")));
});

test("source coords follow input geometry, not a fixed template rectangle", () => {
  const f = recordFixture();
  for (const i of f.pages[1].items) {
    if (near(i.y, 170 / 1400)) i.y += 7 / 1400;
  }
  const result = parse(f);
  const math = result.data.grades.find((row) => row.subject === "가상 수학");
  assert.ok(math.sourceRef.some((ref) => ref.page === 2 && near(ref.bbox[1], 177 / 1400)));
});

test("changing a numeric cell returns the new value or a warning, never stale success", () => {
  const f = recordFixture();
  replaceText(f, "90/70.0", "91/70.0");
  const result = parse(f);
  const math = result.data.grades.find((row) => row.subject === "가상 수학");
  assert.equal(math?.rawScore, 91, "A valid one-cell mutation must not reuse the old value");
});

test("five distribution lines remain one grade row rather than five subjects", () => {
  const f = recordFixture();
  const distribution = f.pages[1].items.find((i) => near(i.x, 585 / 1000) && near(i.y, 170 / 1400));
  f.pages[1].items = f.pages[1].items.filter((i) => i !== distribution);
  ["A(10.0)", "B(20.0)", "C(40.0)", "D(20.0)", "E(10.0)"].forEach((text, n) => {
    f.pages[1].items.push(item(text, 585, 170 + n * 8, 140, 7));
  });
  const result = parse(f);
  assert.equal(blocking(result), false);
  assert.deepEqual(gradeProjection(result, 2022), sortSubjects(GOLDEN[2022].grades));
});

test("an unanchored grade continuation cannot borrow next-page numbers", () => {
  const f = recordFixture();
  const carried = f.pages[1].items.filter((i) => near(i.y, 170 / 1400) && i.x >= 390 / 1000);
  f.pages[1].items = f.pages[1].items.filter((i) => !carried.includes(i));
  f.pages[2].items.push(...carried.map((i) => ({ ...i, y: 35 / 1400 })));
  const result = parse(f);
  assert.equal(blocking(result), true);
  const math = result.data.grades.find((row) => row.subject === "가상 수학");
  assert.equal(math?.rank === 2 && math?.rawScore === 90, false);
});

test("middle-dot and Roman numeral title variants preserve the allowed regions", () => {
  for (const dot of ["ㆍ", "‧", "･", "·", "․", "∙", ""]) {
    const f = recordFixture();
    replaceText(f, "학교생활기록부Ⅱ", "학교생활기록부II");
    replaceText(f, "1. 인적ㆍ학적사항", "1. 인적" + dot + "학적사항");
    replaceText(f, "<체육ㆍ예술/과학탐구실험>", "<체육" + dot + "예술/과학탐구실험>");
    const result = parse(f);
    assert.equal(blocking(result), false);
    assert.deepEqual(gradeProjection(result, 2022), sortSubjects(GOLDEN[2022].grades));
    noCanaries(result);
  }
});

test("explicit 2015 unit label is preserved without credit conversion", () => {
  const f = recordFixture(2015);
  replaceText(f, "학점수", "단위수");
  replaceText(f, "이수학점 합계 6", "이수단위 합계 6");
  replaceText(f, "이수학점 합계 3", "이수단위 합계 3");
  replaceText(f, "이수학점 합계 2", "이수단위 합계 2");
  const result = parse(f);
  const math = result.data.grades.find((row) => row.subject === "가상 수학");
  assert.equal(math.credits, 4);
  assert.equal(math.creditUnit, "unit");
});

test("2022 returned row uses corroborating std-dev and remark, with warning", () => {
  const f = recordFixture();
  replaceText(f, "90/70.0", "90/70.0(10.5)");
  replaceText(
    f,
    "2",
    "7",
    (i, p) => p.page === 2 && near(i.x, 735 / 1000) && near(i.y, 170 / 1400),
  );
  f.pages[1].items.push(item("복학", 875, 170, 90));
  const result = parse(f);
  const math = result.data.grades.find((row) => row.subject === "가상 수학");
  assert.equal(math.scale, "rank9");
  assert.equal(math.rank, 7);
  assert.equal(math.stdDev, 10.5);
  assert.ok(result.issues.some((issue) => issue.severity === "warning"));
});

test("rank 7 without returned-row clues never silently becomes rank9", () => {
  const f = recordFixture();
  replaceText(
    f,
    "2",
    "7",
    (i, p) => p.page === 2 && near(i.x, 735 / 1000) && near(i.y, 170 / 1400),
  );
  const result = parse(f);
  assert.equal(blocking(result), true);
  assert.equal(
    result.data.grades.some((row) => row.subject === "가상 수학" && row.scale === "rank9"),
    false,
  );
});

test("not-calculated rank is null with explicit state, not zero or a missing cell", () => {
  const f = recordFixture();
  replaceText(
    f,
    "2",
    "･",
    (i, p) => p.page === 2 && near(i.x, 735 / 1000) && near(i.y, 170 / 1400),
  );
  f.pages[1].items.push(item("공동교육과정", 875, 170, 90));
  const result = parse(f);
  const math = result.data.grades.find((row) => row.subject === "가상 수학");
  assert.equal(math.rank, null);
  assert.equal(math.valueStates.rank, "not-calculated");
});

test("uncompleted credit mark is never fabricated as zero credits", () => {
  const f = recordFixture();
  for (const i of f.pages[1].items) {
    if (near(i.y, 170 / 1400) && i.x >= 325 / 1000) i.text = "･";
  }
  f.pages[1].items.push(item("미이수", 875, 170, 90));
  const result = parse(f);
  const math = result.data.grades.find((row) => row.subject === "가상 수학");
  assert.notEqual(math?.credits, 0);
  if (math) assert.equal(math.credits, null);
  assert.ok(result.lossCodes.length > 0 || result.issues.length > 0);
});

test("blank attendance cells remain missing instead of becoming zero", () => {
  const f = recordFixture();
  removeText(f, "2", (i, p) => p.page === 1 && near(i.x, 170 / 1000) && near(i.y, 350 / 1400));
  const result = parse(f);
  const attendance = result.data.attendance[0];
  if (attendance) {
    assert.equal(attendance.illness, null);
    assert.equal(attendance.byReason.absence.illness, null);
  }
  assert.ok(result.issues.length > 0);
});

test("ambiguous subject on the next page is not appended to the previous subject", () => {
  const f = recordFixture();
  replaceText(f, "추가 실험에서 변인을 통제함.", "가상 미등록과목: 다른 탐구를 수행함.");
  const result = parse(f);
  assert.equal(blocking(result), true);
  const math = result.data.activities.find((row) => row.subject === "가상 수학");
  assert.equal(math?.text.includes("다른 탐구"), false);
});

test("unknown narrative semester is not inferred from grade rows", () => {
  const f = recordFixture();
  replaceText(
    f,
    "(1학기) 가상 수학: 가설을 설정하고 자료를 비교함.",
    "가상 수학: 가설을 설정하고 자료를 비교함.",
  );
  const result = parse(f);
  const math = result.data.activities.find(
    (row) => row.kind === "subject" && row.subject === "가상 수학",
  );
  assert.equal(math.semester, null);
});

test("second identity section rejects a multi-student document without leaking identity", () => {
  const f = recordFixture();
  f.pages[2].items.push(item("1. 인적ㆍ학적사항", 30, 800, 500));
  f.pages[2].items.push(item("성명", 30, 840, 80));
  f.pages[2].items.push(item("다른합성학생", 150, 840, 180));
  const result = parse(f);
  assert.equal(blocking(result), true);
  assert.equal(allRows(result).length, 0);
  noCanaries(result);
  assert.equal(ownText(result).includes("다른합성학생"), false);
});

test("identity mismatch and missing identity both block application", () => {
  for (const change of [
    (f) => {
      f.context.expectedIdentity.name = "다른합성학생";
      return f;
    },
    (f) => removeText(f, "합성학생가"),
    (f) => {
      f.context.expectedIdentity.numberInClass = 2;
      return f;
    },
  ]) {
    const result = parse(change(recordFixture()));
    assert.notEqual(result.identity, "matched");
    assert.equal(blocking(result), true);
    noCanaries(result);
  }
});

test("PUA and replacement glyph corruption is not accepted as normal narrative", () => {
  for (const corrupted of ["\ue000".repeat(100), "\ufffd".repeat(100)]) {
    const f = recordFixture();
    replaceText(f, "(1학기) 가상 수학: 가설을 설정하고 자료를 비교함.", corrupted);
    const result = parse(f);
    assert.equal(blocking(result), true);
    assert.equal(allRows(result).length, 0);
    assert.equal(ownText(result).includes(corrupted), false);
  }
});

test("image-only and mixed image pages cannot masquerade as absent records", () => {
  const whole = recordFixture();
  for (const p of whole.pages) {
    p.items = [];
    p.hasImages = true;
  }
  const empty = parse(whole);
  assert.equal(blocking(empty), true);
  assert.equal(allRows(empty).length, 0);

  const mixed = recordFixture();
  mixed.pages[1].items = [];
  mixed.pages[1].hasImages = true;
  const partial = parse(mixed);
  assert.equal(blocking(partial), true);
  assert.equal(partial.data.grades.length, 0);
});

test("nonfinite or out-of-page text geometry cannot produce a valid source bbox", () => {
  for (const [key, value] of [
    ["x", NaN],
    ["y", -0.01],
    ["width", Infinity],
    ["height", 2],
  ]) {
    const f = recordFixture();
    f.pages[1].items.find((i) => i.text === "가상 수학")[key] = value;
    let result;
    try {
      result = parse(f);
    } catch (error) {
      noCanaries(error);
      continue;
    }
    assert.equal(blocking(result), true);
    assert.equal(
      result.data.grades.some((row) => row.subject === "가상 수학"),
      false,
    );
    noCanaries(result);
  }
});

test("failure results and caught error objects never echo forbidden sections", () => {
  const f = recordFixture();
  replaceText(f, "원점수/과목평균", "미지머리행" + CANARIES.identifier, (i, p) => p.page === 2);
  try {
    const result = parse(f);
    assert.equal(blocking(result), true);
    noCanaries(result);
  } catch (error) {
    noCanaries(error);
    throw error;
  }
});

test("diagnostics emits only the fixed code/count contract, never source or metadata", () => {
  const f = recordFixture();
  f.pages[0].filename = "TEST_ONLY_FILENAME_CANARY.pdf";
  f.pages[0].metadata = { Title: "TEST_ONLY_TITLE_CANARY", Author: "TEST_ONLY_AUTHOR_CANARY" };
  const result = parse(f);
  const diagnostic = buildDiagnostics(f.pages, result);
  assert.deepEqual(
    Object.keys(diagnostic).sort(),
    [
      "format",
      "pageCount",
      "textItemCount",
      "gradeRows",
      "attendanceRows",
      "activityRows",
      "issueCounts",
      "lossCodes",
    ].sort(),
  );
  assert.equal(diagnostic.format, "TRACE-extraction-diagnostics-v1");
  assert.equal(diagnostic.pageCount, 3);
  // Three fixture-only page watermarks were removed; the document still has 166 text runs.
  assert.equal(diagnostic.textItemCount, 166);
  assert.equal(diagnostic.gradeRows, 4);
  assert.equal(diagnostic.attendanceRows, 1);
  assert.equal(diagnostic.activityRows, 7);
  for (const issue of diagnostic.issueCounts) {
    assert.deepEqual(Object.keys(issue).sort(), ["code", "severity", "count"].sort());
    assert.ok(Number.isInteger(issue.count) && issue.count > 0);
  }
  noCanaries(diagnostic);
  const output = ownText(diagnostic);
  for (const forbidden of [
    f.context.studentId,
    f.context.attachmentId,
    f.context.sha256,
    "TEST_ONLY_FILENAME_CANARY",
    "TEST_ONLY_TITLE_CANARY",
    "TEST_ONLY_AUTHOR_CANARY",
    "가상 수학",
    "가설을 설정",
    "fontId",
    "bbox",
    "rawValues",
    "sourceRef",
  ])
    assert.equal(output.includes(forbidden), false, forbidden);
});

test("diagnostics drops injected issue/loss codes and aggregates known code+severity", () => {
  const f = recordFixture();
  const issue = (code, severity) => ({
    code,
    severity,
    path: CANARIES.address,
    sources: [{ sha256: f.context.sha256, raw: CANARIES.violence }],
    message: CANARIES.teacher,
  });
  const diagnostic = buildDiagnostics(f.pages, {
    data: { grades: [], attendance: [], activities: [] },
    identity: "matched",
    issues: [
      issue("TABLE_UNRECOGNIZED", "blocking"),
      issue("TABLE_UNRECOGNIZED", "blocking"),
      issue("TABLE_UNRECOGNIZED", "warning"),
      issue(CANARIES.identifier, "blocking"),
      issue("TABLE_UNRECOGNIZED", CANARIES.illness),
    ],
    lossCodes: ["EXCLUDED_SECTION", CANARIES.reading, "EXCLUDED_SECTION"],
  });
  assert.deepEqual(
    [...diagnostic.issueCounts].sort((a, b) => a.severity.localeCompare(b.severity)),
    [
      { code: "TABLE_UNRECOGNIZED", severity: "blocking", count: 2 },
      { code: "TABLE_UNRECOGNIZED", severity: "warning", count: 1 },
    ],
  );
  assert.deepEqual(diagnostic.lossCodes, ["EXCLUDED_SECTION"]);
  noCanaries(diagnostic);
  assert.equal(ownText(diagnostic).includes(f.context.sha256), false);
});

test("diagnostics and parsing do not log, fetch, or write browser storage", (t) => {
  const calls = [];
  for (const method of ["log", "warn", "error", "info", "debug"]) {
    t.mock.method(console, method, () => {
      calls.push("console." + method);
    });
  }
  t.mock.method(globalThis, "fetch", () => {
    calls.push("fetch");
    throw new Error("Pure extraction must not fetch");
  });
  const originals = new Map();
  for (const key of ["localStorage", "sessionStorage", "indexedDB", "caches"]) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      get() {
        calls.push(key);
        throw new Error("Pure extraction must not access storage");
      },
    });
  }
  try {
    const f = recordFixture();
    const result = parse(f);
    buildDiagnostics(f.pages, result);
    assert.deepEqual(calls, []);
  } finally {
    for (const [key, original] of originals) {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    }
  }
});
