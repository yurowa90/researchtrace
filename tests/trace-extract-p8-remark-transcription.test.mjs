// Pretests: unresolved remark transcription. Public synthetic strings only. Not an approval.
import test from "node:test";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import { reviewDataSchema } from "../lib/trace/record-extract/schemas.ts";
import { extractionIssueCodes } from "../lib/trace/record-extract/types.ts";
import { closedCells, logicalCourseRows } from "../lib/trace/record-extract/ruled-layout.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";

const CODE = "REMARK_UNRESOLVED";
const CANARY = "CANARY가상비고7Q";
// Centered synthetic lines match the existing logicalCourseRows geometry contract.
const LINE_Y = { "가상 수학": [0.1745, 0.1865], "가상 과학": [0.2295, 0.2415] };
const run = (f) => parseNativeRecord(f.pages, f.context);
const blocking = (r) => r.issues.some((i) => i.severity === "blocking");
const row = (r, subject) => r.data.grades.find((g) => g.subject === subject);
const strip = (g) =>
  Object.fromEntries(
    Object.entries(g).filter(
      ([key]) => !["id", "sourceRef", "rawValues", "remarkState"].includes(key),
    ),
  );
function withRemark(lines, { subject = "가상 수학", ys, f = ruledRecordFixture() } = {}) {
  ys ??= lines.length === 1 ? [LINE_Y[subject][0] + 0.006] : LINE_Y[subject];
  const page = f.pages[1],
    before = page.items.length;
  lines.forEach((text, i) => ruledText(page, text, 0.912, ys[i], 0.044));
  assert.equal(page.items.length, before + lines.length, "fixture: one native item per line");
  return f;
}
function returnedFixture(lines) {
  const f = withRemark(lines);
  // The existing 2022 RETURNED contract requires a standard deviation and rank9.
  const score = f.pages[1].items.find((i) => i.text === "90/70.0");
  assert.ok(score, "fixture: returned-row score");
  score.text = "90/70.0(17.0)";
  return f;
}
function withTotal(value, f = ruledRecordFixture()) {
  const page = f.pages[1],
    xs = [0.04, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i],
      x1 = xs[i + 1],
      y0 = 0.27,
      y1 = 0.29;
    page.structure.rules.push(
      { x0, y0, x1, y1: y0 },
      { x0: x1, y0, x1, y1 },
      { x0: x1, y0: y1, x1: x0, y1 },
      { x0, y0: y1, x1: x0, y1: y0 },
    );
  }
  ruledText(page, "이수학점합계", 0.046, 0.2745, 0.15);
  ruledText(page, value, 0.406, 0.2745, 0.025);
  return f;
}
const setRank = (token) => (f) => {
  const found = f.pages[1].items.filter(
    (i) => i.text === "2" && i.x >= 0.8 && i.x < 0.85 && i.y >= 0.16 && i.y < 0.215,
  );
  assert.equal(found.length, 1, "fixture: rank cell");
  found[0].text = token;
  return f;
};
function quiet(fn) {
  const logs = [],
    saved = {};
  for (const k of ["log", "info", "warn", "error", "debug"]) {
    saved[k] = console[k];
    console[k] = (...a) =>
      logs.push(a.map((x) => (typeof x === "string" ? x : inspect(x, { depth: null }))).join(" "));
  }
  try {
    return [fn(), logs.join("\n")];
  } finally {
    Object.assign(console, saved);
  }
}
function accepted(r, subject, remark) {
  assert.equal(blocking(r), false);
  const g = row(r, subject);
  assert.equal(g.remarkState, "unresolved");
  assert.equal(g.rawValues?.remark, remark);
  const w = r.issues.filter((i) => i.code === CODE && i.path === `grades/${g.id}/remark`);
  assert.equal(w.length, 1);
  assert.equal(w[0].severity, "warning");
  assert.deepEqual(w[0].sources, g.sourceRef);
  return g;
}
function rejected(r) {
  assert.equal(blocking(r), true);
  assert.equal(
    r.data.grades.some((g) => g.remarkState !== undefined || g.rawValues?.remark !== undefined),
    false,
  );
}

// ---- harness / guards (GREEN today, must stay GREEN) ----
test("harness: baseline has both synthetic main rows and no remark", () => {
  const r = run(ruledRecordFixture());
  assert.equal(blocking(r), false);
  for (const s of ["가상 수학", "가상 과학"]) {
    assert.ok(row(r, s), s);
    assert.equal(row(r, s).rawValues?.remark, undefined);
  }
});
test("harness: a two-line known remark in one remark cell is one wrapped selection", () => {
  const r = run(returnedFixture(["복", "학"]));
  assert.equal(blocking(r), false);
  assert.ok(row(r, "가상 수학"));
});
test("guard: known 복학 is never stored as an unresolved remark", () => {
  const r = run(returnedFixture(["복학"]));
  assert.equal(blocking(r), false);
  assert.equal(row(r, "가상 수학").remarkState, undefined);
  assert.equal(row(r, "가상 수학").rawValues?.remark, undefined);
  assert.equal(
    r.issues.some((i) => i.code === CODE),
    false,
  );
});
test("harness: unknown two-line items have one verified owner selection per row", () => {
  let f = ruledRecordFixture();
  for (const subject of ["가상 수학", "가상 과학"])
    f = withRemark([CANARY, "표기"], { subject, f });
  const page = f.pages[1],
    cells = closedCells(page.page, page.structure.rules, page.items),
    xs = [0.04, 0.1, 0.19, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
  assert.ok(cells);
  for (const [top, bottom] of [
    [0.16, 0.215],
    [0.215, 0.27],
  ]) {
    const owners = xs.slice(0, -1).map((left, column) => {
      const matches = cells.filter(
        (c) =>
          Math.abs(c.x0 - left) < 1e-8 &&
          Math.abs(c.x1 - xs[column + 1]) < 1e-8 &&
          (column === 0
            ? c.y0 <= top && c.y1 >= bottom
            : Math.abs(c.y0 - top) < 1e-8 && Math.abs(c.y1 - bottom) < 1e-8),
      );
      assert.equal(matches.length, 1, `fixture: owner column ${column}`);
      return matches[0];
    });
    const selections = logicalCourseRows(owners, 6, [3, 5], 9);
    assert.equal(selections?.length, 1);
    assert.deepEqual(
      selections[0][9].items.map((i) => i.text),
      [CANARY, "표기"],
    );
    assert.equal(selections[0][9].owner, owners[9]);
  }
});
test("harness: matching public synthetic credit total is accepted", () => {
  assert.equal(blocking(run(withTotal("7"))), false);
});
test("guard: dot rank without a remark needs no remark", () => {
  const r = run(setRank("\uFF65")(ruledRecordFixture()));
  assert.equal(blocking(r), false);
  assert.equal(row(r, "가상 수학").valueStates?.rank, "not-calculated");
  assert.equal(
    r.issues.some((i) => i.code === CODE),
    false,
  );
});

// ---- positives (RED) ----
test("P8-P1 two rows x two lines: verbatim newline transcription, one warning per row", () => {
  const lines = { "가상 수학": [CANARY, "표기A"], "가상 과학": ["가상개설", "표기B"] };
  const base = run(ruledRecordFixture());
  let f = ruledRecordFixture();
  for (const [subject, l] of Object.entries(lines)) f = withRemark(l, { subject, f });
  const [r, logs] = quiet(() => run(f));
  assert.ok(extractionIssueCodes.includes(CODE));
  for (const [subject, l] of Object.entries(lines)) {
    const g = accepted(r, subject, l.join("\n")),
      b = row(base, subject);
    assert.deepEqual(strip(g), strip(b));
    assert.deepEqual(g.rawValues, { ...b.rawValues, remark: l.join("\n") });
  }
  assert.equal(r.issues.filter((i) => i.code === CODE).length, 2);
  const parsed = reviewDataSchema.safeParse(r.data);
  assert.equal(parsed.success, true);
  for (const [subject, l] of Object.entries(lines))
    assert.equal(row({ data: parsed.data }, subject).rawValues.remark, l.join("\n"));
  assert.equal(logs.includes(CANARY), false);
});
test("P8-P2 item strings kept exactly: no trim, no inserted spaces, single line allowed", () => {
  accepted(run(withRemark([" 가상 표기", "B "])), "가상 수학", " 가상 표기\nB ");
  accepted(run(withRemark(["가상개설표기"])), "가상 수학", "가상개설표기");
});
test("P8-P3 exactly 100 UTF-16 units including the newline is accepted", () => {
  const lines = ["가".repeat(50), "나".repeat(49)];
  accepted(run(withRemark(lines)), "가상 수학", lines.join("\n"));
});
test("P8-P4 dot rank and unresolved remark are independent", () => {
  const control = run(setRank("\uFF65")(ruledRecordFixture()));
  const r = run(setRank("\uFF65")(withRemark(["가상개설", "표기"])));
  const pick = (g) => [g.rank, g.scale, g.credits, g.valueStates?.rank, g.rawValues?.rank];
  accepted(r, "가상 수학", "가상개설\n표기");
  assert.deepEqual(pick(row(r, "가상 수학")), pick(row(control, "가상 수학")));
  const others = (x) =>
    x.issues
      .filter((i) => i.code !== CODE)
      .map((i) => `${i.code}/${i.severity}`)
      .sort();
  assert.deepEqual(others(r), others(control));
});

// ---- negatives: each test first proves the accepted control (RED today) ----
const CONTROL = ["가상개설", "표기"];
const NEGATIVE = [
  ["101 units", () => withRemark(["가".repeat(50), "나".repeat(50)])],
  ["known 복학 own line", () => withRemark([CANARY, "복학"])],
  ["known 미이수 in fragment", () => withRemark([`${CANARY}미이수`])],
  ["known 재이수 in fragment", () => withRemark([`가상재이수${CANARY}`])],
  ["known 복학 split across lines", () => withRemark([`${CANARY}복`, "학"])],
  ["known 미이수 with inner space", () => withRemark([`미 이수${CANARY}`])],
  [
    "two fragments on one line",
    () => {
      const f = ruledRecordFixture();
      ruledText(f.pages[1], CANARY, 0.912, 0.168, 0.02);
      ruledText(f.pages[1], "표기", 0.934, 0.168, 0.02);
      return f;
    },
  ],
  // read-adapter already NFC-normalizes. This pins only the parseNativeRecord boundary.
  [
    "non-NFC parser-boundary item string after the reader (D9)",
    () => withRemark([`\u1100\u1161${CANARY}`]),
  ],
  ["three lines (D2)", () => withRemark(["가", "나", CANARY], { ys: [0.163, 0.181, 0.199] })],
  ["out-of-scale rank", () => setRank("6")(withRemark([CANARY, "표기"]))],
  ["ASCII dot rank", () => setRank(".")(withRemark([CANARY, "표기"]))],
  ["item straddling row boundary", () => withRemark([CANARY], { ys: [0.21] })],
  ["credit-total mismatch", () => withRemark([CANARY, "표기"], { f: withTotal("8") })],
  ...Array.from({ length: 32 }, (_, n) => n)
    .filter((n) => n !== 10)
    .map((n) => [
      `C0 U+${n.toString(16).padStart(4, "0")} (D4)`,
      () => withRemark([`${CANARY}${String.fromCharCode(n)}표기`]),
    ]),
  ["isolated high surrogate (D4)", () => withRemark([`${CANARY}\uD800표기`])],
  ["isolated low surrogate (D4)", () => withRemark([`${CANARY}\uDC00표기`])],
];
// Existing refusal controls run independently, so the new positive cannot hide a regression.
for (const [name, build] of NEGATIVE)
  test(`guard: existing refusal ${name} has no partial retention or canary leak`, () => {
    const [r, logs] = quiet(() => run(build()));
    rejected(r);
    assert.equal(inspect(r.issues, { depth: null }).includes(CANARY), false);
    assert.equal(logs.includes(CANARY), false);
  });
for (const [name, build] of NEGATIVE)
  test(`P8-N ${name}: blocked, no partial retention, no canary leak`, () => {
    accepted(run(withRemark(CONTROL)), "가상 수학", CONTROL.join("\n"));
    const [r, logs] = quiet(() => run(build()));
    rejected(r);
    assert.equal(inspect(r.issues, { depth: null }).includes(CANARY), false);
    assert.equal(logs.includes(CANARY), false);
  });
