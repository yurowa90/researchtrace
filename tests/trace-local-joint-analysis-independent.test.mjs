// Synthetic-only proposed contract at HEAD 9a21360. No production implementation.
// Run from repository root with tests/register.mjs; no private data or I/O services.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const root = process.cwd();
const url = (p) => pathToFileURL(resolve(root, p)).href;
let materializations = 0;
// Observe one existing exported boundary in memory, without writing repository files.
// Hook mismatch is a harness failure, never a behavioral RED.
globalThis.__jointPretestMaterialized = () => materializations++;
registerHooks({
  load(u, c, next) {
    const r = next(u, c);
    if (u === url("lib/trace/record-extract/local-candidate.ts")) {
      const s = typeof r.source === "string" ? r.source : Buffer.from(r.source).toString();
      const needle = "const requestedKey = scopeKey(scope);";
      assert.equal(s.split(needle).length, 2, "HARNESS_PREMISE: materializer entry");
      return {
        ...r,
        source: s.replace(needle, "globalThis.__jointPretestMaterialized(); " + needle),
      };
    }
    return r;
  },
});
const candidateApi = await import(url("lib/trace/record-extract/local-candidate.ts"));
const { adaptLocalKordoc, editLocalBlock, materializeLocalAnalysisInput } = candidateApi;
const { analyzeLocalNarratives, fingerprintLocalNarrativeInput } = await import(
  url("lib/trace/record-extract/local-narrative.ts")
);
const { analyzeLocalJointNarratives } = await import(
  url("lib/trace/record-extract/local-joint-narratives.ts")
);
const linksApi = await import(url("lib/trace/record-extract/local-narrative-links.ts"));
const { localJointNarrativeFixture } = await import(
  url("tests/fixtures/record-extract/local-joint-narrative-corpus.mjs")
);
const { localJointContinuationFixture } = await import(
  url("tests/fixtures/record-extract/local-joint-continuation-corpus.mjs")
);
const names = ["grade", "attendance", "narrative", "narrativeJoint", "narrativeLinks"];
const empty = () => Object.fromEntries(names.map((k) => [k, null]));
const clone = (x) => structuredClone(x);
const markerText = "해당 사항 없음";
const hasIssue = (r, code) =>
  assert.ok(
    r.issues.some((i) => i.code === code),
    code,
  );
async function api() {
  let m;
  try {
    m = await import(url("lib/trace/record-extract/local-joint-analysis-store.ts"));
  } catch (e) {
    if (e.code === "ERR_MODULE_NOT_FOUND" && e.message.includes("/local-joint-analysis-store.ts"))
      assert.fail("API_ABSENT: new module; not behavioral RED");
    throw e;
  }
  for (const k of ["createLocalJointAnalysisDraftStore", "analyzeLocalJointDraft"])
    assert.equal(typeof m[k], "function", "API_ABSENT: " + k + "; not behavioral RED");
  return m;
}
async function prepare(f = localJointContinuationFixture({ page: "next-page" })) {
  const scope = { viewerId: "synthetic-viewer", studentId: "synthetic-student" };
  const candidate = await adaptLocalKordoc(
    new TextEncoder().encode(JSON.stringify(f.data)).buffer,
    scope,
  );
  const input = await materializeLocalAnalysisInput(candidate, scope);
  const narrative = JSON.stringify({
    ...f.context,
    parentDataDigest: await fingerprintLocalNarrativeInput(input),
  });
  const base = await analyzeLocalNarratives(input, narrative);
  const narrativeJoint = JSON.stringify({
    parentDataDigest: base.parentDataDigest,
    narrativeContextDigest: base.contextDigest,
    excludedCatalogueTables: f.excludedCatalogueTables ?? [],
  });
  const joint = await analyzeLocalJointNarratives(input, narrative, narrativeJoint);
  const link = {
    parentDataDigest: base.parentDataDigest,
    narrativeContextDigest: base.contextDigest,
    jointDigest: joint.jointDigest,
    links: f.source
      ? [
          { from: f.source.input, to: f.fragments[0].input },
          { from: f.fragments[0].input, to: f.fragments[1].input },
        ]
      : [],
    pageFrameHints: (f.frameIds ?? []).map((blockId) => ({
      blockId,
      profile: "kordoc-bottom-left-footer-1",
    })),
  };
  const contexts = {
    grade: JSON.stringify({ curriculum: 2022, tableKinds: {} }),
    attendance: JSON.stringify({ tableKinds: {} }),
    narrative,
    narrativeJoint,
    narrativeLinks: JSON.stringify(link),
  };
  return { f, scope, candidate, input, base, joint, link, contexts };
}
async function setup(f) {
  const m = await api();
  return { ...(await prepare(f)), ...m, store: m.createLocalJointAnalysisDraftStore() };
}
async function markerFixture(text = markerText) {
  const f = localJointNarrativeFixture({ title: "", body: text });
  f.context.anchorHints = [];
  return prepare(f);
}
async function edit(p, text) {
  const b = JSON.parse(p.candidate.blocks[4].json);
  b.table.cells[1][0].text = text;
  return editLocalBlock(p.candidate, p.candidate.blocks[4].id, JSON.stringify(b));
}
async function bothReject(p, c) {
  await assert.rejects(p.analyzeLocalJointDraft(p.candidate, p.scope, c));
  await assert.rejects(p.store.save(p.scope, 0, p.candidate, c));
  assert.equal(p.store.read(p.scope), null);
}
function markerExpected() {
  return [
    {
      narrativeIndex: 0,
      input: { blockId: "p1-b4", row: 1, col: 0, start: 0, end: 8 },
      state: "source-states-no-record",
      verification: "unverified",
    },
  ];
}

test("01 public premises: joint chain and literal whole-cell position", async () => {
  const p = await prepare();
  const r = await linksApi.analyzeLocalJointNarrativeFrameLinks(
    p.input,
    p.contexts.narrative,
    p.contexts.narrativeJoint,
    p.contexts.narrativeLinks,
  );
  assert.equal(p.joint.joints.length, 1);
  assert.equal(r.coverage.acceptedLinks, 2);
  assert.equal(r.chains[0].segments.length, 3);
  assert.equal(r.chains[0].rootAttribution.kind, "joint");
  const q = await markerFixture();
  assert.equal(q.base.narratives.length, 1);
  assert.deepEqual(q.base.narratives[0].segments, [
    { text: markerText, input: markerExpected()[0].input },
  ]);
  assert.deepEqual(
    q.base.issues.map((i) => i.code),
    ["ANCHOR_HINT_MISSING"],
  );
  materializations = 0;
  await materializeLocalAnalysisInput(q.candidate, q.scope);
  assert.equal(materializations, 1);
});
test("02 old three/four-context modules remain byte identical", () => {
  for (const [name, want] of [
    ["local-analysis-store.ts", "08af2d0553fa243ce7ef1aea54587f6802ab7cf8"],
    ["local-linked-analysis-store.ts", "10fbbfb309a452932fe0727d2343ee0e68a60b01"],
  ]) {
    const b = readFileSync(resolve(root, "lib/trace/record-extract", name));
    assert.equal(createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex"), want);
  }
});
test("03 null contexts yield exactly five null results plus empty marker array", async () => {
  const p = await setup();
  const r = await p.analyzeLocalJointDraft(p.candidate, p.scope, empty());
  assert.deepEqual(r, { ...empty(), sourceRecordMarkers: [] });
  const saved = await p.store.save(p.scope, 0, p.candidate, empty());
  assert.deepEqual(Object.keys(saved).sort(), ["candidate", "contexts", "revision"]);
  assert.equal(saved.candidate.binding.identityVerified, false);
});
test("04 joint round trip, handexpected subjects and joint-aware frame path", async () => {
  const p = await setup();
  const saved = await p.store.save(p.scope, 0, p.candidate, p.contexts);
  assert.equal(saved.revision, 1);
  assert.deepEqual(saved.contexts, p.contexts);
  assert.deepEqual(saved.candidate, p.candidate);
  const r = await p.analyzeLocalJointDraft(saved.candidate, p.scope, saved.contexts);
  assert.deepEqual(Object.keys(r).sort(), [...names, "sourceRecordMarkers"].sort());
  assert.deepEqual(
    r.narrativeJoint.joints[0].subjects.map((x) => x.subject.value),
    ["가상 수학 A", "가상 수학 B"],
  );
  assert.equal(r.narrativeLinks.mappingVersion, "TRACE-local-joint-narrative-frame-links-1");
  assert.equal(r.narrativeLinks.coverage.acceptedLinks, 2);
  assert.equal(r.narrativeLinks.chains[0].segments.length, 3);
  assert.deepEqual(r.narrative, p.base);
  assert.deepEqual(r.sourceRecordMarkers, []);
  const standalone = await p.analyzeLocalJointDraft(p.candidate, p.scope, {
    ...p.contexts,
    narrativeLinks: null,
  });
  assert.equal(standalone.narrativeJoint.joints.length, 1);
  assert.equal(standalone.narrativeLinks, null);
});
test("05 exact five own enumerable keys including symbol/nonenumerable/prototype negatives", async () => {
  const p = await setup();
  const missing = empty();
  delete missing.narrativeJoint;
  const nonenum = empty();
  Object.defineProperty(nonenum, "grade", { value: null, enumerable: false });
  const inherited = Object.assign(Object.create({ narrativeJoint: null }), missing);
  for (const c of [
    null,
    [],
    missing,
    { ...empty(), extra: null },
    { ...empty(), [Symbol("x")]: null },
    nonenum,
    inherited,
    { ...empty(), grade: 0 },
    { ...empty(), narrativeJoint: {} },
    { ...empty(), attendance: undefined },
  ])
    await bothReject(p, c);
  const c = Object.assign(Object.create(null), empty());
  assert.equal((await p.store.save(p.scope, 0, p.candidate, c)).revision, 1);
});
test("06 getters are rejected without invocation in both public entrypoints", async () => {
  const p = await setup();
  let gets = 0;
  for (const name of names) {
    const c = empty();
    Object.defineProperty(c, name, {
      enumerable: true,
      get() {
        gets++;
        return null;
      },
    });
    await bothReject(p, c);
  }
  assert.equal(gets, 0);
});
test("07 every context allows 65536 UTF8 bytes, rejects 65537 and multibyte overflow", async () => {
  const p = await setup();
  let rev = 0;
  for (const name of names) {
    const raw = p.contexts[name],
      padded = raw + " ".repeat(65536 - Buffer.byteLength(raw));
    const c = { ...p.contexts, [name]: padded };
    assert.equal(Buffer.byteLength(padded), 65536);
    await p.analyzeLocalJointDraft(p.candidate, p.scope, c);
    const old = await p.store.save(p.scope, rev++, p.candidate, c);
    assert.equal(old.contexts[name], padded);
    for (const value of [padded + " ", padded.slice(0, -1) + "가"]) {
      await assert.rejects(p.analyzeLocalJointDraft(p.candidate, p.scope, { ...c, [name]: value }));
      await assert.rejects(p.store.save(p.scope, rev, p.candidate, { ...c, [name]: value }));
      assert.deepEqual(p.store.read(p.scope), old);
    }
  }
});
test("08 dependencies require narrative; empty strings are never treated as null", async () => {
  const p = await setup();
  for (const key of ["narrativeJoint", "narrativeLinks"])
    await bothReject(p, { ...empty(), [key]: p.contexts[key] });
  for (const key of names)
    for (const value of ["", " ", "{"]) await bothReject(p, { ...p.contexts, [key]: value });
});
test("09 malformed context at any analysis stage leaves previous record intact", async () => {
  const p = await setup();
  const before = await p.store.save(p.scope, 0, p.candidate, p.contexts);
  for (const key of names) {
    await assert.rejects(p.store.save(p.scope, 1, p.candidate, { ...p.contexts, [key]: "{" }));
    assert.deepEqual(p.store.read(p.scope), before);
  }
});
test("10 direct helper captures scope, all five requests and candidate before await; materializes once", async () => {
  const p = await setup();
  const expected = await p.analyzeLocalJointDraft(p.candidate, p.scope, p.contexts);
  materializations = 0;
  const pending = p.analyzeLocalJointDraft(p.candidate, p.scope, p.contexts);
  p.scope.studentId = "mutated";
  for (const k of names) p.contexts[k] = "{";
  p.candidate.blocks[4].json = "{}";
  assert.deepEqual(await pending, expected);
  assert.equal(materializations, 1);
});
test("11 save captures all five requests, candidate and scope; analyzes one materialization", async () => {
  const p = await setup(),
    scope = clone(p.scope),
    contexts = clone(p.contexts),
    candidate = clone(p.candidate);
  materializations = 0;
  const pending = p.store.save(p.scope, 0, p.candidate, p.contexts);
  p.scope.viewerId = "changed";
  p.scope.studentId = "changed";
  for (const k of names) p.contexts[k] = "{";
  p.candidate.blocks[4].json = "{}";
  assert.deepEqual(await pending, { revision: 1, candidate, contexts });
  assert.equal(materializations, 1);
  assert.deepEqual(p.store.read(scope).contexts, contexts);
  assert.equal(p.store.read(p.scope), null);
});
test("12 invalid revisions and concurrent CAS yield one complete winner", async () => {
  const p = await setup();
  for (const r of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER, "0"])
    await assert.rejects(p.store.save(p.scope, r, p.candidate, empty()));
  const rs = await Promise.allSettled([
    p.store.save(p.scope, 0, p.candidate, p.contexts),
    p.store.save(p.scope, 0, p.candidate, empty()),
  ]);
  assert.equal(rs.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(rs.filter((r) => r.status === "rejected").length, 1);
  assert.deepEqual(p.store.read(p.scope), rs.find((r) => r.status === "fulfilled").value);
});
test("13 wrong scope and unminted candidate reject; read isolates viewer and student", async () => {
  const p = await setup();
  for (const scope of [
    { ...p.scope, viewerId: "other" },
    { ...p.scope, studentId: "other" },
    { ...p.scope, viewerId: "" },
  ]) {
    await assert.rejects(p.analyzeLocalJointDraft(p.candidate, scope, empty()));
    await assert.rejects(p.store.save(scope, 0, p.candidate, empty()));
  }
  await assert.rejects(p.analyzeLocalJointDraft(clone(p.candidate), p.scope, empty()));
  await assert.rejects(p.store.save(p.scope, 0, clone(p.candidate), empty()));
  await p.store.save(p.scope, 0, p.candidate, empty());
  assert.equal(p.store.read({ ...p.scope, viewerId: "other" }), null);
  assert.equal(p.store.read({ ...p.scope, studentId: "other" }), null);
});
test("14 dispose clears existing data and blocks in-flight publication and revival", async () => {
  const p = await setup();
  await p.store.save(p.scope, 0, p.candidate, empty());
  const pending = p.store.save(p.scope, 1, p.candidate, p.contexts);
  p.store.dispose();
  await assert.rejects(pending);
  assert.equal(p.store.read(p.scope), null);
  p.store.dispose();
  await assert.rejects(p.store.save(p.scope, 0, p.candidate, empty()));
});
test("15 saved/read copies and derived result mutation cannot change private record", async () => {
  const p = await setup(),
    saved = await p.store.save(p.scope, 0, p.candidate, p.contexts),
    expected = clone(saved);
  saved.candidate.blocks[0].json = "bad";
  for (const k of names) saved.contexts[k] = null;
  const read = p.store.read(p.scope);
  read.candidate.seenBlocks.push("fake");
  read.contexts.narrativeJoint = "bad";
  const r = await p.analyzeLocalJointDraft(p.candidate, p.scope, p.contexts);
  r.narrativeJoint.joints.length = 0;
  assert.deepEqual(p.store.read(p.scope), expected);
  assert.equal(
    (await p.analyzeLocalJointDraft(p.candidate, p.scope, p.contexts)).narrativeJoint.joints.length,
    1,
  );
});
test("16 digest and commit microtasks observe complete old or new candidate/five-context pair", async () => {
  const p = await setup(),
    old = await p.store.save(p.scope, 0, p.candidate, empty());
  const next = await edit(p, "가상 수학 A·가상 수학 B: 수정된 가상 내용.");
  const original = crypto.subtle.digest;
  let reads = 0,
    bad = 0;
  const observe = () => {
    reads++;
    const r = p.store.read(p.scope);
    const wanted = r?.revision === 1 ? old : { revision: 2, candidate: next, contexts: p.contexts };
    if (JSON.stringify(r) !== JSON.stringify(wanted)) bad++;
  };
  crypto.subtle.digest = async function (...args) {
    const value = await original.apply(this, args);
    let n = 0;
    const tick = () => {
      observe();
      if (++n < 24) queueMicrotask(tick);
    };
    queueMicrotask(tick);
    return value;
  };
  try {
    await p.store.save(p.scope, 1, next, p.contexts);
    await Promise.resolve();
    observe();
    assert.ok(reads > 24);
    assert.equal(bad, 0);
    assert.equal(p.store.read(p.scope).revision, 2);
  } finally {
    crypto.subtle.digest = original;
    p.store.dispose();
  }
});
test("17 late link-analysis exception rolls back private staging without raw error leakage", async () => {
  const p = await setup(),
    old = await p.store.save(p.scope, 0, p.candidate, empty());
  const original = crypto.subtle.digest;
  let injected = false;
  crypto.subtle.digest = async function (...args) {
    if (
      new TextDecoder().decode(args[1]).startsWith("trace.narrative.joint.frame.links.context.v1\n")
    ) {
      injected = true;
      throw new Error("SYNTHETIC_DIGEST_FAILURE");
    }
    return original.apply(this, args);
  };
  try {
    await assert.rejects(p.store.save(p.scope, 1, p.candidate, p.contexts));
    assert.equal(injected, true);
    assert.deepEqual(p.store.read(p.scope), old);
  } finally {
    crypto.subtle.digest = original;
  }
});
test("18 edited candidate keeps stale requests storable without digest repair", async () => {
  const p = await setup(),
    next = await edit(p, "가상 수학 A·가상 수학 B: 수정된 가상 내용.");
  assert.equal(next.inputJson, p.candidate.inputJson);
  const saved = await p.store.save(p.scope, 0, next, p.contexts);
  assert.deepEqual(saved.contexts, p.contexts);
  const r = await p.analyzeLocalJointDraft(saved.candidate, p.scope, saved.contexts);
  hasIssue(r.narrative, "HINTS_STALE");
  hasIssue(r.narrativeJoint, "JOINT_BINDING_MISMATCH");
  hasIssue(r.narrativeLinks, "LINK_BINDING_MISMATCH");
  assert.deepEqual(r.narrativeJoint.joints, []);
  assert.deepEqual(r.narrativeLinks.chains, []);
  assert.deepEqual(r.sourceRecordMarkers, []);
});
test("19 null joint routes legacy frame links with accepted two-edge single-subject chain", async () => {
  const p = await setup(localJointContinuationFixture({ page: "next-page", root: "single" }));
  const link = clone(p.link);
  delete link.jointDigest;
  const c = { ...p.contexts, narrativeJoint: null, narrativeLinks: JSON.stringify(link) };
  const r = await p.analyzeLocalJointDraft(p.candidate, p.scope, c);
  assert.equal(r.narrativeJoint, null);
  assert.equal(r.narrativeLinks.mappingVersion, "TRACE-local-narrative-frame-links-1");
  assert.equal(r.narrativeLinks.coverage.acceptedLinks, 2);
  assert.equal(r.narrativeLinks.chains[0].segments.length, 3);
  assert.deepEqual(
    r.narrativeLinks,
    await linksApi.analyzeLocalNarrativeFrameLinks(p.input, c.narrative, c.narrativeLinks),
  );
  await p.store.save(p.scope, 0, p.candidate, c);
});
test("20 exact whole-cell marker is position/status only; base ambiguity is unchanged", async () => {
  const m = await api(),
    p = await markerFixture();
  const before = clone(p.candidate);
  const r = await m.analyzeLocalJointDraft(p.candidate, p.scope, {
    ...empty(),
    narrative: p.contexts.narrative,
  });
  assert.deepEqual(r.sourceRecordMarkers, markerExpected());
  assert.deepEqual(r.narrative, p.base);
  assert.deepEqual(p.candidate, before);
  assert.equal(r.narrative.narratives[0].subject.state, "ambiguous");
  assert.equal(r.narrative.narratives[0].bodyState, "value");
  assert.ok(!JSON.stringify(r.sourceRecordMarkers).includes(markerText));
});
test("21 marker rejects partial phrase, padding, newline, punctuation, NFD and anchored-body-only matches", async () => {
  const m = await api();
  for (const text of [
    "해당 사항 없음 추가",
    "앞 " + markerText,
    " " + markerText,
    markerText + " ",
    markerText + "\n",
    markerText + ".",
    markerText.normalize("NFD"),
    "",
  ]) {
    const p = await markerFixture(text);
    assert.deepEqual(
      (
        await m.analyzeLocalJointDraft(p.candidate, p.scope, {
          ...empty(),
          narrative: p.contexts.narrative,
        })
      ).sourceRecordMarkers,
      [],
    );
  }
  const p = await prepare(localJointNarrativeFixture({ title: "가상 수학 A:", body: markerText }));
  assert.equal(p.base.narratives[0].segments[0].text, markerText);
  assert.deepEqual(
    (await m.analyzeLocalJointDraft(p.candidate, p.scope, p.contexts)).sourceRecordMarkers,
    [],
  );
});
test("22 marker requires selected valid narrative profile, never header/unselected scanning", async () => {
  const m = await api(),
    p = await markerFixture();
  for (const c of [
    empty(),
    {
      ...empty(),
      narrative: JSON.stringify({ ...JSON.parse(p.contexts.narrative), blockKinds: {} }),
    },
  ])
    assert.deepEqual(
      (await m.analyzeLocalJointDraft(p.candidate, p.scope, c)).sourceRecordMarkers,
      [],
    );
  const f = localJointNarrativeFixture({ title: "", body: markerText });
  f.context.anchorHints = [];
  f.data.blocks[4].table.cells[0][0].text = "가상 미지원 표";
  const q = await prepare(f);
  assert.deepEqual(
    (
      await m.analyzeLocalJointDraft(q.candidate, q.scope, {
        ...empty(),
        narrative: q.contexts.narrative,
      })
    ).sourceRecordMarkers,
    [],
  );
});
test("23 stale bindings and rejected anchor hints suppress literal markers", async () => {
  const m = await api(),
    p = await markerFixture();
  for (const patch of [
    { parentDataDigest: "0".repeat(64) },
    { anchorHints: [{ blockId: "p1-b4", row: 1, col: 0, start: 0, end: 8 }] },
  ]) {
    const c = {
      ...empty(),
      narrative: JSON.stringify({ ...JSON.parse(p.contexts.narrative), ...patch }),
    };
    const base = await analyzeLocalNarratives(p.input, c.narrative);
    assert.ok(
      base.issues.some((i) => i.code !== "ANCHOR_HINT_MISSING"),
      "premise: explicit stale/rejected hint",
    );
    const r = await m.analyzeLocalJointDraft(p.candidate, p.scope, c);
    assert.deepEqual(r.sourceRecordMarkers, []);
    assert.deepEqual(r.narrative, base);
  }
});
test("24 edited marker appears only with caller-supplied fresh binding, original input remains unchanged", async () => {
  const m = await api(),
    p = await markerFixture("가상 본문"),
    next = await edit(p, markerText);
  assert.equal(next.inputJson, p.candidate.inputJson);
  const c = { ...empty(), narrative: p.contexts.narrative };
  assert.deepEqual((await m.analyzeLocalJointDraft(next, p.scope, c)).sourceRecordMarkers, []);
  const input = await materializeLocalAnalysisInput(next, p.scope);
  c.narrative = JSON.stringify({
    ...JSON.parse(c.narrative),
    parentDataDigest: await fingerprintLocalNarrativeInput(input),
  });
  assert.deepEqual(
    (await m.analyzeLocalJointDraft(next, p.scope, c)).sourceRecordMarkers,
    markerExpected(),
  );
});
test("25 caller-facing malformed-context errors do not expose raw strings or source text", async () => {
  const p = await setup(),
    secret = "SYNTHETIC_RAW_SENTINEL_DO_NOT_ECHO";
  for (const k of names) {
    const c = { ...p.contexts, [k]: '{"' + secret + '":' };
    for (const invoke of [
      () => p.analyzeLocalJointDraft(p.candidate, p.scope, c),
      () => p.store.save(p.scope, 0, p.candidate, c),
    ]) {
      await assert.rejects(invoke(), (e) => {
        const text = String(e.stack ?? e);
        assert.ok(!text.includes(secret));
        assert.ok(!text.includes(p.f.body));
        return true;
      });
    }
  }
  assert.equal(p.store.read(p.scope), null);
});
