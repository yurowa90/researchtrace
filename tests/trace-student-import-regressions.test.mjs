import test from "node:test";
import assert from "node:assert/strict";
import { ready, auditPrefix } from "./trace-student-import-helper.mjs";

test("exact classification cannot be redirected to another same-year active student", async () => {
  const x = await ready();
  const other = await x.f.register("다른가상학생", "student", { number: "20309" });
  await assert.rejects(
    () => x.svc.importDriveFile(x.adminAcc, x.input(undefined, { studentId: other.student.id })),
    (error) => error.status === 409 && error.code === "NOT_EXACT",
  );
  assert.deepEqual(await x.attachments(), []);
  assert.deepEqual(await x.attachments(other.student), []);
  assert.equal(x.copies().length, 0);
  assert.equal(x.keys(auditPrefix).length, 0);
});

test("a target entry saved during copy is preserved and makes attachment finalization conflict", async () => {
  const x = await ready();
  const copy = x.h.store.copySource;
  x.h.store.copySource = async (...args) => {
    const result = await copy(...args);
    await x.f.write(x.adminAcc, x.st, "analysis");
    return result;
  };
  await assert.rejects(
    () => x.svc.importDriveFile(x.adminAcc, x.input()),
    (error) => error.status === 409,
  );
  const view = await x.svc.view(x.adminAcc, x.st.student.id);
  assert.equal(view.document.entries.length, 1);
  assert.equal(view.document.entries[0].kind, "analysis");
  assert.equal(view.document.entries[0].body, "가설을 세우고 자료를 비교한다.");
  assert.deepEqual(view.document.files, []);
  assert.equal(x.copies().length, 1);
  assert.equal(x.keys(auditPrefix).length, 0);
});
