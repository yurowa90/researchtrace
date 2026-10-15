// TEST ONLY: independent credit/achievement anchors, with literal synthetic values.
import test from "node:test";
import assert from "node:assert/strict";
import { parseRecord } from "../lib/trace/record-extract/parse.ts";
import {
  closedCells,
  logicalCourseRows,
  ruledText as selectedText,
} from "../lib/trace/record-extract/ruled-layout.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";

const xs = [0.04, 0.1, 0.19, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
const near = (a, b) => Math.abs(a - b) < 1e-8;
const blocked = (r) => r.issues.some((issue) => issue.severity === "blocking");
const withoutIds = (rows) =>
  rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "id")));
const expected = [
  [1, 1, "가상 수학", 4, 2, 90, 70],
  [1, 1, "가상 과학", 3, 3, 82, 74],
  [1, 1, "가상 체육", 2, null, null, null],
  [1, 1, "가상 교양", 1, null, null, null],
];
function runUnchanged(f) {
  const before = JSON.stringify(f),
    result = parseRecord(f.pages, f.context);
  assert.equal(JSON.stringify(f), before);
  return result;
}
const baseline = runUnchanged(ruledRecordFixture());
assert.equal(blocked(baseline), false);

function wrap(page, text, column, top, parts) {
  const old = page.items.find(
    (item) =>
      item.text === text &&
      item.x >= xs[column] &&
      item.x < xs[column + 1] &&
      item.y > top &&
      item.y < top + 0.055,
  );
  assert.ok(old);
  page.items = page.items.filter((item) => item !== old);
  parts.forEach((part, index) =>
    ruledText(page, part, xs[column] + 0.006, top + 0.0135 + index * 0.014, 0.024, 0.011),
  );
}
function fixture({
  both = true,
  groups = false,
  reversed = false,
  internalRule = false,
  wrapFirst = true,
} = {}) {
  const f = ruledRecordFixture(),
    page = f.pages[1];
  if (!internalRule)
    page.structure.rules = page.structure.rules.filter(
      (rule) =>
        !(
          near(rule.y0, 0.215) &&
          near(rule.y1, 0.215) &&
          Math.min(rule.x0, rule.x1) >= 0.1 &&
          Math.max(rule.x0, rule.x1) <= 0.96
        ),
    );
  if (wrapFirst) wrap(page, "가상 수학", 2, 0.16, ["가상", "수학"]);
  if (both) wrap(page, "가상 과학", 2, 0.215, ["가상", "과학"]);
  if (groups) {
    wrap(page, "수학", 1, 0.16, ["수", "학"]);
    wrap(page, "과학", 1, 0.215, ["과", "학"]);
  }
  if (reversed) for (const p of f.pages) p.items.reverse();
  return f;
}
function ownersFor(f, { top = 0.16, bottom = 0.27, columns = xs } = {}) {
  const p = f.pages[1],
    cells = closedCells(p.page, p.structure.rules, p.items);
  assert.ok(cells);
  return columns.slice(0, -1).map((left, index) => {
    const matches = cells.filter(
      (cell) =>
        near(cell.x0, left) &&
        near(cell.x1, columns[index + 1]) &&
        (index === 0
          ? cell.y0 <= top + 1e-8 && cell.y1 >= bottom - 1e-8
          : near(cell.y0, top) && near(cell.y1, bottom)),
    );
    assert.equal(matches.length, 1);
    return matches[0];
  });
}
function assertValid(f, groups = false, unchangedFrom = 2) {
  const result = runUnchanged(f);
  assert.equal(blocked(result), false);
  assert.deepEqual(
    result.data.grades.map((grade) => [
      grade.grade,
      grade.semester,
      grade.subject,
      grade.credits,
      grade.rank,
      grade.rawScore,
      grade.subjectMean,
    ]),
    expected,
  );
  assert.deepEqual(
    result.data.grades.slice(0, 2).map((grade) => grade.achievementDistribution),
    [
      { A: 20, B: 30, C: 30, D: 15, E: 5 },
      { A: 10, B: 20, C: 30, D: 20, E: 20 },
    ],
  );
  assert.deepEqual(
    result.data.grades.slice(0, 2).map((grade) => grade.subjectGroup),
    groups ? ["수 학", "과 학"] : ["수학", "과학"],
  );
  assert.deepEqual(
    result.data.grades.slice(unchangedFrom),
    baseline.data.grades.slice(unchangedFrom),
  );
  assert.equal(result.data.activities.filter((activity) => activity.kind === "subject").length, 2);
}
for (const [label, options] of [
  ["only first subject wraps", { both: false }],
  ["both subjects wrap", {}],
  ["subjects and groups wrap", { groups: true }],
  ["reversed source items", { reversed: true }],
  ["one anchor in each visible physical row", { internalRule: true }],
])
  test(`P8 wrapped subject restores literal course values: ${label}`, () =>
    assertValid(fixture(options), options.groups));

function assertSelectionCoverage(owners, rows) {
  assert.ok(rows);
  for (const row of rows)
    row.forEach((selection, column) => {
      assert.equal(selection.owner, owners[column]);
      for (const item of selection.items) assert.ok(owners[column].items.includes(item));
    });
  // The explicit semester span is shared. Every other column item belongs to
  // exactly one row, and the complete original item set must remain represented.
  for (let column = 1; column < owners.length; column++) {
    const items = rows.flatMap((row) => row[column].items);
    assert.equal(items.length, owners[column].items.length);
    assert.equal(new Set(items).size, items.length);
    for (const item of owners[column].items)
      assert.equal(items.filter((value) => value === item).length, 1);
  }
  assert.deepEqual(
    new Set(rows.flatMap((row) => row.flatMap((selection) => selection.items))),
    new Set(owners.flatMap((owner) => owner.items)),
  );
}
test("P8 wrapped subject helper retains exact owner objects, all items and raw line breaks", () => {
  const owners = ownersFor(fixture({ groups: true })),
    before = JSON.stringify(owners),
    anchors = Object.freeze([3, 5]);
  const rows = logicalCourseRows(Object.freeze(owners), 6, anchors);
  assertSelectionCoverage(owners, rows);
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((row) => selectedText(row[2].owner.page, row[2].items)),
    ["가상\n수학", "가상\n과학"],
  );
  assert.deepEqual(
    rows.map((row) => selectedText(row[1].owner.page, row[1].items)),
    ["수\n학", "과\n학"],
  );
  assert.deepEqual(
    rows.map((row) => selectedText(row[3].owner.page, row[3].items)),
    ["4", "3"],
  );
  assert.equal(JSON.stringify(owners), before);
});
test("P8 wrapped subject helper accepts N one with a verified semester span", () => {
  const owners = ownersFor(fixture({ internalRule: true }), { bottom: 0.215 });
  const rows = logicalCourseRows(owners, 6, Object.freeze([3, 5]));
  assertSelectionCoverage(owners, rows);
  assert.equal(rows.length, 1);
  assert.equal(selectedText(rows[0][2].owner.page, rows[0][2].items), "가상\n수학");
  assert.equal(selectedText(rows[0][3].owner.page, rows[0][3].items), "4");
});
test("P8 wrapped subject helper preserves the existing two-argument single-line API", () => {
  const owners = ownersFor(fixture({ wrapFirst: false, both: false }));
  const rows = logicalCourseRows(owners, 6);
  assertSelectionCoverage(owners, rows);
  assert.deepEqual(
    rows.map((row) => selectedText(row[3].owner.page, row[3].items)),
    ["4", "3"],
  );
});
test("P8 wrapped subject simple-schema N one uses credit and achievement columns three and four", () => {
  const f = ruledRecordFixture(),
    p = f.pages[1],
    simple = [0.04, 0.1, 0.24, 0.52, 0.64, 0.84, 0.96];
  p.items = p.items.filter(
    (item) => !(item.text === "가상 체육" && item.y > 0.355 && item.y < 0.4),
  );
  ruledText(p, "가상", 0.246, 0.3635, 0.024, 0.011);
  ruledText(p, "체육", 0.246, 0.3775, 0.024, 0.011);
  const owners = ownersFor(f, { top: 0.355, bottom: 0.4, columns: simple });
  const rows = logicalCourseRows(owners, -1, Object.freeze([3, 4]));
  assertSelectionCoverage(owners, rows);
  assert.equal(rows.length, 1);
  assert.equal(selectedText(rows[0][2].owner.page, rows[0][2].items), "가상\n체육");
  assert.equal(selectedText(rows[0][4].owner.page, rows[0][4].items), "B");
  assertValid(f, false, 3);
});

function assertRejected(f) {
  const result = runUnchanged(f);
  assert.equal(blocked(result), true);
  for (const subject of ["가상 수학", "가상 과학"])
    assert.equal(
      result.data.grades.some((grade) => grade.subject === subject),
      false,
    );
  assert.deepEqual(withoutIds(result.data.grades), withoutIds(baseline.data.grades.slice(2)));
}
for (const [label, mutate, options = {}] of [
  [
    "missing second credits",
    (p) => {
      p.items = p.items.filter(
        (item) =>
          !(item.text === "3" && item.x >= 0.4 && item.x < 0.46 && item.y > 0.215 && item.y < 0.27),
      );
    },
  ],
  ["unequal independent anchor counts", (p) => ruledText(p, "C", 0.62, 0.207, 0.009, 0.011)],
  [
    "duplicate overlapping credit anchor",
    (p) => {
      const item = p.items.find(
        (item) => item.text === "4" && item.x >= 0.4 && item.x < 0.46 && item.y < 0.215,
      );
      p.items.push({ ...item });
    },
  ],
  [
    "misaligned anchor baseline",
    (p) => {
      p.items.find(
        (item) => item.text === "4" && item.x >= 0.4 && item.x < 0.46 && item.y < 0.215,
      ).y += 0.006;
    },
  ],
  [
    "misaligned non-anchor scalar",
    (p) => {
      p.items.find((item) => item.text === "90/70.0").y += 0.006;
    },
  ],
  [
    "shifted subject block center",
    (p) => {
      for (const item of p.items.filter((item) => near(item.x, 0.196) && item.y < 0.215))
        item.y += 0.004;
    },
  ],
  [
    "excessive subject leading",
    (p) => {
      p.items.find((item) => item.text === "가상" && item.y < 0.215).y = 0.1705;
      p.items.find((item) => item.text === "수학" && near(item.x, 0.196)).y = 0.1905;
    },
  ],
  [
    "cross-band subject line",
    (p) => {
      p.items.find((item) => item.text === "수학" && near(item.x, 0.196)).y = 0.21;
    },
  ],
  [
    "three subject lines",
    (p) => {
      p.items.find((item) => item.text === "가상" && item.y < 0.215).y = 0.165;
      p.items.find((item) => item.text === "수학" && near(item.x, 0.196)).y = 0.196;
      ruledText(p, "심화", 0.196, 0.1805, 0.024, 0.011);
    },
  ],
  [
    "previous ambiguous extra subject line",
    (p) => ruledText(p, "심화", 0.27, 0.202, 0.03, 0.011),
    { wrapFirst: false, both: false },
  ],
  [
    "missing second subject group",
    (p) => {
      p.items = p.items.filter(
        (item) => !(item.text === "과학" && item.x >= 0.1 && item.x < 0.19 && item.y > 0.215),
      );
    },
  ],
  [
    "cross-band subject group",
    (p) => {
      p.items.find(
        (item) => item.text === "수학" && item.x >= 0.1 && item.x < 0.19 && item.y < 0.215,
      ).y = 0.21;
    },
  ],
  [
    "duplicate overlapping subject token",
    (p) => {
      const item = p.items.find((item) => item.text === "가상" && item.y < 0.215);
      p.items.push({ ...item });
    },
  ],
  ["unassigned boundary remark", (p) => ruledText(p, "임의", 0.92, 0.208, 0.02, 0.011)],
  [
    "incomplete distribution",
    (p) => {
      p.items.find((item) => item.text.includes("C(30.0) D(15.0)")).text = "C(30.0) D(15.0)";
    },
  ],
  [
    "subject text outside its closed column",
    (p) => {
      p.items.find((item) => item.text === "가상" && item.y < 0.215).width = 0.21;
    },
  ],
])
  test(`P8 wrapped subject rejects ${label} without partial main rows`, () => {
    const f = fixture(options);
    mutate(f.pages[1]);
    assertRejected(f);
  });
test("P8 wrapped subject helper rejects mismatching visible owner heights", () => {
  const owners = ownersFor(fixture());
  owners[1] = { ...owners[1], y1: 0.28 };
  assert.equal(logicalCourseRows(owners, 6, Object.freeze([3, 5])), null);
});
test("P8 wrapped subject helper rejects retained items extending beyond owner x one", () => {
  const owners = ownersFor(fixture());
  owners[2].items.find((item) => item.text === "가상" && item.y < 0.215).width = 0.21;
  assert.ok(owners[2].items.some((item) => item.x + item.width > 0.4));
  assert.equal(logicalCourseRows(owners, 6, Object.freeze([3, 5])), null);
});

for (const anchors of [[-1, 5], [2, 5], [3, 3], [3, 10], [3, 6], [3], [3, 5, 8]])
  test(`P8 wrapped subject rejects unsupported anchor tuple ${JSON.stringify(anchors)}`, () => {
    assert.equal(logicalCourseRows(ownersFor(fixture()), 6, anchors), null);
  });
test("P8 wrapped subject refuses different complete legacy and scalar distribution assignments", () => {
  const f = fixture({ wrapFirst: false, both: false }),
    p = f.pages[1];
  for (const item of p.items) {
    if (
      item.y > 0.16 &&
      item.y + item.height < 0.27 &&
      ((item.x >= 0.4 && item.x + item.width <= 0.46) ||
        (item.x >= 0.59 && item.x + item.width <= 0.65))
    )
      item.y += 0.003;
  }
  ruledText(p, " ", 0.7, 0.2142, 0.003, 0.0005);
  const owners = ownersFor(f),
    legacy = logicalCourseRows(owners, 6);
  assert.ok(legacy, "The legacy side must really be valid, rather than a trivial dual failure");
  assert.equal(logicalCourseRows(owners, 6, [3, 5]), null);
});
