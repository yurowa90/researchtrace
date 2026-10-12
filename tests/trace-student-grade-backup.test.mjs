// TEST ONLY: publication snapshots survive backup; request receipts do not.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { D1Backup, restoreFromManifest } from "../lib/trace/d1-backup.ts";
import { hash, randomKey } from "../lib/trace/crypto.ts";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import { fixture } from "./trace-fixture.mjs";

async function seed(store, state) {
  const f = await fixture(store);
  const student = await f.register("synthetic-grade-backup");
  const sid = student.student.id;
  const key = "student-grade-publication/" + sid;
  const requestId = randomUUID();
  const auditKey = "audit/student-grade/" + requestId;
  const receiptKey = "receipt/student-grade/" + f.admin.id + "/" + requestId;
  const snapshot = {
    format: "TRACE-student-grade-publication-v1",
    state: "published",
    sourceDataRevision: 7,
    fingerprint: await hash("TEST_ONLY_SOURCE_FINGERPRINT"),
    publishedAt: "2026-01-01T00:00:00.000Z",
    publishedBy: f.admin.id,
    rows: [
      {
        grade: 1,
        semester: 1,
        subject: "가상 수학",
        subjectGroup: "수학",
        credits: 0.5,
        creditUnit: "credit",
        scale: "rank5",
        rank: 2,
        achievement: "A",
        rawScore: 0,
        major: true,
        recommended: false,
        core: false,
      },
      {
        grade: 3,
        semester: 2,
        subject: "가상 탐구",
        subjectGroup: "과학",
        credits: 2,
        creditUnit: null,
        scale: "achievement",
        rank: null,
        achievement: "P",
        rawScore: null,
        major: false,
        recommended: true,
        core: true,
      },
    ],
  };
  await store.commit({
    id: randomUUID(),
    changes: [{ key, revision: 0, value: snapshot }],
  });
  if (state === "withdrawn") {
    await store.commit({
      id: randomUUID(),
      changes: [{ key, revision: 1, value: { ...snapshot, state: "withdrawn" } }],
    });
  }
  await store.commit({
    id: randomUUID(),
    changes: [
      {
        key: auditKey,
        revision: 0,
        value: { studentId: sid, actorId: f.admin.id, action: state, sourceDataRevision: 7 },
      },
      {
        key: receiptKey,
        revision: 0,
        value: { digest: "TEST_ONLY_REQUEST_DIGEST", result: { state } },
      },
    ],
  });
  const expected = await store.getMany([key, auditKey]);
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  return { ...f, expected, receiptKey };
}

async function assertRoundTrip(get, expected, receiptKey) {
  for (const original of expected) {
    const restored = await get(original.key);
    assert.equal(restored.revision, original.revision, original.key + " revision");
    // Apps Script values are created in another VM realm.
    assert.deepEqual(JSON.parse(JSON.stringify(restored.value)), original.value, original.key);
  }
  assert.equal((await get(receiptKey)).value, null, "Request receipt must not be restored");
}

class SyntheticBackupDrive {
  objects = new Map();
  logical = new Map();
  async findByLogicalId(logicalId, scope) {
    assert.equal(scope, "backups");
    const object = this.objects.get(this.logical.get(logicalId));
    return object ? { ...object.metadata } : null;
  }
  async readFile(id, options = {}) {
    assert.equal(options.scope, "backups");
    const object = this.objects.get(id);
    assert.ok(object, "Synthetic backup object missing");
    const sha256 = await hash(object.bytes);
    if (options.sha256) assert.equal(sha256, options.sha256);
    return { bytes: object.bytes.slice(), sha256, metadata: { ...object.metadata } };
  }
  async uploadImmutable(logicalId, bytes, mimeType, scope) {
    assert.equal(scope, "backups");
    const sha256 = await hash(bytes);
    const existing = this.logical.get(logicalId);
    if (existing) {
      assert.equal(await hash(this.objects.get(existing).bytes), sha256);
      return { id: existing, sha256, bytes: bytes.length };
    }
    const id = "synthetic_backup_" + this.objects.size;
    this.objects.set(id, {
      bytes: bytes.slice(),
      metadata: {
        id,
        name: "TEST_ONLY",
        mimeType,
        bytes: bytes.length,
        version: "1",
        modifiedAt: "2026-01-01T00:00:00Z",
        parentId: "synthetic-parent",
      },
    });
    this.logical.set(logicalId, id);
    return { id, sha256, bytes: bytes.length };
  }
}

for (const publicationState of ["published", "withdrawn"]) {
  test(`Google backup restores ${publicationState} student grade snapshot and audit without receipt`, async () => {
    const h = traceHarness();
    const f = await seed(h.store, publicationState);
    const id = randomUUID();
    const call = (action) =>
      h.rpc("trace.backup", {
        id,
        action,
        actorId: f.admin.id,
        version: f.admin.credentialVersion,
      });
    let state = call("start");
    for (let n = 0; state.status !== "complete" && n < 200; n++) state = call("step");
    assert.equal(state.status, "complete");
    for (const file of h.files.values())
      if (file.parent === "records" || file.parent === "results") h.forbidden.add(file.id);
    for (let n = 0; state.rehearsalStatus !== "complete" && n < 200; n++) state = call("rehearse");
    assert.equal(state.rehearsalStatus, "complete");
    const job = h.context.traceRead(h.config, "backup/" + id).value;
    const candidate = h.context.traceCandidate(h.config, job);
    const get = async (key) => h.context.traceRead(candidate, key);
    await assertRoundTrip(get, f.expected, f.receiptKey);
    assert.equal(call("rehearse").rehearsalStatus, "complete");
    await assertRoundTrip(get, f.expected, f.receiptKey);
  });

  test(`D1 backup and empty-store restore retain ${publicationState} student grade snapshot without receipt`, async (t) => {
    const { store } = d1Fixture(t);
    const f = await seed(store, publicationState);
    const drive = new SyntheticBackupDrive();
    const options = {
      storageId: "synthetic-student-grade-backup",
      authSecret: f.secret,
      backupSecret: randomKey(),
    };
    const backup = new D1Backup(store, () => drive, options);
    const id = randomUUID();
    const call = (action) =>
      backup.rpc("trace.backup", {
        id,
        action,
        actorId: f.admin.id,
        version: f.admin.credentialVersion,
      });
    let state = await call("start");
    for (let n = 0; state.status !== "complete" && n < 200; n++) state = await call("step");
    assert.equal(state.status, "complete");
    const manifest = state.manifest;
    for (let n = 0; state.rehearsalStatus !== "complete" && n < 200; n++)
      state = await call("rehearse");
    assert.equal(state.rehearsalStatus, "complete");
    await assertRoundTrip((key) => backup.candidate(id).get(key), f.expected, f.receiptKey);
    const { store: target } = d1Fixture(t);
    const restored = await restoreFromManifest(target, drive, options, manifest);
    assert.equal(restored.productionChanged, false);
    await assertRoundTrip((key) => restored.store.get(key), f.expected, f.receiptKey);
    await restoreFromManifest(target, drive, options, manifest);
    await assertRoundTrip((key) => restored.store.get(key), f.expected, f.receiptKey);
  });
}
