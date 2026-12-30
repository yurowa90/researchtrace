import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SQLiteD1 } from "./trace-d1-fixture.mjs";
import { D1Store } from "../lib/trace/d1-store.ts";

import { randomUUID } from "node:crypto";
import { hash, randomKey } from "../lib/trace/crypto.ts";
import { D1Backup, restoreFromManifest } from "../lib/trace/d1-backup.ts";
import { ReviewService } from "../lib/trace/review-service.ts";
import { parseRecord } from "../lib/trace/record-extract/parse.ts";
import {
  extractionCandidateDigest,
  requiredExtractionFields,
  requiredSampleRows,
  warningConfirmationKeys,
} from "../lib/trace/record-extract/review.ts";
import { recordFixture, replaceText } from "./fixtures/record-extract/corpus.mjs";
import { diskSchool } from "./g39-storage-helper.mjs";
import { fixture } from "./trace-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";

test("G39 D1 reopens the same SQLite file without rerunning the migration", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trace-g39-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "school.sqlite");
  const db = new SQLiteD1(path);
  const key = "test/g39";
  try {
    await new D1Store(db).commit({
      id: randomUUID(),
      changes: [{ key, revision: 0, value: "synthetic" }],
    });
  } finally {
    db.close();
  }
  const next = new SQLiteD1(path, { initialize: false });
  try {
    assert.deepEqual(await new D1Store(next).get(key), { key, revision: 1, value: "synthetic" });
  } finally {
    next.close();
  }
});

const pdf = new Uint8Array(
  readFileSync(new URL("./fixtures/record-extract/pdf/synthetic-2022.pdf", import.meta.url)),
);

async function school(t, count = 1, google) {
  const f = google ? await fixture(google.store) : await diskSchool();
  if (!google) t.after(f.cleanup);
  const teacher = await f.register("assigned", "teacher");
  const students = [];
  for (let n = 1; n <= count; n++) {
    students.push(
      await f.register("합성학생" + String.fromCodePoint(0xac00 + n - 1), "student", {
        number: String(20100 + n),
        grade: 2,
      }),
    );
  }
  const group = await f.group([teacher], students);
  const review = () => new ReviewService(f.store, f.secret);
  return Object.assign(f, { teacher, students, groupId: group, review });
}

// This is a storage test. The parser reads synthetic coordinates, never PDF pixels.
// For the class, distinct byte markers identify the corresponding test files.
async function attach(f, n = 1) {
  const student = f.students[n - 1].student;
  const sid = student.id,
    attachmentId = randomUUID();
  const score = f.students.length === 1 ? 90 : 60 + n;
  const bytes =
    f.students.length === 1
      ? pdf
      : new TextEncoder().encode(`%PDF-1.7\n% SYNTHETIC ${n} ${score}\n%%EOF`);
  await f.service.attach(
    f.admin.id,
    attachmentId,
    sid,
    2026,
    "synthetic.pdf",
    bytes,
    "application/pdf",
  );
  const { pages, context } = recordFixture();
  if (f.students.length > 1) {
    replaceText({ pages }, "합성학생가", student.name);
    replaceText(
      { pages },
      "1",
      String(n),
      (item, page) => page.page === 1 && item.x === 0.19 && item.y === 100 / 1400,
    );
    replaceText({ pages }, "90/70.0", `${score}/70.0`);
  }
  const sha256 = await hash(bytes);
  const { data, issues, identity } = parseRecord(pages, {
    ...context,
    studentId: sid,
    attachmentId,
    sha256,
    expectedIdentity: { ...context.expectedIdentity, name: student.name, numberInClass: n },
  });
  assert.equal(identity, "matched");
  assert.equal(data.grades[0].rawScore, score);
  const build = async (revision = 0, sourceLabel = data.sourceLabel) => {
    const candidate = { ...data, sourceLabel };
    const extraction = {
      directoryRevision: (await f.service.directory()).revision,
      studentRevision: (await f.store.get("student/" + sid)).revision,
      baseDataRevision: revision,
      attachmentId,
      sha256,
      extractorVersion: context.extractorVersion,
      layoutVersion: context.layoutVersion,
      issues,
      review: {
        identityConfirmed: true,
        confirmedFields: requiredExtractionFields(candidate),
        sampledRows: await requiredSampleRows(candidate),
        acknowledgedWarnings: warningConfirmationKeys({ issues }),
        excludedRows: [],
        removedRows: [],
      },
    };
    extraction.candidateDigest = await extractionCandidateDigest(candidate, extraction);
    return { revision, data: candidate, extraction };
  };
  const save = (input, id = randomUUID(), actor = f.admin) =>
    f.review().write(actor.id, id, sid, "saveData", input, actor);
  return { sid, attachmentId, bytes, build, save };
}

test("G39 D1 keeps 25 distinct reviewed students and their files in one school across a restart", async (t) => {
  const f = await school(t, 25);
  const cases = await Promise.all(f.students.map((_, i) => attach(f, i + 1)));
  const inputs = await Promise.all(cases.map((c) => c.build()));
  await Promise.all(cases.map((c, i) => c.save(inputs[i])));
  const old = f.db.sql;
  await f.reopen();
  assert.equal(old.isOpen, false);
  const pending = await f.auth.createPending(
    { sub: "assigned-sub", email: f.teacher.account.email, hd: "goedu.kr" },
    "teacher",
  );
  const token = await f.auth.finish(pending, { key: f.teacher.key });
  const teacher = await f.auth.session(token);
  assert.equal((await f.service.directory()).value.students.length, 25);
  assert.equal((await f.store.scan({ prefix: "audit/review-extraction/" })).rows.length, 25);
  for (const [i, c] of cases.entries()) {
    const view = await f.review().view(teacher, c.sid);
    assert.equal(view.dataRevision, 1);
    assert.equal(view.student.number, String(20101 + i));
    assert.equal(view.data.grades[0].rawScore, 61 + i);
    assert.deepEqual(view.data, inputs[i].data);
    assert.deepEqual((await f.service.file(teacher, c.sid, c.attachmentId)).bytes, c.bytes);
    await assert.rejects(f.service.file(teacher, c.sid, cases[(i + 1) % 25].attachmentId), {
      status: 404,
    });
  }
  await f.group([], f.students, f.groupId);
  await f.reopen();
  const removed = await f.auth.session(token);
  for (const c of cases) {
    await assert.rejects(f.review().view(removed, c.sid), { status: 404 });
    await assert.rejects(f.service.file(removed, c.sid, c.attachmentId), { status: 404 });
  }
});

for (const backend of ["D1", "Apps Script"]) {
  test(`G39 ${backend} rolls back failed saves and replays a committed response loss exactly once`, async (t) => {
    const h = backend === "Apps Script" ? traceHarness() : null;
    const f = await school(t, 1, h);
    const c = await attach(f);
    const id = randomUUID(),
      input = await c.build();
    const keys = [
      "review-data/" + c.sid,
      "audit/review-extraction/" + c.sid + "/" + id,
      "secure-result/" + f.admin.id + "_review_" + id,
    ];
    const before = await f.store.getMany(keys);
    if (h) h.failBatch();
    else f.db.failAt = 1;
    await assert.rejects(c.save(input, id), { status: 503 });
    if (!h) await f.reopen();
    assert.deepEqual(await f.store.getMany(keys), before);
    if (h) h.loseBatch();
    else f.db.loseResponse = true;
    await assert.rejects(c.save(input, id), { status: 503 });
    if (!h) await f.reopen();
    const committed = await f.store.getMany(keys);
    assert.deepEqual(
      committed.map((row) => row.revision),
      [1, 1, 1],
    );
    assert.deepEqual(committed[0].value, input.data);
    assert.equal(committed[1].value.confirmedFieldCount, 157);
    assert.equal(committed[1].value.warningCount, 1);
    assert.deepEqual(await c.save(input, id), { saved: true });
    await assert.rejects(c.save(await c.build(1, "다른 입력"), id), { status: 409 });
    await assert.rejects(c.save(input), { status: 409 });
    assert.deepEqual(await f.store.getMany(keys), committed);
    const teacher = f.teacher.account;
    assert.deepEqual((await f.review().view(teacher, c.sid)).data, input.data);
    assert.deepEqual((await f.service.file(teacher, c.sid, c.attachmentId)).bytes, pdf);
    await assert.rejects(c.save(input, id, teacher), { status: 403 });
    await assert.rejects(f.review().view(f.students[0].account, c.sid), { status: 403 });
    await assert.rejects(f.service.file(f.students[0].account, c.sid, c.attachmentId), {
      status: 404,
    });
  });
}

test("G39 D1 rejects a concurrent stale save and a suspended teacher after reopening", async (t) => {
  const f = await school(t),
    c = await attach(f);
  const first = await c.build(),
    stale = await c.build(0, "이전 자료"),
    id = randomUUID();
  f.db.beforeBatch = () => c.save(first);
  await assert.rejects(c.save(stale, id), { status: 409 });
  const teacher = f.teacher.account;
  await f.service.write(f.admin.id, randomUUID(), "account", { id: teacher.id, active: false });
  await f.reopen();
  assert.equal((await f.store.get("audit/review-extraction/" + c.sid + "/" + id)).revision, 0);
  const view = await f.review().view(f.admin, c.sid);
  assert.equal(view.dataRevision, 1);
  assert.deepEqual(view.data, first.data);
  await assert.rejects(f.review().view(teacher, c.sid), { status: 401 });
  await assert.rejects(f.service.file(teacher, c.sid, c.attachmentId), { status: 404 });
});

async function snapshot(f) {
  const c = await attach(f),
    id = randomUUID();
  await c.save(await c.build());
  await c.save(await c.build(1, "수정 자료"), id);
  const expected = await f.store.getMany([
    "review-data/" + c.sid,
    "review-data-history/" + c.sid + "/1",
    "audit/review-extraction/" + c.sid + "/" + id,
  ]);
  assert.deepEqual(
    expected.map((row) => row.revision),
    [2, 1, 1],
  );
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  const request = { id: randomUUID(), actorId: f.admin.id, version: f.admin.credentialVersion };
  return { expected, request, attachmentId: c.attachmentId };
}

async function advance(call, action, field) {
  let state;
  for (let i = 0; i < 200; i++) {
    state = await call(action);
    if (state[field] === "complete") return state;
  }
  assert.fail("Backup did not finish: " + state[field]);
}

test("G39 D1 encrypted backup survives a restart and restores history and PDF to a separate SQLite file", async (t) => {
  const f = await school(t);
  const { expected, request, attachmentId } = await snapshot(f);
  const options = {
    storageId: "g39-synthetic-storage",
    authSecret: f.secret,
    backupSecret: randomKey(),
  };
  const call = (action) =>
    new D1Backup(f.store, () => f.drive, options).rpc("trace.backup", { ...request, action });
  await call("start");
  await call("step");
  await f.reopen();
  const { manifest } = await advance(call, "step", "status");
  await f.reopen();
  const drive = {
    readFile(id, options) {
      assert.equal(options.scope, "backups");
      return f.drive.readFile(id, options);
    },
  };
  const dir = mkdtempSync(join(tmpdir(), "trace-g39-restore-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "restore.sqlite");
  for (const initialize of [true, false]) {
    const target = new SQLiteD1(path, { initialize });
    try {
      const store = new D1Store(target);
      if (initialize) {
        await assert.rejects(
          restoreFromManifest(store, drive, { ...options, backupSecret: randomKey() }, manifest),
          { status: 503 },
        );
        assert.equal((await store.scan()).rows.length, 0);
      }
      const restored = await restoreFromManifest(store, drive, options, manifest);
      assert.equal(restored.productionChanged, false);
      assert.equal(restored.files, 1);
      assert.deepEqual(await restored.store.getMany(expected.map((r) => r.key)), expected);
      assert.deepEqual(await restored.store.getBlob(attachmentId), pdf);
    } finally {
      target.close();
    }
  }
});

test("G39 Apps Script backup rehearses reviewed data and PDF with the original files unavailable", async (t) => {
  const h = traceHarness();
  const f = await school(t, 1, h);
  const { expected, request, attachmentId } = await snapshot(f);
  const call = (action) => h.rpc("trace.backup", { ...request, action });
  call("start");
  await advance(call, "step", "status");
  for (const file of h.files.values()) {
    if (file.parent === "records" || file.parent === "results") h.forbidden.add(file.id);
  }
  await advance(call, "rehearse", "rehearsalStatus");
  const job = h.context.traceRead(h.config, "backup/" + request.id).value;
  const candidate = h.context.traceCandidate(h.config, job);
  const restored = expected.map((r) => h.context.traceRead(candidate, r.key));
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), expected);
  const bytes = h.context.traceBlob(candidate, attachmentId).file.getBlob().getBytes();
  assert.deepEqual(new Uint8Array(bytes), pdf);
});
