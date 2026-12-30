// Additional public synthetic boundary regressions, not an independent behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";
import { localNarrativeLinkFixture } from "./fixtures/record-extract/local-narrative-link-corpus.mjs";
import {
  analyzeLocalNarratives,
  fingerprintLocalNarrativeInput,
} from "../lib/trace/record-extract/local-narrative.ts";
import { analyzeLocalNarrativeLinks } from "../lib/trace/record-extract/local-narrative-links.ts";
const clone = (v) => structuredClone(v);
const edge = (from, to) => ({ from: clone(from), to: clone(to) });
async function prepare(f = localNarrativeLinkFixture()) {
  const data = JSON.stringify(f.data);
  const context = JSON.stringify({
    ...f.context,
    parentDataDigest: await fingerprintLocalNarrativeInput(data),
  });
  const base = await analyzeLocalNarratives(data, context);
  return {
    f,
    data,
    context,
    base,
    binding: {
      parentDataDigest: base.parentDataDigest,
      narrativeContextDigest: base.contextDigest,
    },
  };
}
const run = (p, links) =>
  analyzeLocalNarrativeLinks(p.data, p.context, JSON.stringify({ ...p.binding, links }));
function entry(p, expected) {
  const n = p.base.narratives.find((n) =>
    n.segments.some((s) => JSON.stringify(s.input) === JSON.stringify(expected.input)),
  );
  assert.ok(n, "PREMISE: exact expected full segment exists");
  assert.equal(n.bodyState, "value");
  assert.equal(n.grade.state, "value");
  const segment = n.segments.find(
    (s) => JSON.stringify(s.input) === JSON.stringify(expected.input),
  );
  assert.equal(segment.text, expected.text);
  return n;
}
function rejected(result, count) {
  assert.deepEqual(result.chains, []);
  assert.equal(result.coverage.state, "partial");
  assert.equal(result.coverage.requestedLinks, count);
  assert.equal(result.coverage.acceptedLinks, 0);
  assert.equal(result.coverage.rejectedLinks, count);
  assert.equal(result.issues.length, 1);
}
test("merge of distinct existing endpoints rejects at the second incoming edge", async () => {
  const p = await prepare();
  assert.equal(entry(p, p.f.source).association.rule, "caller-offset-anchor");
  for (const f of p.f.fragments) assert.equal(entry(p, f).association.rule, "unresolved");
  assert.equal(
    (
      await run(p, [
        edge(p.f.source.input, p.f.fragments[0].input),
        edge(p.f.fragments[0].input, p.f.fragments[1].input),
      ])
    ).coverage.state,
    "complete",
  );
  const result = await run(p, [
    edge(p.f.fragments[0].input, p.f.fragments[1].input),
    edge(p.f.source.input, p.f.fragments[1].input),
  ]);
  rejected(result, 2);
  assert.deepEqual(result.issues, [{ code: "LINK_DEGREE_CONFLICT", linkIndex: 1 }]);
});
test("a failing second independent chain publishes neither chain", async () => {
  const f = localNarrativeLinkFixture();
  const secondRootBlock = clone(f.data.blocks[4]);
  const secondRootId = `p1-b${f.data.blocks.length}`;
  f.data.blocks.push(secondRootBlock);
  f.context.blockKinds[secondRootId] = "subject";
  const rootHints = f.context.anchorHints.filter((h) => h.blockId === f.source.input.blockId);
  f.context.anchorHints.push(...rootHints.map((h) => ({ ...h, blockId: secondRootId })));
  const secondRoot = { input: { ...f.source.input, blockId: secondRootId }, text: f.source.text };
  const secondFollowerId = `p1-b${f.data.blocks.length}`;
  f.data.blocks.push(clone(f.data.blocks[5]));
  f.context.blockKinds[secondFollowerId] = "subject";
  const secondFollower = {
    input: { ...f.fragments[0].input, blockId: secondFollowerId },
    text: f.fragments[0].text,
  };
  const p = await prepare(f);
  assert.equal(entry(p, secondRoot).association.rule, "caller-offset-anchor");
  assert.equal(entry(p, secondFollower).association.rule, "unresolved");
  const links = [
    edge(f.source.input, f.fragments[0].input),
    edge(secondRoot.input, secondFollower.input),
  ];
  const valid = await run(p, links);
  assert.equal(
    valid.coverage.state,
    "complete",
    "PREMISE: both independent chains are valid together",
  );
  assert.equal(valid.chains.length, 2);
  links[1].to.end--;
  const result = await run(p, links);
  rejected(result, 2);
  assert.deepEqual(result.issues, [{ code: "LINK_ENDPOINT_UNSUPPORTED", linkIndex: 1 }]);
});
test("nonexistent-block hint globally cancels anchors and cannot preserve an earlier chain", async () => {
  const f = localNarrativeLinkFixture();
  const before = await prepare(f);
  entry(before, f.source);
  const links = [edge(f.source.input, f.fragments[0].input)];
  assert.equal(
    (await run(before, links)).coverage.state,
    "complete",
    "PREMISE: chain works before invalid global hint",
  );
  f.context.anchorHints.push({ blockId: "p1-b999", row: 1, col: 0, start: 0, end: 1 });
  const p = await prepare(f);
  assert.ok(
    p.base.issues.some((i) => i.code === "HINT_REJECTED"),
    "PREMISE: base rejects the nonexistent-block hint",
  );
  assert.equal(
    p.base.narratives.some((n) => n.association.rule === "caller-offset-anchor"),
    false,
    "PREMISE: global cancellation removes all roots",
  );
  const result = await run(p, links);
  rejected(result, 1);
  assert.ok(["LINK_ENDPOINT_UNSUPPORTED", "LINK_ROOT_MISSING"].includes(result.issues[0].code));
  assert.equal(result.issues[0].linkIndex, 0);
});
