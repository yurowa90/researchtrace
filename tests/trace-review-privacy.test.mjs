import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";

test("student and student preview cannot discover raw PDFs or teacher-only analysis through school, history or prompt", async () => {
  const f = await fixture(),
    s = await f.register("synthetic-review-student"),
    t = await f.register("synthetic-review-teacher", "teacher");
  await f.group([t], [s]);
  const privateText = "SYNTHETIC_TEACHER_ONLY_REVIEW";
  await f.write(f.admin, s, "analysis", { body: privateText });
  await f.write(f.admin, s, "grades", { body: "SYNTHETIC_PRIVATE_GRADES" });
  await f.write(t, s, "feedback", {
    body: "학생에게 공개한 합성 피드백",
    feedbackPublication: "published",
  });
  let full = await f.service.view(f.admin, s.student.id),
    analysis = full.document.entries.find((e) => e.kind === "analysis");
  await f.write(f.admin, s, "analysis", {
    id: analysis.id,
    revision: 1,
    body: privateText + "_UPDATED",
  });
  const id = crypto.randomUUID();
  await f.service.attach(
    f.admin.id,
    id,
    s.student.id,
    2026,
    "SYNTHETIC_PRIVATE_RECORD.pdf",
    new TextEncoder().encode("%PDF-1.7\nSYNTHETIC_ONLY"),
    "application/pdf",
  );
  for (const view of [
    await f.service.view(s.account, s.student.id),
    await f.service.view(f.admin, s.student.id, "student"),
  ]) {
    assert.equal(view.document.files.length, 0);
    assert.deepEqual(
      view.document.entries.map((e) => e.kind),
      ["feedback"],
    );
    assert.equal(JSON.stringify(view).includes(privateText), false);
    assert.equal(JSON.stringify(view).includes("SYNTHETIC_PRIVATE_RECORD"), false);
  }
  f.store.reads = [];
  await assert.rejects(
    () => f.service.file(s.account, s.student.id, id),
    (e) => e.status === 404,
  );
  assert.equal(f.store.reads.length, 0);
  await assert.rejects(
    () => f.service.history(s.account, s.student.id, analysis.id, 1),
    (e) => e.status === 404,
  );
  await assert.rejects(() => f.service.prompt(s.account, s.student.id, [analysis.id]));
  assert.equal((await f.service.file(t.account, s.student.id, id)).file.id, id);
  assert.equal(
    (await f.service.view(t.account, s.student.id)).document.entries.some(
      (e) => e.kind === "analysis",
    ),
    true,
  );
});
