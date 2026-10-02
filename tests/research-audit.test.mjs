import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  createAuditPlan,
  prepareAuditFiles,
  validateManifest,
} from "../scripts/prepare-research-audit.mjs";

const seed = "0123456789abcdef0123456789abcdef";
const digest = "a".repeat(64);
const candidate = (id, decision = "included", patch = {}) => ({
  id,
  decision,
  retrieved: true,
  critical: false,
  sha256: digest,
  ...patch,
});
const manifest = (candidates = [candidate("S01")]) => ({
  schemaVersion: 1,
  runId: "synthetic-run",
  protocolId: "synthetic-protocol",
  candidates,
});
async function tempDirectory(t) {
  const path = await mkdtemp(join(tmpdir(), "trace-audit-test-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

test("selection audits included, excluded and pending strata without replacement", () => {
  const input = manifest([
    ...Array.from({ length: 11 }, (_, i) => candidate(`I${i}`)),
    ...Array.from({ length: 20 }, (_, i) => candidate(`E${i}`, "excluded")),
    candidate("P0", "pending", { retrieved: false, sha256: null }),
  ]);
  const { coordinator, selectionBlind } = createAuditPlan(input, seed);
  assert.deepEqual(
    coordinator.selectionStrata.map(({ decision, populationCount, sampledIds }) => [
      decision,
      populationCount,
      sampledIds.length,
    ]),
    [
      ["included", 11, 2],
      ["excluded", 20, 2],
      ["pending", 1, 1],
    ],
  );
  const ids = selectionBlind.candidates.map(({ id }) => id);
  assert.equal(ids.length, 5);
  assert.equal(new Set(ids).size, 5);
  assert(ids.includes("P0"));
});

test("extraction includes retrieved excluded/pending documents and all critical originals", () => {
  const input = manifest([
    candidate("S01"),
    candidate("S02", "excluded", { critical: true }),
    candidate("S03", "pending", { critical: true }),
    candidate("S04", "excluded", { critical: true, retrieved: false, sha256: null }),
  ]);
  const { coordinator, extractionBlind } = createAuditPlan(input, seed);
  const ids = extractionBlind.candidates.map(({ id }) => id);
  assert.equal(coordinator.extraction.populationCount, 3);
  assert(ids.includes("S02"));
  assert(ids.includes("S03"));
  assert(!ids.includes("S04"));
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(coordinator.missingCriticalSourceIds, ["S04"]);
  const excludedOnly = createAuditPlan(manifest([candidate("S05", "excluded")]), seed);
  assert.deepEqual(excludedOnly.extractionBlind.candidates, [{ id: "S05", sha256: digest }]);
});

test("empty retrieved inventory produces no fabricated extraction sample", () => {
  const plan = createAuditPlan(
    manifest([candidate("S01", "pending", { retrieved: false, sha256: null })]),
    seed,
  );
  assert.equal(plan.selectionBlind.candidates.length, 1);
  assert.deepEqual(plan.extractionBlind.candidates, []);
  assert.equal(plan.coordinator.extraction.populationCount, 0);
});

test("manifest order, key order and hexadecimal case do not change a seeded plan", () => {
  const input = manifest(Array.from({ length: 31 }, (_, i) => candidate(`S${i}`)));
  const reversed = {
    candidates: [...input.candidates].reverse().map((item) => ({
      sha256: item.sha256.toUpperCase(),
      critical: item.critical,
      retrieved: item.retrieved,
      decision: item.decision,
      id: item.id,
    })),
    protocolId: input.protocolId,
    runId: input.runId,
    schemaVersion: 1,
  };
  const plan = createAuditPlan(input, seed);
  assert.deepEqual(createAuditPlan(reversed, seed.toUpperCase()), plan);
  assert.match(plan.coordinator.manifestSha256, /^[a-f0-9]{64}$/);
  const changed = structuredClone(input);
  changed.candidates[0].decision = "excluded";
  assert.notEqual(
    createAuditPlan(changed, seed).coordinator.manifestSha256,
    plan.coordinator.manifestSha256,
  );
});

test("blind packets disclose only opaque identities and required source metadata", () => {
  const plan = createAuditPlan(
    manifest([
      candidate("S01", "included", { critical: true }),
      candidate("S02", "excluded"),
      candidate("S03", "pending", { retrieved: false, sha256: null }),
    ]),
    seed,
  );
  for (const packet of [plan.selectionBlind, plan.extractionBlind]) {
    assert.deepEqual(Object.keys(packet).sort(), [
      "auditPerformed",
      "candidates",
      "protocolId",
      "runId",
      "schemaVersion",
      "sourceHashesVerified",
      "status",
    ]);
    assert.equal(packet.auditPerformed, false);
    assert.equal(packet.sourceHashesVerified, false);
    assert.equal(packet.status, "plan_only");
    for (const key of [
      "decision",
      "critical",
      "claim",
      "seed",
      "manifestSha256",
      "selectionStrata",
      "randomSampleIds",
    ])
      assert.equal(JSON.stringify(packet).includes(`"${key}"`), false);
  }
  for (const item of plan.selectionBlind.candidates)
    assert.deepEqual(Object.keys(item).sort(), ["id", "retrieved", "sha256"]);
  for (const item of plan.extractionBlind.candidates)
    assert.deepEqual(Object.keys(item).sort(), ["id", "sha256"]);
});

test("strict schema rejects duplicate IDs, unknown fields and invalid metadata without echoing input", () => {
  const privateValue = "synthetic-do-not-echo";
  const cases = [
    null,
    [],
    manifest([]),
    { ...manifest(), schemaVersion: 2 },
    { ...manifest(), runId: "../source" },
    { ...manifest(), protocolId: "x".repeat(65) },
    { ...manifest(), [privateValue]: privateValue },
    manifest([candidate("S01"), candidate("S01")]),
    manifest([candidate("S01", "unknown")]),
    manifest([candidate("S01", "included", { claim: privateValue })]),
    manifest([candidate("S01", "included", { sha256: null })]),
    manifest([candidate("S01", "included", { sha256: 123 })]),
    manifest([candidate("S01", "included", { sha256: "a".repeat(63) })]),
    manifest([candidate("S01", "included", { retrieved: "true" })]),
    manifest([candidate("S01", "included", { critical: 1 })]),
    manifest([candidate("/tmp/source")]),
    manifest([{ id: "S01", decision: "included", retrieved: true, critical: false }]),
  ];
  for (const input of cases) {
    assert.throws(
      () => validateManifest(input),
      (error) => {
        assert.equal(error.message.includes(privateValue), false);
        return true;
      },
    );
  }
  for (const invalidSeed of [null, 123, "", "z".repeat(32), "a".repeat(31), "a".repeat(33)])
    assert.throws(() => createAuditPlan(manifest(), invalidSeed), /seed must contain exactly/);
});

test("omitted seed is generated and persisted for replay", () => {
  const input = manifest();
  const plan = createAuditPlan(input);
  assert.match(plan.coordinator.seed, /^[a-f0-9]{32}$/);
  assert.deepEqual(createAuditPlan(input, plan.coordinator.seed), plan);
});

test("file output uses private permissions and rejects overwrite without altering any file", async (t) => {
  const root = await tempDirectory(t);
  const inputPath = join(root, "manifest.json");
  const output = join(root, "plan");
  const serialized = JSON.stringify(manifest());
  await writeFile(inputPath, serialized);
  const plan = await prepareAuditFiles(inputPath, output, seed);
  assert.equal((await stat(output)).mode & 0o777, 0o700);
  assert.deepEqual((await readdir(output)).sort(), [
    "coordinator.json",
    "extraction-blind.json",
    "selection-blind.json",
  ]);
  const before = new Map();
  for (const [file, expected] of [
    ["coordinator.json", plan.coordinator],
    ["selection-blind.json", plan.selectionBlind],
    ["extraction-blind.json", plan.extractionBlind],
  ]) {
    assert.equal((await stat(join(output, file))).mode & 0o777, 0o600);
    before.set(file, await readFile(join(output, file), "utf8"));
    assert.deepEqual(JSON.parse(before.get(file)), expected);
  }
  await assert.rejects(prepareAuditFiles(inputPath, output, "f".repeat(32)), /must be new/);
  for (const [file, contents] of before)
    assert.equal(await readFile(join(output, file), "utf8"), contents);
  assert.equal(await readFile(inputPath, "utf8"), serialized);
});

test("invalid input is rejected before creating any output directory", async (t) => {
  const root = await tempDirectory(t);
  const inputPath = join(root, "manifest.json");
  const output = join(root, "plan");
  await writeFile(inputPath, JSON.stringify({ ...manifest(), claim: "synthetic-do-not-echo" }));
  await assert.rejects(prepareAuditFiles(inputPath, output, seed), /documented schema/);
  await assert.rejects(stat(output), { code: "ENOENT" });
  await writeFile(inputPath, "{synthetic-do-not-echo}");
  await assert.rejects(prepareAuditFiles(inputPath, output, seed), /valid JSON manifest/);
  await assert.rejects(stat(output), { code: "ENOENT" });
});

test("CLI reports plan-only status and sanitized failures", async (t) => {
  const root = await tempDirectory(t);
  const inputPath = join(root, "manifest.json");
  await writeFile(inputPath, JSON.stringify(manifest()));
  const script = fileURLToPath(new URL("../scripts/prepare-research-audit.mjs", import.meta.url));
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  const success = run([inputPath, join(root, "plan"), seed]);
  assert.equal(success.status, 0);
  assert.match(success.stdout, /Audit not performed; source hashes not verified/);
  const noArgs = run([]);
  assert.equal(noArgs.status, 1);
  assert.match(noArgs.stderr, /^Usage:/);
  const absent = run([join(root, "synthetic-do-not-echo"), join(root, "absent-plan")]);
  assert.equal(absent.status, 1);
  assert.equal(absent.stderr.includes("synthetic-do-not-echo"), false);
  assert.equal(absent.stderr.includes(root), false);
});
