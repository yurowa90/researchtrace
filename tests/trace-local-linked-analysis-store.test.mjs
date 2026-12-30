// Public synthetic pretests. API_ABSENT is not a behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";
import { localNarrativeLinkFixture } from "./fixtures/record-extract/local-narrative-link-corpus.mjs";
import {
  adaptLocalKordoc,
  editLocalBlock,
  materializeLocalAnalysisInput,
} from "../lib/trace/record-extract/local-candidate.ts";
import {
  analyzeLocalNarratives,
  fingerprintLocalNarrativeInput,
} from "../lib/trace/record-extract/local-narrative.ts";
import { analyzeLocalNarrativeFrameLinks } from "../lib/trace/record-extract/local-narrative-links.ts";
const empty = () => ({ grade: null, attendance: null, narrative: null, narrativeLinks: null });
const clone = (x) => JSON.parse(JSON.stringify(x));
async function fixture() {
  const f = localNarrativeLinkFixture({ page: "next-page" });
  const box = (page, y) => ({ page, x: 10, y, width: 100, height: 20 });
  f.data.blocks[4].bbox = box(1, 40);
  f.data.blocks.splice(5, 0, { type: "paragraph", pageNumber: 1, text: "1/2", bbox: box(1, 10) });
  f.context.blockKinds = { "p1-b4": "subject", "p2-b6": "subject", "p2-b7": "subject" };
  for (let i = 0; i < 2; i++) {
    f.fragments[i].input.blockId = `p2-b${6 + i}`;
    f.data.blocks[6 + i].bbox = box(2, 5);
  }
  const s = { viewerId: "synthetic-viewer", studentId: "synthetic-student" };
  const candidate = await adaptLocalKordoc(
    new TextEncoder().encode(JSON.stringify(f.data)).buffer,
    s,
  );
  const input = await materializeLocalAnalysisInput(candidate, s);
  const narrative = JSON.stringify({
    ...f.context,
    parentDataDigest: await fingerprintLocalNarrativeInput(input),
  });
  const base = await analyzeLocalNarratives(input, narrative);
  const link = {
    parentDataDigest: base.parentDataDigest,
    narrativeContextDigest: base.contextDigest,
    links: [
      { from: f.source.input, to: f.fragments[0].input },
      { from: f.fragments[0].input, to: f.fragments[1].input },
    ],
    pageFrameHints: [{ blockId: "p1-b5", profile: "kordoc-bottom-left-footer-1" }],
  };
  const contexts = {
    grade: JSON.stringify({ curriculum: 2022, tableKinds: {} }),
    attendance: JSON.stringify({ tableKinds: {} }),
    narrative,
    narrativeLinks: JSON.stringify(link),
  };
  return { s, candidate, input, contexts, link };
}
async function setup() {
  let api;
  try {
    api = await import("../lib/trace/record-extract/local-linked-analysis-store.ts");
  } catch (e) {
    if (e.code === "ERR_MODULE_NOT_FOUND" && e.message.includes("/local-linked-analysis-store.ts"))
      assert.fail("API_ABSENT: local-linked-analysis-store.ts; not behavioral RED");
    throw e;
  }
  assert.equal(
    typeof api.createLocalLinkedAnalysisDraftStore,
    "function",
    "API_ABSENT: createLocalLinkedAnalysisDraftStore; not behavioral RED",
  );
  return { ...(await fixture()), store: api.createLocalLinkedAnalysisDraftStore() };
}
async function analyze(p, saved) {
  return analyzeLocalNarrativeFrameLinks(
    await materializeLocalAnalysisInput(saved.candidate, p.s),
    saved.contexts.narrative,
    saved.contexts.narrativeLinks,
  );
}
async function edited(p) {
  const raw = JSON.parse(p.candidate.blocks[4].json);
  raw.table.cells[1][0].text += " 가상 추가 관찰.";
  return editLocalBlock(p.candidate, p.candidate.blocks[4].id, JSON.stringify(raw));
}
test("fixture premise: real emitted segments and accepted departure footer", async () => {
  const p = await fixture(),
    e = await analyzeLocalNarrativeFrameLinks(
      p.input,
      p.contexts.narrative,
      p.contexts.narrativeLinks,
    );
  assert.equal(e.coverage.acceptedLinks, 2);
  assert.deepEqual(e.skippedInputs, [{ blockId: "p1-b5" }]);
  assert.equal(e.chains[0].segments.length, 3);
});
test("four-context round trip and reanalysis preserve exact candidate and requests", async () => {
  const p = await setup();
  assert.equal(p.store.read(p.s), null);
  const saved = await p.store.save(p.s, 0, p.candidate, p.contexts);
  assert.deepEqual(Object.keys(saved).sort(), ["candidate", "contexts", "revision"]);
  assert.equal(saved.revision, 1);
  assert.deepEqual(saved.candidate, p.candidate);
  assert.deepEqual(saved.contexts, p.contexts);
  assert.deepEqual(p.store.read(p.s), saved);
  assert.deepEqual(
    await analyze(p, saved),
    await analyzeLocalNarrativeFrameLinks(p.input, p.contexts.narrative, p.contexts.narrativeLinks),
  );
  assert.equal(saved.candidate.binding.identityVerified, false);
});
test("edited materialized input retains stale request without automatic rebinding", async () => {
  const p = await setup(),
    next = await edited(p);
  assert.equal(next.inputJson, p.candidate.inputJson);
  const saved = await p.store.save(p.s, 0, next, p.contexts);
  assert.deepEqual(saved.candidate, next);
  assert.deepEqual(saved.contexts, p.contexts);
  const e = await analyze(p, p.store.read(p.s));
  assert.deepEqual(e.issues, [{ code: "LINK_BINDING_MISMATCH" }]);
  assert.deepEqual(e.chains, []);
  assert.deepEqual(e.skippedInputs, []);
});
test("semantic link rejection is storable but malformed contexts are atomic failures", async () => {
  const p = await setup();
  const contexts = {
    ...p.contexts,
    narrativeLinks: JSON.stringify({ ...p.link, parentDataDigest: "0".repeat(64) }),
  };
  const before = await p.store.save(p.s, 0, p.candidate, contexts);
  assert.equal((await analyze(p, before)).issues[0].code, "LINK_BINDING_MISMATCH");
  for (const name of Object.keys(contexts)) {
    await assert.rejects(p.store.save(p.s, 1, p.candidate, { ...contexts, [name]: "{" }));
    assert.deepEqual(p.store.read(p.s), before);
  }
});
test("exact own data keys and value types reject without invoking getters", async () => {
  const p = await setup();
  let invoked = 0;
  const accessor = empty();
  Object.defineProperty(accessor, "narrativeLinks", {
    enumerable: true,
    get() {
      invoked++;
      return null;
    },
  });
  const inherited = Object.create({ narrativeLinks: null });
  Object.assign(inherited, { grade: null, attendance: null, narrative: null });
  for (const c of [
    {},
    { ...empty(), extra: null },
    { grade: null, attendance: null, narrative: null },
    accessor,
    inherited,
    { ...empty(), narrativeLinks: {} },
    { ...empty(), grade: 0 },
  ]) {
    await assert.rejects(p.store.save(p.s, 0, p.candidate, c));
    assert.equal(p.store.read(p.s), null);
  }
  assert.equal(invoked, 0);
});
test("links require narrative; empty string is not silently nullified", async () => {
  const p = await setup();
  for (const c of [
    { ...empty(), narrativeLinks: p.contexts.narrativeLinks },
    { ...empty(), narrative: "" },
    { ...p.contexts, narrativeLinks: "" },
  ]) {
    await assert.rejects(p.store.save(p.s, 0, p.candidate, c));
    assert.equal(p.store.read(p.s), null);
  }
  assert.equal((await p.store.save(p.s, 0, p.candidate, empty())).revision, 1);
});
test("each valid context accepts exactly 64KiB and rejects one additional byte", async () => {
  const p = await setup();
  let revision = 0;
  for (const name of Object.keys(p.contexts)) {
    const raw = p.contexts[name],
      size = new TextEncoder().encode(raw).byteLength;
    const padded = raw + " ".repeat(65536 - size);
    assert.equal(new TextEncoder().encode(padded).byteLength, 65536);
    const before = await p.store.save(p.s, revision++, p.candidate, {
      ...p.contexts,
      [name]: padded,
    });
    assert.equal(before.contexts[name], padded);
    await assert.rejects(
      p.store.save(p.s, revision, p.candidate, { ...p.contexts, [name]: padded + " " }),
    );
    assert.deepEqual(p.store.read(p.s), before);
  }
});
test("scope and contexts are captured before asynchronous save", async () => {
  const p = await setup(),
    originalScope = { ...p.s },
    originalContexts = clone(p.contexts);
  const pending = p.store.save(p.s, 0, p.candidate, p.contexts);
  p.s.studentId = "changed-student";
  p.contexts.narrativeLinks = "{";
  await pending;
  assert.deepEqual(p.store.read(originalScope).contexts, originalContexts);
  assert.equal(p.store.read(p.s), null);
  assert.equal(p.store.read({ ...originalScope, viewerId: "other" }), null);
});
test("candidate mutation after call cannot alter captured candidate", async () => {
  const p = await setup(),
    original = clone(p.candidate);
  const pending = p.store.save(p.s, 0, p.candidate, p.contexts);
  p.candidate.blocks[4].json = "{}";
  assert.deepEqual((await pending).candidate, original);
  assert.deepEqual(p.store.read(p.s).candidate, original);
});
test("candidate scope mismatch never creates a record", async () => {
  const p = await setup(),
    other = { ...p.s, studentId: "another" };
  await assert.rejects(p.store.save(other, 0, p.candidate, p.contexts));
  assert.equal(p.store.read(other), null);
  assert.equal(p.store.read(p.s), null);
});
test("safe revisions and simultaneous CAS allow exactly one writer", async () => {
  const p = await setup();
  for (const rev of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER, "0"]) {
    await assert.rejects(p.store.save(p.s, rev, p.candidate, empty()));
    assert.equal(p.store.read(p.s), null);
  }
  const settled = await Promise.allSettled([
    p.store.save(p.s, 0, p.candidate, p.contexts),
    p.store.save(p.s, 0, p.candidate, empty()),
  ]);
  assert.equal(settled.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(settled.filter((x) => x.status === "rejected").length, 1);
  assert.deepEqual(p.store.read(p.s), settled.find((x) => x.status === "fulfilled").value);
});
test("dispose during await prevents publication and later revival", async () => {
  const p = await setup(),
    pending = p.store.save(p.s, 0, p.candidate, p.contexts);
  p.store.dispose();
  await assert.rejects(pending);
  assert.equal(p.store.read(p.s), null);
  await assert.rejects(p.store.save(p.s, 0, p.candidate, empty()));
  p.store.dispose();
});
test("returned and read objects cannot mutate stored context or minted candidate", async () => {
  const p = await setup(),
    saved = await p.store.save(p.s, 0, p.candidate, p.contexts),
    expected = clone(saved);
  saved.contexts.narrativeLinks = "bad";
  saved.candidate.blocks[0].json = "bad";
  assert.deepEqual(p.store.read(p.s), expected);
  const read = p.store.read(p.s);
  read.contexts.narrative = null;
  read.candidate.seenBlocks.push("fake");
  assert.deepEqual(p.store.read(p.s), expected);
});
test("every commit microtask observes complete old or new candidate/four-context pair", async () => {
  const p = await setup(),
    old = await p.store.save(p.s, 0, p.candidate, empty()),
    next = await edited(p);
  const original = crypto.subtle.digest.bind(crypto.subtle);
  let reads = 0,
    invalid = 0;
  const observe = () => {
    reads++;
    const r = p.store.read(p.s);
    if (!r || (r.revision !== 1 && r.revision !== 2)) {
      invalid++;
      return;
    }
    const c = r.revision === 1 ? old.candidate : next,
      ctx = r.revision === 1 ? old.contexts : p.contexts;
    if (
      JSON.stringify(r.candidate) !== JSON.stringify(c) ||
      JSON.stringify(r.contexts) !== JSON.stringify(ctx)
    )
      invalid++;
  };
  crypto.subtle.digest = async (...args) => {
    const value = await original(...args);
    let count = 0;
    const tick = () => {
      observe();
      if (++count < 24) queueMicrotask(tick);
    };
    queueMicrotask(tick);
    return value;
  };
  try {
    await p.store.save(p.s, 1, next, p.contexts);
    await Promise.resolve();
    assert.ok(reads > 0, "premise: commit microtask observations ran");
    assert.equal(p.store.read(p.s).revision, 2);
    assert.equal(invalid, 0);
  } finally {
    crypto.subtle.digest = original;
    p.store.dispose();
  }
});
