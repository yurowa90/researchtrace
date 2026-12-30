import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { randomKey } from "../lib/trace/crypto.ts";
import { emptyReviewData } from "../lib/trace/review-model.ts";
import { ReviewService } from "../lib/trace/review-service.ts";
import { StudentGradeService } from "../lib/trace/student-grade-service.ts";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { fixture } from "./trace-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";

const ids = (students) => students.map((s) => s.id).sort();
const missing = { status: 404 };
const forbidden = { status: 403 };

async function school(store) {
  const f = await fixture(store);
  const { admin, auth, service } = f;
  const homeroom = (await f.register("g35-home", "teacher")).account;
  const mentor = (await f.register("g35-mentor", "teacher")).account;
  const schoolwide = (await f.register("g35-all", "teacher", { allStudents: true })).account;
  const manage = (action, input) => service.write(admin.id, randomUUID(), action, input);
  const assign = async (group) =>
    manage("saveGroup", { ...group, revision: (await service.directory()).revision });
  await manage("registerStudents", {
    year: 2026,
    students: [
      ...Array.from({ length: 25 }, (_, i) => ({
        number: String(20101 + i),
        name: "가상학생" + String.fromCharCode(65 + i),
      })),
      { number: "20201", name: "다른반대조" },
    ],
  });
  const { students, groups } = await service.view(admin);
  const cohort = students.filter((s) => s.className === "1반");
  assert.equal(cohort.length, 25);
  const outside = students.find((s) => s.className === "2반");
  await assign({
    ...groups.find((g) => g.kind === "class" && g.students.includes(cohort[0].id)),
    teachers: [homeroom.id],
  });
  const club = {
    id: randomUUID(),
    name: "가상 동아리",
    kind: "club",
    teachers: [mentor.id, homeroom.id],
    students: [cohort[0].id, outside.id],
  };
  // The homeroom teacher also advises the club, the mentor has a second overlapping group.
  await assign(club);
  const career = {
    id: randomUUID(),
    name: "가상 진로",
    kind: "career",
    teachers: [mentor.id],
    students: [cohort[0].id, cohort[1].id],
  };
  await assign(career);
  const { keys } = await manage("issueStudentKeys", { studentIds: ids(cohort) });
  const sessions = new Map();
  for (const { studentId, loginId, key } of keys) {
    const { session } = await auth.studentLogin(loginId, key, randomKey());
    sessions.set(studentId, session);
  }
  return {
    ...f,
    review: new ReviewService(store, f.secret),
    grades: new StudentGradeService(store),
    homeroom,
    mentor,
    schoolwide,
    manage,
    assign,
    club,
    career,
    cohort,
    outside,
    sessions,
  };
}

async function assertRoster(f, actor, allowed) {
  const view = await f.service.view(actor);
  assert.deepEqual(ids(view.students), ids(allowed));
  for (const student of [...f.cohort, f.outside]) {
    if (!allowed.includes(student)) {
      const json = JSON.stringify(view);
      assert.ok(!json.includes(student.id) && !json.includes(student.name));
    }
  }
}

async function seedAndCheckFiles(f) {
  const { service, review, admin, homeroom, mentor, schoolwide, cohort, outside } = f;
  const target = cohort[0];
  const everyone = [...cohort, outside];
  for (const actor of [admin, schoolwide, homeroom]) await assertRoster(f, actor, everyone);
  await assertRoster(f, mentor, [target, cohort[1], outside]);

  const files = new Map();
  for (const s of cohort) {
    const id = randomUUID();
    files.set(s.id, id);
    // Deliberately distinct synthetic payloads. This tests file scope, not PDF rendering.
    const bytes = new TextEncoder().encode("%PDF-1.7\nPRIVATE_FILE_" + s.id);
    await service.attach(admin.id, id, s.id, 2026, "PRIVATE_FILE.pdf", bytes, "application/pdf");
    await f.write(homeroom, s, "feedback", { body: "PRIVATE_DRAFT_" + s.id });
    await f.write(homeroom, s, "feedback", {
      body: "공개 의견 " + s.id,
      feedbackPublication: "published",
    });
    assert.deepEqual((await service.file(homeroom, s.id, id)).bytes, bytes);
    assert.deepEqual((await service.file(schoolwide, s.id, id)).bytes, bytes);
    if (f.career.students.includes(s.id)) {
      assert.deepEqual((await service.file(mentor, s.id, id)).bytes, bytes);
    } else {
      await assert.rejects(() => service.file(mentor, s.id, id), missing);
      await assert.rejects(() => review.view(mentor, s.id), missing);
    }
  }
  return files;
}

async function seedReview(f) {
  const { service, review, admin, homeroom, mentor, schoolwide, cohort } = f;
  const target = cohort[0],
    sid = target.id;
  const reviewWrite = (actor, action, input, id = randomUUID()) =>
    review.write(actor.id, id, sid, action, input, actor);
  await reviewWrite(admin, "saveData", {
    revision: 0,
    data: {
      ...emptyReviewData(),
      sourceLabel: "PRIVATE_SOURCE",
      sourceVersion: "v1",
      grades: [
        {
          id: "grade1",
          grade: 1,
          semester: 1,
          subject: "가상 수학",
          subjectGroup: "수학",
          credits: 3,
          scale: "rank5",
          rank: 2,
          achievement: "A",
          rawScore: 87,
          major: true,
          recommended: false,
          core: false,
          sourcePage: "PRIVATE_PAGE",
        },
      ],
      activities: [
        {
          id: "item1",
          grade: 1,
          semester: 1,
          kind: "subject",
          area: "",
          subject: "가상 수학",
          subjectGroup: "수학",
          credits: 3,
          sourcePage: "1",
          text: "PRIVATE_REMARK",
        },
      ],
    },
  });
  await f.write(homeroom, target, "counseling", { body: "PRIVATE_COUNSEL" });
  const evaluationId = randomUUID();
  await reviewWrite(
    homeroom,
    "saveEvaluation",
    {
      revision: 0,
      evaluation: {
        status: "shared",
        dataRevision: 1,
        summary: "PRIVATE_EVALUATION",
        questions: "",
        nextSteps: "",
        ratings: [
          { criterionId: "inquiry", score: null, reason: "가상 자료", evidenceIds: ["item1"] },
        ],
      },
    },
    evaluationId,
  );
  const comment = { revision: 1, evaluationId, body: "PRIVATE_COMMENT" };
  const commentId = randomUUID();
  await reviewWrite(mentor, "addComment", comment, commentId);
  for (const actor of [mentor, schoolwide, homeroom, admin]) {
    const board = await review.view(actor, sid);
    assert.equal(board.data.activities[0].text, "PRIVATE_REMARK");
    assert.equal(board.evaluations[0].summary, "PRIVATE_EVALUATION");
    assert.equal(board.comments[0].body, "PRIVATE_COMMENT");
    const document = (await service.view(actor, sid)).document;
    assert.equal(
      document.entries.some((e) => e.body === "PRIVATE_COUNSEL"),
      actor === homeroom || actor === admin,
    );
  }

  return (actor) => reviewWrite(actor, "addComment", comment, commentId);
}

async function checkStudents(f, files, retryComment) {
  const { service, review, grades, admin, homeroom, cohort, sessions } = f;
  const target = cohort[0],
    sid = target.id;
  const self = await f.auth.session(sessions.get(sid));
  const publish = { action: "publish", dataRevision: 1, publicationRevision: 0, confirmed: true };
  assert.equal((await service.portfolio(self, sid)).grades, null);
  for (const actor of [self, homeroom])
    await assert.rejects(() => grades.write(actor, sid, randomUUID(), publish), forbidden);
  await grades.write(admin, sid, randomUUID(), publish);

  for (const [i, s] of cohort.entries()) {
    const actor = await f.auth.session(sessions.get(s.id));
    const peer = cohort[(i + 1) % cohort.length];
    await assertRoster(f, actor, [s]);
    await assert.rejects(() => service.view(actor, peer.id), missing);
    await assert.rejects(() => service.portfolio(actor, peer.id), missing);
    await assert.rejects(() => service.file(actor, s.id, files.get(s.id)), missing);
    await assert.rejects(() => service.file(actor, peer.id, files.get(peer.id)), missing);
    await assert.rejects(() => review.view(actor, s.id), forbidden);
    await assert.rejects(() => retryComment(actor), forbidden);
    const personal = await service.view(actor, s.id);
    const preview = await service.view(admin, s.id, "student");
    assert.deepEqual(preview.document, personal.document);
    assert.deepEqual(personal.document.files, []);
    const portfolio = await service.portfolio(actor, s.id);
    if (s.id === sid) assert.equal(portfolio.grades.rows[0].rawScore, 87);
    else assert.equal(portfolio.grades, null);
    for (const { entries } of [personal.document, portfolio])
      assert.deepEqual(
        entries.map((e) => e.body),
        ["공개 의견 " + s.id],
      );
    assert.doesNotMatch(JSON.stringify([personal, preview, portfolio]), /PRIVATE_/);
  }

  const feedback = (await service.view(self, sid)).document.entries[0];
  await f.write(homeroom, target, "feedback", {
    id: feedback.id,
    revision: 1,
    feedbackPublication: "withdrawn",
    body: "PRIVATE_WITHDRAWN",
  });
  await grades.write(admin, sid, randomUUID(), { action: "retract", publicationRevision: 1 });
  const withdrawn = await service.portfolio(self, sid);
  assert.deepEqual(withdrawn.entries, []);
  assert.equal(withdrawn.grades, null);
  await assert.rejects(() => service.history(self, sid, feedback.id, 1), missing);
}

async function checkReassignmentAndGraduation(f, files, retryComment) {
  const {
    service,
    review,
    grades,
    admin,
    homeroom,
    mentor,
    schoolwide,
    cohort,
    outside,
    sessions,
  } = f;
  const target = cohort[0],
    sid = target.id;
  await f.assign({ ...f.club, teachers: [mentor.id], students: [outside.id] });
  await assertRoster(f, homeroom, cohort);
  await assert.rejects(() => service.view(homeroom, outside.id), missing);
  assert.equal((await review.view(mentor, sid)).comments.length, 1);
  await f.assign({ ...f.career, students: [cohort[1].id] });
  await assertRoster(f, mentor, [cohort[1], outside]);
  await assert.rejects(() => service.file(mentor, sid, files.get(sid)), missing);
  await assert.rejects(() => review.view(mentor, sid), missing);
  await assert.rejects(() => retryComment(mentor), missing);
  await assert.rejects(() => f.write(mentor, target, "feedback"), missing);
  assert.equal((await review.view(homeroom, sid)).comments.length, 1);

  await f.manage("student", {
    id: sid,
    name: target.name,
    number: target.number,
    year: target.year,
    revision: (await service.directory()).revision,
    graduate: true,
  });
  await assert.rejects(() => f.auth.session(sessions.get(sid)), { status: 401 });
  await assertRoster(f, schoolwide, [...cohort.slice(1), outside]);
  await assertRoster(f, homeroom, cohort.slice(1));
  const unknown = randomUUID();
  for (const actor of [homeroom, mentor, schoolwide]) {
    await assert.rejects(() => review.view(actor, sid, true), forbidden);
    for (const read of [
      (id) => service.view(actor, id),
      (id) => service.file(actor, id, files.get(sid)),
      (id) => service.portfolio(actor, id),
      (id) => grades.view(actor, id),
      (id) => review.view(actor, id),
    ]) {
      const absent = await read(unknown).catch((error) => error);
      assert.equal(absent.status, 404);
      await assert.rejects(() => read(sid), { status: 404, message: absent.message });
    }
  }
  const archive = await review.view(admin, sid, true);
  assert.equal(archive.readOnly, true);
  assert.equal(archive.comments[0].body, "PRIVATE_COMMENT");
  assert.equal((await service.file(admin, sid, files.get(sid))).file.id, files.get(sid));
}

for (const [name, create] of [
  ["D1 SQLite", d1Fixture],
  ["Apps Script fixture", () => traceHarness()],
]) {
  test(
    "G35: 25 student sessions, intersecting assignments, review and archive boundaries · " + name,
    async (t) => {
      t.mock.method(globalThis, "fetch", async () => assert.fail("no network allowed"));
      const { store } = create(t);
      const f = await school(store);
      const files = await seedAndCheckFiles(f);
      const retryComment = await seedReview(f);
      await checkStudents(f, files, retryComment);
      await checkReassignmentAndGraduation(f, files, retryComment);
    },
  );
}
