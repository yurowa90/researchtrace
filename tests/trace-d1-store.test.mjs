import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { D1Store } from "../lib/trace/d1-store.ts";
import { hash } from "../lib/trace/crypto.ts";
import { fixture, MemoryStore } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";

const request = (changes, id = crypto.randomUUID()) => ({ id, changes });
const conflict = (error) => error.status === 409;
const denied = (status) => (error) => error.status === status;
const receipt = (db, id) =>
  db.sql.prepare("SELECT * FROM trace_school_requests WHERE id = ?").get(id);

test("parenthesized CASE migration preserves legacy SQLite guard, replay and rollback behavior", async (t) => {
  const migration = readFileSync(
    new URL("../migrations/trace-school/0001_trace_school.sql", import.meta.url),
    "utf8",
  );
  assert.equal((migration.match(/SELECT \(CASE\b/g) || []).length, 4);
  assert.equal((migration.match(/END\);/g) || []).length, 4);
  // The previous, never-remotely-applied schema differs only by these four
  // expression parentheses. Exercise both versions with the same operations.
  const legacy = migration.replace(/SELECT \(CASE\b/g, "SELECT CASE").replace(/END\);/g, "END;");
  async function exercise(sql) {
    const { db, store } = d1Fixture(t);
    db.sql.exec("DROP TABLE trace_school_documents; DROP TABLE trace_school_requests;");
    db.sql.exec(sql);
    const initial = request(
      [{ key: "parity/item", revision: 0, value: "first" }],
      "parity_initial",
    );
    await store.commit(initial);
    await store.commit(
      request([{ key: "parity/item", revision: 1, value: "later" }], "parity_update"),
    );
    await store.commit(initial); // Replay must skip its now-stale revision guard.
    await assert.rejects(
      () =>
        store.commit(request([{ key: "parity/item", revision: 2, value: "changed" }], initial.id)),
      conflict,
    );
    await assert.rejects(
      () =>
        store.commit(
          request(
            [
              { key: "parity/uncommitted", revision: 0, value: true },
              { key: "parity/item", revision: 1 },
            ],
            "parity_conflict",
          ),
        ),
      conflict,
    );
    assert.equal((await store.get("parity/uncommitted")).revision, 0);
    for (const [index, invalid] of [null, "{}"].entries())
      assert.throws(
        () =>
          db.sql
            .prepare(
              "INSERT INTO trace_school_requests (id,digest,attempt,created_at,guards) VALUES (?,?,?,?,?)",
            )
            .run("invalid_" + index, "synthetic", "synthetic", 0, invalid),
        /TRACE_D1_INVALID_COMMIT/,
      );
    await store.commit(request([{ key: "parity/item", revision: 2 }], "parity_guard_only"));
    db.loseResponse = true;
    const lost = request(
      [{ key: "parity/lost", revision: 0, value: true }],
      "parity_lost_response",
    );
    await assert.rejects(() => store.commit(lost), denied(503));
    await store.commit(lost);
    db.sql.exec(
      "CREATE TRIGGER parity_late_failure BEFORE INSERT ON trace_school_documents WHEN NEW.key = 'parity/blocked' BEGIN SELECT RAISE(ABORT, 'synthetic late failure'); END",
    );
    await assert.rejects(
      () =>
        store.commit(
          request(
            [
              { key: "parity/earlier", revision: 0, value: true },
              { key: "parity/blocked", revision: 0, value: true },
            ],
            "parity_late",
          ),
        ),
      denied(503),
    );
    assert.equal((await store.get("parity/earlier")).revision, 0);
    assert.equal(receipt(db, "parity_late"), undefined);
    assert.equal(
      db.sql
        .prepare("SELECT COUNT(*) AS count FROM trace_school_requests WHERE guards IS NOT NULL")
        .get().count,
      0,
    );
    return {
      documents: db.sql
        .prepare("SELECT key,revision,value FROM trace_school_documents ORDER BY key")
        .all(),
      receipts: db.sql
        .prepare("SELECT id,digest,guards FROM trace_school_requests ORDER BY id")
        .all(),
    };
  }
  assert.deepEqual(await exercise(migration), await exercise(legacy));
});

test("D1 reads preserve JSON values, missing keys, duplicate order and tombstone revisions", async (t) => {
  const { db, store } = d1Fixture(t);
  const values = [
    null,
    false,
    true,
    0,
    1.25,
    '가상 문자열 "\\\n',
    { nested: [true, null, "가상"] },
    [1, false],
  ];
  await store.commit(request(values.map((value, i) => ({ key: "test/" + i, revision: 0, value }))));
  for (const [i, value] of values.entries())
    assert.deepEqual(await store.get("test/" + i), { key: "test/" + i, revision: 1, value });
  assert.deepEqual(await store.get("missing"), { key: "missing", revision: 0, value: null });
  assert.deepEqual(await store.getMany(["test/2", "missing", "test/0", "test/2"]), [
    { key: "test/2", revision: 1, value: true },
    { key: "missing", revision: 0, value: null },
    { key: "test/0", revision: 1, value: null },
    { key: "test/2", revision: 1, value: true },
  ]);
  const count = db.reads.length;
  assert.deepEqual(await store.getMany([]), []);
  assert.equal(db.reads.length, count);
  await store.commit(request([{ key: "test/2", revision: 1, value: null }]));
  await assert.rejects(
    () => store.commit(request([{ key: "test/2", revision: 0, value: "resurrect" }])),
    conflict,
  );
  assert.deepEqual(await store.get("test/2"), { key: "test/2", revision: 2, value: null });
});

test("D1 checks 100 guards and writes 100 records in one batch with bounded SQL and bindings", async (t) => {
  const { db, store } = d1Fixture(t),
    changes = Array.from({ length: 100 }, (_, i) => ({
      key: "bulk/" + String(i).padStart(3, "0"),
      revision: 0,
      value: { n: i },
    }));
  await store.commit(request(changes));
  assert.equal(db.batches.length, 1);
  assert.equal(db.batches[0].length, 2);
  assert.ok(db.batches[0].every((s) => s.bindings.length <= 5));
  const rows = await store.getMany(changes.map((c) => c.key));
  assert.equal(rows.length, 100);
  assert.ok(rows.every((r, i) => r.revision === 1 && r.value.n === i));
  const guardRequest = request(rows.map(({ key, revision }) => ({ key, revision })));
  await store.commit(guardRequest);
  assert.equal(db.batches[1].length, 1);
  assert.ok((await store.getMany(changes.map((c) => c.key))).every((r) => r.revision === 1));
  assert.equal(receipt(db, guardRequest.id).guards, null);
});

test("D1 SQL guard failure leaves every document and the request ledger unchanged", async (t) => {
  const { db, store } = d1Fixture(t);
  await store.commit(request([{ key: "account/teacher", revision: 0, value: { active: false } }]));
  const failed = request([
    { key: "entry/new", revision: 0, value: { body: "가상 기록" } },
    { key: "account/teacher", revision: 0 },
  ]);
  await assert.rejects(() => store.commit(failed), conflict);
  assert.equal((await store.get("entry/new")).revision, 0);
  assert.equal(receipt(db, failed.id), undefined);
  assert.deepEqual((await store.get("account/teacher")).value, { active: false });
});

test("D1 identical request replay skips stale CAS and a changed payload is rejected", async (t) => {
  const { db, store } = d1Fixture(t),
    original = request([{ key: "record/a", revision: 0, value: { body: "first" } }]);
  await store.commit(original);
  await store.commit(request([{ key: "record/a", revision: 1, value: { body: "later" } }]));
  await store.commit(original);
  assert.deepEqual(await store.get("record/a"), {
    key: "record/a",
    revision: 2,
    value: { body: "later" },
  });
  await assert.rejects(
    () =>
      store.commit(
        request([{ key: "record/a", revision: 2, value: { body: "altered" } }], original.id),
      ),
    conflict,
  );
  assert.equal((await store.get("record/a")).revision, 2);
  assert.deepEqual(Object.keys(receipt(db, original.id)).sort(), [
    "attempt",
    "created_at",
    "digest",
    "guards",
    "id",
  ]);
  assert.equal(receipt(db, original.id).guards, null);
});

test("D1 competing requests for the same revision commit exactly once", async (t) => {
  const { store } = d1Fixture(t);
  const results = await Promise.allSettled(
    ["A", "B", "C"].map((value) =>
      store.commit(request([{ key: "record/race", revision: 0, value }])),
    ),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(results.filter((r) => r.status === "rejected").every((r) => r.reason.status === 409));
  assert.equal((await store.get("record/race")).revision, 1);
});

test("D1 response loss never retries a mutation automatically and exact replay is safe", async (t) => {
  const { db, store } = d1Fixture(t),
    original = request([{ key: "record/lost", revision: 0, value: "saved" }]);
  db.loseResponse = true;
  await assert.rejects(
    () => store.commit(original),
    (error) => error.status === 503 && !error.message.includes("injected"),
  );
  assert.equal(db.batches.length, 1);
  assert.equal((await store.get("record/lost")).revision, 1);
  await store.commit(original);
  assert.equal((await store.get("record/lost")).revision, 1);
  assert.equal(db.batches.length, 2);
});

test("D1 chunks large values but SQL failure after a write rolls back all chunks and ledger", async (t) => {
  const { db, store } = d1Fixture(t),
    payload = "가".repeat(340_000);
  const original = request(
    Array.from({ length: 3 }, (_, i) => ({ key: "large/" + i, revision: 0, value: payload })),
  );
  db.sql.exec(
    "CREATE TRIGGER synthetic_late_failure BEFORE INSERT ON trace_school_documents WHEN NEW.key = 'large/1' BEGIN SELECT RAISE(ABORT, 'synthetic private SQL failure'); END",
  );
  await assert.rejects(() => store.commit(original), denied(503));
  assert.equal(db.batches[0].length, 4);
  assert.equal(receipt(db, original.id), undefined);
  assert.ok(
    (await store.getMany(["large/0", "large/1", "large/2"])).every((r) => r.revision === 0),
  );
  db.sql.exec("DROP TRIGGER synthetic_late_failure");
  await store.commit(original);
  assert.ok(
    (await store.getMany(["large/0", "large/1", "large/2"])).every((r) => r.value === payload),
  );
  assert.ok(
    db.batches[1].every((s) =>
      s.bindings.every((v) => typeof v !== "string" || Buffer.byteLength(v) < 2_000_000),
    ),
  );
});

test("D1 rejects oversized UTF-8 values and bad revisions or keys before writing", async (t) => {
  const { db, store } = d1Fixture(t);
  const bad = [
    request([{ key: "../invalid?", revision: 0, value: 1 }]),
    request([{ key: "x", revision: -1, value: 1 }]),
    request([{ key: "x", revision: 0.5, value: 1 }]),
    request([{ key: "x", revision: Number.MAX_SAFE_INTEGER, value: 1 }]),
    request([{ key: "x", revision: 0, value: undefined }]),
    request([
      { key: "x", revision: 0 },
      { key: "x", revision: 0 },
    ]),
    request([]),
    request(Array.from({ length: 101 }, (_, i) => ({ key: "x/" + i, revision: 0 }))),
  ];
  for (const value of bad) await assert.rejects(() => store.commit(value), denied(400));
  await assert.rejects(
    () => store.commit(request([{ key: "large", revision: 0, value: "가".repeat(640_000) }])),
    denied(413),
  );
  await assert.rejects(
    () =>
      store.commit(
        request(
          Array.from({ length: 10 }, (_, i) => ({
            key: "large/" + i,
            revision: 0,
            value: "x".repeat(1_800_000),
          })),
        ),
      ),
    denied(413),
  );
  assert.equal(db.batches.length, 0);
  await assert.rejects(() => store.get("x%"), denied(400));
  await assert.rejects(() => store.getMany(Array.from({ length: 101 }, () => "x")), denied(400));
});

test("D1 scans are ordered and prefix-safe with no skipped tombstones or duplicate pages", async (t) => {
  const { store } = d1Fixture(t),
    keys = [
      "library/A",
      "library/a",
      "library/a_",
      "library/a_z",
      "library/aZ",
      "library/b",
      "library2/a",
    ];
  await store.commit(
    request(keys.map((key, i) => ({ key, revision: 0, value: i === 2 ? null : i }))),
  );
  const gathered = [];
  let cursor;
  do {
    const page = await store.scan({ prefix: "library/", cursor, limit: 2 });
    gathered.push(...page.rows);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  assert.deepEqual(
    gathered.map((r) => r.key),
    keys.filter((k) => k.startsWith("library/")).sort(),
  );
  assert.equal(gathered.find((r) => r.key === "library/a_").revision, 1);
  assert.deepEqual(
    (await store.scan({ prefix: "library/a_" })).rows.map((r) => r.key),
    ["library/a_", "library/a_z"],
  );
  assert.equal((await store.scan({ prefix: "missing/" })).nextCursor, null);
  for (const options of [{ prefix: "library/%" }, { limit: 0 }, { limit: 101 }, { cursor: "?" }])
    await assert.rejects(() => store.scan(options), denied(400));
});

test("D1 keeps long restored namespace keys isolated and enforces the 512-character limit", async (t) => {
  const { store } = d1Fixture(t),
    key = "restore/" + "r".repeat(80) + "/library-version/" + "m".repeat(150) + "/1234567890";
  await store.commit(request([{ key, revision: 0, value: "candidate only" }]));
  assert.equal((await store.get(key)).value, "candidate only");
  assert.deepEqual((await store.scan({ prefix: "library-version/" })).rows, []);
  assert.equal((await store.scan({ prefix: "restore/" })).rows[0].key, key);
  await assert.rejects(() => store.get("x".repeat(513)), denied(400));
});

test("D1 blob operations delegate only to the explicit blob store and never mask failures", async (t) => {
  const { db } = d1Fixture(t),
    calls = [],
    bytes = new TextEncoder().encode("%PDF-1.7\nsynthetic");
  const store = new D1Store(db, {
    async putBlob(id, data, type) {
      calls.push(["put", id, type]);
      assert.equal(data, bytes);
      return { id, sha256: await hash(data) };
    },
    async getBlob(id) {
      calls.push(["get", id]);
      throw new Error("synthetic missing blob");
    },
  });
  assert.equal(
    (await store.putBlob("synthetic-blob", bytes, "application/pdf")).sha256,
    await hash(bytes),
  );
  await assert.rejects(() => store.getBlob("synthetic-blob"), /synthetic missing blob/);
  assert.deepEqual(calls, [
    ["put", "synthetic-blob", "application/pdf"],
    ["get", "synthetic-blob"],
  ]);
  assert.equal(db.reads.length, 0);
});

async function teacherLogin(f, teacher) {
  const pending = await f.auth.createPending(
    { sub: "synthetic-" + teacher.account.id, email: teacher.account.email, hd: "goedu.kr" },
    "teacher",
  );
  return f.auth.finish(pending, {
    key: teacher.key,
    schoolId: "test-school",
    schoolKey: f.issued.schoolKey,
  });
}

test("SchoolAuth and SchoolService run on D1 with isolated counseling, history and session revocation", async (t) => {
  const { store } = d1Fixture(t),
    f = await fixture(store),
    student = await f.register("d1-student"),
    other = await f.register("d1-other"),
    teacher = await f.register("d1-teacher", "teacher");
  await f.group([teacher], [student]);
  const token = await teacherLogin(f, teacher),
    actor = await f.auth.session(token);
  assert.equal(actor.id, teacher.account.id);
  assert.deepEqual(
    (await f.service.view(actor)).students.map((s) => s.id),
    [student.student.id],
  );
  await assert.rejects(() => f.service.view(actor, other.student.id), denied(404));
  const id = crypto.randomUUID();
  await f.write(teacher, student, "counseling", {}, id);
  await f.write(teacher, student, "feedback", { feedbackPublication: "published" });
  assert.equal(
    (await f.service.view(student.account, student.student.id)).document.entries.length,
    1,
  );
  await f.write(teacher, student, "counseling", {
    id,
    revision: 1,
    body: "updated synthetic counseling",
  });
  assert.equal(
    (await f.service.history(actor, student.student.id, id, 1)).body,
    "가설을 세우고 자료를 비교한다.",
  );
  await f.service.write(f.admin.id, crypto.randomUUID(), "account", {
    id: actor.id,
    reissue: true,
  });
  await assert.rejects(() => f.auth.session(token), denied(401));
});

test("D1 assignment revocation between service validation and commit prevents the pending save", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store),
    student = await f.register("d1-race-student"),
    teacher = await f.register("d1-race-teacher", "teacher");
  const groupId = await f.group([teacher], [student]);
  db.beforeBatch = () => f.group([], [], groupId);
  await assert.rejects(() => f.write(teacher, student, "feedback"), conflict);
  assert.equal((await store.get("student/" + student.student.id)).value.entries.length, 0);
  await assert.rejects(() => f.service.view(teacher.account, student.student.id), denied(404));
});

test("D1 account revocation between service validation and commit prevents a pending save", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store),
    student = await f.register("d1-account-student"),
    teacher = await f.register("d1-account-teacher", "teacher");
  await f.group([teacher], [student]);
  db.beforeBatch = () =>
    f.service.write(f.admin.id, crypto.randomUUID(), "account", {
      id: teacher.account.id,
      active: false,
    });
  await assert.rejects(() => f.write(teacher, student, "feedback"), conflict);
  assert.equal((await store.get("student/" + student.student.id)).value.entries.length, 0);
});

test("D1 service receipt recovers a lost save response without duplicating entries", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store),
    student = await f.register("d1-lost-student"),
    id = crypto.randomUUID();
  db.loseResponse = true;
  await assert.rejects(() => f.write(student, student, "plan", {}, id), denied(503));
  await f.write(student, student, "plan", {}, id);
  assert.equal(
    (await f.service.view(student.account, student.student.id)).document.entries.length,
    1,
  );
});

test("local Cloudflare D1 runs the migration, atomic guards, replay and SchoolAuth without Google", async (t) => {
  const require = createRequire(import.meta.url),
    wranglerRequire = createRequire(require.resolve("wrangler"));
  const { Miniflare } = wranglerRequire("miniflare");
  const runtime = new Miniflare({
    modules: true,
    script: 'export default { fetch() { return new Response("local synthetic D1 only"); } };',
    compatibilityDate: "2026-05-15",
    d1Databases: ["DB"],
    d1Persist: false,
  });
  t.after(() => runtime.dispose());
  const db = await runtime.getD1Database("DB");
  // D1 exec uses a line per SQL statement. Keep complete trigger bodies on their
  // own line, including their internal semicolons, using this exact migration.
  const migration = readFileSync(
    new URL("../migrations/trace-school/0001_trace_school.sql", import.meta.url),
    "utf8",
  )
    .replace(/--[^\n]*/g, "")
    .trim()
    .split(/\n(?=CREATE )/)
    .map((statement) => statement.replace(/\s+/g, " ").trim())
    .join("\n");
  await db.exec(migration);
  const store = new D1Store(db, new MemoryStore());
  const original = request(
    Array.from({ length: 100 }, (_, i) => ({
      key: "local/" + i,
      revision: 0,
      value: { n: i, verified: true },
    })),
  );
  await store.commit(original);
  await store.commit(original);
  assert.ok(
    (await store.getMany(original.changes.map((c) => c.key))).every(
      (r) => r.revision === 1 && r.value.verified === true,
    ),
  );
  await assert.rejects(
    () =>
      store.commit(
        request([
          { key: "local/new", revision: 0, value: "must rollback" },
          { key: "local/0", revision: 0 },
        ]),
      ),
    conflict,
  );
  assert.equal((await store.get("local/new")).revision, 0);
  await assert.rejects(
    () =>
      store.commit(
        request([{ key: "local/0", revision: 1, value: "different request" }], original.id),
      ),
    conflict,
  );
  const f = await fixture(store),
    teacher = await f.register("d1-local-teacher", "teacher"),
    token = await teacherLogin(f, teacher);
  assert.equal((await f.auth.session(token)).role, "teacher");
  await f.auth.logout(token);
  await assert.rejects(() => f.auth.session(token), denied(401));
});

test("trusted restore preserves source revisions only for absent rows and remains replay-safe", async (t) => {
  const { db, store } = d1Fixture(t),
    original = request([
      {
        key: "review-data/synthetic-student",
        revision: 0,
        restoreRevision: 7,
        value: { sourceVersion: "v7" },
      },
    ]);
  db.loseResponse = true;
  await assert.rejects(() => store.commit(original), denied(503));
  await store.commit(original);
  assert.deepEqual(await store.get("review-data/synthetic-student"), {
    key: "review-data/synthetic-student",
    revision: 7,
    value: { sourceVersion: "v7" },
  });
  await store.commit(
    request([
      { key: "review-data/synthetic-student", revision: 7, value: { sourceVersion: "v8" } },
    ]),
  );
  await store.commit(original);
  assert.equal((await store.get("review-data/synthetic-student")).revision, 8);
  await assert.rejects(
    () =>
      store.commit(
        request([
          {
            key: "review-data/synthetic-student",
            revision: 0,
            restoreRevision: 9,
            value: { sourceVersion: "forged" },
          },
        ]),
      ),
    conflict,
  );
  for (const change of [
    { key: "new/a", revision: 1, restoreRevision: 7, value: 1 },
    { key: "new/a", revision: 0, restoreRevision: 7 },
    ...[undefined, null, 0, -1, 1.5, "7", Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1].map(
      (restoreRevision) => ({ key: "new/a", revision: 0, restoreRevision, value: 1 }),
    ),
  ])
    await assert.rejects(() => store.commit(request([change])), denied(400));
  assert.equal((await store.get("new/a")).revision, 0);
  await store.commit(request([{ key: "deleted/a", revision: 0, value: null }]));
  await assert.rejects(
    () =>
      store.commit(
        request([
          { key: "deleted/a", revision: 0, restoreRevision: 4, value: { resurrect: true } },
        ]),
      ),
    conflict,
  );
});
