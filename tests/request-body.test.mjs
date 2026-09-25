import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  JSON_BODY_LIMITS,
  RequestBodyError,
  publicRequestError,
  readLimitedJson,
  requestBodyFailure,
} from "../lib/request-body.ts";
import { POST as portal } from "../app/api/portal/route.ts";
import { POST as admin } from "../app/api/admin/route.ts";
import { POST as teacher } from "../app/api/teacher/route.ts";
import { POST as student } from "../app/api/student/route.ts";
import { POST as guidance } from "../app/api/guidance/route.ts";
import { POST as access } from "../app/api/school-access/route.ts";
import { POST as storage } from "../app/api/storage/route.ts";
import { POST as operations } from "../app/api/admin/operations/route.ts";
import { POST as upload } from "../app/api/uploads/route.ts";
import { POST as records } from "../app/api/student-records/route.ts";
import { GET as original } from "../app/api/student-records/[id]/route.ts";

const encode = (text) => new TextEncoder().encode(text);
function streamed(chunks, headers = {}) {
  const state = { pulls: 0, canceled: false };
  const body = new ReadableStream(
    {
      pull(controller) {
        if (state.pulls === chunks.length) return controller.close();
        controller.enqueue(chunks[state.pulls++]);
      },
      cancel() {
        state.canceled = true;
      },
    },
    { highWaterMark: 0 },
  );
  const request = new Request("https://school.example/api/test", {
    method: "POST",
    headers: { Origin: "https://school.example", ...headers },
    body,
    duplex: "half",
  });
  return { request, state };
}
const errorStatus = (status) => (error) =>
  error instanceof RequestBodyError && error.status === status;

test("JSON reader preserves split UTF-8 and accepts exact byte and character boundaries", async () => {
  const text = JSON.stringify({ value: "한😀글" }),
    bytes = encode(text);
  const { request } = streamed(
    [...bytes].map((byte) => Uint8Array.of(byte)),
    { "Content-Length": String(bytes.length) },
  );
  assert.deepEqual(
    await readLimitedJson(request, { maxBytes: bytes.length, maxCharacters: text.length }),
    { value: "한😀글" },
  );
  assert.ok(bytes.length > text.length);
  await assert.rejects(
    () => readLimitedJson(streamed([bytes]).request, { maxBytes: bytes.length - 1 }),
    errorStatus(413),
  );
  await assert.rejects(
    () =>
      readLimitedJson(streamed([bytes]).request, {
        maxBytes: bytes.length,
        maxCharacters: text.length - 1,
      }),
    errorStatus(413),
  );
});

test("oversized chunked bodies are canceled before later chunks, including forged small Content-Length", async () => {
  for (const headers of [{}, { "Content-Length": "2" }]) {
    const { request, state } = streamed(
      [encode('{"a":"'), encode("한글한글"), encode('never-read"}')],
      headers,
    );
    await assert.rejects(() => readLimitedJson(request, { maxBytes: 10 }), errorStatus(413));
    assert.equal(state.pulls, 2);
    assert.equal(state.canceled, true);
  }
  const declared = streamed([encode("never read")], { "Content-Length": "999999" });
  await assert.rejects(() => readLimitedJson(declared.request, { maxBytes: 10 }), errorStatus(413));
  assert.equal(declared.state.pulls, 0);
  assert.equal(declared.state.canceled, true);
});

test("invalid JSON, UTF-8, scalar values, lengths and stream failures have stable private 400 responses", async () => {
  const invalidRequests = [
    "",
    "null",
    "[]",
    '"private-source"',
    "1",
    '{"secret":"private-source",',
    "{} trailing",
  ].map((text) => streamed([encode(text)]).request);
  invalidRequests.push(streamed([Uint8Array.of(0xff)]).request);
  invalidRequests.push(streamed([encode("{}")], { "Content-Length": "1" }).request);
  invalidRequests.push(streamed([encode("{}")], { "Content-Length": "-1" }).request);
  invalidRequests.push(streamed([encode("{}")], { "Content-Length": "2, 2" }).request);
  invalidRequests.push(
    new Request("https://school.example", {
      method: "POST",
      body: new ReadableStream({
        pull() {
          throw new Error("internal private-source");
        },
      }),
      duplex: "half",
    }),
  );
  let stable;
  for (const request of invalidRequests) {
    try {
      await readLimitedJson(request, { maxBytes: 1000 });
      assert.fail("must reject");
    } catch (error) {
      assert.ok(errorStatus(400)(error));
      const response = requestBodyFailure(error),
        body = await response.json();
      assert.equal(response.status, 400);
      assert.equal(response.headers.get("Cache-Control"), "private, no-store");
      stable ??= body.error;
      assert.equal(body.error, stable);
      assert.equal(body.error.includes("private-source"), false);
    }
  }
  assert.equal(requestBodyFailure(new Error("other")), null);
});

test("public errors retain validation guidance and redact database, parser and runtime diagnostics", () => {
  const fallback = "다시 시도하세요.";
  assert.equal(
    publicRequestError(new Error("학생 정보를 확인하세요."), fallback),
    "학생 정보를 확인하세요.",
  );
  for (const error of [
    new Error("D1_ERROR: private-value"),
    new Error("Failed query: private-value"),
    new Error("no such column: users.private-value"),
    new Error("SELECT email FROM users"),
    new Error("UPDATE users SET secret=private-value"),
    new Error("constraint failed private-value"),
    new Error("params: private-value"),
    new TypeError("private-value"),
    new SyntaxError("private-value"),
    new Error("x".repeat(1001)),
    "private-value",
  ])
    assert.equal(publicRequestError(error, fallback), fallback);
});

class MemoryD1 {
  sql = new DatabaseSync(":memory:");
  constructor() {
    this.sql.exec("PRAGMA foreign_keys=ON");
    for (const name of readdirSync(new URL("../drizzle/", import.meta.url))
      .filter((name) => name.endsWith(".sql"))
      .sort())
      this.sql.exec(readFileSync(new URL("../drizzle/" + name, import.meta.url), "utf8"));
    this.sql.exec(
      "INSERT INTO users(id,auth_user_id,email,display_name,role,status) VALUES(1,'owner','owner@example.test','가상 관리자','admin','approved')",
    );
  }
  prepare(query) {
    const { sql } = this;
    const make = (params) => ({
      bind(...args) {
        return make(args);
      },
      async raw() {
        const statement = sql.prepare(query);
        statement.setReturnArrays(true);
        return statement.all(...params);
      },
      async all() {
        return { success: true, results: sql.prepare(query).all(...params), meta: {} };
      },
      async run() {
        sql.prepare(query).run(...params);
        return { success: true, results: [], meta: {} };
      },
    });
    return make([]);
  }
  async batch(queries) {
    this.sql.exec("BEGIN");
    try {
      const results = [];
      for (const query of queries) results.push(await query.all());
      this.sql.exec("COMMIT");
      return results;
    } catch (error) {
      this.sql.exec("ROLLBACK");
      throw error;
    }
  }
}

test("all JSON mutation routes return body 400/413 after authentication and before domain writes", async () => {
  const database = new MemoryD1(),
    env = globalThis.__portalTestEnv;
  env.DB = database;
  env.TRACE_GOOGLE_LOCATIONS = JSON.stringify({
    ownerEmail: "owner@example.test",
    folderId: "folder",
    recordsFolderId: "records",
    referencesFolderId: "references",
    resultsFolderId: "results",
    backupsFolderId: "backups",
    spreadsheetId: "sheet",
  });
  globalThis.__portalTestUser = {
    userId: "owner",
    email: "owner@example.test",
    displayName: "가상 관리자",
  };
  try {
    for (const [handler, limit] of [
      [portal, JSON_BODY_LIMITS.profile],
      [admin, JSON_BODY_LIMITS.roster],
      [teacher, JSON_BODY_LIMITS.profile],
      [student, JSON_BODY_LIMITS.guidance],
      [guidance, JSON_BODY_LIMITS.guidance],
      [access, JSON_BODY_LIMITS.settings],
      [storage, JSON_BODY_LIMITS.settings],
      [operations, JSON_BODY_LIMITS.operations],
    ]) {
      const invalidResponse = await handler(streamed([encode("null")]).request);
      assert.equal(invalidResponse.status, 400);
      assert.match((await invalidResponse.json()).error, /JSON 객체/);
      const oversized = streamed([encode("{}")], { "Content-Length": String(limit.maxBytes + 1) });
      const oversizedResponse = await handler(oversized.request);
      assert.equal(oversizedResponse.status, 413);
      assert.equal(oversized.state.pulls, 0);
    }
    assert.equal(database.sql.prepare("SELECT count(*) AS n FROM storage_connection").get().n, 0);
    assert.equal(database.sql.prepare("SELECT count(*) AS n FROM guidance_entries").get().n, 0);
    assert.equal(database.sql.prepare("SELECT count(*) AS n FROM students").get().n, 0);
  } finally {
    database.sql.close();
    delete env.DB;
    delete env.TRACE_GOOGLE_LOCATIONS;
    delete globalThis.__portalTestUser;
  }
});

test("upload and original routes do not expose internal SQL errors from their data boundary", async () => {
  const env = globalThis.__portalTestEnv;
  globalThis.__portalTestUser = {
    userId: "owner",
    email: "owner@example.test",
    displayName: "가상 관리자",
  };
  env.DB = {
    prepare() {
      throw new Error("D1_ERROR: SELECT secret FROM users; params: private-source");
    },
  };
  try {
    const request = () =>
      new Request("https://school.example/api/uploads", {
        method: "POST",
        headers: { Origin: "https://school.example" },
        body: new FormData(),
      });
    for (const response of [
      await upload(request()),
      await records(request()),
      await original(new Request("https://school.example/api/student-records/1"), {
        params: Promise.resolve({ id: "1" }),
      }),
    ]) {
      assert.equal(response.status, 400);
      const text = await response.text();
      assert.equal(text.includes("private-source"), false);
      assert.equal(text.includes("SELECT"), false);
      assert.equal(text.includes("D1_ERROR"), false);
    }
  } finally {
    delete env.DB;
    delete globalThis.__portalTestUser;
  }
});
