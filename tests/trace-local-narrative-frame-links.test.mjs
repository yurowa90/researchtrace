// Public synthetic frame pretests. Missing export is API_ABSENT, never behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as linksApi from "../lib/trace/record-extract/local-narrative-links.ts";
import {
  analyzeLocalNarratives,
  fingerprintLocalNarrativeInput,
} from "../lib/trace/record-extract/local-narrative.ts";
import { localNarrativeLinkFixture } from "./fixtures/record-extract/local-narrative-link-corpus.mjs";
const PROFILE = "kordoc-bottom-left-footer-1";
const clone = (v) => JSON.parse(JSON.stringify(v));
const keys = (v, expected) => assert.deepEqual(Object.keys(v).sort(), [...expected].sort());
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
const box = (page = 1, y = 15, height = 20) => ({ page, x: 10, y, width: 100, height });
const cell = (text = "") => ({ text, rowSpan: 1, colSpan: 1 });
const frameTable = (cols = 3) => ({
  type: "table",
  pageNumber: 1,
  bbox: box(),
  table: {
    rows: 1,
    cols,
    cells: [Array.from({ length: cols }, (_, i) => cell(i === 0 ? "FRAME_PRIVATE_CANARY" : ""))],
  },
});
const frameParagraph = (text = "1") => ({ type: "paragraph", pageNumber: 1, bbox: box(), text });
function fixture(frames = [frameTable()]) {
  const f = localNarrativeLinkFixture({ page: "next-page" }),
    followers = f.data.blocks.slice(5);
  f.data.blocks.length = 5;
  f.context.blockKinds = { "p1-b4": "subject" };
  f.data.blocks[4].bbox = box(1, 50, 100);
  f.frameIds = [];
  for (const frame of frames) {
    f.frameIds.push(`p${frame.pageNumber}-b${f.data.blocks.length}`);
    f.data.blocks.push(clone(frame));
  }
  followers.forEach((b, i) => {
    const blockId = `p2-b${f.data.blocks.length}`;
    b.bbox = box(2, 10, 100);
    f.data.blocks.push(b);
    f.context.blockKinds[blockId] = "subject";
    f.fragments[i].input.blockId = blockId;
  });
  return f;
}
function api() {
  assert.equal(
    typeof linksApi.analyzeLocalNarrativeFrameLinks,
    "function",
    "API_ABSENT: analyzeLocalNarrativeFrameLinks export; not behavioral RED",
  );
  return linksApi.analyzeLocalNarrativeFrameLinks;
}
async function prepare(f = fixture()) {
  const dataJson = JSON.stringify(f.data),
    context = { ...f.context, parentDataDigest: await fingerprintLocalNarrativeInput(dataJson) },
    narrativeContextJson = JSON.stringify(context),
    base = await analyzeLocalNarratives(dataJson, narrativeContextJson);
  return {
    f,
    dataJson,
    narrativeContextJson,
    base,
    link: {
      parentDataDigest: base.parentDataDigest,
      narrativeContextDigest: base.contextDigest,
      links: [
        { from: clone(f.source.input), to: clone(f.fragments[0].input) },
        { from: clone(f.fragments[0].input), to: clone(f.fragments[1].input) },
      ],
      pageFrameHints: f.frameIds.map((blockId) => ({ blockId, profile: PROFILE })),
    },
  };
}
const run = (fn, p) => fn(p.dataJson, p.narrativeContextJson, JSON.stringify(p.link));
const codeOnly = (e) => /^[A-Z][A-Z0-9_]*$/.test(e.message);
function invariant(e, p) {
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
    "skippedInputs",
  ]);
  assert.equal(e.kind, "trace.local-narrative-frame-links-unverified");
  assert.equal(e.mappingVersion, "TRACE-local-narrative-frame-links-1");
  assert.equal(e.identity, "unknown");
  assert.equal(e.sourceVerification, "unverified");
  assert.equal(e.parentDataDigest, p.base.parentDataDigest);
  assert.equal(e.narrativeContextDigest, p.base.contextDigest);
  assert.match(e.linkContextDigest, /^[a-f0-9]{64}$/);
  keys(e.coverage, ["scope", "state", "requestedLinks", "acceptedLinks", "rejectedLinks"]);
  assert.equal(e.coverage.scope, "requested-narrative-links-only");
  assert.equal(e.coverage.requestedLinks, p.link.links.length);
  assert.equal(e.coverage.acceptedLinks + e.coverage.rejectedLinks, p.link.links.length);
  for (const i of e.issues) {
    assert.ok(Object.keys(i).every((k) => ["code", "linkIndex"].includes(k)));
    assert.match(i.code, /^[A-Z][A-Z0-9_]*$/);
  }
  for (const s of e.skippedInputs) keys(s, ["blockId"]);
  assert.equal(JSON.stringify(e).includes("FRAME_PRIVATE_CANARY"), false);
  for (const c of e.chains) {
    keys(c, ["root", "members", "association", "segments"]);
    assert.deepEqual(c.root, c.members[0]);
    assert.deepEqual(c.association, {
      rule: "caller-location-continuation",
      verification: "unverified",
    });
    assert.equal(c.members.length, c.segments.length);
    c.segments.forEach((s, i) => {
      keys(s, ["text", "input"]);
      assert.deepEqual(s.input, c.members[i]);
      const b = p.f.data.blocks[Number(s.input.blockId.split("-b")[1])];
      assert.equal(
        s.text,
        b.table.cells[s.input.row][s.input.col].text.slice(s.input.start, s.input.end),
      );
      assert.ok(
        p.base.narratives.some((n) => n.segments.some((v) => canonical(v) === canonical(s))),
      );
    });
  }
}
function accepted(e, p) {
  invariant(e, p);
  assert.equal(e.coverage.state, "complete");
  assert.equal(e.coverage.acceptedLinks, p.link.links.length);
  assert.equal(e.coverage.rejectedLinks, 0);
  assert.deepEqual(e.issues, []);
  assert.deepEqual(
    e.skippedInputs,
    p.f.frameIds.map((blockId) => ({ blockId })),
  );
}
function rejected(e, p, index) {
  invariant(e, p);
  assert.deepEqual(e.chains, []);
  assert.deepEqual(e.skippedInputs, []);
  assert.equal(e.coverage.state, "partial");
  assert.equal(e.coverage.acceptedLinks, 0);
  assert.equal(e.coverage.rejectedLinks, p.link.links.length);
  assert.equal(e.issues.length, 1);
  if (index !== undefined) assert.equal(e.issues[0].linkIndex, index);
}

test("fixture premise: genuine base segments, lower footer coordinates, and v1 gap refusal", async () => {
  const p = await prepare();
  assert.equal(p.f.data.blocks[4].bbox.y, 50);
  assert.equal(p.f.data.blocks[5].bbox.y + p.f.data.blocks[5].bbox.height, 35);
  for (const x of [p.f.source, ...p.f.fragments])
    assert.ok(p.base.narratives.some((n) => n.segments.some((s) => canonical(s) === canonical(x))));
  const c = clone(p.link);
  delete c.pageFrameHints;
  const e = await linksApi.analyzeLocalNarrativeLinks(
    p.dataJson,
    p.narrativeContextJson,
    JSON.stringify(c),
  );
  assert.equal(e.coverage.acceptedLinks, 0);
  assert.equal(e.coverage.state, "partial");
});
test("explicit 1x3,1x6,numeric and slash footer hints allow adjacent-page continuation", async () => {
  const fn = api(),
    p = await prepare(
      fixture([frameTable(3), frameTable(6), frameParagraph("2"), frameParagraph("/")]),
    );
  const e = await run(fn, p);
  accepted(e, p);
  assert.deepEqual(e.chains[0].segments, [p.f.source, ...p.f.fragments]);
});
test("frame candidates leave raw IR and all base narratives, ledger and coverage unchanged", async () => {
  const fn = api(),
    p = await prepare(),
    before = clone(p.base),
    raw = p.dataJson;
  accepted(await run(fn, p), p);
  assert.deepEqual(await analyzeLocalNarratives(raw, p.narrativeContextJson), before);
  assert.equal(p.dataJson, raw);
  assert.equal(JSON.parse(raw).blocks[5].table.cells[0][0].text, "FRAME_PRIVATE_CANARY");
});
test("no-hint v2 matches v1 semantic outputs even without any bbox", async () => {
  const fn = api();
  for (const withGap of [false, true]) {
    const f = withGap ? fixture() : localNarrativeLinkFixture({ page: "next-page" });
    if (!f.frameIds) f.frameIds = [];
    for (const b of f.data.blocks) delete b.bbox;
    const p = await prepare(f);
    delete p.link.pageFrameHints;
    const v1 = await linksApi.analyzeLocalNarrativeLinks(
        p.dataJson,
        p.narrativeContextJson,
        JSON.stringify(p.link),
      ),
      v2 = await run(fn, p);
    invariant(v2, p);
    for (const k of ["chains", "issues", "coverage"]) assert.deepEqual(v2[k], v1[k]);
    assert.deepEqual(v2.skippedInputs, []);
  }
});
test("v2 omitted and empty hints share a normalized independent versioned digest", async () => {
  const fn = api(),
    f = localNarrativeLinkFixture();
  f.frameIds = [];
  const p = await prepare(f),
    a = await run(fn, p);
  delete p.link.pageFrameHints;
  const b = await run(fn, p);
  assert.deepEqual(a, b);
  const normalized = { ...p.link, pageFrameHints: [] };
  const expected = createHash("sha256")
    .update(
      "trace.narrative.frame.links.context.v1\n" +
        canonical({
          mappingVersion: "TRACE-local-narrative-frame-links-1",
          baseMappingVersion: p.base.mappingVersion,
          baseCatalogueVersion: p.base.catalogueVersion,
          context: normalized,
        }),
    )
    .digest("hex");
  assert.equal(b.linkContextDigest, expected);
  await assert.rejects(
    linksApi.analyzeLocalNarrativeLinks(
      p.dataJson,
      p.narrativeContextJson,
      JSON.stringify(normalized),
    ),
    codeOnly,
  );
});
test("hint array order changes digest but skipped inputs retain original block order", async () => {
  const fn = api(),
    p = await prepare(fixture([frameTable(), frameParagraph("/")])),
    a = await run(fn, p);
  accepted(a, p);
  p.link.pageFrameHints.reverse();
  const b = await run(fn, p);
  accepted(b, p);
  assert.deepEqual(a.skippedInputs, b.skippedInputs);
  assert.notEqual(a.linkContextDigest, b.linkContextDigest);
});
test("relative vertical separation accepts body50 and touching35, refuses34.9", async () => {
  const fn = api();
  for (const y of [50, 35, 34.9]) {
    const f = fixture();
    f.data.blocks[4].bbox.y = y;
    f.data.blocks[4].bbox.x = 1000;
    const p = await prepare(f),
      e = await run(fn, p);
    if (y >= 35) accepted(e, p);
    else rejected(e, p, 0);
  }
});
test("all consumed frame tops determine the separation requirement", async () => {
  const fn = api(),
    a = frameTable(),
    b = frameParagraph("1");
  a.bbox = box(1, 0, 20);
  b.bbox = box(1, 25, 20);
  const f = fixture([a, b]);
  f.data.blocks[4].bbox.y = 40;
  const p = await prepare(f);
  rejected(await run(fn, p), p, 0);
});
test("frameTop80 is accepted and greater than80 refused with body safely above both", async () => {
  const fn = api();
  for (const height of [20, 20.01]) {
    const footer = frameTable();
    footer.bbox = box(1, 60, height);
    const f = fixture([footer]);
    f.data.blocks[4].bbox.y = 100;
    const p = await prepare(f),
      e = await run(fn, p);
    if (height === 20) accepted(e, p);
    else rejected(e, p, 0);
  }
});
test("arrival body y is not compared to departure footer y", async () => {
  const fn = api(),
    f = fixture();
  for (const fragment of f.fragments)
    f.data.blocks[Number(fragment.input.blockId.split("-b")[1])].bbox.y = 0;
  const p = await prepare(f);
  accepted(await run(fn, p), p);
});
test("frame-consuming edges require exact finite positive bbox on frame and both endpoints", async () => {
  const fn = api();
  for (const target of [4, 5, 6])
    for (const change of [
      (b) => {
        delete b.bbox;
      },
      (b) => {
        b.bbox.height = 0;
      },
      (b) => {
        b.bbox.width = -1;
      },
      (b) => {
        b.bbox.y = -1;
      },
      (b) => {
        b.bbox.x = null;
      },
      (b) => {
        b.bbox.page = 99;
      },
      (b) => {
        b.bbox.extra = 0;
      },
      (b) => {
        b.bbox.x = 10000000;
        b.bbox.width = 1;
      },
    ]) {
      const f = fixture();
      change(f.data.blocks[target]);
      const p = await prepare(f);
      rejected(await run(fn, p), p, 0);
    }
});
test("arrival-page footer and same-page frame consumption are refused", async () => {
  const fn = api();
  {
    const footer = frameTable();
    footer.pageNumber = 2;
    footer.bbox.page = 2;
    const p = await prepare(fixture([footer]));
    rejected(await run(fn, p), p, 0);
  }
  {
    const f = fixture();
    for (const x of f.fragments) {
      const i = Number(x.input.blockId.split("-b")[1]);
      delete f.context.blockKinds[x.input.blockId];
      x.input.blockId = `p1-b${i}`;
      f.context.blockKinds[x.input.blockId] = "subject";
      f.data.blocks[i].pageNumber = 1;
      f.data.blocks[i].bbox.page = 1;
    }
    const p = await prepare(f);
    rejected(await run(fn, p), p, 0);
  }
});
test("page skip and decreasing intermediate page cannot be hidden by footer hints", async () => {
  const fn = api();
  {
    const f = fixture();
    f.data.pageCount = 3;
    f.data.pages.push({ pageNumber: 3, markdown: "" });
    for (const x of f.fragments) {
      const i = Number(x.input.blockId.split("-b")[1]);
      delete f.context.blockKinds[x.input.blockId];
      x.input.blockId = `p3-b${i}`;
      f.context.blockKinds[x.input.blockId] = "subject";
      f.data.blocks[i].pageNumber = 3;
      f.data.blocks[i].bbox.page = 3;
    }
    const p = await prepare(f);
    rejected(await run(fn, p), p, 0);
  }
  {
    const a = frameTable(),
      b = frameParagraph();
    a.pageNumber = 2;
    a.bbox.page = 2;
    const p = await prepare(fixture([a, b]));
    rejected(await run(fn, p), p, 0);
  }
});
test("paragraph accepts only registered raw finite grammar", async () => {
  const fn = api();
  for (const text of ["1", "300", "/", "1/300", "\t 12/30 \t"]) {
    const p = await prepare(fixture([frameParagraph(text)]));
    accepted(await run(fn, p), p);
  }
});
test("paragraph rejects noncanonical digits, spacing, hidden characters and punctuation", async () => {
  const fn = api();
  for (const text of [
    "0",
    "301",
    "01",
    "１",
    "1 /2",
    "1/ 2",
    "- 3 -",
    "1\n",
    "\u00a01",
    "1\u200b",
    "가상 문장",
    " ",
  ]) {
    const p = await prepare(fixture([frameParagraph(text)]));
    rejected(await run(fn, p), p, 0);
  }
});
test("raw paragraph length12 succeeds and13 fails independently of grammar", async () => {
  const fn = api();
  for (const count of [9, 10]) {
    const text = " ".repeat(count) + "300";
    assert.equal(text.length, count + 3);
    const p = await prepare(fixture([frameParagraph(text)])),
      e = await run(fn, p);
    if (count === 9) accepted(e, p);
    else rejected(e, p, 0);
  }
});
test("raw cell length64 succeeds and65 fails below total-table budget", async () => {
  const fn = api();
  for (const n of [64, 65]) {
    const t = frameTable();
    t.table.cells[0] = [cell("가".repeat(n)), cell(), cell()];
    const p = await prepare(fixture([t])),
      e = await run(fn, p);
    if (n === 64) accepted(e, p);
    else rejected(e, p, 0);
  }
});
test("raw table total256 succeeds and257 fails with every cell at most64", async () => {
  const fn = api();
  for (const n of [0, 1]) {
    const t = frameTable(6);
    t.table.cells[0] = [
      ...Array.from({ length: 4 }, () => cell("x".repeat(64))),
      cell("x".repeat(n)),
      cell(),
    ];
    assert.ok(t.table.cells[0].every((c) => c.text.length <= 64));
    const p = await prepare(fixture([t])),
      e = await run(fn, p);
    if (!n) accepted(e, p);
    else rejected(e, p, 0);
  }
});
test("1x3/1x6 profiles reject8x6,2x3,span and nested/extra cell content", async () => {
  const fn = api();
  for (const change of [
    (t) => {
      t.table.rows = 8;
      t.table.cols = 6;
      t.table.cells = Array.from({ length: 8 }, () => Array.from({ length: 6 }, () => cell()));
    },
    (t) => {
      t.table.rows = 2;
      t.table.cells.push([cell(), cell(), cell()]);
    },
    (t) => {
      t.table.cells[0][0].colSpan = 2;
    },
    (t) => {
      t.table.cells[0][0].rowSpan = 2;
    },
    (t) => {
      t.table.cells[0][0].nested = { text: "NESTED_PRIVATE_CANARY" };
    },
    (t) => {
      t.table.cols = 6;
    },
  ]) {
    const t = frameTable();
    change(t);
    const p = await prepare(fixture([t]));
    rejected(await run(fn, p), p, 0);
  }
});
test("missing any frame hint prevents partial chain publication", async () => {
  const fn = api(),
    p = await prepare(fixture([frameTable(), frameParagraph("1")]));
  p.link.pageFrameHints.pop();
  rejected(await run(fn, p), p, 0);
});
test("duplicate, nonexistent and unused hints reject with code only", async () => {
  const fn = api();
  for (const variant of ["duplicate", "nonexistent", "outside", "already-allowed"]) {
    let f = fixture();
    if (variant === "already-allowed") f = fixture([frameParagraph("")]);
    const p = await prepare(f);
    if (variant === "duplicate") p.link.pageFrameHints.push(clone(p.link.pageFrameHints[0]));
    if (variant === "nonexistent")
      p.link.pageFrameHints = [{ blockId: "p1-b999", profile: PROFILE }];
    if (variant === "outside") p.link.pageFrameHints.push({ blockId: "p1-b0", profile: PROFILE });
    const e = await run(fn, p);
    rejected(e, p);
    keys(e.issues[0], ["code"]);
  }
});
test("selected narrative or catalogue table cannot be declared frame", async () => {
  const fn = api();
  for (const variant of ["selected-gap", "catalogue-gap", "endpoint"]) {
    const f = fixture();
    if (variant === "selected-gap") f.context.blockKinds[f.frameIds[0]] = "subject";
    if (variant === "catalogue-gap") f.context.courseContext.tableKinds[f.frameIds[0]] = "main";
    const p = await prepare(f);
    if (variant === "endpoint") p.link.pageFrameHints.push({ blockId: "p1-b4", profile: PROFILE });
    rejected(await run(fn, p), p);
  }
});
test("one bad frame or later bad link rejects every chain and skipped input", async () => {
  const fn = api();
  {
    const p = await prepare(fixture([frameTable(), frameParagraph("301")]));
    rejected(await run(fn, p), p, 0);
  }
  {
    const p = await prepare();
    p.link.links[1].to.end--;
    rejected(await run(fn, p), p, 1);
  }
});
test("new section or different grade cannot be overridden by a hinted block", async () => {
  const fn = api();
  for (const text of ["8. 독서활동상황", "[2학년]"]) {
    const middle = { type: "paragraph", pageNumber: 1, bbox: box(), text };
    const p = await prepare(fixture([middle]));
    rejected(await run(fn, p), p);
  }
});
test("strict frame hint keys/profile and duplicate raw JSON keys throw before semantics", async () => {
  const fn = api();
  for (const change of [
    (h) => {
      h.text = "FRAME_PRIVATE_CANARY";
    },
    (h) => {
      h.bbox = box();
    },
    (h) => {
      h.pageNumber = 1;
    },
    (h) => {
      h.profile = "auto-footer";
    },
  ]) {
    const p = await prepare();
    change(p.link.pageFrameHints[0]);
    await assert.rejects(run(fn, p), codeOnly);
  }
  const p = await prepare(),
    s = JSON.stringify(p.link),
    raw = s.slice(0, -1) + ',"\\u0070ageFrameHints":' + JSON.stringify(p.link.pageFrameHints) + "}";
  assert.deepEqual(JSON.parse(raw), JSON.parse(s));
  await assert.rejects(fn(p.dataJson, p.narrativeContextJson, raw), codeOnly);
});
test("frame hint count256 succeeds and257 throws with all other premises valid", async () => {
  const fn = api();
  for (const count of [256, 257]) {
    const p = await prepare(fixture(Array.from({ length: count }, () => frameParagraph("1"))));
    assert.equal(new Set(p.link.pageFrameHints.map((h) => h.blockId)).size, count);
    assert.ok(new TextEncoder().encode(JSON.stringify(p.link)).byteLength < 65536);
    if (count === 256) accepted(await run(fn, p), p);
    else await assert.rejects(run(fn, p), codeOnly);
  }
});
test("context byte cap has valid padded64KiB request and plus-one throw", async () => {
  const fn = api(),
    p = await prepare(),
    s = JSON.stringify(p.link),
    padded = s + " ".repeat(65536 - new TextEncoder().encode(s).byteLength);
  accepted(await fn(p.dataJson, p.narrativeContextJson, padded), p);
  await assert.rejects(fn(p.dataJson, p.narrativeContextJson, padded + " "), codeOnly);
});
test("binding and empty-request errors precede duplicate-hint semantic errors", async () => {
  const fn = api();
  for (const empty of [false, true]) {
    const p = await prepare();
    p.link.pageFrameHints.push(clone(p.link.pageFrameHints[0]));
    if (empty) p.link.links = [];
    else p.link.parentDataDigest = "0".repeat(64);
    const e = await run(fn, p);
    rejected(e, p);
    assert.equal(e.issues[0].code, empty ? "LINK_INPUT_NOT_FOUND" : "LINK_BINDING_MISMATCH");
    keys(e.issues[0], ["code"]);
  }
});
