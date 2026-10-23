import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";
import { mac, hash, randomKey } from "../lib/trace/crypto.ts";
import { validBirthDate } from "../lib/trace/service.ts";
import { personalAI } from "../lib/trace/ai.ts";
const denied = (fn, status) => assert.rejects(fn, (e) => e.status === status);

test("first administrator requires configured setup key and verified education identity; exactly one administrator", async () => {
  const f = await fixture();
  const other = await f.register("other", "teacher");
  const p = await f.auth.createPending(
    { sub: "other", email: other.account.email, hd: "goedu.kr" },
    "teacher",
  );
  await denied(
    () => f.auth.bootstrap(p, f.setupKey, f.setupKey, "other-school", "다른 학교", "다른 사람"),
    409,
  );
  assert.equal(
    (await f.service.directory()).value.members.filter((m) => m.role === "admin").length,
    1,
  );
  await denied(() => f.auth.bootstrap(p, "bad", f.setupKey, "new-school", "학교", "관리자"), 403);
});
test("teacher first link and every new session need the personal key without shared school credentials", async () => {
  const f = await fixture(),
    t = await f.register("teacher", "teacher"),
    identity = { sub: "sub-teacher", email: t.account.email, hd: "goedu.kr" };
  let p = await f.auth.createPending(identity);
  await denied(
    () => f.auth.finish(p, { schoolId: "test-school", schoolKey: f.issued.schoolKey }),
    403,
  );
  let token = await f.auth.finish(p, { key: t.key });
  assert.equal((await f.auth.session(token)).id, t.account.id);
  await f.auth.logout(token);
  await denied(() => f.auth.session(token), 401);
  p = await f.auth.createPending(identity);
  await denied(() => f.auth.finish(p, {}), 403);
  token = await f.auth.finish(p, { key: t.key });
  assert.equal((await f.auth.session(token)).role, "teacher");
});
test("student personal Google email, name, number, birthdate and key must all match", async () => {
  const f = await fixture(),
    s = await f.register("student"),
    identity = { sub: "student-sub", email: s.account.email };
  const fields = { name: "student", number: "student", birthDate: "2010-01-02", key: s.key };
  for (const key of ["name", "number", "birthDate", "key"]) {
    const p = await f.auth.createPending(identity, "student");
    await denied(() => f.auth.finish(p, { ...fields, [key]: "wrong" }), 403);
  }
  const p = await f.auth.createPending(identity, "student");
  const token = await f.auth.finish(p, fields);
  assert.equal((await f.auth.session(token)).studentId, s.student.id);
  await denied(() => f.auth.finish(p, fields), 401);
});
test("five parallel attempts are reserved before credential comparison", async () => {
  const f = await fixture(),
    t = await f.register("teacher", "teacher"),
    identity = { sub: "sub-teacher", email: t.account.email, hd: "goedu.kr" };
  const p = await f.auth.createPending(identity, "teacher");
  for (let i = 0; i < 5; i++) await denied(() => f.auth.finish(p, { key: "bad" }), 403);
  await denied(() => f.auth.finish(p, { key: t.key }), 429);
  const rate = await f.store.get("rate/" + t.account.id);
  assert.equal(rate.value.failures, 5);
});
test("parallel login reservations do not undercount evaluated guesses", async () => {
  const f = await fixture(),
    t = await f.register("teacher", "teacher"),
    p = await f.auth.createPending({ sub: "t", email: t.account.email, hd: "goedu.kr" }, "teacher");
  const results = await Promise.allSettled(
    Array.from({ length: 30 }, () => f.auth.finish(p, { key: "bad" })),
  );
  const checked = results.filter((r) => r.status === "rejected" && r.reason.status === 403).length;
  assert.equal((await f.store.get("rate/" + t.account.id)).value.failures, checked);
  assert.ok(checked > 0 && checked <= 5);
});
test("reissuing a teacher key revokes existing sessions and retries return the same issued key", async () => {
  const f = await fixture(),
    t = await f.register("teacher", "teacher"),
    p = await f.auth.createPending(
      { sub: "teacher", email: t.account.email, hd: "goedu.kr" },
      "teacher",
    ),
    token = await f.auth.finish(p, {
      key: t.key,
      schoolId: "test-school",
      schoolKey: f.issued.schoolKey,
    });
  const id = crypto.randomUUID(),
    input = { id: t.account.id, reissue: true };
  f.store.lost = true;
  await assert.rejects(() => f.service.write(f.admin.id, id, "account", input));
  const r = await f.service.write(f.admin.id, id, "account", input);
  assert.equal(
    (await f.service.actor(t.account.id)).value.credentialHash,
    await mac(f.secret, "credential/" + t.account.id, r.issuedKey),
  );
  await denied(() => f.auth.session(token), 401);
  await denied(() => f.service.write(f.admin.id, id, "account", { ...input, active: false }), 409);
});
test("only administrator cannot accidentally invalidate their own key delivery session", async () => {
  const f = await fixture();
  await denied(
    () =>
      f.service.write(f.admin.id, crypto.randomUUID(), "account", {
        id: f.admin.id,
        reissue: true,
      }),
    400,
  );
  assert.equal((await f.auth.session(f.adminToken)).role, "admin");
});
test("many-to-many groups deduplicate lists and isolate students and unassigned teachers", async () => {
  const f = await fixture(),
    a = await f.register("a"),
    b = await f.register("b"),
    t = await f.register("t", "teacher"),
    u = await f.register("u", "teacher");
  await f.group([t], [a]);
  await f.group([t, u], [a, b]);
  assert.deepEqual(
    (await f.service.view(t.account)).students.map((s) => s.id).sort(),
    [a.student.id, b.student.id].sort(),
  );
  assert.deepEqual(
    (await f.service.view(a.account)).students.map((s) => s.id),
    [a.student.id],
  );
  await denied(() => f.service.view(a.account, b.student.id), 404);
  const v = await f.register("v", "teacher");
  await denied(() => f.service.view(v.account, a.student.id), 404);
});
test("private counseling is separate from feedback; sharing is read-only and assignment revocation removes access", async () => {
  const f = await fixture(),
    s = await f.register("s"),
    t = await f.register("t", "teacher"),
    u = await f.register("u", "teacher"),
    all = await f.register("all", "teacher", { allStudents: true });
  const group = await f.group([t, u], [s]);
  const id = crypto.randomUUID();
  await f.write(t, s, "counseling", { sharedWith: [u.account.id] }, id);
  await f.write(t, s, "feedback", { feedbackPublication: "published" });
  assert.equal((await f.service.view(s.account, s.student.id)).document.entries.length, 1);
  assert.equal((await f.service.view(all.account, s.student.id)).document.entries.length, 1);
  assert.equal((await f.service.view(u.account, s.student.id)).document.entries.length, 2);
  await denied(() => f.write(u, s, "counseling", { id, revision: 1 }), 403);
  await f.group([t], [s], group);
  await denied(() => f.service.view(u.account, s.student.id), 404);
});
test("a student cannot replace administrator record using an omitted id and colliding requestId", async () => {
  const f = await fixture(),
    s = await f.register("s"),
    id = crypto.randomUUID();
  await f.write(f.admin, s, "analysis", {}, id);
  await denied(() => f.write(s, s, "plan", {}, id), 409);
  assert.equal((await f.service.view(s.account, s.student.id)).document.entries.length, 0);
  const doc = await f.service.view(f.admin, s.student.id);
  assert.equal(doc.document.entries[0].kind, "analysis");
  assert.equal(doc.document.entries[0].authorId, f.admin.id);
});
test("sharing revoked between summary and full read never returns new private body", async () => {
  const f = await fixture(),
    s = await f.register("s"),
    t = await f.register("t", "teacher"),
    u = await f.register("u", "teacher");
  await f.group([t, u], [s]);
  const id = crypto.randomUUID();
  await f.write(t, s, "counseling", { sharedWith: [u.account.id] }, id);
  f.store.beforeMany = () =>
    f.write(t, s, "counseling", { id, revision: 1, sharedWith: [], body: "new private text" });
  await denied(() => f.service.view(u.account, s.student.id), 409);
});
test("student workflow works without school records and revisions preserve history separately", async () => {
  const f = await fixture(),
    s = await f.register("s");
  for (const kind of ["plan", "activity", "reflection", "question"]) await f.write(s, s, kind);
  let v = await f.service.view(s.account, s.student.id);
  assert.equal(v.document.files.length, 0);
  assert.equal(v.document.entries.length, 4);
  const e = v.document.entries[0];
  await f.write(s, s, e.kind, { id: e.id, revision: 1, body: "edited" });
  assert.equal((await f.service.history(s.account, s.student.id, e.id, 1)).body, e.body);
  const index = await f.store.get("student/" + s.student.id);
  assert.equal("body" in index.value.entries[0], false);
  assert.equal("history" in index.value, false);
});
test("simultaneous same-version updates produce one success and preserve the other draft as conflict", async () => {
  const f = await fixture(),
    s = await f.register("s"),
    id = crypto.randomUUID();
  await f.write(s, s, "plan", {}, id);
  const results = await Promise.allSettled([
    f.write(s, s, "plan", { id, revision: 1, body: "A" }),
    f.write(s, s, "plan", { id, revision: 1, body: "B" }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.status, 409);
});
test("lost creation response can be retried without duplicate records", async () => {
  const f = await fixture(),
    s = await f.register("s"),
    id = crypto.randomUUID();
  f.store.lost = true;
  await assert.rejects(() => f.write(s, s, "plan", {}, id));
  await f.write(s, s, "plan", {}, id);
  assert.equal((await f.service.view(s.account, s.student.id)).document.entries.length, 1);
});
test("graduation removes active summaries, groups, account access, files, prompts and histories for every non-admin", async () => {
  const f = await fixture(),
    s = await f.register("s"),
    t = await f.register("t", "teacher", { allStudents: true });
  await f.group([t], [s]);
  await f.write(s, s, "plan");
  const e = (await f.service.view(s.account, s.student.id)).document.entries[0];
  await f.write(s, s, "plan", { id: e.id, revision: 1 });
  const p = await f.auth.createPending({ sub: "student", email: s.account.email }, "student"),
    token = await f.auth.finish(p, { name: "s", number: "s", birthDate: "2010-01-02", key: s.key });
  const d = await f.service.directory();
  await f.service.write(f.admin.id, crypto.randomUUID(), "student", {
    id: s.student.id,
    revision: d.revision,
    name: "s",
    number: "s",
    grade: 3,
    year: 2026,
    className: "1반",
    graduate: true,
  });
  f.store.reads = [];
  const ordinary = await f.service.view(t.account);
  assert.equal(ordinary.students.length, 0);
  assert.equal(JSON.stringify(ordinary).includes(s.student.id), false);
  assert.equal(f.store.reads.includes("archive-index"), false);
  for (const user of [s.account, t.account]) {
    await denied(() => f.service.view(user, s.student.id), 404);
    await denied(() => f.service.file(user, s.student.id, "anything"), 404);
    await denied(() => f.service.prompt(user, s.student.id, [e.id]), 404);
    await denied(() => f.service.history(user, s.student.id, e.id, 1), 404);
  }
  await denied(() => f.auth.session(token), 401);
  const archive = await f.service.view(f.admin, s.student.id, undefined, 0, true);
  assert.equal(archive.student.status, "graduated");
  assert.equal(archive.document.entries.length, 1);
});
test("administrator student/teacher previews apply projected scopes without changing actor identity", async () => {
  const f = await fixture(),
    s = await f.register("s"),
    t = await f.register("t", "teacher");
  await f.group([t], [s]);
  await f.write(f.admin, s, "counseling");
  await f.write(t, s, "feedback", { feedbackPublication: "published" });
  const v = await f.service.view(f.admin, s.student.id, "student");
  assert.equal(v.viewer.id, f.admin.id);
  assert.equal(v.readOnly, true);
  assert.deepEqual(
    v.document.entries.map((e) => e.kind),
    ["feedback"],
  );
  const teacher = await f.service.view(f.admin, undefined, "teacher:" + t.account.id);
  assert.equal(teacher.students.length, 1);
  assert.equal(teacher.readOnly, true);
});
test("15 MB PDF roundtrip, immutable upload ids, metadata hashes and teacher upload denial", async () => {
  const f = await fixture(),
    s = await f.register("s"),
    t = await f.register("t", "teacher");
  await f.group([t], [s]);
  const bytes = new Uint8Array(15_000_000);
  bytes.set(new TextEncoder().encode("%PDF-1.7\n"));
  const id = crypto.randomUUID();
  await f.service.attach(
    f.admin.id,
    id,
    s.student.id,
    2026,
    "masked.pdf",
    bytes,
    "application/pdf",
  );
  await f.service.attach(
    f.admin.id,
    id,
    s.student.id,
    2026,
    "masked.pdf",
    bytes,
    "application/pdf",
  );
  assert.equal(
    await hash((await f.service.file(t.account, s.student.id, id)).bytes),
    await hash(bytes),
  );
  await denied(
    () =>
      f.service.attach(f.admin.id, id, s.student.id, 2025, "masked.pdf", bytes, "application/pdf"),
    409,
  );
  await denied(
    () =>
      f.service.attach(
        t.account.id,
        crypto.randomUUID(),
        s.student.id,
        2026,
        "file.pdf",
        bytes,
        "application/pdf",
      ),
    403,
  );
  f.store.blobs.get(id)[100] = 1;
  await denied(() => f.service.file(t.account, s.student.id, id), 503);
});
test("maintenance blocks user saves and active backup prevents unlocking", async () => {
  const f = await fixture(),
    s = await f.register("s");
  await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: true });
  await denied(() => f.write(s, s), 409);
  const d = await f.store.get("directory");
  d.value.backupId = crypto.randomUUID();
  await f.store.commit({ id: crypto.randomUUID(), changes: [{ ...d }] });
  await denied(
    () => f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: false }),
    409,
  );
});
test("identity correction revokes sessions, requires valid DOB and keeps stable student id", async () => {
  const f = await fixture(),
    s = await f.register("s"),
    d = await f.service.directory();
  const input = {
    id: s.student.id,
    revision: d.revision,
    name: "changed",
    number: "10101",
    grade: 2,
    year: 2027,
    className: "2반",
  };
  await denied(() => f.service.write(f.admin.id, crypto.randomUUID(), "student", input), 400);
  const result = await f.service.write(f.admin.id, crypto.randomUUID(), "student", {
    ...input,
    birthDate: "2010-01-02",
  });
  assert.ok(result.issuedKey);
  assert.equal((await f.service.directory()).value.students[0].id, s.student.id);
  assert.equal(validBirthDate("2010-02-30"), false);
});
test("prompt excludes private counseling and redacts identity and dates without mandatory API", async () => {
  const f = await fixture(),
    s = await f.register("student"),
    t = await f.register("t", "teacher");
  await f.group([t], [s]);
  const id = crypto.randomUUID(),
    privateId = crypto.randomUUID();
  await f.write(
    s,
    s,
    "plan",
    { body: "student student@example.test 2010-01-02 010-1234-5678 inquiry" },
    id,
  );
  await f.write(t, s, "counseling", { body: "private counseling" }, privateId);
  const prompt = await f.service.prompt(f.admin, s.student.id, [id, privateId]);
  for (const value of ["student", "2010-01-02", "010-1234-5678", "private counseling"])
    assert.equal(prompt.includes(value), false);
  assert.ok(prompt.includes("inquiry"));
});
test("optional AI sends only reviewed prompt to fixed endpoint, never stores key or reports provider errors", async () => {
  const key = randomKey(),
    requests = [];
  const fetcher = async (url, init) => {
    requests.push({ url, init });
    return Response.json({
      status: "completed",
      output: [
        {
          type: "message",
          status: "completed",
          content: [{ type: "output_text", text: "질문을 구체화하세요" }],
        },
      ],
    });
  };
  const value = {
    provider: "openai",
    model: "test-model",
    key,
    prompt: "검토한 질문",
    confirmed: true,
  };
  assert.equal((await personalAI(value, fetcher)).answer, "질문을 구체화하세요");
  assert.equal(requests[0].url, "https://api.openai.com/v1/responses");
  assert.equal(requests[0].init.redirect, "manual");
  assert.deepEqual(JSON.parse(requests[0].init.body), {
    model: "test-model",
    input: "검토한 질문",
    max_output_tokens: 1500,
    store: false,
  });
  await assert.rejects(() => personalAI({ ...value, confirmed: false }, fetcher));
  await assert.rejects(() => personalAI({ ...value, model: "../../evil" }, fetcher));
  await denied(() => personalAI(value, async () => new Response(key, { status: 401 })), 400);
  assert.equal(requests.length, 1);
});

test("optional AI refuses provider redirects without forwarding private keys or prompts", async () => {
  const key = randomKey(),
    prompt = "private-reviewed-prompt";
  for (const provider of ["openai", "gemini"]) {
    const value = { provider, model: "test-model", key, prompt, confirmed: true };
    const data =
      provider === "openai"
        ? { output: [{ content: [{ type: "output_text", text: "result" }] }] }
        : { candidates: [{ content: { parts: [{ text: "result" }] } }] };
    for (const status of [302, 307]) {
      const requests = [];
      const redirected = async (url, init) => {
        requests.push({ url, init });
        return Response.json(data, {
          status,
          headers: { Location: "https://untrusted.example.test/ai" },
        });
      };
      await assert.rejects(
        () => personalAI(value, redirected),
        (error) =>
          error.status === 400 && !error.message.includes(key) && !error.message.includes(prompt),
      );
      assert.equal(requests.length, 1);
      assert.equal(
        requests[0].url,
        provider === "openai"
          ? "https://api.openai.com/v1/responses"
          : "https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent",
      );
      assert.equal(requests[0].init.redirect, "manual");
      assert.equal(requests[0].init.method, "POST");
      assert.equal(
        requests[0].init.headers[provider === "openai" ? "Authorization" : "x-goog-api-key"],
        provider === "openai" ? "Bearer " + key : key,
      );
      assert.ok(requests[0].init.body.includes(prompt));
    }
  }
});

test("optional Gemini succeeds with manual redirects and sends its key only in the provider header", async () => {
  const key = randomKey(),
    requests = [];
  const fetcher = async (url, init) => {
    requests.push({ url, init });
    return Response.json({
      candidates: [{ content: { parts: [{ text: "질문을 구체화하세요" }] } }],
    });
  };
  const result = await personalAI(
    { provider: "gemini", model: "test-model", key, prompt: "검토한 질문", confirmed: true },
    fetcher,
  );
  assert.equal(result.answer, "질문을 구체화하세요");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].init.redirect, "manual");
  assert.equal(requests[0].init.headers["x-goog-api-key"], key);
  assert.equal(requests[0].url.includes(key), false);
  assert.equal(requests[0].init.body.includes(key), false);
});

test("old write receipts cannot bypass revoked student access or return superseded issued keys", async () => {
  const f = await fixture(),
    s = await f.register("receipt-student"),
    t = await f.register("receipt-teacher", "teacher"),
    group = await f.group([t], [s]);
  const requestId = crypto.randomUUID(),
    input = {
      studentId: s.student.id,
      revision: 0,
      kind: "feedback",
      title: "feedback",
      body: "feedback",
      year: 2026,
      sharedWith: [],
    };
  await f.service.write(t.account.id, requestId, "saveEntry", input);
  await f.group([], [], group);
  await assert.rejects(
    () => f.service.write(t.account.id, requestId, "saveEntry", input),
    (e) => e.status === 404,
  );
  const keyRequest = crypto.randomUUID(),
    change = { id: t.account.id, reissue: true };
  await f.service.write(f.admin.id, keyRequest, "account", change);
  await f.service.write(f.admin.id, crypto.randomUUID(), "account", change);
  await assert.rejects(
    () => f.service.write(f.admin.id, keyRequest, "account", change),
    (e) => e.status === 409,
  );
});
