import test from "node:test";
import assert from "node:assert/strict";
import { D1Blobs } from "../lib/trace/d1-blobs.ts";
import { D1Store } from "../lib/trace/d1-store.ts";
import { hash } from "../lib/trace/crypto.ts";
import { SQLiteD1 } from "./trace-d1-fixture.mjs";
import { fixture } from "./trace-fixture.mjs";
import { driveFixture, pdfBytes } from "./trace-drive-fixture.mjs";

async function setup(t) {
  const db = new SQLiteD1(),
    d = driveFixture();
  t.after(() => db.close());
  let blobs;
  const store = new D1Store(db, {
    putBlob: (...a) => blobs.putBlob(...a),
    getBlob: (...a) => blobs.getBlob(...a),
  });
  blobs = new D1Blobs(store, () => d.drive);
  return { ...(await fixture(store)), db, drive: d, blobs };
}
test("15MB student PDF travels through D1 metadata and raw private Drive with matching hash", async (t) => {
  const f = await setup(t),
    s = await f.register("synthetic-record-student"),
    teacher = await f.register("synthetic-record-teacher", "teacher");
  await f.group([teacher], [s]);
  const bytes = new Uint8Array(15_000_000).fill(32);
  bytes.set(pdfBytes);
  const id = crypto.randomUUID();
  await f.service.attach(
    f.admin.id,
    id,
    s.student.id,
    2026,
    "가상-학생부.pdf",
    bytes,
    "application/pdf",
  );
  const result = await f.service.file(teacher.account, s.student.id, id);
  assert.equal(result.bytes.length, 15_000_000);
  assert.equal(await hash(result.bytes), await hash(bytes));
  const mapping = (await f.store.get("blob/" + id)).value;
  assert.ok(mapping.id.startsWith("uploaded-file-"));
  const doc = (await f.store.get("student/" + s.student.id)).value;
  assert.equal(doc.files[0].blobId, id);
  assert.equal(doc.files[0].sha256, mapping.sha256);
  assert.ok(
    f.drive.requests
      .filter((r) => r.init.method === "PUT")
      .every((r) => r.init.body instanceof Uint8Array),
  );
  const uploads = f.drive.requests.filter((r) => r.init.method === "PUT").length;
  await f.service.attach(
    f.admin.id,
    id,
    s.student.id,
    2026,
    "가상-학생부.pdf",
    bytes,
    "application/pdf",
  );
  assert.equal(f.drive.requests.filter((r) => r.init.method === "PUT").length, uploads);
  const unauthorized = await f.register("synthetic-other-teacher", "teacher");
  await assert.rejects(
    () => f.service.file(unauthorized.account, s.student.id, id),
    (e) => e.status === 404,
  );
});
test("D1 pinning tolerates a committed response loss without another Drive upload", async (t) => {
  const f = await setup(t),
    id = crypto.randomUUID();
  f.db.loseResponse = true;
  const result = await f.blobs.putBlob(id, pdfBytes, "application/pdf");
  assert.equal(result.sha256, await hash(pdfBytes));
  assert.equal(f.drive.requests.filter((r) => r.init.method === "PUT").length, 1);
  assert.deepEqual(await f.blobs.getBlob(id), pdfBytes);
  await assert.rejects(
    () => f.blobs.putBlob(id, new TextEncoder().encode("%PDF-different"), "application/pdf"),
    (e) => e.status === 409,
  );
});
test("failed D1 pinning keeps the private immutable upload reusable by the same request", async (t) => {
  const f = await setup(t),
    id = crypto.randomUUID();
  f.db.failAt = 1;
  await assert.rejects(
    () => f.blobs.putBlob(id, pdfBytes, "application/pdf"),
    (e) => e.status === 503,
  );
  assert.equal((await f.store.get("blob/" + id)).value, null);
  f.db.failAt = -1;
  await f.blobs.putBlob(id, pdfBytes, "application/pdf");
  assert.equal(f.drive.requests.filter((r) => r.init.method === "PUT").length, 1);
});
test("concurrent identical uploads converge on one D1 pin and conflicting bytes cannot replace it", async (t) => {
  const f = await setup(t),
    id = crypto.randomUUID(),
    drive = f.drive;
  // Same bytes may have more than one immutable physical copy, as Drive has no
  // appProperties unique constraint. The D1 CAS remains the attachment authority.
  const values = await Promise.allSettled([
    f.blobs.putBlob(id, pdfBytes, "application/pdf"),
    f.blobs.putBlob(id, pdfBytes, "application/pdf"),
  ]);
  assert.ok(values.some((v) => v.status === "fulfilled"));
  assert.deepEqual(await f.blobs.getBlob(id), pdfBytes);
  const pinned = (await f.store.get("blob/" + id)).value.id;
  drive.files.get(pinned).shared = true;
  await assert.rejects(
    () => f.blobs.getBlob(id),
    (e) => e.status === 403,
  );
});
test("student file bytes are withheld when group assignment is revoked during Drive download", async (t) => {
  const f = await setup(t),
    s = await f.register("synthetic-race-student"),
    teacher = await f.register("synthetic-race-teacher", "teacher");
  await f.group([teacher], [s]);
  const id = crypto.randomUUID();
  await f.service.attach(
    f.admin.id,
    id,
    s.student.id,
    2026,
    "가상.pdf",
    pdfBytes,
    "application/pdf",
  );
  const original = f.store.getBlob.bind(f.store);
  f.store.getBlob = async (blobId) => {
    const bytes = await original(blobId);
    const d = await f.store.get("directory");
    await f.store.commit({
      id: crypto.randomUUID(),
      changes: [{ key: d.key, revision: d.revision, value: { ...d.value, groups: [] } }],
    });
    return bytes;
  };
  await assert.rejects(
    () => f.service.file(teacher.account, s.student.id, id),
    (e) => e.status === 409,
  );
});

test("a request-local Drive budget is shared by methods and isolated from the next request", async () => {
  const d = driveFixture(),
    first = d.drive.forRequest(10);
  await first.getSourceMetadata("source-file-0001");
  assert.equal(d.requests.length, 6);
  await assert.rejects(
    () => first.getSourceMetadata("source-file-0001"),
    (e) => e.code === "UNAVAILABLE",
  );
  assert.equal(d.requests.length, 10);
  await assert.rejects(
    () => first.readFile("source-file-0001"),
    (e) => e.code === "UNAVAILABLE",
  );
  assert.equal(d.requests.length, 10);
  await d.drive.forRequest(10).getSourceMetadata("source-file-0001");
  assert.equal(d.requests.length, 16);
});
