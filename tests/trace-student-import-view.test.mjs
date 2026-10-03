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
