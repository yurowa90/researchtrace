import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { checkDriveRoundtrip, syntheticPDF } from "../scripts/check-drive-roundtrip.mjs";
import { OWNER_SCOPES } from "../scripts/connect-drive-owner.mjs";
import { driveFixture, folderMime, syntheticToken } from "./trace-drive-fixture.mjs";

const runId = "synthetic_run_2026_0001";
const sha = (value) => createHash("sha256").update(value).digest("base64url");
function fixture() {
  const f = driveFixture(),
    owner = "drive-owner@example.test",
    parent = "synthetic-trace-parent-root";
  f.add(parent, null, new Uint8Array(), { mimeType: folderMime });
  f.files.get(f.config.root).parents = [parent];
  function ownerOnly(id) {
    f.files.get(id).owners = [{ emailAddress: owner }];
    f.permissions.get(id)[0].emailAddress = owner;
  }
  for (const id of f.files.keys()) ownerOnly(id);
  const effects = { afterWrite: null, afterCopy: null };
  f.hooks.afterWrite = (id) => {
    ownerOnly(id);
    return effects.afterWrite?.(id);
  };
  f.hooks.afterCopy = (id) => {
    ownerOnly(id);
    return effects.afterCopy?.(id);
  };
  const credentials = {
    format: "TRACE-drive-owner-oauth-v1",
    ownerEmail: owner,
    ownerSubject: "synthetic-owner-subject",
    clientId: "synthetic.apps.googleusercontent.com",
    clientSecret: "synthetic-secret",
    refreshToken: "synthetic-refresh",
    scopes: [...OWNER_SCOPES],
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
  return { f, credentials, folders, calls, identity, fetcher, effects, runId };
}
const writes = (f) =>
  f.f.requests.filter((request) =>
    ["POST", "PUT", "PATCH", "DELETE"].includes(request.init.method),
  );
const referenceStarts = (f) =>
  writes(f).filter(
    (request) =>
      request.init.method === "POST" &&
      request.url.includes("/upload/") &&
      JSON.parse(request.init.body).appProperties.traceScope === "references",
  );

test("synthetic fixtures are deterministic valid PDF containers with exact sizes and no caller-provided data", () => {
  for (const [kind, bytes] of [
    ["record", 15_000_000],
    ["admissions", 2048],
  ]) {
    const pdf = syntheticPDF(kind);
    assert.equal(pdf.length, bytes);
    assert.equal(sha(pdf), sha(syntheticPDF(kind)));
    assert.equal(pdf.subarray(0, 8).toString(), "%PDF-1.4");
    assert.ok(pdf.includes(Buffer.from("SYNTHETIC TEST ONLY")));
    assert.ok(
      pdf.includes(Buffer.from("No student information. No actual admission requirements.")),
    );
    const tail = pdf.subarray(-300).toString(),
      xref = Number(/startxref\n(\d+)\n%%EOF/.exec(tail)[1]);
    assert.equal(pdf.subarray(xref, xref + 9).toString(), "xref\n0 7\n");
    const offsets = pdf
      .subarray(xref)
      .toString()
      .match(/(\d{10}) 00000 n/g);
    assert.equal(offsets.length, 6);
    for (const [i, offset] of offsets.entries())
      assert.equal(
        pdf.subarray(Number(offset.slice(0, 10)), Number(offset.slice(0, 10)) + 7).toString(),
        `${i + 1} 0 obj`,
      );
  }
  assert.throws(() => syntheticPDF("student-provided-file"));
});

test("15 MB records and synthetic reference/copy roundtrips use raw PDF bytes in isolated private test folders", async () => {
  const f = fixture(),
    result = await checkDriveRoundtrip(f);
  assert.equal(result.recordRoundtripVerified, true);
  assert.equal(result.recordBytes, 15_000_000);
  assert.equal(result.recordSha256, sha(syntheticPDF("record")));
  assert.equal(result.referenceRoundtripVerified, true);
  assert.equal(result.referenceBytes, 2048);
  assert.equal(result.referenceSha256, sha(syntheticPDF("admissions")));
  assert.equal(result.copyVerified, true);
  assert.equal(result.copiedSha256, result.referenceSha256);
  assert.equal(result.copiedBytes, result.referenceBytes);
  assert.equal(result.sourceCreatedBySameApp, true);
  assert.equal(result.externalSourceCopyVerified, false);
  assert.equal(result.productionDataChanged, false);
  assert.equal(result.filesDeleted, false);
  assert.equal(result.scopeExpanded, false);
  assert.equal(writes(f).length, 5);
  assert.deepEqual(
    writes(f)
      .filter((request) => request.init.method === "PUT")
      .map((request) => request.init.body.length),
    [15_000_000, 2048],
  );
  for (const request of writes(f)) {
    assert.ok(["POST", "PUT"].includes(request.init.method));
    assert.ok(["manual", "error"].includes(request.init.redirect));
    assert.equal(request.init.credentials, "omit");
    if (request.init.method === "PUT") assert.ok(request.init.body instanceof Uint8Array);
  }
  const created = [...f.f.files.values()].filter((file) =>
    file.name.startsWith("TRACE_TEST_ONLY_"),
  );
  assert.equal(created.length, 3);
  assert.deepEqual(
    created.map((file) => file.parents[0]).sort(),
    [f.folders.records, f.folders.references, f.folders.results].sort(),
  );
  assert.ok(created.every((file) => file.name.endsWith(".pdf")));
  assert.ok(
    Object.values(result).every(
      (value) =>
        typeof value === "boolean" ||
        typeof value === "number" ||
        /^[A-Za-z0-9_-]{43}$/.test(value),
    ),
  );
  const output = JSON.stringify(result);
  for (const value of [
    runId,
    f.credentials.clientSecret,
    f.credentials.refreshToken,
    syntheticToken,
    f.folders.root,
    f.credentials.ownerEmail,
  ])
    assert.equal(output.includes(value), false);
});

test("the same run ID reuses verified files and creates no extra uploads or copies", async () => {
  const f = fixture(),
    first = await checkDriveRoundtrip(f),
    count = writes(f).length;
  const second = await checkDriveRoundtrip(f);
  assert.deepEqual(second, first);
  assert.equal(writes(f).length, count);
  assert.equal(
    [...f.f.files.values()].filter((file) => file.name.startsWith("TRACE_TEST_ONLY_")).length,
    3,
  );
});

test("different run IDs have distinct immutable file identities", async () => {
  const f = fixture();
  await checkDriveRoundtrip(f);
  await checkDriveRoundtrip({ ...f, runId: "synthetic_run_2026_0002" });
  const names = [...f.f.files.values()]
    .filter((file) => file.name.startsWith("TRACE_TEST_ONLY_"))
    .map((file) => file.name);
  assert.equal(names.length, 6);
  assert.equal(new Set(names).size, 6);
  assert.equal(writes(f).length, 10);
});

for (const [name, mutate] of [
  [
    "production purpose",
    (f) => {
      f.folders.purpose = "production";
    },
  ],
  [
    "parent root reused as records",
    (f) => {
      f.folders.records = f.folders.parentTraceRoot;
    },
  ],
  [
    "unsafe run ID",
    (f) => {
      f.runId = "../actual-data";
    },
  ],
  [
    "missing minimum scope",
    (f) => {
      f.credentials.scopes.pop();
    },
  ],
  [
    "full Drive scope expansion",
    (f) => {
      f.credentials.scopes.push("https://www.googleapis.com/auth/drive");
    },
  ],
])
  test(`input rejects ${name} before any network request`, async () => {
    const f = fixture();
    mutate(f);
    await assert.rejects(() => checkDriveRoundtrip(f), /Synthetic Drive roundtrip failed/);
    assert.equal(f.calls.length, 0);
  });

test("wrong verified owner and shared or foreign-scope folders cannot receive synthetic writes", async () => {
  const owner = fixture();
  owner.identity.email = "another@example.test";
  await assert.rejects(() => checkDriveRoundtrip(owner));
  assert.equal(writes(owner).length, 0);
  const shared = fixture();
  shared.f.permissions.get(shared.folders.records).push({ type: "anyone", role: "reader" });
  await assert.rejects(() => checkDriveRoundtrip(shared));
  assert.equal(writes(shared).length, 0);
  const moved = fixture();
  moved.f.files.get(moved.folders.references).parents = [moved.folders.parentTraceRoot];
  await assert.rejects(() => checkDriveRoundtrip(moved));
  assert.equal(writes(moved).length, 0);
});

test("a lost reference PUT response is never retried automatically and the next same-ID run discovers the saved file", async () => {
  const f = fixture();
  let lose = true;
  f.effects.afterWrite = (id) => {
    if (lose && f.f.files.get(id).parents[0] === f.folders.references) {
      lose = false;
      throw Error("synthetic-private-write-response-lost");
    }
  };
  await assert.rejects(
    () => checkDriveRoundtrip(f),
    (error) => !String(error).includes("synthetic-private-write-response-lost"),
  );
  assert.equal(referenceStarts(f).length, 1);
  assert.equal(writes(f).length, 4);
  assert.equal((await checkDriveRoundtrip(f)).copyVerified, true);
  assert.equal(referenceStarts(f).length, 1);
  assert.equal(writes(f).length, 5);
});

test("unknown non-JSON upload completion leaves created bytes for an explicit same-ID retry", async () => {
  const f = fixture();
  let lose = true;
  f.effects.afterWrite = (id) => {
    if (lose && f.f.files.get(id).parents[0] === f.folders.references) {
      lose = false;
      return new Response("synthetic-private-provider-body");
    }
  };
  await assert.rejects(
    () => checkDriveRoundtrip(f),
    (error) => !String(error).includes("synthetic-private-provider-body"),
  );
  assert.equal(referenceStarts(f).length, 1);
  assert.equal((await checkDriveRoundtrip(f)).copyVerified, true);
  assert.equal(referenceStarts(f).length, 1);
});

for (const location of [
  "https://attacker.example.test/upload?uploadType=resumable&upload_id=secret",
  "https://www.googleapis.com.attacker.example.test/upload/drive/v3/files?uploadType=resumable&upload_id=secret",
  "https://user:secret@www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=secret",
  "https://www.googleapis.com:444/upload/drive/v3/files?uploadType=resumable&upload_id=secret",
  "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=secret#fragment",
  "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=one&upload_id=two",
])
  test("a non-allowlisted reference upload session cannot receive a token or binary payload", async () => {
    const f = fixture();
    f.f.hooks.request = (_url, init) => {
      if (
        init.method === "POST" &&
        typeof init.body === "string" &&
        JSON.parse(init.body).appProperties?.traceScope === "references"
      )
        return new Response(null, { headers: { Location: location } });
    };
    await assert.rejects(() => checkDriveRoundtrip(f));
    assert.equal(writes(f).filter((request) => request.init.method === "PUT").length, 1);
    assert.equal(
      f.calls.some((call) => call.url === location),
      false,
    );
  });

test("reference relocation or sharing after upload prevents immutable publication", async () => {
  for (const mutate of [
    (f, id) => {
      f.f.files.get(id).parents = [f.folders.records];
    },
    (f, id) => {
      f.f.permissions.get(id).push({ type: "anyone", role: "reader" });
    },
    (f, id) => {
      f.f.media.get(id)[30] ^= 1;
    },
  ]) {
    const f = fixture();
    f.effects.afterWrite = (id) => {
      if (f.f.files.get(id).parents[0] === f.folders.references) mutate(f, id);
    };
    await assert.rejects(() => checkDriveRoundtrip(f));
    assert.equal(
      writes(f).some((request) => request.url.includes("/copy")),
      false,
    );
  }
});

test("corrupted existing bytes fail shut on rerun without a replacement write", async () => {
  const f = fixture();
  await checkDriveRoundtrip(f);
  const count = writes(f).length;
  const record = [...f.f.files.values()].find((file) =>
    file.name.startsWith("TRACE_TEST_ONLY_RECORD_"),
  );
  f.f.media.get(record.id)[100] ^= 1;
  await assert.rejects(() => checkDriveRoundtrip(f));
  assert.equal(writes(f).length, count);
});

test("copy sharing and a test root moved outside the TRACE parent prevent successful reporting", async () => {
  const shared = fixture();
  shared.effects.afterCopy = (id) => {
    shared.f.permissions.get(id).push({ type: "anyone", role: "reader" });
  };
  await assert.rejects(() => checkDriveRoundtrip(shared));
  const moved = fixture();
  moved.effects.afterCopy = () => {
    moved.f.files.get(moved.folders.root).parents = [];
  };
  await assert.rejects(() => checkDriveRoundtrip(moved));
  for (const f of [shared, moved])
    assert.equal(
      writes(f).some(
        (request) => request.init.method === "DELETE" || request.init.method === "PATCH",
      ),
      false,
    );
});
