import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
function attendanceFixture() {
  const cell = (text = "", rowSpan = 1, colSpan = 1) => ({ text, rowSpan, colSpan });
  const top = Array.from({ length: 15 }, () => cell());
  top[0] = cell("학년", 2);
  top[1] = cell("수업일수", 2);
  top[14] = cell("특기사항", 2);
  ["결석일수", "지각", "조퇴", "결과"].forEach((s, i) => (top[2 + 3 * i] = cell(s, 1, 3)));
  const sub = Array.from({ length: 15 }, (_, i) =>
    cell(i >= 2 && i < 14 ? ["질병", "미인정", "기타"][(i - 2) % 3] : ""),
  );
  const body = ["1", "190", ...Array(12).fill("0"), "SYNTHETIC_NOTE"].map((s) => cell(s));
  return {
    success: true,
    fileType: "pdf",
    pageCount: 1,
    pages: [{ pageNumber: 1 }],
    blocks: [
      { type: "table", pageNumber: 1, table: { rows: 3, cols: 15, cells: [top, sub, body] } },
    ],
  };
}

test("offline audit capture binds exact synthetic IR/context/output bytes and refuses stale output", () => {
  const dir = mkdtempSync(join(tmpdir(), "trace-attendance-audit-synthetic-"));
  const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
  try {
    const input = join(dir, "input");
    const output = join(dir, "output");
    mkdirSync(input);
    const ir = JSON.stringify(attendanceFixture());
    writeFileSync(join(input, "S001.json"), ir);
    const args = [
      "--import",
      "./scripts/register-local.mjs",
      "scripts/p8_capture_attendance_audit.mjs",
      "--ir-dir",
      input,
      "--out-dir",
      output,
      "--count",
      "1",
    ];
    const result = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 10000 });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { captured: 1, inputMutation: false });
    const manifest = JSON.parse(readFileSync(join(output, "capture-manifest-private.json")));
    const analysis = readFileSync(join(output, "S001.json"));
    const record = manifest.documents[0];
    assert.equal(record.irSha256, hash(ir));
    const context = readFileSync(join(output, "S001.context.json"));
    assert.equal(record.contextSha256, hash(context));
    assert.deepEqual(JSON.parse(context), { tableKinds: { "p1-b0": "attendance" } });
    assert.equal(JSON.parse(analysis).attendanceTables[0].rows.length, 1);
    assert.equal(record.analysisSha256, hash(analysis));
    assert.equal(record.parentDataDigest, JSON.parse(analysis).parentDataDigest);
    assert.equal(record.contextDigest, JSON.parse(analysis).contextDigest);
    assert.equal(manifest.kind, "trace.private-attendance-audit-capture.v1");
    assert.equal(readFileSync(join(input, "S001.json"), "utf8"), ir);
    assert.equal(statSync(join(output, "S001.json")).mode & 0o777, 0o600);
    assert.equal(statSync(output).mode & 0o777, 0o700);
    const repeated = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 10000 });
    assert.notEqual(repeated.status, 0);
    assert.match(repeated.stderr, /EEXIST/u);
    assert.equal(hash(readFileSync(join(output, "S001.json"))), hash(analysis));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
