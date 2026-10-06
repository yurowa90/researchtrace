// TEST ONLY: backup round trips for v2 extraction fields and nested audit keys.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { D1Backup, restoreFromManifest } from "../lib/trace/d1-backup.ts";
import { reviewDataSchema } from "../lib/trace/record-extract/schemas.ts";
import { hash, randomKey } from "../lib/trace/crypto.ts";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import { fixture } from "./trace-fixture.mjs";

const pdf = new TextEncoder().encode("%PDF-1.7\nTEST ONLY BACKUP BYTES\n%%EOF");

function extendedData(attachmentId, sha256) {
  const provenance = {
    attachmentId,
    sha256,
    method: "pdf-text",
    extractorVersion: "TRACE-extract-1",
    layoutVersion: "TRACE-nais-1",
  };
  const source = (page, bbox) => ({ ...provenance, page, bbox });
  const text = (kind) => `TEST_ONLY_${kind}_원문 `.repeat(1000);
  const narrative = (id, kind, body) => ({
    id,
    kind,
    grade: 1,
    semester: null,
    area: "",
    subject: "",
    subjectGroup: "",
    credits: null,
    text: body,
    sourcePage: "2-3",
    sourceRef: [source(2, [0.1, 0.7, 0.8, 0.2]), source(3, [0.1, 0.1, 0.8, 0.3])],
    valueStates: { semester: "missing", credits: "not-applicable" },
  });
  return {
    format: "TRACE-review-data-v2",
    sourceLabel: "TEST ONLY 가상 추출 자료",
    sourceVersion: "synthetic-source-1",
    courseBasis: "2022 개정; 척도 환산 없음",
    extractionProvenance: provenance,
    grades: [
      {
        id: "synthetic-grade",
        grade: 1,
        semester: 1,
        subject: "가상 수학",
        subjectGroup: "수학",
        credits: 4,
        scale: "rank5",
        rank: null,
        achievement: "B",
        rawScore: 0,
        major: false,
        recommended: false,
        core: false,
        sourcePage: "1",
        sourceRef: [source(1, [0.03, 0.2, 0.92, 0.04])],
        subjectMean: 70.5,
        stdDev: null,
        enrollmentCount: 100,
        creditUnit: "credit",
        schoolYear: 2025,
        rawValues: { rank: "･", rawScore: "0", subjectMean: "70.5" },
        valueStates: { rank: "not-calculated", rawScore: "value", stdDev: "not-applicable" },
      },
    ],
    attendance: [
      {
        grade: 1,
        schoolDays: 190,
        illness: 2,
        unexcused: 0,
        other: 0,
        late: null,
        early: 1,
        missed: 0,
        note: "",
        byReason: {
          absence: { illness: 2, unexcused: 0, other: 0 },
          late: { illness: 1, unexcused: 0, other: null },
          early: { illness: 0, unexcused: 1, other: 0 },
          missed: { illness: 0, unexcused: 0, other: 0 },
        },
        sourceRef: [source(1, [0.03, 0.1, 0.92, 0.04])],
        rawValues: { late: "", other: "0" },
        valueStates: { late: "missing", other: "value" },
      },
    ],
    activities: [
      narrative("synthetic-individual", "individual", text("개인별")),
      narrative("synthetic-behavior", "behavior", text("행특")),
      {
        id: "synthetic-creative",
        kind: "creative",
        grade: 1,
        semester: null,
        area: "자율·자치활동",
        originalArea: "자율‧자치활동",
        subject: "",
        subjectGroup: "",
        credits: null,
        text: "TEST ONLY 가상 활동 시간 보존",
        sourcePage: "2",
        hours: 24,
        sourceRef: [source(2, [0.03, 0.1, 0.92, 0.05])],
      },
    ],
  };
}

async function seed(store) {
  const f = await fixture(store);
  const student = await f.register("synthetic-extraction-backup");
  const sid = student.student.id;
  const attachmentId = randomUUID();
  const sha256 = await hash(pdf);
  await f.service.attach(
    f.admin.id,
    attachmentId,
    sid,
    2026,
    "TEST_ONLY.pdf",
    pdf,
    "application/pdf",
  );
  const first = extendedData(attachmentId, sha256);
  const second = structuredClone(first);
  second.sourceVersion = "synthetic-source-2-with-error";
  second.grades[0].subjectMean = 71.5;
  second.grades[0].rawValues.subjectMean = "71.5";
  assert.deepEqual(reviewDataSchema.parse(first), first);
  assert.deepEqual(reviewDataSchema.parse(second), second);
  // Exercise Google's >30,000-character metadata overflow path, below API limits.
  assert.ok(JSON.stringify(first).length > 30_000);
  assert.ok(new TextEncoder().encode(JSON.stringify(first)).length < 1_000_000);

  const key = "review-data/" + sid;
  await store.commit({ id: randomUUID(), changes: [{ key, revision: 0, value: first }] });
  await store.commit({
    id: randomUUID(),
    changes: [
      { key: "review-data-history/" + sid + "/1", revision: 0, value: first },
      { key, revision: 1, value: second },
    ],
  });
  const retraction = {
    retracted: true,
    revision: 2,
    restoredFromRevision: 1,
    replacementRevision: 3,
    reasonCode: "EXTRACTION_ERROR",
  };
  const extractionAudit = {
    format: "TRACE-review-extraction-audit-v1",
    actorId: f.admin.id,
    studentId: sid,
    revision: 2,
    attachmentId,
    sha256,
    extractorVersion: "TRACE-extract-1",
    layoutVersion: "TRACE-nais-1",
    gradeCount: 1,
    attendanceCount: 1,
    activityCount: 3,
    confirmedFieldCount: 24,
    warningCount: 1,
    excludedRowCount: 0,
  };
  const records = [
    { key: "review-data-history/" + sid + "/2", value: second },
    { key: "audit/review-retraction/" + sid + "/2", value: retraction },
    {
      key: "audit/review-restore/" + sid + "/" + randomUUID(),
      value: { actorId: f.admin.id, ...retraction },
    },
    { key: "audit/review-extraction/" + sid + "/" + randomUUID(), value: extractionAudit },
  ];
  await store.commit({
    id: randomUUID(),
    changes: [{ key, revision: 2, value: first }, ...records.map((r) => ({ ...r, revision: 0 }))],
  });
  const keys = [key, "review-data-history/" + sid + "/1", ...records.map((r) => r.key)];
  const expected = await store.getMany(keys);
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  return { ...f, sid, attachmentId, sha256, expected };
}

async function assertRoundTrip(get, expected) {
  for (const original of expected) {
    const restored = await get(original.key);
    assert.equal(restored.revision, original.revision, original.key + " revision");
    // Google Apps Script VM objects have another realm's prototypes.
    assert.deepEqual(JSON.parse(JSON.stringify(restored.value)), original.value, original.key);
    if (original.key.startsWith("review-data")) {
      assert.equal(reviewDataSchema.safeParse(restored.value).success, true);
    }
  }
}

class BackupOnlySyntheticDrive {
  objects = new Map();
  logical = new Map();
  reads = [];
  denyOriginals = false;
  async source(id, bytes, scope, mimeType = "application/pdf") {
    const sha256 = await hash(bytes);
    this.objects.set(id, {
      bytes: bytes.slice(),
      scope,
      sha256,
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
    return id;
  }
  async findByLogicalId(logicalId, scope) {
    const object = this.objects.get(this.logical.get(logicalId));
    if (!object) return null;
    assert.equal(object.scope, scope);
    return { ...object.metadata };
  }
  async readFile(id, options = {}) {
    this.reads.push(options.scope);
    if (this.denyOriginals) assert.equal(options.scope, "backups", "Restore read an original");
    const object = this.objects.get(id);
    assert.ok(object, "Synthetic file missing");
    assert.equal(object.scope, options.scope);
    const sha256 = await hash(object.bytes);
    if (options.sha256) assert.equal(sha256, options.sha256);
    return { bytes: object.bytes.slice(), sha256, metadata: { ...object.metadata } };
  }
  async uploadImmutable(logicalId, bytes, mimeType, scope) {
    const sha256 = await hash(bytes);
    const existing = this.logical.get(logicalId);
    if (existing) {
      assert.equal(this.objects.get(existing).sha256, sha256);
      return { id: existing, sha256, bytes: bytes.length };
    }
    const id = "synthetic_backup_" + this.objects.size;
    await this.source(id, bytes, scope, mimeType);
    this.logical.set(logicalId, id);
    return { id, sha256, bytes: bytes.length };
  }
}

test("Google backup restores v2 overflow, nullable reasons and nested extraction/restore/retraction audits", async () => {
  const h = traceHarness();
  const f = await seed(h.store);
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
  // Both the original PDF and live metadata overflow files are now unavailable.
  for (const file of h.files.values()) {
    if (file.parent === "records" || file.parent === "results") h.forbidden.add(file.id);
  }
  for (let n = 0; state.rehearsalStatus !== "complete" && n < 200; n++) state = call("rehearse");
  assert.equal(state.rehearsalStatus, "complete");
  const job = h.context.traceRead(h.config, "backup/" + id).value;
  const candidate = h.context.traceCandidate(h.config, job);
  await assertRoundTrip(async (key) => h.context.traceRead(candidate, key), f.expected);
  const before = f.expected.map((r) => JSON.stringify(h.context.traceRead(candidate, r.key)));
  assert.equal(call("rehearse").rehearsalStatus, "complete");
  assert.deepEqual(
    f.expected.map((r) => JSON.stringify(h.context.traceRead(candidate, r.key))),
    before,
  );
});

test("D1 encrypted rehearsal and empty-store restore preserve v2 fields, audit keys and revisions", async (t) => {
  const { store } = d1Fixture(t);
  const f = await seed(store);
  const drive = new BackupOnlySyntheticDrive();
  const physical = await drive.source("synthetic_original_pdf", pdf, "records");
  await store.commit({
    id: randomUUID(),
    changes: [
      {
        key: "blob/" + f.attachmentId,
        revision: 0,
        value: { id: physical, sha256: f.sha256, bytes: pdf.length, type: "application/pdf" },
      },
    ],
  });
  const options = {
    storageId: "synthetic-extraction-backup-storage",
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
  for (const object of drive.objects.values()) {
    if (object.scope !== "backups") continue;
    const text = new TextDecoder().decode(object.bytes);
    assert.equal(text.includes("TEST_ONLY_개인별_원문"), false);
    assert.equal(text.includes("TEST_ONLY_행특_원문"), false);
    assert.equal(text.includes(f.sid), false);
    assert.equal(text.includes("audit/review-retraction"), false);
  }
  drive.denyOriginals = true;
  drive.reads.length = 0;
  for (let n = 0; state.rehearsalStatus !== "complete" && n < 200; n++)
    state = await call("rehearse");
  assert.equal(state.rehearsalStatus, "complete");
  const candidate = backup.candidate(id);
  await assertRoundTrip((key) => candidate.get(key), f.expected);
  assert.equal(await hash(await candidate.getBlob(f.attachmentId)), f.sha256);

  const { store: target } = d1Fixture(t);
  const restored = await restoreFromManifest(target, drive, options, manifest);
  assert.equal(restored.productionChanged, false);
  await assertRoundTrip((key) => restored.store.get(key), f.expected);
  assert.equal(await hash(await restored.store.getBlob(f.attachmentId)), f.sha256);
  // Idempotent offline restore must not increment current or historical revisions.
  await restoreFromManifest(target, drive, options, manifest);
  await assertRoundTrip((key) => restored.store.get(key), f.expected);
  assert.ok(drive.reads.length > 0);
  assert.ok(drive.reads.every((scope) => scope === "backups"));
});
