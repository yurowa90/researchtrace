import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { conditionExpressions } from "../scripts/p8-parser-breakpoint-diagnostic.mjs";
const cases = {
  "grade-required": {
    subject: "가상",
    group: "가상",
    grade: 1,
    semester: { value: 1 },
    credits: { value: 2 },
  },
  "grade-summary": {
    courses: [{}],
    group: { rows: 1, emptyPart: false },
    markedBlank: false,
    total: { value: 2 },
  },
  "anchor-paint-status": {
    row: {
      verified: true,
      disturbedAt: null,
      clipLoss: 0,
      occludedSameColor: 0,
      boundaryContact: false,
    },
    contributes: false,
  },
};
for (const [site, input] of Object.entries(cases)) {
  test(`${site} fixed expression returns only expected booleans`, () => {
    const value = vm.runInNewContext(conditionExpressions[site], structuredClone(input));
    assert.deepEqual(Array.from(value), Array(site === "grade-required" ? 7 : 5).fill(false));
  });
  test(`${site} unavailable scalar is not accepted as a boolean condition`, () => {
    const paths = Object.entries(input).flatMap(([k, v]) =>
      typeof v === "object" && !Array.isArray(v)
        ? Object.keys(v).map((child) => [k, child])
        : [[k]],
    );
    for (const path of paths) {
      const value = structuredClone(input);
      if (path.length === 2) value[path[0]][path[1]] = undefined;
      else value[path[0]] = undefined;
      let result;
      try {
        result = vm.runInNewContext(conditionExpressions[site], value);
      } catch (error) {
        assert.equal(error.name, "TypeError");
        continue;
      }
      assert.equal(result, null, `${site} ${path.join(".")}`);
    }
  });
}

const singleFlags = {
  "grade-required": [
    (v) => {
      v.subject = "";
    },
    (v) => {
      v.group = "";
    },
    (v) => {
      v.subject = "가".repeat(121);
    },
    (v) => {
      v.group = "나".repeat(121);
    },
    (v) => {
      v.grade = 0;
    },
    (v) => {
      v.semester.value = null;
    },
    (v) => {
      v.credits.value = null;
    },
  ],
  "grade-summary": [
    (v) => {
      v.courses = [];
      v.group.rows = 0;
    },
    (v) => {
      v.group.rows = 2;
    },
    (v) => {
      v.group.emptyPart = true;
    },
    (v) => {
      v.markedBlank = true;
    },
    (v) => {
      v.total.value = null;
    },
  ],
  "anchor-paint-status": [
    (v) => {
      v.row.verified = false;
    },
    (v) => {
      v.row.disturbedAt = 0;
    },
    (v) => {
      v.row.clipLoss = 1;
    },
    (v) => {
      v.row.occludedSameColor = 1;
    },
    (v) => {
      v.row.boundaryContact = true;
    },
  ],
};
for (const [site, mutations] of Object.entries(singleFlags)) {
  test(`${site} each flag has an independent one-condition example`, () => {
    mutations.forEach((change, index) => {
      const input = structuredClone(cases[site]);
      change(input);
      const result = vm.runInNewContext(conditionExpressions[site], input);
      assert.deepEqual(
        Array.from(result),
        mutations.map((_, n) => n === index),
      );
    });
  });
  test(`${site} unavailable whole parent objects fail closed`, () => {
    for (const [key, value] of Object.entries(cases[site])) {
      if (!value || typeof value !== "object") continue;
      const input = structuredClone(cases[site]);
      input[key] = undefined;
      assert.throws(() => vm.runInNewContext(conditionExpressions[site], input), {
        name: "TypeError",
      });
    }
  });
}
