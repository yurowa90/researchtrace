// Local route handlers only. Synthetic identities, SQLite-backed D1, no Google network.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { GET as getSchool } from "../app/api/trace/school/route.ts";
import { GET as getReview, POST as postReview } from "../app/api/trace/review/route.ts";
import { randomKey } from "../lib/trace/crypto.ts";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { fixture } from "./trace-fixture.mjs";

const origin = "https://sessions.school.test";

async function school(t) {
  const { db, store } = d1Fixture(t);
  const f = await fixture(store);
  const env = globalThis.__portalTestEnv;
  const original = { ...env };
  t.after(() => {
    for (const key of Object.keys(env)) delete env[key];
    Object.assign(env, original);
  });
  Object.assign(env, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: randomKey(),
    TRACE_SCHOOL_STORAGE: "d1",
    TRACE_SCHOOL_STORAGE_ID: randomUUID(),
    TRACE_SCHOOL_DB: db,
  });
  const network = t.mock.method(globalThis, "fetch", () =>
    assert.fail("Unexpected external request"),
  );
  t.after(() => assert.equal(network.mock.callCount(), 0));
  return { ...f, db };
}

async function login(f, { account, key, student }) {
  const pending = await f.auth.createPending(
    {
      sub: "synthetic-" + account.id,
      email: account.email,
      ...(student ? {} : { hd: "goedu.kr" }),
    },
    account.role,
  );
  return f.auth.finish(pending, {
    key,
    ...(student ? { name: account.name, number: student.number, birthDate: "2010-01-02" } : {}),
  });
}

async function route(token, studentId, { portal = false, payload, status = 200 } = {}) {
  const path = portal ? "school" : "review";
  const handler = portal ? getSchool : payload ? postReview : getReview;
  const response = await handler(
    new Request(origin + "/api/trace/" + path + "?student=" + studentId, {
      method: payload ? "POST" : "GET",
      headers: {
        origin,
        cookie: "__Host-trace-session=" + token,
        "Content-Type": "application/json",
      },
      ...(payload ? { body: JSON.stringify({ ...payload, studentId }) } : {}),
    }),
  );
  assert.equal(response.status, status);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  const result = await response.json();
  if (status !== 200) assert.deepEqual(Object.keys(result), ["error"]);
  return result;
}

function evaluation(summary, status = "draft") {
  return {
    requestId: randomUUID(),
    action: "saveEvaluation",
    input: {
      revision: 0,
      evaluation: { status, summary, ratings: [], dataRevision: 0, questions: "", nextSteps: "" },
    },
  };
}

test("G43 parallel review and school requests isolate 25 students and five overlapping teacher sessions", async (t) => {
  const f = await school(t);
  const teachers = [],
    students = [];
  for (let i = 0; i < 5; i++) teachers.push(await f.register("mentor-" + i, "teacher"));
  for (let i = 0; i < 25; i++)
    students.push(
      await f.register("pupil-" + i, "student", {
        grade: 2,
        number: String(20101 + i),
      }),
    );
  // Every mentor has two groups. Each student has two mentors.
  const groups = [];
  for (let i = 0; i < 5; i++)
    groups.push(
      await f.group(
        [teachers[i], teachers[(i + 1) % 5]],
        students.filter((_, j) => j % 5 === i),
      ),
    );
  const tokens = await Promise.all([...teachers, ...students].map((user) => login(f, user)));
  assert.equal(new Set(tokens).size, 30);
  const cases = students.map(({ student }, i) => ({
    sid: student.id,
    author: tokens[i % 5],
    assigned: [tokens[i % 5], tokens[(i + 1) % 5]],
    partner: tokens[(i + 1) % 5],
    stranger: tokens[(i + 2) % 5],
    pupil: tokens[i + 5],
    draft: evaluation(randomUUID()),
  }));
  async function checkRosters() {
    await Promise.all(
      teachers.map(async ({ account }, i) => {
        const portal = await route(tokens[i], "", { portal: true });
        assert.equal(portal.viewer.id, account.id);
        const assigned = cases.filter((c) => c.assigned.includes(tokens[i]));
        const expected = assigned.map((c) => c.sid).sort();
        assert.deepEqual(portal.students.map((s) => s.id).sort(), expected);
        assert.deepEqual(portal.groups.flatMap((g) => g.students).sort(), expected);
        const response = JSON.stringify(portal);
        for (const [j, row] of cases.entries()) {
          if (!expected.includes(row.sid)) {
            assert.ok(!response.includes(row.sid));
            assert.ok(!response.includes(students[j].account.id));
            assert.ok(!response.includes(JSON.stringify(students[j].student.name)));
          }
          assert.ok(!response.includes(row.draft.input.evaluation.summary));
        }
      }),
    );
  }
  await Promise.all(cases.map((c) => route(c.author, c.sid, { payload: c.draft })));
  await checkRosters();

  await Promise.all(
    cases.map(async (c) => {
      const [author, peer, outsider, student, ownPortal, hiddenPortal] = await Promise.all([
        route(c.author, c.sid),
        route(c.partner, c.sid),
        route(c.stranger, c.sid, { status: 404 }),
        route(c.pupil, c.sid, { status: 403 }),
        route(c.pupil, c.sid, { portal: true }),
        route(c.stranger, c.sid, { portal: true, status: 404 }),
      ]);
      assert.equal(author.student.id, c.sid);
      assert.equal(peer.student.id, c.sid);
      assert.deepEqual(
        author.evaluations.map((e) => e.summary),
        [c.draft.input.evaluation.summary],
      );
      assert.deepEqual(peer.evaluations, []);
      assert.deepEqual(
        ownPortal.students.map((s) => s.id),
        [c.sid],
      );
      assert.deepEqual(ownPortal.groups, []);
      const denied = JSON.stringify([outsider, student, hiddenPortal]);
      const others = JSON.stringify([peer, ownPortal, outsider, student, hiddenPortal]);
      for (const row of cases) {
        assert.ok(!denied.includes(row.sid));
        if (row.sid !== c.sid) assert.ok(!others.includes(row.sid));
        assert.ok(!others.includes(row.draft.requestId));
        assert.ok(!others.includes(row.draft.input.evaluation.summary));
      }
    }),
  );

  // Rotate one group without issuing any new cookies. Its original author must
  // also lose the ability to replay a previously successful private operation.
  await f.group(
    [teachers[1], teachers[2]],
    students.filter((_, i) => i % 5 === 0),
    groups[0],
  );
  for (const [i, c] of cases.entries()) {
    if (i % 5 === 0) c.assigned = [c.partner, c.stranger];
  }
  await checkRosters();
  await Promise.all(
    cases
      .filter((_, i) => i % 5 === 0)
      .map(async (c) => {
        const [missing, replay, next] = await Promise.all([
          route(c.author, c.sid, { status: 404 }),
          route(c.author, c.sid, { payload: c.draft, status: 404 }),
          route(c.stranger, c.sid),
        ]);
        assert.deepEqual(missing, replay);
        assert.deepEqual(next.evaluations, []);
        assert.equal(next.student.id, c.sid);
        assert.ok(!JSON.stringify(next).includes(c.draft.input.evaluation.summary));
      }),
  );
});

test("G43 two teacher sessions racing on one board preserve both comments only after a fresh revision", async (t) => {
  const f = await school(t);
  const a = await f.register("first", "teacher"),
    b = await f.register("second", "teacher");
  const pupil = await f.register("target");
  await f.group([a, b], [pupil]);
  const [first, second] = await Promise.all([login(f, a), login(f, b)]);
  const sid = pupil.student.id;
  const shared = evaluation("가상 평가", "shared");
  await route(first, sid, { payload: shared });
  const comment = () => ({
    requestId: randomUUID(),
    action: "addComment",
    input: { revision: 1, evaluationId: shared.requestId, body: randomUUID() },
  });
  const late = comment(),
    winner = comment();
  // Force the second write to commit after the first has read the same board
  // revision but before it runs its guarded transaction.
  let committed;
  f.db.beforeBatch = async () => {
    committed = await route(second, sid, { payload: winner });
  };
  const conflict = await route(first, sid, { payload: late, status: 409 });
  assert.deepEqual(committed, { saved: true });
  assert.ok(!JSON.stringify(conflict).includes(winner.input.body));
  const view = await route(first, sid);
  assert.equal(view.boardRevision, 2);
  assert.deepEqual(
    view.comments.map((c) => c.id),
    [winner.requestId],
  );
  const retry = { ...late, input: { ...late.input, revision: view.boardRevision } };
  await Promise.all([
    route(second, sid, { payload: winner }),
    route(first, sid, { payload: retry }),
  ]);
  const final = await Promise.all([first, second].map((token) => route(token, sid)));
  for (const board of final) {
    assert.equal(board.boardRevision, 3);
    assert.deepEqual(
      board.comments.map((c) => [c.authorId, c.id, c.body]),
      [
        [b.account.id, winner.requestId, winner.input.body],
        [a.account.id, late.requestId, late.input.body],
      ],
    );
  }
});

test("G43 reassignment during a teacher write cannot leave a private draft or a success receipt", async (t) => {
  const f = await school(t);
  const oldTeacher = await f.register("previous", "teacher");
  const newTeacher = await f.register("replacement", "teacher");
  const student = await f.register("participant");
  const group = await f.group([oldTeacher], [student]);
  const [previous, replacement] = await Promise.all([login(f, oldTeacher), login(f, newTeacher)]);
  const sid = student.student.id;
  const draft = evaluation(randomUUID());
  f.db.beforeBatch = () => f.group([newTeacher], [student], group);
  await route(previous, sid, { payload: draft, status: 409 });
  const [replay, view, admin] = await Promise.all([
    route(previous, sid, { payload: draft, status: 404 }),
    route(replacement, sid),
    route(f.adminToken, sid),
  ]);
  assert.ok(!JSON.stringify([replay, view, admin]).includes(draft.input.evaluation.summary));
  assert.equal(view.boardRevision, 0);
  assert.deepEqual(admin.evaluations, []);
  await f.group([oldTeacher, newTeacher], [student], group);
  // Retrying the same request as an authorized teacher must really commit.
  await route(previous, sid, { payload: draft });
  assert.equal((await route(previous, sid)).boardRevision, 1);
  assert.deepEqual((await route(replacement, sid)).evaluations, []);
});
