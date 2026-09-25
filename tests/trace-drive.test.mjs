import test from "node:test";
import assert from "node:assert/strict";
import { hash } from "../lib/trace/crypto.ts";
import {
  createOwnerTokenProvider,
  DirectDriveClient,
  DriveError,
  SchoolBlobStore,
} from "../lib/trace/drive.ts";
import {
  driveFixture,
  folderMime,
  pdfBytes,
  syntheticOwner,
  syntheticToken,
} from "./trace-drive-fixture.mjs";

function writes(f) {
  return f.requests.filter((r) => ["POST", "PUT", "PATCH", "DELETE"].includes(r.init.method));
}
function denied(code) {
  return (error) =>
    error instanceof DriveError &&
    error.code === code &&
    !JSON.stringify(error).includes("synthetic-private") &&
    !error.message.includes("synthetic-private");
}
const logicalId = "synthetic-logical-0001";

test("reference listing is paginated, supports nested folders and verifies source metadata", async () => {
  const f = driveFixture();
  f.add("child-folder-0001", f.config.references, new Uint8Array(), { mimeType: folderMime });
  f.add("nested-source-0001", "child-folder-0001");
  const first = await f.drive.listReferenceFiles({ pageSize: 1 });
  assert.equal(first.files.length, 1);
  assert.equal(first.files[0].mimeType, folderMime);
  assert.equal(first.nextPageToken, "1");
  const next = await f.drive.listReferenceFiles({ pageSize: 1, pageToken: first.nextPageToken });
  assert.equal(next.files[0].id, "source-file-0001");
  assert.equal(next.nextPageToken, undefined);
  const nested = await f.drive.listReferenceFiles({ parentId: "child-folder-0001" });
  assert.equal(nested.files[0].parentId, "child-folder-0001");
  assert.deepEqual(await f.drive.getSourceMetadata("source-file-0001"), {
    id: "source-file-0001",
    name: "source-file-0001.pdf",
    mimeType: "application/pdf",
    bytes: pdfBytes.length,
    version: "1",
    modifiedAt: "2026-01-01T00:00:00.000Z",
    parentId: f.config.references,
  });
  assert.equal(writes(f).length, 0);
});

test("foreign folders and folders outside the references scope are denied", async () => {
  const f = driveFixture();
  f.add("foreign-folder-0001", null, new Uint8Array(), { mimeType: folderMime });
  f.add("foreign-file-0001", "foreign-folder-0001");
  await assert.rejects(
    () => f.drive.getSourceMetadata("foreign-file-0001"),
    denied("PRIVATE_SCOPE_REQUIRED"),
  );
  await assert.rejects(
    () => f.drive.listReferenceFiles({ parentId: f.config.records }),
    denied("PRIVATE_SCOPE_REQUIRED"),
  );
  assert.equal(
    f.requests.some((r) => String(r.url).includes("alt=media")),
    false,
  );
});

test("native Google documents can be listed but are never exported or followed", async () => {
  const f = driveFixture();
  f.add("native-document-0001", f.config.references, new Uint8Array(), {
    mimeType: "application/vnd.google-apps.document",
    size: undefined,
  });
  const listing = await f.drive.listReferenceFiles();
  assert.equal(listing.files.find((v) => v.id === "native-document-0001").bytes, 0);
  await assert.rejects(() => f.drive.readFile("native-document-0001"), denied("INVALID_FILE"));
  assert.equal(
    f.requests.some(
      (r) => String(r.url).includes("alt=media") || String(r.url).includes("/export"),
    ),
    false,
  );
});

test("My Drive owner inheritance remains private across the entire scoped path", async () => {
  const f = driveFixture();
  for (const fileId of [f.config.root, f.config.references, "source-file-0001"]) {
    f.permissions.get(fileId)[0].permissionDetails = [{ inherited: true }, { inherited: false }];
  }
  const result = await f.drive.readFile("source-file-0001");
  assert.deepEqual(result.bytes, pdfBytes);
  assert.equal(writes(f).length, 0);
});

test("shared, foreign-owned, shared-drive inheritance, published and trashed data are never read", async (t) => {
  const alterations = [
    (f) => f.permissions.get("source-file-0001").push({ type: "anyone", role: "reader" }),
    (f) =>
      f.permissions
        .get("source-file-0001")
        .push({ type: "domain", role: "reader", domain: "example.test" }),
    (f) =>
      f.permissions
        .get("source-file-0001")
        .push({ type: "user", role: "reader", emailAddress: "other@example.test" }),
    (f) =>
      f.permissions
        .get("source-file-0001")
        .push({
          type: "user",
          role: "reader",
          emailAddress: "other@example.test",
          permissionDetails: [{ inherited: true }],
        }),
    (f) => {
      f.permissions.get("source-file-0001")[0].permissionDetails = [{ inherited: "true" }];
    },
    (f) => {
      f.permissions.get("source-file-0001")[0].permissionDetails = [{}];
    },
    (f) => {
      f.permissions.get("source-file-0001")[0].permissionDetails = [
        { inherited: true, inheritedFrom: "synthetic-private-parent" },
      ];
    },
    (f) => {
      f.permissions.get("source-file-0001")[0].view = "published";
    },
    (f) => {
      f.permissions.get("source-file-0001")[0].pendingOwner = true;
    },
    (f) => {
      f.files.get("source-file-0001").shared = true;
    },
    (f) => {
      f.files.get("source-file-0001").owners = [{ emailAddress: "other@example.test" }];
    },
    (f) => {
      f.files.get("source-file-0001").trashed = true;
    },
    (f) => {
      f.files.get("source-file-0001").driveId = "synthetic-shared-drive";
    },
    (f) => {
      f.files.get(f.config.root).shared = true;
    },
    (f) => {
      f.files.get(f.config.references).shared = true;
    },
  ];
  for (const [index, alter] of alterations.entries())
    await t.test(String(index), async () => {
      const f = driveFixture();
      alter(f);
      await assert.rejects(
        () => f.drive.readFile("source-file-0001"),
        denied("PRIVATE_SCOPE_REQUIRED"),
      );
      assert.equal(
        f.requests.some((r) => String(r.url).includes("alt=media")),
        false,
      );
    });
});

test("downloads verify SHA-256, bytes and post-read metadata/ACL", async (t) => {
  await t.test("valid hash", async () => {
    const f = driveFixture(),
      expected = await hash(pdfBytes);
    const result = await f.drive.readFile("source-file-0001", { sha256: expected });
    assert.deepEqual(result.bytes, pdfBytes);
    assert.equal(result.sha256, expected);
  });
  await t.test("hash mismatch", async () => {
    const f = driveFixture();
    await assert.rejects(
      () => f.drive.readFile("source-file-0001", { sha256: "wrong" }),
      denied("CONFLICT"),
    );
  });
  for (const mutation of ["version", "parent", "acl"])
    await t.test(mutation, async () => {
      const f = driveFixture();
      f.hooks.afterMedia = () => {
        if (mutation === "version") f.files.get("source-file-0001").version = "2";
        if (mutation === "parent") f.files.get("source-file-0001").parents = [f.config.records];
        if (mutation === "acl") f.files.get(f.config.root).shared = true;
      };
      await assert.rejects(
        () => f.drive.readFile("source-file-0001"),
        denied(mutation === "version" ? "CONFLICT" : "PRIVATE_SCOPE_REQUIRED"),
      );
    });
});

test("15 MB uploads use raw binary once and idempotent retries reuse verified immutable bytes", async () => {
  const f = driveFixture(),
    bytes = new Uint8Array(15_000_000).fill(42);
  bytes.set(new TextEncoder().encode("%PDF-1.4\nSYNTHETIC TEST ONLY\n"));
  const expected = await hash(bytes),
    result = await f.drive.uploadPDF(logicalId, bytes);
  assert.equal(result.bytes, 15_000_000);
  assert.equal(result.sha256, expected);
  assert.deepEqual(
    writes(f).map((r) => r.init.method),
    ["POST", "PUT"],
  );
  const sent = writes(f)[1];
  assert.ok(sent.init.body instanceof Uint8Array);
  assert.equal(sent.init.body.length, bytes.length);
  assert.deepEqual(sent.init.body, bytes);
  assert.equal(JSON.parse(writes(f)[0].init.body).appProperties.traceLogicalId, logicalId);
  assert.equal(JSON.parse(writes(f)[0].init.body).parents[0], f.config.records);
  const again = await f.drive.uploadPDF(logicalId, bytes);
  assert.deepEqual(again, result);
  assert.equal(writes(f).length, 2);
  assert.deepEqual(
    (await f.drive.readFile(result.id, { scope: "records", sha256: expected })).bytes,
    bytes,
  );
});

test("immutable conflicts, invalid PDFs and oversized files fail without rewriting", async () => {
  const f = driveFixture();
  await f.drive.uploadPDF(logicalId, pdfBytes);
  await assert.rejects(
    () => f.drive.uploadPDF(logicalId, new TextEncoder().encode("%PDF-other")),
    denied("CONFLICT"),
  );
  await assert.rejects(
    () => f.drive.uploadPDF("invalid-header", new Uint8Array([1, 2, 3])),
    denied("INVALID_FILE"),
  );
  await assert.rejects(
    () => f.drive.uploadPDF("oversize-file", new Uint8Array(20 * 1024 * 1024 + 1)),
    denied("INVALID_FILE"),
  );
  assert.equal(writes(f).length, 2);
});

test("private snapshot copies verify source/version, private destination and downloaded hash", async () => {
  const f = driveFixture(),
    expected = await hash(pdfBytes);
  const first = await f.drive.copyVerified("source-file-0001", logicalId);
  assert.equal(first.sha256, expected);
  assert.equal(first.sourceVersion, "1");
  assert.equal(first.bytes, pdfBytes.length);
  assert.equal(f.requests.length, 29, "Typical publication leaves budget for OAuth and D1 work");
  assert.deepEqual(f.files.get(first.id).parents, [f.config.results]);
  const again = await f.drive.copyVerified("source-file-0001", logicalId);
  assert.deepEqual(again, first);
  assert.equal(writes(f).length, 1);
  assert.equal(writes(f)[0].init.method, "POST");
  f.files.get("source-file-0001").version = "2";
  await assert.rejects(
    () => f.drive.copyVerified("source-file-0001", logicalId),
    denied("CONFLICT"),
  );
  assert.equal(writes(f).length, 1);
});

test("reviewed source mismatch prevents a copy and a late source change prevents a successful result", async (t) => {
  await t.test("stale review", async () => {
    const f = driveFixture(),
      reviewed = await f.drive.getSourceMetadata("source-file-0001");
    reviewed.version = "old";
    await assert.rejects(
      () => f.drive.copyVerified("source-file-0001", logicalId, "results", reviewed),
      denied("CONFLICT"),
    );
    assert.equal(writes(f).length, 0);
  });
  await t.test("source changes while copied bytes are read", async () => {
    const f = driveFixture(),
      reviewed = await f.drive.getSourceMetadata("source-file-0001");
    f.hooks.afterMedia = (fileId) => {
      if (fileId.startsWith("copied-")) f.files.get("source-file-0001").version = "2";
    };
    await assert.rejects(
      () => f.drive.copyVerified("source-file-0001", logicalId, "results", reviewed),
      denied("CONFLICT"),
    );
    assert.equal(writes(f).length, 1);
  });
});

test("binary HWP and Office snapshots retain their type while invalid headers are denied", async (t) => {
  for (const [extension, mime, header] of [
    ["hwp", "application/x-hwp", [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]],
    ["hwpx", "application/vnd.hancom.hwpx", [0x50, 0x4b, 0x03, 0x04]],
    [
      "docx",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      [0x50, 0x4b, 0x03, 0x04],
    ],
    [
      "pptx",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      [0x50, 0x4b, 0x03, 0x04],
    ],
    [
      "xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      [0x50, 0x4b, 0x03, 0x04],
    ],
  ])
    await t.test(extension, async () => {
      const f = driveFixture(),
        bytes = new Uint8Array([...header, 0, 1, 2]);
      f.add("office-source-0001", f.config.references, bytes, {
        name: "synthetic." + extension,
        mimeType: mime,
      });
      const copied = await f.drive.copyVerified("office-source-0001", logicalId);
      assert.equal(f.files.get(copied.id).mimeType, mime);
      assert.ok(f.files.get(copied.id).name.endsWith("." + extension));
      const invalid = driveFixture();
      invalid.add("office-source-0001", invalid.config.references, pdfBytes, {
        name: "synthetic." + extension,
        mimeType: mime,
      });
      await assert.rejects(
        () => invalid.drive.copyVerified("office-source-0001", logicalId),
        denied("INVALID_FILE"),
      );
      assert.equal(writes(invalid).length, 0);
    });
});

test("scanner page size and external request budget stay bounded", async () => {
  const f = driveFixture();
  for (let i = 0; i < 9; i++) f.add("source-extra-000" + i, f.config.references);
  assert.equal((await f.drive.listReferenceFiles()).files.length, 10);
  assert.equal(f.requests.length, 25);
  await assert.rejects(() => f.drive.listReferenceFiles({ pageSize: 11 }), denied("INVALID_FILE"));
  const deep = driveFixture();
  let parent = deep.config.references;
  for (let i = 0; i < 22; i++) {
    const next = "nested-folder-" + String(i).padStart(3, "0");
    deep.add(next, parent, new Uint8Array(), { mimeType: folderMime });
    parent = next;
  }
  deep.add("deep-source-0001", parent);
  await assert.rejects(
    () => deep.drive.getSourceMetadata("deep-source-0001"),
    denied("UNAVAILABLE"),
  );
  assert.equal(deep.requests.length, 40);
});

test("university/year nested references remain within the external request budget", async () => {
  const f = driveFixture();
  f.add("university-folder-0001", f.config.references, new Uint8Array(), { mimeType: folderMime });
  f.add("year-folder-0001", "university-folder-0001", new Uint8Array(), { mimeType: folderMime });
  f.files.get("source-file-0001").parents = ["year-folder-0001"];
  const result = await f.drive.copyVerified("source-file-0001", logicalId);
  assert.equal(result.sha256, await hash(pdfBytes));
  assert.equal(f.requests.length, 37);
});

test("permission pagination cannot hide a later sharing grant", async () => {
  const f = driveFixture();
  f.hooks.request = (url) => {
    if (!url.pathname.endsWith("/source-file-0001/permissions")) return null;
    if (url.searchParams.get("pageToken"))
      return Response.json({
        permissions: [{ type: "domain", role: "reader", domain: "example.test" }],
      });
    return Response.json({
      permissions: f.permissions.get("source-file-0001"),
      nextPageToken: "synthetic-next-page",
    });
  };
  await assert.rejects(
    () => f.drive.readFile("source-file-0001"),
    denied("PRIVATE_SCOPE_REQUIRED"),
  );
  assert.equal(
    f.requests.some((r) => String(r.url).includes("alt=media")),
    false,
  );
});

test("snapshot response tampering and source changes are detected", async (t) => {
  for (const mutation of ["content", "source-version", "destination-sharing"])
    await t.test(mutation, async () => {
      const f = driveFixture();
      f.hooks.afterCopy = (copied, original) => {
        if (mutation === "content") f.media.set(copied, new Uint8Array(pdfBytes.length));
        if (mutation === "source-version") f.files.get(original).version = "2";
        if (mutation === "destination-sharing") f.files.get(copied).shared = true;
      };
      await assert.rejects(
        () => f.drive.copyVerified("source-file-0001", logicalId),
        denied(mutation === "destination-sharing" ? "PRIVATE_SCOPE_REQUIRED" : "CONFLICT"),
      );
      assert.equal(writes(f).length, 1);
    });
});

test("identical duplicate objects converge deterministically; mismatched duplicates are rejected", async () => {
  const f = driveFixture(),
    result = await f.drive.uploadPDF(logicalId, pdfBytes),
    first = f.files.get(result.id);
  f.add("a-duplicate-file", f.config.records, pdfBytes, {
    ...first,
    id: "a-duplicate-file",
    createdTime: "2025-01-01T00:00:00.000Z",
  });
  assert.equal((await f.drive.findByLogicalId(logicalId)).id, "a-duplicate-file");
  assert.equal((await f.drive.uploadPDF(logicalId, pdfBytes)).id, "a-duplicate-file");
  f.media.set("a-duplicate-file", new Uint8Array(pdfBytes.length));
  await assert.rejects(() => f.drive.findByLogicalId(logicalId), denied("CONFLICT"));
  assert.equal(writes(f).length, 2);
});

test("a same-tag object outside the configured scope cannot influence canonical selection", async () => {
  const f = driveFixture(),
    result = await f.drive.uploadPDF(logicalId, pdfBytes);
  const original = f.files.get(result.id);
  f.add("foreign-folder-0001", null, new Uint8Array(), { mimeType: folderMime });
  f.add("foreign-tagged-file", "foreign-folder-0001", pdfBytes, {
    appProperties: { ...original.appProperties },
  });
  await assert.rejects(() => f.drive.findByLogicalId(logicalId), denied("PRIVATE_SCOPE_REQUIRED"));
});

test("blob adapter and encrypted backup bytes preserve logical IDs and hash verification", async () => {
  const f = driveFixture(),
    blobs = new SchoolBlobStore(f.drive),
    result = await blobs.putBlob(logicalId, pdfBytes, "application/pdf");
  assert.equal(result.id, logicalId);
  assert.deepEqual(await blobs.getBlob(logicalId), pdfBytes);
  const backup = new Uint8Array([0, 1, 255, 42]);
  const saved = await f.drive.uploadImmutable(
    "synthetic-backup-id",
    backup,
    "application/octet-stream",
    "backups",
  );
  assert.deepEqual(
    (await f.drive.readFile(saved.id, { scope: "backups", sha256: saved.sha256 })).bytes,
    backup,
  );
  const physical = (await f.drive.findByLogicalId(logicalId)).id;
  f.media.set(physical, new Uint8Array(pdfBytes.length));
  await assert.rejects(() => blobs.getBlob(logicalId), denied("CONFLICT"));
});

test("lost and malformed write responses are opaque and never trigger automatic write retries", async (t) => {
  for (const kind of ["network", "non-json", "wrong-id", "http-error"])
    await t.test(kind, async () => {
      const f = driveFixture();
      f.hooks.afterWrite = () => {
        if (kind === "network") throw new Error("synthetic-private-provider-token");
        if (kind === "non-json") return new Response("synthetic-private-provider-token");
        if (kind === "wrong-id") return Response.json({ id: "synthetic-private-invalid/id" });
        return new Response("synthetic-private-provider-token", { status: 503 });
      };
      await assert.rejects(() => f.drive.uploadPDF(logicalId, pdfBytes), denied("UNKNOWN_WRITE"));
      assert.equal(writes(f).length, 2);
      f.hooks.afterWrite = null;
      assert.equal((await f.drive.uploadPDF(logicalId, pdfBytes)).sha256, await hash(pdfBytes));
      assert.equal(writes(f).length, 2);
    });
});

test("upload session redirects or foreign URLs cannot receive a token or bytes", async (t) => {
  for (const location of [
    "https://evil.example/upload?upload_id=synthetic-private",
    "https://www.googleapis.com:443/upload/drive/v3/files?uploadType=resumable&upload_id=x",
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=x#secret",
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=media&upload_id=x",
  ])
    await t.test(location, async () => {
      const f = driveFixture();
      f.hooks.request = (url, init) =>
        url.pathname === "/upload/drive/v3/files" && init.method === "POST"
          ? new Response(null, { headers: { Location: location } })
          : null;
      await assert.rejects(() => f.drive.uploadPDF(logicalId, pdfBytes), denied("UNKNOWN_WRITE"));
      assert.equal(writes(f).length, 1);
      assert.equal(
        f.requests.some((r) => r.init.method === "PUT"),
        false,
      );
    });
});

test("OAuth owner refresh uses a fixed endpoint, caches tokens and never exposes provider text", async (t) => {
  const credentials = {
    clientId: "synthetic-client.apps.googleusercontent.com",
    clientSecret: "synthetic-private-client-secret",
    refreshToken: "synthetic-private-refresh-token",
  };
  const calls = [],
    logs = [];
  t.mock.method(console, "warn", (...args) => logs.push(args));
  t.mock.method(console, "error", (...args) => logs.push(args));
  const provider = createOwnerTokenProvider(credentials, async (url, init) => {
    calls.push({ url, init });
    assert.equal(url, "https://oauth2.googleapis.com/token");
    assert.equal(init.redirect, "manual");
    assert.equal(new URLSearchParams(init.body).get("grant_type"), "refresh_token");
    return Response.json({ access_token: syntheticToken, expires_in: 3600, token_type: "Bearer" });
  });
  assert.deepEqual(await Promise.all([provider(), provider()]), [syntheticToken, syntheticToken]);
  assert.equal(await provider(), syntheticToken);
  assert.equal(calls.length, 1);
  const bad = createOwnerTokenProvider(
    credentials,
    async () => new Response("synthetic-private-provider-body", { status: 401 }),
  );
  await assert.rejects(bad, denied("AUTH_REQUIRED"));
  assert.deepEqual(logs, []);
});

test("owner OAuth failure and malformed metadata never reveal secrets or continue a write", async () => {
  const f = driveFixture();
  const client = new DirectDriveClient(
    f.config,
    async () => {
      throw new Error("synthetic-private-token-error");
    },
    f.fetcher,
  );
  await assert.rejects(() => client.uploadPDF(logicalId, pdfBytes), denied("UNAVAILABLE"));
  assert.equal(f.requests.length, 0);
  f.hooks.request = () => new Response("synthetic-private-broken-json");
  await assert.rejects(
    () => f.drive.getSourceMetadata("source-file-0001"),
    denied("RESPONSE_INVALID"),
  );
  assert.equal(writes(f).length, 0);
});

test("malformed OAuth success responses and redirects never produce a token", async (t) => {
  const credentials = {
    clientId: "synthetic-client.apps.googleusercontent.com",
    clientSecret: "synthetic-private-client-secret",
    refreshToken: "synthetic-private-refresh-token",
  };
  for (const kind of ["html", "invalid-token", "redirect", "network"])
    await t.test(kind, async () => {
      let calls = 0;
      const provider = createOwnerTokenProvider(credentials, async (_url, init) => {
        calls++;
        assert.equal(init.redirect, "manual");
        if (kind === "network") throw new Error("synthetic-private-provider-error");
        if (kind === "html") return new Response("synthetic-private-provider-html");
        if (kind === "redirect")
          return new Response(null, {
            status: 302,
            headers: { Location: "https://evil.example/synthetic-private" },
          });
        return Response.json({
          access_token: "synthetic-private\ninvalid",
          expires_in: 3600,
          token_type: "Bearer",
        });
      });
      await assert.rejects(provider, denied("AUTH_REQUIRED"));
      assert.equal(calls, 1);
    });
});

test("shared deadline bounds token refresh and in-flight writes without starting another request", async (t) => {
  const controller = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => controller.signal);
  const f = driveFixture();
  f.hooks.request = (url, init) => {
    if (url.pathname === "/upload/drive/v3/files" && init.method === "PUT") {
      controller.abort("synthetic-private-abort");
      return new Promise(() => {});
    }
    return null;
  };
  await assert.rejects(() => f.drive.uploadPDF(logicalId, pdfBytes), denied("UNKNOWN_WRITE"));
  assert.equal(writes(f).length, 2);
});

test("invalid scope configuration and paths are rejected without network calls", async () => {
  const f = driveFixture();
  assert.throws(
    () =>
      new DirectDriveClient(
        { ...f.config, records: f.config.root },
        async () => syntheticToken,
        f.fetcher,
      ),
    denied("PRIVATE_SCOPE_REQUIRED"),
  );
  await assert.rejects(() => f.drive.readFile("../foreign"), denied("PRIVATE_SCOPE_REQUIRED"));
  await assert.rejects(() => f.drive.uploadPDF("id' injection", pdfBytes), denied("INVALID_FILE"));
  assert.equal(writes(f).length, 0);
  assert.equal(syntheticOwner, f.config.ownerEmail);
});
