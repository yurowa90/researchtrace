// Public synthetic reachable-shape smoke tests. No wall-clock thresholds.
import test from "node:test";
import assert from "node:assert/strict";
import { localNarrativeFixture } from "./fixtures/record-extract/local-narrative-corpus.mjs";
import {
  analyzeLocalNarratives,
  fingerprintLocalNarrativeInput,
} from "../lib/trace/record-extract/local-narrative.ts";
import { analyzeLocalNarrativeLinks } from "../lib/trace/record-extract/local-narrative-links.ts";

const cell = (text) => ({ text, rowSpan: 1, colSpan: 1 });
async function prepare() {
  const original = localNarrativeFixture();
  const data = original.data;
  data.blocks.length = 4;
  const context = { ...original.proposedContext, blockKinds: {}, anchorHints: [] };
  const first = [],
    last = [];
  for (let i = 0; i < 64; i++) {
    const blockId = `p1-b${data.blocks.length}`;
    const prefix = `가상 미귀속 앞 조각 ${i}. 🧪\r\n`;
    let text = prefix;
    let lastBodyStart;
    for (let a = 0; a < 4; a++) {
      const title = `(1학기) 가상 수학 ${a % 2 ? "B" : "A"}:`;
      const start = text.length;
      text += title;
      lastBodyStart = text.length;
      context.anchorHints.push({ blockId, row: 1, col: 0, start, end: text.length });
      text += ` ${`가상 결과 ${i}/${a}를 성찰함.`.normalize("NFD")}\r\n`;
    }
    data.blocks.push({
      type: "table",
      pageNumber: 1,
      table: {
        rows: 2,
        cols: 1,
        cells: [[cell("과목/세부능력및특기사항")], [cell(text)]],
      },
    });
    context.blockKinds[blockId] = "subject";
    first.push({ input: { blockId, row: 1, col: 0, start: 0, end: prefix.length }, text: prefix });
    last.push({
      input: { blockId, row: 1, col: 0, start: lastBodyStart, end: text.length },
      text: text.slice(lastBodyStart),
    });
  }
  const dataJson = JSON.stringify(data);
  context.parentDataDigest = await fingerprintLocalNarrativeInput(dataJson);
  const narrativeContextJson = JSON.stringify(context);
  const base = await analyzeLocalNarratives(dataJson, narrativeContextJson);
  assert.equal(Object.keys(context.blockKinds).length, 64);
  assert.equal(context.anchorHints.length, 256);
  assert.equal(base.narratives.length, 320, "PREMISE: 64 tables times prefix plus four anchors");
  assert.equal(base.narratives.flatMap((n) => n.segments).length, 320);
  assert.equal(base.coverage.associatedEntries, 256);
  assert.equal(base.coverage.unassignedEntries, 64);
  assert.equal(base.issues.filter((i) => i.code !== "ANCHOR_HINT_MISSING").length, 0);
  for (const expected of [...first, ...last]) {
    const n = base.narratives.find((n) =>
      n.segments.some(
        (s) => s.input.blockId === expected.input.blockId && s.input.start === expected.input.start,
      ),
    );
    assert.ok(n);
    assert.deepEqual(n.segments, [expected]);
  }
  const links = last.slice(0, -1).map((from, i) => ({ from: from.input, to: first[i + 1].input }));
  return {
    dataJson,
    narrativeContextJson,
    base,
    first,
    last,
    link: {
      parentDataDigest: base.parentDataDigest,
      narrativeContextDigest: base.contextDigest,
      links,
    },
  };
}
const run = (p) =>
  analyzeLocalNarrativeLinks(p.dataJson, p.narrativeContextJson, JSON.stringify(p.link));

test("reachable 320-segment shape preserves 63 independent raw-slice continuations", async () => {
  const p = await prepare(),
    before = JSON.stringify(p.base);
  const e = await run(p);
  assert.equal(e.coverage.state, "complete");
  assert.deepEqual(e.issues, []);
  assert.equal(e.coverage.requestedLinks, 63);
  assert.equal(e.coverage.acceptedLinks, 63);
  assert.equal(e.coverage.rejectedLinks, 0);
  assert.equal(e.chains.length, 63);
  for (const [i, chain] of e.chains.entries()) {
    assert.deepEqual(chain.members, [p.last[i].input, p.first[i + 1].input]);
    assert.deepEqual(chain.segments, [p.last[i], p.first[i + 1]]);
    assert.deepEqual(chain.root, p.last[i].input);
    assert.deepEqual(chain.association, {
      rule: "caller-location-continuation",
      verification: "unverified",
    });
  }
  assert.equal(
    JSON.stringify(await analyzeLocalNarratives(p.dataJson, p.narrativeContextJson)),
    before,
  );
});

test("128 requested edges allow structure but reject duplicates atomically; 129 throws", async () => {
  const p = await prepare();
  const duplicate = structuredClone(p.link.links[0]);
  p.link.links.push(...Array.from({ length: 65 }, () => structuredClone(duplicate)));
  assert.equal(p.link.links.length, 128);
  assert.ok(new TextEncoder().encode(JSON.stringify(p.link)).byteLength < 65536);
  const e = await run(p);
  assert.deepEqual(e.chains, []);
  assert.equal(e.coverage.state, "partial");
  assert.equal(e.coverage.requestedLinks, 128);
  assert.equal(e.coverage.acceptedLinks, 0);
  assert.equal(e.coverage.rejectedLinks, 128);
  assert.deepEqual(e.issues, [{ code: "LINK_DEGREE_CONFLICT", linkIndex: 63 }]);
  p.link.links.push(structuredClone(duplicate));
  assert.equal(p.link.links.length, 129);
  await assert.rejects(run(p), (error) => /^[A-Z][A-Z0-9_]*$/.test(error.message));
});
