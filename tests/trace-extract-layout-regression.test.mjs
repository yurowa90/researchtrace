// Synthetic layout variants found during a read-only parser review.
import test from "node:test";
import assert from "node:assert/strict";
import { parseRecord } from "../lib/trace/record-extract/parse.ts";
import { recordFixture, item } from "./fixtures/record-extract/corpus.mjs";
import { GOLDEN, MATH_TEXT } from "./fixtures/record-extract/golden.mjs";

const blocked = (result) => result.issues.some((issue) => issue.severity === "blocking");
const normalize = (text) => text.normalize("NFC").replace(/\s+/gu, " ").trim();

test("continued page identity header never becomes activity text", () => {
  const f = recordFixture();
  f.pages[2].items.push(item(f.context.expectedIdentity.name, 30, 35, 180));
  const result = parseRecord(f.pages, f.context);
  assert.equal(JSON.stringify(result).includes(f.context.expectedIdentity.name), false);
  if (!blocked(result))
    assert.equal(
      normalize(result.data.activities.find((row) => row.subject === "가상 수학").text),
      normalize(MATH_TEXT),
    );
});

test("a separated section number and title cannot silently discard the entire section", () => {
  const f = recordFixture(2015);
  f.pages[1].items = f.pages[1].items.filter((row) => row.text !== "7. 교과학습발달상황");
  f.pages[1].items.push(item("7.", 30, 45, 20), item("교과학습발달상황", 80, 45, 450));
  const result = parseRecord(f.pages, f.context);
  assert.ok(blocked(result) || result.data.grades.length === GOLDEN[2015].grades.length);
  if (!blocked(result)) {
    const keys = Object.keys(GOLDEN[2015].grades[0]);
    assert.deepEqual(
      result.data.grades.map((row) => Object.fromEntries(keys.map((key) => [key, row[key]]))),
      GOLDEN[2015].grades,
    );
    assert.equal(result.data.activities.length, 7);
  }
});

test("an unknown subject after a continued line cannot be attached to the previous subject", () => {
  const f = recordFixture();
  f.pages[2].items.push(item("가상 미등록과목: 다른 탐구를 수행함.", 30, 100, 920));
  const result = parseRecord(f.pages, f.context);
  assert.ok(blocked(result));
  assert.equal(
    result.data.activities
      .filter((row) => row.subject === "가상 수학")
      .some((row) => row.text.includes("다른 탐구를 수행함.")),
    false,
  );
});

test("identity inside prose must stop review rather than silently rewrite or retain it", () => {
  const f = recordFixture();
  f.pages[2].items.push(
    item(`${f.context.expectedIdentity.name} 이름으로 결과를 발표함.`, 30, 100, 920),
  );
  const result = parseRecord(f.pages, f.context);
  assert.ok(blocked(result));
  assert.equal(JSON.stringify(result).includes(f.context.expectedIdentity.name), false);
});
