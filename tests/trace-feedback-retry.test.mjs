import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import { PilotFeedbackService } from "../lib/trace/pilot-feedback.ts";

const input = { task: "activity", outcome: "done", message: "가상 의견" };
function open(t) {
  const previous = { ...globalThis.__portalTestEnv };
  const saved = process.env.TRACE_PILOT_MODE;
  delete process.env.TRACE_PILOT_MODE;
  Object.assign(globalThis.__portalTestEnv, { TRACE_PILOT_MODE: "", TRACE_FEEDBACK_MODE: "open" });
  t.after(() => {
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, previous);
    if (saved === undefined) delete process.env.TRACE_PILOT_MODE;
    else process.env.TRACE_PILOT_MODE = saved;
  });
}

for (const backend of ["Google", "D1"]) {
  test(`${backend} failed CAS leaves its commit ID reusable; successful receipts bind exact changes`, async (t) => {
    const store = backend === "Google" ? traceHarness().store : d1Fixture(t).store;
    const key = "test/feedback-receipt";
    await store.commit({ id: randomUUID(), changes: [{ key, revision: 0, value: 1 }] });
    const request = { id: randomUUID(), changes: [{ key, revision: 0, value: 2 }] };
    await assert.rejects(
      () => store.commit(request),
      (e) => e.status === 409,
    );
    request.changes[0].revision = 1;
    await store.commit(request);
    await store.commit(request);
    assert.equal((await store.get(key)).revision, 2);
    request.changes[0].value = 3;
    await assert.rejects(() => store.commit(request));
    assert.equal((await store.get(key)).value, 2);
  });
}

test("D1 competing fifth student submissions recheck the personal limit after CAS failure", async (t) => {
  open(t);
  const { store } = d1Fixture(t),
    f = await fixture(store),
    s = await f.register("retry-student");
  const service = new PilotFeedbackService(store, f.secret);
  for (let i = 0; i < 4; i++) await service.submit(s.account, randomUUID(), input);
  const get = store.get.bind(store);
  let reads = 0,
    release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  store.get = async (key) => {
    const row = await get(key);
    if (key === "pilot-feedback" && reads < 2) {
      if (++reads === 2) release();
      await gate;
    }
    return row;
  };
  const results = await Promise.allSettled(
    [1, 2].map(() => service.submit(s.account, randomUUID(), input)),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const rejected = results.find((r) => r.status === "rejected");
  assert.equal(rejected.reason.status, 413);
  assert.match(rejected.reason.message, /학생 1인당.*5건/);
  assert.equal((await service.list(f.admin)).items.length, 5);
});

test("D1 lost response is not retried internally and resubmission saves no duplicate", async (t) => {
  open(t);
  const { db, store } = d1Fixture(t),
    f = await fixture(store),
    s = await f.register("lost-student");
  const service = new PilotFeedbackService(store, f.secret),
    requestId = randomUUID();
  const before = db.batches.length;
  db.loseResponse = true;
  await assert.rejects(
    () => service.submit(s.account, requestId, input),
    (e) => e.status === 503,
  );
  assert.equal(db.batches.length, before + 1);
  assert.deepEqual(await service.submit(s.account, requestId, input), { saved: true });
  assert.equal(db.batches.length, before + 1);
  assert.equal((await service.list(f.admin)).items.length, 1);
});
