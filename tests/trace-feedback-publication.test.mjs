import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";

async function setup() {
  const f = await fixture();
  const s = await f.register("portfolio-student");
  const t = await f.register("portfolio-teacher", "teacher");
  const other = await f.register("portfolio-other", "teacher");
  await f.group([t, other], [s]);
  const id = crypto.randomUUID();
  const view = (who) => f.service.view(who.account || who, s.student.id);
  const edit = (revision, publication) =>
    f.write(t, s, "feedback", { id, revision, feedbackPublication: publication });
  return { ...f, s, t, other, id, view, edit };
}

test("new feedback is a private draft; only author and administrator can see it", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", {}, f.id);
  for (const who of [f.s, f.other]) assert.deepEqual((await f.view(who)).document.entries, []);
  for (const who of [f.t, f.admin])
    assert.equal((await f.view(who)).document.entries[0].feedbackPublication, "draft");
});

test("explicit publication and withdrawal preserve history without exposing withdrawn versions", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", {}, f.id);
  await f.edit(1, "published");
  assert.equal((await f.view(f.s)).document.entries.length, 1);
  await f.edit(2, "withdrawn");
  assert.deepEqual((await f.view(f.s)).document.entries, []);
  await assert.rejects(
    () => f.service.history(f.s.account, f.s.student.id, f.id, 2),
    (e) => e.status === 404,
  );
});

test("private feedback changes do not alter the student response or its revision", async () => {
  const f = await setup();
  await f.write(f.s, f.s, "plan");
  const before = await f.view(f.s);
  await f.write(f.t, f.s, "feedback", {}, f.id);
  assert.deepEqual(await f.view(f.s), before);
});

test("publication state on a student record is rejected without persisting a record", async () => {
  const f = await setup();
  await assert.rejects(
    () => f.write(f.s, f.s, "plan", { feedbackPublication: "published" }),
    (e) => e.status === 400 || e.name === "ZodError",
  );
  assert.deepEqual((await f.view(f.s)).document.entries, []);
});

test("portfolio includes all public pages and excludes private teacher material", async () => {
  const f = await setup();
  for (let i = 0; i < 31; i++) await f.write(f.s, f.s, "activity");
  await f.write(f.t, f.s, "feedback", {}, f.id);
  await f.write(f.t, f.s, "counseling");
  await f.write(f.admin, f.s, "analysis");
  const out = await f.service.portfolio(f.s.account, f.s.student.id);
  assert.equal(out.entries.length, 31);
  for (const forbidden of ["authorId", "sharedWith", "feedbackPublication", "files", "accountId"])
    assert.ok(!JSON.stringify(out).includes('"' + forbidden + '"'));
  assert.ok(out.sourceVersion);
  assert.ok(Number.isFinite(Date.parse(out.generatedAt)));
});

test("prompt rejects a summary and body publication mismatch", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", {}, f.id);
  for (const row of f.store.rows.values()) {
    if (row.value?.id === f.id) row.value.feedbackPublication = "draft";
    for (const entry of row.value?.entries || [])
      if (entry.id === f.id) entry.feedbackPublication = "published";
  }
  await assert.rejects(
    () => f.service.prompt(f.s.account, f.s.student.id, [f.id]),
    (e) => e.status === 409,
  );
});
