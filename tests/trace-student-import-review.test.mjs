import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Conflict } from "../lib/trace/model.ts";
import { ready, auditPrefix, sheetSnapshot } from "./trace-student-import-helper.mjs";
import { sourceFixture } from "./trace-student-source-fixture.mjs";

test("confirmed manual cannot redirect an exact source to another active same-year student", async () => {
  const x = await ready();
  const other = await x.f.register("다른가상학생", "student", { number: "20309" });
  const before = sheetSnapshot(x);
  let copies = 0;
  const copy = x.h.store.copySource;
  x.h.store.copySource = async (...args) => {
    copies++;
    return copy(...args);
  };
  await assert.rejects(
    () =>
      x.svc.importDriveFile(
        x.adminAcc,
        x.input(undefined, { mode: "manual", confirmed: true, studentId: other.student.id }),
      ),
    (error) => error.status === 409 && error.code === "NOT_EXACT",
  );
  assert.equal(copies, 0);
  assert.deepEqual(sheetSnapshot(x), before);
  assert.deepEqual(await x.attachments(), []);
  assert.deepEqual(await x.attachments(other.student), []);
  assert.equal(x.keys(auditPrefix).length, 0);
});

for (const action of ["list", "import"])
  test(`a real import between list pages reports Conflict rather than SCAN_INCOMPLETE for ${action}`, async () => {
    const x = await ready(120);
    const other = await x.f.register("가상학생2", "student", { number: "20302" });
    const list = x.h.store.studentFiles;
    let once = true,
      committed = false,
      pages = 0;
    x.h.store.studentFiles = async (actor, input) => {
      const result = await list(actor, input);
      if (input.action === "list") {
        pages++;
        if (once) {
          once = false;
          const saved = await x.svc.importDriveFile(
            x.adminAcc,
            x.input(x.made[1], { studentId: other.student.id }),
          );
          assert.equal(saved.saved, true);
          committed = true;
        }
      }
      return result;
    };
    await assert.rejects(
      () =>
        action === "list"
          ? x.svc.studentFileSources(x.adminAcc, 2026)
          : x.svc.importDriveFile(x.adminAcc, x.input()),
      (error) =>
        error instanceof Conflict && error.status === 409 && error.code !== "SCAN_INCOMPLETE",
    );
    assert.equal(committed, true);
    assert.ok(pages >= 4);
    assert.equal((await x.attachments(other.student)).length, 1);
    assert.deepEqual(await x.attachments(), []);
    assert.equal(x.copies().length, 1);
  });

test("scan tombstones stay missing and do not make a live same-number source duplicate", async () => {
  const x = await ready();
  const old = x.made[0];
  old.trashed = true;
  const live = x.pdf("20301 가상학생1.pdf");
  x.scan();
  assert.equal(x.row(old).value.present, false);
  const result = await x.svc.studentFileSources(x.adminAcc, 2026);
  assert.equal(result.items.find((i) => i.sourceId === old.id).status, "missing");
  assert.equal(result.items.find((i) => i.sourceId === live.id).status, "exact");
  assert.equal(result.counts.duplicate, 0);
  await assert.rejects(
    () => x.svc.importDriveFile(x.adminAcc, x.input(old)),
    (error) => error.status === 409,
  );
  assert.equal((await x.svc.importDriveFile(x.adminAcc, x.input(live))).saved, true);
});

test("direct-upload detach before any scan retains its blob and a nullable serialization epoch", async () => {
  const x = await sourceFixture();
  const student = await x.f.register("첫탐색전가상학생", "student", { number: "20301" });
  x.h.store.finalizeStudentFile = async (actor, input) =>
    x.call(actor, { ...input, action: "finalize" });
  const id = randomUUID(),
    bytes = new TextEncoder().encode("%PDF-synthetic-direct-upload");
  assert.deepEqual(await x.h.store.get("student-files-state"), {
    key: "student-files-state",
    revision: 0,
    value: null,
  });
  assert.equal(
    (
      await x.f.service.attach(
        x.f.admin.id,
        id,
        student.student.id,
        2026,
        "2026.pdf",
        bytes,
        "application/pdf",
      )
    ).saved,
    true,
  );
  const blobId = x.blobRow(id).driveId;
  const request = { requestId: randomUUID(), studentId: student.student.id, fileId: id };
  assert.equal((await x.f.service.detachFile(x.f.admin, request)).saved, true);
  assert.deepEqual((await x.h.store.get("student/" + student.student.id)).value.files, []);
  assert.equal(x.blobRow(id).driveId, blobId);
  assert.equal(x.h.files.get(blobId).trashed, false);
  assert.deepEqual(await x.h.store.getBlob(id), bytes);
  const state = await x.h.store.get("student-files-state");
  assert.equal(state.value, null);
  assert.equal(state.revision, 1);
  assert.deepEqual(await x.f.service.detachFile(x.f.admin, request), { saved: true });
  assert.equal((await x.h.store.get("student-files-state")).revision, 1);
  assert.equal(x.admin({ action: "scan-start", id: randomUUID(), year: 2026 }).status, "running");
});

test("a late direct-upload retry after detach cannot recreate the attachment through the durable commit ledger", async () => {
  const x = await ready();
  const id = randomUUID(),
    bytes = new Uint8Array(x.made[0].bytes);
  const attach = () =>
    x.svc.attach(x.adminAcc.id, id, x.st.student.id, 2026, "2026.pdf", bytes, "application/pdf");
  assert.equal((await attach()).saved, true);
  const blobId = x.blobRow(id).driveId;
  await x.svc.detachFile(x.adminAcc, {
    requestId: randomUUID(),
    studentId: x.st.student.id,
    fileId: id,
  });
  await assert.rejects(
    attach,
    (error) => error.status === 503 && error.message === "INVALID_STATE",
  );
  assert.deepEqual(await x.attachments(), []);
  assert.equal(x.blobRow(id).driveId, blobId);
  assert.equal(x.h.files.get(blobId).trashed, false);
});
