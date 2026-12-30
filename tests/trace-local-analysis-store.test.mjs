// Independent public synthetic pretests. Missing API is not behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";
import { localNarrativeFixture } from "./fixtures/record-extract/local-narrative-corpus.mjs";
import { adaptLocalKordoc, editLocalBlock } from "../lib/trace/record-extract/local-candidate.ts";
import {
  fingerprintLocalNarrativeInput,
  analyzeLocalNarratives,
} from "../lib/trace/record-extract/local-narrative.ts";
const scope = () => ({ viewerId: "synthetic-viewer", studentId: "synthetic-student" });
const empty = () => ({ grade: null, attendance: null, narrative: null });
async function setup() {
  let api;
  try {
    api = await import("../lib/trace/record-extract/local-analysis-store.ts");
  } catch (e) {
    if (e.code === "ERR_MODULE_NOT_FOUND" && e.message.includes("/local-analysis-store.ts"))
      assert.fail("API_ABSENT: local-analysis-store.ts; not behavioral RED");
    throw e;
  }
  assert.equal(
    typeof api.createLocalAnalysisDraftStore,
    "function",
    "API_ABSENT: createLocalAnalysisDraftStore; not behavioral RED",
  );
  const f = localNarrativeFixture(),
    s = scope();
  const candidate = await adaptLocalKordoc(
    new TextEncoder().encode(JSON.stringify(f.data)).buffer,
    s,
  );
  return { store: api.createLocalAnalysisDraftStore(), candidate, s, f };
}
test("atomic candidate/context round trip, scope separation and copy isolation", async () => {
  const { store, candidate, s } = await setup();
  assert.equal(store.read(s), null);
  const contexts = empty();
  const saved = await store.save(s, 0, candidate, contexts);
  assert.equal(saved.revision, 1);
  assert.deepEqual(saved.contexts, contexts);
  assert.deepEqual(saved.candidate, candidate);
  contexts.grade = "bad";
  saved.contexts.grade = "bad";
  saved.candidate.blocks[0].json = "bad";
  const read = store.read(s);
  assert.deepEqual(read.contexts, empty());
  assert.deepEqual(read.candidate, candidate);
  read.candidate.blocks[0].json = "also bad";
  assert.deepEqual(store.read(s).candidate, candidate);
  assert.equal(store.read({ ...s, viewerId: "other" }), null);
  assert.equal(store.read({ ...s, studentId: "other" }), null);
  await assert.rejects(store.save({ ...s, viewerId: "other" }, 0, candidate, empty()));
});
test("each analyzer rejects invalid context without replacing either snapshot member", async () => {
  const { store, candidate, s } = await setup();
  const before = await store.save(s, 0, candidate, empty());
  for (const key of ["grade", "attendance", "narrative"]) {
    for (const invalid of [
      "{",
      JSON.stringify({ injected: true }),
      " ".repeat(65537),
      JSON.stringify({ padding: "가".repeat(23000) }),
    ]) {
      await assert.rejects(store.save(s, 1, candidate, { ...empty(), [key]: invalid }));
      assert.deepEqual(store.read(s), before);
    }
  }
  for (const contexts of [
    {},
    { ...empty(), extra: null },
    { ...empty(), grade: {} },
    { ...empty(), attendance: 0 },
  ]) {
    await assert.rejects(store.save(s, 1, candidate, contexts));
    assert.deepEqual(store.read(s), before);
  }
});
test("valid contexts with issues are accepted and never promoted", async () => {
  const { store, candidate, s } = await setup();
  const contexts = {
    grade: JSON.stringify({ curriculum: 2022, tableKinds: {} }),
    attendance: JSON.stringify({ tableKinds: {} }),
    narrative: JSON.stringify({ blockKinds: {}, anchorHints: [] }),
  };
  // Premise: existing strict analyzer requires an explicit anchorHints array.
  await analyzeLocalNarratives(candidate.inputJson, contexts.narrative);
  const saved = await store.save(s, 0, candidate, contexts);
  assert.deepEqual(saved.contexts, contexts);
  assert.equal(saved.candidate.binding.identityVerified, false);
});
test("revision validation and concurrent CAS permit exactly one writer", async () => {
  const { store, candidate, s } = await setup();
  for (const n of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "0"]) {
    await assert.rejects(store.save(s, n, candidate, empty()));
    assert.equal(store.read(s), null);
  }
  const attempts = await Promise.allSettled([
    store.save(s, 0, candidate, empty()),
    store.save(s, 0, candidate, empty()),
  ]);
  assert.equal(attempts.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(attempts.filter((x) => x.status === "rejected").length, 1);
  assert.equal(store.read(s).revision, 1);
  await assert.rejects(store.save(s, 0, candidate, empty()));
});
test("scope and contexts are snapshotted before asynchronous validation", async () => {
  const { store, candidate, s } = await setup();
  const originalScope = { ...s },
    contexts = empty();
  const pending = store.save(s, 0, candidate, contexts);
  s.studentId = "mutated-student";
  contexts.grade = "invalid-after-call";
  await pending;
  assert.deepEqual(store.read(originalScope).contexts, empty());
  assert.equal(store.read(s), null);
});
test("dispose during save prevents late records and cannot be revived", async () => {
  const { store, candidate, s } = await setup();
  const pending = store.save(s, 0, candidate, empty());
  store.dispose();
  await assert.rejects(pending);
  assert.equal(store.read(s), null);
  await assert.rejects(store.save(s, 0, candidate, empty()));
  store.dispose();
  assert.equal(store.read(s), null);
});
test("edited candidate is stored atomically and stale narrative hints are not rebound", async () => {
  const { store, candidate, s, f } = await setup();
  const ctx = {
    ...f.proposedContext,
    parentDataDigest: await fingerprintLocalNarrativeInput(JSON.stringify(f.data)),
  };
  const contexts = { ...empty(), narrative: JSON.stringify(ctx) };
  const raw = JSON.parse(candidate.blocks[4].json);
  raw.table.cells[1][0].text = "추가된 가상 본문\n" + raw.table.cells[1][0].text;
  const edited = await editLocalBlock(candidate, candidate.blocks[4].id, JSON.stringify(raw));
  const saved = await store.save(s, 0, edited, contexts);
  assert.deepEqual(saved.candidate, edited);
  assert.equal(saved.contexts.narrative, contexts.narrative);
  const data = JSON.parse(edited.inputJson);
  data.blocks = edited.blocks.map((b) => JSON.parse(b.json));
  const result = await analyzeLocalNarratives(JSON.stringify(data), saved.contexts.narrative);
  assert.ok(result.issues.some((x) => x.code === "HINTS_STALE"));
  assert.equal(result.coverage.state, "partial");
});

test("read sees previous or next complete pair across every commit microtask", async () => {
  const { store, candidate, s } = await setup();
  await store.save(s, 0, candidate, empty());
  const original = crypto.subtle.digest.bind(crypto.subtle);
  let reads = 0,
    nullReads = 0;
  crypto.subtle.digest = async (...args) => {
    const value = await original(...args);
    let count = 0;
    const observe = () => {
      reads++;
      if (store.read(s) === null) nullReads++;
      if (++count < 24) queueMicrotask(observe);
    };
    queueMicrotask(observe);
    return value;
  };
  try {
    await store.save(s, 1, candidate, empty());
    await Promise.resolve();
    assert.ok(reads > 0, "premise: microtask observer ran");
    assert.equal(store.read(s).revision, 2, "premise: next save completed");
    assert.equal(nullReads, 0, "never expose a missing pair between two valid revisions");
  } finally {
    crypto.subtle.digest = original;
    store.dispose();
  }
});
