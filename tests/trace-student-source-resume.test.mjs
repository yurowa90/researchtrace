import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sourceFixture, fixedClock } from "./trace-student-source-fixture.mjs";

const capabilities = (x) => x.admin({ action: "capabilities" });
const start = (x) => x.admin({ action: "scan-start", id: randomUUID(), year: 2026 });
async function change(x, key, mutate) {
  const row = await x.h.store.get(key);
  await x.h.store.commit({
    id: randomUUID(),
    changes: [{ key, revision: row.revision, value: mutate(row.value) }],
  });
}

test("capabilities recover a running scan after client state loss without exposing source details", async () => {
  const x = await sourceFixture({ files: 25 });
  fixedClock(x);
  const started = start(x),
    before = x.snapshot(),
    recovered = capabilities(x);
  assert.deepEqual(recovered, {
    available: true,
    version: 2,
    activeScan: { ...started, canResume: true },
  });
  assert.deepEqual(Object.keys(recovered.activeScan).sort(), [
    "canResume",
    "done",
    "id",
    "stage",
    "status",
    "year",
  ]);
  for (const secret of [
    x.source.id,
    x.grade.id,
    x.klass.id,
    x.source.name,
    "rootId",
    "configHash",
    "queue",
    "pathIds",
  ])
    assert.equal(JSON.stringify(recovered).includes(secret), false);
  let job = recovered.activeScan;
  for (let i = 0; i < 30 && job.status === "running"; i++)
    job = x.admin({ action: "scan-step", id: recovered.activeScan.id });
  assert.equal(job.status, "complete");
  assert.equal(job.done, 25);
  assert.equal(capabilities(x).activeScan, undefined);
  assert.deepEqual(x.snapshot(), before);
});

test("capabilities omit activeScan with no job or a cancelled job and recovered ID permits cancellation", async () => {
  const x = await sourceFixture();
  assert.deepEqual(capabilities(x), { available: true, version: 2 });
  start(x);
  const recovered = capabilities(x).activeScan;
  assert.ok(recovered);
  assert.equal(x.admin({ action: "scan-cancel", id: recovered.id }).status, "cancelled");
  assert.deepEqual(capabilities(x), { available: true, version: 2 });
  assert.equal(start(x).status, "running");
});

test("only the current active admin can discover a running scan", async () => {
  const x = await sourceFixture();
  start(x);
  for (const actor of [x.t.account, x.s.account, { ...x.f.admin, credentialVersion: 999 }])
    assert.throws(() => x.call(actor, { action: "capabilities" }), /FORBIDDEN/);
  await change(x, "account/" + x.f.admin.id, (a) => ({ ...a, active: false }));
  assert.throws(() => capabilities(x), /FORBIDDEN/);
});

for (const mode of ["changed root", "removed root"])
  test(mode + " keeps the old scan discoverable for cancellation but never resumable", async () => {
    const x = await sourceFixture(),
      job = start(x);
    if (mode === "changed root")
      x.h.config.studentSourceFolderId = x.drive.createFolder("다른 가상 원본").id;
    else delete x.h.config.studentSourceFolderId;
    const result = capabilities(x);
    assert.equal(result.available, mode === "changed root");
    assert.deepEqual(result.activeScan, { ...job, canResume: false });
    assert.throws(() => x.admin({ action: "scan-step", id: job.id }), /CONFLICT/);
    assert.equal(x.admin({ action: "scan-cancel", id: result.activeScan.id }).status, "cancelled");
    assert.equal(capabilities(x).activeScan, undefined);
    if (mode === "changed root") assert.equal(start(x).status, "running");
  });

for (const [label, target, mutate] of [
  ["missing job", "job", () => null],
  ["invalid state scan ID", "state", (s) => ({ ...s, scanId: "private/path" })],
  ["mismatched job ID", "job", (j) => ({ ...j, id: randomUUID() })],
  ["mismatched state root", "state", (s) => ({ ...s, rootId: "other-root" })],
  ["nonrunning job", "job", (j) => ({ ...j, status: "complete" })],
  ["invalid year", "job", (j) => ({ ...j, year: 1999 })],
  ["invalid stage", "job", (j) => ({ ...j, stage: "private-name" })],
  ["invalid progress", "job", (j) => ({ ...j, done: -1 })],
  ["invalid config hash", "job", (j) => ({ ...j, configHash: null })],
])
  test(
    "corrupt active scan rejects " + label + " instead of hiding it as unavailable",
    async () => {
      const x = await sourceFixture(),
        job = start(x);
      await change(
        x,
        target === "state" ? "student-files-state" : "student-scan/" + job.id,
        mutate,
      );
      // A source configuration failure must not swallow corrupted job metadata.
      delete x.h.config.studentSourceFolderId;
      assert.throws(() => capabilities(x), /INVALID_STATE/);
    },
  );
