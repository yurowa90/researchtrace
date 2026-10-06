import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./trace-fixture.mjs";
import { enrollment, seedIdStudent } from "./trace-id-student-fixture.mjs";
import { checkDirectory } from "../lib/trace/directory-check.ts";
import { traceHarness } from "./trace-script-harness.mjs";

// Official Opus review follow-up regressions, recorded RED before fixes.
// Synthetic Store only: no real records or external services.
async function edit(f, id, number, extra = {}) {
  const d = await f.service.directory();
  const s = d.value.students.find((student) => student.id === id);
  return f.service.write(f.admin.id, crypto.randomUUID(), "student", {
    id,
    revision: d.revision,
    name: s.name,
    year: s.year,
    number,
    grade: s.grade,
    className: s.className,
    ...extra,
  });
}
async function replacedAndCorrected() {
  const f = await fixture();
  const old = await f.register("이전가상명부", "student", { number: "20307" });
  const d = await f.service.directory();
  const result = await f.service.write(
    f.admin.id,
    crypto.randomUUID(),
    "replaceLegacyTestStudent",
    {
      studentId: old.student.id,
      accountId: old.account.id,
      directoryRevision: d.revision,
      year: 2026,
      number: "20307",
      name: "새가상명부",
      reason: "legacy-test-roster",
      confirmed: true,
    },
  );
  await edit(f, result.newStudentId, "20308");
  return { f, old, newId: result.newStudentId };
}
async function checkBoth(f) {
  const d = (await f.service.directory()).value;
  const archive = (await f.store.get("archive-index")).value || [];
  assert.deepEqual(checkDirectory(d, archive), []);
  assert.deepEqual(Array.from(traceHarness().context.traceCheckDirectoryLinks(d, archive)), []);
}
const retired = (error) => error.status === 409 && error.code === "ALIAS_RETIRED";

for (const path of ["email registration", "email student edit"])
  test(`review regression reserves replacement alias against ${path}`, async () => {
    const { f, newId } = await replacedAndCorrected();
    const other =
      path === "email student edit"
        ? await f.register("다른가상명부", "student", { number: "20401" })
        : null;
    await checkBoth(f);
    const before = structuredClone(f.store.rows);
    await assert.rejects(
      () =>
        other
          ? edit(f, other.student.id, "20307", { birthDate: "2010-01-02" })
          : f.register("추가가상명부", "student", { number: "20307" }),
      retired,
    );
    assert.deepEqual(f.store.rows, before);
    await checkBoth(f);
    await edit(f, newId, "20307");
    await checkBoth(f);
  });

test("review regression ID edit cannot overwrite another student's duplicate historical alias", async () => {
  const f = await fixture();
  await seedIdStudent(f, {
    number: "20301",
    name: "먼저가상명부",
    enrollments: [enrollment(2026, "20307", "corrected")],
  });
  const target = await seedIdStudent(f, {
    number: "20302",
    name: "나중가상명부",
    enrollments: [enrollment(2026, "20307", "corrected")],
  });
  const before = structuredClone(f.store.rows);
  await assert.rejects(() => edit(f, target.student.id, "20307"), retired);
  assert.deepEqual(f.store.rows, before);
});

test("review regression email registration rejects an archive CAS race without partial writes", async () => {
  const { f } = await replacedAndCorrected();
  const before = await f.service.directory();
  const commit = f.store.commit.bind(f.store);
  let injected = false,
    archiveAfter;
  f.store.commit = async (request) => {
    if (!injected && request.changes.some((change) => change.key === "directory")) {
      injected = true;
      const row = await f.store.get("archive-index");
      await commit({
        id: crypto.randomUUID(),
        changes: [{ key: row.key, revision: row.revision, value: row.value }],
      });
      archiveAfter = await f.store.get("archive-index");
    }
    return commit(request);
  };
  const rowsBefore = structuredClone(f.store.rows);
  await assert.rejects(
    () => f.register("경합가상명부", "student", { number: "20401" }),
    (error) => error.status === 409,
  );
  assert.equal(injected, true, "must reach the actual register commit");
  assert.deepEqual(await f.service.directory(), before);
  assert.deepEqual(await f.store.get("archive-index"), archiveAfter);
  rowsBefore.set("archive-index", archiveAfter);
  assert.deepEqual(f.store.rows, rowsBefore);
  await checkBoth(f);
});
