// Independent public synthetic pretests. API_ABSENT is a missing premise, not behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { localNarrativeFixture } from "./fixtures/record-extract/local-narrative-corpus.mjs";

const ID = "p1-b4";
const keys = (value, expected) => assert.deepEqual(Object.keys(value).sort(), [...expected].sort());
const cell = (text) => ({ text, rowSpan: 1, colSpan: 1 });
const body = (f) => f.data.blocks[4].table.cells[1][0].text;
const codes = (e) => e.issues.map((x) => x.code);
const ref = (start, end) => ({ blockId: ID, row: 1, col: 0, start, end });
async function api() {
  let m;
  try {
    m = await import("../lib/trace/record-extract/local-narrative.ts");
  } catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND" && error.message.includes("/local-narrative.ts"))
      assert.fail("API_ABSENT: local-narrative.ts missing; not behavioral RED");
    throw error;
  }
  for (const name of ["analyzeLocalNarratives", "fingerprintLocalNarrativeInput"])
    assert.equal(typeof m[name], "function", `API_ABSENT: ${name}; not behavioral RED`);
  return m;
}
async function prepare(f = localNarrativeFixture()) {
  const m = await api();
  const dataJson = JSON.stringify(f.data);
  const ctx = structuredClone(f.proposedContext);
  ctx.parentDataDigest = await m.fingerprintLocalNarrativeInput(dataJson);
  return { m, dataJson, ctx, f };
}
async function analyze(f = localNarrativeFixture()) {
  const { m, dataJson, ctx } = await prepare(f);
  return m.analyzeLocalNarratives(dataJson, JSON.stringify(ctx));
}
function setBody(f, text, labels) {
  f.data.blocks[4].table.cells[1][0].text = text;
  f.proposedContext.anchorHints = labels.map((label) => {
    const start = text.indexOf(label);
    assert.ok(start >= 0);
    return ref(start, start + label.length);
  });
}
function validateInput(input, data) {
  assert.equal(typeof input.blockId, "string");
  const match = /^p([1-9]\d*)-b(0|[1-9]\d*)$/u.exec(input.blockId);
  assert.ok(match);
  const b = data.blocks[Number(match[2])];
  assert.ok(b);
  assert.equal(b.pageNumber, Number(match[1]));
  if (!Object.hasOwn(input, "row")) {
    keys(input, ["blockId"]);
    return;
  }
  assert.ok(Number.isSafeInteger(input.row) && Number.isSafeInteger(input.col));
  const c = b.table?.cells[input.row]?.[input.col];
  assert.ok(c);
  if (!Object.hasOwn(input, "start")) {
    keys(input, ["blockId", "row", "col"]);
    return;
  }
  keys(input, ["blockId", "row", "col", "start", "end"]);
  assert.ok(Number.isSafeInteger(input.start) && Number.isSafeInteger(input.end));
  assert.ok(input.start >= 0 && input.end >= input.start && input.end <= c.text.length);
  for (const at of [input.start, input.end]) {
    assert.equal(
      at > 0 &&
        at < c.text.length &&
        /[\uD800-\uDBFF]/u.test(c.text[at - 1]) &&
        /[\uDC00-\uDFFF]/u.test(c.text[at]),
      false,
    );
  }
}
function invariant(e, f) {
  keys(e, [
    "kind",
    "mappingVersion",
    "identity",
    "sourceVerification",
    "parentDataDigest",
    "contextDigest",
    "catalogueVersion",
    "narratives",
    "ledger",
    "issues",
    "coverage",
  ]);
  assert.equal(e.kind, "trace.local-narrative-unverified");
  assert.equal(e.mappingVersion, "TRACE-local-narrative-1");
  assert.equal(e.identity, "unknown");
  assert.equal(e.sourceVerification, "unverified");
  assert.match(e.parentDataDigest, /^[a-f0-9]{64}$/);
  assert.match(e.contextDigest, /^[a-f0-9]{64}$/);
  assert.ok(e.catalogueVersion === null || typeof e.catalogueVersion === "string");
  const expectedSegments = [];
  for (const [ni, n] of e.narratives.entries()) {
    keys(n, ["kind", "grade", "semester", "subject", "association", "bodyState", "segments"]);
    assert.ok(["subject", "individual"].includes(n.kind));
    keys(n.association, ["rule", "verification"]);
    assert.ok(
      ["caller-offset-anchor", "individual-section", "unresolved"].includes(n.association.rule),
    );
    assert.equal(n.association.verification, "unverified");
    assert.ok(["value", "missing"].includes(n.bodyState));
    for (const field of [n.grade, n.semester, n.subject]) {
      keys(field, ["state", "value", "inputs"]);
      assert.ok(["value", "missing", "ambiguous", "not-applicable"].includes(field.state));
      if (field.state === "value") {
        assert.notEqual(field.value, null);
        assert.ok(field.inputs.length);
      } else assert.equal(field.value, null);
      for (const input of field.inputs) validateInput(input, f.data);
    }
    for (const s of n.segments) {
      keys(s, ["text", "input"]);
      validateInput(s.input, f.data);
      const b = f.data.blocks[Number(s.input.blockId.split("-b")[1])];
      assert.equal(
        s.text,
        b.table.cells[s.input.row][s.input.col].text.slice(s.input.start, s.input.end),
      );
      expectedSegments.push(JSON.stringify([ni, s.input]));
    }
    assert.equal(n.bodyState, n.segments.some((s) => s.text.trim()) ? "value" : "missing");
  }
  const actualSegments = [];
  assert.equal(e.ledger.length, Object.keys(f.proposedContext.blockKinds).length);
  assert.deepEqual(
    e.ledger.map((l) => l.blockId).sort(),
    Object.keys(f.proposedContext.blockKinds).sort(),
  );
  for (const l of e.ledger) {
    if (["excluded", "unsupported"].includes(l.disposition)) {
      keys(l, ["blockId", "disposition", "code"]);
      assert.match(l.code, /^[A-Z][A-Z0-9_]*$/);
      continue;
    }
    keys(l, ["blockId", "disposition", "cells"]);
    assert.ok(["mapped", "partial"].includes(l.disposition));
    assert.equal(l.cells.length, 2);
    for (const cp of l.cells) {
      keys(cp, ["input", "length", "ranges"]);
      validateInput(cp.input, f.data);
      keys(cp.input, ["blockId", "row", "col"]);
      const b = f.data.blocks[Number(cp.input.blockId.split("-b")[1])];
      const text = b.table.cells[cp.input.row][cp.input.col].text;
      assert.equal(cp.length, text.length);
      assert.ok(cp.ranges.length);
      let end = 0;
      for (const r of cp.ranges) {
        keys(r, ["start", "end", "kind", "narrativeIndex"]);
        assert.equal(r.start, end);
        assert.ok(r.end >= r.start);
        end = r.end;
        validateInput({ ...cp.input, start: r.start, end: r.end }, f.data);
        assert.ok(["header", "anchor", "body", "empty"].includes(r.kind));
        if (r.kind === "header" || r.kind === "empty") assert.equal(r.narrativeIndex, null);
        else assert.ok(Number.isSafeInteger(r.narrativeIndex) && e.narratives[r.narrativeIndex]);
        if (r.kind === "empty") assert.equal(text.slice(r.start, r.end).trim(), "");
        if (r.kind === "body")
          actualSegments.push(
            JSON.stringify([r.narrativeIndex, { ...cp.input, start: r.start, end: r.end }]),
          );
      }
      assert.equal(end, text.length);
      if (!text.length)
        assert.deepEqual(cp.ranges, [{ start: 0, end: 0, kind: "empty", narrativeIndex: null }]);
    }
  }
  assert.deepEqual(actualSegments.sort(), expectedSegments.sort());
  for (const issue of e.issues) {
    assert.ok(Object.keys(issue).every((k) => ["code", "input", "hintIndex"].includes(k)));
    assert.match(issue.code, /^[A-Z][A-Z0-9_]*$/);
    if (issue.input) validateInput(issue.input, f.data);
    if (issue.hintIndex !== undefined)
      assert.ok(Number.isSafeInteger(issue.hintIndex) && issue.hintIndex >= 0);
  }
  const c = e.coverage;
  keys(c, [
    "scope",
    "state",
    "selectedBlocks",
    "mappedBlocks",
    "partialBlocks",
    "excludedBlocks",
    "unsupportedBlocks",
    "associatedEntries",
    "unassignedEntries",
    "emptyBodyEntries",
  ]);
  assert.equal(c.scope, "selected-narrative-inputs-only");
  assert.equal(c.selectedBlocks, e.ledger.length);
  for (const d of ["mapped", "partial", "excluded", "unsupported"])
    assert.equal(c[`${d}Blocks`], e.ledger.filter((l) => l.disposition === d).length);
  const empty = e.narratives.filter((n) => n.bodyState === "missing").length;
  const associated = e.narratives.filter(
    (n) =>
      n.bodyState === "value" &&
      n.grade.state === "value" &&
      (n.kind === "individual"
        ? n.subject.state === "not-applicable"
        : n.subject.state === "value"),
  ).length;
  assert.equal(c.emptyBodyEntries, empty);
  assert.equal(c.associatedEntries, associated);
  assert.equal(c.unassignedEntries, e.narratives.length - empty - associated);
  const complete =
    c.selectedBlocks > 0 &&
    c.mappedBlocks === c.selectedBlocks &&
    !c.unassignedEntries &&
    !c.emptyBodyEntries &&
    !e.issues.length;
  assert.equal(c.state, complete ? "complete" : "partial");
}
function unresolved(e, f, code) {
  invariant(e, f);
  assert.equal(e.narratives.length, 1);
  const n = e.narratives[0];
  assert.equal(n.subject.state, "ambiguous");
  assert.equal(n.subject.value, null);
  assert.equal(n.association.rule, "unresolved");
  assert.deepEqual(n.segments, [{ text: body(f), input: ref(0, body(f).length) }]);
  assert.equal(e.coverage.state, "partial");
  if (code) assert.ok(codes(e).includes(code));
}
async function throwsCode(dataJson, contextJson) {
  const m = await api();
  await assert.rejects(m.analyzeLocalNarratives(dataJson, contextJson), (error) =>
    /^[A-Z][A-Z0-9_]*$/.test(error.message),
  );
}

test("fixture premise: offsets are calculated from exact CRLF/NFD/surrogate source", () => {
  const f = localNarrativeFixture(),
    text = body(f);
  for (const [i, label] of [f.expected.first, f.expected.second].entries()) {
    const h = f.proposedContext.anchorHints[i];
    assert.equal(h.start, text.indexOf(label));
    assert.equal(h.end, h.start + label.length);
    assert.equal(text.slice(h.start, h.end), label);
  }
  assert.ok(text.includes("\r\n"));
  assert.ok(text.includes("🧪"));
  assert.notEqual(text, text.normalize("NFC"));
});
test("fingerprint binds canonical same-IR data, preserving cell strings", async () => {
  const m = await api(),
    f = localNarrativeFixture();
  const canonical = (value) =>
    JSON.stringify(value, (_key, child) =>
      child && typeof child === "object" && !Array.isArray(child)
        ? Object.fromEntries(
            Object.keys(child)
              .sort()
              .map((k) => [k, child[k]]),
          )
        : child,
    );
  const text = JSON.stringify(f.data);
  const expected = createHash("sha256")
    .update(
      "trace.narrative.parent.v1\n" +
        canonical({ mappingVersion: "TRACE-local-narrative-1", data: f.data }),
    )
    .digest("hex");
  assert.equal(await m.fingerprintLocalNarrativeInput(text), expected);
  const reordered = Object.fromEntries(Object.entries(f.data).reverse());
  assert.equal(
    await m.fingerprintLocalNarrativeInput(JSON.stringify(reordered, null, 2) + " "),
    expected,
  );
  f.data.blocks[4].table.cells[1][0].text += " ";
  assert.notEqual(await m.fingerprintLocalNarrativeInput(JSON.stringify(f.data)), expected);
});
test("bound two-course flat cell preserves original segments and all partitions", async () => {
  const f = localNarrativeFixture(),
    e = await analyze(f);
  invariant(e, f);
  assert.equal(e.catalogueVersion, "TRACE-local-semantic-1");
  assert.equal(e.coverage.state, "complete");
  assert.deepEqual(e.issues, []);
  assert.deepEqual(
    e.narratives.map((n) => [
      n.kind,
      n.grade.value,
      n.semester.value,
      n.subject.value,
      n.association.rule,
    ]),
    [
      ["subject", 1, 1, "가상 수학 A", "caller-offset-anchor"],
      ["subject", 1, 1, "가상 수학 B", "caller-offset-anchor"],
    ],
  );
  const [a, b] = f.proposedContext.anchorHints;
  assert.deepEqual(
    e.narratives.map((n) => n.segments),
    [
      [{ text: body(f).slice(a.end, b.start), input: ref(a.end, b.start) }],
      [{ text: body(f).slice(b.end), input: ref(b.end, body(f).length) }],
    ],
  );
  assert.ok(e.narratives[0].segments[0].text.includes(f.expected.internalBodyLabel));
  assert.ok(e.narratives[0].grade.inputs.some((x) => x.blockId === "p1-b1"));
  assert.ok(
    e.narratives[0].subject.inputs.some((x) => x.blockId === "p1-b2" && x.row === 1 && x.col === 2),
  );
});
test("hintless preview returns one unassigned full body", async () => {
  const f = localNarrativeFixture();
  f.proposedContext.anchorHints = [];
  const m = await api(),
    e = await m.analyzeLocalNarratives(JSON.stringify(f.data), JSON.stringify(f.proposedContext));
  unresolved(e, f);
});
for (const variant of ["missing", "mismatch", "changed input"])
  test(`stale binding ${variant} discards all requested anchors`, async () => {
    const f = localNarrativeFixture(),
      { m, dataJson, ctx } = await prepare(f);
    if (variant === "missing") delete ctx.parentDataDigest;
    if (variant === "mismatch") ctx.parentDataDigest = "0".repeat(64);
    if (variant === "changed input") f.data.blocks[4].table.cells[1][0].text += " ";
    const text = variant === "changed input" ? JSON.stringify(f.data) : dataJson;
    unresolved(await m.analyzeLocalNarratives(text, JSON.stringify(ctx)), f, "HINTS_STALE");
  });
for (const [name, mutate] of [
  ["duplicate", (hs) => hs.push({ ...hs[0] })],
  ["reverse", (hs) => hs.reverse()],
  [
    "overlap",
    (hs) => {
      hs[1].start = 1;
    },
  ],
  [
    "partial title",
    (hs) => {
      hs[0].start = 1;
    },
  ],
  [
    "missing colon",
    (hs) => {
      hs[0].end--;
    },
  ],
  [
    "body included",
    (hs) => {
      hs[0].end += 3;
    },
  ],
  [
    "outside length",
    (hs) => {
      hs[1].end = 100000;
    },
  ],
  [
    "middle of sentence",
    (hs, f) => {
      hs[1].start = body(f).indexOf("근거");
      hs[1].end = hs[1].start + 2;
    },
  ],
  [
    "surrogate split",
    (hs, f) => {
      hs[1].start = body(f).indexOf("🧪") + 1;
      hs[1].end = hs[1].start + 1;
    },
  ],
  [
    "CRLF split",
    (hs, f) => {
      hs[1].start = body(f).indexOf("\r\n") + 1;
    },
  ],
])
  test(`invalid anchor ${name} preserves whole body without partial salvage`, async () => {
    const f = localNarrativeFixture();
    mutate(f.proposedContext.anchorHints, f);
    const e = await analyze(f);
    unresolved(e, f);
    const indices = new Set(
      e.issues.flatMap((i) => (i.hintIndex === undefined ? [] : [i.hintIndex])),
    );
    for (let i = 0; i < f.proposedContext.anchorHints.length; i++) assert.ok(indices.has(i));
  });
for (const [row, col, blockId] of [
  [0, 0, ID],
  [1, 1, ID],
  [1, 0, "p1-b999"],
])
  test(`wrong hint target ${blockId}/${row}/${col}`, async () => {
    const f = localNarrativeFixture();
    Object.assign(f.proposedContext.anchorHints[1], { row, col, blockId });
    unresolved(await analyze(f), f);
  });
for (const colon of [":", "：", "∶", "﹕"])
  test(`registered colon ${colon} and no inherited semester`, async () => {
    const f = localNarrativeFixture(),
      title = `가상 수학 A ${colon}`;
    setBody(f, `${title} 가상 관찰 기록.`, [title]);
    const e = await analyze(f);
    invariant(e, f);
    assert.equal(e.narratives[0].subject.value, "가상 수학 A");
    assert.deepEqual(e.narratives[0].semester, { state: "missing", value: null, inputs: [] });
    assert.equal(e.coverage.state, "complete");
  });
for (const marker of ["(1학기)", "1학기"])
  test(`balanced optional semester grammar ${marker}`, async () => {
    const f = localNarrativeFixture(),
      title = `\t ${marker}가상 수학 A:`;
    setBody(f, `${title} 가상 기록.`, [title]);
    const e = await analyze(f);
    invariant(e, f);
    assert.equal(e.narratives[0].semester.value, 1);
    assert.equal(e.narratives[0].subject.value, "가상 수학 A");
  });
for (const title of ["(1학기 가상 수학 A:", "1학기) 가상 수학 A:", "(3학기) 가상 수학 A:"])
  test(`invalid semester title ${title}`, async () => {
    const f = localNarrativeFixture();
    setBody(f, `${title} 가상 기록.`, [title]);
    unresolved(await analyze(f), f);
  });
for (const [label, code] of [
  ["가상 미등록 과목:", "SUBJECT_NOT_FOUND"],
  ["가상 수학 A·가상 수학 B:", "JOINT_SUBJECT_DEFERRED"],
])
  test(`structural anchor with unresolved membership ${code} still splits`, async () => {
    const f = localNarrativeFixture(),
      first = "가상 수학 A:";
    setBody(f, `${first} 앞 본문.\n${label} 뒤 본문.`, [first, label]);
    const e = await analyze(f);
    invariant(e, f);
    assert.equal(e.narratives.length, 2);
    assert.equal(e.narratives[0].subject.value, "가상 수학 A");
    assert.equal(e.narratives[1].subject.state, "ambiguous");
    assert.equal(e.narratives[1].association.rule, "caller-offset-anchor");
    assert.ok(codes(e).includes(code));
  });
test("exact single catalogue name containing middle dot wins over joint parsing", async () => {
  const f = localNarrativeFixture();
  f.data.blocks[2].table.cells[1][2].text = "가상 사회·문화";
  const title = "가상 사회·문화:";
  setBody(f, `${title} 가상 기록.`, [title]);
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(e.narratives[0].subject.value, "가상 사회·문화");
  assert.equal(codes(e).includes("JOINT_SUBJECT_DEFERRED"), false);
});
test("catalogue score error does not erase valid course membership", async () => {
  const f = localNarrativeFixture();
  f.data.blocks[2].table.cells[1][4].text = "NOT_A_SCORE";
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(e.narratives[0].subject.value, "가상 수학 A");
});
test("unsupported catalogue structure differs from absent course", async () => {
  const f = localNarrativeFixture();
  f.data.blocks[2].table.cells[0][2].text = "과목 임의추가";
  const e = await analyze(f);
  invariant(e, f);
  assert.ok(codes(e).includes("CATALOGUE_SOURCE_UNSUPPORTED"));
  assert.ok(e.narratives.every((n) => n.subject.state === "ambiguous"));
});
test("semester mismatch never invents a same-semester catalogue row", async () => {
  const f = localNarrativeFixture(),
    title = "(2학기) 가상 수학 A:";
  setBody(f, `${title} 가상 기록.`, [title]);
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(e.narratives[0].subject.state, "ambiguous");
  assert.equal(e.coverage.state, "partial");
});
test("same name across subject groups is ambiguous", async () => {
  const f = localNarrativeFixture();
  const r = f.data.blocks[2].table.cells[3];
  r[0].text = "1";
  r[2].text = "가상 수학 A";
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(e.narratives[0].subject.state, "ambiguous");
});
for (const title of [
  "교과학습발달상황",
  "7. 교 과학습발달상황",
  "７. 교과학습발달상황",
  "1. 인적학적사항",
  "8. 독서활동상황",
])
  test(`strict section entry rejects ${title}`, async () => {
    const f = localNarrativeFixture();
    f.data.blocks[0].text = title;
    f.data.blocks[4].table.cells[1][0].text = "SECTION_PRIVATE_CANARY";
    const e = await analyze(f);
    invariant(e, f);
    assert.equal(e.narratives.length, 0);
    assert.equal(e.ledger[0].disposition, "excluded");
    assert.equal(e.ledger[0].code, "SECTION_EXCLUDED");
    assert.equal(JSON.stringify(e).includes("SECTION_PRIVATE_CANARY"), false);
  });
for (const title of [
  "8. 독서활동상황",
  "８. 독서활동상황",
  "17. 알 수 없는 절",
  "7. 교과학습발달상황",
  "알 수 없는 제목",
])
  test(`boundary closes or resets narrative grade: ${title}`, async () => {
    const f = localNarrativeFixture();
    f.data.blocks[3] = { type: "heading", pageNumber: 1, text: title };
    delete f.proposedContext.courseContext.tableKinds["p1-b3"];
    const e = await analyze(f);
    invariant(e, f);
    assert.equal(e.narratives.length, 0);
    assert.ok(["excluded", "unsupported"].includes(e.ledger[0].disposition));
    if (title.startsWith("7.")) assert.equal(e.ledger[0].code, "GRADE_CONTEXT_MISSING");
  });
for (const title of ["[1 학년]", "학년 1", ""])
  test(`missing exact grade marker ${JSON.stringify(title)} never returns body`, async () => {
    const f = localNarrativeFixture();
    f.data.blocks[1].type = "paragraph";
    f.data.blocks[1].text = title;
    const e = await analyze(f);
    invariant(e, f);
    assert.equal(e.narratives.length, 0);
    assert.equal(e.ledger[0].code, "GRADE_CONTEXT_MISSING");
  });
test("repeated exact grade marker can differ in ID from catalogue marker", async () => {
  const f = localNarrativeFixture();
  f.data.blocks[3] = { type: "heading", pageNumber: 1, text: "[1학년]" };
  delete f.proposedContext.courseContext.tableKinds["p1-b3"];
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(e.narratives[0].subject.value, "가상 수학 A");
  assert.ok(e.narratives[0].grade.inputs.some((i) => i.blockId === "p1-b3"));
});
test("different actual grade cannot borrow courses from prior grade", async () => {
  const f = localNarrativeFixture();
  f.data.blocks[3] = { type: "heading", pageNumber: 1, text: "[2학년]" };
  delete f.proposedContext.courseContext.tableKinds["p1-b3"];
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(e.narratives[0].grade.value, 2);
  assert.ok(e.narratives.every((n) => n.subject.state === "ambiguous"));
});
test("no catalogue from a prior separate section instance", async () => {
  const f = localNarrativeFixture();
  const selected = f.data.blocks.pop();
  f.data.blocks.push(
    { type: "heading", pageNumber: 1, text: "7. 교과학습발달상황" },
    { type: "heading", pageNumber: 1, text: "[1학년]" },
    selected,
  );
  f.proposedContext.blockKinds = { "p1-b6": "subject" };
  for (const h of f.proposedContext.anchorHints) h.blockId = "p1-b6";
  const e = await analyze(f);
  invariant(e, f);
  assert.ok(e.narratives.every((n) => n.subject.state === "ambiguous"));
});
test("individual never creates subjects from textual course labels", async () => {
  const f = localNarrativeFixture();
  f.proposedContext.blockKinds[ID] = "individual";
  f.proposedContext.anchorHints = [];
  delete f.proposedContext.courseContext;
  f.data.blocks[4].table.cells[0][0].text = "개인별 세부능력 및 특기사항";
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(e.narratives.length, 1);
  assert.equal(e.catalogueVersion, null);
  const n = e.narratives[0];
  assert.equal(n.kind, "individual");
  assert.equal(n.association.rule, "individual-section");
  for (const k of ["subject", "semester"])
    assert.deepEqual(n[k], { state: "not-applicable", value: null, inputs: [] });
  assert.equal(n.segments[0].text, body(f));
});
test("nonwhitespace prefix becomes unassigned instead of first-course body", async () => {
  const f = localNarrativeFixture(),
    title = "가상 수학 A:";
  setBody(f, `귀속 없는 가상 앞 문장.\n${title} 가상 본문.`, [title]);
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(e.narratives.length, 2);
  assert.equal(e.narratives[0].association.rule, "unresolved");
  assert.equal(e.narratives[1].subject.value, "가상 수학 A");
  assert.equal(
    e.narratives[0].segments[0].text,
    body(f).slice(0, f.proposedContext.anchorHints[0].start),
  );
});
test("identical repeated subject records are neither merged nor deduplicated", async () => {
  const f = localNarrativeFixture(),
    title = "가상 수학 A:",
    text = `${title} 가상 본문.\n${title} 가상 본문.`;
  setBody(f, text, [title]);
  const at = text.lastIndexOf(title);
  f.proposedContext.anchorHints.push(ref(at, at + title.length));
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(e.narratives.length, 2);
  assert.equal(e.coverage.associatedEntries, 2);
  assert.deepEqual(
    e.narratives.map((n) => n.subject.value),
    ["가상 수학 A", "가상 수학 A"],
  );
});
for (const suffix of ["", " \r\n\t"])
  test(`empty-body entry ${JSON.stringify(suffix)} is retained but not associated`, async () => {
    const f = localNarrativeFixture(),
      title = "가상 수학 A:";
    setBody(f, title + suffix, [title]);
    const e = await analyze(f);
    invariant(e, f);
    assert.equal(e.narratives.length, 1);
    assert.equal(e.narratives[0].bodyState, "missing");
    assert.equal(e.coverage.emptyBodyEntries, 1);
    assert.equal(e.coverage.associatedEntries, 0);
    assert.ok(codes(e).includes("NARRATIVE_BODY_MISSING"));
    assert.equal(e.narratives[0].segments.length, suffix ? 1 : 0);
  });
for (const [name, mutate] of [
  [
    "suffix header",
    (t) => {
      t.cells[0][0].text += " 추가";
    },
  ],
  [
    "body span",
    (t) => {
      t.cells[1][0].rowSpan = 2;
    },
  ],
  [
    "extra row",
    (t) => {
      t.rows++;
      t.cells.push([cell("PRIVATE_EXTRA_CANARY")]);
    },
  ],
])
  test(`unsupported narrative profile ${name} returns no text`, async () => {
    const f = localNarrativeFixture();
    mutate(f.data.blocks[4].table);
    const e = await analyze(f);
    invariant(e, f);
    assert.equal(e.narratives.length, 0);
    assert.equal(e.ledger[0].disposition, "unsupported");
    assert.equal(JSON.stringify(e).includes("PRIVATE_EXTRA_CANARY"), false);
  });
test("headerless continuation 1x1 is deferred, never inherited", async () => {
  const f = localNarrativeFixture();
  const t = f.data.blocks[4].table;
  t.rows = 1;
  t.cells = [t.cells[1]];
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(e.narratives.length, 0);
  assert.equal(e.ledger[0].code, "CONTINUATION_SHAPE_DEFERRED");
});
test("unselected registered narrative forces partial without entering selected ledger", async () => {
  const f = localNarrativeFixture();
  f.data.blocks.push(structuredClone(f.data.blocks[4]));
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(e.ledger.length, 1);
  assert.equal(e.narratives.length, 2);
  assert.ok(codes(e).includes("UNSELECTED_NARRATIVE_INPUT"));
  assert.equal(e.coverage.state, "partial");
});
test("empty selection and missing selected block stay partial", async () => {
  for (const selected of [{}, { "p1-b999": "subject" }]) {
    const f = localNarrativeFixture();
    f.proposedContext.blockKinds = selected;
    f.proposedContext.anchorHints = [];
    const e = await analyze(f);
    invariant(e, f);
    assert.equal(e.narratives.length, 0);
    assert.equal(e.coverage.state, "partial");
    if (!Object.keys(selected).length) assert.ok(codes(e).includes("NARRATIVE_INPUT_NOT_FOUND"));
  }
});
test("metadata, markdown and unselected private tables never appear in output", async () => {
  const f = localNarrativeFixture();
  f.data.metadata = { name: "METADATA_PRIVATE_CANARY" };
  f.data.pages[0].markdown = "MARKDOWN_PRIVATE_CANARY";
  f.data.blocks.push({
    type: "table",
    pageNumber: 1,
    table: { rows: 1, cols: 2, cells: [[cell("성명"), cell("IDENTITY_PRIVATE_CANARY")]] },
  });
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(JSON.stringify(e).includes("PRIVATE_CANARY"), false);
});
test("context canonical digest and result are deterministic", async () => {
  const f = localNarrativeFixture(),
    { m, dataJson, ctx } = await prepare(f);
  const a = await m.analyzeLocalNarratives(dataJson, JSON.stringify(ctx));
  const reverse = Object.fromEntries(Object.entries(ctx).reverse());
  reverse.courseContext = {
    tableKinds: Object.fromEntries(Object.entries(ctx.courseContext.tableKinds).reverse()),
    curriculum: 2022,
  };
  const b = await m.analyzeLocalNarratives(dataJson, JSON.stringify(reverse));
  assert.deepEqual(a, b);
  const next = { ...ctx, anchorHints: [ctx.anchorHints[0]] };
  assert.notEqual(
    (await m.analyzeLocalNarratives(dataJson, JSON.stringify(next))).contextDigest,
    a.contextDigest,
  );
});
for (const [name, change] of [
  [
    "top-level value",
    (c) => {
      c.subject = "PRIVATE_INJECTED";
    },
  ],
  [
    "hint name",
    (c) => {
      c.anchorHints[0].subject = "PRIVATE_INJECTED";
    },
  ],
  [
    "course identity",
    (c) => {
      c.courseContext.identity = "matched";
    },
  ],
  [
    "unsafe integer",
    (c) => {
      c.anchorHints[0].end = Number.MAX_SAFE_INTEGER + 1;
    },
  ],
  [
    "fraction offset",
    (c) => {
      c.anchorHints[0].start = 0.5;
    },
  ],
  [
    "string offset",
    (c) => {
      c.anchorHints[0].start = "0";
    },
  ],
  [
    "invalid binding",
    (c) => {
      c.parentDataDigest = "X".repeat(64);
    },
  ],
])
  test(`strict context rejects ${name}`, async () => {
    const f = localNarrativeFixture(),
      { dataJson, ctx } = await prepare(f);
    change(ctx);
    await throwsCode(dataJson, JSON.stringify(ctx));
  });
for (const name of ["literal duplicate", "escaped duplicate", "nested duplicate"])
  test(`raw context rejects ${name} with independently valid values`, async () => {
    const f = localNarrativeFixture(),
      { m, dataJson, ctx } = await prepare(f);
    const clean = JSON.stringify(ctx);
    const baseline = await m.analyzeLocalNarratives(dataJson, clean);
    assert.equal(baseline.coverage.state, "complete");
    let raw;
    if (name === "nested duplicate")
      raw = clean.replace('"p1-b4":"subject"', '"p1-b4":"subject","p1-b4":"subject"');
    else {
      const key = name === "escaped duplicate" ? '"\\u0062lockKinds"' : '"blockKinds"';
      raw = clean.slice(0, -1) + "," + key + ":" + JSON.stringify(ctx.blockKinds) + "}";
    }
    assert.notEqual(raw, clean);
    assert.deepEqual(
      JSON.parse(raw),
      JSON.parse(clean),
      "last-wins JSON.parse alone cannot detect this duplicate",
    );
    await throwsCode(dataJson, raw);
  });
test("prototype context key is rejected", async () => {
  await throwsCode(
    JSON.stringify(localNarrativeFixture().data),
    '{"blockKinds":{},"anchorHints":[],"__proto__":{}}',
  );
});
function manyNarratives(perCell) {
  const f = localNarrativeFixture();
  f.data.blocks.length = 4;
  f.proposedContext.blockKinds = {};
  f.proposedContext.anchorHints = [];
  for (const [i, count] of perCell.entries()) {
    const id = `p1-b${4 + i}`,
      title = "가상 수학 A:";
    let text = "";
    for (let n = 0; n < count; n++) {
      if (n) text += "\n";
      const start = text.length;
      text += title + " 가상 기록.";
      f.proposedContext.anchorHints.push({
        blockId: id,
        row: 1,
        col: 0,
        start,
        end: start + title.length,
      });
    }
    f.data.blocks.push({
      type: "table",
      pageNumber: 1,
      table: { rows: 2, cols: 1, cells: [[cell("과목/세부능력및특기사항")], [cell(text)]] },
    });
    f.proposedContext.blockKinds[id] = "subject";
  }
  return f;
}
for (const [name, below, above] of [
  ["selected blocks", Array(64).fill(1), Array(65).fill(1)],
  ["total hints", [52, 51, 51, 51, 51], [52, 52, 51, 51, 51]],
  ["cell hints", [64], [65]],
])
  test(`isolated limit ${name}: valid boundary succeeds before limit-plus-one rejects`, async () => {
    const low = manyNarratives(below),
      baseline = await analyze(low);
    invariant(baseline, low);
    assert.equal(baseline.coverage.state, "complete");
    assert.equal(
      baseline.narratives.length,
      below.reduce((a, b) => a + b, 0),
    );
    const high = manyNarratives(above),
      { dataJson, ctx } = await prepare(high);
    assert.ok(new TextEncoder().encode(JSON.stringify(ctx)).byteLength < 65536);
    assert.equal(
      new Set(ctx.anchorHints.map((h) => JSON.stringify(h))).size,
      ctx.anchorHints.length,
    );
    for (const h of ctx.anchorHints) {
      const text = high.data.blocks[Number(h.blockId.split("-b")[1])].table.cells[1][0].text;
      assert.equal(text.slice(h.start, h.end), "가상 수학 A:");
      assert.ok(h.start === 0 || text[h.start - 1] === "\n");
    }
    await throwsCode(dataJson, JSON.stringify(ctx));
  });
for (const [name, data] of [
  ["nonstring", null],
  ["malformed", "{"],
])
  test(`invalid raw input ${name}`, async () => {
    const m = await api();
    await assert.rejects(m.fingerprintLocalNarrativeInput(data), (e) =>
      /^[A-Z][A-Z0-9_]*$/.test(e.message),
    );
    await throwsCode(data, JSON.stringify({ blockKinds: {}, anchorHints: [] }));
  });
test("four MiB byte cap has valid JSON boundary and plus-one", async () => {
  const m = await api(),
    f = localNarrativeFixture(),
    source = JSON.stringify(f.data);
  const padded = source + " ".repeat(4 * 1024 * 1024 - new TextEncoder().encode(source).byteLength);
  assert.equal(
    await m.fingerprintLocalNarrativeInput(padded),
    await m.fingerprintLocalNarrativeInput(source),
  );
  await assert.rejects(m.fingerprintLocalNarrativeInput(padded + " "), (e) =>
    /^[A-Z][A-Z0-9_]*$/.test(e.message),
  );
});
test("context byte cap has valid bound request at boundary and plus-one", async () => {
  const f = localNarrativeFixture(),
    { m, dataJson, ctx } = await prepare(f),
    source = JSON.stringify(ctx);
  const padded = source + " ".repeat(65536 - new TextEncoder().encode(source).byteLength);
  assert.equal((await m.analyzeLocalNarratives(dataJson, padded)).coverage.state, "complete");
  await throwsCode(dataJson, padded + " ");
});
test("depth cap: parsed same root with 32 versus 33 nested containers", async () => {
  const m = await api(),
    f = localNarrativeFixture();
  let nested = 0;
  for (let i = 0; i < 30; i++) nested = [nested];
  f.data.metadata = { nested };
  await m.fingerprintLocalNarrativeInput(JSON.stringify(f.data));
  f.data.metadata.nested = [nested];
  await assert.rejects(m.fingerprintLocalNarrativeInput(JSON.stringify(f.data)), (e) =>
    /^[A-Z][A-Z0-9_]*$/.test(e.message),
  );
});
test("decoded string cap: otherwise valid metadata at 100000 and 100001", async () => {
  const m = await api(),
    f = localNarrativeFixture();
  f.data.metadata = { text: "x".repeat(100000) };
  await m.fingerprintLocalNarrativeInput(JSON.stringify(f.data));
  f.data.metadata.text += "x";
  await assert.rejects(m.fingerprintLocalNarrativeInput(JSON.stringify(f.data)), (e) =>
    /^[A-Z][A-Z0-9_]*$/.test(e.message),
  );
});
test("cell budget: actual rectangular unselected table at 20000 and 20001 total cells", async () => {
  const f = localNarrativeFixture();
  const used = f.data.blocks
    .filter((b) => b.type === "table")
    .reduce((sum, b) => sum + b.table.rows * b.table.cols, 0);
  const extra = {
    type: "table",
    pageNumber: 1,
    table: {
      rows: 20000 - used,
      cols: 1,
      cells: Array.from({ length: 20000 - used }, () => [cell("")]),
    },
  };
  f.data.blocks.push(extra);
  const { m, dataJson, ctx } = await prepare(f);
  await m.analyzeLocalNarratives(dataJson, JSON.stringify(ctx));
  extra.table.rows++;
  extra.table.cells.push([cell("")]);
  // Same valid context: budget rejection must precede stale binding interpretation.
  await throwsCode(JSON.stringify(f.data), JSON.stringify(ctx));
});

test("caller can request the quoted line split but never obtain verified association", async () => {
  const f = localNarrativeFixture();
  const label = "가상 수학 A:";
  const start = body(f).indexOf(f.expected.internalBodyLabel);
  assert.ok(start > 0 && body(f)[start - 1] === "\n");
  f.proposedContext.anchorHints.splice(1, 0, ref(start, start + label.length));
  const e = await analyze(f);
  invariant(e, f);
  assert.deepEqual(
    e.narratives.map((n) => n.subject.value),
    ["가상 수학 A", "가상 수학 A", "가상 수학 B"],
  );
  assert.equal(e.narratives[1].semester.state, "missing");
  assert.ok(e.narratives.every((n) => n.association.verification === "unverified"));
  assert.equal(e.sourceVerification, "unverified");
});
for (const kind of ["subject", "individual"])
  test(`kind and registered header mismatch ${kind} returns no body`, async () => {
    const f = localNarrativeFixture();
    f.proposedContext.blockKinds[ID] = kind;
    f.proposedContext.anchorHints = [];
    f.data.blocks[4].table.cells[0][0].text =
      kind === "subject" ? "개인별세부능력및특기사항" : "과목/세부능력및특기사항";
    f.data.blocks[4].table.cells[1][0].text = "MISMATCH_PRIVATE_CANARY";
    const e = await analyze(f);
    invariant(e, f);
    assert.equal(e.narratives.length, 0);
    assert.equal(e.ledger[0].disposition, "unsupported");
    assert.equal(JSON.stringify(e).includes("MISMATCH_PRIVATE_CANARY"), false);
  });

for (const title of ["[1 학년]", "학년 1", ""])
  test(`unregistered grade-like heading closes scope ${JSON.stringify(title)}`, async () => {
    const f = localNarrativeFixture();
    f.data.blocks[1].text = title;
    f.data.blocks[4].table.cells[1][0].text = "UNKNOWN_HEADING_PRIVATE_CANARY";
    const e = await analyze(f);
    invariant(e, f);
    assert.equal(e.narratives.length, 0);
    assert.equal(e.ledger[0].disposition, "excluded");
    assert.equal(e.ledger[0].code, "SECTION_EXCLUDED");
    assert.equal(JSON.stringify(e).includes("UNKNOWN_HEADING_PRIVATE_CANARY"), false);
  });

test("registered literal subject parentheses are not confused with semester parentheses", async () => {
  const f = localNarrativeFixture(),
    title = "가상 수학(심화):";
  f.data.blocks[2].table.cells[1][2].text = "가상 수학(심화)";
  setBody(f, `${title} 가상 원문.`, [title]);
  const e = await analyze(f);
  invariant(e, f);
  assert.equal(e.narratives[0].subject.value, "가상 수학(심화)");
  assert.equal(e.narratives[0].association.rule, "caller-offset-anchor");
});
test("explicit matched semester retains both literal anchor and catalogue semester inputs", async () => {
  const f = localNarrativeFixture(),
    e = await analyze(f);
  invariant(e, f);
  for (const n of e.narratives) {
    assert.ok(
      n.semester.inputs.some(
        (i) => i.blockId === ID && i.row === 1 && i.col === 0 && Number.isInteger(i.start),
      ),
    );
    assert.ok(n.semester.inputs.some((i) => i.blockId === "p1-b2" && i.col === 0));
  }
});
for (const kind of ["subject", "individual"])
  test(`provided mismatched binding is diagnosed without hints ${kind}`, async () => {
    const f = localNarrativeFixture();
    f.proposedContext.anchorHints = [];
    f.proposedContext.blockKinds[ID] = kind;
    if (kind === "individual") {
      f.data.blocks[4].table.cells[0][0].text = "개인별세부능력및특기사항";
      delete f.proposedContext.courseContext;
    }
    const { m, dataJson, ctx } = await prepare(f);
    ctx.parentDataDigest = "0".repeat(64);
    const e = await m.analyzeLocalNarratives(dataJson, JSON.stringify(ctx));
    invariant(e, f);
    assert.ok(codes(e).includes("HINTS_STALE"));
    assert.equal(e.coverage.state, "partial");
  });
test("hintless subject has a position-only missing-anchor diagnostic", async () => {
  const f = localNarrativeFixture();
  f.proposedContext.anchorHints = [];
  const e = await analyze(f);
  unresolved(e, f, "ANCHOR_HINT_MISSING");
});
test(
  "invalid long whitespace title rejects within bounded child runtime",
  { timeout: 15000 },
  async () => {
    const fixtureURL = new URL(
      "./fixtures/record-extract/local-narrative-corpus.mjs",
      import.meta.url,
    ).href;
    const moduleURL = new URL("../lib/trace/record-extract/local-narrative.ts", import.meta.url)
      .href;
    const script = `
    import assert from 'node:assert/strict';
    import {localNarrativeFixture} from ${JSON.stringify(fixtureURL)};
    import {analyzeLocalNarratives,fingerprintLocalNarrativeInput} from ${JSON.stringify(moduleURL)};
    const f=localNarrativeFixture();
    async function run(){const raw=JSON.stringify(f.data),ctx=structuredClone(f.proposedContext);ctx.parentDataDigest=await fingerprintLocalNarrativeInput(raw);return analyzeLocalNarratives(raw,JSON.stringify(ctx));}
    assert.equal((await run()).coverage.state,'complete');console.log('BASELINE_OK');
    const text=' '.repeat(4800)+'x';f.data.blocks[4].table.cells[1][0].text=text;
    f.proposedContext.anchorHints=[{blockId:'p1-b4',row:1,col:0,start:0,end:text.length}];
    const raw=JSON.stringify(f.data),ctx=structuredClone(f.proposedContext);ctx.parentDataDigest=await fingerprintLocalNarrativeInput(raw);
    assert.equal(text.length,4801);assert.equal(ctx.anchorHints[0].end,text.length);console.log('TARGET_READY');
    const e=await analyzeLocalNarratives(raw,JSON.stringify(ctx));
    assert.equal(e.coverage.state,'partial');assert.equal(e.narratives.length,1);assert.equal(e.narratives[0].association.rule,'unresolved');console.log('TARGET_DONE');
  `;
    const observed = await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          "--import",
          fileURLToPath(new URL("./register.mjs", import.meta.url)),
          "--input-type=module",
          "-e",
          script,
        ],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      let stdout = "",
        stderr = "",
        timer;
      const setup = setTimeout(() => child.kill("SIGKILL"), 10000);
      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString();
        if (stdout.includes("TARGET_READY") && !timer) {
          clearTimeout(setup);
          timer = setTimeout(() => child.kill("SIGKILL"), 4000);
        }
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
      });
      child.on("error", reject);
      child.on("close", (code) => {
        clearTimeout(setup);
        clearTimeout(timer);
        resolve({ stdout, stderr, code });
      });
    });
    assert.ok(
      observed.stdout.includes("BASELINE_OK"),
      "FAULT_PREMISE_ABSENT: normal child API path",
    );
    assert.ok(
      observed.stdout.includes("TARGET_READY"),
      "FAULT_PREMISE_ABSENT: bounded adversarial input prepared",
    );
    assert.equal(
      observed.code,
      0,
      "prepared invalid title must finish without blocking its child process",
    );
    assert.ok(observed.stdout.includes("TARGET_DONE"));
  },
);
