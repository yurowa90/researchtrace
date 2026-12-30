// Official B1 review regressions; public synthetic fixture only.
import test from "node:test";
import assert from "node:assert/strict";
import { localNarrativeFixture } from "./fixtures/record-extract/local-narrative-corpus.mjs";
import {
  analyzeLocalNarratives,
  fingerprintLocalNarrativeInput,
} from "../lib/trace/record-extract/local-narrative.ts";
import { analyzeLocalSemantic } from "../lib/trace/record-extract/local-semantic.ts";

async function run(f) {
  const raw = JSON.stringify(f.data);
  const context = structuredClone(f.proposedContext);
  context.parentDataDigest = await fingerprintLocalNarrativeInput(raw);
  return analyzeLocalNarratives(raw, JSON.stringify(context));
}
async function assertBaseline() {
  const e = await run(localNarrativeFixture());
  assert.equal(e.coverage.state, "complete", "PREMISE: normal bound fixture");
  assert.equal(e.narratives[0].subject.state, "value");
}
function assertUnresolved(e, code) {
  assert.equal(e.narratives[0].association.rule, "caller-offset-anchor");
  assert.equal(e.narratives[0].subject.state, "ambiguous");
  assert.equal(e.narratives[0].subject.value, null);
  assert.equal(e.coverage.state, "partial");
  if (code) assert.ok(e.issues.some((i) => i.code === code));
}

test("B1 A: unsupported same-grade catalogue row cannot erase a table-kind conflict", async () => {
  await assertBaseline();
  const f = localNarrativeFixture();
  const row = f.data.blocks[3].table.cells[1];
  row[2].text = "가상 수학 A";
  row[4].text = "P";
  assertUnresolved(await run(f), "SUBJECT_AMBIGUOUS");
  row[4].text = "이수";
  const semantic = await analyzeLocalSemantic(
    JSON.stringify(f.data),
    JSON.stringify(f.proposedContext.courseContext),
  );
  assert.ok(
    semantic.issues.some((i) => i.code === "COMPLETION_VALUE_UNSUPPORTED"),
    "PREMISE: completion token rejects the same-name liberal row",
  );
  assert.ok(semantic.gradeTables.find((t) => t.blockId === "p1-b3").accounting.unsupportedRows > 0);
  assertUnresolved(await run(f), "CATALOGUE_SOURCE_UNSUPPORTED");
});

test("B1 B: missing subject group cannot silently erase a same-name catalogue row", async () => {
  await assertBaseline();
  const f = localNarrativeFixture();
  const row = f.data.blocks[2].table.cells[3];
  row[0].text = "1";
  row[1].text = "과학";
  row[2].text = "가상 수학 A";
  assertUnresolved(await run(f), "SUBJECT_AMBIGUOUS");
  row[1].text = "";
  const semantic = await analyzeLocalSemantic(
    JSON.stringify(f.data),
    JSON.stringify(f.proposedContext.courseContext),
  );
  const fields = semantic.gradeTables
    .find((t) => t.blockId === "p1-b2")
    .rows.find((r) => r.row === 3).fields;
  assert.equal(
    fields.subject.value,
    "가상 수학 A",
    "PREMISE: unresolved row still names the course",
  );
  assert.notEqual(fields.subjectGroup.state, "value", "PREMISE: group binding is unavailable");
  assertUnresolved(await run(f));
});

test("B1 C: unknown semester cannot prove absence of an explicit-semester conflict", async () => {
  await assertBaseline();
  const f = localNarrativeFixture();
  const row = f.data.blocks[2].table.cells[3];
  row[0].text = "1";
  row[1].text = "과학";
  row[2].text = "가상 수학 A";
  assertUnresolved(await run(f), "SUBJECT_AMBIGUOUS");
  row[0].text = "·";
  const semantic = await analyzeLocalSemantic(
    JSON.stringify(f.data),
    JSON.stringify(f.proposedContext.courseContext),
  );
  const fields = semantic.gradeTables
    .find((t) => t.blockId === "p1-b2")
    .rows.find((r) => r.row === 3).fields;
  assert.equal(fields.subject.value, "가상 수학 A", "PREMISE: row still names the course");
  assert.notEqual(fields.semester.state, "value", "PREMISE: semester is unresolved");
  assertUnresolved(await run(f));
});
