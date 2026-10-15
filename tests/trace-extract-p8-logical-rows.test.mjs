import test from "node:test";
import assert from "node:assert/strict";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";
const fixture = () => {
  const f = ruledRecordFixture();
  f.pages[1].structure.rules = f.pages[1].structure.rules.filter(
    (r) =>
      !(
        Math.abs(r.y0 - 0.215) < 1e-8 &&
        Math.abs(r.y1 - 0.215) < 1e-8 &&
        r.x0 >= 0.1 &&
        r.x1 <= 0.96
      ),
  );
  return f;
};
const run = (f) => parseNativeRecord(f.pages, f.context);
const blocked = (r) => r.issues.some((i) => i.severity === "blocking");
test("P8 logical course rows recover exact independent values without internal visible horizontal rules", () => {
  const f = fixture();
  const r = run(f);
  assert.equal(blocked(r), false);
  assert.deepEqual(
    r.data.grades.map((g) => [
      g.grade,
      g.semester,
      g.subject,
      g.credits,
      g.rank,
      g.rawScore,
      g.subjectMean,
    ]),
    [
      [1, 1, "가상 수학", 4, 2, 90, 70],
      [1, 1, "가상 과학", 3, 3, 82, 74],
      [1, 1, "가상 체육", 2, null, null, null],
      [1, 1, "가상 교양", 1, null, null, null],
    ],
  );
});
test("P8 logical course rows retain results with reversed input item order", () => {
  const f = fixture();
  f.pages[1].items.reverse();
  const r = run(f);
  assert.equal(blocked(r), false);
  assert.equal(r.data.grades.length, 4);
});
for (const [label, mutate] of [
  [
    "missing second credits",
    (p) => {
      const v = p.items.find((i) => i.text === "3" && i.y > 0.215 && i.y < 0.27);
      p.items = p.items.filter((i) => i !== v);
    },
  ],
  [
    "extra numeric value",
    (p) => {
      ruledText(p, "9", 0.4, 0.183, 0.009, 0.011);
    },
  ],
  [
    "ambiguous wrapped subject",
    (p) => {
      ruledText(p, "심화", 0.27, 0.202, 0.03, 0.011);
    },
  ],
])
  test(`P8 logical course rows block ${label}`, () => {
    const f = fixture();
    mutate(f.pages[1]);
    const r = run(f);
    assert.equal(blocked(r), true);
    assert.equal(
      r.data.grades.some((g) => g.subject === "가상 수학" || g.subject === "가상 과학"),
      false,
    );
  });
for (const [label, mutate] of [
  [
    "missing second group",
    (p) => {
      p.items = p.items.filter((i) => !(i.text === "과학" && i.y > 0.215 && i.y < 0.27));
    },
  ],
  [
    "cross-band number",
    (p) => {
      p.items.find((i) => i.text === "4" && i.y > 0.16 && i.y < 0.215).y = 0.21;
    },
  ],
  [
    "misaligned scalar baseline",
    (p) => {
      p.items.find((i) => i.text === "4" && i.y > 0.16 && i.y < 0.215).y += 0.006;
    },
  ],
  [
    "incomplete distribution",
    (p) => {
      const i = p.items.find((i) => i.text.includes("C(30.0) D(15.0)"));
      i.text = "C(30.0) D(15.0)";
    },
  ],
  [
    "unassigned remark",
    (p) => {
      ruledText(p, "임의", 0.92, 0.208, 0.02, 0.011);
    },
  ],
])
  test(`P8 logical course rows reject ${label} without returning partial main rows`, () => {
    const f = fixture();
    mutate(f.pages[1]);
    const r = run(f);
    assert.equal(blocked(r), true);
    assert.equal(
      r.data.grades.some((g) => ["가상 수학", "가상 과학"].includes(g.subject)),
      false,
    );
  });
test("P8 logical course rows accept bounded sub-line scalar displacement", () => {
  const f = fixture();
  f.pages[1].items.find((i) => i.text === "4" && i.y > 0.16 && i.y < 0.215).y += 0.002;
  const r = run(f);
  assert.equal(blocked(r), false);
  assert.equal(r.data.grades.length, 4);
  assert.deepEqual(r.data.grades[0].achievementDistribution, { A: 20, B: 30, C: 30, D: 15, E: 5 });
  assert.deepEqual(r.data.grades[1].achievementDistribution, { A: 10, B: 20, C: 30, D: 20, E: 20 });
});
