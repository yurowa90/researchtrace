import test from "node:test";
import assert from "node:assert/strict";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";
const run = (f) => parseNativeRecord(f.pages, f.context);
const blocked = (r) => r.issues.some((i) => i.severity === "blocking");
function rectangle(p, x0, y0, x1, y1) {
  p.structure.rules.push(
    { x0, y0, x1, y1: y0 },
    { x0: x1, y0, x1, y1 },
    { x0: x1, y0: y1, x1: x0, y1 },
    { x0, y0: y1, x1: x0, y1: y0 },
  );
}
function fixture(value = "7") {
  const f = ruledRecordFixture(),
    p = f.pages[1];
  const xs = [0.04, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
  for (let i = 0; i < xs.length - 1; i++) rectangle(p, xs[i], 0.27, xs[i + 1], 0.29);
  ruledText(p, "이수학점합계", 0.046, 0.2745, 0.15, 0.011);
  if (value) ruledText(p, value, 0.406, 0.2745, 0.025, 0.011);
  return f;
}
test("P8 verified closed credit total is checked without becoming a course", () => {
  const r = run(fixture());
  assert.equal(blocked(r), false);
  assert.deepEqual(
    r.data.grades.map((g) => [g.subject, g.credits]),
    [
      ["가상 수학", 4],
      ["가상 과학", 3],
      ["가상 체육", 2],
      ["가상 교양", 1],
    ],
  );
});
for (const value of ["6", "8", "", "7학점", "7 0", "임의"])
  test(`P8 credit total rejects malformed or inconsistent ${JSON.stringify(value)}`, () => {
    const r = run(fixture(value));
    assert.equal(blocked(r), true);
    assert.equal(
      r.data.grades.some((g) => ["가상 수학", "가상 과학"].includes(g.subject)),
      false,
    );
  });
for (const [label, mutate] of [
  ["nonempty remainder", (p) => ruledText(p, "임의", 0.92, 0.2745, 0.02, 0.011)],
  [
    "unregistered label",
    (p) => {
      p.items.find((i) => i.text === "이수학점합계").text = "이수학점합계 임의";
    },
  ],
  [
    "open label cell",
    (p) => {
      p.structure.rules = p.structure.rules.filter(
        (r) =>
          !(
            r.y0 === 0.29 &&
            r.y1 === 0.29 &&
            Math.min(r.x0, r.x1) === 0.04 &&
            Math.max(r.x0, r.x1) === 0.4
          ),
      );
    },
  ],
  [
    "total crossing boundary",
    (p) => {
      p.items.find((i) => i.text === "7" && i.y === 0.2745).x = 0.45;
    },
  ],
  ["duplicate total label", (p) => ruledText(p, "이수학점합계", 0.046, 0.2745, 0.15, 0.011)],
  [
    "invalid grade despite matching total",
    (p) => {
      p.items.find((i) => i.text.includes("C(30.0) D(15.0)")).text = "C(30.0) D(15.0)";
    },
  ],
  [
    "hidden content in empty summary cell",
    (p) =>
      p.structure.textPaints.push({ bbox: [0.92, 0.275, 0.02, 0.01], order: 99, visible: false }),
  ],
  [
    "hazard in empty summary cell",
    (p) => p.structure.hazards.push({ bbox: [0.92, 0.275, 0.02, 0.01], reason: "unknown" }),
  ],
])
  test(`P8 credit total rejects ${label}`, () => {
    const f = fixture();
    mutate(f.pages[1]);
    const r = run(f);
    assert.equal(blocked(r), true);
    assert.equal(
      r.data.grades.some((g) => ["가상 수학", "가상 과학"].includes(g.subject)),
      false,
    );
  });
test("P8 credit total uses a separate aggregate bound above per-course thirty", () => {
  const f = fixture("40");
  for (const i of f.pages[1].items)
    if (i.x >= 0.4 && i.x < 0.46 && i.y > 0.16 && i.y < 0.27 && ["4", "3"].includes(i.text))
      i.text = "20";
  const r = run(f);
  assert.equal(blocked(r), false);
  assert.deepEqual(
    r.data.grades.slice(0, 2).map((g) => g.credits),
    [20, 20],
  );
});
function continuation(value) {
  const f = ruledRecordFixture(),
    second = f.pages[1],
    third = f.pages[2];
  const header = second.items.filter(
    (i) => i.y >= 0.105 && i.y + i.height <= 0.16 && i.x >= 0.04 && i.x + i.width <= 0.96,
  );
  const course = second.items.filter(
    (i) => i.y >= 0.215 && i.y + i.height <= 0.27 && i.x >= 0.1 && i.x + i.width <= 0.96,
  );
  second.items = second.items.filter((i) => !course.includes(i));
  second.structure.rules = second.structure.rules
    .filter(
      (r) =>
        !(
          Math.min(r.y0, r.y1) >= 0.215 &&
          Math.max(r.y0, r.y1) > 0.215 &&
          Math.max(r.y0, r.y1) <= 0.27
        ),
    )
    .map((r) => ({
      ...r,
      y0: r.y0 > 0.215 && r.y0 <= 0.27 ? 0.215 : r.y0,
      y1: r.y1 > 0.215 && r.y1 <= 0.27 ? 0.215 : r.y1,
    }));
  rectangle(second, 0.04, 0.16, 0.1, 0.215);
  for (const i of second.items)
    if (i.x >= 0.04 && i.x + i.width <= 0.1 && i.y > 0.16 && i.y < 0.27) i.y = 0.1805;

  third.items = third.items.filter((i) => i.y >= 0.2);
  third.structure.rules = third.structure.rules.filter((r) => Math.min(r.y0, r.y1) >= 0.2);
  ruledText(third, "[1학년]", 0.04, 0.035, 0.12, 0.011);
  for (const i of header) third.items.push({ ...i, y: i.y - 0.055 });
  for (const i of course) third.items.push({ ...i, y: i.y - 0.11 });
  const xs = [0.04, 0.1, 0.19, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
  for (let i = 0; i < xs.length - 1; i++) {
    rectangle(third, xs[i], 0.05, xs[i + 1], 0.105);
    rectangle(third, xs[i], 0.105, xs[i + 1], 0.16);
  }
  ruledText(third, "1", 0.046, 0.1255, 0.009, 0.011);
  if (value !== null) {
    const totals = [0.04, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
    for (let i = 0; i < totals.length - 1; i++)
      rectangle(third, totals[i], 0.16, totals[i + 1], 0.18);
    ruledText(third, "이수학점합계", 0.046, 0.1645, 0.15, 0.011);
    ruledText(third, value, 0.406, 0.1645, 0.025, 0.011);
  }
  return f;
}
test("P8 continuation rejection fixture has a valid no-total control", () => {
  const r = run(continuation(null));
  assert.equal(blocked(r), false);
  assert.equal(r.data.grades.length, 4);
  assert.deepEqual(
    r.data.grades.filter((g) => g.scale === "rank5").map((g) => g.credits),
    [4, 3],
  );
});
for (const value of ["7", "3"])
  test(`P8 credit total refuses unproved continuation scope even when last-table total is ${value}`, () => {
    const r = run(continuation(value));
    assert.equal(blocked(r), true);
    assert.equal(
      r.data.grades.some((g) => g.subject === "가상 과학"),
      false,
    );
  });
