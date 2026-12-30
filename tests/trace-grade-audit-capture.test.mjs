import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { semanticRawFixture } from "./fixtures/record-extract/local-semantic-corpus.mjs";

test("offline audit capture binds exact synthetic IR/context/output bytes and refuses stale output", () => {
  const dir = mkdtempSync(join(tmpdir(), "trace-grade-audit-synthetic-"));
  const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
  try {
    const input = join(dir, "input");
    const output = join(dir, "output");
    mkdirSync(input);
    const ir = JSON.stringify(semanticRawFixture());
    const context = JSON.stringify({
      context: {
        courseContext: { curriculum: 2022, tableKinds: { "p1-b2": "main", "p1-b3": "liberal" } },
      },
    });
    writeFileSync(join(input, "S001.json"), ir);
    writeFileSync(join(input, "S001.joint-context-private.json"), context);
    const args = [
      "--import",
      "./scripts/register-local.mjs",
      "scripts/p8_capture_grade_audit.mjs",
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
    assert.equal(record.contextSha256, hash(context));
    assert.equal(record.analysisSha256, hash(analysis));
    assert.equal(record.parentDataDigest, JSON.parse(analysis).parentDataDigest);
    assert.equal(record.contextDigest, JSON.parse(analysis).contextDigest);
    assert.equal(manifest.curriculumConfirmed, false);
    assert.equal(readFileSync(join(input, "S001.json"), "utf8"), ir);
    assert.equal(readFileSync(join(input, "S001.joint-context-private.json"), "utf8"), context);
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
