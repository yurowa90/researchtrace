// Astra independent pretest proposal; synthetic data only.
import test from "node:test";
import assert from "node:assert/strict";
import { parseNumericCell, resolveRowScale } from "../lib/trace/record-extract/contracts.ts";

const integer = {
  integer: true,
  min: 0,
  max: 400,
  dotMeansNotCalculated: false,
};

test("blank cells are missing, never zero", () => {
  for (const raw of ["", " ", "\t", "\n", "\u00a0", "\u3000"]) {
    assert.deepEqual(parseNumericCell(raw, integer), {
      state: "missing",
      value: null,
    });
  }
  assert.deepEqual(parseNumericCell("0", integer), {
    state: "value",
    value: 0,
  });
});

test("ambiguous numeric syntax is not partially parsed or coerced", () => {
  for (const raw of [
    ".",
    "—",
    "-",
    "1 0",
    "1,0",
    "10명",
    "0x10",
    "1e2",
    "Infinity",
    "NaN",
    "1/2",
    "1.5",
    "401",
    "-1",
    "\ufffd",
  ]) {
    assert.deepEqual(
      parseNumericCell(raw, integer),
      {
        state: "invalid",
        value: null,
      },
      JSON.stringify(raw),
    );
  }
});

test("not-calculated marks require a field-specific rule", () => {
  for (const raw of ["･", "·"]) {
    assert.deepEqual(parseNumericCell(raw, integer), {
      state: "invalid",
      value: null,
    });
    assert.deepEqual(parseNumericCell(raw, { ...integer, dotMeansNotCalculated: true }), {
      state: "not-calculated",
      value: null,
    });
  }
});

test("decimal means preserve 70 and 70.0 without rank conversion", () => {
  const rule = { ...integer, integer: false, max: 100 };
  for (const raw of ["70", "70.0"]) {
    assert.deepEqual(parseNumericCell(raw, rule), {
      state: "value",
      value: 70,
    });
  }
});

const row = (extra = {}) => ({
  curriculum: 2022,
  table: "main",
  subjectGroup: "수학",
  subject: "가상 수학",
  remarkCodes: [],
  hasStdDev: false,
  rankToken: "2",
  ...extra,
});

test("rank values cannot establish a curriculum or repair contradiction", () => {
  const cases = [
    row({ curriculum: null }),
    row({ rankToken: "7" }),
    row({ hasStdDev: true }),
    row({ remarkCodes: ["RETURNED"], hasStdDev: false }),
    row({ subjectGroup: "교양", rankToken: "3" }),
  ];
  for (const input of cases) {
    assert.deepEqual(resolveRowScale(input), {
      state: "blocked",
      scale: null,
      warning: true,
    });
  }
});

test("ordinary rows keep their declared curriculum scale", () => {
  assert.deepEqual(resolveRowScale(row()), {
    state: "resolved",
    scale: "rank5",
    warning: false,
  });
  assert.deepEqual(
    resolveRowScale(
      row({
        curriculum: 2015,
        hasStdDev: true,
      }),
    ),
    {
      state: "resolved",
      scale: "rank9",
      warning: false,
    },
  );
});

test("returned row uses explicit corroborating clues and remains a warning", () => {
  assert.deepEqual(
    resolveRowScale(
      row({
        remarkCodes: ["RETURNED"],
        hasStdDev: true,
        rankToken: "7",
      }),
    ),
    {
      state: "resolved",
      scale: "rank9",
      warning: true,
    },
  );
});

test("liberal P/P is achievement; it is never a numeric rank", () => {
  assert.deepEqual(
    resolveRowScale(
      row({
        curriculum: 2015,
        subjectGroup: "교양",
        subject: "가상 교양",
        rankToken: "P",
      }),
    ),
    {
      state: "resolved",
      scale: "achievement",
      warning: true,
    },
  );
});
