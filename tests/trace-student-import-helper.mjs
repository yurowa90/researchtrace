import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sourceFixture, fixedClock } from "./trace-student-source-fixture.mjs";
import { hash } from "../lib/trace/crypto.ts";

// Only synthetic Apps Script RPCs: these methods mirror the proposed Store
// boundary without implementing authorization, classification or finalize.
export async function ready(count = 1) {
  const x = await sourceFixture({ files: count });
  fixedClock(x);
  const st = await x.f.register("가상학생1", "student", { number: "20301", year: 2026 });
  const call = (actor, input) =>
    x.h.rpc("trace.studentFiles", {
      ...input,
      actorId: actor.id,
      version: actor.credentialVersion,
    });
  x.h.store.studentFiles = async (actor, input) => call(actor, input);
  x.h.store.copySource = async (actor, input) => call(actor, { ...input, action: "copy" });
  x.h.store.finalizeStudentFile = async (actor, input) =>
    call(actor, { ...input, action: "finalize" });
  x.scan();
  const adminAcc = (await x.f.service.actor(x.f.admin.id)).value;
  const input = (file = x.made[0], extra = {}) => ({
    requestId: randomUUID(),
    sourceId: file.id,
    fingerprint: x.row(file).value.fingerprint,
    studentId: st.student.id,
    year: 2026,
    mode: "exact",
    ...extra,
  });
  const attachments = async (student = st.student) =>
    (await x.h.store.get(`${student.status === "graduated" ? "archive" : "student"}/${student.id}`))
      .value?.files || [];
  const change = async (key, mutate) => {
    const row = await x.h.store.get(key);
    await x.h.store.commit({
      id: "synthetic-change-" + randomUUID(),
      changes: [{ key, revision: row.revision, value: mutate(row.value) }],
    });
  };
  const graduate = async () => {
    const d = await x.f.service.directory();
    const s = d.value.students.find((s) => s.id === st.student.id);
    return x.f.service.write(adminAcc.id, randomUUID(), "student", {
      id: s.id,
      revision: d.revision,
      name: s.name,
      number: s.number,
      year: s.year,
      grade: s.grade,
      className: s.className,
      graduate: true,
    });
  };
  return { ...x, st, adminAcc, input, attachments, change, graduate, svc: x.f.service };
}

export const auditPrefix = "audit/student-file-requests/";
export const sheetSnapshot = (x) =>
  [...x.h.books.get(x.h.config.spreadsheetId).sheets.values()].map((s) => structuredClone(s.cells));

// Use the actual Google backup + rehearsal + protected auth recovery code.
// No production restore is performed: only the fixture's synthetic config is
// switched to the isolated workbook reconstructed from the backup.
export async function backupCandidate(x) {
  await x.svc.write(x.adminAcc.id, randomUUID(), "maintenance", { enabled: true });
  const id = randomUUID();
  const call = (action) =>
    x.h.rpc("trace.backup", {
      action,
      id,
      actorId: x.adminAcc.id,
      version: x.adminAcc.credentialVersion,
    });
  call("start");
  let result;
  for (let i = 0; i < 1000; i++) {
    result = call("step");
    if (result.status === "complete") break;
  }
  assert.equal(result.status, "complete");
  for (let i = 0; i < 1000; i++) {
    result = call("rehearse");
    if (result.rehearsalStatus === "complete") break;
  }
  assert.equal(result.rehearsalStatus, "complete");
  const job = x.h.context.traceRead(x.h.config, "backup/" + id).value;
  const candidate = x.h.context.traceCandidate(x.h.config, job);
  const recovered = x.h.rpc("trace.recovery", {
    actorId: x.adminAcc.id,
    version: x.adminAcc.credentialVersion,
    cursor: 2,
  });
  assert.equal(recovered.nextCursor, null);
  assert.equal(
    x.h.rpc("trace.restoreAuth", {
      id,
      actorId: x.adminAcc.id,
      version: x.adminAcc.credentialVersion,
      rows: recovered.rows,
      page: 0,
      directoryDigest: recovered.directoryDigest,
      digest: await hash("synthetic-auth-recovery/" + id),
      final: true,
    }).complete,
    true,
  );
  return {
    job,
    candidate,
    async activate() {
      Object.assign(x.h.config, candidate);
      await x.svc.write(x.adminAcc.id, randomUUID(), "maintenance", { enabled: false });
    },
  };
}

export const origin = "https://student-import.example.test";
export const endpoint = "https://script.google.com/macros/s/abcdefghijklmnopqrstuvwx/exec";
export function routeEnvironment(t, f, h, extra = {}) {
  const prior = { ...globalThis.__portalTestEnv };
  for (const key of Object.keys(globalThis.__portalTestEnv)) delete globalThis.__portalTestEnv[key];
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: "synthetic-client-secret",
    TRACE_SCHOOL_STORAGE: "google",
    TRACE_SCHOOL_STORAGE_ID: h.config.spreadsheetId,
    TRACE_SCHOOL_GOOGLE_ENDPOINT: endpoint,
    TRACE_SCHOOL_GOOGLE_SECRET: h.config.secret,
    ...extra,
  });
  const operations = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), endpoint, "No external request is allowed");
    operations.push(JSON.parse(JSON.parse(init.body).payload));
    return Response.json(JSON.parse(h.context.doPost({ postData: { contents: init.body } }).text));
  });
  t.after(() => {
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, prior);
  });
  return operations;
}
export const request = (token = "", action = "capabilities", input, headers = {}) =>
  new Request(origin + "/api/trace/student-files?action=" + action, {
    method: input === undefined ? "GET" : "POST",
    headers: { origin, cookie: "__Host-trace-session=" + token, ...headers },
    ...(input === undefined
      ? {}
      : { body: typeof input === "string" ? input : JSON.stringify(input) }),
  });

export async function login(x, user) {
  const pending = await x.f.auth.createPending(
    { sub: "synthetic-sub-" + user.account.id, email: user.account.email, hd: "goedu.kr" },
    user.account.role,
  );
  return x.f.auth.finish(pending, {
    key: user.key,
    ...(user.account.role === "student"
      ? { name: user.account.name, number: user.student.number, birthDate: "2010-01-02" }
      : { schoolId: "test-school", schoolKey: x.f.issued.schoolKey }),
  });
}
