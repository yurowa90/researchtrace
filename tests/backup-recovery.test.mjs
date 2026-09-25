import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { makeSchoolBackup } from "../lib/school-backup.ts";
import { emptySchoolState, insertRow, tableNames } from "../lib/school-tables.ts";
import { readVerifiedSchoolBackup } from "../lib/verify-school-backup.ts";
import { streamZip } from "../lib/zip-stream.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
function workspace(t) {
  const path = mkdtempSync(join(tmpdir(), "trace-recovery-test-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
function run(archive, output) {
  // Exercise the real offline entry point, without tests/register.mjs mocks.
  return spawnSync(
    process.execPath,
    ["--import", "./scripts/register-local.mjs", "./scripts/rehearse-backup.mjs", archive, output],
    { cwd: root, encoding: "utf8", timeout: 15000 },
  );
}
async function fixture(change = () => {}) {
  const state = emptySchoolState();
  insertRow(state, "users", {
    id: 11,
    authUserId: "admin",
    email: "admin@example.test",
    displayName: "가상 관리자",
    role: "admin",
    status: "approved",
  });
  insertRow(state, "users", {
    id: 23,
    authUserId: "pupil",
    email: "pupil@example.test",
    displayName: "가상 학생",
    role: "student",
    status: "approved",
  });
  insertRow(state, "classes", {
    id: 31,
    teacherId: 11,
    name: "가상 학급",
    grade: 2,
    schoolYear: 2026,
    inviteCode: "TEST",
  });
  insertRow(state, "students", {
    id: 47,
    classId: 31,
    userId: 23,
    studentNumber: "00017",
    name: "가상 학생",
    isExample: false,
  });
  insertRow(state, "guidanceEntries", {
    id: 65,
    entityKey: "test-guidance",
    revision: 1,
    kind: "question",
    studentId: 47,
    includeInWork: true,
    payloadJson: JSON.stringify({ title: "가상 질문", text: "긴 기록".repeat(1000) }),
    createdBy: 23,
    actorName: "가상 학생",
    actorRole: "student",
  });
  insertRow(state, "schoolOperations", {
    id: 77,
    operationKey: "test-operation",
    batchId: "test-batch",
    kind: "transfer",
    targetType: "student",
    targetId: 47,
    beforeJson: "{}",
    afterJson: "{}",
    actorId: 11,
    actorName: "가상 관리자",
    reason: "가상 변경 이력",
  });
  const original = new TextEncoder().encode("%PDF-가상 복구 원본\n");
  insertRow(state, "studentRecords", {
    id: 59,
    studentId: 47,
    ownerUserId: 11,
    recordGrade: 2,
    schoolYear: 2026,
    originalName: "../../escape.pdf",
    objectKey: "../../must-not-be-a-path",
    sizeBytes: original.length,
    contentType: "application/pdf",
  });
  change(state);
  const snapshot = {
    capturedAt: "2026-09-19T00:00:00.000Z",
    storage: "google",
    revision: 9,
    tables: state.tables,
  };
  const backup = await makeSchoolBackup(snapshot, async () => ({
    size: original.length,
    body: new Blob([original]).stream(),
  }));
  return {
    bytes: new Uint8Array(await new Response(backup.stream).arrayBuffer()),
    original,
    state,
  };
}
async function rewriteData(bytes, change) {
  const { entries, data, manifest } = await readVerifiedSchoolBackup(bytes);
  change(data);
  const dataBytes = new TextEncoder().encode(JSON.stringify(data));
  manifest.dataFile.sizeBytes = dataBytes.length;
  manifest.dataFile.sha256 = createHash("sha256").update(dataBytes).digest("hex");
  entries.set("school-data.json", dataBytes);
  entries.set("manifest.json", new TextEncoder().encode(JSON.stringify(manifest)));
  return new Uint8Array(
    await new Response(
      streamZip(
        [...entries].map(([name, content]) => ({
          name,
          size: content.length,
          open: async () => new Blob([content]).stream(),
        })),
      ),
    ).arrayBuffer(),
  );
}

test("offline rehearsal preserves IDs, booleans, originals and history in a private fresh SQLite database", async (t) => {
  const directory = workspace(t),
    archive = join(directory, "backup.zip"),
    output = join(directory, "recovered");
  const { bytes, original } = await fixture();
  writeFileSync(archive, bytes);
  const result = run(archive, output);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    status: "verified",
    tables: tableNames.length,
    rows: 7,
    originals: 1,
    warnings: 0,
    productionModified: false,
  });
  assert.equal(readFileSync(archive).equals(Buffer.from(bytes)), true);
  const report = JSON.parse(readFileSync(join(output, "recovery-report.json")));
  assert.equal(report.integrity, "ok");
  assert.equal(report.readback, "ok");
  assert.equal(report.foreignKeys, "ok");
  assert.equal(
    report.migrations.length,
    readdirSync(join(root, "drizzle")).filter((name) => name.endsWith(".sql")).length,
  );
  assert.match(report.tablesSha256, /^[a-f0-9]{64}$/);
  const database = new DatabaseSync(join(output, "school.sqlite"), { readOnly: true });
  try {
    assert.deepEqual(
      { ...database.prepare("SELECT id,user_id,student_number,is_example FROM students").get() },
      { id: 47, user_id: 23, student_number: "00017", is_example: 0 },
    );
    assert.equal(
      database.prepare("SELECT include_in_work FROM guidance_entries").get().include_in_work,
      1,
    );
    assert.equal(database.prepare("SELECT id FROM school_operations").get().id, 77);
    assert.equal(
      database.prepare("SELECT seq FROM sqlite_sequence WHERE name='students'").get().seq,
      47,
    );
    assert.equal(database.prepare("SELECT count(*) AS n FROM storage_connection").get().n, 0);
    assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    database.close();
  }
  const index = JSON.parse(readFileSync(join(output, "originals-index.json")));
  assert.equal(index[0].objectKey, "../../must-not-be-a-path");
  assert.equal(index[0].path, "originals/original-00001.pdf");
  assert.deepEqual(readFileSync(join(output, index[0].path)), Buffer.from(original));
  for (const path of [
    output,
    join(output, "school.sqlite"),
    join(output, index[0].path),
    join(output, "recovery-report.json"),
  ])
    assert.equal(statSync(path).mode & 0o077, 0);
  assert.equal(existsSync(join(directory, "escape.pdf")), false);
});

test("corrupt archive and a rehashed but incompatible schema fail before creating output", async (t) => {
  const directory = workspace(t),
    { bytes } = await fixture();
  const corrupt = bytes.slice();
  corrupt[Buffer.from(corrupt).indexOf("%PDF-") + 1] ^= 1;
  const cases = [
    [corrupt, /archive:/],
    [
      await rewriteData(bytes, (data) => {
        data.columns.users = ["id"];
      }),
      /schema:/,
    ],
    [
      await rewriteData(bytes, (data) => {
        data.tables.users[0].unexpectedSecret = "must-not-be-imported";
      }),
      /schema:/,
    ],
    [
      await rewriteData(bytes, (data) => {
        data.tables.students[0].isExample = "false";
      }),
      /schema:/,
    ],
  ];
  for (const [index, [content, message]] of cases.entries()) {
    const archive = join(directory, `bad-${index}.zip`),
      output = join(directory, `recovered-${index}`);
    writeFileSync(archive, content);
    const result = run(archive, output);
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
    assert.equal(existsSync(output), false);
    assert.equal(result.stderr.includes("must-not-be-imported"), false);
  }
});

test("foreign-key corruption fails the school audit and leaves no recoverable partial output", async (t) => {
  const directory = workspace(t),
    archive = join(directory, "orphan.zip"),
    output = join(directory, "recovered");
  const { bytes } = await fixture((state) => {
    state.tables.classes[0].teacherId = 999;
  });
  writeFileSync(archive, bytes);
  const result = run(archive, output);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /orphan_reference/);
  assert.equal(existsSync(output), false);
});

test("existing output directories and symlinks are refused without overwriting data", async (t) => {
  const directory = workspace(t),
    archive = join(directory, "backup.zip"),
    output = join(directory, "existing");
  writeFileSync(archive, (await fixture()).bytes);
  mkdirSync(output);
  writeFileSync(join(output, "keep.txt"), "unchanged");
  const link = join(directory, "linked");
  symlinkSync(output, link, "dir");
  for (const target of [output, link]) {
    const result = run(archive, target);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /destination:/);
    assert.deepEqual(readdirSync(output), ["keep.txt"]);
    assert.equal(readFileSync(join(output, "keep.txt"), "utf8"), "unchanged");
  }
});
