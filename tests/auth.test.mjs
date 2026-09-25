import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { localDemoEnabled } from "../lib/local-demo.ts";
import { ensureLegacyIdentity } from "../lib/school-identities.ts";
import { createBootstrapSql } from "../scripts/bootstrap-admin.mjs";
import hosting from "../.openai/hosting.json" with { type: "json" };

// Exercise the real server-auth boundary; only the upstream Sites login is
// stubbed. The global test adapter normally substitutes server-auth itself.
const loginHook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/app/chatgpt-auth")
      return {
        url: "data:text/javascript,export async function getChatGPTUser(){return globalThis.__authBoundaryUser??null}",
        shortCircuit: true,
      };
    return nextResolve(specifier, context);
  },
});
const { getRequestUser } = await import("../lib/server-auth.ts");
loginHook.deregister();

function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec("PRAGMA foreign_keys=ON");
  for (const name of readdirSync(new URL("../drizzle/", import.meta.url))
    .filter((n) => n.endsWith(".sql"))
    .sort())
    sql.exec(readFileSync(new URL("../drizzle/" + name, import.meta.url), "utf8"));
  return sql;
}
function d1(sql) {
  return {
    prepare(query) {
      const statement = (params) => ({
        bind(...args) {
          return statement(args);
        },
        async raw() {
          const s = sql.prepare(query);
          s.setReturnArrays(true);
          return s.all(...params);
        },
        async all() {
          return { success: true, results: sql.prepare(query).all(...params), meta: {} };
        },
        async run() {
          sql.prepare(query).run(...params);
          return { success: true, results: [], meta: {} };
        },
      });
      return statement([]);
    },
  };
}
function restoreEnvironment(previous) {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  delete globalThis.__portalTestEnv.TRACE_ENABLE_LOCAL_DEMO;
  delete globalThis.__authBoundaryUser;
}

test("privileged demo requires an explicit opt-in and development; Sites identity always wins", async () => {
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    TRACE_ENABLE_LOCAL_DEMO: process.env.TRACE_ENABLE_LOCAL_DEMO,
  };
  delete process.env.TRACE_ENABLE_LOCAL_DEMO;
  try {
    for (const nodeEnv of [undefined, "test", "production", "development"])
      for (const flag of [undefined, "false", "1", "true"]) {
        if (nodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = nodeEnv;
        if (flag === undefined) delete globalThis.__portalTestEnv.TRACE_ENABLE_LOCAL_DEMO;
        else globalThis.__portalTestEnv.TRACE_ENABLE_LOCAL_DEMO = flag;
        const enabled = nodeEnv === "development" && flag === "true";
        assert.equal(localDemoEnabled(), enabled);
        assert.equal(
          (await getRequestUser())?.userId ?? null,
          enabled ? "local-demo-teacher" : null,
        );
      }
    const real = {
      userId: "verified-subject",
      email: "owner@example.test",
      displayName: "검증된 사용자",
      fullName: null,
    };
    globalThis.__authBoundaryUser = real;
    assert.equal(await getRequestUser(), real);
    delete globalThis.__portalTestEnv.TRACE_ENABLE_LOCAL_DEMO;
    process.env.TRACE_ENABLE_LOCAL_DEMO = "true";
    assert.equal(localDemoEnabled(), true);
    globalThis.__portalTestEnv.TRACE_ENABLE_LOCAL_DEMO = "false";
    assert.equal(localDemoEnabled(), false);
  } finally {
    restoreEnvironment(previous);
  }
});

test("local bootstrap never grants admin without opt-in or to a real first login", async () => {
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    TRACE_ENABLE_LOCAL_DEMO: process.env.TRACE_ENABLE_LOCAL_DEMO,
  };
  delete process.env.TRACE_ENABLE_LOCAL_DEMO;
  const site = {
    siteId: hosting.project_id,
    homeSiteId: hosting.project_id,
    isHome: true,
    mode: "unified",
  };
  try {
    for (const [nodeEnv, enabled, subject, admin] of [
      ["development", "false", "local-demo-teacher", false],
      ["production", "true", "local-demo-teacher", false],
      ["development", "true", "real-login", false],
      ["development", "true", "local-demo-teacher", true],
    ]) {
      process.env.NODE_ENV = nodeEnv;
      globalThis.__portalTestEnv.TRACE_ENABLE_LOCAL_DEMO = enabled;
      const sql = database();
      globalThis.__portalTestEnv.DB = d1(sql);
      try {
        const viewer = await ensureLegacyIdentity(
          { userId: subject, email: "owner@example.test", displayName: "첫 로그인" },
          site,
        );
        assert.equal(viewer.role, admin ? "admin" : "student");
        assert.equal(viewer.status, admin ? "approved" : "pending");
      } finally {
        sql.close();
      }
    }
  } finally {
    restoreEnvironment(previous);
    delete globalThis.__portalTestEnv.DB;
  }
});

function bootstrapFixture() {
  const sql = database();
  sql.exec(
    "INSERT INTO users(auth_user_id,email,display_name,role,status) VALUES('subject','owner@example.test','소유자','student','pending')",
  );
  sql
    .prepare(
      "INSERT INTO school_identities(site_id,subject,portal_mode,email,display_name,user_id,status,source) VALUES(?, 'subject', 'unified', 'owner@example.test', '소유자', 1, 'approved', 'legacy')",
    )
    .run(hosting.project_id);
  const input = {
    siteId: hosting.project_id,
    subject: "subject",
    email: "owner@example.test",
    userId: 1,
    identityId: 1,
    identityRevision: 1,
  };
  return { sql, input };
}
test("operator bootstrap SQL promotes exactly one verified pending account and cannot run twice", () => {
  const { sql, input } = bootstrapFixture();
  try {
    const query = createBootstrapSql(input);
    assert.deepEqual({ ...sql.prepare(query).get() }, { id: 1, role: "admin", status: "approved" });
    assert.equal(sql.prepare(query).get(), undefined);
  } finally {
    sql.close();
  }
});
test("operator bootstrap refuses stale or mismatched identities, existing admins and linked students", () => {
  const cases = [
    { patch: { subject: "wrong" } },
    { patch: { email: "other@example.test" } },
    { patch: { identityId: 2 } },
    { patch: { userId: 2 } },
    { patch: { identityRevision: 2 } },
    { patch: { subject: "subject' OR 1=1 --" } },
    { mutation: "UPDATE school_identities SET status='revoked'" },
    { mutation: "UPDATE school_identities SET portal_mode='student'" },
    { mutation: "UPDATE users SET status='suspended'" },
    {
      mutation:
        "INSERT INTO users(auth_user_id,email,display_name,role,status) VALUES('existing','existing@example.test','기존 관리자','admin','suspended')",
    },
    {
      mutation:
        "INSERT INTO classes(teacher_id,name,grade,school_year,invite_code) VALUES(1,'가상',1,2026,'X'); INSERT INTO students(class_id,user_id,name,student_number) VALUES(1,1,'연결된 학생','001')",
    },
  ];
  for (const { patch, mutation } of cases) {
    const { sql, input } = bootstrapFixture();
    try {
      if (mutation) sql.exec(mutation);
      assert.equal(sql.prepare(createBootstrapSql({ ...input, ...patch })).get(), undefined);
      assert.equal(sql.prepare("SELECT role FROM users WHERE id=1").get().role, "student");
    } finally {
      sql.close();
    }
  }
  const { sql, input } = bootstrapFixture();
  try {
    assert.throws(() => createBootstrapSql({ ...input, siteId: "other-site" }), /기준 사이트/);
    assert.throws(() => createBootstrapSql({ ...input, userId: "1" }), /양의 정수/);
    assert.throws(() => createBootstrapSql({ ...input, subject: "bad\nsubject" }), /확인/);
  } finally {
    sql.close();
  }
});
