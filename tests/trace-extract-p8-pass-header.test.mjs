import test from "node:test";
import assert from "node:assert/strict";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import { ruledRecordFixture } from "./fixtures/record-extract/ruled-corpus.mjs";
const run = (f) => parseNativeRecord(f.pages, f.context);
const blocked = (r) => r.issues.some((i) => i.severity === "blocking");
function variant() {
  const f = ruledRecordFixture();
  f.pages[1].items.find((i) => i.text === "성취도" && i.y > 0.45 && i.y < 0.485).text = "이수여부";
  return f;
}
for (const [label, unit] of [
  ["학점", "credit"],
  ["학점수", "credit"],
  ["단위수", "unit"],
])
  test(`P8 registered liberal pass header retains ${label} unit and exact achievement`, () => {
    const f = variant();
    f.pages[1].items.find((i) => i.text === "학점" && i.y > 0.45 && i.y < 0.485).text = label;
    const r = run(f);
    assert.equal(blocked(r), false);
    assert.equal(r.data.grades.length, 4);
    const g = r.data.grades.find((g) => g.subject === "가상 교양");
    assert.deepEqual(
      [g.credits, g.achievement, g.scale, g.rank, g.rawScore, g.creditUnit],
      [1, "P", "achievement", null, null, unit],
    );
  });
for (const [label, mutate] of [
  [
    "sports header",
    (f) => {
      f.pages[1].items.find((i) => i.text === "성취도" && i.y > 0.32 && i.y < 0.355).text =
        "이수여부";
    },
  ],
  [
    "unregistered header suffix",
    (f) => {
      f.pages[1].items.find((i) => i.text === "이수여부").text = "이수여부 임의";
    },
  ],
  [
    "non-P liberal result",
    (f) => {
      f.pages[1].items.find((i) => i.text === "P" && i.y > 0.485 && i.y < 0.53).text = "A";
    },
  ],
])
  test(`P8 pass header rejects ${label}`, () => {
    const f = variant();
    mutate(f);
    assert.equal(blocked(run(f)), true);
  });
