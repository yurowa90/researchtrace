// P8a public synthetic pretests. A missing API is a premise failure, not behavioral RED.
// This receipt must not mutate grade/subject/semester, repartition text, or approve geometry.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  gradeOrderFixture,
  narrativeBlock,
  MARKER,
  BELOW,
  ABOVE,
  ORDER_BODY,
  PROFILE,
} from "./fixtures/record-extract/local-grade-order-corpus.mjs";
import { localNarrativeFixture } from "./fixtures/record-extract/local-narrative-corpus.mjs";

const baseApi = () => import("../lib/trace/record-extract/local-narrative.ts");
async function receiptApi() {
  let receiptModule;
  try {
    receiptModule = await import("../lib/trace/record-extract/local-grade-order-receipt.ts");
  } catch (error) {
    if (
      error.code === "ERR_MODULE_NOT_FOUND" &&
      error.message.includes("local-grade-order-receipt")
    )
      assert.fail("API_ABSENT: local-grade-order-receipt.ts missing; not behavioral RED");
    throw error;
  }
  assert.equal(
    typeof receiptModule.analyzeLocalGradeOrderReceipt,
    "function",
    "API_ABSENT: analyzeLocalGradeOrderReceipt; not behavioral RED",
  );
  return receiptModule.analyzeLocalGradeOrderReceipt;
}
const canonical = (value) =>
  JSON.stringify(value, (_key, child) => {
    if (!child || typeof child !== "object" || Array.isArray(child)) return child;
    return Object.fromEntries(
      Object.keys(child)
        .sort()
        .map((key) => [key, child[key]]),
    );
  });
const hash = (text) => createHash("sha256").update(text).digest("hex");
const keys = (value, expected) => assert.deepEqual(Object.keys(value).sort(), [...expected].sort());
const only = (out) => {
  assert.equal(out.blocks.length, 1);
  return out.blocks[0];
};
const fixedError = (error) => {
  assert.match(error.message, /^[A-Z][A-Z0-9_]*$/u);
  assert.doesNotMatch(error.message, /PRIVATE_SENTINEL|ORDER_BODY_CANARY/u);
  return true;
};

async function prepare(f = gradeOrderFixture()) {
  const n = await baseApi();
  const dataJson = JSON.stringify(f.data);
  const ctx = {
    ...structuredClone(f.ctx),
    parentDataDigest: await n.fingerprintLocalNarrativeInput(dataJson),
  };
  const narrativeContextJson = JSON.stringify(ctx);
  const base = await n.analyzeLocalNarratives(dataJson, narrativeContextJson);
  const order = {
    parentDataDigest: base.parentDataDigest,
    narrativeContextDigest: base.contextDigest,
    layoutProfile: PROFILE,
  };
  return { n, dataJson, narrativeContextJson, base, order };
}

function invariant(out, base, order) {
  keys(out, [
    "kind",
    "mappingVersion",
    "identity",
    "sourceVerification",
    "geometryVerification",
    "baseMappingVersion",
    "parentDataDigest",
    "narrativeContextDigest",
    "orderContextDigest",
    "assumptions",
    "blocks",
    "issues",
    "coverage",
    "receiptDigest",
  ]);
  assert.equal(out.kind, "trace.local-grade-order-receipt-unverified");
  assert.equal(out.mappingVersion, "TRACE-local-grade-order-receipt-1");
  assert.equal(out.identity, "unknown");
  assert.equal(out.sourceVerification, "unverified");
  assert.equal(out.geometryVerification, "unverified");
  assert.equal(out.baseMappingVersion, base.mappingVersion);
  assert.equal(out.parentDataDigest, base.parentDataDigest);
  assert.equal(out.narrativeContextDigest, base.contextDigest);
  assert.deepEqual(out.assumptions, [
    "caller-declared-unrotated-bottom-left-user-space",
    "supplied-box-not-whole-content",
  ]);
  for (const name of [
    "parentDataDigest",
    "narrativeContextDigest",
    "orderContextDigest",
    "receiptDigest",
  ])
    assert.match(out[name], /^[a-f0-9]{64}$/u);
  assert.equal(out.orderContextDigest, hash("trace.grade-order.context.v1\n" + canonical(order)));
  const { receiptDigest, ...material } = out;
  assert.equal(receiptDigest, hash("trace.grade-order.receipt.v1\n" + canonical(material)));
  keys(out.coverage, [
    "scope",
    "selectedBlocks",
    "assessedBlocks",
    "inversionObserved",
    "unassessedBlocks",
  ]);
  assert.equal(out.coverage.scope, "selected-narrative-blocks-only");
  assert.equal(out.coverage.selectedBlocks, base.ledger.length);
  assert.equal(
    out.coverage.assessedBlocks + out.coverage.unassessedBlocks,
    out.coverage.selectedBlocks,
  );
  for (const issue of out.issues) {
    keys(issue, ["code"]);
    assert.match(issue.code, /^[A-Z][A-Z0-9_]*$/u);
  }
  const mismatch =
    order.parentDataDigest !== base.parentDataDigest ||
    order.narrativeContextDigest !== base.contextDigest;
  assert.equal(
    out.issues.some((issue) => issue.code === "RECEIPT_BINDING_MISMATCH"),
    mismatch,
  );
  if (mismatch) {
    assert.deepEqual(out.blocks, []);
    assert.deepEqual(
      [out.coverage.assessedBlocks, out.coverage.inversionObserved, out.coverage.unassessedBlocks],
      [0, 0, base.ledger.length],
    );
  } else {
    assert.deepEqual(
      out.issues.map((issue) => issue.code),
      [...new Set(out.blocks.map((block) => block.code).filter((code) => code !== null))],
      "ISSUES_FIRST_OCCURRENCE_DEDUP",
    );
    assert.deepEqual(
      out.blocks.map((block) => block.blockId),
      base.ledger.map((entry) => entry.blockId),
    );
    assert.equal(
      out.coverage.assessedBlocks,
      out.blocks.filter((block) => block.state !== "unassessed").length,
    );
    assert.equal(
      out.coverage.inversionObserved,
      out.blocks.filter((block) => block.state === "inversion-observed").length,
    );
    assert.equal(
      out.coverage.unassessedBlocks,
      out.blocks.filter((block) => block.state === "unassessed").length,
    );
  }
  for (const block of out.blocks) {
    keys(block, ["blockId", "markerBlockId", "state", "code"]);
    assert.match(block.blockId, /^p[1-9]\d*-b(?:0|[1-9]\d*)$/u);
    assert.ok(
      block.markerBlockId === null || /^p[1-9]\d*-b(?:0|[1-9]\d*)$/u.test(block.markerBlockId),
    );
    assert.ok(["inversion-observed", "inversion-not-observed", "unassessed"].includes(block.state));
    if (block.state === "inversion-not-observed") assert.equal(block.code, null);
    else if (block.state === "inversion-observed")
      assert.equal(block.code, "GRADE_ORDER_INVERSION_OBSERVED");
    else assert.match(block.code, /^[A-Z][A-Z0-9_]*$/u);
  }
  assert.doesNotMatch(
    JSON.stringify(out),
    /ORDER_BODY_CANARY|PRIVATE_SENTINEL|"verified"|"approved"|"confirmed"/u,
  );
}

async function run(f = gradeOrderFixture(), override = {}) {
  const before = JSON.stringify(f);
  const prepared = await prepare(f);
  const analyze = await receiptApi();
  const order = { ...prepared.order, ...override };
  const out = await analyze(
    prepared.dataJson,
    prepared.narrativeContextJson,
    JSON.stringify(order),
  );
  const after = await prepared.n.analyzeLocalNarratives(
    prepared.dataJson,
    prepared.narrativeContextJson,
  );
  assert.equal(JSON.stringify(f), before, "FIXTURE_MUTATED");
  assert.equal(JSON.stringify(after), JSON.stringify(prepared.base), "BASE_CHANGED");
  invariant(out, prepared.base, order);
  return { ...prepared, order, out, after };
}

test("fixture premise: existing base retains an exact marker and unresolved body", async () => {
  const { base } = await prepare(gradeOrderFixture({ table: ABOVE }));
  assert.equal(base.narratives.length, 1);
  const n = base.narratives[0];
  assert.deepEqual(n.grade, { state: "value", value: 2, inputs: [{ blockId: "p1-b1" }] });
  assert.equal(n.subject.state, "ambiguous");
  assert.equal(n.semester.state, "missing");
  assert.equal(n.segments[0].text, ORDER_BODY);
});

test("receipt API exists (API_ABSENT is not behavioral RED)", async () => {
  await receiptApi();
});

test("inversion observes supplied boxes without changing base fields or UTF16 segments", async () => {
  const { out, base, after } = await run(gradeOrderFixture({ table: ABOVE }));
  assert.deepEqual(only(out), {
    blockId: "p1-b2",
    markerBlockId: "p1-b1",
    state: "inversion-observed",
    code: "GRADE_ORDER_INVERSION_OBSERVED",
  });
  assert.equal(JSON.stringify(after), JSON.stringify(base));
  assert.equal(base.narratives[0].grade.value, 2);
  assert.equal(base.narratives[0].subject.state, "ambiguous");
  assert.equal(base.narratives[0].semester.state, "missing");
});

test("normal bottom-left layout is inversion-not-observed and never positive approval", async () => {
  const { out } = await run();
  assert.equal(only(out).state, "inversion-not-observed");
  assert.equal(only(out).code, null);
});

for (const [name, table, code] of [
  ["touch above", { ...ABOVE, y: MARKER.y + MARKER.height }, "BOX_TOUCH"],
  ["touch below", { ...BELOW, height: MARKER.y - BELOW.y }, "BOX_TOUCH"],
  ["vertical overlap", { ...ABOVE, y: 710 }, "VERTICAL_OVERLAP"],
  ["disjoint column", { ...ABOVE, x: 400, width: 100 }, "HORIZONTAL_NOT_OVERLAPPING"],
  [
    "horizontal touch",
    { ...ABOVE, x: MARKER.x + MARKER.width, width: 100 },
    "HORIZONTAL_NOT_OVERLAPPING",
  ],
])
  test(`${name} is unassessed ${code}`, async () => {
    const { out } = await run(gradeOrderFixture({ table }));
    assert.equal(only(out).state, "unassessed");
    assert.equal(only(out).code, code);
  });

test("strict finite fractional separation is not widened into tolerance", async () => {
  const above = await run(gradeOrderFixture({ table: { ...ABOVE, y: 720.000001 } }));
  assert.equal(only(above.out).state, "inversion-observed");
  const below = await run(gradeOrderFixture({ table: { ...BELOW, y: 699.499999, height: 0.5 } }));
  assert.equal(only(below.out).state, "inversion-not-observed");
});

test("bbox rejects malformed geometry on marker and narrative with fixed first code", async () => {
  const mutations = [
    (b) => delete b.bbox,
    (b) => {
      b.bbox = null;
    },
    (b) => {
      b.bbox = [];
    },
    (b) => {
      b.bbox.rotation = 0;
    },
    (b) => {
      delete b.bbox.width;
    },
    (b) => {
      b.bbox.y = "730";
    },
    (b) => {
      b.bbox.y = true;
    },
    (b) => {
      b.bbox.x = -1;
    },
    (b) => {
      b.bbox.height = 0;
    },
    (b) => {
      b.bbox.height = -1;
    },
    (b) => {
      b.bbox.width = true;
    },
    (b) => {
      b.bbox.y = null;
    },
    (b) => {
      b.bbox.y = 1e7;
    },
    (b) => {
      b.bbox.y = 9999990;
      b.bbox.height = 20;
    },
    (b) => {
      b.bbox.x = 9999990;
      b.bbox.width = 20;
    },
    (b) => {
      b.bbox.page = true;
    },
    (b) => {
      b.bbox.page = "1";
    },
    (b) => {
      b.bbox.page = 1.5;
    },
    (b) => {
      b.bbox.page = 0;
    },
  ];
  for (const target of [1, 2])
    for (const mutate of mutations) {
      const f = gradeOrderFixture({ table: ABOVE, pages: 2 });
      mutate(f.data.blocks[target]);
      const block = only((await run(f)).out);
      assert.deepEqual([block.state, block.code], ["unassessed", "BBOX_INVALID"]);
    }
});

test("bbox page mismatch precedes page-different and layout predicates", async () => {
  for (const target of [1, 2]) {
    const f = gradeOrderFixture({ table: ABOVE, pages: 2 });
    f.data.blocks[target].bbox.page = 2;
    assert.equal(only((await run(f)).out).code, "BBOX_PAGE_MISMATCH");
  }
});

test("cross-page y coordinates are never compared", async () => {
  const { out } = await run(gradeOrderFixture({ table: ABOVE, pages: 2, tablePage: 2 }));
  assert.deepEqual([only(out).state, only(out).code], ["unassessed", "PAGE_DIFFERENT"]);
});

test("base root rejects nonfinite JSON before malformed order context", async () => {
  const n = await baseApi(),
    analyze = await receiptApi();
  const f = gradeOrderFixture();
  f.data.blocks[2].bbox.y = "NONFINITE_PLACEHOLDER";
  const raw = JSON.stringify(f.data).replace('"NONFINITE_PLACEHOLDER"', "1e999");
  let expected;
  try {
    await n.analyzeLocalNarratives(raw, JSON.stringify(f.ctx));
  } catch (error) {
    expected = error;
  }
  assert.ok(expected);
  await assert.rejects(analyze(raw, JSON.stringify(f.ctx), "PRIVATE_SENTINEL"), (error) => {
    assert.equal(error.message, expected.message);
    return fixedError(error);
  });
});

test("base narrative-context errors take precedence over order-context errors", async () => {
  const p = await prepare(),
    analyze = await receiptApi();
  const badNarrative = JSON.stringify({
    ...JSON.parse(p.narrativeContextJson),
    unknown: "PRIVATE_SENTINEL",
  });
  let expected;
  try {
    await p.n.analyzeLocalNarratives(p.dataJson, badNarrative);
  } catch (error) {
    expected = error;
  }
  assert.ok(expected);
  await assert.rejects(analyze(p.dataJson, badNarrative, "{"), (error) => {
    assert.equal(error.message, expected.message);
    return fixedError(error);
  });
});

test("partial or invalid grade marker remains BASE_NOT_MAPPED, without a salvaged marker", async () => {
  for (const text of ["[2 학년]", "2학년", "[4학년]", "설명 [2학년]", "[2학년] 뒤 설명", ""]) {
    const f = gradeOrderFixture({ table: ABOVE });
    Object.assign(f.data.blocks[1], { type: "paragraph", text });
    const { out, base } = await run(f);
    assert.equal(base.narratives.length, 0);
    assert.deepEqual(only(out), {
      blockId: "p1-b2",
      markerBlockId: null,
      state: "unassessed",
      code: "BASE_NOT_MAPPED",
    });
  }
});

test("marker comes from base provenance, not nearest geometry or a later grade title", async () => {
  const f = gradeOrderFixture({ table: ABOVE });
  f.data.blocks.push({
    type: "heading",
    pageNumber: 1,
    text: "[3학년]",
    bbox: { page: 1, ...MARKER, y: 725 },
  });
  const { out, base } = await run(f);
  assert.equal(base.narratives[0].grade.value, 2);
  assert.equal(only(out).markerBlockId, "p1-b1");
  assert.equal(only(out).state, "inversion-observed");
});

test("flat paragraph marker is supported, but every list marker is unassessed", async () => {
  const f = gradeOrderFixture({ table: ABOVE });
  f.data.blocks[1].type = "paragraph";
  assert.equal(only((await run(f)).out).state, "inversion-observed");
  f.data.blocks[1].type = "list";
  const { out, base } = await run(f);
  assert.equal(base.narratives.length, 1);
  assert.equal(only(out).code, "NESTED_UNSUPPORTED");
});

test("items or children key presence is unsupported even empty or wrong-shaped", async () => {
  for (const target of [1, 2])
    for (const key of ["items", "children"])
      for (const value of [[], [{ text: "PRIVATE_SENTINEL" }], null, {}, "", false]) {
        const f = gradeOrderFixture({ table: ABOVE });
        f.data.blocks[target][key] = value;
        f.data.blocks[target].bbox = null; // Nested precedes bbox validation.
        const { out, base } = await run(f);
        assert.equal(base.narratives.length, 1);
        assert.equal(only(out).state, "unassessed");
        assert.equal(only(out).code, "NESTED_UNSUPPORTED");
      }
});

test("whole table supplied box is used without inventing cell-row positions", async () => {
  const f = gradeOrderFixture({ table: { ...ABOVE, y: 680, height: 80 } });
  f.data.blocks[2].table.cells[1][0].bbox = { page: 1, ...ABOVE };
  const { out } = await run(f);
  assert.equal(only(out).code, "VERTICAL_OVERLAP");
});

test("empty body and individual non-applicable fields remain byte-identical", async () => {
  for (const kind of ["subject", "individual"])
    for (const body of ["", " \t", ORDER_BODY]) {
      const { base, after, out } = await run(gradeOrderFixture({ table: ABOVE, kind, body }));
      assert.equal(JSON.stringify(base), JSON.stringify(after));
      assert.equal(base.narratives[0].bodyState, body.trim() ? "value" : "missing");
      // Existing base has no ledger narrativeIndex or segment for the zero-length body.
      // Do not invent its block attribution from array position.
      assert.equal(only(out).state, body.length ? "inversion-observed" : "unassessed");
      assert.equal(only(out).markerBlockId, body.length ? "p1-b1" : null);
      if (!body.length) assert.equal(only(out).code, "BASE_NOT_MAPPED");
      if (kind === "individual") {
        assert.equal(base.narratives[0].subject.state, "not-applicable");
        assert.equal(base.narratives[0].semester.state, "not-applicable");
      }
    }
});

test("multiple narrative entries count once per selected ledger block and retain anchors", async () => {
  const f = localNarrativeFixture();
  f.data.blocks[1].bbox = { page: 1, ...MARKER };
  f.data.blocks[4].bbox = { page: 1, ...ABOVE };
  const { out, base, after } = await run({ data: f.data, ctx: f.proposedContext });
  assert.equal(base.narratives.length, 2);
  assert.equal(out.coverage.selectedBlocks, 1);
  assert.equal(out.coverage.assessedBlocks, 1);
  assert.equal(out.coverage.inversionObserved, 1);
  assert.equal(only(out).markerBlockId, "p1-b1");
  assert.deepEqual(after.narratives, base.narratives);
  assert.deepEqual(after.ledger, base.ledger);
});

test("coverage includes unmapped selected blocks and does not count unselected blocks", async () => {
  const f = gradeOrderFixture({ table: ABOVE });
  f.data.blocks.push(narrativeBlock({ box: BELOW }));
  f.ctx.blockKinds["p1-b3"] = "subject";
  const invalid = narrativeBlock();
  delete invalid.bbox;
  f.data.blocks.push(invalid);
  f.ctx.blockKinds["p1-b4"] = "subject";
  f.ctx.blockKinds["p1-b99"] = "subject";
  f.data.blocks.push(narrativeBlock({ box: ABOVE })); // Deliberately unselected.
  const { out } = await run(f);
  assert.deepEqual(out.coverage, {
    scope: "selected-narrative-blocks-only",
    selectedBlocks: 4,
    assessedBlocks: 2,
    inversionObserved: 1,
    unassessedBlocks: 2,
  });
  assert.deepEqual(
    out.blocks.map((b) => [b.blockId, b.code]),
    [
      ["p1-b2", "GRADE_ORDER_INVERSION_OBSERVED"],
      ["p1-b3", null],
      ["p1-b4", "BBOX_INVALID"],
      ["p1-b99", "BASE_NOT_MAPPED"],
    ],
  );
});

test("empty selection yields a zero denominator without complete or verified state", async () => {
  const f = gradeOrderFixture();
  f.ctx.blockKinds = {};
  const { out } = await run(f);
  assert.deepEqual(out.blocks, []);
  assert.deepEqual(out.coverage, {
    scope: "selected-narrative-blocks-only",
    selectedBlocks: 0,
    assessedBlocks: 0,
    inversionObserved: 0,
    unassessedBlocks: 0,
  });
});

test("excluded and unsupported selected ledger blocks remain in the denominator", async () => {
  for (const disposition of ["excluded", "unsupported"]) {
    const f = gradeOrderFixture({ table: ABOVE });
    if (disposition === "excluded") f.data.blocks[1].text = "8. 별도 가상 절";
    else {
      f.data.blocks[2].table.rows = 1;
      f.data.blocks[2].table.cells = [[{ text: ORDER_BODY, rowSpan: 1, colSpan: 1 }]];
    }
    f.data.blocks[2].children = [];
    f.data.blocks[2].bbox = null;
    const { out, base } = await run(f);
    assert.equal(base.ledger[0].disposition, disposition);
    assert.deepEqual(only(out), {
      blockId: "p1-b2",
      markerBlockId: null,
      state: "unassessed",
      code: "BASE_NOT_MAPPED",
    });
    assert.equal(out.coverage.selectedBlocks, 1);
    assert.equal(out.coverage.unassessedBlocks, 1);
  }
});

test("order context requires exactly three keys and a declared known profile", async () => {
  const p = await prepare(),
    analyze = await receiptApi();
  const variants = [null, [], {}, { ...p.order, unknown: "PRIVATE_SENTINEL" }];
  for (const name of Object.keys(p.order)) {
    const missing = { ...p.order };
    delete missing[name];
    variants.push(missing);
  }
  for (const layoutProfile of [
    null,
    false,
    1,
    [],
    "",
    "bottom-left",
    "kordoc-bottom-left-footer-1",
  ])
    variants.push({ ...p.order, layoutProfile });
  for (const name of ["parentDataDigest", "narrativeContextDigest"])
    for (const bad of [null, 1, "A".repeat(64), "0".repeat(63), "g".repeat(64)])
      variants.push({ ...p.order, [name]: bad });
  for (const variant of variants)
    await assert.rejects(
      analyze(p.dataJson, p.narrativeContextJson, JSON.stringify(variant)),
      fixedError,
    );
});

test("order context rejects duplicate decoded keys, prototype keys, depth and byte overflow", async () => {
  const p = await prepare(),
    analyze = await receiptApi();
  const valid = JSON.stringify(p.order);
  const variants = [
    // Exactly three pairs, including two decoded-equivalent keys.
    `{"parentDataDigest":"${p.order.parentDataDigest}","parent\\u0044ataDigest":"${p.order.parentDataDigest}","layoutProfile":"${PROFILE}"}`,
    valid.replace("{", '{"layoutProfile":"PRIVATE_SENTINEL",'),
    valid.replace("{", '{"layout\\u0050rofile":"PRIVATE_SENTINEL",'),
    valid.replace("{", '{"__proto__":{},'),
    valid.replace("{", '{"unknown":{"x":1,"x":2},'),
    " ".repeat(65537) + valid,
    JSON.stringify({ ...p.order, unknown: "한".repeat(22000) }),
    "[".repeat(33) + "0" + "]".repeat(33),
    '{"layoutProfile":"\\ud800"}',
    "{",
    "PRIVATE_SENTINEL",
  ];
  for (const raw of variants)
    await assert.rejects(analyze(p.dataJson, p.narrativeContextJson, raw), fixedError);
});

test("each stale digest yields no claims but retains the selected coverage denominator", async () => {
  for (const name of ["parentDataDigest", "narrativeContextDigest"]) {
    const { out } = await run(gradeOrderFixture({ table: ABOVE }), { [name]: "0".repeat(64) });
    assert.deepEqual(out.blocks, []);
    assert.ok(out.issues.some((issue) => issue.code === "RECEIPT_BINDING_MISMATCH"));
    assert.deepEqual(out.coverage, {
      scope: "selected-narrative-blocks-only",
      selectedBlocks: 1,
      assessedBlocks: 0,
      inversionObserved: 0,
      unassessedBlocks: 1,
    });
  }
});

test("bbox-only change invalidates receipt binding while semantic digest stays unchanged", async () => {
  const f = gradeOrderFixture();
  const p = await prepare(f),
    analyze = await receiptApi();
  const changed = structuredClone(f);
  changed.data.blocks[2].bbox = { page: 1, ...ABOVE };
  const dataJson = JSON.stringify(changed.data);
  assert.notEqual(await p.n.fingerprintLocalNarrativeInput(dataJson), p.base.parentDataDigest);
  const semantic = await import("../lib/trace/record-extract/local-semantic.ts");
  const semanticContext = JSON.stringify({ curriculum: 2022, tableKinds: {} });
  assert.equal(
    (await semantic.analyzeLocalSemantic(p.dataJson, semanticContext)).parentDataDigest,
    (await semantic.analyzeLocalSemantic(dataJson, semanticContext)).parentDataDigest,
  );
  const currentBase = await p.n.analyzeLocalNarratives(dataJson, p.narrativeContextJson);
  const out = await analyze(dataJson, p.narrativeContextJson, JSON.stringify(p.order));
  invariant(out, currentBase, p.order);
  assert.deepEqual(out.blocks, []);
  assert.ok(out.issues.some((issue) => issue.code === "RECEIPT_BINDING_MISMATCH"));
});

test("narrative context-only changes invalidate the bound receipt", async () => {
  const p = await prepare(),
    analyze = await receiptApi();
  const changed = JSON.parse(p.narrativeContextJson);
  changed.blockKinds = {};
  const narrativeContextJson = JSON.stringify(changed);
  const base = await p.n.analyzeLocalNarratives(p.dataJson, narrativeContextJson);
  assert.equal(base.parentDataDigest, p.base.parentDataDigest);
  assert.notEqual(base.contextDigest, p.base.contextDigest);
  const out = await analyze(p.dataJson, narrativeContextJson, JSON.stringify(p.order));
  invariant(out, base, p.order);
  assert.deepEqual(out.blocks, []);
  assert.ok(out.issues.some((issue) => issue.code === "RECEIPT_BINDING_MISMATCH"));
});

test("canonical key ordering and whitespace do not change deterministic receipt digests", async () => {
  const p = await prepare(),
    analyze = await receiptApi();
  const a = await analyze(p.dataJson, p.narrativeContextJson, JSON.stringify(p.order));
  const reversed = Object.fromEntries(Object.entries(p.order).reverse());
  const b = await analyze(
    JSON.stringify(JSON.parse(p.dataJson), null, 2),
    JSON.stringify(JSON.parse(p.narrativeContextJson), null, 2),
    JSON.stringify(reversed, null, 2),
  );
  invariant(a, p.base, p.order);
  invariant(b, p.base, reversed);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test("no source text or supplied coordinates leak, including through receipt issues", async () => {
  const f = gradeOrderFixture({ table: { ...ABOVE, y: 731.375 } });
  f.data.metadata.privateSynthetic = "PRIVATE_SENTINEL";
  const a = (await run(f)).out,
    b = (await run(f)).out;
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.doesNotMatch(JSON.stringify(a), /731\.375|ORDER_BODY_CANARY|PRIVATE_SENTINEL|가상 기록/u);
  for (const forbidden of [
    "bbox",
    "text",
    "raw",
    "grade",
    "subject",
    "semester",
    "narratives",
    "ledger",
    "sourceRef",
  ])
    assert.equal(Object.hasOwn(a, forbidden), false);
});

test("comma-joined property names cannot impersonate bbox keys", async () => {
  for (const target of [1, 2]) {
    const f = gradeOrderFixture({ table: ABOVE });
    const box = f.data.blocks[target].bbox;
    delete box.width;
    delete box.x;
    box["width,x"] = 500;
    const { out } = await run(f);
    assert.equal(only(out).state, "unassessed");
    assert.equal(only(out).code, "BBOX_INVALID");
  }
});
