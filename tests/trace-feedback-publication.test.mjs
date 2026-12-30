import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";

async function setup() {
  const f = await fixture();
  const s = await f.register("portfolio-student");
  const t = await f.register("portfolio-teacher", "teacher");
  const other = await f.register("portfolio-other", "teacher");
  await f.group([t, other], [s]);
  const id = crypto.randomUUID();
  const view = (who) => f.service.view(who.account || who, s.student.id);
  const edit = (revision, publication) =>
    f.write(t, s, "feedback", { id, revision, feedbackPublication: publication });
  return { ...f, s, t, other, id, view, edit };
}

test("new feedback is a private draft; only author and administrator can see it", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", {}, f.id);
  for (const who of [f.s, f.other]) assert.deepEqual((await f.view(who)).document.entries, []);
  for (const who of [f.t, f.admin])
    assert.equal((await f.view(who)).document.entries[0].feedbackPublication, "draft");
});

test("explicit publication and withdrawal preserve history without exposing withdrawn versions", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", {}, f.id);
  await f.edit(1, "published");
  assert.equal((await f.view(f.s)).document.entries.length, 1);
  await f.edit(2, "withdrawn");
  assert.deepEqual((await f.view(f.s)).document.entries, []);
  await assert.rejects(
    () => f.service.history(f.s.account, f.s.student.id, f.id, 2),
    (e) => e.status === 404,
  );
});

test("private feedback changes do not alter the student response or its revision", async () => {
  const f = await setup();
  await f.write(f.s, f.s, "plan");
  const before = await f.view(f.s);
  await f.write(f.t, f.s, "feedback", {}, f.id);
  assert.deepEqual(await f.view(f.s), before);
});

test("publication state on a student record is rejected without persisting a record", async () => {
  const f = await setup();
  await assert.rejects(
    () => f.write(f.s, f.s, "plan", { feedbackPublication: "published" }),
    (e) => e.status === 400 || e.name === "ZodError",
  );
  assert.deepEqual((await f.view(f.s)).document.entries, []);
});

test("portfolio includes all public pages and excludes private teacher material", async () => {
  const f = await setup();
  for (let i = 0; i < 31; i++) await f.write(f.s, f.s, "activity");
  await f.write(f.t, f.s, "feedback", {}, f.id);
  await f.write(f.t, f.s, "counseling");
  await f.write(f.admin, f.s, "analysis");
  const out = await f.service.portfolio(f.s.account, f.s.student.id);
  assert.equal(out.entries.length, 31);
  for (const forbidden of ["authorId", "sharedWith", "feedbackPublication", "files", "accountId"])
    assert.ok(!JSON.stringify(out).includes('"' + forbidden + '"'));
  assert.ok(out.sourceVersion);
  assert.ok(Number.isFinite(Date.parse(out.generatedAt)));
});

for (const method of ["view", "portfolio"]) {
  for (const field of ["authorId", "year"]) {
    test(`G13 ${method} rejects a question whose ${field} differs from its summary`, async () => {
      const f = await setup();
      await f.write(f.s, f.s, "question", { year: 2026 }, f.id);
      const body = f.store.rows.get(`entry/${f.s.student.id}/${f.id}`).value;
      body[field] = field === "year" ? 2025 : (await f.register("peer")).account.id;
      await assert.rejects(
        () => f.service[method](f.s.account, f.s.student.id),
        (e) => e.status === 409,
      );
    });
  }

  test(`G13 ${method} reads only the student's own questions across years`, async () => {
    const f = await setup();
    const peer = await f.register("peer");
    const sid = f.s.student.id;
    await f.write(f.s, f.s, "question", { year: 2025, body: "빛은 어떻게 나아갈까?" });
    await f.write(f.s, f.s, "question", { year: 2026, body: "빛은 물에서 어떻게 꺾일까?" });
    await f.write(peer, peer, "question", { body: "다른 학생의 질문" }, f.id);
    // A misplaced question must be excluded even when its summary and body agree.
    const peerKey = `entry/${peer.student.id}/${f.id}`;
    const misplacedKey = `entry/${sid}/${f.id}`;
    const peerSummary = f.store.rows.get(`student/${peer.student.id}`).value.entries[0];
    f.store.rows.get(`student/${sid}`).value.entries.push(peerSummary);
    f.store.rows.set(misplacedKey, { ...f.store.rows.get(peerKey), key: misplacedKey });
    f.store.reads.length = 0;
    const result = await f.service[method](f.s.account, sid);
    const entries = method === "view" ? result.document.entries : result.entries;
    assert.deepEqual(entries.map((e) => [e.year, e.body]).sort(), [
      [2025, "빛은 어떻게 나아갈까?"],
      [2026, "빛은 물에서 어떻게 꺾일까?"],
    ]);
    await assert.rejects(
      () => f.service[method](f.s.account, peer.student.id),
      (e) => e.status === 404,
    );
    assert.ok(!f.store.reads.includes(peerKey));
    assert.ok(!f.store.reads.includes(misplacedKey));
  });
}

test("prompt rejects a summary and body publication mismatch", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", {}, f.id);
  for (const row of f.store.rows.values()) {
    if (row.value?.id === f.id) row.value.feedbackPublication = "draft";
    for (const entry of row.value?.entries || [])
      if (entry.id === f.id) entry.feedbackPublication = "published";
  }
  await assert.rejects(
    () => f.service.prompt(f.s.account, f.s.student.id, [f.id]),
    (e) => e.status === 409,
  );
});

test("portfolio uses the same public projection for student, assigned teacher and administrator", async () => {
  const f = await setup();
  await f.write(f.s, f.s, "reflection");
  await f.write(f.t, f.s, "feedback", {}, f.id);
  const withoutTime = (value) => {
    const data = { ...value };
    delete data.generatedAt;
    return data;
  };
  const expected = withoutTime(await f.service.portfolio(f.s.account, f.s.student.id));
  for (const who of [f.t.account, f.other.account, f.admin])
    assert.deepEqual(withoutTime(await f.service.portfolio(who, f.s.student.id)), expected);
  const outsider = await f.register("portfolio-outsider", "teacher");
  await assert.rejects(
    () => f.service.portfolio(outsider.account, f.s.student.id),
    (e) => e.status === 404,
  );
});

test("portfolio read racing with withdrawal fails without returning the withdrawn body", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", { feedbackPublication: "published" }, f.id);
  let withdrew = false;
  f.store.beforeMany = async () => {
    await f.edit(1, "withdrawn");
    withdrew = true;
  };
  await assert.rejects(
    () => f.service.portfolio(f.s.account, f.s.student.id),
    (e) => e.status === 409,
  );
  assert.equal(withdrew, true);
});

test("another teacher cannot publish an author's draft and stale publication cannot overwrite it", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", {}, f.id);
  await assert.rejects(
    () =>
      f.write(f.other, f.s, "feedback", {
        id: f.id,
        revision: 1,
        feedbackPublication: "published",
      }),
    (e) => e.status === 403,
  );
  await assert.rejects(
    () => f.edit(0, "published"),
    (e) => e.status === 409,
  );
  assert.deepEqual((await f.view(f.s)).document.entries, []);
});

test("history cannot return a published version after withdrawal during the read", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", { feedbackPublication: "published" }, f.id);
  await f.edit(1, "published");
  const get = f.store.get.bind(f.store);
  let armed = true;
  f.store.get = async (key) => {
    const row = await get(key);
    if (armed && key === `history/${f.s.student.id}/${f.id}/1`) {
      armed = false;
      await f.edit(2, "withdrawn");
    }
    return row;
  };
  await assert.rejects(
    () => f.service.history(f.other.account, f.s.student.id, f.id, 1),
    (e) => e.status === 409,
  );
  assert.equal(armed, false);
});

test("withdrawn feedback history is inaccessible to another assigned teacher", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", { feedbackPublication: "published" }, f.id);
  await f.edit(1, "withdrawn");
  await assert.rejects(
    () => f.service.history(f.other.account, f.s.student.id, f.id, 1),
    (e) => e.status === 404,
  );
});

test("administrator cannot edit another teacher's feedback", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", {}, f.id);
  await assert.rejects(
    () =>
      f.write(f.admin, f.s, "feedback", {
        id: f.id,
        revision: 1,
        feedbackPublication: "published",
      }),
    (e) => e.status === 403,
  );
  assert.equal((await f.view(f.t)).document.entries[0].revision, 1);
});

test("repeated publication never exposes internal feedback metadata to the student", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", {}, f.id);
  await f.edit(1, "published");
  await f.edit(2, "published");
  const visible = (await f.view(f.s)).document.entries[0];
  assert.equal(visible.revision, 1);
  assert.equal(visible.authorId, "");
  assert.deepEqual(visible.sharedWith, []);
  for (const key of [
    "feedbackPublishedAt",
    "feedbackPublication",
    "feedbackPolicyVersion",
    "references",
  ])
    assert.equal(Object.hasOwn(visible, key), false, key);
  assert.equal((await f.view(f.t)).document.entries[0].revision, 3);
});

test("view rejects a teacher whose assignment is revoked while bodies are read", async () => {
  const f = await setup();
  await f.write(f.s, f.s, "activity");
  f.store.beforeMany = async () => {
    const directory = await f.service.directory();
    const group = directory.value.groups.find((g) => g.students.includes(f.s.student.id));
    await f.group([f.other], [f.s], group.id);
  };
  await assert.rejects(
    () => f.view(f.t),
    (e) => e.status === 409 || e.status === 404,
  );
});

test("legacy visibility has no deployment date gap but new-policy missing state fails closed", async () => {
  const f = await setup();
  await f.write(f.t, f.s, "feedback", {}, f.id);
  const alter = (fn) => {
    for (const row of f.store.rows.values()) {
      if (row.value?.id === f.id) fn(row.value);
      for (const e of row.value?.entries || []) if (e.id === f.id) fn(e);
    }
  };
  alter((e) => {
    delete e.feedbackPublication;
    delete e.feedbackPolicyVersion;
    e.createdAt = "2026-12-01T00:00:00Z";
  });
  assert.equal((await f.view(f.s)).document.entries.length, 1);
  alter((e) => {
    e.feedbackPolicyVersion = 2;
  });
  assert.deepEqual((await f.view(f.s)).document.entries, []);
});

test("portfolio supports 101 public records with the real store's 100-key read limit", async () => {
  const f = await setup();
  for (let i = 0; i < 101; i++) await f.write(f.s, f.s, "activity");
  const getMany = f.store.getMany.bind(f.store);
  f.store.getMany = async (keys) => {
    assert.ok(keys.length <= 100, "store read exceeded 100 keys");
    return getMany(keys);
  };
  assert.equal((await f.service.portfolio(f.s.account, f.s.student.id)).entries.length, 101);
});

test("portfolio includes exactly 300 public records and refuses 301 without partial output", async () => {
  const f = await setup();
  for (let i = 0; i < 300; i++) await f.write(f.s, f.s, "activity");
  assert.equal((await f.service.portfolio(f.s.account, f.s.student.id)).entries.length, 300);
  await f.write(f.t, f.s, "feedback", {}, f.id);
  assert.equal((await f.service.portfolio(f.s.account, f.s.student.id)).entries.length, 300);
  await f.write(f.s, f.s, "reflection");
  await assert.rejects(
    () => f.service.portfolio(f.s.account, f.s.student.id),
    (e) => e.status === 413 && /300/.test(e.message) && !e.entries,
  );
});
