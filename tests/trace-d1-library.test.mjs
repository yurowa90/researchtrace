import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hash } from "../lib/trace/crypto.ts";
import { requireCitations, readableCitation } from "../lib/trace/library.ts";
import { libraryFixture } from "./trace-d1-library-fixture.mjs";

const status = (expected) => (error) => error.status === expected;
const file = (id, number = 1) => ({ action: "file", id, number });

test("D1 recursive scan discovers private candidates without publishing or copying them", async (t) => {
  const f = await libraryFixture(t);
  f.drive.folder("nested-folder");
  f.drive.add("nested-guide", { parentId: "nested-folder" });
  f.drive.add("root-guide");
  f.drive.add("shortcut-file", { mimeType: "application/vnd.google-apps.shortcut" });
  f.drive.add("native-document", { mimeType: "application/vnd.google-apps.document" });
  await f.scan();
  const admin = await f.rpc(f.admin, { action: "list" });
  assert.equal(admin.scan.status, "complete");
  assert.equal(admin.items.length, 3);
  assert.ok(admin.items.every((i) => !i.published));
  assert.equal(admin.items.find((i) => i.id === "native-document").supported, false);
  assert.equal(f.drive.copyCalls, 0);
  assert.deepEqual((await f.rpc(f.student, { action: "list" })).items, []);
  assert.deepEqual((await f.rpc(f.teacher, { action: "list" })).items, []);
  await assert.rejects(f.rpc(f.teacher, { action: "scan-start", id: randomUUID() }), status(403));
  await assert.rejects(f.rpc(f.admin, await f.input("native-document")), status(409));
});

test("D1 publication and immutable versions preserve audiences, perspectives and private binary bytes", async (t) => {
  const f = await libraryFixture(t),
    id = f.drive.add("public-guide");
  await f.scan();
  await f.publish(id, { audience: "teachers" });
  await assert.rejects(f.rpc(f.student, file(id)), status(404));
  assert.equal((await f.rpc(f.teacher, file(id))).number, 1);
  assert.equal((await f.rpc(f.admin, { action: "list", perspective: "student" })).items.length, 0);
  assert.equal(
    (await f.rpc(f.admin, { action: "list", perspective: "teacher:" + f.teacher.id })).items.length,
    1,
  );
  await assert.rejects(f.rpc(f.teacher, { action: "list", perspective: "student" }), status(403));
  const first = (await f.rpc(f.admin, file(id))).bytes;
  f.drive.change(id);
  await f.scan();
  assert.equal((await f.rpc(f.admin, { action: "list" })).items[0].changed, true);
  await f.publish(id);
  const second = await f.rpc(f.student, file(id, 2));
  assert.ok(second.bytes instanceof Uint8Array);
  assert.equal("base64" in second, false);
  assert.notDeepEqual(second.bytes, first);
  await assert.rejects(f.rpc(f.student, file(id, 1)), status(404));
  assert.deepEqual((await f.rpc(f.teacher, file(id, 1))).bytes, first);
  assert.equal("source" in second, false);
  assert.equal("fingerprint" in second, false);
  assert.equal(await hash(second.bytes), second.sha256);
  f.drive.files.delete(id);
  await f.scan();
  assert.equal((await f.rpc(f.admin, { action: "list" })).items[0].present, false);
  assert.deepEqual((await f.rpc(f.student, file(id, 2))).bytes, second.bytes);
});

test("D1 committed response loss is recovered by durable receipt without a second edition or Drive copy", async (t) => {
  const f = await libraryFixture(t),
    id = f.drive.add("receipt-guide");
  await f.scan();
  const input = await f.input(id);
  f.db.loseResponse = true;
  await assert.rejects(f.rpc(f.admin, input), status(503));
  assert.equal((await f.store.get("library/" + id)).value.latest, 1);
  await f.scan();
  assert.deepEqual(await f.rpc(f.admin, input), { saved: true, number: 1 });
  assert.equal(f.drive.copyCalls, 1);
  await assert.rejects(f.rpc(f.admin, { ...input, title: "changed request" }), status(409));
  await f.withdraw(id);
  await assert.rejects(f.rpc(f.admin, input), status(409));
});

for (const situation of [
  "source-changed",
  "source-shared",
  "copy-size",
  "copy-hash",
  "admin-disabled",
  "directory-changed",
])
  test("D1 publish refuses " + situation + " before metadata becomes visible", async (t) => {
    const f = await libraryFixture(t),
      id = f.drive.add("guarded-guide");
    await f.scan();
    const input = await f.input(id);
    if (situation === "source-changed") f.drive.duringCopy = () => f.drive.change(id);
    if (situation === "source-shared")
      f.drive.duringCopy = () => {
        f.drive.files.get(id).private = false;
      };
    if (situation === "copy-size") f.drive.copyResult = { bytes: 999 };
    if (situation === "copy-hash") f.drive.copyResult = { sha256: "invalid" };
    if (situation === "admin-disabled")
      f.drive.duringCopy = () =>
        f.mutate("account/" + f.admin.id, (a) => ({ ...a, active: false }));
    if (situation === "directory-changed")
      f.drive.duringCopy = () => f.mutate("directory", (d) => ({ ...d, maintenance: true }));
    await assert.rejects(f.rpc(f.admin, input));
    assert.equal((await f.store.get("library/" + id)).value.published, false);
    assert.equal((await f.store.get("library-version/" + id + "/1")).revision, 0);
  });

for (const situation of [
  "withdrawn",
  "student-disabled",
  "student-graduated",
  "credential-version",
  "copy-shared",
  "copy-edited",
  "mapping-edited",
])
  test("D1 download rejects mid-request " + situation, async (t) => {
    const f = await libraryFixture(t),
      id = f.drive.add("download-guide");
    await f.scan();
    await f.publish(id);
    f.drive.duringRead = async (copyId) => {
      if (situation === "withdrawn") await f.withdraw(id);
      if (situation === "student-disabled")
        await f.mutate("account/" + f.student.id, (a) => ({ ...a, active: false }));
      if (situation === "student-graduated")
        await f.mutate("directory", (d) => ({
          ...d,
          students: d.students.map((s) => ({ ...s, status: "graduated" })),
        }));
      if (situation === "credential-version")
        await f.mutate("account/" + f.student.id, (a) => ({ ...a, credentialVersion: 2 }));
      if (situation === "copy-shared") f.drive.files.get(copyId).private = false;
      if (situation === "copy-edited") f.drive.change(copyId);
      if (situation === "mapping-edited") {
        const edition = (await f.store.get("library-version/" + id + "/1")).value;
        await f.mutate("library-blob/" + edition.file.blobId, (b) => ({ ...b, size: 999 }));
      }
    };
    await assert.rejects(f.rpc(f.student, file(id)));
  });

test("D1 list uses bounded batched reads, opaque key cursors, and never reads denied editions", async (t) => {
  const f = await libraryFixture(t);
  const changes = [];
  for (let i = 0; i < 520; i++) {
    const id = "paging-" + String(i).padStart(4, "0");
    changes.push(
      {
        key: "library/" + id,
        revision: 0,
        value: { id, latest: 1, published: i >= 10, audience: i < 20 ? "teachers" : "school" },
      },
      {
        key: "library-version/" + id + "/1",
        revision: 0,
        value: {
          id,
          number: 1,
          title: "자료 " + i,
          audience: "school",
          category: "모집요강",
          admissionYear: 2027,
        },
      },
    );
  }
  for (let i = 0; i < changes.length; i += 80)
    await f.store.commit({ id: randomUUID(), changes: changes.slice(i, i + 80) });
  f.db.reads.length = 0;
  const first = await f.rpc(f.student, { action: "list" });
  assert.equal(first.items.length, 25);
  assert.equal(first.items[0].id, "paging-0020");
  assert.equal(first.nextCursor, "library/paging-0044");
  const editionReads = f.db.reads
    .filter((r) => r.query.includes("json_each"))
    .flatMap((r) => JSON.parse(r.bindings[0]));
  assert.equal(
    editionReads.some(
      (k) =>
        k.startsWith("library-version/paging-000") || k.startsWith("library-version/paging-001"),
    ),
    false,
  );
  const next = await f.rpc(f.student, { action: "list", cursor: first.nextCursor });
  assert.equal(next.items[0].id, "paging-0045");
  f.db.reads.length = 0;
  const unmatched = await f.rpc(f.student, { action: "list", query: "no-matching-title" });
  assert.equal(unmatched.items.length, 0);
  assert.equal(unmatched.nextCursor, "library/paging-0499");
  assert.ok(f.db.reads.length <= 23, "500 inspected items remain below Free D1 query limit");
  await assert.rejects(f.rpc(f.student, { action: "list", cursor: "account/admin-user" }));
});

test("D1 scan resumes persisted pages, handles cancelled jobs and blocks maintenance writes", async (t) => {
  const f = await libraryFixture(t);
  for (let i = 0; i < 23; i++) f.drive.add("scan-file-" + String(i).padStart(3, "0"));
  const id = randomUUID();
  await f.rpc(f.admin, { action: "scan-start", id });
  await assert.rejects(f.rpc(f.admin, { action: "scan-start", id: randomUUID() }), status(409));
  f.db.loseResponse = true;
  await assert.rejects(f.rpc(f.admin, { action: "scan-step", id }), status(503));
  assert.equal((await f.rpc(f.admin, { action: "scan-status", id })).done, 10);
  assert.equal((await f.rpc(f.admin, { action: "scan-step", id })).done, 20);
  assert.equal(f.drive.lists[1].pageToken, "10");
  assert.equal((await f.rpc(f.admin, { action: "scan-cancel", id })).status, "cancelled");
  assert.equal((await f.rpc(f.admin, { action: "scan-step", id })).status, "cancelled");
  await assert.rejects(f.rpc(f.admin, { action: "scan-status", id: randomUUID() }), status(404));
  await f.mutate("directory", (d) => ({ ...d, maintenance: true }));
  await assert.rejects(f.rpc(f.admin, { action: "scan-start", id: randomUUID() }), status(409));
  assert.equal((await f.rpc(f.admin, { action: "scan-status", id })).status, "cancelled");
});

test("D1 concurrent publishing uses CAS and permits at most one new immutable edition", async (t) => {
  const f = await libraryFixture(t),
    id = f.drive.add("concurrent-guide");
  await f.scan();
  const left = await f.input(id),
    right = await f.input(id);
  const results = await Promise.allSettled([f.rpc(f.admin, left), f.rpc(f.admin, right)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected" && r.reason.status === 409).length, 1);
  assert.equal((await f.store.get("library/" + id)).value.latest, 1);
  assert.equal((await f.store.get("library-version/" + id + "/2")).revision, 0);
});

test("D1 library citations remain compatible and publication revocation defeats a pending entry commit", async (t) => {
  const f = await libraryFixture(t),
    id = f.drive.add("citation-guide");
  await f.scan();
  await f.publish(id);
  const citation = { id, number: 1 };
  assert.equal((await readableCitation(f.store, f.student, citation)).title, "대학 공개자료");
  const guards = await requireCitations(f.store, f.student, [citation]);
  await f.withdraw(id);
  await assert.rejects(
    f.store.commit({
      id: randomUUID(),
      changes: [
        ...guards,
        { key: "entry/synthetic-entry", revision: 0, value: { references: [citation] } },
      ],
    }),
    status(409),
  );
  assert.equal(await readableCitation(f.store, f.student, citation), null);
  await assert.rejects(requireCitations(f.store, f.student, [citation]), status(404));
  assert.deepEqual(await requireCitations(f.store, f.student, [citation], [citation]), []);
});

test("D1 library supports a 15 MiB immutable binary without a base64 response", async (t) => {
  const f = await libraryFixture(t),
    bytes = new Uint8Array(15 * 1024 * 1024).fill(97);
  bytes.set(new TextEncoder().encode("%PDF-1.7\n"));
  const id = f.drive.add("large-pdf-guide", { bytes });
  await f.scan();
  await f.publish(id);
  const result = await f.rpc(f.student, file(id));
  assert.equal(result.bytes.length, bytes.length);
  assert.equal(result.sha256, await hash(bytes));
  assert.ok(result.bytes instanceof Uint8Array);
  assert.equal("base64" in result, false);
});

test("D1 library rejects stale credentials, graduated students and forged administrative perspectives", async (t) => {
  const f = await libraryFixture(t);
  await assert.rejects(
    f.rpc({ ...f.admin, credentialVersion: 2 }, { action: "list" }),
    status(403),
  );
  await assert.rejects(
    f.rpc(f.admin, { action: "scan-start", id: randomUUID(), perspective: "student" }),
    status(403),
  );
  await assert.rejects(
    f.rpc(f.admin, { action: "list", perspective: "teacher:" + f.student.id }),
    status(403),
  );
  await f.mutate("directory", (d) => ({
    ...d,
    students: d.students.map((s) => ({ ...s, status: "graduated" })),
  }));
  await assert.rejects(f.rpc(f.student, { action: "list" }), status(403));
});
