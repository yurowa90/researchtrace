import test from "node:test";
import assert from "node:assert/strict";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";
function fixture(two = false) {
  const f = ruledRecordFixture(),
    p = f.pages[1];
  p.structure.rules = p.structure.rules.filter(
    (r) =>
      !(
        Math.abs(r.y0 - 0.215) < 1e-8 &&
        Math.abs(r.y1 - 0.215) < 1e-8 &&
        r.x0 >= 0.1 &&
        r.x1 <= 0.96
      ),
  );
  p.items = p.items.filter(
    (i) => !(i.text === "수학" && i.x >= 0.1 && i.x < 0.19 && i.y > 0.16 && i.y < 0.215),
  );
  ruledText(p, "수", 0.11, 0.1735, 0.02, 0.011);
  ruledText(p, "학", 0.11, 0.1875, 0.02, 0.011);
  if (two) {
    p.items = p.items.filter(
      (i) => !(i.text === "과학" && i.x >= 0.1 && i.x < 0.19 && i.y > 0.215 && i.y < 0.27),
    );
    ruledText(p, "과", 0.11, 0.2285, 0.02, 0.011);
    ruledText(p, "학", 0.11, 0.2425, 0.02, 0.011);
  }
  return f;
}
const run = (f) => parseNativeRecord(f.pages, f.context);
const blocked = (r) => r.issues.some((i) => i.severity === "blocking");
const expected = [
  ["가상 수학", 4, 2, 90, 70],
  ["가상 과학", 3, 3, 82, 74],
  ["가상 체육", 2, null, null, null],
  ["가상 교양", 1, null, null, null],
];
for (const [label, two, reverse] of [
  ["first group", false, false],
  ["both groups", true, false],
  ["reversed items", true, true],
])
  test(`P8 wrapped group preserves ${label} without changing course rows`, () => {
    const f = fixture(two);
    if (reverse) f.pages[1].items.reverse();
    const before = JSON.stringify(f);
    const r = run(f);
    assert.equal(blocked(r), false);
    assert.deepEqual(
      r.data.grades.map((g) => [g.subject, g.credits, g.rank, g.rawScore, g.subjectMean]),
      expected,
    );
    assert.equal(r.data.grades[0].subjectGroup, "수 학");
    if (two) assert.equal(r.data.grades[1].subjectGroup, "과 학");
    assert.equal(JSON.stringify(f), before);
  });
for (const [label, mutate] of [
  [
    "shifted group center",
    (p) => {
      for (const i of p.items.filter((i) => i.x === 0.11 && i.y < 0.215)) i.y += 0.004;
    },
  ],
  [
    "excessive leading",
    (p) => {
      p.items.find((i) => i.text === "수" && i.x === 0.11).y = 0.1705;
      p.items.find((i) => i.text === "학" && i.x === 0.11).y = 0.1905;
    },
  ],
  [
    "cross band group",
    (p) => {
      p.items.find((i) => i.text === "학" && i.x === 0.11).y = 0.21;
    },
  ],
  [
    "three group lines",
    (p) => {
      p.items.find((i) => i.text === "수" && i.x === 0.11).y = 0.165;
      p.items.find((i) => i.text === "학" && i.x === 0.11).y = 0.196;
      ruledText(p, "중", 0.11, 0.1805, 0.02, 0.011);
    },
  ],
  [
    "missing next credits",
    (p) => {
      p.items = p.items.filter(
        (i) => !(i.text === "3" && i.x >= 0.4 && i.x < 0.46 && i.y > 0.215 && i.y < 0.27),
      );
    },
  ],
  [
    "missing next group",
    (p) => {
      p.items = p.items.filter(
        (i) => !(i.text === "과학" && i.x >= 0.1 && i.x < 0.19 && i.y > 0.215 && i.y < 0.27),
      );
    },
  ],
  [
    "duplicate overlapping group token",
    (p) => {
      ruledText(p, "수", 0.11, 0.1735, 0.02, 0.011);
    },
  ],
])
  test(`P8 wrapped group rejects ${label}`, () => {
    const f = fixture();
    mutate(f.pages[1]);
    const r = run(f);
    assert.equal(blocked(r), true);
    assert.equal(
      r.data.grades.some((g) => ["가상 수학", "가상 과학"].includes(g.subject)),
      false,
    );
  });
