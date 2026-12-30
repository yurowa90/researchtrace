// Independent public synthetic pretests. API_ABSENT is a missing premise, not behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { localNarrativeLinkFixture } from "./fixtures/record-extract/local-narrative-link-corpus.mjs";
import {
  analyzeLocalNarratives,
  fingerprintLocalNarrativeInput,
} from "../lib/trace/record-extract/local-narrative.ts";

const clone = (v) => JSON.parse(JSON.stringify(v));
const keys = (v, expected) => assert.deepEqual(Object.keys(v).sort(), [...expected].sort());
const canonical = (v) =>
  JSON.stringify(v, (_k, child) =>
    child && typeof child === "object" && !Array.isArray(child)
      ? Object.fromEntries(
          Object.keys(child)
            .sort()
            .map((k) => [k, child[k]]),
        )
      : child,
  );
const edge = (from, to) => ({ from: clone(from), to: clone(to) });
const fullLinks = (f) => [
  edge(f.source.input, f.fragments[0].input),
  edge(f.fragments[0].input, f.fragments[1].input),
];
async function api() {
  let m;
  try {
    m = await import("../lib/trace/record-extract/local-narrative-links.ts");
  } catch (e) {
    if (e.code === "ERR_MODULE_NOT_FOUND" && e.message.includes("/local-narrative-links.ts"))
      assert.fail("API_ABSENT: local-narrative-links.ts; not behavioral RED");
    throw e;
  }
  assert.equal(
    typeof m.analyzeLocalNarrativeLinks,
    "function",
    "API_ABSENT: analyzeLocalNarrativeLinks; not behavioral RED",
  );
  return m.analyzeLocalNarrativeLinks;
}
async function prepare(f = localNarrativeLinkFixture()) {
  const dataJson = JSON.stringify(f.data);
  const context = {
    ...f.context,
    parentDataDigest: await fingerprintLocalNarrativeInput(dataJson),
  };
  const narrativeContextJson = JSON.stringify(context);
  const base = await analyzeLocalNarratives(dataJson, narrativeContextJson);
  return {
    f,
    dataJson,
    narrativeContextJson,
    base,
    link: {
      parentDataDigest: base.parentDataDigest,
      narrativeContextDigest: base.contextDigest,
      links: fullLinks(f),
    },
  };
}
function invariants(e, p) {
  keys(e, [
    "kind",
    "mappingVersion",
    "identity",
    "sourceVerification",
    "parentDataDigest",
    "narrativeContextDigest",
    "linkContextDigest",
    "chains",
    "issues",
    "coverage",
  ]);
  assert.equal(e.kind, "trace.local-narrative-links-unverified");
  assert.equal(e.mappingVersion, "TRACE-local-narrative-links-1");
  assert.equal(e.identity, "unknown");
  assert.equal(e.sourceVerification, "unverified");
  assert.equal(e.parentDataDigest, p.base.parentDataDigest);
  assert.equal(e.narrativeContextDigest, p.base.contextDigest);
  assert.match(e.linkContextDigest, /^[a-f0-9]{64}$/);
  keys(e.coverage, ["scope", "state", "requestedLinks", "acceptedLinks", "rejectedLinks"]);
  assert.equal(e.coverage.scope, "requested-narrative-links-only");
  assert.equal(e.coverage.requestedLinks, p.link.links.length);
  assert.equal(e.coverage.requestedLinks, e.coverage.acceptedLinks + e.coverage.rejectedLinks);
  for (const issue of e.issues) {
    assert.ok(Object.keys(issue).every((k) => ["code", "linkIndex"].includes(k)));
    assert.match(issue.code, /^[A-Z][A-Z0-9_]*$/);
    if (issue.linkIndex !== undefined)
      assert.ok(Number.isSafeInteger(issue.linkIndex) && issue.linkIndex >= 0);
  }
  for (const chain of e.chains) {
    keys(chain, ["root", "members", "association", "segments"]);
    assert.deepEqual(chain.association, {
      rule: "caller-location-continuation",
      verification: "unverified",
    });
    assert.deepEqual(chain.root, chain.members[0]);
    assert.equal(chain.members.length, chain.segments.length);
    assert.ok(chain.members.length <= 32);
    for (let i = 0; i < chain.members.length; i++) {
      const r = chain.members[i],
        seg = chain.segments[i];
      keys(r, ["blockId", "row", "col", "start", "end"]);
      keys(seg, ["text", "input"]);
      assert.deepEqual(seg.input, r);
      const b = p.f.data.blocks[Number(r.blockId.split("-b")[1])];
      assert.equal(seg.text, b.table.cells[r.row][r.col].text.slice(r.start, r.end));
      assert.ok(
        p.base.narratives.some((n) => n.segments.some((s) => canonical(s) === canonical(seg))),
        "only existing full segments may be emitted",
      );
    }
  }
}
function rejected(e, p, index) {
  invariants(e, p);
  assert.deepEqual(e.chains, []);
  assert.equal(e.coverage.state, "partial");
  assert.equal(e.coverage.acceptedLinks, 0);
  assert.equal(e.coverage.rejectedLinks, p.link.links.length);
  assert.equal(e.issues.length, 1);
  if (index !== undefined) assert.equal(e.issues[0].linkIndex, index);
}
const run = (fn, p) => fn(p.dataJson, p.narrativeContextJson, JSON.stringify(p.link));
const codeOnly = (e) => /^[A-Z][A-Z0-9_]*$/.test(e.message);
function singleChain(count) {
  const f = localNarrativeLinkFixture();
  f.data.blocks.length = 5;
  f.context.blockKinds = { "p1-b4": "subject" };
  f.fragments = [];
  const header = f.data.blocks[4].table.cells[0][0].text;
  for (let i = 1; i < count; i++) {
    const blockId = `p1-b${f.data.blocks.length}`,
      text = `가상 후속 ${i}.`;
    f.data.blocks.push({
      type: "table",
      pageNumber: 1,
      table: {
        rows: 2,
        cols: 1,
        cells: [[{ text: header, rowSpan: 1, colSpan: 1 }], [{ text, rowSpan: 1, colSpan: 1 }]],
      },
    });
    f.context.blockKinds[blockId] = "subject";
    f.fragments.push({ input: { blockId, row: 1, col: 0, start: 0, end: text.length }, text });
  }
  return f;
}

// This premise executes without the new API and verifies the existing segment positions.
test("fixture premise: source and followers are existing exact slices with distinct associations", async () => {
  const p = await prepare();
  for (const expected of [p.f.source, ...p.f.fragments]) {
    const n = p.base.narratives.find((n) =>
      n.segments.some((s) => canonical(s.input) === canonical(expected.input)),
    );
    assert.ok(n);
    assert.equal(n.bodyState, "value");
    assert.equal(
      n.segments.find((s) => canonical(s.input) === canonical(expected.input)).text,
      expected.text,
    );
    assert.equal(
      n.association.rule,
      expected === p.f.source ? "caller-offset-anchor" : "unresolved",
    );
  }
});
test("same-page and adjacent-page chains preserve UTF16/CRLF/NFD and all base outputs", async () => {
  const fn = await api();
  for (const page of ["same-page", "next-page"]) {
    const p = await prepare(localNarrativeLinkFixture({ page })),
      before = clone(p.base),
      raw = p.dataJson;
    const e = await run(fn, p);
    invariants(e, p);
    assert.equal(e.coverage.state, "complete");
    assert.deepEqual(e.issues, []);
    assert.equal(e.chains.length, 1);
    assert.deepEqual(e.chains[0].members, [p.f.source.input, ...p.f.fragments.map((x) => x.input)]);
    assert.deepEqual(e.chains[0].segments, [p.f.source, ...p.f.fragments]);
    assert.deepEqual(await analyzeLocalNarratives(raw, p.narrativeContextJson), before);
    assert.equal(p.dataJson, raw);
    assert.equal(before.coverage.unassignedEntries, 2, "links must not relabel the base envelope");
  }
});
test("reverse request order still emits source order while context digest includes request order", async () => {
  const fn = await api(),
    p = await prepare(),
    a = await run(fn, p);
  p.link.links.reverse();
  const b = await run(fn, p);
  invariants(b, p);
  assert.deepEqual(a.chains, b.chains);
  assert.notEqual(a.linkContextDigest, b.linkContextDigest);
});
test("link digest binds canonical context and both current parser versions", async () => {
  const fn = await api(),
    p = await prepare(),
    a = await run(fn, p);
  const expected = createHash("sha256")
    .update(
      "trace.narrative.links.context.v1\n" +
        canonical({
          mappingVersion: "TRACE-local-narrative-links-1",
          baseMappingVersion: p.base.mappingVersion,
          baseCatalogueVersion: p.base.catalogueVersion,
          context: p.link,
        }),
    )
    .digest("hex");
  assert.equal(a.linkContextDigest, expected);
  const ordered = Object.fromEntries(Object.entries(p.link).reverse());
  assert.deepEqual(
    await fn(p.dataJson, p.narrativeContextJson, JSON.stringify(ordered, null, 2)),
    a,
  );
});
test("empty request is partial with LINK_INPUT_NOT_FOUND", async () => {
  const fn = await api(),
    p = await prepare();
  p.link.links = [];
  const e = await run(fn, p);
  rejected(e, p);
  assert.equal(e.issues[0].code, "LINK_INPUT_NOT_FOUND");
});
test("binding mismatch takes precedence over invalid semantic links", async () => {
  const fn = await api();
  for (const key of ["parentDataDigest", "narrativeContextDigest"]) {
    const p = await prepare();
    p.link[key] = "0".repeat(64);
    p.link.links = [edge(p.f.source.input, p.f.source.input)];
    const e = await run(fn, p);
    rejected(e, p);
    assert.equal(e.issues[0].linkIndex, undefined);
  }
});
test("changed text or anchor context cannot reuse a previously bound link request", async () => {
  const fn = await api();
  for (const change of ["text", "context"]) {
    const p = await prepare(),
      old = clone(p.link);
    if (change === "text") p.f.data.blocks[4].table.cells[1][0].text += " 가상 변경";
    else p.f.context.anchorHints = p.f.context.anchorHints.slice(0, 1);
    const fresh = await prepare(p.f);
    fresh.link = old;
    rejected(await run(fn, fresh), fresh);
  }
});
test("global base HINTS_STALE refuses links even when link digests match that result", async () => {
  const fn = await api(),
    p = await prepare();
  const ctx = JSON.parse(p.narrativeContextJson);
  ctx.parentDataDigest = "0".repeat(64);
  p.narrativeContextJson = JSON.stringify(ctx);
  p.base = await analyzeLocalNarratives(p.dataJson, p.narrativeContextJson);
  assert.ok(p.base.issues.some((i) => i.code === "HINTS_STALE"));
  p.link.narrativeContextDigest = p.base.contextDigest;
  rejected(await run(fn, p), p);
});
test("reverse, same-cell, self and partial-segment endpoints are rejected", async () => {
  const fn = await api();
  for (const variant of ["reverse", "same-cell", "self", "partial"]) {
    const p = await prepare();
    if (variant === "reverse") p.link.links = [edge(p.f.fragments[0].input, p.f.source.input)];
    if (variant === "same-cell")
      p.link.links = [edge(p.base.narratives[0].segments[0].input, p.f.source.input)];
    if (variant === "self") p.link.links = [edge(p.f.source.input, p.f.source.input)];
    if (variant === "partial") {
      p.link.links = [edge(p.f.source.input, p.f.fragments[0].input)];
      p.link.links[0].to.start++;
    }
    rejected(await run(fn, p), p, 0);
  }
});
test("duplicate edges and branching reject the entire batch at second conflicting index", async () => {
  const fn = await api();
  for (const branch of [false, true]) {
    const p = await prepare();
    p.link.links = [
      edge(p.f.source.input, p.f.fragments[0].input),
      edge(p.f.source.input, branch ? p.f.fragments[1].input : p.f.fragments[0].input),
    ];
    rejected(await run(fn, p), p, 1);
  }
});
test("unresolved graph head and cyclic graph cannot create a chain", async () => {
  const fn = await api();
  for (const cycle of [false, true]) {
    const p = await prepare();
    p.link.links = [edge(p.f.fragments[0].input, p.f.fragments[1].input)];
    if (cycle) p.link.links.push(edge(p.f.fragments[1].input, p.f.fragments[0].input));
    rejected(await run(fn, p), p);
  }
});
test("valid first edge plus invalid last edge is atomically rejected", async () => {
  const fn = await api(),
    p = await prepare();
  p.link.links[1].to.end--;
  rejected(await run(fn, p), p, 1);
});
test("section, grade and unsupported intermediate block are hard boundaries", async () => {
  const fn = await api();
  for (const boundary of ["different-grade", "new-section", "unknown-block"]) {
    const p = await prepare(localNarrativeLinkFixture({ boundary }));
    rejected(await run(fn, p), p, 0);
  }
});
test("page skipping cannot be reordered into an adjacent-page link", async () => {
  const fn = await api();
  const f = localNarrativeLinkFixture({ page: "next-page" });
  f.data.pageCount = 3;
  f.data.pages.push({ pageNumber: 3, markdown: "" });
  for (const x of f.fragments) {
    const index = Number(x.input.blockId.split("-b")[1]);
    delete f.context.blockKinds[x.input.blockId];
    f.data.blocks[index].pageNumber = 3;
    x.input.blockId = `p3-b${index}`;
    f.context.blockKinds[x.input.blockId] = "subject";
  }
  const p = await prepare(f);
  rejected(await run(fn, p), p, 0);
});
test("only exact empty paragraphs, empty lists and registered paragraph furniture may intervene", async () => {
  const fn = await api();
  for (const [middle, allowed] of [
    [{ type: "paragraph", text: "" }, true],
    [{ type: "list", items: [], text: "" }, true],
    [{ type: "paragraph", text: "[1학년]" }, true],
    [{ type: "paragraph", text: "과 목 / 세부능력 및 특기사항" }, true],
    [{ type: "paragraph", text: " " }, false],
    [{ type: "paragraph", text: "\u200b" }, false],
    [{ type: "heading", text: "" }, false],
    [{ type: "heading", text: "<교양>" }, false],
  ]) {
    const f = localNarrativeLinkFixture({ boundary: "unknown-block" });
    f.data.blocks[5] = { pageNumber: 1, ...middle };
    const p = await prepare(f),
      e = await run(fn, p);
    if (allowed) {
      invariants(e, p);
      assert.equal(e.coverage.state, "complete");
    } else rejected(e, p, 0);
  }
});
test("cannot skip another selected body or an unselected table", async () => {
  const fn = await api();
  for (const unselected of [false, true]) {
    const f = localNarrativeLinkFixture();
    if (unselected) delete f.context.blockKinds[f.fragments[0].input.blockId];
    const p = await prepare(f);
    p.link.links = [edge(f.source.input, f.fragments[1].input)];
    rejected(await run(fn, p), p, 0);
  }
});
test("individual, unknown anchored course, invalid hint and deferred 1x1 cannot be followers", async () => {
  const fn = await api();
  for (const variant of ["individual", "unknown-anchor", "invalid-hint", "deferred"]) {
    const f = localNarrativeLinkFixture(),
      target = f.fragments[0],
      b = f.data.blocks[5];
    if (variant === "individual") {
      b.table.cells[0][0].text = "개인별 세부능력 및 특기사항";
      f.context.blockKinds[target.input.blockId] = "individual";
    }
    if (variant === "unknown-anchor") {
      const title = "가상 미등록 과목:";
      b.table.cells[1][0].text = title + " 가상 후속 기록.";
      target.input.start = title.length;
      target.input.end = b.table.cells[1][0].text.length;
      f.context.anchorHints.push({ ...target.input, start: 0, end: title.length });
    }
    if (variant === "invalid-hint")
      f.context.anchorHints.push({ ...target.input, start: 1, end: 4 });
    if (variant === "deferred") {
      b.table.rows = 1;
      b.table.cells = [b.table.cells[1]];
    }
    const p = await prepare(f);
    p.link.links = [edge(f.source.input, target.input)];
    rejected(await run(fn, p), p, 0);
  }
});
test("a valid hinted prefix may end a chain but cannot forward past its independent anchor", async () => {
  const fn = await api(),
    f = localNarrativeLinkFixture(),
    target = f.fragments[0],
    b = f.data.blocks[5],
    prefix = "가상 이어짐 앞 문장.\n",
    title = "가상 수학 A:";
  b.table.cells[1][0].text = prefix + title + " 새 가상 본문.";
  target.input.end = prefix.length;
  f.context.anchorHints.push({
    ...target.input,
    start: prefix.length,
    end: prefix.length + title.length,
  });
  const p = await prepare(f);
  p.link.links = [edge(f.source.input, target.input)];
  const e = await run(fn, p);
  invariants(e, p);
  assert.equal(e.coverage.state, "complete");
  p.link.links.push(edge(target.input, f.fragments[1].input));
  rejected(await run(fn, p), p, 1);
});
test("identical follower text at different locations remains distinct, not deduplicated", async () => {
  const fn = await api(),
    f = localNarrativeLinkFixture();
  f.data.blocks[6].table.cells[1][0].text = f.fragments[0].text;
  f.fragments[1].text = f.fragments[0].text;
  f.fragments[1].input.end = f.fragments[1].text.length;
  const p = await prepare(f),
    e = await run(fn, p);
  invariants(e, p);
  assert.equal(e.chains[0].members.length, 3);
  assert.notDeepEqual(e.chains[0].members[1], e.chains[0].members[2]);
  assert.equal(e.chains[0].segments[1].text, e.chains[0].segments[2].text);
});
test("strict root/edge/endpoint keys, digest form and integer types throw code-only errors", async () => {
  const fn = await api();
  for (const mutate of [
    (c) => {
      c.studentId = "PRIVATE_CANARY";
    },
    (c) => {
      c.links[0].subject = "PRIVATE_CANARY";
    },
    (c) => {
      c.links[0].to.text = "PRIVATE_CANARY";
    },
    (c) => {
      c.links[0].to.start = 0.5;
    },
    (c) => {
      c.links[0].to.end = Number.MAX_SAFE_INTEGER + 1;
    },
    (c) => {
      c.links[0].to.row = 0;
    },
    (c) => {
      c.parentDataDigest = "X".repeat(64);
    },
  ]) {
    const p = await prepare();
    mutate(p.link);
    await assert.rejects(run(fn, p), codeOnly);
  }
});
test("duplicate decoded JSON keys are rejected despite equivalent last-wins object", async () => {
  const fn = await api(),
    p = await prepare(),
    clean = JSON.stringify(p.link);
  assert.equal((await run(fn, p)).coverage.state, "complete");
  for (const key of ['"links"', '"\\u006cinks"']) {
    const raw = clean.slice(0, -1) + "," + key + ":" + JSON.stringify(p.link.links) + "}";
    assert.deepEqual(JSON.parse(raw), JSON.parse(clean));
    await assert.rejects(fn(p.dataJson, p.narrativeContextJson, raw), codeOnly);
  }
});
test("link-context byte budget has valid 64KiB boundary and plus-one rejection", async () => {
  const fn = await api(),
    p = await prepare(),
    s = JSON.stringify(p.link),
    padded = s + " ".repeat(65536 - new TextEncoder().encode(s).byteLength);
  assert.equal((await fn(p.dataJson, p.narrativeContextJson, padded)).coverage.state, "complete");
  await assert.rejects(fn(p.dataJson, p.narrativeContextJson, padded + " "), codeOnly);
});
test("chain size accepts 32 members and rejects 33 before partial publication", async () => {
  const fn = await api();
  for (const count of [32, 33]) {
    const f = singleChain(count),
      p = await prepare(f),
      members = [f.source, ...f.fragments];
    p.link.links = members.slice(1).map((x, i) => edge(members[i].input, x.input));
    assert.equal(p.link.links.length, count - 1);
    assert.ok(new TextEncoder().encode(JSON.stringify(p.link)).byteLength < 65536);
    if (count === 32) {
      const e = await run(fn, p);
      invariants(e, p);
      assert.equal(e.coverage.state, "complete");
      assert.equal(e.chains[0].members.length, 32);
    } else await assert.rejects(run(fn, p), codeOnly);
  }
});
test("link count structural cap is distinguished from semantic invalidity", async () => {
  const fn = await api(),
    p = await prepare();
  // 128 independent edges cannot all be semantically accepted under the base 64 selected-block cap.
  // This test isolates structure: at 128 the API returns a semantic envelope, at 129 it throws.
  p.link.links = Array.from({ length: 128 }, (_, i) =>
    edge(
      { blockId: `p1-b${100 + i * 2}`, row: 1, col: 0, start: 0, end: 1 },
      { blockId: `p1-b${101 + i * 2}`, row: 1, col: 0, start: 0, end: 1 },
    ),
  );
  const within = await run(fn, p);
  rejected(within, p, 0);
  p.link.links.push(
    edge(
      { blockId: "p1-b900", row: 1, col: 0, start: 0, end: 1 },
      { blockId: "p1-b901", row: 1, col: 0, start: 0, end: 1 },
    ),
  );
  assert.ok(new TextEncoder().encode(JSON.stringify(p.link)).byteLength < 65536);
  await assert.rejects(run(fn, p), codeOnly);
});

test("whitespace-only root or follower cannot be linked as a value body", async () => {
  const fn = await api();
  for (const which of ["root", "follower"]) {
    const f = localNarrativeLinkFixture();
    if (which === "root") {
      const b = f.data.blocks[4].table.cells[1][0];
      b.text = b.text.slice(0, f.source.input.start) + " \r\n";
      f.source.input.end = b.text.length;
      f.source.text = " \r\n";
    } else {
      f.data.blocks[5].table.cells[1][0].text = " \r\n";
      f.fragments[0].input.end = 3;
      f.fragments[0].text = " \r\n";
    }
    const p = await prepare(f);
    const target = which === "root" ? f.source.input : f.fragments[0].input;
    const entry = p.base.narratives.find((n) =>
      n.segments.some((s) => canonical(s.input) === canonical(target)),
    );
    assert.ok(entry);
    assert.equal(
      entry.bodyState,
      "missing",
      "rejection premise is an existing complete whitespace slice",
    );
    p.link.links = [edge(f.source.input, f.fragments[0].input)];
    rejected(await run(fn, p), p, 0);
  }
});
