import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { encrypt, hash, randomKey } from "../lib/trace/crypto.ts";
import { D1Backup } from "../lib/trace/d1-backup.ts";
import { RecordMapService } from "../lib/trace/record-map-service.ts";
import { validateRecovery } from "../lib/trace/recovery.ts";
import { emptyReviewData } from "../lib/trace/review-model.ts";
import { ReviewService } from "../lib/trace/review-service.ts";
import { SchoolService } from "../lib/trace/service.ts";
import { StudentGradeService } from "../lib/trace/student-grade-service.ts";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { driveFixture } from "./trace-drive-fixture.mjs";
import { fixture } from "./trace-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";

async function restore(f, google) {
  const storageId = google?.config.spreadsheetId ?? "synthetic-g17-school";
  const drive = google ? null : driveFixture().drive;
  const backend =
    google ??
    new D1Backup(f.store, () => drive, {
      storageId,
      authSecret: f.secret,
      backupSecret: randomKey(),
    });
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  const id = randomUUID();
  const actor = { actorId: f.admin.id, version: f.admin.credentialVersion };
  const backup = (action) => backend.rpc("trace.backup", { ...actor, id, action });
  let state = await backup("start");
  for (let n = 0; state.status !== "complete" && n < 200; n++) state = await backup("step");
  assert.equal(state.status, "complete");
  for (let n = 0; state.rehearsalStatus !== "complete" && n < 250; n++)
    state = await backup("rehearse");
  assert.equal(state.rehearsalStatus, "complete");

  const part = await backend.rpc("trace.recovery", { ...actor, cursor: 2 });
  assert.equal(part.nextCursor, null);
  const key = randomKey();
  const parts = [
    await encrypt(key, {
      format: "TRACE-auth-part-v1",
      storageId,
      authSecret: f.secret,
      cursor: 2,
      ...part,
    }),
  ];
  const recovery = await validateRecovery(parts, key);
  const result = await backend.rpc("trace.restoreAuth", {
    ...actor,
    id,
    digest: await hash(JSON.stringify(parts)),
    directoryDigest: recovery.directoryDigest,
    rows: recovery.rows,
    page: 0,
    final: true,
  });
  assert.deepEqual(result, { restored: true, complete: true, productionChanged: false });
  if (!google) return backend.candidate(id);
  const job = (await google.store.get("backup/" + id)).value;
  const candidate = google.context.traceCandidate(google.config, job);
  assert.notEqual(candidate.spreadsheetId, google.config.spreadsheetId);
  const { recordsFolderId, resultsFolderId } = google.config;
  for (const file of google.files.values())
    if ([recordsFolderId, resultsFolderId].includes(file.parent)) google.forbidden.add(file.id);
  Object.assign(google.config, candidate);
  return google.store;
}

const course = { grade: 1, semester: 1, subject: "문학", subjectGroup: "국어", credits: 3 };
const data = {
  ...emptyReviewData(),
  sourceLabel: "가상 자료",
  sourceVersion: "v1",
  grades: [
    {
      ...course,
      id: "grade-a",
      sourcePage: "1",
      scale: "rank5",
      rank: 2,
      achievement: "A",
      rawScore: 93,
      major: true,
      recommended: false,
      core: false,
    },
  ],
  activities: [
    {
      ...course,
      id: "activity-a",
      sourcePage: "2",
      kind: "subject",
      area: "",
      text: "시점에 따라 서술 거리가 달라지는 두 대목을 비교함.",
    },
  ],
};

async function seed(f, sid, author) {
  const reviews = new ReviewService(f.store, f.secret);
  const maps = new RecordMapService(f.store, f.secret);
  await reviews.write(f.admin.id, randomUUID(), sid, "saveData", { revision: 0, data });
  await new StudentGradeService(f.store).write(f.admin, sid, randomUUID(), {
    action: "publish",
    confirmed: true,
    dataRevision: 1,
    publicationRevision: 0,
  });
  for (const [revision, status] of ["shared", "draft"].entries()) {
    const shared = status === "shared";
    const question = shared ? "서술자가 알 수 없는 사건은 무엇인가?" : "개인 검토 질문";
    await reviews.write(author.id, randomUUID(), sid, "saveEvaluation", {
      revision,
      evaluation: {
        status,
        dataRevision: 1,
        summary: shared ? "서술 방식 비교" : "개인 검토 초안",
        questions: question,
        nextSteps: "",
        ratings: [
          {
            criterionId: "inquiry",
            score: 4,
            reason: "두 대목을 비교함.",
            evidenceIds: ["activity-a"],
          },
        ],
      },
    });
    await maps.write(author.id, randomUUID(), sid, "saveLayer", {
      revision,
      layer: {
        status,
        dataRevision: 1,
        title: shared ? "시점과 거리" : "비공개 해석",
        nodes: [],
        edges: [],
        judgments: [
          {
            evidenceId: "activity-a",
            activityId: "01-01",
            verdict: shared ? "fit" : "hold",
            reason: "시점별 서술 거리 비교",
            question,
          },
        ],
      },
    });
  }
}

for (const kind of ["Google", "D1"]) {
  test(`G17 ${kind} isolated restore preserves grade publication, evidence and per-teacher review and map visibility`, async (t) => {
    const google = kind === "Google" ? traceHarness() : null;
    const f = await fixture(google?.store ?? d1Fixture(t).store);
    const student = await f.register("g17-student");
    const teacher = await f.register("g17-author", "teacher");
    const peer = await f.register("g17-peer", "teacher");
    const outside = await f.register("g17-unassigned", "teacher");
    const sid = student.student.id;
    await f.group([teacher, peer], [student]);
    await seed(f, sid, teacher.account);

    async function snapshot(store) {
      const school = new SchoolService(store, f.secret);
      const reviews = new ReviewService(store, f.secret);
      const maps = new RecordMapService(store, f.secret);
      const grades = new StudentGradeService(store);
      const account = async (user) => (await school.actor(user.account.id)).value;
      const learner = await account(student);
      const unassigned = await account(outside);
      for (const service of [reviews, maps]) {
        await assert.rejects(() => service.view(learner, sid), { status: 403 });
        await assert.rejects(() => service.view(unassigned, sid), { status: 404 });
      }
      await assert.rejects(() => grades.view(unassigned, sid), { status: 404 });
      const { publication } = await grades.view(learner, sid);
      assert.equal(publication.rows[0].rawScore, 93);
      assert.ok(!("sourcePage" in publication.rows[0]));
      const result = { publication };
      for (const who of [teacher, peer]) {
        const actor = await account(who);
        assert.deepEqual((await grades.view(actor, sid)).publication, publication);
        const review = await reviews.view(actor, sid);
        const map = await maps.view(actor, sid);
        const statuses = who === teacher ? ["shared", "draft"] : ["shared"];
        assert.deepEqual(
          review.evaluations.map((e) => e.status),
          statuses,
        );
        assert.deepEqual(
          map.layers.map((layer) => layer.status),
          statuses,
        );
        assert.deepEqual(review.data, data);
        assert.equal(review.dataRevision, 1);
        assert.equal(map.dataRevision, 1);
        assert.equal(review.evaluations[0].ratings[0].evidenceIds[0], data.activities[0].id);
        assert.equal(map.layers[0].judgments[0].evidenceId, data.activities[0].id);
        assert.equal(map.layers[0].judgments[0].verdict, "fit");
        result[actor.id] = { evaluations: review.evaluations, layers: map.layers };
      }
      return result;
    }

    const before = await snapshot(f.store);
    const candidate = await restore(f, google);
    await new SchoolService(candidate, f.secret).write(f.admin.id, randomUUID(), "maintenance", {
      enabled: false,
    });
    await assert.rejects(() => new ReviewService(candidate, f.secret).view(teacher.account, sid), {
      status: 401,
    });
    assert.deepEqual(await snapshot(candidate), before);
  });
}
