import test from "node:test";
import assert from "node:assert/strict";
import { checkDriveOwner } from "../scripts/check-drive-owner.mjs";
import { driveFixture, folderMime, syntheticToken } from "./trace-drive-fixture.mjs";

function fixture() {
  const f = driveFixture(),
    owner = "drive-owner@example.test",
    parent = "synthetic-trace-parent-root";
  f.add(parent, null, new Uint8Array(), { mimeType: folderMime });
  f.files.get(f.config.root).parents = [parent];
  for (const file of f.files.values()) file.owners = [{ emailAddress: owner }];
  for (const permissions of f.permissions.values()) permissions[0].emailAddress = owner;
  const credentials = {
    format: "TRACE-drive-owner-oauth-v1",
    ownerEmail: owner,
    ownerSubject: "synthetic-owner-subject",
    clientId: "synthetic.apps.googleusercontent.com",
    clientSecret: "synthetic-secret",
    refreshToken: "synthetic-refresh",
  };
  const folders = {
      ...f.config,
      ownerEmail: owner,
      parentTraceRoot: parent,
      purpose: "synthetic-test-only",
    },
    calls = [];
  const identity = { email: owner, email_verified: true, sub: credentials.ownerSubject };
  const fetcher = async (url, init) => {
    calls.push({ url: String(url), method: init?.method || "GET" });
    if (String(url) === "https://oauth2.googleapis.com/token")
      return Response.json({
        access_token: syntheticToken,
        token_type: "Bearer",
        expires_in: 3600,
      });
    if (String(url) === "https://openidconnect.googleapis.com/v1/userinfo")
      return Response.json(identity);
    return f.fetcher(url, init);
  };
  return { f, folders, credentials, identity, calls, fetcher };
}
test("owner preflight validates private TRACE ancestry using a single refreshed token and never writes Drive", async () => {
  const f = fixture(),
    result = await checkDriveOwner(f);
  assert.equal(result.privateFoldersVerified, 6);
  assert.equal(result.tokenCacheReused, true);
  assert.equal(result.writeVerified, false);
  assert.equal(result.remoteWorkerVerified, false);
  assert.ok(
    f.calls.every((c) => c.method === "GET" || c.url === "https://oauth2.googleapis.com/token"),
  );
  assert.ok(!JSON.stringify(result).includes("synthetic-secret"));
});
test("owner preflight rejects a changed or unverified Google owner before reading Drive", async () => {
  for (const patch of [
    { email: "another@example.test" },
    { email_verified: false },
    { sub: "changed" },
  ]) {
    const f = fixture();
    Object.assign(f.identity, patch);
    await assert.rejects(checkDriveOwner(f), /preflight failed/);
    assert.equal(f.f.requests.length, 0);
  }
});
test("owner preflight rejects shared TRACE parent and folders outside the exact test root", async () => {
  const shared = fixture();
  shared.f.permissions.get(shared.folders.parentTraceRoot).push({ type: "anyone", role: "reader" });
  await assert.rejects(checkDriveOwner(shared), /preflight failed/);
  const moved = fixture();
  moved.f.files.get(moved.folders.records).parents = [moved.folders.parentTraceRoot];
  await assert.rejects(checkDriveOwner(moved), /preflight failed/);
});
test("owner preflight rejects production-purpose inputs before network and hides upstream error text", async () => {
  const f = fixture();
  f.folders.purpose = "production";
  await assert.rejects(checkDriveOwner(f), /preflight failed/);
  assert.equal(f.calls.length, 0);
  const other = fixture();
  other.fetcher = async () => {
    throw Error("secret-error-body");
  };
  await assert.rejects(checkDriveOwner(other), (e) => !e.message.includes("secret-error-body"));
});

test("private folder configuration and saved credentials must name the same intended owner", async () => {
  for (const ownerEmail of [undefined, "", "not-an-email", "another-owner@example.test"]) {
    const f = fixture();
    f.folders.ownerEmail = ownerEmail;
    await assert.rejects(checkDriveOwner(f), /preflight failed/);
    assert.equal(f.calls.length, 0);
  }
});
