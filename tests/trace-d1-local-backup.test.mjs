import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import {
  digest,
  downloadBackup,
  protect,
  unprotect,
  verifyLocal,
} from "../scripts/school-local-backup.mjs";
import { D1Backup } from "../lib/trace/d1-backup.ts";
import { d1Fixture } from "./trace-d1-fixture.mjs";

const format = "TRACE-school-backup-v2",
  jobId = "synthetic_backup_job_0001",
  storageId = "synthetic_storage_id_0001";
const driveKey = "synthetic-backup-key-never-a-real-secret-0000000000000001";
const origin = "https://backup.example.test",
  chunkSize = 8 * 1024 * 1024;

function encryptFrame(frame, data = Buffer.alloc(0), secret = driveKey) {
  const metadata = Buffer.from(JSON.stringify(frame)),
    header = Buffer.alloc(4);
  header.writeUInt32BE(metadata.length);
  const plain = Buffer.concat([header, metadata, data]),
    iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", createHash("sha256").update(secret).digest(), iv);
  cipher.setAAD(
    Buffer.from(`${format}\n${frame.storageId}\n${frame.jobId}\n${frame.index}\n${frame.kind}`),
  );
  return {
    plainHash: digest(plain),
    bytes: Buffer.concat([
      Buffer.from("TRCBK002"),
      iv,
      cipher.update(plain),
      cipher.final(),
      cipher.getAuthTag(),
    ]),
  };
}

function source({ blobSize = 64, changeFrame, secret = driveKey } = {}) {
  const original = Buffer.alloc(blobSize, 42);
  original.write("%PDF-synthetic-only");
  const blob = {
    key: "blob/synthetic_record_01",
    logicalId: "synthetic_record_01",
    type: "application/pdf",
    sha256: digest(original),
    bytes: original.length,
    count: Math.ceil(original.length / chunkSize),
  };
  const directory = {
    schoolId: "synthetic",
    members: [],
    students: [],
    groups: [],
    maintenance: true,
  };
  const parts = [];
  let previous = null;
  function add(kind, extra, data) {
    const index = parts.length,
      frame = { format: "TRACE-school-part-v2", storageId, jobId, index, kind, previous, ...extra };
    changeFrame?.(frame);
    const encrypted = encryptFrame(frame, data, secret),
      id = `synthetic_file_${String(index).padStart(8, "0")}`;
    const descriptor = {
      id,
      logicalId: `trace_backup_synthetic_${index}`,
      sha256: digest(encrypted.bytes),
      plainHash: encrypted.plainHash,
      bytes: encrypted.bytes.length,
      index,
      kind,
      jobId,
    };
    parts.push({ bytes: encrypted.bytes, descriptor, frame });
    previous = descriptor;
  }
  add("records", {
    records: [
      { key: "directory", revision: 1, value: directory },
      {
        key: "student/synthetic_student",
        revision: 1,
        value: { files: [{ blobId: blob.logicalId, sha256: blob.sha256, bytes: blob.bytes }] },
      },
    ],
  });
  for (let index = 0; index < blob.count; index++)
    add(
      "blob",
      { blob: { ...blob, index } },
      original.subarray(index * chunkSize, (index + 1) * chunkSize),
    );
  add("manifest", {
    directoryDigest: digest(
      Buffer.from(
        JSON.stringify({
          schoolId: directory.schoolId,
          members: directory.members,
          students: directory.students,
          groups: directory.groups,
        }),
      ),
    ),
    totalParts: parts.length,
    totalRows: 2,
    totalFiles: 1,
  });
  const calls = [];
  function reply(input) {
    assert.equal(input.id, jobId);
    const index =
      input.cursor === undefined
        ? parts.length - 1
        : Number(/^synthetic-cursor-(\d+)$/.exec(input.cursor)?.[1]);
    const part = parts[index];
    assert.ok(part, "A real per-file cursor is required");
    if (input.action === "file") {
      assert.ok(input.cursor, "The file request must include its authenticated cursor");
      assert.equal(input.fileId, part.descriptor.id);
      return {
        format,
        id: part.descriptor.id,
        bytes: part.bytes.length,
        sha256: digest(part.bytes),
        base64: part.bytes.toString("base64"),
      };
    }
    assert.equal(input.action, "list");
    const area = part.descriptor.kind === "blob" ? "originals" : "root";
    return {
      format,
      storageId,
      files:
        input.area && input.area !== area
          ? []
          : [
              {
                id: part.descriptor.id,
                name: part.descriptor.logicalId + ".bin",
                bytes: part.bytes.length,
                area,
                descriptor: structuredClone(part.descriptor),
                cursor: `synthetic-cursor-${index}`,
              },
            ],
      nextCursor: index ? `synthetic-cursor-${index - 1}` : null,
    };
  }
  const fetcher = async (url, init) => {
    assert.equal(url, origin + "/api/trace/backup/export");
    assert.equal(init.redirect, "error");
    assert.ok(init.signal instanceof AbortSignal);
    const input = JSON.parse(init.body);
    calls.push(input);
    return Response.json(reply(input));
  };
  return { parts, original, blob, calls, fetcher, reply };
}

async function setup(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), "trace-d1-local-synthetic-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fixture = source(options),
    key = randomBytes(32);
  const config = {
    origin,
    jobId,
    token: "synthetic-export-token",
    key,
    directory,
    fetcher: fixture.fetcher,
  };
  return { ...fixture, key, directory, config };
}

async function changeIndex(fixture, mutate) {
  const path = join(fixture.directory, "index.trace.enc"),
    index = JSON.parse(unprotect(await readFile(path), fixture.key).bytes);
  mutate(index);
  await writeFile(path, protect(Buffer.from(JSON.stringify(index)), fixture.key));
}

test("15 MB synthetic original is downloaded as encrypted 8 MiB chunks with every file cursor and verified offline", async (t) => {
  const f = await setup(t, { blobSize: 15_000_000 });
  const result = await downloadBackup({ ...f.config, driveKey });
  assert.deepEqual(result, {
    format,
    files: 4,
    parts: 3,
    originals: 1,
    rows: 2,
    hashesVerified: true,
    ciphertextVerified: true,
    plaintextVerified: true,
    chainVerified: true,
    restoreVerified: false,
  });
  assert.equal(f.calls.filter((c) => c.action === "list").length, 4);
  assert.equal(f.calls.filter((c) => c.action === "list" && c.area !== undefined).length, 1);
  assert.equal(f.calls.filter((c) => c.action === "file").length, 4);
  const index = JSON.parse(
    unprotect(await readFile(join(f.directory, "index.trace.enc")), f.key).bytes,
  );
  assert.equal(index.storageId, storageId);
  assert.ok(index.files.every((file) => !("cursor" in file)));
  assert.equal(JSON.stringify(index).includes("synthetic-export-token"), false);
  for (const filename of await readdir(f.directory)) {
    const bytes = await readFile(join(f.directory, filename));
    assert.equal(bytes.includes(Buffer.from("%PDF-synthetic-only")), false);
    assert.equal((await stat(join(f.directory, filename))).mode & 0o777, 0o600);
  }
  assert.equal((await verifyLocal(f.directory, f.key, { driveKey })).plaintextVerified, true);
});

test("without the separate Drive encryption key only ciphertext completeness is reported", async (t) => {
  const f = await setup(t),
    result = await downloadBackup(f.config);
  assert.equal(result.hashesVerified, true);
  assert.equal(result.ciphertextVerified, true);
  assert.equal(result.plaintextVerified, false);
  assert.equal(result.chainVerified, false);
  assert.equal(result.restoreVerified, false);
  assert.equal(result.originals, null);
  assert.equal((await verifyLocal(f.directory, f.key, { driveKey })).chainVerified, true);
});

test("local encrypted verification preserves map interpretations and prior board revisions", async (t) => {
  const f = await setup(t, {
    changeFrame(frame) {
      if (frame.kind === "records")
        frame.records.push(
          {
            key: "review-map/synthetic_student",
            revision: 2,
            value: { layers: [{ note: "SYNTHETIC_MAP_INTERPRETATION" }], comments: [] },
          },
          {
            key: "review-map-history/synthetic_student/1",
            revision: 1,
            value: { layers: [], comments: [] },
          },
        );
      if (frame.kind === "manifest") frame.totalRows += 2;
    },
  });
  const result = await downloadBackup({ ...f.config, driveKey });
  assert.equal(result.rows, 4);
  assert.equal(result.plaintextVerified, true);
  assert.equal((await verifyLocal(f.directory, f.key, { driveKey })).rows, 4);
  for (const filename of await readdir(f.directory))
    assert.equal(
      (await readFile(join(f.directory, filename))).includes(
        Buffer.from("SYNTHETIC_MAP_INTERPRETATION"),
      ),
      false,
    );
});

for (const state of ["published", "withdrawn"]) {
  test(`local encrypted verification accepts ${state} student grade snapshot`, async (t) => {
    const f = await setup(t, {
      changeFrame(frame) {
        if (frame.kind === "records")
          frame.records.push({
            key: "student-grade-publication/synthetic_student",
            revision: state === "published" ? 1 : 2,
            value: {
              format: "TRACE-student-grade-publication-v1",
              state,
              sourceDataRevision: 7,
              fingerprint: "SYNTHETIC_GRADE_SOURCE_FINGERPRINT",
              publishedAt: "2026-01-01T00:00:00.000Z",
              publishedBy: "synthetic_admin",
              rows: [
                {
                  grade: 1,
                  semester: 1,
                  subject: "SYNTHETIC_GRADE_SNAPSHOT_SUBJECT",
                  subjectGroup: "수학",
                  credits: 0.5,
                  creditUnit: "credit",
                  scale: "rank5",
                  rank: null,
                  achievement: "A",
                  rawScore: 0,
                  major: true,
                  recommended: false,
                  core: false,
                },
              ],
            },
          });
        if (frame.kind === "manifest") frame.totalRows++;
      },
    });
    const result = await downloadBackup({ ...f.config, driveKey });
    assert.equal(result.rows, 3);
    assert.equal(result.plaintextVerified, true);
    assert.equal(result.chainVerified, true);
    assert.equal(result.restoreVerified, false);
    const offline = await verifyLocal(f.directory, f.key, { driveKey });
    assert.equal(offline.rows, 3);
    assert.equal(offline.plaintextVerified, true);
    assert.equal(offline.chainVerified, true);
    for (const filename of await readdir(f.directory))
      assert.equal(
        (await readFile(join(f.directory, filename))).includes(
          Buffer.from("SYNTHETIC_GRADE_SNAPSHOT_SUBJECT"),
        ),
        false,
      );
  });
}

for (const key of [
  "student-grade-publication-other/synthetic_student",
  "receipt/student-grade/synthetic_admin/synthetic_request",
]) {
  test(`local encrypted verification rejects grade metadata outside publication namespace: ${key}`, async (t) => {
    const f = await setup(t, {
      changeFrame(frame) {
        if (frame.kind === "records") frame.records.push({ key, revision: 1, value: {} });
        if (frame.kind === "manifest") frame.totalRows++;
      },
    });
    await assert.rejects(() => downloadBackup({ ...f.config, driveKey }));
  });
}

test("local encrypted verification rejects unrelated map key names", async (t) => {
  const f = await setup(t, {
    changeFrame(frame) {
      if (frame.kind === "records")
        frame.records.push({ key: "review-map-other/synthetic_student", revision: 1, value: {} });
      if (frame.kind === "manifest") frame.totalRows++;
    },
  });
  await assert.rejects(() => downloadBackup({ ...f.config, driveKey }));
});

test("local encrypted verification includes the exact pilot feedback record", async (t) => {
  const f = await setup(t, {
    changeFrame(frame) {
      if (frame.kind === "records")
        frame.records.push({
          key: "pilot-feedback",
          revision: 1,
          value: { items: [{ message: "SYNTHETIC_PILOT_OBSERVATION" }] },
        });
      if (frame.kind === "manifest") frame.totalRows++;
    },
  });
  const result = await downloadBackup({ ...f.config, driveKey });
  assert.equal(result.rows, 3);
  assert.equal(result.plaintextVerified, true);
  assert.equal(result.chainVerified, true);
  assert.equal((await verifyLocal(f.directory, f.key, { driveKey })).rows, 3);
  for (const filename of await readdir(f.directory))
    assert.equal(
      (await readFile(join(f.directory, filename))).includes(
        Buffer.from("SYNTHETIC_PILOT_OBSERVATION"),
      ),
      false,
    );
});

test("local encrypted verification does not permit a pilot feedback namespace", async (t) => {
  const f = await setup(t, {
    changeFrame(frame) {
      if (frame.kind === "records")
        frame.records.push({ key: "pilot-feedback/unrelated", revision: 1, value: {} });
      if (frame.kind === "manifest") frame.totalRows++;
    },
  });
  await assert.rejects(() => downloadBackup({ ...f.config, driveKey }));
});

test("an interrupted download resumes verified cached ciphertext instead of repeating completed files", async (t) => {
  const f = await setup(t);
  let failed = false,
    fileCalls = 0;
  const fetcher = async (url, init) => {
    const input = JSON.parse(init.body);
    if (input.action === "file" && ++fileCalls === 2 && !failed) {
      failed = true;
      throw Error("synthetic network interruption");
    }
    return f.fetcher(url, init);
  };
  await assert.rejects(() => downloadBackup({ ...f.config, fetcher }));
  const completed = f.calls.filter((c) => c.action === "file")[0].fileId;
  assert.equal((await downloadBackup({ ...f.config, fetcher, driveKey })).plaintextVerified, true);
  assert.equal(f.calls.filter((c) => c.action === "file" && c.fileId === completed).length, 1);
});

for (const [name, mutate] of [
  [
    "missing first part",
    (index) => {
      index.files = index.files.filter((file) => file.descriptor.index !== 0);
    },
  ],
  [
    "missing middle part",
    (index) => {
      index.files = index.files.filter((file) => file.descriptor.index !== 1);
    },
  ],
  [
    "missing manifest",
    (index) => {
      index.files = index.files.filter((file) => file.descriptor.kind !== "manifest");
    },
  ],
  [
    "duplicate descriptor",
    (index) => {
      index.files.push(index.files[0]);
    },
  ],
  [
    "foreign job descriptor",
    (index) => {
      index.files[0].descriptor.jobId = "foreign_job_0001";
    },
  ],
  [
    "wrong physical ID",
    (index) => {
      index.files[0].descriptor.id = "foreign_file_0001";
    },
  ],
  [
    "extra descriptor property",
    (index) => {
      index.files[0].descriptor.url = "https://secret.example.test";
    },
  ],
  [
    "wrong area",
    (index) => {
      index.files[0].area = "originals";
    },
  ],
  [
    "directory traversal",
    (index) => {
      index.files[0].id = "../../private_file";
    },
  ],
  [
    "descriptor ciphertext hash",
    (index) => {
      index.files[0].descriptor.sha256 = "a".repeat(43);
    },
  ],
  [
    "descriptor size",
    (index) => {
      index.files[0].descriptor.bytes++;
    },
  ],
  [
    "oversized descriptor",
    (index) => {
      index.files[0].descriptor.bytes = 21 * 1024 * 1024;
    },
  ],
])
  test(`local v2 rejects ${name} before reporting verification`, async (t) => {
    const f = await setup(t);
    await downloadBackup(f.config);
    await changeIndex(f, mutate);
    await assert.rejects(() => verifyLocal(f.directory, f.key, { driveKey }));
  });

for (const [name, changeFrame] of [
  [
    "disconnected authenticated previous link",
    (frame) => {
      if (frame.index === 1) frame.previous = null;
    },
  ],
  [
    "previous descriptor hash mismatch",
    (frame) => {
      if (frame.index === 1) frame.previous = { ...frame.previous, sha256: "b".repeat(43) };
    },
  ],
  [
    "incorrect manifest row count",
    (frame) => {
      if (frame.kind === "manifest") frame.totalRows++;
    },
  ],
  [
    "incorrect manifest part count",
    (frame) => {
      if (frame.kind === "manifest") frame.totalParts++;
    },
  ],
  [
    "incorrect manifest original count",
    (frame) => {
      if (frame.kind === "manifest") frame.totalFiles++;
    },
  ],
  [
    "directory digest mismatch",
    (frame) => {
      if (frame.kind === "manifest") frame.directoryDigest = "c".repeat(43);
    },
  ],
  [
    "missing original reference",
    (frame) => {
      if (frame.kind === "records") frame.records[1].value.files[0].blobId = "missing_file_0001";
    },
  ],
  [
    "wrong original digest",
    (frame) => {
      if (frame.kind === "blob") frame.blob.sha256 = "d".repeat(43);
    },
  ],
  [
    "incomplete original chunk metadata",
    (frame) => {
      if (frame.kind === "blob") frame.blob.count++;
    },
  ],
  [
    "duplicate record key",
    (frame) => {
      if (frame.kind === "records") frame.records.push(frame.records[0]);
    },
  ],
  [
    "unexpected secret-bearing metadata table",
    (frame) => {
      if (frame.kind === "records") frame.records[1].key = "account/synthetic_student";
    },
  ],
])
  test(`plaintext verification rejects ${name} even when all ciphertext hashes are valid`, async (t) => {
    const f = await setup(t, { changeFrame });
    assert.equal((await downloadBackup(f.config)).plaintextVerified, false);
    await assert.rejects(() => verifyLocal(f.directory, f.key, { driveKey }));
  });

test("wrong local key, Drive key or selected storage identity cannot verify the backup", async (t) => {
  const f = await setup(t);
  await downloadBackup(f.config);
  await assert.rejects(() => verifyLocal(f.directory, randomBytes(32), { driveKey }));
  await assert.rejects(() =>
    verifyLocal(f.directory, f.key, { driveKey: "incorrect-synthetic-key-".repeat(3) }),
  );
  await assert.rejects(() =>
    verifyLocal(f.directory, f.key, { driveKey, storageId: "foreign_storage_id_0001" }),
  );
});

test("tampered cached bytes are rejected rather than reused on resume", async (t) => {
  const f = await setup(t);
  await downloadBackup(f.config);
  const first = f.parts[0],
    path = join(f.directory, first.descriptor.id + ".trace.enc");
  const bytes = Buffer.from(first.bytes);
  bytes[24] ^= 1;
  await writeFile(path, protect(bytes, f.key, { jobId, id: first.descriptor.id }));
  await assert.rejects(() => downloadBackup(f.config));
});

test("local envelope from another backup job is rejected", async (t) => {
  const f = await setup(t);
  await downloadBackup(f.config);
  const first = f.parts[0],
    path = join(f.directory, first.descriptor.id + ".trace.enc");
  await writeFile(
    path,
    protect(first.bytes, f.key, { jobId: "another_job_0001", id: first.descriptor.id }),
  );
  await assert.rejects(() => verifyLocal(f.directory, f.key));
});

for (const [name, alter] of [
  [
    "unsigned or missing per-file cursor",
    (page) => {
      delete page.files[0].cursor;
    },
  ],
  [
    "foreign storage identity",
    (page) => {
      page.storageId = "foreign_storage_id_0001";
    },
  ],
  [
    "missing list link",
    (page) => {
      page.nextCursor = null;
    },
  ],
  [
    "duplicate list cursor",
    (page) => {
      page.nextCursor = "synthetic-cursor-1";
    },
  ],
  [
    "unknown export format",
    (page) => {
      page.format = "future-unknown";
    },
  ],
  [
    "empty v2 chain page",
    (page) => {
      page.files = [];
    },
  ],
])
  test(`export rejects ${name} without downloading inconsistent objects`, async (t) => {
    const f = await setup(t);
    const fetcher = async (_url, init) => {
      const input = JSON.parse(init.body),
        page = f.reply(input);
      if (input.action === "list") alter(page);
      return Response.json(page);
    };
    await assert.rejects(() => downloadBackup({ ...f.config, storageId, fetcher }));
  });

test("non-JSON and oversized responses fail without disclosing response secrets", async (t) => {
  const f = await setup(t);
  for (const response of [
    new Response("synthetic-private-token-not-json"),
    new Response("small", { headers: { "content-length": String(5 * 1024 * 1024) } }),
  ]) {
    await assert.rejects(
      () => downloadBackup({ ...f.config, fetcher: async () => response }),
      (error) => !String(error).includes("synthetic-private-token"),
    );
  }
});

test("a corrupted file response cannot create a verified local index", async (t) => {
  const f = await setup(t),
    other = await setup(t);
  const fetcher = async (_url, init) => {
    const input = JSON.parse(init.body),
      value = f.reply(input);
    if (input.action === "file") value.sha256 = "e".repeat(43);
    return Response.json(value);
  };
  await assert.rejects(() => downloadBackup({ ...other.config, fetcher }));
  assert.equal((await readdir(other.directory)).includes("index.trace.enc"), false);
});

test("a completed backup directory cannot be reused for a different job or key", async (t) => {
  const f = await setup(t);
  await downloadBackup(f.config);
  const before = await readFile(join(f.directory, "index.trace.enc")),
    calls = f.calls.length;
  await assert.rejects(() => downloadBackup({ ...f.config, jobId: "different_job_0001" }));
  await assert.rejects(() => downloadBackup({ ...f.config, key: randomBytes(32) }));
  assert.deepEqual(await readFile(join(f.directory, "index.trace.enc")), before);
  assert.equal(f.calls.length, calls);
});

test("offline CLI --drive-key-file enables plaintext verification without printing keys or identifiers", async (t) => {
  const f = await setup(t);
  await downloadBackup(f.config);
  const keyFile = join(f.directory, "local.key"),
    driveKeyFile = join(f.directory, "drive.key");
  await writeFile(keyFile, f.key.toString("base64url") + "\n", { mode: 0o600 });
  await writeFile(driveKeyFile, driveKey + "\n", { mode: 0o600 });
  const script = fileURLToPath(new URL("../scripts/school-local-backup.mjs", import.meta.url));
  const args = [script, "--verify", "--output", f.directory, "--key-file", keyFile];
  const without = await promisify(execFile)(process.execPath, args);
  assert.equal(JSON.parse(without.stdout).plaintextVerified, false);
  const withKey = await promisify(execFile)(process.execPath, [
    ...args,
    "--drive-key-file",
    driveKeyFile,
  ]);
  assert.equal(JSON.parse(withKey.stdout).plaintextVerified, true);
  assert.equal(JSON.parse(withKey.stdout).restoreVerified, false);
  for (const secret of [driveKey, f.key.toString("base64url"), jobId, storageId])
    assert.equal(withKey.stdout.includes(secret), false);
  await writeFile(driveKeyFile, "wrong-synthetic-secret-".repeat(3));
  await assert.rejects(
    () => promisify(execFile)(process.execPath, [...args, "--drive-key-file", driveKeyFile]),
    (error) => {
      assert.equal(error.stdout, "");
      assert.match(error.stderr, /No keys or school data were logged/);
      assert.equal(error.stderr.includes(driveKey), false);
      return true;
    },
  );
});

test("real D1Backup export signed cursors are accepted by the local v2 downloader", async (t) => {
  const { store } = d1Fixture(t),
    f = await setup(t),
    files = new Map();
  const admin = { id: "synthetic_admin", active: true, role: "admin", credentialVersion: 1 };
  const directory = {
    schoolId: "synthetic",
    members: [],
    students: [],
    groups: [],
    maintenance: true,
  };
  await store.commit({
    id: "synthetic_initial_commit",
    changes: [
      { key: "directory", revision: 0, value: directory },
      { key: "account/" + admin.id, revision: 0, value: admin },
    ],
  });
  const drive = {
    async findByLogicalId(logicalId) {
      return [...files.values()].find((file) => file.logicalId === logicalId) ?? null;
    },
    async uploadImmutable(logicalId, bytes) {
      const file = {
        id: "synthetic_real_" + files.size,
        bytes: bytes.length,
        sha256: digest(bytes),
        logicalId,
        data: Buffer.from(bytes),
      };
      files.set(file.id, file);
      return { id: file.id, bytes: file.bytes, sha256: file.sha256 };
    },
    async readFile(id, options) {
      const file = files.get(id);
      assert.ok(file);
      assert.equal(options.scope, "backups");
      if (options.sha256) assert.equal(options.sha256, file.sha256);
      return { bytes: file.data, sha256: file.sha256 };
    },
  };
  const backup = new D1Backup(store, () => drive, {
    storageId,
    authSecret: "synthetic-auth-secret-is-separate-".repeat(2),
    backupSecret: driveKey,
  });
  const rpc = (operation, input) =>
    backup.rpc(operation, { actorId: admin.id, version: 1, id: jobId, ...input });
  await rpc("trace.backup", { action: "start" });
  let state;
  for (let i = 0; i < 100; i++) {
    state = await rpc("trace.backup", { action: "step" });
    if (state.status === "complete") break;
  }
  assert.equal(state.status, "complete");
  const fetcher = async (_url, init) =>
    Response.json(await rpc("trace.export", JSON.parse(init.body)));
  const result = await downloadBackup({ ...f.config, fetcher, driveKey });
  assert.equal(result.plaintextVerified, true);
  assert.equal(result.originals, 0);
  assert.equal(result.rows, 1);
});
