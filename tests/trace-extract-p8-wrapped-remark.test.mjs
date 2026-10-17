// TEST ONLY: hand-authored public synthetic geometry, never real record evidence.
import test from "node:test";
import assert from "node:assert/strict";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import {
  closedCells,
  logicalCourseRows,
  ruledText as selectedText,
} from "../lib/trace/record-extract/ruled-layout.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";

const main = [0.04, 0.1, 0.19, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
const simple = [0.04, 0.1, 0.24, 0.52, 0.64, 0.84, 0.96];
const near = (a, b) => Math.abs(a - b) < 1e-8;
const blocked = (result) => result.issues.some((issue) => issue.severity === "blocking");
const withoutIds = (rows) =>
  rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "id")));
function runUnchanged(f) {
  const before = JSON.stringify(f),
    result = parseNativeRecord(f.pages, f.context);
  assert.equal(JSON.stringify(f), before);
  return result;
}
const baseline = runUnchanged(ruledRecordFixture());
assert.equal(blocked(baseline), false);

// These centers and spacings are independent hand-written test choices.
// No coordinates or ratios are copied from an inspected student record.
function addRemark(page, text, index = 0, x = 0.94) {
  const parts = text.split("\n"),
    tops = parts.length === 1 ? [0.1805, 0.2355] : [0.1745, 0.2295];
  return parts.map((part, line) =>
    ruledText(page, part, x, tops[index] + line * 0.012, 0.012, 0.011),
  );
}
function wrap(page, text, column, top, parts) {
  const old = page.items.find(
    (item) =>
      item.text === text &&
      item.x >= main[column] &&
      item.x < main[column + 1] &&
      item.y > top &&
      item.y < top + 0.055,
  );
  assert.ok(old);
  page.items = page.items.filter((item) => item !== old);
  parts.forEach((part, index) =>
    ruledText(page, part, main[column] + 0.006, top + 0.0135 + index * 0.014, 0.024, 0.011),
  );
}
function fixture({
  merged = true,
  subjects = false,
  groups = false,
  remarks = ["가상\n메모", ""],
  reversed = false,
} = {}) {
  const f = ruledRecordFixture(),
    page = f.pages[1];
  if (merged)
    page.structure.rules = page.structure.rules.filter(
      (rule) =>
        !(
          near(rule.y0, 0.215) &&
          near(rule.y1, 0.215) &&
          Math.min(rule.x0, rule.x1) >= 0.1 &&
          Math.max(rule.x0, rule.x1) <= 0.96
        ),
    );
  if (subjects) {
    wrap(page, "가상 수학", 2, 0.16, ["가상", "수학"]);
    wrap(page, "가상 과학", 2, 0.215, ["가상", "과학"]);
  }
  if (groups) {
    wrap(page, "수학", 1, 0.16, ["수", "학"]);
    wrap(page, "과학", 1, 0.215, ["과", "학"]);
  }
  remarks.forEach((remark, index) => {
    if (remark) addRemark(page, remark, index);
  });
  if (reversed) for (const p of f.pages) p.items.reverse();
  return f;
}
function ownersFor(f, { top = 0.16, bottom = 0.27, columns = main } = {}) {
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
function assertCoverage(owners, rows) {
  assert.ok(rows);
  for (const row of rows)
    row.forEach((selection, column) => {
      assert.equal(selection.owner, owners[column]);
      for (const item of selection.items) assert.ok(owners[column].items.includes(item));
    });
  for (let column = 1; column < owners.length; column++) {
    const items = rows.flatMap((row) => row[column].items);
    assert.equal(items.length, owners[column].items.length);
    assert.equal(new Set(items).size, items.length);
    for (const item of owners[column].items)
      assert.equal(items.filter((selected) => selected === item).length, 1);
  }
  assert.deepEqual(
    new Set(rows.flatMap((row) => row.flatMap((selection) => selection.items))),
    new Set(owners.flatMap((owner) => owner.items)),
  );
}
function select(owners, distribution = 6, anchors = [3, 5], remark = 9) {
  const before = JSON.stringify(owners),
    rows = logicalCourseRows(Object.freeze(owners), distribution, Object.freeze(anchors), remark);
  assert.equal(JSON.stringify(owners), before);
  return rows;
}
function text(row, column) {
  return selectedText(row[column].owner.page, row[column].items);
}
function assertMainRejected(f, code) {
  const result = runUnchanged(f);
  assert.equal(blocked(result), true);
  if (code) assert.ok(result.issues.some((issue) => issue.code === code));
  assert.equal(
    result.data.grades.some((grade) => ["가상 수학", "가상 과학"].includes(grade.subject)),
    false,
  );
  assert.deepEqual(withoutIds(result.data.grades), withoutIds(baseline.data.grades.slice(2)));
  return result;
}

for (const [label, options, expected] of [
  ["only first remark wraps", {}, ["가상\n메모", ""]],
  ["both remarks wrap", { remarks: ["가상\n메모", "독립\n기록"] }, ["가상\n메모", "독립\n기록"]],
  ["subjects groups and remarks wrap", { subjects: true, groups: true }, ["가상\n메모", ""]],
  ["reversed input", { reversed: true }, ["가상\n메모", ""]],
  ["one-line remark and empty remark", { remarks: ["가상", ""] }, ["가상", ""]],
])
  test(`P8 wrapped remark preserves literal selections and identity: ${label}`, () => {
    const owners = ownersFor(fixture(options)),
      rows = select(owners);
    assertCoverage(owners, rows);
    assert.equal(rows.length, 2);
    assert.deepEqual(
      rows.map((row) => text(row, 9)),
      expected,
    );
    assert.deepEqual(
      rows.map((row) => text(row, 3)),
      ["4", "3"],
    );
    assert.deepEqual(
      rows.map((row) => text(row, 5)),
      ["A", "B"],
    );
    assert.deepEqual(
      rows.map((row) => [3, 4, 5, 7, 8].map((column) => text(row, column))),
      [
        ["4", "90/70.0", "A", "2", "100"],
        ["3", "82/74.0", "B", "3", "80"],
      ],
    );
    assert.deepEqual(
      rows.map((row) => text(row, 6)),
      ["A(20.0) B(30.0)\nC(30.0) D(15.0) E(5.0)", "A(10.0) B(20.0)\nC(30.0) D(20.0) E(20.0)"],
    );
    assert.deepEqual(
      rows.map((row) => text(row, 2)),
      options.subjects ? ["가상\n수학", "가상\n과학"] : ["가상 수학", "가상 과학"],
    );
    assert.deepEqual(
      rows.map((row) => text(row, 1)),
      options.groups ? ["수\n학", "과\n학"] : ["수학", "과학"],
    );
  });

test("P8 wrapped remark keeps two and three argument rejection, enables only explicit fourth argument", () => {
  const owners = ownersFor(fixture());
  assert.equal(logicalCourseRows(owners, 6), null);
  assert.equal(logicalCourseRows(owners, 6, [3, 5]), null);
  const rows = logicalCourseRows(owners, 6, [3, 5], 9);
  assertCoverage(owners, rows);
  assert.equal(text(rows[0], 9), "가상\n메모");
});
test("P8 wrapped remark empty column leaves two three and four argument selections identical", () => {
  const owners = ownersFor(fixture({ remarks: ["", ""] })),
    legacy = logicalCourseRows(owners, 6),
    anchored = logicalCourseRows(owners, 6, [3, 5]),
    explicit = logicalCourseRows(owners, 6, [3, 5], 9);
  assertCoverage(owners, legacy);
  assertCoverage(owners, anchored);
  assertCoverage(owners, explicit);
  assert.deepEqual(explicit, legacy);
  assert.deepEqual(explicit, anchored);
});

for (const remark of [-1, 0, 1, 2, 3, 5, 6, 8, 10, 9.5, NaN, Infinity, "9", null])
  test(`P8 wrapped remark rejects invalid registered column ${String(remark)}`, () => {
    const owners = ownersFor(fixture({ remarks: ["", ""] }));
    assert.equal(logicalCourseRows(owners, 6, [3, 5], remark) === null, true);
  });
for (const [label, distribution, anchors] of [
  ["distribution column", 9, [3, 5]],
  ["first independent anchor", 6, [9, 5]],
  ["second independent anchor", 6, [3, 9]],
])
  test(`P8 wrapped remark rejects a column that is also the ${label}`, () => {
    assert.equal(
      logicalCourseRows(ownersFor(fixture({ remarks: ["", ""] })), distribution, anchors, 9),
      null,
    );
  });
test("P8 wrapped remark rejects last column below three", () => {
  assert.equal(logicalCourseRows(ownersFor(fixture()).slice(0, 3), -1, undefined, 2), null);
});

test("P8 wrapped remark accepts N one with one-line subject and its physical owner", () => {
  const owners = ownersFor(fixture({ merged: false }), { bottom: 0.215 }),
    rows = select(owners);
  assertCoverage(owners, rows);
  assert.equal(rows.length, 1);
  assert.equal(text(rows[0], 2), "가상 수학");
  assert.equal(text(rows[0], 9), "가상\n메모");
});
test("P8 wrapped remark simple schema uses independent columns three four and remark five", () => {
  const f = ruledRecordFixture(),
    p = f.pages[1];
  ruledText(p, "가상", 0.94, 0.3635, 0.012, 0.011);
  ruledText(p, "메모", 0.94, 0.3755, 0.012, 0.011);
  const owners = ownersFor(f, { top: 0.355, bottom: 0.4, columns: simple }),
    rows = select(owners, -1, [3, 4], 5);
  assertCoverage(owners, rows);
  assert.equal(rows.length, 1);
  assert.equal(text(rows[0], 2), "가상 체육");
  assert.equal(text(rows[0], 3), "2");
  assert.equal(text(rows[0], 4), "B");
  assert.equal(text(rows[0], 5), "가상\n메모");
});

for (const [label, mutate] of [
  ["shifted block center", (owners) => owners[9].items.forEach((item) => (item.y += 0.004))],
  [
    "insufficient leading",
    (owners) => {
      owners[9].items[0].y = 0.176;
      owners[9].items[1].y = 0.185;
    },
  ],
  [
    "excessive leading",
    (owners) => {
      owners[9].items[0].y = 0.1705;
      owners[9].items[1].y = 0.1905;
    },
  ],
  [
    "three lines",
    (owners) => {
      owners[9].items[0].y = 0.1665;
      owners[9].items[1].y = 0.1945;
      owners[9].items.push({ ...owners[9].items[0], text: "추가", y: 0.1805 });
    },
  ],
  ["cross-band line", (owners) => (owners[9].items[1].y = 0.208)],
  ["same item reference twice", (owners) => owners[9].items.push(owners[9].items[0])],
  ["overlapping cloned item", (owners) => owners[9].items.push({ ...owners[9].items[0] })],
  ["item beyond owner column", (owners) => (owners[9].items[0].width = 0.03)],
  ["mismatching owner height", (owners) => (owners[9] = { ...owners[9], y1: 0.28 })],
  ["scalar displacement", (owners) => (owners[4].items[0].y += 0.006)],
  [
    "multiline non-anchor numeric scalar",
    (owners) => {
      owners[4].items[0].y = 0.1745;
      owners[4].items.push({ ...owners[4].items[0], text: "70", y: 0.1865 });
    },
  ],
  ["missing credit anchor", (owners) => owners[3].items.pop()],
  ["unequal anchor counts", (owners) => owners[5].items.pop()],
  ["overlapping anchor", (owners) => owners[3].items.push({ ...owners[3].items[0] })],
  ["cross-band anchor", (owners) => (owners[3].items[0].y = 0.208)],
  [
    "unassigned distribution item",
    (owners) => {
      owners[6].items.push({ ...owners[6].items[0], text: "잔여", y: 0.208 });
    },
  ],
])
  test(`P8 wrapped remark refuses ${label} without losing items`, () => {
    const owners = ownersFor(fixture());
    mutate(owners);
    assert.equal(select(owners), null);
  });

test("P8 wrapped remark preserves conflict rejection when legacy and anchors assign distribution differently", () => {
  const f = fixture(),
    p = f.pages[1];
  for (const item of p.items)
    if (
      item.y > 0.16 &&
      item.y + item.height < 0.27 &&
      ((item.x >= 0.4 && item.x + item.width <= 0.46) ||
        (item.x >= 0.59 && item.x + item.width <= 0.65))
    )
      item.y += 0.003;
  ruledText(p, " ", 0.7, 0.2142, 0.003, 0.0005);
  const owners = ownersFor(f),
    legacy = logicalCourseRows(owners, 6, undefined, 9);
  assert.ok(legacy, "Extended legacy must be independently complete before checking conflict");
  assertCoverage(owners, legacy);
  assert.equal(logicalCourseRows(owners, 6, [3, 5], 9), null);
});

function returnedFixture(options = {}) {
  const f = fixture({ ...options, remarks: ["복\n학", ""] }),
    p = f.pages[1];
  p.items.find((item) => item.text === "90/70.0").text = "90/70.0(10.5)";
  p.items.find(
    (item) => item.text === "2" && item.x >= 0.8 && item.x < 0.85 && item.y < 0.215,
  ).text = "7";
  return f;
}
for (const [label, options] of [
  ["merged logical rows", {}],
  ["wrapped subjects and groups", { subjects: true, groups: true }],
  ["N one physical row and one-line subject", { merged: false }],
])
  test(`P8 wrapped remark parser keeps registered returned-row evidence: ${label}`, () => {
    const result = runUnchanged(returnedFixture(options));
    assert.equal(blocked(result), false);
    assert.equal(result.identity, "matched");
    assert.equal(result.data.grades.length, 4);
    const math = result.data.grades[0];
    assert.deepEqual(
      [
        math.subject,
        math.credits,
        math.rank,
        math.scale,
        math.rawScore,
        math.subjectMean,
        math.stdDev,
      ],
      ["가상 수학", 4, 7, "rank9", 90, 70, 10.5],
    );
    assert.equal(math.rawValues.stdDev, "10.5");
    assert.ok(result.issues.some((issue) => issue.code === "ROW_SCALE_EXCEPTION"));
    assert.deepEqual(
      withoutIds(result.data.grades.slice(2)),
      withoutIds(baseline.data.grades.slice(2)),
    );
    // Hand-computed union includes the explicit shared semester item and both remark items.
    // The identity/coverage assertions above separately prove exact per-item assignment.
    assert.equal(math.sourceRef.length, 1);
    assert.equal(math.sourceRef[0].page, 2);
    math.sourceRef[0].bbox.forEach((value, index) =>
      assert.ok(near(value, [0.0655, 0.1735, 0.8865, 0.0455][index])),
    );
  });

test("P8 wrapped remark registered returned label never substitutes for missing std-dev", () => {
  const f = returnedFixture();
  f.pages[1].items.find((item) => item.text === "90/70.0(10.5)").text = "90/70.0";
  assertMainRejected(f, "SCALE_CONFLICT");
});
test("P8 wrapped remark unknown content is retained as unresolved with a row warning", () => {
  const f = fixture(),
    owners = ownersFor(f),
    rows = select(owners);
  assertCoverage(owners, rows);
  assert.equal(text(rows[0], 9), "가상\n메모");
  const result = runUnchanged(f);
  assert.equal(blocked(result), false);
  const math = result.data.grades.find((row) => row.subject === "가상 수학");
  assert.equal(math.remarkState, "unresolved");
  assert.equal(math.rawValues.remark, "가상\n메모");
  assert.ok(
    result.issues.some(
      (issue) =>
        issue.code === "REMARK_UNRESOLVED" &&
        issue.severity === "warning" &&
        issue.path === `grades/${math.id}/remark`,
    ),
  );
});
test("P8 wrapped remark N one parser dispatch rejects three registered-label lines", () => {
  const f = fixture({ merged: false, remarks: ["미\n수", ""] }),
    remarks = f.pages[1].items.filter((item) => item.x === 0.94 && item.y < 0.215);
  remarks[0].text = "미";
  remarks[0].y = 0.1665;
  remarks[1].text = "수";
  remarks[1].y = 0.1945;
  ruledText(f.pages[1], "이", 0.94, 0.1805, 0.012, 0.011);
  assertMainRejected(f, "AMBIGUOUS_ROW");
});
test("P8 wrapped remark N one parser dispatch rejects misaligned two-line registered label", () => {
  const f = returnedFixture({ merged: false });
  for (const item of f.pages[1].items) if (item.x === 0.94 && item.y < 0.215) item.y += 0.004;
  assertMainRejected(f, "AMBIGUOUS_ROW");
});
