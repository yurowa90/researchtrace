import assert from "node:assert/strict";
import test from "node:test";
import { scriptHarness } from "./google-script-harness.mjs";

const locations = [
  "folderId",
  "recordsFolderId",
  "referencesFolderId",
  "resultsFolderId",
  "backupsFolderId",
  "spreadsheetId",
];
const owner = { type: "user", role: "owner", emailAddress: "OWNER@example.test" };

test("setup and health verify the current owner-only ACL on every configured folder and sheet", () => {
  const h = scriptHarness();
  assert.match(h.context.setupTrace(), /설정 완료/);
  const health = h.send(h.request("health"));
  assert.equal(health.ok, true);
  assert.equal(health.data.accessVerificationVersion, 1);
  for (const key of locations) assert.equal(health.data[key], h.config[key]);
  assert.equal(h.driveRequests.length, 12);
  for (const { url, options } of h.driveRequests) {
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.get("includePermissionsForView"), "published");
    assert.equal(parsed.searchParams.get("supportsAllDrives"), "true");
    assert.equal(options.method, "get");
  }
});

test("setup and health reject explicit, inherited, group, domain and published access without changing sharing", () => {
  const nonOwnerPermissions = [
    { type: "user", role: "reader", emailAddress: "teacher@example.test" },
    {
      type: "user",
      role: "writer",
      emailAddress: "teacher@example.test",
      permissionDetails: [{ inherited: true }],
    },
    { type: "group", role: "reader", emailAddress: "class@example.test" },
    {
      type: "group",
      role: "writer",
      emailAddress: "staff@example.test",
      permissionDetails: [{ inherited: true }],
    },
    { type: "domain", role: "reader", domain: "example.test" },
    { type: "anyone", role: "reader" },
    { type: "anyone", role: "reader", view: "published" },
  ];
  for (const key of locations)
    for (const permission of nonOwnerPermissions) {
      const h = scriptHarness();
      h.permissionPages.set(h.config[key], [{ permissions: [owner, permission] }]);
      assert.throws(() => h.context.setupTrace(), /소유자만 접근/);
      assert.deepEqual(h.send(h.request("health")), {
        ok: false,
        code: "PRIVATE_STORAGE_REQUIRED",
      });
      assert.equal(h.files.size, 0);
    }
});

test("owner-only ACL checks reject absent or different owners and incomplete permission results", () => {
  for (const permissions of [
    [],
    [{ ...owner, emailAddress: "other@example.test" }],
    [{ ...owner, deleted: true }],
    [{ ...owner, pendingOwner: true }],
    [{ ...owner, emailAddress: undefined }],
  ]) {
    const h = scriptHarness();
    h.permissionPages.set("sheet", [{ permissions }]);
    assert.deepEqual(h.send(h.request("health")), { ok: false, code: "PRIVATE_STORAGE_REQUIRED" });
  }
  for (const page of [
    { status: 403 },
    { permissions: undefined },
    { permissions: [owner], nextPageToken: "missing" },
  ]) {
    const h = scriptHarness();
    h.permissionPages.set("sheet", [page]);
    assert.deepEqual(h.send(h.request("health")), { ok: false, code: "DRIVE_ACCESS_CHECK_FAILED" });
  }
});

test("owner-only ACL checks follow later permission pages and fail closed on repeated tokens", () => {
  const h = scriptHarness();
  h.permissionPages.set("sheet", [
    { permissions: [owner], nextPageToken: "1" },
    { permissions: [{ type: "group", role: "reader", emailAddress: "staff@example.test" }] },
  ]);
  assert.deepEqual(h.send(h.request("health")), { ok: false, code: "PRIVATE_STORAGE_REQUIRED" });
  assert.ok(h.driveRequests.some(({ url }) => new URL(url).searchParams.get("pageToken") === "1"));
  h.permissionPages.set("sheet", [
    { permissions: [owner], nextPageToken: "1" },
    { permissions: [], nextPageToken: "1" },
  ]);
  assert.deepEqual(h.send(h.request("health")), { ok: false, code: "DRIVE_ACCESS_CHECK_FAILED" });
});

test("a backup refuses newly shared destination folders before writing the backup", () => {
  const h = scriptHarness();
  assert.equal(h.send(h.request("health")).ok, true);
  h.permissionPages.set("backups", [
    {
      permissions: [owner, { type: "user", role: "reader", emailAddress: "teacher@example.test" }],
    },
  ]);
  assert.deepEqual(h.send(h.request("backup")), { ok: false, code: "PRIVATE_STORAGE_REQUIRED" });
  assert.equal(h.files.size, 0);
});
