import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { traceHarness } from "./trace-script-harness.mjs";
import { fixture } from "./trace-fixture.mjs";
import { downloadBackup, verifyLocal } from "../scripts/school-local-backup.mjs";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SchoolAuth } from "../lib/trace/auth.ts";
import { SchoolService } from "../lib/trace/service.ts";
import { validateRecovery } from "../lib/trace/recovery.ts";
import { encrypt, hash, randomKey } from "../lib/trace/crypto.ts";
import { readFileSync } from "node:fs";
import {
  ALIAS_REUSE_CASE,
  LINK_VIOLATION_CASES,
  enrollment,
  injectDirectoryCase,
  seedIdStudent,
} from "./trace-id-student-fixture.mjs";

test("signed v2 binds the school and atomic revisions survive a lost response", async () => {
  const h = traceHarness(),
    id = randomUUID(),
    request = {
      id,
      changes: [
        { key: "directory", revision: 0, value: { name: "school" } },
        { key: "entry/student01/entry001", revision: 0, value: { body: "text" } },
      ],
    };
  assert.equal(
    h.send("trace.get", { key: "directory" }, { storageId: "another-school" }).code,
    "WRONG_SCHOOL",
  );
  h.failBatch();
  assert.equal(h.send("trace.commit", request).ok, false);
  assert.equal((await h.store.get("directory")).value, null);
  h.loseBatch();
  assert.equal(h.send("trace.commit", request).ok, false);
  assert.equal(h.send("trace.commit", request).ok, true);
  assert.equal((await h.store.get("directory")).revision, 1);
  assert.equal(
    h.send("trace.commit", {
      id: randomUUID(),
      changes: [{ key: "directory", revision: 0, value: {} }],
    }).code,
    "CONFLICT",
  );
});
test("new rows at a sheet boundary extend by exactly the necessary count", async () => {
  const h = traceHarness(),
    sheet = h.books.get(h.config.spreadsheetId).getSheetByName("_trace_documents");
  sheet.max = 1;
  await h.store.commit({
    id: randomUUID(),
    changes: [
      { key: "directory", revision: 0, value: {} },
      { key: "archive-index", revision: 0, value: [] },
    ],
  });
  assert.equal(sheet.max, 3);
});
test("partitioned lookups do not put account credentials or histories into main directory tab", async () => {
  const h = traceHarness(),
    f = await fixture(h.store),
    s = await f.register("student");
  await f.write(s, s);
  const main = h.books.get(h.config.spreadsheetId).getSheetByName("_trace_documents");
  assert.equal(
    main.cells.some((r) => r[0].startsWith("account/")),
    false,
  );
  assert.equal(
    main.cells.some((r) => r[0].startsWith("entry/")),
    false,
  );
  assert.equal((await f.service.view(s.account, s.student.id)).document.entries.length, 1);
});
test("existing blob retries verify missing, relocated and corrupted originals", async () => {
  const h = traceHarness(),
    id = randomUUID(),
    bytes = new TextEncoder().encode("%PDF-fixture");
  await h.store.putBlob(id, bytes);
  const metadata = h.context.traceRead(h.config, id, "_trace_blobs").value,
    f = h.files.get(metadata.driveId);
  f.bytes[6] = 1;
  await assert.rejects(() => h.store.putBlob(id, bytes), /HASH_MISMATCH/);
  f.bytes = Buffer.from(bytes);
  f.parent = "backups";
  await assert.rejects(() => h.store.putBlob(id, bytes), /INVALID_STATE/);
  h.files.delete(f.id);
  await assert.rejects(() => h.store.putBlob(id, bytes));
});

async function backupFixture() {
  const h = traceHarness(),
    f = await fixture(h.store),
    s = await f.register("student"),
    t = await f.register("teacher", "teacher");
  await f.group([t], [s]);
  await f.write(s, s);
  await f.write(t, s, "counseling");
  const bytes = new TextEncoder().encode("%PDF-independent-original"),
    fileId = randomUUID();
  await f.service.attach(
    f.admin.id,
    fileId,
    s.student.id,
    2026,
    "masked.pdf",
    bytes,
    "application/pdf",
  );
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  const id = randomUUID(),
    call = (action) =>
      h.rpc("trace.backup", {
        id,
        action,
        actorId: f.admin.id,
        version: f.admin.credentialVersion,
      });
  return { h, f, s, t, id, call };
}
test("backup start, cancel and restart status are durable and cancellation is idempotent", async () => {
  const { f, id, call } = await backupFixture();
  const first = call("start");
  assert.equal(call("start").id, id);
  assert.equal((await f.service.directory()).value.backupId, id);
  assert.equal(call("cancel").status, "cancelled");
  assert.equal(call("cancel").status, "cancelled");
  assert.equal((await f.service.directory()).value.backupId, undefined);
  assert.ok(first.folderUrl);
});
test("backup rejects explicitly shared destination folder before writing student data", async () => {
  const { h, id, call } = await backupFixture();
  const existing = h.folders.get("backups").createFolder("trace-backup-" + id);
  existing.shared = true;
  assert.throws(() => call("start"), /PRIVATE_STORAGE_REQUIRED/);
  assert.equal([...h.files.values()].filter((f) => f.parent === existing.id).length, 0);
});
test("independent backup resumes and restore drill works with all operating original and overflow reads forbidden", async () => {
  const { h, f, call } = await backupFixture();
  call("start");
  let state;
  for (let i = 0; i < 100; i++) {
    state = call("step");
    if (state.status === "complete") break;
  }
  assert.equal(state.status, "complete");
  const job = h.context.traceRead(h.config, "backup/" + state.id).value;
  for (const part of job.pages.flatMap((page) => JSON.parse(h.files.get(page.id).bytes))) {
    const text = h.files.get(part.id).bytes.toString("utf8");
    assert.equal(
      /credentialHash|identityHash|schoolKeyHash|secure-result|pending\//.test(text),
      false,
    );
  }
  for (const file of h.files.values())
    if (file.parent === "records" || file.parent === "results") h.forbidden.add(file.id);
  for (let i = 0; i < 200; i++) {
    state = call("rehearse");
    if (state.rehearsalStatus === "complete") break;
  }
  assert.equal(state.rehearsalStatus, "complete");
  assert.ok(state.rehearsalUrl);
  const verified = [...h.files.values()].find((x) => x.name === "VERIFIED.json");
  assert.equal(JSON.parse(verified.bytes).graphVerified, true);
  assert.equal((await f.service.directory()).value.maintenance, true);
});
test("restore refuses a validly hashed backup whose student index references a missing entry", async () => {
  const { h, call } = await backupFixture();
  const source = h.books.get(h.config.spreadsheetId);
  for (const sheet of source.sheets.values())
    for (const row of sheet.cells) if (row[0]?.startsWith("entry/")) row[2] = "null";
  call("start");
  let state;
  for (let i = 0; i < 100; i++) {
    state = call("step");
    if (state.status === "complete") break;
  }
  assert.equal(state.status, "complete");
  let failed = false;
  for (let i = 0; i < 200; i++) {
    try {
      state = call("rehearse");
    } catch {
      failed = true;
      break;
    }
    if (state.rehearsalStatus === "complete") break;
  }
  assert.equal(failed, true);
  assert.equal(
    [...h.files.values()].some((x) => x.name === "VERIFIED.json"),
    false,
  );
});
test("restore refuses a corrupted independent file copy", async () => {
  const { h, call } = await backupFixture();
  call("start");
  let state;
  for (let i = 0; i < 100; i++) {
    state = call("step");
    if (state.status === "complete") break;
  }
  const original = [...h.files.values()].find(
    (x) => x.name.startsWith("original-") && !x.name.endsWith(".json"),
  );
  assert.ok(original);
  original.bytes[8] ^= 1;
  let failed = false;
  for (let i = 0; i < 200; i++) {
    try {
      state = call("rehearse");
    } catch {
      failed = true;
      break;
    }
    if (state.rehearsalStatus === "complete") break;
  }
  assert.equal(failed, true);
});
test("local encrypted backup survives response interruption, resumes and verifies every manifest and original", async () => {
  const { h, f, call, id } = await backupFixture();
  call("start");
  let state;
  for (let i = 0; i < 100; i++) {
    state = call("step");
    if (state.status === "complete") break;
  }
  const key = randomBytes(32),
    directory = await mkdtemp(join(tmpdir(), "trace-encrypted-"));
  let downloads = 0,
    interrupt = true;
  const fetcher = async (_url, init) => {
    const input = JSON.parse(init.body);
    if (input.action === "file" && ++downloads === 3 && interrupt) throw Error("interrupted");
    return Response.json(
      h.rpc("trace.export", { ...input, actorId: f.admin.id, version: f.admin.credentialVersion }),
    );
  };
  try {
    const options = {
      origin: "https://fixture.example.test",
      jobId: id,
      token: "fixture-token",
      key,
      directory,
      fetcher,
    };
    await assert.rejects(() => downloadBackup(options));
    interrupt = false;
    const result = await downloadBackup(options);
    assert.equal(result.hashesVerified, true);
    assert.equal(result.originals, 1);
    await assert.rejects(() => verifyLocal(directory, randomBytes(32)));
    const index = join(directory, "index.trace.enc"),
      bytes = await readFile(index);
    bytes[bytes.length - 1] ^= 1;
    await writeFile(index, bytes);
    await assert.rejects(() => verifyLocal(directory, key));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
test("reconstructed partitions plus protected auth recovery can start new sessions and retain student ACLs", async () => {
  const { h, f, s, call, id } = await backupFixture();
  call("start");
  let state;
  for (let i = 0; i < 100; i++) {
    state = call("step");
    if (state.status === "complete") break;
  }
  for (let i = 0; i < 250; i++) {
    state = call("rehearse");
    if (state.rehearsalStatus === "complete") break;
  }
  assert.equal(state.rehearsalStatus, "complete");
  const key = randomKey(),
    part = h.rpc("trace.recovery", {
      actorId: f.admin.id,
      version: f.admin.credentialVersion,
      cursor: 2,
    }),
    envelope = await encrypt(key, {
      format: "TRACE-auth-part-v1",
      storageId: h.config.spreadsheetId,
      authSecret: f.secret,
      cursor: 2,
      ...part,
    }),
    recovery = await validateRecovery([envelope], key);
  assert.equal(
    h.rpc("trace.restoreAuth", {
      id,
      actorId: f.admin.id,
      version: f.admin.credentialVersion,
      rows: recovery.rows,
      page: 0,
      directoryDigest: recovery.directoryDigest,
      digest: await hash(JSON.stringify([envelope])),
      final: true,
    }).complete,
    true,
  );
  const job = h.context.traceRead(h.config, "backup/" + id).value,
    candidate = h.context.traceCandidate(h.config, job);
  assert.equal(
    h.context.traceRead(candidate, "subject/" + (await hash(f.adminIdentity.sub))).value.accountId,
    f.admin.id,
  );
  const store = {
    ...h.store,
    get: async (key) => structuredClone(h.context.traceRead(candidate, key)),
    getMany: async (keys) =>
      keys.map((key) => structuredClone(h.context.traceRead(candidate, key))),
    commit: async (value) => {
      h.context.traceCommit(candidate, value);
    },
  };
  const auth = new SchoolAuth(store, f.secret),
    service = new SchoolService(store, f.secret);
  await assert.rejects(() => auth.session(f.adminToken));
  const pending = await auth.createPending(
      { sub: "student-recovered", email: s.account.email },
      "student",
    ),
    token = await auth.finish(pending, {
      name: s.account.name,
      number: s.student.number,
      birthDate: "2010-01-02",
      key: s.key,
    }),
    actor = await auth.session(token),
    view = await service.view(actor, s.student.id);
  assert.equal(view.document.entries.length, 1);
  assert.equal(view.document.entries[0].kind, "plan");
  assert.equal(view.students.length, 1);
  assert.equal(h.config.spreadsheetId, "school-spreadsheet-0001");
});

test("restore rejects a missing intermediate history revision", async () => {
  const { h, f, s, call } = await backupFixture();
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: false });
  const entry = (await f.service.view(s.account, s.student.id)).document.entries[0];
  await f.write(s, s, "plan", { id: entry.id, revision: 1, body: "second" });
  await f.write(s, s, "plan", { id: entry.id, revision: 2, body: "third" });
  const row = await h.store.get("history/" + s.student.id + "/" + entry.id + "/1");
  await h.store.commit({
    id: randomUUID(),
    changes: [{ key: row.key, revision: row.revision, value: null }],
  });
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  call("start");
  let state;
  for (let i = 0; i < 100; i++) {
    state = call("step");
    if (state.status === "complete") break;
  }
  let failure;
  for (let i = 0; i < 250; i++) {
    try {
      state = call("rehearse");
    } catch (e) {
      failure = e;
      break;
    }
    if (state.rehearsalStatus === "complete") break;
  }
  assert.ok(failure);
  assert.equal(
    [...h.files.values()].some((f) => f.name === "VERIFIED.json"),
    false,
  );
});
test("restore refuses individually shared PDF copies and backup roots moved outside TRACE", async () => {
  const { h, call } = await backupFixture();
  call("start");
  let state;
  for (let i = 0; i < 100; i++) {
    state = call("step");
    if (state.status === "complete") break;
  }
  const original = [...h.files.values()].find(
    (f) => f.name.startsWith("original-") && !f.name.endsWith(".json"),
  );
  original.shared = true;
  let failure;
  for (let i = 0; i < 250; i++) {
    try {
      state = call("rehearse");
    } catch (e) {
      failure = e;
      break;
    }
    if (state.rehearsalStatus === "complete") break;
  }
  assert.match(String(failure), /PRIVATE_STORAGE_REQUIRED/);
  original.shared = false;
  for (let i = 0; i < 250; i++) {
    state = call("rehearse");
    if (state.rehearsalStatus === "complete") break;
  }
  const job = h.context.traceRead(h.config, "backup/" + state.id).value;
  h.folders.get(job.folderId).parent = "records";
  assert.throws(() => h.context.traceCandidate(h.config, job), /INVALID_STATE/);
});
test("auth recovery cannot apply newer all-student permissions to an older snapshot", async () => {
  const { h, f, t, call, id } = await backupFixture();
  call("start");
  let state;
  for (let i = 0; i < 100; i++) {
    state = call("step");
    if (state.status === "complete") break;
  }
  for (let i = 0; i < 250; i++) {
    state = call("rehearse");
    if (state.rehearsalStatus === "complete") break;
  }
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: false });
  await f.service.write(f.admin.id, randomUUID(), "account", {
    id: t.account.id,
    allStudents: true,
  });
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  const key = randomKey(),
    part = {
      format: "TRACE-auth-part-v1",
      storageId: h.config.spreadsheetId,
      authSecret: f.secret,
      cursor: 2,
      ...h.rpc("trace.recovery", {
        actorId: f.admin.id,
        version: f.admin.credentialVersion,
        cursor: 2,
      }),
    },
    envelope = await encrypt(key, part),
    recovery = await validateRecovery([envelope], key);
  const fingerprint = await hash(JSON.stringify([envelope]));
  assert.throws(
    () =>
      h.rpc("trace.restoreAuth", {
        id,
        actorId: f.admin.id,
        version: f.admin.credentialVersion,
        rows: recovery.rows,
        page: 0,
        directoryDigest: recovery.directoryDigest,
        digest: fingerprint,
        final: true,
      }),
    /INVALID_STATE/,
  );
});

test("Google backup includes teacher-only review metadata without exposing it to students", async () => {
  const { h, f, s, call } = await backupFixture(),
    sid = s.student.id;
  const records = [
    {
      key: "review-data/" + sid,
      value: {
        format: "TRACE-review-data-v1",
        sourceLabel: "SYNTHETIC_ONLY",
        grades: [],
        attendance: [],
        activities: [],
      },
    },
    { key: "review-data-history/" + sid + "/1", value: { sourceLabel: "SYNTHETIC_PREVIOUS" } },
    { key: "review-board/" + sid, value: { evaluations: [], comments: [] } },
    { key: "review-benchmarks", value: [] },
    { key: "review-map/" + sid, value: { layers: [{ note: "SYNTHETIC_MAP" }], comments: [] } },
    { key: "review-map-history/" + sid + "/1", value: { layers: [], comments: [] } },
  ];
  await f.store.commit({ id: randomUUID(), changes: records.map((r) => ({ ...r, revision: 0 })) });
  let state = call("start");
  for (let i = 0; i < 200 && state.status !== "complete"; i++) state = call("step");
  assert.equal(state.status, "complete");
  for (let i = 0; i < 200 && state.rehearsalStatus !== "complete"; i++) state = call("rehearse");
  assert.equal(state.rehearsalStatus, "complete");
  const job = h.context.traceRead(h.config, "backup/" + state.id).value,
    candidate = h.context.traceCandidate(h.config, job);
  for (const record of records)
    assert.equal(
      JSON.stringify(h.context.traceRead(candidate, record.key).value),
      JSON.stringify(record.value),
    );
  const studentView = JSON.stringify(await f.service.view(s.account, s.student.id));
  assert.equal(studentView.includes("review-data"), false);
  assert.equal(studentView.includes("SYNTHETIC_ONLY"), false);
});

test("Google trusted restore revisions preserve new rows but cannot overwrite existing rows or tombstones", async () => {
  const h = traceHarness(),
    request = {
      id: randomUUID(),
      changes: [
        {
          key: "review-data/synthetic-student",
          revision: 0,
          restoreRevision: 7,
          value: { sourceVersion: "v7" },
        },
      ],
    };
  h.loseBatch();
  assert.equal(h.send("trace.commit", request).ok, false);
  assert.equal(h.send("trace.commit", request).ok, true);
  assert.equal((await h.store.get("review-data/synthetic-student")).revision, 7);
  await h.store.commit({
    id: randomUUID(),
    changes: [
      { key: "review-data/synthetic-student", revision: 7, value: { sourceVersion: "v8" } },
    ],
  });
  assert.equal(h.send("trace.commit", request).ok, true);
  assert.equal((await h.store.get("review-data/synthetic-student")).revision, 8);
  assert.equal(
    h.send("trace.commit", {
      id: randomUUID(),
      changes: [
        {
          key: "review-data/synthetic-student",
          revision: 0,
          restoreRevision: 9,
          value: "overwrite",
        },
      ],
    }).code,
    "CONFLICT",
  );
  for (const change of [
    { key: "synthetic/new", revision: 1, restoreRevision: 7, value: 1 },
    { key: "synthetic/new", revision: 0, restoreRevision: 7 },
    ...[null, 0, -1, 1.5, "7", Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1].map(
      (restoreRevision) => ({ key: "synthetic/new", revision: 0, restoreRevision, value: 1 }),
    ),
  ])
    assert.equal(
      h.send("trace.commit", { id: randomUUID(), changes: [change] }).code,
      "INVALID_STATE",
    );
  await h.store.commit({
    id: randomUUID(),
    changes: [{ key: "synthetic/deleted", revision: 0, value: null }],
  });
  assert.equal(
    h.send("trace.commit", {
      id: randomUUID(),
      changes: [{ key: "synthetic/deleted", revision: 0, restoreRevision: 4, value: 1 }],
    }).code,
    "CONFLICT",
  );
});

test("Google recovery retains original review/map revisions for exact historical evidence and later edits", async () => {
  const { ReviewService } = await import("../lib/trace/review-service.ts"),
    { RecordMapService } = await import("../lib/trace/record-map-service.ts"),
    { EvidenceService } = await import("../lib/trace/review-evidence.ts"),
    { emptyReviewData } = await import("../lib/trace/review-model.ts");
  const { h, f, s, t, call, id } = await backupFixture(),
    sid = s.student.id,
    review = new ReviewService(f.store, f.secret),
    maps = new RecordMapService(f.store, f.secret);
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: false });
  const data = {
    ...emptyReviewData(),
    sourceLabel: "SYNTHETIC",
    sourceVersion: "v1",
    activities: [
      {
        id: "evidence-a",
        kind: "subject",
        grade: 1,
        semester: 1,
        area: "",
        subject: "SYNTHETIC",
        subjectGroup: "SYNTHETIC",
        credits: 1,
        text: "Synthetic source version one",
        sourcePage: "1",
      },
    ],
  };
  await review.write(f.admin.id, randomUUID(), sid, "saveData", { revision: 0, data });
  await review.write(f.admin.id, randomUUID(), sid, "saveData", {
    revision: 1,
    data: {
      ...data,
      sourceVersion: "v2",
      activities: [{ ...data.activities[0], text: "Synthetic source version two" }],
    },
  });
  const mapId = randomUUID(),
    layer = { title: "SYNTHETIC", dataRevision: 2, status: "draft", nodes: [], edges: [] };
  await maps.write(t.account.id, mapId, sid, "saveLayer", { revision: 0, layer });
  await maps.write(t.account.id, randomUUID(), sid, "saveLayer", {
    revision: 1,
    layer: { ...layer, id: mapId, title: "SYNTHETIC EDIT" },
  });
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  let state = call("start");
  for (let i = 0; i < 200 && state.status !== "complete"; i++) state = call("step");
  assert.equal(state.status, "complete");
  for (let i = 0; i < 250 && state.rehearsalStatus !== "complete"; i++) state = call("rehearse");
  assert.equal(state.rehearsalStatus, "complete");
  const key = randomKey(),
    part = h.rpc("trace.recovery", {
      actorId: f.admin.id,
      version: f.admin.credentialVersion,
      cursor: 2,
    }),
    envelope = await encrypt(key, {
      format: "TRACE-auth-part-v1",
      storageId: h.config.spreadsheetId,
      authSecret: f.secret,
      cursor: 2,
      ...part,
    }),
    recovery = await validateRecovery([envelope], key);
  assert.equal(
    h.rpc("trace.restoreAuth", {
      id,
      actorId: f.admin.id,
      version: f.admin.credentialVersion,
      rows: recovery.rows,
      page: 0,
      directoryDigest: recovery.directoryDigest,
      digest: await hash(JSON.stringify([envelope])),
      final: true,
    }).complete,
    true,
  );
  const job = h.context.traceRead(h.config, "backup/" + id).value,
    candidate = h.context.traceCandidate(h.config, job),
    store = {
      ...h.store,
      get: async (key) => structuredClone(h.context.traceRead(candidate, key)),
      getMany: async (keys) =>
        keys.map((key) => structuredClone(h.context.traceRead(candidate, key))),
      commit: async (value) => {
        h.context.traceCommit(candidate, value);
      },
    };
  const admin = (await store.get("account/" + f.admin.id)).value,
    teacher = (await store.get("account/" + t.account.id)).value,
    evidence = new EvidenceService(store);
  assert.equal((await store.get("review-data/" + sid)).revision, 2);
  assert.equal((await store.get("review-map/" + sid)).revision, 2);
  assert.equal(
    (await evidence.view(teacher, sid, 1, "evidence-a")).row.text,
    "Synthetic source version one",
  );
  assert.equal(
    (await evidence.view(teacher, sid, 2, "evidence-a")).row.text,
    "Synthetic source version two",
  );
  await new SchoolService(store, f.secret).write(admin.id, randomUUID(), "maintenance", {
    enabled: false,
  });
  await new RecordMapService(store, f.secret).write(teacher.id, randomUUID(), sid, "saveLayer", {
    revision: 2,
    layer: { ...layer, id: mapId, title: "Restored edit" },
  });
  assert.equal((await store.get("review-map/" + sid)).revision, 3);
  await new ReviewService(store, f.secret).write(admin.id, randomUUID(), sid, "saveData", {
    revision: 2,
    data: { ...data, sourceVersion: "v3" },
  });
  assert.equal((await store.get("review-data/" + sid)).revision, 3);
  assert.equal(
    (await evidence.view(teacher, sid, 2, "evidence-a")).row.text,
    "Synthetic source version two",
  );
});

// 3-A2: 키 미발급 학생(accountId null, 학생 문서 없음)과 이메일 없는 학생 계정이 섞여도
// Google 백업·복구 연습·인증 복원이 끝까지 진행되고, 후보 명부에서 null이 그대로 남는다.
test("Google backup, rehearsal and auth restore accept unissued students and email-less student accounts", async () => {
  const h = traceHarness(),
    f = await fixture(h.store),
    legacy = await f.register("legacy-student"),
    teacher = await f.register("legacy-teacher", "teacher");
  const history = [enrollment(2025, "10109", "retained")];
  const unissued = await seedIdStudent(f, {
    number: "10105",
    name: "가상 미발급",
    enrollments: history,
  });
  const issued = await seedIdStudent(f, { number: "10106", name: "가상 발급", key: "k7m?4tx@" });
  await f.group([teacher], [legacy, unissued, issued]);
  await f.write(legacy, legacy);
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
  let state;
  for (let i = 0; i < 100; i++) {
    state = call("step");
    if (state.status === "complete") break;
  }
  assert.equal(state.status, "complete");
  for (let i = 0; i < 250; i++) {
    state = call("rehearse");
    if (state.rehearsalStatus === "complete") break;
  }
  assert.equal(state.rehearsalStatus, "complete");
  const recoveryKey = randomKey(),
    part = h.rpc("trace.recovery", {
      actorId: f.admin.id,
      version: f.admin.credentialVersion,
      cursor: 2,
    }),
    envelope = await encrypt(recoveryKey, {
      format: "TRACE-auth-part-v1",
      storageId: h.config.spreadsheetId,
      authSecret: f.secret,
      cursor: 2,
      ...part,
    }),
    recovery = await validateRecovery([envelope], recoveryKey);
  assert.equal(
    h.rpc("trace.restoreAuth", {
      id,
      actorId: f.admin.id,
      version: f.admin.credentialVersion,
      rows: recovery.rows,
      page: 0,
      directoryDigest: recovery.directoryDigest,
      digest: await hash(JSON.stringify([envelope])),
      final: true,
    }).complete,
    true,
  );
  const job = h.context.traceRead(h.config, "backup/" + id).value,
    candidate = h.context.traceCandidate(h.config, job),
    restored = h.context.traceRead(candidate, "directory").value,
    student = restored.students.find((s) => s.id === unissued.student.id);
  assert.equal(student.accountId, null);
  assert.deepEqual(student.enrollments, history);
  assert.equal(h.context.traceRead(candidate, "account/" + issued.account.id).value.email, null);
});

// 3-A2: Apps Script 복구 연습도 checkDirectory와 같은 연결·이력 규칙을 쓴다.
// 학번 재사용은 서비스 쓰기 점검 전용이라 복구 연습에서는 통과한다.
test("Google rehearsal refuses link and enrollment violations but accepts a retired alias reuse", async (t) => {
  const { cases } = JSON.parse(
    readFileSync(new URL("./directory-invariant-cases.json", import.meta.url), "utf8"),
  );
  const rehearse = async (name) => {
    const h = traceHarness(),
      f = await fixture(h.store);
    await injectDirectoryCase(
      f,
      cases.find((c) => c.name === name),
    );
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
    let state;
    for (let i = 0; i < 100; i++) {
      state = call("step");
      if (state.status === "complete") break;
    }
    assert.equal(state.status, "complete");
    for (let i = 0; i < 250; i++) {
      state = call("rehearse");
      if (state.rehearsalStatus === "complete") break;
    }
    return state;
  };
  for (const name of LINK_VIOLATION_CASES)
    await t.test(name, async () => {
      await assert.rejects(() => rehearse(name), /INVALID_STATE/);
    });
  await t.test(ALIAS_REUSE_CASE, async () => {
    assert.equal((await rehearse(ALIAS_REUSE_CASE)).rehearsalStatus, "complete");
  });
});
