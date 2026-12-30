// Public synthetic pretests. Missing export is API_ABSENT, not behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as links from "../lib/trace/record-extract/local-narrative-links.ts";
import {
  analyzeLocalNarratives,
  fingerprintLocalNarrativeInput,
} from "../lib/trace/record-extract/local-narrative.ts";
import { analyzeLocalJointNarratives } from "../lib/trace/record-extract/local-joint-narratives.ts";
import { localJointContinuationFixture } from "./fixtures/record-extract/local-joint-continuation-corpus.mjs";
const clone = (x) => structuredClone(x),
  edge = (from, to) => ({ from: clone(from), to: clone(to) });
const canonical = (v) =>
  JSON.stringify(v, (_k, c) =>
    c && typeof c === "object" && !Array.isArray(c)
      ? Object.fromEntries(
          Object.keys(c)
            .sort()
            .map((k) => [k, c[k]]),
        )
      : c,
  );
async function prepare(f = localJointContinuationFixture()) {
  const dataJson = JSON.stringify(f.data),
    ctx = { ...f.context, parentDataDigest: await fingerprintLocalNarrativeInput(dataJson) },
    narrativeContextJson = JSON.stringify(ctx),
    base = await analyzeLocalNarratives(dataJson, narrativeContextJson);
  const jointContext = {
      parentDataDigest: base.parentDataDigest,
      narrativeContextDigest: base.contextDigest,
      excludedCatalogueTables: clone(f.excludedCatalogueTables),
    },
    joint = await analyzeLocalJointNarratives(
      dataJson,
      narrativeContextJson,
      JSON.stringify(jointContext),
    );
  return {
    f,
    dataJson,
    narrativeContextJson,
    base,
    jointContext,
    joint,
    link: {
      parentDataDigest: base.parentDataDigest,
      narrativeContextDigest: base.contextDigest,
      jointDigest: joint.jointDigest,
      links: [
        edge(f.source.input, f.fragments[0].input),
        edge(f.fragments[0].input, f.fragments[1].input),
      ],
      pageFrameHints: f.frameIds.map((blockId) => ({
        blockId,
        profile: "kordoc-bottom-left-footer-1",
      })),
    },
  };
}
function api() {
  assert.equal(
    typeof links.analyzeLocalJointNarrativeFrameLinks,
    "function",
    "API_ABSENT: analyzeLocalJointNarrativeFrameLinks; not behavioral RED",
  );
  return links.analyzeLocalJointNarrativeFrameLinks;
}
async function run(p) {
  const out = await api()(
    p.dataJson,
    p.narrativeContextJson,
    JSON.stringify(p.jointContext),
    JSON.stringify(p.link),
  );
  assert.equal(out.kind, "trace.local-joint-narrative-frame-links-unverified");
  assert.equal(out.mappingVersion, "TRACE-local-joint-narrative-frame-links-1");
  assert.equal(out.identity, "unknown");
  assert.equal(out.sourceVerification, "unverified");
  assert.equal(out.jointDigest, p.joint.jointDigest);
  assert.equal(out.jointMappingVersion, p.joint.mappingVersion);
  assert.equal(out.jointContextDigest, p.joint.jointContextDigest);
  assert.equal(out.coverage.scope, "requested-joint-aware-narrative-links-only");
  assert.equal(out.coverage.requestedLinks, p.link.links.length);
  assert.equal(out.coverage.acceptedLinks + out.coverage.rejectedLinks, p.link.links.length);
  assert.deepEqual(await analyzeLocalNarratives(p.dataJson, p.narrativeContextJson), p.base);
  for (const c of out.chains) {
    assert.deepEqual(c.root, c.members[0]);
    assert.equal(c.segments.length, c.members.length);
    assert.equal(c.association.verification, "unverified");
    c.segments.forEach((s, i) => {
      assert.deepEqual(s.input, c.members[i]);
      const r = s.input,
        b = p.f.data.blocks[Number(r.blockId.split("-b")[1])];
      assert.equal(s.text, b.table.cells[r.row][r.col].text.slice(r.start, r.end));
    });
    assert.ok(["single", "joint"].includes(c.rootAttribution.kind));
    assert.ok(Number.isSafeInteger(c.rootAttribution.narrativeIndex));
    if (c.rootAttribution.kind === "joint") {
      const j = p.joint.joints[c.rootAttribution.jointIndex];
      assert.ok(j);
      assert.equal(c.rootAttribution.narrativeIndex, j.narrativeIndex);
      assert.deepEqual(c.root, j.segment.input);
    } else assert.equal(p.base.narratives[c.rootAttribution.narrativeIndex].subject.state, "value");
  }
  return out;
}
function accepted(e, p) {
  assert.equal(e.coverage.acceptedLinks, p.link.links.length);
  assert.equal(e.coverage.rejectedLinks, 0);
  assert.equal(e.coverage.state, "complete");
  assert.deepEqual(e.issues, []);
}
function rejected(e, p, code) {
  assert.deepEqual(e.chains, []);
  assert.deepEqual(e.skippedInputs, []);
  assert.equal(e.coverage.acceptedLinks, 0);
  assert.equal(e.coverage.rejectedLinks, p.link.links.length);
  assert.equal(e.issues.length, 1);
  if (code) assert.equal(e.issues[0].code, code);
  assert.ok(Object.keys(e.issues[0]).every((k) => ["code", "linkIndex"].includes(k)));
}
async function recomputeJoint(p) {
  p.joint = await analyzeLocalJointNarratives(
    p.dataJson,
    p.narrativeContextJson,
    JSON.stringify(p.jointContext),
  );
  p.link.jointDigest = p.joint.jointDigest;
}
const c = (text) => ({ text, rowSpan: 1, colSpan: 1 });
function appendRoot(f, title) {
  const page = f.data.blocks.at(-1).pageNumber,
    id = "p" + page + "-b" + f.data.blocks.length,
    text = title + " 가상 별도 본문.";
  f.data.blocks.push({
    type: "table",
    pageNumber: page,
    table: { rows: 2, cols: 1, cells: [[c("과목/세부능력및특기사항")], [c(text)]] },
  });
  f.context.blockKinds[id] = "subject";
  f.context.anchorHints.push({ blockId: id, row: 1, col: 0, start: 0, end: title.length });
  const source = { blockId: id, row: 1, col: 0, start: title.length, end: text.length },
    targetId = "p" + page + "-b" + f.data.blocks.length,
    tail = " 가상 별도 후속.";
  f.data.blocks.push({
    type: "table",
    pageNumber: page,
    table: { rows: 2, cols: 1, cells: [[c("과목/세부능력및특기사항")], [c(tail)]] },
  });
  f.context.blockKinds[targetId] = "subject";
  return edge(source, { blockId: targetId, row: 1, col: 0, start: 0, end: tail.length });
}
test("joint-link fixture establishes current scalar ambiguity and absent old root", async () => {
  const p = await prepare();
  assert.equal(p.joint.joints.length, 1);
  assert.equal(p.base.narratives[0].subject.state, "ambiguous");
  assert.equal(p.base.narratives[0].association.rule, "caller-offset-anchor");
  const { jointDigest, ...old } = p.link;
  void jointDigest;
  assert.equal(
    (
      await links.analyzeLocalNarrativeFrameLinks(
        p.dataJson,
        p.narrativeContextJson,
        JSON.stringify(old),
      )
    ).issues[0].code,
    "LINK_ROOT_MISSING",
  );
});
test("joint-link exact same-page chain preserves NFD emoji CRLF and two-subject attribution", async () => {
  const p = await prepare(),
    e = await run(p);
  accepted(e, p);
  assert.equal(e.chains.length, 1);
  assert.deepEqual(e.chains[0].rootAttribution, {
    kind: "joint",
    narrativeIndex: 0,
    jointIndex: 0,
  });
  assert.deepEqual(
    e.chains[0].segments.map((s) => s.text),
    [p.f.body, ...p.f.fragments.map((f) => f.text)],
  );
  assert.ok(!Object.hasOwn(e.chains[0], "subjects"));
});
test("joint-link same footer needs independent catalogue and frame declarations", async () => {
  const p = await prepare(localJointContinuationFixture({ page: "next-page" }));
  assert.equal(p.joint.joints.length, 1);
  const e = await run(p);
  accepted(e, p);
  assert.deepEqual(
    e.skippedInputs,
    p.f.frameIds.map((blockId) => ({ blockId })),
  );
});
test("joint-link catalogue exclusion alone never grants frame passage", async () => {
  const p = await prepare(localJointContinuationFixture({ page: "next-page" }));
  p.link.pageFrameHints = [];
  rejected(await run(p), p, "LINK_INTERVENING_CONTENT");
});
test("joint-link frame declaration alone never repairs unaccounted catalogue root", async () => {
  const p = await prepare(localJointContinuationFixture({ page: "next-page" }));
  p.jointContext.excludedCatalogueTables = [];
  await recomputeJoint(p);
  assert.equal(p.joint.joints.length, 0);
  rejected(await run(p), p, "LINK_ROOT_MISSING");
});
test("joint-link multiple mixed single and joint chains publish correct independent indices", async () => {
  const f = localJointContinuationFixture(),
    extra = appendRoot(f, "가상 수학 A:"),
    p = await prepare(f);
  p.link.links.push(extra);
  const e = await run(p);
  accepted(e, p);
  assert.deepEqual(
    e.chains.map((c) => c.rootAttribution.kind),
    ["joint", "single"],
  );
  assert.deepEqual(
    e.chains.map((c) => c.rootAttribution.narrativeIndex),
    [0, 3],
  );
});
test("joint-link multiple joint roots retain original order and no global one-candidate gate", async () => {
  const f = localJointContinuationFixture(),
    extra = appendRoot(f, "가상 수학 A·가상 수학 B:"),
    p = await prepare(f);
  p.link.links.push(extra);
  const e = await run(p);
  accepted(e, p);
  assert.deepEqual(
    e.chains.map((c) => c.rootAttribution.jointIndex),
    [0, 1],
  );
});
test("joint-link single root payload stays equal to frame engine except attribution", async () => {
  const p = await prepare(localJointContinuationFixture({ root: "single" })),
    e = await run(p);
  accepted(e, p);
  const { jointDigest, ...old } = p.link;
  void jointDigest;
  const baseline = await links.analyzeLocalNarrativeFrameLinks(
    p.dataJson,
    p.narrativeContextJson,
    JSON.stringify(old),
  );
  assert.deepEqual(
    e.chains.map(({ rootAttribution, ...c }) => {
      void rootAttribution;
      return c;
    }),
    baseline.chains,
  );
  assert.equal(e.chains[0].rootAttribution.kind, "single");
});
test("joint-link unresolved or absent pair cannot become root", async () => {
  for (const label of ["가상 미등록 Z:", "가상 수학 A·가상 미등록 Z:"]) {
    const f = localJointContinuationFixture();
    f.data.blocks[4].table.cells[1][0].text = label + f.body;
    f.context.anchorHints = [{ ...f.context.anchorHints[0], end: label.length }];
    f.source.input = { ...f.source.input, start: label.length, end: label.length + f.body.length };
    const p = await prepare(f);
    assert.equal(p.joint.joints.length, 0);
    rejected(await run(p), p, "LINK_ROOT_MISSING");
  }
});
test("joint-link accepted and rejected joint anchors cannot be absorbed as followers", async () => {
  for (const label of ["가상 수학 A·가상 수학 B:", "가상 수학 A·가상 미등록 Z:"]) {
    const f = localJointContinuationFixture(),
      id = f.fragments[0].input.blockId,
      text = label + " 가상 새 제목 본문.";
    f.data.blocks[5].table.cells[1][0].text = text;
    f.context.anchorHints.push({ blockId: id, row: 1, col: 0, start: 0, end: label.length });
    const p = await prepare(f);
    p.link.links = [
      edge(f.source.input, { blockId: id, row: 1, col: 0, start: label.length, end: text.length }),
    ];
    rejected(await run(p), p, "LINK_ENDPOINT_UNSUPPORTED");
  }
});
test("joint-link exact prefix before new joint title remains eligible only as prefix", async () => {
  const f = localJointContinuationFixture(),
    id = f.fragments[0].input.blockId,
    prefix = " 가상 앞쪽 이어짐.\r\n",
    label = "가상 수학 A·가상 수학 B:",
    text = prefix + label + " 가상 별도제목 본문.";
  f.data.blocks[5].table.cells[1][0].text = text;
  f.context.anchorHints.push({
    blockId: id,
    row: 1,
    col: 0,
    start: prefix.length,
    end: prefix.length + label.length,
  });
  const p = await prepare(f);
  p.link.links = [
    edge(f.source.input, { blockId: id, row: 1, col: 0, start: 0, end: prefix.length }),
  ];
  const e = await run(p);
  accepted(e, p);
  assert.equal(e.chains[0].segments[1].text, prefix);
});
test("joint-link digest mismatch never rebinds request", async () => {
  const p = await prepare();
  p.link.jointDigest = "0".repeat(64);
  rejected(await run(p), p, "LINK_JOINT_DIGEST_MISMATCH");
});
test("joint-link global joint defect rejects even a valid scalar root request", async () => {
  const p = await prepare(localJointContinuationFixture({ root: "single" }));
  p.jointContext.parentDataDigest = "0".repeat(64);
  await recomputeJoint(p);
  rejected(await run(p), p, "LINK_JOINT_INVALID");
});
test("joint-link parent binding error precedes joint digest mismatch", async () => {
  const p = await prepare();
  p.link.parentDataDigest = "0".repeat(64);
  p.link.jointDigest = "0".repeat(64);
  rejected(await run(p), p, "LINK_BINDING_MISMATCH");
});
test("joint-link digest mismatch precedes empty request", async () => {
  const p = await prepare();
  p.link.links = [];
  p.link.jointDigest = "0".repeat(64);
  rejected(await run(p), p, "LINK_JOINT_DIGEST_MISMATCH");
});
test("joint-link valid empty request remains partial with no output", async () => {
  const p = await prepare();
  p.link.links = [];
  rejected(await run(p), p, "LINK_INPUT_NOT_FOUND");
});
test("joint-link fixed mode rejects undefined or numeric joint context", async () => {
  const p = await prepare(localJointContinuationFixture({ root: "single" }));
  for (const value of [undefined, 12])
    await assert.rejects(
      api()(p.dataJson, p.narrativeContextJson, value, JSON.stringify(p.link)),
      (e) => e instanceof TypeError && e.message === "INPUT_STRING",
    );
});
test("joint-link malformed base throws before malformed joint context", async () => {
  const p = await prepare();
  let message;
  try {
    await analyzeLocalNarratives("no-json", p.narrativeContextJson);
  } catch (e) {
    message = e.message;
  }
  await assert.rejects(
    api()("no-json", p.narrativeContextJson, "no-json", JSON.stringify(p.link)),
    (e) => e.message === message,
  );
});
test("joint-link raw duplicate request keys and extra envelope objects are rejected", async () => {
  const p = await prepare();
  const text = JSON.stringify(p.link).replace("{", '{"jointDigest":"' + "0".repeat(64) + '",');
  await assert.rejects(
    api()(p.dataJson, p.narrativeContextJson, JSON.stringify(p.jointContext), text),
    /CONTEXT_DUPLICATE_KEY/u,
  );
  await assert.rejects(
    api()(
      p.dataJson,
      p.narrativeContextJson,
      JSON.stringify(p.jointContext),
      JSON.stringify({ ...p.link, jointEnvelope: p.joint }),
    ),
    /LINK_CONTEXT_INVALID/u,
  );
});
test("joint-link schema bytes edge count and frame count caps remain fixed", async () => {
  const p = await prepare();
  await assert.rejects(
    api()(p.dataJson, p.narrativeContextJson, JSON.stringify(p.jointContext), " ".repeat(65537)),
    /ROOT_LIMIT_EXCEEDED/u,
  );
  p.link.links = Array.from({ length: 129 }, () => p.link.links[0]);
  await assert.rejects(run(p), /LINK_LIMIT_EXCEEDED/u);
  p.link.links = [];
  p.link.pageFrameHints = Array.from({ length: 257 }, () => ({
    blockId: "p1-b9",
    profile: "kordoc-bottom-left-footer-1",
  }));
  await assert.rejects(run(p), /FRAME_CONTEXT_INVALID/u);
});
test("joint-link later unsupported edge leaves no chains or skipped frames", async () => {
  const p = await prepare(localJointContinuationFixture({ page: "next-page" }));
  p.link.links.push(edge(p.f.fragments[1].input, p.f.source.input));
  rejected(await run(p), p, "LINK_ENDPOINT_UNSUPPORTED");
});
test("joint-link duplicate or unused frame hint rejects whole request", async () => {
  const p = await prepare(localJointContinuationFixture({ page: "next-page" }));
  p.link.pageFrameHints.push(clone(p.link.pageFrameHints[0]));
  rejected(await run(p), p, "FRAME_HINT_INVALID");
  const q = await prepare();
  q.link.pageFrameHints = [{ blockId: "p1-b0", profile: "kordoc-bottom-left-footer-1" }];
  rejected(await run(q), q, "FRAME_HINT_UNUSED");
});
test("joint-link digest independently binds actual joint version and normalized default hints", async () => {
  const p = await prepare(),
    a = await run(p);
  delete p.link.pageFrameHints;
  const b = await run(p);
  assert.equal(a.linkContextDigest, b.linkContextDigest);
  const expected = createHash("sha256")
    .update(
      "trace.narrative.joint.frame.links.context.v1\n" +
        canonical({
          mappingVersion: "TRACE-local-joint-narrative-frame-links-1",
          baseMappingVersion: p.base.mappingVersion,
          baseCatalogueVersion: p.base.catalogueVersion,
          jointMappingVersion: p.joint.mappingVersion,
          jointDigest: p.joint.jointDigest,
          context: { ...p.link, pageFrameHints: [] },
        }),
    )
    .digest("hex");
  assert.equal(a.linkContextDigest, expected);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});
test("joint-link old public APIs reject new joint digest key", async () => {
  const p = await prepare(),
    { pageFrameHints, ...input } = p.link;
  void pageFrameHints;
  for (const fn of [links.analyzeLocalNarrativeLinks, links.analyzeLocalNarrativeFrameLinks])
    await assert.rejects(
      fn(p.dataJson, p.narrativeContextJson, JSON.stringify(input)),
      /LINK_CONTEXT_INVALID/u,
    );
  api();
});

function insertGap(f, blocks) {
  const at = 5,
    n = blocks.length;
  f.data.blocks.splice(at, 0, ...blocks.map((b) => ({ pageNumber: 1, ...b })));
  const moves = f.fragments.map((fragment) => ({ fragment, old: fragment.input.blockId }));
  // Delete all originals before inserting destinations; a destination may be another old ID.
  for (const { old } of moves) delete f.context.blockKinds[old];
  for (const { fragment, old } of moves) {
    fragment.input.blockId = "p1-b" + (Number(old.split("-b")[1]) + n);
    f.context.blockKinds[fragment.input.blockId] = "subject";
  }
  assert.ok(
    f.fragments.every((fragment) => f.context.blockKinds[fragment.input.blockId] === "subject"),
  );
  return blocks.map((_b, i) => "p1-b" + (at + i));
}
test("joint-link strict grade section and unknown-content barriers remain", async () => {
  for (const [blocks, code] of [
    [[{ type: "heading", text: "[2학년]" }], "LINK_SCOPE_BOUNDARY"],
    [
      [
        { type: "heading", text: "7. 교과학습발달상황" },
        { type: "paragraph", text: "[1학년]" },
      ],
      "LINK_SCOPE_BOUNDARY",
    ],
    [[{ type: "unknown", text: "가상 내용" }], "LINK_INTERVENING_CONTENT"],
  ]) {
    const f = localJointContinuationFixture();
    insertGap(f, blocks);
    const p = await prepare(f);
    rejected(await run(p), p, code);
  }
});
test("joint-link declared noncatalogue content table remains an intervening barrier", async () => {
  const f = localJointContinuationFixture(),
    [id] = insertGap(f, [
      { type: "table", table: { rows: 1, cols: 1, cells: [[c("가상 별도 내용")]] } },
    ]);
  f.excludedCatalogueTables = [{ blockId: id, reason: "caller-non-catalogue-unverified" }];
  const p = await prepare(f);
  assert.equal(p.joint.joints.length, 1);
  rejected(await run(p), p, "LINK_INTERVENING_CONTENT");
});
test("joint-link local failure elsewhere preserves good root but included bad chain rejects atomically", async () => {
  const f = localJointContinuationFixture(),
    bad = appendRoot(f, "가상 수학 A·가상 과학 C:"),
    p = await prepare(f);
  assert.equal(p.joint.joints.length, 1);
  assert.ok(p.joint.issues.some((i) => i.narrativeIndex !== null));
  accepted(await run(p), p);
  p.link.links.push(bad);
  rejected(await run(p), p, "LINK_ROOT_MISSING");
});
test("joint-link 32 members accepted and 33 throws without weakening chain cap", async () => {
  for (const count of [31, 32]) {
    const f = localJointContinuationFixture();
    f.data.blocks.length = 5;
    f.context.blockKinds = { "p1-b4": "subject" };
    f.fragments = [];
    for (let i = 0; i < count; i++) {
      const id = "p1-b" + f.data.blocks.length,
        text = " 가상 순서 " + i;
      f.data.blocks.push({
        type: "table",
        pageNumber: 1,
        table: { rows: 2, cols: 1, cells: [[c("과목/세부능력및특기사항")], [c(text)]] },
      });
      f.context.blockKinds[id] = "subject";
      f.fragments.push({
        input: { blockId: id, row: 1, col: 0, start: 0, end: text.length },
        text,
      });
    }
    const p = await prepare(f),
      nodes = [f.source, ...f.fragments];
    p.link.links = nodes.slice(0, -1).map((x, i) => edge(x.input, nodes[i + 1].input));
    if (count === 31) {
      const e = await run(p);
      accepted(e, p);
      assert.equal(e.chains[0].members.length, 32);
    } else await assert.rejects(run(p), /LINK_CHAIN_LIMIT_EXCEEDED/u);
  }
});
test("joint-link 128 edges reach semantic validation while 129 is structural refusal", async () => {
  const p = await prepare(),
    first = clone(p.link.links[0]);
  p.link.links = Array.from({ length: 128 }, () => clone(first));
  rejected(await run(p), p, "LINK_DEGREE_CONFLICT");
  p.link.links.push(first);
  await assert.rejects(run(p), /LINK_LIMIT_EXCEEDED/u);
});

test("joint-link stale base precedes joint checks without silent binding repair", async () => {
  const p = await prepare();
  p.narrativeContextJson = JSON.stringify({
    ...JSON.parse(p.narrativeContextJson),
    parentDataDigest: "0".repeat(64),
  });
  p.base = await analyzeLocalNarratives(p.dataJson, p.narrativeContextJson);
  p.jointContext.narrativeContextDigest = p.base.contextDigest;
  p.link.narrativeContextDigest = p.base.contextDigest;
  await recomputeJoint(p);
  rejected(await run(p), p, "LINK_BASE_STALE");
});
test("joint-link malformed joint-context schema throws before semantic binding", async () => {
  const p = await prepare();
  await assert.rejects(
    api()(
      p.dataJson,
      p.narrativeContextJson,
      JSON.stringify({ ...p.jointContext, unexpected: true }),
      JSON.stringify(p.link),
    ),
    /JOINT_CONTEXT_INVALID/u,
  );
});
test("joint-link footer bounds remain enforced with valid catalogue exclusion", async () => {
  const f = localJointContinuationFixture({ page: "next-page" });
  f.data.blocks[5].bbox.y = 61;
  const p = await prepare(f);
  assert.equal(p.joint.joints.length, 1);
  rejected(await run(p), p, "FRAME_UNSUPPORTED");
});
test("joint-link source body overlap remains enforced with valid catalogue exclusion", async () => {
  const f = localJointContinuationFixture({ page: "next-page" });
  f.data.blocks[4].bbox.y = 34;
  const p = await prepare(f);
  assert.equal(p.joint.joints.length, 1);
  rejected(await run(p), p, "FRAME_BODY_OVERLAP");
});
test("joint-link source to third page remains outside adjacent-page contract", async () => {
  const f = localJointContinuationFixture({ page: "next-page" });
  f.data.pageCount = 3;
  f.data.pages.push({ pageNumber: 3, markdown: "공개 가상 세번째 쪽" });
  const ids = f.fragments.map((x) => x.input.blockId);
  for (const id of ids) delete f.context.blockKinds[id];
  for (const fragment of f.fragments) {
    const index = Number(fragment.input.blockId.split("-b")[1]),
      id = "p3-b" + index;
    fragment.input.blockId = id;
    f.context.blockKinds[id] = "subject";
    f.data.blocks[index].pageNumber = 3;
    f.data.blocks[index].bbox.page = 3;
  }
  const p = await prepare(f);
  assert.equal(p.joint.joints.length, 1);
  rejected(await run(p), p, "LINK_PAGE_BOUNDARY");
});
