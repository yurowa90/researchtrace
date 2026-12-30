import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { readFile, stat, rm, mkdir, symlink } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  checkSettings,
  parseSettings,
  checkGoogleConfig,
} from "../scripts/check-school-settings.mjs";
import { preparePackage } from "../scripts/prepare-school-package.mjs";
import { checkSchoolArtifact } from "../scripts/check-school-artifact.mjs";
const repo = fileURLToPath(new URL("../", import.meta.url)),
  key = () => randomBytes(32).toString("base64url");
function settings() {
  const config = {
    folderId: randomUUID(),
    ownerEmail: "drive-owner@example.test",
    secret: key(),
    ...Object.fromEntries(
      [
        "spreadsheetId",
        "recordsFolderId",
        "referencesFolderId",
        "resultsFolderId",
        "backupsFolderId",
      ].map((k) => [k, randomUUID()]),
    ),
  };
  const env = {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: "https://trace.school.test",
    TRACE_GOOGLE_CLIENT_ID: "synthetic-release-client.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: key(),
    TRACE_SCHOOL_GOOGLE_ENDPOINT: "https://script.google.com/macros/s/" + randomUUID() + "/exec",
    TRACE_SCHOOL_STORAGE_ID: config.spreadsheetId,
    TRACE_AUTH_SECRET: key(),
    TRACE_SCHOOL_GOOGLE_SECRET: config.secret,
    TRACE_BOOTSTRAP_KEY: key(),
    TRACE_ADMIN_RECOVERY_KEY: key(),
  };
  return { config, env };
}
test("offline preflight rejects unsafe or mismatched settings without printing secrets", async () => {
  const { config, env } = settings();
  assert.deepEqual(checkSettings(env, { config }), []);
  for (const field of ["TRACE_AUTH_SECRET", "TRACE_BOOTSTRAP_KEY", "TRACE_ADMIN_RECOVERY_KEY"])
    for (const length of [40, 42])
      assert.ok(
        checkSettings({ ...env, [field]: key().slice(0, length) }, { config }).includes(field),
      );
  for (const bad of [
    { TRACE_AUTH_MODE: "sites" },
    { TRACE_PUBLIC_ORIGIN: "https://school.chatgpt.site" },
    { TRACE_PUBLIC_ORIGIN: "https://trace.school.test/path" },
    { TRACE_ENABLE_LOCAL_DEMO: "true" },
    { TRACE_AUTH_SECRET: env.TRACE_BOOTSTRAP_KEY },
    { TRACE_SCHOOL_STORAGE_ID: randomUUID() },
    { TRACE_SCHOOL_GOOGLE_SECRET: key() },
  ])
    assert.ok(checkSettings({ ...env, ...bad }, { config }).length);
  assert.ok(checkSettings(env, { phase: "after-bootstrap", config }).length);
  delete env.TRACE_BOOTSTRAP_KEY;
  assert.deepEqual(checkSettings(env, { phase: "after-bootstrap", config }), []);
  assert.deepEqual(parseSettings('TRACE_AUTH_MODE="google"\n# private\n'), {
    TRACE_AUTH_MODE: "google",
  });
  assert.throws(() => parseSettings("KEY=one\nKEY=two"));
  const example = await readFile(new URL("../docs/school.env.example", import.meta.url), "utf8");
  assert.ok(checkSettings(parseSettings(example)).length);
  const output = spawnSync(
    process.execPath,
    ["scripts/check-school-settings.mjs", "--env", "docs/school.env.example"],
    { cwd: repo, encoding: "utf8" },
  );
  assert.equal(output.status, 1);
  assert.ok(!output.stdout.includes("replace-with-"));
});
test("private Apps Script package is complete, hashed, fresh and confined to ignored work paths", async () => {
  const { config } = settings(),
    parent = resolve(repo, "work/release-test-" + randomUUID()),
    target = resolve(parent, "package");
  await mkdir(parent, { mode: 0o700 });
  try {
    const manifest = await preparePackage(config, target);
    assert.equal(manifest.files.length, 6);
    assert.equal((await stat(target)).mode & 0o777, 0o700);
    for (const f of manifest.files) {
      const data = await readFile(resolve(target, f.name));
      assert.equal(createHash("sha256").update(data).digest("hex"), f.sha256);
      assert.equal((await stat(resolve(target, f.name))).mode & 0o777, 0o600);
    }
    assert.ok((await readFile(resolve(target, "Code.gs"), "utf8")).includes(config.secret));
    await assert.rejects(() => preparePackage(config, target));
    assert.equal(
      (await readFile(resolve(target, "manifest.json"), "utf8")).includes(manifest.files[0].sha256),
      true,
    );
    await assert.rejects(() => preparePackage(config, resolve(repo, "public/private-package")));
    const alias = resolve(parent, "alias");
    await symlink(target, alias);
    await assert.rejects(() => preparePackage(config, resolve(alias, "nested")));
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
test("release artifact gate rejects wrong auth mode, database bindings and embedded settings", () => {
  const config = {
    name: "researchtrace-school",
    preview_urls: false,
    vars: { TRACE_AUTH_MODE: "google" },
    main: "index.js",
    assets: { directory: "../client" },
  };
  assert.deepEqual(checkSchoolArtifact(config), []);
  for (const bad of [
    { name: "sites" },
    { preview_urls: true },
    { preview_urls: undefined },
    { vars: {} },
    { vars: { TRACE_AUTH_MODE: "google", TRACE_AUTH_SECRET: key() } },
    { d1_databases: [{ binding: "DB" }] },
    { r2_buckets: [{ binding: "FILES" }] },
  ])
    assert.ok(checkSchoolArtifact({ ...config, ...bad }).length);
});

test("Google configuration validates a private owner and root without a hard-coded deployment", () => {
  const { config } = settings();
  assert.deepEqual(checkGoogleConfig(config), []);
  for (const folderId of ["", "short", "replace-with-private-folder"])
    assert.ok(checkGoogleConfig({ ...config, folderId }).includes("folderId"));
  for (const ownerEmail of ["", "not-an-email", "<script>@example.test"])
    assert.ok(checkGoogleConfig({ ...config, ownerEmail }).includes("ownerEmail"));
  assert.ok(
    checkGoogleConfig({ ...config, recordsFolderId: config.folderId }).includes(
      "resource IDs must be distinct",
    ),
  );
});
