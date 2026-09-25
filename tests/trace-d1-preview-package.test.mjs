import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { readFile, writeFile, mkdir, rm, lstat, symlink } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  checkD1LocalArtifact,
  checkD1PreviewConfig,
  prepareD1Preview,
} from "../scripts/prepare-d1-preview.mjs";
import { checkSchoolArtifact } from "../scripts/check-school-artifact.mjs";

const repository = fileURLToPath(new URL("../", import.meta.url));
const expected = () => ({
  accountId: randomBytes(16).toString("hex"),
  databaseId: randomUUID(),
  storageId: "trace-d1-preview-" + randomUUID(),
  origin: "https://researchtrace-school-d1-preview.synthetic-sandbox.workers.dev",
});
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
function local(root) {
  return {
    name: "researchtrace-school-d1-preview",
    compatibility_date: "2026-05-15",
    compatibility_flags: ["nodejs_compat"],
    vars: { TRACE_AUTH_MODE: "google", TRACE_SCHOOL_STORAGE: "d1" },
    main: "index.js",
    assets: { directory: "../client" },
    no_bundle: true,
    rules: [{ type: "ESModule", globs: ["**/*.js", "**/*.mjs"] }],
    d1_databases: [
      {
        binding: "TRACE_SCHOOL_DB",
        database_name: "trace-school-local",
        database_id: "00000000-0000-4000-8000-000000000001",
        migrations_dir: resolve(root, "migrations/trace-school"),
      },
    ],
  };
}
async function fixture(t) {
  const root = resolve(repository, "work/d1-package-test-" + randomUUID());
  await mkdir(root, { recursive: true, mode: 0o700 });
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const directory of ["dist/server/chunks", "dist/client/assets", "migrations/trace-school"])
    await mkdir(resolve(root, directory), { recursive: true, mode: 0o700 });
  const config = local(root),
    source = resolve(root, "dist/server/wrangler.json");
  const files = {
    "dist/server/wrangler.json": JSON.stringify(config),
    "dist/server/index.js": 'export default {fetch(){return new Response("synthetic");}};',
    "dist/server/chunks/isolated.js": "export const synthetic=true;",
    "dist/client/assets/fixture.js": "/* synthetic */",
    "migrations/trace-school/0001_trace_school.sql":
      "CREATE TABLE synthetic_only (id TEXT PRIMARY KEY);",
  };
  for (const [path, bytes] of Object.entries(files)) await writeFile(resolve(root, path), bytes);
  return {
    root,
    config,
    source,
    files,
    input: { ...expected(), output: "work/private-d1-preview/first-package" },
    options: { repoRoot: root },
  };
}

test("preview packaging creates a separate private config and preserves every source artifact byte", async (t) => {
  const f = await fixture(t),
    result = await prepareD1Preview(f.input, f.options),
    config = JSON.parse(await readFile(result.configPath, "utf8"));
  assert.deepEqual(checkD1PreviewConfig(config, f.input, f.options), []);
  assert.equal(result.remoteCalled, false);
  assert.equal((await lstat(resolve(f.root, f.input.output))).mode & 0o777, 0o700);
  assert.equal((await lstat(result.configPath)).mode & 0o777, 0o600);
  assert.equal(config.name, "researchtrace-school-d1-preview");
  assert.equal(config.d1_databases[0].database_name, config.name);
  assert.equal(config.account_id, f.input.accountId);
  assert.equal(config.d1_databases[0].database_id, f.input.databaseId);
  assert.equal(config.main, resolve(f.root, "dist/server/index.js"));
  assert.equal(config.assets.directory, resolve(f.root, "dist/client"));
  assert.deepEqual(Object.keys(config.vars).sort(), [
    "TRACE_AUTH_MODE",
    "TRACE_PUBLIC_ORIGIN",
    "TRACE_SCHOOL_STORAGE",
    "TRACE_SCHOOL_STORAGE_ID",
  ]);
  assert.equal(config.preview_urls, false);
  assert.equal(config.observability.enabled, false);
  assert.ok(
    checkSchoolArtifact(config).length,
    "remote config cannot bypass the unchanged local placeholder gate",
  );
  for (const [path, bytes] of Object.entries(f.files))
    assert.equal(sha(await readFile(resolve(f.root, path))), sha(bytes));
  const before = await readFile(result.configPath, "utf8");
  await assert.rejects(() => prepareD1Preview(f.input, f.options));
  assert.equal(await readFile(result.configPath, "utf8"), before);
});

test("the local artifact gate accepts reviewed generated defaults but fails closed on extra settings", async (t) => {
  const f = await fixture(t);
  assert.deepEqual(
    checkD1LocalArtifact(
      {
        ...f.config,
        r2_buckets: [],
        topLevelName: f.config.name,
        kv_namespaces: [],
        durable_objects: { bindings: [] },
        observability: { enabled: true },
      },
      f.options,
    ),
    [],
  );
  const variants = [
    { d1_databases: [null] },
    { d1_databases: "malformed" },
    { name: "researchtrace-school" },
    { topLevelName: "researchtrace-school" },
    { vars: { ...f.config.vars, TRACE_AUTH_SECRET: "synthetic-private-value" } },
    { d1_databases: [{ ...f.config.d1_databases[0], database_id: randomUUID() }] },
    { d1_databases: [...f.config.d1_databases, { binding: "DB" }] },
    { d1_databases: [{ ...f.config.d1_databases[0], binding: "DB" }] },
    { d1_databases: [{ ...f.config.d1_databases[0], migrations_dir: "/tmp/migrations" }] },
    { d1_databases: [{ ...f.config.d1_databases[0], remote: true }] },
    { r2_buckets: [{ binding: "FILES" }] },
    { kv_namespaces: [{ binding: "CACHE" }] },
    { services: [{ binding: "UPSTREAM" }] },
    { env: { production: {} } },
    { routes: ["existing.school/*"] },
    { triggers: { crons: ["* * * * *"] } },
    { durable_objects: { bindings: [{ name: "OBJECT" }] } },
    { queues: { producers: [{ binding: "JOBS" }], consumers: [] } },
    { unsafe: {} },
    { build: { command: "unexpected command" } },
    { define: { PRIVATE: "synthetic-private-value" } },
    { main: "../../existing.js" },
    { assets: { directory: "../client", binding: "EXTRA" } },
    { compatibility_flags: ["nodejs_compat", "unexpected"] },
    { no_bundle: false },
  ];
  for (const change of variants) {
    const config = { ...f.config, ...change };
    assert.ok(checkD1LocalArtifact(config, f.options).length);
    await writeFile(f.source, JSON.stringify(config));
    await assert.rejects(() => prepareD1Preview(f.input, f.options));
  }
});

test("remote preview config requires every exact target, path, binding and allowed field", async (t) => {
  const f = await fixture(t),
    result = await prepareD1Preview(f.input, f.options),
    config = JSON.parse(await readFile(result.configPath, "utf8"));
  const variants = [
    { name: "researchtrace-school" },
    { account_id: randomBytes(16).toString("hex") },
    { account_id: undefined },
    { main: resolve(f.root, "existing/index.js") },
    { main: "index.js" },
    { assets: { directory: resolve(f.root, "dist/client"), run_worker_first: true } },
    { d1_databases: [{ ...config.d1_databases[0], database_id: randomUUID() }] },
    { d1_databases: [{ ...config.d1_databases[0], database_name: "existing-school" }] },
    {
      d1_databases: [
        { ...config.d1_databases[0], preview_database_id: config.d1_databases[0].database_id },
      ],
    },
    { d1_databases: [{ ...config.d1_databases[0], migrations_dir: "../migrations" }] },
    { vars: { ...config.vars, TRACE_AUTH_SECRET: "synthetic-private-value" } },
    {
      vars: {
        ...config.vars,
        TRACE_PUBLIC_ORIGIN: "https://researchtrace-school.synthetic-sandbox.workers.dev",
      },
    },
    { vars: { ...config.vars, TRACE_SCHOOL_STORAGE_ID: "production-sheet-id-12345" } },
    { vars: { ...config.vars, TRACE_SCHOOL_GOOGLE_ENDPOINT: "https://unexpected.invalid" } },
    { r2_buckets: [] },
    { services: [] },
    { env: {} },
    { routes: [] },
    { secrets: {} },
    { observability: { enabled: true } },
    { keep_vars: true },
    { preview_urls: true },
  ];
  for (const change of variants)
    assert.ok(checkD1PreviewConfig({ ...config, ...change }, f.input, f.options).length);
  assert.ok(
    checkD1PreviewConfig(config, { ...f.input, databaseId: randomUUID() }, f.options).length,
  );
  assert.ok(
    checkD1PreviewConfig(
      config,
      { ...f.input, storageId: "trace-d1-preview-" + randomUUID() },
      f.options,
    ).length,
  );
  assert.ok(checkD1PreviewConfig(null, f.input, f.options).length);
});

test("preview identifiers reject placeholders, production origins, URL suffixes and storage reuse", async (t) => {
  const f = await fixture(t);
  for (const change of [
    { accountId: "0".repeat(32) },
    { accountId: "replace-account" },
    { accountId: "A".repeat(32) },
    { databaseId: "00000000-0000-4000-8000-000000000001" },
    { databaseId: "11111111-1111-4111-8111-111111111111" },
    { databaseId: "replace-database" },
    { storageId: "production-sheet-id-123456789" },
    { storageId: "trace-d1-preview-00000000-0000-4000-8000-000000000001" },
    { origin: "https://researchtrace-school.synthetic-sandbox.workers.dev" },
    { origin: "https://researchtrace-school-d1-preview.example.workers.dev" },
    { origin: "http://researchtrace-school-d1-preview.synthetic-sandbox.workers.dev" },
    { origin: f.input.origin + "/" },
    { origin: f.input.origin + "?a=b" },
    { origin: f.input.origin + "#fragment" },
    { origin: f.input.origin + ".evil.test" },
    { origin: "https://user@researchtrace-school-d1-preview.synthetic-sandbox.workers.dev" },
  ])
    await assert.rejects(() => prepareD1Preview({ ...f.input, ...change }, f.options));
});

test("preview outputs cannot escape private work storage or follow symlink paths", async (t) => {
  const f = await fixture(t);
  for (const output of [
    "dist/server",
    "work/private-d1-preview",
    "work/private-d1-preview/../../outside",
    "/tmp/preview-package",
    "work/private-d1-preview/package.json",
  ])
    await assert.rejects(() => prepareD1Preview({ ...f.input, output }, f.options));
  await mkdir(resolve(f.root, "work/private-d1-preview"), { recursive: true, mode: 0o700 });
  await symlink(resolve(f.root, "dist"), resolve(f.root, "work/private-d1-preview/alias"));
  await assert.rejects(() =>
    prepareD1Preview({ ...f.input, output: "work/private-d1-preview/alias/new" }, f.options),
  );
  assert.equal(await readFile(f.source, "utf8"), f.files["dist/server/wrangler.json"]);
});

test("symlinked artifact chunks, assets or migration roots and missing entry files are rejected", async (t) => {
  for (const name of [
    "dist/server/chunks/isolated.js",
    "dist/client/assets/fixture.js",
    "migrations/trace-school",
  ]) {
    const f = await fixture(t),
      path = resolve(f.root, name);
    await rm(path, { recursive: true });
    await symlink(name.endsWith("trace-school") ? resolve(f.root, "dist/client") : f.source, path);
    await assert.rejects(() => prepareD1Preview(f.input, f.options));
  }
  const f = await fixture(t);
  await rm(resolve(f.root, "dist/server/index.js"));
  await assert.rejects(() => prepareD1Preview(f.input, f.options));
});

test("CLI rejects unknown or duplicate arguments without echoing private values or running a remote command", () => {
  for (const args of [
    ["--account-id", "synthetic-private-value"],
    ["--execute", "synthetic-private-value"],
    ["--database-id", randomUUID(), "--database-id", randomUUID()],
  ]) {
    const result = spawnSync(process.execPath, ["scripts/prepare-d1-preview.mjs", ...args], {
      cwd: repository,
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr.includes("synthetic-private-value"), false);
    assert.match(result.stderr, /No remote operation was performed/);
  }
});
