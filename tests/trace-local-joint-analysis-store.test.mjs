// Public synthetic pretests. Export absence is not behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";
import {
  localFiveContextFixture,
  emptyFiveContexts,
} from "./fixtures/record-extract/local-five-context-corpus.mjs";
import {
  editLocalBlock,
  materializeLocalAnalysisInput,
} from "../lib/trace/record-extract/local-candidate.ts";
import {
  analyzeLocalNarratives,
  fingerprintLocalNarrativeInput,
} from "../lib/trace/record-extract/local-narrative.ts";
import { analyzeLocalJointNarratives } from "../lib/trace/record-extract/local-joint-narratives.ts";
import { analyzeLocalNarrativeFrameLinks } from "../lib/trace/record-extract/local-narrative-links.ts";
const clone = (x) => structuredClone(x);
async function setup(options) {
  let api;
  try {
    api = await import("../lib/trace/record-extract/local-joint-analysis-store.ts");
  } catch (e) {
    if (e.code === "ERR_MODULE_NOT_FOUND" && e.message.includes("/local-joint-analysis-store.ts"))
      assert.fail("API_ABSENT: local-joint-analysis-store; not behavioral RED");
    throw e;
  }
  assert.equal(typeof api.createLocalJointAnalysisDraftStore, "function");
  assert.equal(typeof api.analyzeLocalJointDraft, "function");
  return {
    ...(await localFiveContextFixture(options)),
    api,
    store: api.createLocalJointAnalysisDraftStore(),
  };
}
const analyze = (p, contexts = p.contexts, candidate = p.candidate) =>
  p.api.analyzeLocalJointDraft(candidate, p.scope, contexts);
const expectedMarker = (p) => ({
  narrativeIndex: 3,
  input: { blockId: p.markerId, row: 1, col: 0, start: 0, end: 8 },
  state: "source-states-no-record",
  verification: "unverified",
});
async function editMarker(p, text) {
  const idx = Number(p.markerId.split("-b")[1]),
    b = JSON.parse(p.candidate.blocks[idx].json);
  b.table.cells[1][0].text = text;
  return editLocalBlock(p.candidate, p.candidate.blocks[idx].id, JSON.stringify(b));
}
async function freshContextsForEdited(p, candidate) {
  const input = await materializeLocalAnalysisInput(candidate, p.scope),
    n = {
      ...JSON.parse(p.contexts.narrative),
      parentDataDigest: await fingerprintLocalNarrativeInput(input),
    },
    narrative = JSON.stringify(n),
    base = await analyzeLocalNarratives(input, narrative),
    j = {
      ...JSON.parse(p.contexts.narrativeJoint),
      parentDataDigest: base.parentDataDigest,
      narrativeContextDigest: base.contextDigest,
    },
    narrativeJoint = JSON.stringify(j),
    joint = await analyzeLocalJointNarratives(input, narrative, narrativeJoint),
    links = {
      ...JSON.parse(p.contexts.narrativeLinks),
      parentDataDigest: base.parentDataDigest,
      narrativeContextDigest: base.contextDigest,
      jointDigest: joint.jointDigest,
    };
  return { ...p.contexts, narrative, narrativeJoint, narrativeLinks: JSON.stringify(links) };
}
test("five-context fixture establishes current joint and exact raw no-record whole cell", async () => {
  const p = await localFiveContextFixture();
  assert.equal(p.joint.joints.length, 1);
  assert.equal(p.base.narratives[3].segments[0].text, "해당 사항 없음");
  assert.equal(p.base.narratives[3].segments[0].input.start, 0);
  assert.equal(p.base.narratives[0].subject.state, "ambiguous");
});
test("five-context shared analysis returns current joint links and position-only marker", async () => {
  const p = await setup(),
    before = clone(p.candidate),
    out = await analyze(p);
  assert.deepEqual(Object.keys(out).sort(), [
    "attendance",
    "grade",
    "narrative",
    "narrativeJoint",
    "narrativeLinks",
    "sourceRecordMarkers",
  ]);
  assert.equal(out.narrativeJoint.kind, "trace.local-joint-narratives-unverified");
  assert.equal(out.narrativeLinks.kind, "trace.local-joint-narrative-frame-links-unverified");
  assert.equal(out.narrativeLinks.coverage.acceptedLinks, 2);
  assert.deepEqual(out.sourceRecordMarkers, [expectedMarker(p)]);
  assert.deepEqual(out.narrative, p.base);
  assert.deepEqual(p.candidate, before);
  assert.equal(p.candidate.binding.identityVerified, false);
});
test("five-context atomic save read and exact shared reanalysis preserve every request", async () => {
  const p = await setup(),
    first = await analyze(p),
    saved = await p.store.save(p.scope, 0, p.candidate, p.contexts);
  assert.equal(saved.revision, 1);
  assert.deepEqual(saved.candidate, p.candidate);
  assert.deepEqual(saved.contexts, p.contexts);
  assert.deepEqual(p.store.read(p.scope), saved);
  assert.deepEqual(await analyze(p, saved.contexts, saved.candidate), first);
});
test("five-context old four-key input extra keys symbols accessors and hidden values reject", async () => {
  const p = await setup();
  let calls = 0;
  const accessor = { ...emptyFiveContexts() };
  Object.defineProperty(accessor, "narrativeJoint", {
    enumerable: true,
    get() {
      calls++;
      return null;
    },
  });
  const hidden = { ...emptyFiveContexts() };
  Object.defineProperty(hidden, "narrativeJoint", { enumerable: false, value: null });
  const { narrativeJoint, ...four } = emptyFiveContexts();
  void narrativeJoint;
  for (const value of [
    four,
    { ...emptyFiveContexts(), extra: null },
    Object.assign(emptyFiveContexts(), { [Symbol("x")]: null }),
    accessor,
    hidden,
    [],
    Object.assign(Object.create({ x: 1 }), emptyFiveContexts()),
  ]) {
    await assert.rejects(p.store.save(p.scope, 0, p.candidate, value), /LOCAL_ANALYSIS_CONTEXT/u);
    await assert.rejects(analyze(p, value), /LOCAL_ANALYSIS_CONTEXT/u);
    assert.equal(p.store.read(p.scope), null);
  }
  assert.equal(calls, 0);
});
test("five-context frozen and null-prototype contexts are captured as plain strings", async () => {
  const p = await setup();
  for (const value of [
    Object.freeze({ ...p.contexts }),
    Object.assign(Object.create(null), p.contexts),
  ]) {
    const rev = p.store.read(p.scope)?.revision ?? 0;
    const saved = await p.store.save(p.scope, rev, p.candidate, value);
    assert.deepEqual(saved.contexts, p.contexts);
  }
});
test("five-context UTF8 cap distinguishes legal padding and rejects oversized Korean before parse", async () => {
  const p = await setup(),
    raw = p.contexts.narrativeJoint,
    pad = raw + " ".repeat(65536 - Buffer.byteLength(raw));
  const saved = await p.store.save(p.scope, 0, p.candidate, { ...p.contexts, narrativeJoint: pad });
  assert.equal(saved.contexts.narrativeJoint, pad);
  await assert.rejects(
    p.store.save(p.scope, 1, p.candidate, { ...p.contexts, narrativeJoint: pad + " " }),
    /LOCAL_ANALYSIS_CONTEXT/u,
  );
  await assert.rejects(
    analyze(p, { ...p.contexts, grade: "가".repeat(21846) }),
    /LOCAL_ANALYSIS_CONTEXT/u,
  );
  assert.equal(p.store.read(p.scope).revision, 1);
});
test("five-context dependencies and empty strings never silently change mode", async () => {
  const p = await setup();
  for (const c of [
    { ...emptyFiveContexts(), narrativeJoint: p.contexts.narrativeJoint },
    { ...emptyFiveContexts(), narrativeLinks: p.contexts.narrativeLinks },
  ])
    await assert.rejects(analyze(p, c), /LOCAL_ANALYSIS_CONTEXT/u);
  for (const name of Object.keys(p.contexts))
    await assert.rejects(analyze(p, { ...p.contexts, [name]: "" }));
  const out = await analyze(p, emptyFiveContexts());
  assert.deepEqual(out, {
    grade: null,
    attendance: null,
    narrative: null,
    narrativeJoint: null,
    narrativeLinks: null,
    sourceRecordMarkers: [],
  });
});
test("five-context null joint uses legacy frame even if request tries new digest", async () => {
  const p = await setup({ root: "single" }),
    { jointDigest, ...link } = JSON.parse(p.contexts.narrativeLinks);
  void jointDigest;
  const contexts = { ...p.contexts, narrativeJoint: null, narrativeLinks: JSON.stringify(link) },
    out = await analyze(p, contexts);
  assert.equal(out.narrativeJoint, null);
  assert.equal(out.narrativeLinks.kind, "trace.local-narrative-frame-links-unverified");
  assert.equal(out.narrativeLinks.coverage.acceptedLinks, 2);
  assert.equal(
    JSON.stringify(out.narrativeLinks),
    JSON.stringify(
      await analyzeLocalNarrativeFrameLinks(p.input, contexts.narrative, contexts.narrativeLinks),
    ),
  );
  await assert.rejects(
    analyze(p, { ...contexts, narrativeLinks: p.contexts.narrativeLinks }),
    /LINK_CONTEXT_INVALID/u,
  );
});
test("five-context independent null joint and null links combinations retain explicit routing", async () => {
  const p = await setup(),
    { jointDigest, ...oldLink } = JSON.parse(p.contexts.narrativeLinks);
  void jointDigest;
  for (const j of [false, true])
    for (const l of [false, true]) {
      const out = await analyze(p, {
        ...p.contexts,
        narrativeJoint: j ? p.contexts.narrativeJoint : null,
        narrativeLinks: l ? (j ? p.contexts.narrativeLinks : JSON.stringify(oldLink)) : null,
      });
      assert.equal(out.narrativeJoint === null, !j);
      assert.equal(out.narrativeLinks === null, !l);
      if (l)
        assert.equal(
          out.narrativeLinks.kind,
          j
            ? "trace.local-joint-narrative-frame-links-unverified"
            : "trace.local-narrative-frame-links-unverified",
        );
    }
});
test("five-context semantic stale issues are saved without changing any original request", async () => {
  const p = await setup(),
    next = await editMarker(p, "해당 사항 없음.");
  assert.equal(next.inputJson, p.candidate.inputJson);
  const out = await analyze(p, p.contexts, next);
  assert.ok(out.narrativeJoint.issues.some((i) => i.code === "JOINT_BINDING_MISMATCH"));
  assert.equal(out.narrativeLinks.coverage.acceptedLinks, 0);
  assert.deepEqual(out.sourceRecordMarkers, []);
  const saved = await p.store.save(p.scope, 0, next, p.contexts);
  assert.deepEqual(saved.contexts, p.contexts);
  assert.deepEqual(await analyze(p, saved.contexts, saved.candidate), out);
});
test("five-context malformed context throw preserves entire old revision and values", async () => {
  const p = await setup(),
    old = await p.store.save(p.scope, 0, p.candidate, p.contexts);
  for (const name of Object.keys(p.contexts)) {
    await assert.rejects(p.store.save(p.scope, 1, p.candidate, { ...p.contexts, [name]: "{" }));
    assert.deepEqual(p.store.read(p.scope), old);
  }
  await assert.rejects(
    p.store.save(p.scope, 1, p.candidate, {
      ...p.contexts,
      narrativeJoint: JSON.stringify({ ...JSON.parse(p.contexts.narrativeJoint), extra: 1 }),
    }),
    /JOINT_CONTEXT_INVALID/u,
  );
  assert.deepEqual(p.store.read(p.scope), old);
});
test("five-context helper and store capture scope and all context values before await", async () => {
  const p = await setup(),
    scope = clone(p.scope),
    ctx = clone(p.contexts),
    pendingAnalysis = analyze(p),
    pendingSave = p.store.save(p.scope, 0, p.candidate, p.contexts);
  p.scope.studentId = "changed-after-call";
  for (const k of Object.keys(p.contexts)) p.contexts[k] = "{";
  const out = await pendingAnalysis;
  assert.equal(out.narrativeLinks.coverage.acceptedLinks, 2);
  const saved = await pendingSave;
  assert.deepEqual(saved.contexts, ctx);
  assert.deepEqual(p.store.read(scope).contexts, ctx);
  assert.equal(p.store.read(p.scope), null);
});
test("five-context invalid revisions and mismatched scope fail without publishing", async () => {
  const p = await setup();
  for (const rev of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])
    await assert.rejects(
      p.store.save(p.scope, rev, p.candidate, p.contexts),
      /LOCAL_ANALYSIS_REVISION/u,
    );
  const other = { ...p.scope, viewerId: "other-viewer" };
  await assert.rejects(p.store.save(other, 0, p.candidate, p.contexts));
  await assert.rejects(p.api.analyzeLocalJointDraft(p.candidate, other, p.contexts));
  assert.equal(p.store.read(p.scope), null);
  assert.equal(p.store.read(other), null);
});
test("five-context concurrent CAS chooses one full candidate-context pair", async () => {
  const p = await setup(),
    result = await Promise.allSettled([
      p.store.save(p.scope, 0, p.candidate, p.contexts),
      p.store.save(p.scope, 0, p.candidate, emptyFiveContexts()),
    ]);
  assert.equal(result.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(result.filter((x) => x.status === "rejected").length, 1);
  const winner = result.find((x) => x.status === "fulfilled").value;
  assert.deepEqual(p.store.read(p.scope), winner);
});
test("five-context dispose during pending save prevents publish and clears reads", async () => {
  const p = await setup(),
    pending = p.store.save(p.scope, 0, p.candidate, p.contexts);
  p.store.dispose();
  await assert.rejects(pending, /LOCAL_ANALYSIS_DISPOSED/u);
  assert.equal(p.store.read(p.scope), null);
  await assert.rejects(
    p.store.save(p.scope, 0, p.candidate, emptyFiveContexts()),
    /LOCAL_ANALYSIS_DISPOSED/u,
  );
});
test("five-context read and save return copies not mutable stored aliases", async () => {
  const p = await setup(),
    saved = await p.store.save(p.scope, 0, p.candidate, p.contexts),
    expected = clone(saved);
  saved.contexts.narrativeJoint = "bad";
  saved.candidate.blocks[0].json = "bad";
  assert.deepEqual(p.store.read(p.scope), expected);
  const got = p.store.read(p.scope);
  got.contexts.narrativeLinks = null;
  got.candidate.seenBlocks.push("fake");
  assert.deepEqual(p.store.read(p.scope), expected);
});
test("five-context each commit microtask sees complete old or new five-context pair", async () => {
  const p = await setup(),
    old = await p.store.save(p.scope, 0, p.candidate, emptyFiveContexts()),
    next = await editMarker(p, "가상 편집"),
    native = crypto.subtle.digest.bind(crypto.subtle);
  let reads = 0,
    invalid = 0;
  const observe = () => {
    reads++;
    const r = p.store.read(p.scope);
    if (!r || ![1, 2].includes(r.revision)) {
      invalid++;
      return;
    }
    const candidate = r.revision === 1 ? old.candidate : next,
      contexts = r.revision === 1 ? old.contexts : p.contexts;
    if (
      JSON.stringify(r.candidate) !== JSON.stringify(candidate) ||
      JSON.stringify(r.contexts) !== JSON.stringify(contexts)
    )
      invalid++;
  };
  crypto.subtle.digest = async (...args) => {
    const result = await native(...args);
    let n = 0;
    const tick = () => {
      observe();
      if (++n < 24) queueMicrotask(tick);
    };
    queueMicrotask(tick);
    return result;
  };
  try {
    await p.store.save(p.scope, 1, next, p.contexts);
    await Promise.resolve();
    assert.ok(reads > 0);
    assert.equal(invalid, 0);
    assert.equal(p.store.read(p.scope).revision, 2);
  } finally {
    crypto.subtle.digest = native;
    p.store.dispose();
  }
});
test("five-context edited current cell not immutable input controls exact marker", async () => {
  const p = await setup({ marker: "가상 기존 본문." }),
    next = await editMarker(p, "해당 사항 없음"),
    contexts = await freshContextsForEdited(p, next),
    out = await analyze(p, contexts, next);
  assert.notEqual(next.blocks[8].json, p.candidate.blocks[8].json);
  assert.equal(next.inputJson, p.candidate.inputJson);
  assert.deepEqual(out.sourceRecordMarkers, [expectedMarker(p)]);
});
test("five-context record marker never uses normalization punctuation or embedded mention", async () => {
  for (const marker of [
    "해당사항없음",
    " 해당 사항 없음",
    "해당 사항 없음 ",
    "해당 사항 없음\n",
    "\u00a0해당 사항 없음",
    "해당 사항 없음.".normalize("NFD"),
    "본문에 해당 사항 없음이라고 기재함.",
  ]) {
    const p = await setup({ marker });
    assert.deepEqual((await analyze(p)).sourceRecordMarkers, []);
  }
});
test("five-context marker cannot escape selected supported table body profile", async () => {
  for (const mode of ["unselected", "unsupported", "after-title"]) {
    const p = await setup({
      mutate(f, id) {
        if (mode === "unselected") delete f.context.blockKinds[id];
        if (mode === "unsupported") {
          const t = f.data.blocks[8].table;
          t.rows = 1;
          t.cells = [t.cells[1]];
        }
        if (mode === "after-title") {
          const label = "가상 수학 A:";
          f.data.blocks[8].table.cells[1][0].text = label + "해당 사항 없음";
          f.context.anchorHints.push({ blockId: id, row: 1, col: 0, start: 0, end: label.length });
        }
      },
    });
    assert.deepEqual((await analyze(p)).sourceRecordMarkers, []);
  }
});
test("five-context stale or block-rejected hints suppress source marker positions", async () => {
  const p = await setup(),
    ctx = JSON.parse(p.contexts.narrative);
  ctx.parentDataDigest = "0".repeat(64);
  assert.deepEqual(
    (await analyze(p, { ...p.contexts, narrative: JSON.stringify(ctx) })).sourceRecordMarkers,
    [],
  );
  const q = await setup({
    mutate(f, id) {
      f.context.anchorHints.push({ blockId: id, row: 1, col: 0, start: 0, end: 8 });
    },
  });
  assert.ok(q.base.issues.some((i) => i.code === "HINT_REJECTED"));
  assert.deepEqual((await analyze(q)).sourceRecordMarkers, []);
});
test("five-context same text in distinct raw cells produces two positional markers", async () => {
  const p = await setup({
      mutate(f) {
        const id = "p2-b" + f.data.blocks.length;
        f.data.blocks.push(clone(f.data.blocks[8]));
        f.context.blockKinds[id] = "subject";
      },
    }),
    out = await analyze(p);
  assert.equal(out.sourceRecordMarkers.length, 2);
  assert.deepEqual(
    out.sourceRecordMarkers.map((m) => m.narrativeIndex),
    [3, 4],
  );
  assert.notEqual(
    out.sourceRecordMarkers[0].input.blockId,
    out.sourceRecordMarkers[1].input.blockId,
  );
});
test("five-context parser errors and async rejection are not wrapped by local store", async () => {
  const p = await setup();
  await assert.rejects(analyze(p, { ...p.contexts, grade: "\ud800" }), /ROOT_LIMIT_EXCEEDED/u);
  const native = crypto.subtle.digest.bind(crypto.subtle),
    sentinel = new Error("synthetic-digest-failure");
  crypto.subtle.digest = async () => {
    throw sentinel;
  };
  try {
    await assert.rejects(p.store.save(p.scope, 0, p.candidate, p.contexts), (e) => e === sentinel);
    assert.equal(p.store.read(p.scope), null);
  } finally {
    crypto.subtle.digest = native;
  }
});
