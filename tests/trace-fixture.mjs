import { hash, randomKey } from "../lib/trace/crypto.ts";
import { SchoolAuth } from "../lib/trace/auth.ts";
import { SchoolService } from "../lib/trace/service.ts";
import { Conflict } from "../lib/trace/model.ts";
export class MemoryStore {
  rows = new Map();
  receipts = new Map();
  blobs = new Map();
  reads = [];
  beforeMany = null;
  lost = false;
  async get(key) {
    this.reads.push(key);
    return structuredClone(this.rows.get(key) || { key, revision: 0, value: null });
  }
  async getMany(keys) {
    if (this.beforeMany) {
      const callback = this.beforeMany;
      this.beforeMany = null;
      await callback();
    }
    return Promise.all(keys.map((k) => this.get(k)));
  }
  async commit(v) {
    const digest = JSON.stringify(v.changes);
    if (this.receipts.has(v.id)) {
      if (this.receipts.get(v.id) !== digest) throw new Conflict();
      return;
    }
    const seen = new Set();
    for (const c of v.changes) {
      if (seen.has(c.key) || (this.rows.get(c.key)?.revision || 0) !== c.revision)
        throw new Conflict();
      seen.add(c.key);
    }
    for (const c of v.changes)
      if (Object.hasOwn(c, "value"))
        this.rows.set(c.key, {
          key: c.key,
          revision: c.revision + 1,
          value: structuredClone(c.value),
        });
    this.receipts.set(v.id, digest);
    if (this.lost) {
      this.lost = false;
      throw new Error("simulated response loss");
    }
  }
  async putBlob(id, bytes) {
    const sha256 = await hash(bytes);
    if (this.blobs.has(id) && (await hash(this.blobs.get(id))) !== sha256) throw new Conflict();
    this.blobs.set(id, bytes.slice());
    return { id, sha256 };
  }
  async getBlob(id) {
    if (!this.blobs.has(id)) throw new Error("missing original");
    return this.blobs.get(id).slice();
  }
}
export async function fixture(store = new MemoryStore()) {
  const secret = randomKey(),
    auth = new SchoolAuth(store, secret),
    service = new SchoolService(store, secret),
    setupKey = randomKey();
  const adminIdentity = { sub: "google-admin-sub", email: "admin@goedu.kr", hd: "goedu.kr" };
  const pending = await auth.createPending(adminIdentity, "teacher");
  const issued = await auth.bootstrap(
    pending,
    setupKey,
    setupKey,
    "test-school",
    "가상 학교",
    "관리자",
  );
  const token = await auth.finish(pending, { key: issued.issuedKey });
  const admin = await auth.session(token);
  async function register(name, role = "student", extra = {}) {
    const emailName = /^[A-Za-z0-9_-]+$/.test(name) ? name : "fixture-" + crypto.randomUUID();
    const result = await service.write(admin.id, crypto.randomUUID(), "register", {
      email: role === "teacher" ? emailName + "@goedu.kr" : emailName + "@example.test",
      name,
      role,
      number: name,
      birthDate: "2010-01-02",
      grade: 1,
      year: 2026,
      className: "1반",
      ...extra,
    });
    const dir = (await service.directory()).value,
      member = dir.members.find((m) => m.email === result.email);
    return {
      account: (await service.actor(member.id)).value,
      student: dir.students.find((s) => s.accountId === member.id),
      key: result.issuedKey,
    };
  }
  async function group(teachers, students, id = crypto.randomUUID()) {
    const d = await service.directory();
    await service.write(admin.id, crypto.randomUUID(), "saveGroup", {
      id,
      name: "검증 그룹",
      kind: "first_academy",
      teachers: teachers.map((t) => t.account.id),
      students: students.map((s) => s.student.id),
      revision: d.revision,
    });
    return id;
  }
  async function write(user, target, kind = "plan", extra = {}, requestId = crypto.randomUUID()) {
    return service.write(user.account?.id || user.id, requestId, "saveEntry", {
      studentId: target.student?.id || target.id,
      revision: 0,
      kind,
      title: "탐구 질문",
      body: "가설을 세우고 자료를 비교한다.",
      year: 2026,
      sharedWith: [],
      ...extra,
    });
  }
  return {
    store,
    secret,
    auth,
    service,
    admin,
    adminIdentity,
    adminToken: token,
    setupKey,
    issued,
    register,
    group,
    write,
  };
}
