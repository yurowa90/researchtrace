import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { ready } from "./trace-student-import-helper.mjs";

test("administrator candidate DTO supplies only the source metadata needed by the UI", async () => {
  const x = await ready();
  const { items } = await x.svc.studentFileSources(x.adminAcc, 2026);
  assert.deepEqual(items[0].source, {
    fingerprint: x.row(x.made[0]).value.fingerprint,
    name: x.made[0].name,
    path: x.row(x.made[0]).value.path,
    bytes: x.made[0].bytes.length,
  });
  for (const field of ["rootId", "configHash", "pathIds", "revision", "imported"])
    assert.equal(JSON.stringify(items).includes('"' + field + '"'), false);
});

test("administrator can construct an exact import solely from the candidate DTO", async () => {
  const x = await ready();
  const list = await x.svc.studentFileSources(x.adminAcc, 2026);
  const item = list.items[0];
  const result = await x.svc.importDriveFile(x.adminAcc, {
    requestId: randomUUID(),
    sourceId: item.sourceId,
    fingerprint: item.source?.fingerprint,
    studentId: item.studentId,
    year: list.year,
    mode: "exact",
  });
  assert.equal(result.saved, true);
  assert.equal((await x.attachments()).length, 1);
  assert.equal((await x.svc.studentFileSources(x.adminAcc, 2026)).items[0].status, "imported");
});

test("teacher and student never receive the enriched candidate DTO", async () => {
  const x = await ready();
  for (const actor of [x.t.account, x.st.account])
    await assert.rejects(() => x.svc.studentFileSources(actor, 2026), { status: 403 });
});

test("candidate DTO binds classification to the actual directory revision after registration", async () => {
  const x = await ready();
  const first = await x.svc.studentFileSources(x.adminAcc, 2026);
  assert.equal(first.directoryRevision, (await x.svc.directory()).revision);
  await x.f.register("추가가상학생", "student", { number: "20302", year: 2026 });
  const next = await x.svc.studentFileSources(x.adminAcc, 2026);
  assert.equal(next.directoryRevision, (await x.svc.directory()).revision);
  assert.ok(next.directoryRevision > first.directoryRevision);
});

test("administrator candidates do not offer a source already attached to an archived student", async () => {
  const x = await ready();
  await x.svc.importDriveFile(x.adminAcc, x.input());
  await x.graduate();
  const list = await x.svc.studentFileSources(x.adminAcc, 2026);
  assert.equal(list.items[0].status, "imported");
  assert.equal(list.items[0].studentId, undefined);
  assert.equal(list.counts.imported, 1);
  assert.equal(list.counts.no_student, 0);
});
