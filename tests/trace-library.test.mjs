import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { libraryFixture } from "./trace-library-fixture.mjs";
import { downloadBackup } from "../scripts/school-local-backup.mjs";
import { requireCitations, readableCitation } from "../lib/trace/library.ts";

test("Drive library scans nested files without publishing and applies school/teacher/preview ACLs", async () => {
  const { h, f, s, t, rpc, upload, scan, input } = await libraryFixture(),
    folder = h.folders.get("references").createFolder("2027"),
    source = upload("guide.pdf", folder);
  const shortcut = upload("shortcut.pdf");
  shortcut.mimeType = "application/vnd.google-apps.shortcut";
  scan();
  assert.equal(rpc(s.account, { action: "list" }).items.length, 0);
  const listed = rpc(f.admin, { action: "list" }).items;
  assert.equal(listed.length, 1);
  assert.equal(listed[0].number, 0);
  rpc(f.admin, input(source.id));
  assert.equal(rpc(s.account, { action: "list" }).items[0].number, 1);
  assert.equal(
    Buffer.from(
      rpc(s.account, { action: "file", id: source.id, number: 1 }).base64,
      "base64",
    ).toString(),
    "%PDF-reference-one",
  );
  rpc(f.admin, input(source.id, { audience: "teachers" }));
  assert.equal(rpc(s.account, { action: "list" }).items.length, 0);
  assert.throws(() => rpc(s.account, { action: "file", id: source.id, number: 1 }), /MISSING_FILE/);
  assert.equal(rpc(t.account, { action: "list" }).items.length, 1);
  assert.equal(rpc(f.admin, { action: "list", perspective: "student" }).items.length, 0);
  assert.throws(() => rpc(t.account, input(source.id)), /FORBIDDEN/);
  assert.equal(await readableCitation(h.store, s.account, { id: source.id, number: 1 }), null);
});
test("publication is immutable and lost responses reuse the same copy and version", async () => {
  const { h, f, s, rpc, upload, scan, input } = await libraryFixture(),
    source = upload();
  scan();
  const request = input(source.id);
  h.loseBatch();
  assert.throws(() => rpc(f.admin, request));
  scan();
  assert.equal(rpc(f.admin, request).number, 1);
  assert.equal([...h.files.values()].filter((f) => f.name.startsWith("trace-library-")).length, 1);
  source.bytes = Buffer.from("%PDF-reference-two");
  source.version = "2";
  scan();
  assert.equal(rpc(f.admin, { action: "list" }).items[0].changed, true);
  rpc(f.admin, input(source.id));
  assert.equal(rpc(s.account, { action: "detail", id: source.id, number: 1 }).number, 1);
  assert.equal(
    Buffer.from(
      rpc(s.account, { action: "file", id: source.id, number: 1 }).base64,
      "base64",
    ).toString(),
    "%PDF-reference-one",
  );
  await requireCitations(h.store, s.account, [{ id: source.id, number: 1 }]);
  const row = h.context.traceRead(h.config, "library/" + source.id);
  rpc(f.admin, {
    action: "withdraw",
    id: source.id,
    revision: row.revision,
    requestId: randomUUID(),
  });
  assert.equal(rpc(s.account, { action: "list" }).items.length, 0);
  await assert.rejects(
    () => requireCitations(h.store, s.account, [{ id: source.id, number: 1 }]),
    (e) => e.status === 404 && e.code === "CITATION_UNAVAILABLE",
  );
  assert.throws(() => rpc(s.account, { action: "file", id: source.id, number: 1 }), /MISSING_FILE/);
  assert.equal(rpc(f.admin, { action: "file", id: source.id, number: 1 }).number, 1);
});
test("reviewed files changed or moved before publish fail; removed sources do not delete published copies", async () => {
  const { h, f, s, rpc, upload, scan, input } = await libraryFixture(),
    source = upload();
  scan();
  const stale = input(source.id);
  source.version = "2";
  assert.throws(() => rpc(f.admin, stale), /CONFLICT/);
  scan();
  const moved = input(source.id);
  source.parent = "records";
  assert.throws(() => rpc(f.admin, moved));
  source.parent = "references";
  scan();
  rpc(f.admin, input(source.id));
  source.trashed = true;
  scan();
  assert.equal(rpc(f.admin, { action: "list" }).items[0].present, false);
  assert.equal(rpc(s.account, { action: "list" }).items.length, 1);
  assert.ok(rpc(s.account, { action: "file", id: source.id, number: 1 }).base64);
  const state = h.context.traceRead(h.config, "directory");
  state.value.maintenance = true;
  await h.store.commit({ id: randomUUID(), changes: [state] });
  assert.throws(() => rpc(f.admin, { action: "scan-start", id: randomUUID() }), /CONFLICT/);
});
test("library search and pagination only expose matching authorized published items", async () => {
  const { h, f, s, rpc, upload, scan, input } = await libraryFixture();
  for (let i = 0; i < 32; i++) upload("guide-" + i + ".pdf");
  scan();
  let page = rpc(f.admin, { action: "list" });
  assert.equal(page.items.length, 25);
  assert.ok(page.nextCursor);
  const all = [...page.items, ...rpc(f.admin, { action: "list", cursor: page.nextCursor }).items];
  assert.equal(all.length, 32);
  for (const item of all)
    rpc(
      f.admin,
      input(item.id, {
        title: "자료 " + item.source.name,
        admissionYear: item.id === all[0].id ? 2028 : 2027,
      }),
    );
  assert.equal(rpc(s.account, { action: "list", year: 2028 }).items.length, 1);
  assert.equal(rpc(s.account, { action: "list", query: "no-match" }).items.length, 0);
  assert.equal((await f.service.view(s.account, s.student.id)).references.length, 0);
  const large = upload("large.pdf");
  large.bytes = Buffer.alloc(20 * 1024 * 1024 + 1);
  scan();
  assert.throws(() => rpc(f.admin, input(large.id)), /CONFLICT/);
  h.files.get(all[0].id).shared = true;
  assert.throws(() => scan(), /PRIVATE_STORAGE_REQUIRED/);
});
test("library versions and independent files survive backup, local encryption and reconstruction without operating sources", async () => {
  const { h, f, s, rpc, upload, scan, input } = await libraryFixture(),
    source = upload();
  scan();
  rpc(f.admin, input(source.id));
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  const id = randomUUID(),
    call = (action) =>
      h.rpc("trace.backup", {
        id,
        action,
        actorId: f.admin.id,
        version: f.admin.credentialVersion,
      });
  call("start");
  let status;
  for (let i = 0; i < 300; i++) {
    status = call("step");
    if (status.status === "complete") break;
  }
  assert.equal(status.status, "complete");
  const job = h.context.traceRead(h.config, "backup/" + id).value;
  assert.equal(job.filesCopied, 1);
  const directory = await mkdtemp(join(tmpdir(), "trace-library-backup-"));
  try {
    const result = await downloadBackup({
      origin: "https://fixture.example.test",
      jobId: id,
      token: "fixture",
      key: randomBytes(32),
      directory,
      fetcher: async (_u, init) =>
        Response.json(
          h.rpc("trace.export", {
            ...JSON.parse(init.body),
            actorId: f.admin.id,
            version: f.admin.credentialVersion,
          }),
        ),
    });
    assert.equal(result.originals, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  h.forbidden.add(source.id);
  for (const file of h.files.values())
    if (file.name.startsWith("trace-library-")) h.forbidden.add(file.id);
  for (let i = 0; i < 300; i++) {
    status = call("rehearse");
    if (status.rehearsalStatus === "complete") break;
  }
  assert.equal(status.rehearsalStatus, "complete");
  const saved = h.context.traceRead(h.config, "backup/" + id).value,
    candidate = h.context.traceCandidate(h.config, saved);
  assert.notEqual(candidate.referencesFolderId, h.config.referencesFolderId);
  const version = h.context.traceRead(candidate, "library-version/" + source.id + "/1").value;
  const bytes = h.context
    .traceLibraryBlob(candidate, version.file.blobId)
    .file.getBlob()
    .getBytes();
  assert.equal(Buffer.from(bytes).toString(), "%PDF-reference-one");
  assert.equal(s.account.role, "student");
  const row = h.context.traceRead(candidate, "directory");
  row.value.maintenance = false;
  h.context.traceCommit(candidate, {
    id: randomUUID(),
    changes: [row, { key: "account/" + f.admin.id, revision: 0, value: f.admin }],
  });
  const local = (value) =>
    h.context.traceLibrary(candidate, {
      ...value,
      actorId: f.admin.id,
      version: f.admin.credentialVersion,
    });
  const fresh = h.folders
    .get(candidate.referencesFolderId)
    .createFile({ name: "new-guide.pdf", data: Buffer.from("%PDF-new-candidate") });
  const scanId = randomUUID();
  local({ action: "scan-start", id: scanId });
  let scanStatus;
  for (let i = 0; i < 100; i++) {
    scanStatus = local({ action: "scan-step", id: scanId });
    if (scanStatus.status === "complete") break;
  }
  assert.equal(scanStatus.status, "complete");
  const newRow = h.context.traceRead(candidate, "library/" + fresh.id);
  local({
    ...input(source.id),
    id: fresh.id,
    revision: newRow.revision,
    fingerprint: newRow.value.fingerprint,
  });
  assert.ok(local({ action: "file", id: fresh.id, number: 1 }).base64);
});

test("withdrawn citations remain editable but cannot be newly attached or raced into an entry", async () => {
  const { h, f, s, rpc, upload, scan, input } = await libraryFixture(),
    source = upload();
  scan();
  rpc(f.admin, input(source.id));
  const citation = { id: source.id, number: 1 };
  await f.write(s, s, "plan", { references: [citation] });
  const current = (await f.service.view(s.account, s.student.id)).document.entries[0];
  const withdraw = () => {
    const row = h.context.traceRead(h.config, "library/" + source.id);
    rpc(f.admin, {
      action: "withdraw",
      id: source.id,
      revision: row.revision,
      requestId: randomUUID(),
    });
  };
  withdraw();
  await f.write(s, s, "plan", {
    id: current.id,
    revision: current.revision,
    body: "공개 철회 후에도 내 기록 수정",
    references: [citation],
  });
  await assert.rejects(() => f.write(s, s, "activity", { references: [citation] }));
  rpc(f.admin, input(source.id));
  const nextCitation = { id: source.id, number: 2 },
    getMany = h.store.getMany;
  h.store.getMany = async (keys) => {
    const rows = await getMany(keys);
    if (keys.includes("library/" + source.id)) {
      h.store.getMany = getMany;
      withdraw();
    }
    return rows;
  };
  await assert.rejects(() => f.write(s, s, "activity", { references: [nextCitation] }), /CONFLICT/);
  h.store.getMany = getMany;
  assert.equal((await f.service.view(s.account, s.student.id)).document.entries.length, 1);
});
test("moving the entire references tree outside TRACE prevents published downloads", async () => {
  const { h, f, s, rpc, upload, scan, input } = await libraryFixture(),
    source = upload();
  scan();
  rpc(f.admin, input(source.id));
  h.files.get("references").parent = null;
  assert.throws(() => rpc(s.account, { action: "file", id: source.id, number: 1 }));
  h.files.get("references").parent = "root";
  assert.ok(rpc(s.account, { action: "file", id: source.id, number: 1 }).base64);
});

test("student originals reject shared or moved storage before creating any copy", async () => {
  const { h } = await libraryFixture(),
    bytes = new Uint8Array(Buffer.from("%PDF-private")),
    before = h.files.size;
  h.files.get("records").shared = true;
  await assert.rejects(() => h.store.putBlob(randomUUID(), bytes), /PRIVATE_STORAGE_REQUIRED/);
  assert.equal(h.files.size, before);
  h.files.get("records").shared = false;
  h.files.get("records").parent = null;
  await assert.rejects(() => h.store.putBlob(randomUUID(), bytes));
  assert.equal(h.files.size, before);
  h.files.get("records").parent = "root";
  const id = randomUUID();
  await h.store.putBlob(id, bytes);
  const blob = h.context.traceRead(h.config, id, "_trace_blobs").value;
  h.files.get(blob.driveId).shared = true;
  await assert.rejects(() => h.store.getBlob(id), /PRIVATE_STORAGE_REQUIRED/);
});
test("backup cannot start or resume after its folder leaves TRACE", async () => {
  const { h, f } = await libraryFixture();
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  const id = randomUUID(),
    call = (action) =>
      h.rpc("trace.backup", {
        id,
        action,
        actorId: f.admin.id,
        version: f.admin.credentialVersion,
      });
  h.files.get("backups").parent = null;
  assert.throws(() => call("start"));
  h.files.get("backups").parent = "root";
  call("start");
  h.files.get("backups").parent = null;
  assert.throws(() => call("step"));
});

test("overflow records stay private and inside TRACE on both write and read", async () => {
  const { h } = await libraryFixture(),
    value = { body: "x".repeat(40000) },
    id = randomUUID();
  h.files.get("results").shared = true;
  await assert.rejects(
    () => h.store.commit({ id, changes: [{ key: "overflow-check", revision: 0, value }] }),
    /PRIVATE_STORAGE_REQUIRED/,
  );
  h.files.get("results").shared = false;
  await h.store.commit({ id, changes: [{ key: "overflow-check", revision: 0, value }] });
  h.files.get("results").parent = null;
  await assert.rejects(() => h.store.get("overflow-check"));
  h.files.get("results").parent = "root";
  assert.equal((await h.store.get("overflow-check")).value.body.length, 40000);
});

test("the active workbook must remain private and inside TRACE for reads and writes", async () => {
  const { h } = await libraryFixture(),
    book = h.files.get(h.config.spreadsheetId);
  book.shared = true;
  await assert.rejects(() => h.store.get("directory"), /PRIVATE_STORAGE_REQUIRED/);
  await assert.rejects(
    () => h.store.commit({ id: randomUUID(), changes: [{ key: "probe", revision: 0, value: 1 }] }),
    /PRIVATE_STORAGE_REQUIRED/,
  );
  book.shared = false;
  book.parent = null;
  await assert.rejects(() => h.store.get("directory"));
  book.parent = "root";
  assert.ok((await h.store.get("directory")).value);
});
