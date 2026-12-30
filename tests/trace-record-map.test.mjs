import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { catalog, rankActivities } from "../lib/trace/inquiry-links.ts";
import { RecordMapService } from "../lib/trace/record-map-service.ts";
import { ReviewService } from "../lib/trace/review-service.ts";
import { emptyReviewData } from "../lib/trace/review-model.ts";
import { randomKey } from "../lib/trace/crypto.ts";
import { GET, POST } from "../app/api/trace/record-map/route.ts";

const status = (value) => (error) => error.status === value;
const row = (id = "evidence-a", grade = 1, semester = 1) => ({
  id,
  kind: "subject",
  grade,
  semester,
  area: "",
  subject: "가상 수학",
  subjectGroup: "수학",
  credits: 3,
  text: "가상의 탐구 질문을 수정하고 자료를 비교했다.",
  sourcePage: "2",
});
const source = () => ({
  ...emptyReviewData(),
  sourceLabel: "가상 시험 자료",
  sourceVersion: "v1",
  activities: [row(), row("evidence-b", 2, 1)],
});
const node = (extra = {}) => ({
  id: "node-a",
  type: "activity",
  label: "가상 자료 비교",
  note: "비교 방법을 기록에서 확인함",
  grade: 1,
  semester: 1,
  stage: "explore",
  evidenceIds: ["evidence-a"],
  reviewStatus: "unreviewed",
  ...extra,
});
const edge = (extra = {}) => ({
  id: "edge-a",
  source: "node-a",
  target: "node-b",
  relation: "follows",
  rationale: "자료 비교가 다음 질문으로 이어짐",
  evidenceIds: ["evidence-a", "evidence-b"],
  reviewStatus: "unreviewed",
  ...extra,
});
const layer = (extra = {}) => ({
  title: "가상 교사 관점",
  dataRevision: 1,
  status: "draft",
  nodes: [node()],
  edges: [],
  ...extra,
});
const chain = (extra = {}) =>
  layer({
    nodes: [
      node(),
      node({
        id: "node-b",
        type: "question",
        label: "후속 질문",
        grade: 2,
        semester: 1,
        stage: "next",
        evidenceIds: ["evidence-b"],
      }),
    ],
    edges: [edge()],
    ...extra,
  });
async function setup(store, data = source()) {
  const f = await fixture(store),
    a = await f.register("map-student-a"),
    b = await f.register("map-student-b"),
    t = await f.register("map-teacher-a", "teacher"),
    u = await f.register("map-teacher-b", "teacher");
  await f.group([t, u], [a]);
  const sid = a.student.id,
    r = new RecordMapService(f.store, f.secret),
    review = new ReviewService(f.store, f.secret);
  await review.write(f.admin.id, randomUUID(), sid, "saveData", { revision: 0, data });
  const write = (actor, action, input, id = randomUUID()) =>
    r.write(actor.account?.id || actor.id, id, sid, action, input);
  const save = (actor, value, revision = 0, id = randomUUID()) =>
    write(actor, "saveLayer", { revision, layer: value }, id);
  return { ...f, a, b, t, u, sid, r, review, write, save };
}

test("record maps are limited to current assigned teachers and administrators", async () => {
  const f = await setup(),
    view = await f.r.view(f.t.account, f.sid);
  assert.equal(view.revision, 0);
  assert.equal(view.dataRevision, 1);
  assert.deepEqual(view.layers, []);
  assert.equal("accountId" in view.student, false);
  assert.equal("members" in view, false);
  await assert.rejects(() => f.r.view(f.a.account, f.sid), status(403));
  await assert.rejects(() => f.r.view(f.a.account, ""), status(403));
  await assert.rejects(() => f.r.view(f.t.account, f.b.student.id), status(404));
  await assert.rejects(() => f.r.view(f.t.account, f.sid, true), status(403));
  await assert.rejects(() => f.save(f.a, layer()), status(403));
  const acct = await f.store.get("account/" + f.t.account.id);
  acct.value.allStudents = true;
  await f.store.commit({ id: randomUUID(), changes: [acct] });
  assert.equal((await f.r.view(acct.value, f.b.student.id)).student.id, f.b.student.id);
});

test("private drafts, shared maps, node discussions and withdrawal preserve teacher scopes", async () => {
  const f = await setup(),
    id = randomUUID();
  await f.save(f.t, chain(), 0, id);
  assert.equal((await f.r.view(f.u.account, f.sid)).layers.length, 0);
  assert.equal((await f.r.view(f.admin, f.sid)).layers.length, 1);
  await assert.rejects(
    () => f.write(f.u, "addComment", { revision: 1, layerId: id, nodeId: null, body: "질문" }),
    status(404),
  );
  await f.save(f.t, chain({ id, status: "shared" }), 1);
  await f.write(f.u, "addComment", {
    revision: 2,
    layerId: id,
    nodeId: "node-b",
    body: "후속 질문의 근거를 확인했습니다.",
  });
  const view = await f.r.view(f.u.account, f.sid);
  assert.equal(view.layers.length, 1);
  assert.equal(view.comments[0].authorId, f.u.account.id);
  await f.save(f.t, chain({ id, status: "draft" }), 3);
  const hidden = await f.r.view(f.u.account, f.sid);
  assert.equal(hidden.layers.length, 0);
  assert.equal(hidden.comments.length, 0);
  assert.equal((await f.r.view(f.admin, f.sid)).comments.length, 0);
});

test("identity cannot be forged and even administrators cannot overwrite another teacher interpretation", async () => {
  const f = await setup(),
    id = randomUUID();
  await f.save(f.t, layer({ status: "shared" }), 0, id);
  for (const actor of [f.u, f.admin])
    await assert.rejects(() => f.save(actor, layer({ id }), 1), status(403));
  await assert.rejects(() => f.save(f.u, layer({ authorId: f.t.account.id }), 1));
  await assert.rejects(() => f.save(f.u, layer(), 1, id), status(409));
  const saved = (await f.r.view(f.t.account, f.sid)).layers[0];
  assert.equal(saved.authorId, f.t.account.id);
  assert.equal(saved.authorName, f.t.account.name);
});

test("each edit retains the complete immutable previous board for audit", async () => {
  const f = await setup(),
    id = randomUUID();
  await f.save(f.t, layer(), 0, id);
  const original = (await f.store.get("review-map/" + f.sid)).value;
  await f.save(f.t, layer({ id, title: "수정한 가상 관점" }), 1);
  assert.deepEqual((await f.store.get("review-map-history/" + f.sid + "/1")).value, original);
  await f.save(f.t, layer({ id, title: "공유한 가상 관점", status: "shared" }), 2);
  assert.deepEqual((await f.store.get("review-map-history/" + f.sid + "/1")).value, original);
  const now = (await f.r.view(f.t.account, f.sid)).layers[0];
  assert.equal(now.title, "공유한 가상 관점");
  assert.equal(now.createdAt, original.layers[0].createdAt);
});

test("old source versions stay immutable but authors can withdraw unchanged shared maps", async () => {
  const f = await setup(),
    id = randomUUID();
  await f.save(f.t, chain({ status: "shared" }), 0, id);
  await f.review.write(f.admin.id, randomUUID(), f.sid, "saveData", {
    revision: 1,
    data: { ...source(), sourceVersion: "v2" },
  });
  await assert.rejects(() => f.save(f.t, chain({ id, dataRevision: 2 }), 1), status(409));
  await assert.rejects(
    () => f.save(f.t, chain({ id, title: "과거를 덮어쓰기", status: "draft" }), 1),
    status(409),
  );
  await f.save(f.t, chain({ id, status: "draft" }), 1);
  assert.equal((await f.r.view(f.u.account, f.sid)).layers.length, 0);
  await assert.rejects(() => f.save(f.t, chain({ id, status: "shared" }), 2), status(409));
  await f.save(f.t, chain({ dataRevision: 2, status: "shared" }), 2);
  assert.equal((await f.r.view(f.admin, f.sid)).layers.length, 2);
});

test("current rows, duplicate IDs, endpoints and fake chronology are validated before writes", async () => {
  const f = await setup();
  const bad = [
    layer({ nodes: [node({ evidenceIds: ["missing"] })] }),
    layer({ nodes: [node(), node()] }),
    chain({ edges: [edge(), edge()] }),
    chain({ edges: [edge({ target: "missing" })] }),
    chain({ edges: [edge({ target: "node-a" })] }),
    layer({ nodes: [node({ grade: 3 })] }),
    layer({ nodes: [node({ semester: 2 })] }),
    layer({ nodes: [node({ grade: null, semester: 1 })] }),
    chain({ edges: [edge({ source: "node-b", target: "node-a" })] }),
    chain({ edges: [edge({ evidenceIds: ["missing"] })] }),
  ];
  for (const v of bad) await assert.rejects(() => f.save(f.t, v));
  assert.equal((await f.store.get("review-map/" + f.sid)).value, null);
});

test("drafts can be incomplete but confirmation and sharing require evidence and interpretation", async () => {
  const f = await setup(),
    draft = layer({ nodes: [node({ note: "", evidenceIds: [], grade: null, semester: null })] });
  for (const v of [
    layer({ status: "shared", nodes: [] }),
    { ...draft, status: "shared" },
    layer({ nodes: [node({ reviewStatus: "confirmed", evidenceIds: [] })] }),
    layer({ nodes: [node({ reviewStatus: "edited", note: "" })] }),
    chain({ status: "shared", edges: [edge({ rationale: "" })] }),
    chain({ status: "shared", edges: [edge({ evidenceIds: ["evidence-a"] })] }),
    chain({ edges: [edge({ reviewStatus: "confirmed", evidenceIds: [] })] }),
    chain({ nodes: [node({ reviewStatus: "excluded" }), node({ id: "node-b" })] }),
  ])
    await assert.rejects(() => f.save(f.t, v));
  await f.save(f.t, draft);
  assert.equal((await f.r.view(f.t.account, f.sid)).layers[0].nodes[0].evidenceIds.length, 0);
  await f.save(f.u, chain({ status: "shared" }), 1);
});

test("unknown or private targets reject comments and comment identity is server assigned", async () => {
  const f = await setup(),
    id = randomUUID();
  await f.save(f.t, layer({ status: "shared" }), 0, id);
  await assert.rejects(
    () => f.write(f.u, "addComment", { revision: 1, layerId: id, nodeId: "missing", body: "내용" }),
    status(404),
  );
  await assert.rejects(() =>
    f.write(f.u, "addComment", {
      revision: 1,
      layerId: id,
      nodeId: null,
      body: "내용",
      authorId: f.admin.id,
    }),
  );
  await assert.rejects(() =>
    f.write(f.u, "addComment", { revision: 1, layerId: id, nodeId: null, body: "가".repeat(2001) }),
  );
  const requestId = randomUUID(),
    input = { revision: 1, layerId: id, nodeId: null, body: "전체 지도 토론" };
  await f.write(f.u, "addComment", input, requestId);
  await f.write(f.u, "addComment", input, requestId);
  assert.equal((await f.r.view(f.t.account, f.sid)).comments.length, 1);
});

test("lost responses replay once, bound to exact student and payload", async () => {
  const f = await setup(),
    id = randomUUID(),
    input = { revision: 0, layer: layer() };
  f.store.lost = true;
  await assert.rejects(() => f.write(f.t, "saveLayer", input, id), /response loss/);
  assert.deepEqual(await f.write(f.t, "saveLayer", input, id), { saved: true });
  assert.equal((await f.r.view(f.t.account, f.sid)).layers.length, 1);
  await assert.rejects(() => f.save(f.t, layer({ title: "다른 입력" }), 0, id), status(409));
  await f.group([f.t], [f.a, f.b]);
  await assert.rejects(
    () => f.r.write(f.t.account.id, id, f.b.student.id, "saveLayer", input),
    status(409),
  );
});

test("replay receipts do not bypass revoked assignment, disabled identity or maintenance", async () => {
  const f = await setup(),
    id = randomUUID();
  await f.save(f.t, layer(), 0, id);
  const d = await f.store.get("directory");
  d.value.groups = [];
  await f.store.commit({ id: randomUUID(), changes: [d] });
  await assert.rejects(() => f.save(f.t, layer(), 0, id), status(404));
  await f.group([f.t], [f.a]);
  await f.service.write(f.admin.id, randomUUID(), "maintenance", { enabled: true });
  await assert.rejects(() => f.save(f.t, layer(), 0, id), status(409));
  const a = await f.store.get("account/" + f.t.account.id);
  a.value.active = false;
  await f.store.commit({ id: randomUUID(), changes: [a] });
  await assert.rejects(() => f.save(f.t, layer(), 0, id), status(401));
});

test("stale revisions and in-flight assignment, account or source changes fail atomically", async () => {
  for (const changed of ["directory", "account", "source"]) {
    const f = await setup(),
      commit = f.store.commit.bind(f.store);
    f.store.commit = async (request) => {
      if (request.id.startsWith("map_")) {
        f.store.commit = commit;
        const key =
          changed === "directory"
            ? "directory"
            : changed === "account"
              ? "account/" + f.t.account.id
              : "review-data/" + f.sid;
        const row = await f.store.get(key);
        if (changed === "directory") row.value.groups = [];
        else if (changed === "account") row.value.credentialVersion++;
        else row.value.sourceVersion = "changed";
        await commit({ id: randomUUID(), changes: [row] });
      }
      return commit(request);
    };
    await assert.rejects(() => f.save(f.t, layer()), status(409));
    assert.equal((await f.store.get("review-map/" + f.sid)).value, null);
  }
  const f = await setup();
  await f.save(f.t, layer());
  await assert.rejects(() => f.save(f.u, layer()), status(409));
});

test("reads recheck assignment, source and withdrawn maps before returning data", async () => {
  for (const changed of ["directory", "source", "board"]) {
    const f = await setup(),
      id = randomUUID();
    await f.save(f.t, layer({ status: "shared" }), 0, id);
    const read = f.store.getMany.bind(f.store);
    f.store.getMany = async (keys) => {
      const rows = await read(keys);
      if (keys.includes("review-map/" + f.sid)) {
        f.store.getMany = read;
        const key =
          changed === "directory"
            ? "directory"
            : changed === "source"
              ? "review-data/" + f.sid
              : "review-map/" + f.sid;
        const row = await f.store.get(key);
        if (changed === "directory") row.value.groups = [];
        else if (changed === "source") row.value.sourceVersion = "v2";
        else row.value.layers[0].status = "draft";
        await f.store.commit({ id: randomUUID(), changes: [row] });
      }
      return rows;
    };
    await assert.rejects(
      () => f.r.view(f.u.account, f.sid),
      status(changed === "directory" ? 404 : 409),
    );
  }
});

test("stale session credentials reject both reads and writes", async () => {
  const f = await setup(),
    a = await f.store.get("account/" + f.t.account.id);
  a.value.credentialVersion++;
  await f.store.commit({ id: randomUUID(), changes: [a] });
  await assert.rejects(() => f.r.view(f.t.account, f.sid), status(401));
  await assert.rejects(
    () =>
      f.r.write(
        f.t.account.id,
        randomUUID(),
        f.sid,
        "saveLayer",
        { revision: 0, layer: layer() },
        f.t.account,
      ),
    status(401),
  );
});

test("graduated records are administrator-only and read-only", async () => {
  const f = await setup();
  await f.save(f.t, layer({ status: "shared" }));
  const d = await f.service.directory();
  await f.service.write(f.admin.id, randomUUID(), "student", {
    id: f.sid,
    revision: d.revision,
    name: f.a.student.name,
    number: f.a.student.number,
    grade: 1,
    year: 2026,
    className: "1반",
    graduate: true,
  });
  await assert.rejects(() => f.r.view(f.t.account, f.sid), status(404));
  await assert.rejects(() => f.r.view(f.t.account, f.sid, true), status(403));
  await assert.rejects(() => f.r.view(f.admin, f.sid), status(404));
  const view = await f.r.view(f.admin, f.sid, true);
  assert.equal(view.readOnly, true);
  assert.equal(view.layers.length, 1);
  await assert.rejects(() => f.save(f.admin, layer(), 1), status(404));
});

test("layer, node, edge, comment and byte limits leave existing records intact", async () => {
  const f = await setup(),
    id = randomUUID();
  await f.save(f.t, layer({ status: "shared" }), 0, id);
  await assert.rejects(() =>
    f.save(f.t, layer({ nodes: Array.from({ length: 81 }, (_, i) => node({ id: "n" + i })) }), 1),
  );
  await assert.rejects(() =>
    f.save(f.t, chain({ edges: Array.from({ length: 121 }, (_, i) => edge({ id: "e" + i })) }), 1),
  );
  const row = await f.store.get("review-map/" + f.sid),
    first = row.value.layers[0];
  row.value.layers = Array.from({ length: 30 }, (_, i) => ({
    ...first,
    id: i === 0 ? id : randomUUID(),
  }));
  row.value.comments = Array.from({ length: 300 }, () => ({
    id: randomUUID(),
    layerId: id,
    nodeId: null,
    authorId: f.t.account.id,
    authorName: "가상 교사",
    body: "가상 의견",
    createdAt: new Date().toISOString(),
  }));
  await f.store.commit({ id: randomUUID(), changes: [row] });
  await assert.rejects(() => f.save(f.u, layer(), 2), status(413));
  await assert.rejects(
    () => f.write(f.u, "addComment", { revision: 2, layerId: id, nodeId: null, body: "추가" }),
    status(413),
  );
  const huge = layer({
    nodes: Array.from({ length: 80 }, (_, i) => node({ id: "huge-" + i, note: "가".repeat(4000) })),
    edges: Array.from({ length: 10 }, (_, i) =>
      edge({
        id: "huge-e-" + i,
        source: "huge-0",
        target: "huge-1",
        rationale: "가".repeat(4000),
        evidenceIds: ["evidence-a"],
      }),
    ),
  });
  await assert.rejects(() => f.save(f.t, { ...huge, id }, 2), status(413));
  assert.equal((await f.store.get("review-map/" + f.sid)).revision, 2);
});

test("D1 HTTP endpoints require sessions, enforce origin and role scope, and persist without external APIs", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await setup(store),
    env = { ...globalThis.__portalTestEnv },
    fetch = globalThis.fetch,
    origin = "https://map.school.test";
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: randomKey(),
    TRACE_SCHOOL_STORAGE: "d1",
    TRACE_SCHOOL_STORAGE_ID: randomUUID(),
    TRACE_SCHOOL_DB: db,
  });
  globalThis.fetch = async () => {
    throw new Error("External APIs must not be called");
  };
  t.after(() => {
    globalThis.fetch = fetch;
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, env);
  });
  const tp = await f.auth.createPending(
      { sub: "map-teacher-google", email: f.t.account.email, hd: "goedu.kr" },
      "teacher",
    ),
    token = await f.auth.finish(tp, {
      key: f.t.key,
      schoolId: "test-school",
      schoolKey: f.issued.schoolKey,
    });
  const sp = await f.auth.createPending(
      { sub: "map-student-google", email: f.a.account.email },
      "student",
    ),
    studentToken = await f.auth.finish(sp, {
      key: f.a.key,
      name: f.a.account.name,
      number: f.a.student.number,
      birthDate: "2010-01-02",
    });
  const req = (token, body, sid = f.sid, source = origin) =>
    new Request(origin + "/api/trace/record-map?student=" + sid, {
      method: body ? "POST" : "GET",
      headers: {
        cookie: "__Host-trace-session=" + token,
        origin: source,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  assert.equal((await GET(req(""))).status, 401);
  assert.equal((await GET(req(studentToken))).status, 403);
  assert.equal((await GET(req(studentToken, undefined, ""))).status, 403);
  assert.equal((await GET(req(token, undefined, f.b.student.id))).status, 404);
  const body = {
    viewerId: f.t.account.id,
    requestId: randomUUID(),
    studentId: f.sid,
    action: "saveLayer",
    input: { revision: 0, layer: chain({ status: "shared" }) },
  };
  assert.equal((await POST(req(token, body, f.sid, "https://other.test"))).status, 403);
  assert.equal((await POST(req(studentToken, body))).status, 403);
  assert.equal(
    (
      await POST(
        req(token, { ...body, input: { revision: 0, layer: layer({ authorId: f.admin.id }) } }),
      )
    ).status,
    400,
  );
  assert.equal((await POST(req(token, { ...body, restoreRevision: 9 }))).status, 400);
  assert.equal(
    (
      await POST(
        req(token, { ...body, input: { revision: 0, restoreRevision: 9, layer: layer() } }),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await POST(
        req(token, { ...body, input: { revision: 0, layer: layer({ restoreRevision: 9 }) } }),
      )
    ).status,
    400,
  );
  assert.equal((await POST(req(token, { ...body, viewerId: f.u.account.id }))).status, 403);
  assert.equal((await POST(req(token, { ...body, viewerId: undefined }))).status, 400);
  assert.equal((await POST(req(token, body))).status, 200);
  const response = await GET(req(token));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  const view = await response.json();
  assert.equal(view.layers[0].authorId, f.t.account.id);
  assert.equal(view.layers[0].edges.length, 1);
  await f.auth.logout(token);
  assert.equal((await GET(req(token))).status, 401);
});

test("aggregate board byte limit is enforced even when an individual edit is below the request limit", async () => {
  const f = await setup(),
    id = randomUUID();
  await f.save(f.t, layer(), 0, id);
  const stored = await f.store.get("review-map/" + f.sid);
  stored.value.layers[0].nodes = Array.from({ length: 75 }, (_, i) =>
    node({ id: "existing-" + i, note: "가".repeat(3900) }),
  );
  await f.store.commit({ id: randomUUID(), changes: [stored] });
  const addition = layer({
    nodes: Array.from({ length: 20 }, (_, i) =>
      node({ id: "extra-" + i, note: "가".repeat(3900) }),
    ),
  });
  assert.ok(Buffer.byteLength(JSON.stringify(addition)) < 1_000_000);
  await assert.rejects(() => f.save(f.u, addition, 2), status(413));
  assert.equal((await f.store.get("review-map/" + f.sid)).revision, 2);
  assert.equal((await f.store.get("review-map-history/" + f.sid + "/2")).value, null);
});

test("immutable audit snapshots are never overwritten if a history key already exists", async () => {
  const f = await setup(),
    id = randomUUID();
  await f.save(f.t, layer(), 0, id);
  const key = "review-map-history/" + f.sid + "/1",
    snapshot = { layers: [], comments: [] };
  await f.store.commit({ id: randomUUID(), changes: [{ key, revision: 0, value: snapshot }] });
  await assert.rejects(() => f.save(f.t, layer({ id, title: "다음 관점" }), 1), status(409));
  assert.deepEqual((await f.store.get(key)).value, snapshot);
  assert.equal((await f.store.get("review-map/" + f.sid)).revision, 1);
});

const judgment = (extra = {}) => ({
  evidenceId: "evidence-a",
  activityId: catalog[0].id,
  verdict: "hold",
  reason: "비교 기준을 확인해야 함",
  question: "",
  ...extra,
});

test("G12 judgments alone can be shared explicitly without bypassing author or node checks", async () => {
  const f = await setup(),
    id = randomUUID(),
    draft = layer({
      nodes: [],
      judgments: [judgment({ reason: "  관찰 확인  ", question: "  왜? " })],
    });
  await assert.rejects(() => f.save(f.a, draft), status(403));
  await f.save(f.t, draft, 0, id);
  assert.deepEqual((await f.r.view(f.u.account, f.sid)).layers, []);
  const stored = [judgment({ reason: "관찰 확인", question: "왜?" })];
  assert.deepEqual((await f.r.view(f.admin, f.sid)).layers[0].judgments, stored);
  const shared = { ...draft, id, status: "shared" };
  for (const actor of [f.u, f.admin])
    await assert.rejects(() => f.save(actor, shared, 1), status(403));
  await assert.rejects(() => f.save(f.t, { ...shared, nodes: [node({ note: "" })] }, 1));
  await assert.rejects(() =>
    f.save(
      f.t,
      chain({
        id,
        judgments: shared.judgments,
        status: "shared",
        edges: [edge({ rationale: "" })],
      }),
      1,
    ),
  );
  await f.save(f.t, shared, 1);
  assert.deepEqual((await f.r.view(f.u.account, f.sid)).layers[0].judgments, stored);
});

test("G12 judgments use the current subject and the displayed top five, including rank six as missed", async () => {
  const item = {
    ...row(),
    text: catalog
      .slice(0, 10)
      .map((a) => a.concepts)
      .join(" "),
  };
  const ranked = rankActivities(item);
  assert.ok(ranked.length >= 6);
  const choose = (rank, verdict) => judgment({ activityId: ranked[rank - 1].activity.id, verdict });
  const f = await setup(undefined, {
    ...source(),
    activities: [item, { ...row("creative"), kind: "creative", area: "자율" }],
  });
  for (const bad of [
    choose(5, "missed"),
    choose(6, "fit"),
    choose(6, "reject"),
    judgment({ evidenceId: "creative" }),
    judgment({ evidenceId: "unknown" }),
    judgment({ activityId: "99-99" }),
  ])
    await assert.rejects(() => f.save(f.t, layer({ judgments: [bad] })), status(400));
  const judgments = [choose(1, "fit"), choose(2, "hold"), choose(5, "reject"), choose(6, "missed")];
  await f.save(f.t, layer({ judgments }));
  assert.deepEqual((await f.r.view(f.t.account, f.sid)).layers[0].judgments, judgments);
});

test("G12 strict judgments reject note metadata, duplicates, unsupported verdicts and excess length", async () => {
  const f = await setup();
  const many = catalog.slice(0, 81).map(({ id }) => judgment({ activityId: id }));
  for (const judgments of [
    [judgment(), judgment({ verdict: "missed" })],
    [judgment({ noteId: "private" })],
    [judgment({ body: "비교용 본문" })],
    [judgment({ title: "비교용 제목" })],
    [judgment({ verdict: "approved" })],
    [judgment({ reason: "   " })],
    [judgment({ reason: "가".repeat(601) })],
    [judgment({ question: "가".repeat(301) })],
    many,
  ])
    await assert.rejects(() => f.save(f.t, layer({ judgments })), { name: "ZodError" });
  const limit = many.slice(0, 79);
  limit.push(
    judgment({ evidenceId: "evidence-b", reason: "가".repeat(600), question: "나".repeat(300) }),
  );
  await f.save(f.t, layer({ judgments: limit }));
  assert.deepEqual((await f.r.view(f.t.account, f.sid)).layers[0].judgments, limit);
});

test("G12 omitted judgments cannot erase a saved review or change it during old-version withdrawal", async () => {
  const f = await setup(),
    id = randomUUID(),
    original = layer({ judgments: [judgment()] });
  await f.save(f.t, original, 0, id);
  await assert.rejects(() => f.save(f.t, layer({ id }), 1), status(409));
  await f.save(f.t, { ...original, id, status: "shared" }, 1);
  await f.review.write(f.admin.id, randomUUID(), f.sid, "saveData", {
    revision: 1,
    data: { ...source(), sourceVersion: "v2" },
  });
  for (const judgments of [undefined, [], [judgment({ question: "다른 질문" })]]) {
    await assert.rejects(() => f.save(f.t, layer({ id, judgments }), 2), status(409));
  }
  await f.save(f.t, { ...original, id }, 2);
  assert.deepEqual((await f.r.view(f.u.account, f.sid)).layers, []);
  assert.deepEqual((await f.r.view(f.t.account, f.sid)).layers[0].judgments, original.judgments);
});
