import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { D1Library } from "../lib/trace/d1-library.ts";
import { hash } from "../lib/trace/crypto.ts";
import { Conflict, TraceError } from "../lib/trace/model.ts";
import { d1Fixture } from "./trace-d1-fixture.mjs";

const root = "reference-root";
const folderType = "application/vnd.google-apps.folder";

// A deterministic private Drive double. All data is synthetic and remains in memory.
export class LibraryDrive {
  files = new Map();
  copies = new Map();
  copyCalls = 0;
  readCalls = 0;
  lists = [];
  duringCopy = null;
  duringRead = null;
  copyResult = null;
  add(
    id,
    {
      name = id + ".pdf",
      parentId = root,
      bytes = new TextEncoder().encode("%PDF-synthetic-" + id),
      mimeType = "application/pdf",
    } = {},
  ) {
    this.files.set(id, {
      metadata: {
        id,
        name,
        parentId,
        mimeType,
        bytes: bytes.length,
        version: "1",
        modifiedAt: "2026-09-20T00:00:00.000Z",
      },
      bytes: bytes.slice(),
      private: true,
    });
    return id;
  }
  folder(id, parentId = root) {
    return this.add(id, { parentId, name: id, mimeType: folderType, bytes: new Uint8Array() });
  }
  change(id, bytes = new TextEncoder().encode("%PDF-synthetic-changed")) {
    const file = this.files.get(id);
    file.bytes = bytes.slice();
    Object.assign(file.metadata, {
      bytes: bytes.length,
      version: String(Number(file.metadata.version) + 1),
      modifiedAt: "2026-09-20T01:00:00.000Z",
    });
  }
  inspect(id, scope = "references") {
    const file = this.files.get(id);
    if (!file || !file.private) throw new TraceError("Synthetic private file unavailable", 403);
    let parent = file.metadata.parentId;
    const seen = new Set();
    for (let i = 0; i < 24; i++) {
      if (parent === (scope === "results" ? "results-root" : root)) return file;
      if (seen.has(parent)) break;
      seen.add(parent);
      const folder = this.files.get(parent);
      if (!folder?.private || folder.metadata.mimeType !== folderType) break;
      parent = folder.metadata.parentId;
    }
    throw new TraceError("Synthetic file outside scope", 403);
  }
  async getSourceMetadata(id, scope = "references") {
    return structuredClone(this.inspect(id, scope).metadata);
  }
  async listReferenceFiles({ parentId = root, pageToken, pageSize = 20 } = {}) {
    this.lists.push({ parentId, pageToken });
    if (parentId !== root) this.inspect(parentId);
    const files = [...this.files.values()]
      .filter((f) => f.metadata.parentId === parentId)
      .sort((a, b) => a.metadata.id.localeCompare(b.metadata.id));
    const start = Number(pageToken || 0),
      page = files.slice(start, start + pageSize);
    for (const file of page) this.inspect(file.metadata.id);
    return {
      files: page.map((f) => structuredClone(f.metadata)),
      ...(start + pageSize < files.length ? { nextPageToken: String(start + pageSize) } : {}),
    };
  }
  async readFile(id, { scope = "results", sha256 } = {}) {
    this.readCalls++;
    const file = this.inspect(id, scope),
      metadata = structuredClone(file.metadata),
      bytes = file.bytes.slice();
    const digest = await hash(bytes);
    if (sha256 && sha256 !== digest) throw new Conflict();
    const hook = this.duringRead;
    this.duringRead = null;
    if (hook) await hook(id);
    const after = this.inspect(id, scope);
    if (JSON.stringify(metadata) !== JSON.stringify(after.metadata)) throw new Conflict();
    return { bytes, sha256: digest, metadata };
  }
  async copyVerified(sourceId, logicalId, targetScope = "results", expectedSource) {
    assert.equal(targetScope, "results");
    this.copyCalls++;
    const source = this.inspect(sourceId),
      before = JSON.stringify(source.metadata),
      sha256 = await hash(source.bytes);
    if (
      expectedSource &&
      Object.entries(expectedSource).some(([key, value]) => source.metadata[key] !== value)
    )
      throw new Conflict();
    const old = this.copies.get(logicalId);
    if (old && (old.sha256 !== sha256 || old.sourceVersion !== source.metadata.version))
      throw new Conflict();
    let result = old;
    if (!result) {
      const id = "copy-" + logicalId;
      this.add(id, {
        name: source.metadata.name,
        bytes: source.bytes,
        parentId: "results-root",
        mimeType: source.metadata.mimeType,
      });
      result = { id, bytes: source.bytes.length, sha256, sourceVersion: source.metadata.version };
      this.copies.set(logicalId, result);
    }
    const hook = this.duringCopy;
    this.duringCopy = null;
    if (hook) await hook(sourceId);
    if (before !== JSON.stringify(this.inspect(sourceId).metadata)) throw new Conflict();
    return { ...result, ...this.copyResult };
  }
}

export async function libraryFixture(t) {
  const { db, store } = d1Fixture(t),
    drive = new LibraryDrive(),
    library = new D1Library(store, drive);
  const actor = (id, role) => ({
    id,
    email: id + "@example.test",
    name: id,
    role,
    active: true,
    allStudents: false,
    studentId: role === "student" ? "student-record" : null,
    subject: "synthetic-" + id,
    credentialVersion: 1,
    credentialHash: "synthetic-unused",
    identityHash: "synthetic-unused",
  });
  const admin = actor("admin-user", "admin"),
    teacher = actor("teacher-user", "teacher"),
    student = actor("student-user", "student");
  const directory = {
    schoolId: "synthetic",
    schoolName: "가상 학교",
    members: [admin, teacher, student],
    students: [
      {
        id: "student-record",
        accountId: student.id,
        name: "가상 학생",
        number: "10001",
        grade: 1,
        year: 2026,
        className: "1반",
        status: "active",
      },
    ],
    groups: [],
    references: [],
    maintenance: false,
  };
  await store.commit({
    id: randomUUID(),
    changes: [
      ...[admin, teacher, student].map((a) => ({ key: "account/" + a.id, revision: 0, value: a })),
      { key: "directory", revision: 0, value: directory },
    ],
  });
  const rpc = (actor, input) =>
    library.rpc({ ...input, actorId: actor.id, version: actor.credentialVersion });
  async function mutate(key, fn) {
    const row = await store.get(key);
    await store.commit({
      id: randomUUID(),
      changes: [{ key, revision: row.revision, value: fn(row.value) }],
    });
  }
  async function scan() {
    const id = randomUUID();
    await rpc(admin, { action: "scan-start", id });
    let result;
    for (let i = 0; i < 100; i++) {
      result = await rpc(admin, { action: "scan-step", id });
      if (result.status === "complete") break;
    }
    assert.equal(result.status, "complete");
    return result;
  }
  async function input(id, extra = {}) {
    const row = await store.get("library/" + id);
    return {
      action: "publish",
      id,
      requestId: randomUUID(),
      revision: row.revision,
      fingerprint: row.value.fingerprint,
      title: "대학 공개자료",
      university: "가상대학교",
      category: "모집요강",
      admissionYear: 2027,
      sourceUrl: "https://university.example.test/admission",
      checkedAt: "2026-09-19",
      notes: "가상 검증 자료",
      audience: "school",
      ...extra,
    };
  }
  async function publish(id, extra = {}) {
    return rpc(admin, await input(id, extra));
  }
  async function withdraw(id) {
    const row = await store.get("library/" + id);
    return rpc(admin, { action: "withdraw", id, revision: row.revision, requestId: randomUUID() });
  }
  return {
    db,
    store,
    drive,
    library,
    admin,
    teacher,
    student,
    rpc,
    mutate,
    scan,
    input,
    publish,
    withdraw,
  };
}
