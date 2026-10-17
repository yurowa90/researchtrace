// TEST ONLY: exact registered column spans, independent literal credit totals.
import test from "node:test";
import assert from "node:assert/strict";
import { parseRecord } from "../lib/trace/record-extract/parse.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";

const mainXs = [0.04, 0.1, 0.19, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
const simpleXs = [0.04, 0.1, 0.24, 0.52, 0.64, 0.84, 0.96];
const registered = [
  [0, 3],
  [3, 4],
  [4, 8],
  [8, 9],
  [9, 10],
];
const perColumn = (xs) => [[0, 3], ...xs.slice(3, -1).map((_, i) => [i + 3, i + 4])];
const near = (a, b) => Math.abs(a - b) < 1e-8;
const blocked = (r) => r.issues.some((issue) => issue.severity === "blocking");
const withoutIds = (rows) =>
  rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "id")));
const values = (r) =>
  r.data.grades.map((g) => [g.subject, g.credits, g.rank, g.rawScore, g.subjectMean]);
const expected = [
  ["가상 수학", 4, 2, 90, 70],
  ["가상 과학", 3, 3, 82, 74],
  ["가상 체육", 2, null, null, null],
  ["가상 교양", 1, null, null, null],
];
function run(f) {
  const before = JSON.stringify(f),
    r = parseRecord(f.pages, f.context);
  assert.equal(JSON.stringify(f), before);
  return r;
}
function rectangle(p, x0, y0, x1, y1) {
  p.structure.rules.push(
    { x0, y0, x1, y1: y0 },
    { x0: x1, y0, x1, y1 },
    { x0: x1, y0: y1, x1: x0, y1 },
    { x0, y0: y1, x1: x0, y1: y0 },
  );
}
function row(p, text, xs, top, bottom) {
  text.forEach((value, index) => {
    rectangle(p, xs[index], top, xs[index + 1], bottom);
    if (!value) return;
    const lines = value.split("\n");
    lines.forEach((line, n) =>
      ruledText(
        p,
        line,
        xs[index] + 0.006,
        (top + bottom - lines.length * 0.014) / 2 + n * 0.014,
        Math.min(xs[index + 1] - xs[index] - 0.012, Math.max(0.009, [...line].length * 0.006)),
        0.011,
      ),
    );
  });
}
function addSummary(p, xs, top, spans = registered, total = "7") {
  for (const [start, end] of spans) rectangle(p, xs[start], top, xs[end], top + 0.02);
  ruledText(p, "이수학점합계", xs[0] + 0.006, top + 0.0045, 0.15, 0.011);
  if (total !== "") ruledText(p, total, xs[3] + 0.006, top + 0.0045, 0.025, 0.011);
}
function fixture({
  continued = false,
  spans = registered,
  total = "7",
  reversed = false,
  summaryXs = mainXs,
} = {}) {
  const f = ruledRecordFixture(),
    second = f.pages[1];
  let target = second,
    top = 0.27;
  if (continued) {
    const header = second.items.filter((item) => item.y >= 0.105 && item.y + item.height <= 0.16);
    const science = second.items.filter(
      (item) =>
        item.y >= 0.215 &&
        item.y + item.height <= 0.27 &&
        item.x >= mainXs[1] &&
        item.x + item.width <= mainXs.at(-1),
    );
    target = {
      ...structuredClone(second),
      page: 3,
      items: second.items.filter((item) => item.y >= 0.295).map((item) => ({ ...item })),
      structure: {
        ...structuredClone(second.structure),
        rules: second.structure.rules
          .filter((rule) => Math.min(rule.y0, rule.y1) >= 0.295)
          .map((rule) => ({ ...rule })),
      },
    };
    second.items = second.items.filter((item) => item.y < 0.215 || item.y >= 0.92);
    second.structure.rules = second.structure.rules.filter(
      (rule) => Math.max(rule.y0, rule.y1) <= 0.215 + 1e-8 || Math.min(rule.y0, rule.y1) >= 0.92,
    );
    const semester = second.items.find(
      (item) =>
        item.text === "1" &&
        item.x >= mainXs[0] &&
        item.x + item.width <= mainXs[1] &&
        item.y > 0.16,
    );
    assert.ok(semester);
    semester.y = 0.1805;
    rectangle(second, mainXs[0], 0.16, mainXs[1], 0.215);
    for (let i = 0; i < mainXs.length - 1; i++) {
      rectangle(target, mainXs[i], 0.08, mainXs[i + 1], 0.135);
      rectangle(target, mainXs[i], 0.135, mainXs[i + 1], 0.19);
    }
    target.items.push(...header.map((item) => ({ ...item, y: item.y - 0.025 })));
    target.items.push(...science.map((item) => ({ ...item, y: item.y - 0.08 })));
    ruledText(target, "1", mainXs[0] + 0.006, 0.1555, 0.009, 0.011);
    top = 0.19;
    f.pages.splice(2, 0, target);
    f.pages.forEach((p, i) => {
      p.page = i + 1;
      for (const item of p.items)
        if (near(item.x, 0.5) && near(item.y, 0.933)) item.text = `${p.page} / 4`;
    });
  }
  addSummary(target, summaryXs, top, spans, total);
  if (reversed) for (const page of f.pages) page.items.reverse();
  return f;
}
const baseline = run(ruledRecordFixture());
assert.equal(blocked(baseline), false);
const references = {
  single: run(fixture({ spans: perColumn(mainXs) })),
  continued: run(fixture({ continued: true, spans: perColumn(mainXs) })),
};
function assertValid(f, continued) {
  const result = run(f),
    reference = continued ? references.continued : references.single;
  assert.equal(blocked(result), false);
  assert.deepEqual(values(result), expected);
  assert.deepEqual(
    result.data.grades.map((g) => [g.grade, g.semester, g.achievement]),
    [
      [1, 1, "A"],
      [1, 1, "B"],
      [1, 1, "B"],
      [1, 1, "P"],
    ],
  );
  assert.deepEqual(
    result.data.grades.map((g) => g.sourcePage),
    continued ? ["2", "3", "3", "3"] : ["2", "2", "2", "2"],
  );
  assert.deepEqual(result.data.grades, reference.data.grades);
  assert.deepEqual(result.data.attendance, reference.data.attendance);
  assert.deepEqual(result.data.activities, reference.data.activities);
  assert.equal(result.data.grades.length, 4);
  assert.equal(result.data.activities.length, 7);
}
for (const continued of [false, true]) {
  test(`P8 merged-summary ${continued ? "continued" : "single"} per-column control remains valid`, () => {
    assertValid(fixture({ continued, spans: perColumn(mainXs) }), continued);
  });
  for (const reversed of [false, true])
    test(`P8 merged-summary verifies literal four plus three with exact spans (${continued ? "continued" : "single"}, ${reversed ? "reversed" : "forward"})`, () => {
      assertValid(fixture({ continued, reversed }), continued);
    });
}
function assertRejected(
  f,
  {
    continued = false,
    documentFailure = false,
    names = ["가상 수학", "가상 과학"],
    reference = continued ? references.continued : baseline,
  } = {},
) {
  const result = run(f);
  assert.equal(blocked(result), true);
  for (const name of names)
    assert.equal(
      result.data.grades.some((g) => g.subject === name),
      false,
    );
  if (!documentFailure || result.data.grades.length)
    assert.deepEqual(
      withoutIds(result.data.grades),
      withoutIds(reference.data.grades.filter((g) => !names.includes(g.subject))),
    );
}
for (const [label, spans] of [
  [
    "four-seven plus seven-eight",
    [
      [0, 3],
      [3, 4],
      [4, 7],
      [7, 8],
      [8, 9],
      [9, 10],
    ],
  ],
  [
    "four-nine",
    [
      [0, 3],
      [3, 4],
      [4, 9],
      [9, 10],
    ],
  ],
  [
    "four-ten",
    [
      [0, 3],
      [3, 4],
      [4, 10],
    ],
  ],
  [
    "four-five plus five-eight",
    [
      [0, 3],
      [3, 4],
      [4, 5],
      [5, 8],
      [8, 9],
      [9, 10],
    ],
  ],
])
  test(`P8 merged-summary rejects unregistered blank span ${label}`, () =>
    assertRejected(fixture({ spans })));

function removeBottom(p, top) {
  const removed = p.structure.rules.filter(
    (rule) =>
      near(rule.y0, top + 0.02) &&
      near(rule.y1, top + 0.02) &&
      near(Math.min(rule.x0, rule.x1), mainXs[4]) &&
      near(Math.max(rule.x0, rule.x1), mainXs[8]),
  );
  assert.ok(removed.length);
  p.structure.rules = p.structure.rules.filter((rule) => !removed.includes(rule));
}
for (const [label, mutate] of [
  ["missing real merged-cell bottom edge", (p) => removeBottom(p, 0.27)],
  [
    "partial bottom gap",
    (p) => {
      removeBottom(p, 0.27);
      p.structure.rules.push(
        { x0: mainXs[4], y0: 0.29, x1: mainXs[5], y1: 0.29 },
        { x0: mainXs[6], y0: 0.29, x1: mainXs[8], y1: 0.29 },
      );
    },
  ],
  [
    "mismatching merged-cell height",
    (p) => {
      removeBottom(p, 0.27);
      p.structure.rules.push(
        { x0: mainXs[4], y0: 0.292, x1: mainXs[8], y1: 0.292 },
        { x0: mainXs[4], y0: 0.29, x1: mainXs[4], y1: 0.292 },
        { x0: mainXs[8], y0: 0.29, x1: mainXs[8], y1: 0.292 },
      );
    },
  ],
  [
    "extra internal division",
    (p) => p.structure.rules.push({ x0: mainXs[6], y0: 0.27, x1: mainXs[6], y1: 0.29 }),
  ],
  [
    "extra nested closed cell",
    (p) => rectangle(p, mainXs[5] + 0.01, 0.275, mainXs[6] - 0.01, 0.285),
  ],
])
  test(`P8 merged-summary rejects ${label}`, () => {
    const f = fixture();
    mutate(f.pages[1]);
    assertRejected(f);
  });
test("P8 merged-summary rejects a moved boundary even when summary cells still tile", () => {
  const shifted = [...mainXs];
  shifted[8] += 0.002;
  assertRejected(fixture({ summaryXs: shifted }));
});
for (const token of ["0", "-", " "])
  test(`P8 merged-summary blank cell cannot contain ${JSON.stringify(token)}`, () => {
    const f = fixture();
    ruledText(f.pages[1], token, (mainXs[4] + mainXs[8]) / 2, 0.2745, 0.02, 0.011);
    assertRejected(f);
  });
for (const evidence of ["hidden text", "image", "fill", "hazard"])
  test(`P8 merged-summary keeps its item-free merged blank protected from ${evidence}`, () => {
    const f = fixture(),
      p = f.pages[1],
      bbox = [(mainXs[4] + mainXs[8]) / 2, 0.2745, 0.02, 0.011];
    if (evidence === "hidden text")
      p.structure.textPaints.push({ bbox, order: 99, visible: false });
    else if (evidence === "fill") p.structure.paints.push({ bbox, order: 99 });
    else if (evidence === "hazard") p.structure.hazards.push({ bbox, reason: "unknown" });
    else {
      p.hasImages = true;
      p.structure.images.push({
        page: 2,
        kind: "image",
        x: bbox[0],
        y: bbox[1],
        width: bbox[2],
        height: bbox[3],
      });
    }
    assertRejected(f, { documentFailure: true });
  });
for (const total of ["6", ""])
  test(`P8 merged-summary still rejects incorrect total ${JSON.stringify(total)}`, () =>
    assertRejected(fixture({ total })));
for (const [label, options, mutate] of [
  ["wrong total six", { total: "6" }],
  [
    "unregistered merged span",
    {
      spans: [
        [0, 3],
        [3, 4],
        [4, 9],
        [9, 10],
      ],
    },
  ],
  [
    "residual whitespace",
    {},
    (p) => ruledText(p, " ", (mainXs[4] + mainXs[8]) / 2, 0.1945, 0.02, 0.011),
  ],
])
  test(`P8 merged-summary continued ${label} rolls back both pages and preserves optional groups`, () => {
    const f = fixture({ ...options, continued: true });
    if (mutate) mutate(f.pages[2]);
    assertRejected(f, { continued: true });
  });

for (const [kind, top, total, subject] of [
  ["sports", 0.4, "2", "가상 체육"],
  ["liberal", 0.53, "1", "가상 교양"],
])
  test(`P8 merged-summary main-only registration cannot merge ${kind} remainder columns`, () => {
    const control = ruledRecordFixture();
    addSummary(control.pages[1], simpleXs, top, perColumn(simpleXs), total);
    const reference = run(control);
    assert.equal(blocked(reference), false);
    assert.deepEqual(values(reference), expected);
    const f = ruledRecordFixture();
    addSummary(
      f.pages[1],
      simpleXs,
      top,
      [
        [0, 3],
        [3, 4],
        [4, 6],
      ],
      total,
    );
    assertRejected(f, { names: [subject], reference });
  });
function legacy2015() {
  const f = ruledRecordFixture(),
    p = f.pages[1],
    columns = [0.04, 0.1, 0.19, 0.4, 0.46, 0.65, 0.8, 0.9, 0.96];
  f.context.curriculum = 2015;
  p.items = p.items.filter((item) => item.y < 0.105 || item.y >= 0.295);
  p.structure.rules = p.structure.rules.filter((rule) => Math.min(rule.y0, rule.y1) >= 0.295);
  row(
    p,
    [
      "학기",
      "교과",
      "과목",
      "단위수",
      "원점수/과목평균(표준편차)",
      "성취도(수강자수)",
      "석차등급",
      "비고",
    ],
    columns,
    0.105,
    0.16,
  );
  row(p, ["1", "수학", "가상 수학", "4", "90/70.0(10.0)", "A(100)", "2", ""], columns, 0.16, 0.215);
  row(p, ["1", "과학", "가상 과학", "3", "82/74.0(11.0)", "B(80)", "3", ""], columns, 0.215, 0.27);
  for (const item of p.items) {
    if (item.text === "<교양>") item.text = "<체육ㆍ예술>";
    if (item.text === "교양" && item.y > 0.485 && item.y < 0.53) item.text = "예술";
    if (item.text === "가상 교양") item.text = "가상 예술";
    if (item.text === "P" && item.y > 0.485 && item.y < 0.53) item.text = "A";
  }
  return { f, columns };
}
test("P8 merged-summary main registration cannot propagate into a valid 2015 rank-nine table", () => {
  const { f, columns } = legacy2015(),
    reference = run(f);
  assert.equal(blocked(reference), false);
  assert.deepEqual(values(reference), [
    expected[0],
    expected[1],
    expected[2],
    ["가상 예술", 1, null, null, null],
  ]);
  assert.deepEqual(
    reference.data.grades
      .slice(0, 2)
      .map((g) => [g.scale, g.stdDev, g.enrollmentCount, g.creditUnit]),
    [
      ["rank9", 10, 100, "unit"],
      ["rank9", 11, 80, "unit"],
    ],
  );
  addSummary(
    f.pages[1],
    columns,
    0.27,
    [
      [0, 3],
      [3, 4],
      [4, 8],
    ],
    "7",
  );
  assertRejected(f, { reference });
});

for (const continued of [false, true])
  test(`P8 merged-summary rejects fill crossing numeric and blank cells before visible credit (${continued ? "continued" : "single"})`, () => {
    const f = fixture({ continued }),
      p = f.pages[continued ? 2 : 1],
      top = continued ? 0.19 : 0.27;
    p.structure.paints.push({ bbox: [mainXs[3], top, mainXs[8] - mainXs[3], 0.02], order: 98 });
    p.structure.textPaints.push({
      bbox: [mainXs[3] + 0.006, top + 0.0045, 0.025, 0.011],
      order: 99,
      visible: true,
    });
    assertRejected(f, { continued, documentFailure: true });
  });
