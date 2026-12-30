// Public synthetic pretests. API_ABSENT is a missing premise, not behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";
import * as candidateApi from "../lib/trace/record-extract/local-candidate.ts";
import { analyzeLocalSemantic } from "../lib/trace/record-extract/local-semantic.ts";
import { analyzeLocalAttendance } from "../lib/trace/record-extract/local-attendance.ts";
import {
  analyzeLocalNarratives,
  fingerprintLocalNarrativeInput,
} from "../lib/trace/record-extract/local-narrative.ts";
import { localNarrativeFixture } from "./fixtures/record-extract/local-narrative-corpus.mjs";
import { reviewDataSchema } from "../lib/trace/record-extract/schemas.ts";

const scope = { viewerId: "synthetic-local-viewer", studentId: "synthetic-local-student" };
const MiB = 1024 * 1024;
const bytes = (v) => new TextEncoder().encode(typeof v === "string" ? v : JSON.stringify(v)).buffer;
const byteLength = (s) => new TextEncoder().encode(s).byteLength;
const clone = (v) => JSON.parse(JSON.stringify(v));
const cell = (text = "") => ({ text, rowSpan: 1, colSpan: 1 });
function fixture() {
  return {
    success: true,
    fileType: "pdf",
    pageCount: 2,
    pages: [
      { pageNumber: 1, markdown: "원본 1쪽 표시" },
      { pageNumber: 2, markdown: "원본 2쪽 표시" },
    ],
    markdown: "원본 문서 표시",
    metadata: { title: "가상 자료" },
    outline: [],
    warnings: [],
    blocks: [
      { id: "synthetic-a", type: "paragraph", pageNumber: 1, text: "가상 원문 A" },
      {
        id: "synthetic-b",
        type: "table",
        pageNumber: 2,
        table: { rows: 1, cols: 2, cells: [[cell("0"), cell("")]] },
      },
      { type: "image", pageNumber: 2, src: "https://invalid.example/synthetic.png" },
    ],
  };
}
const adapt = (f = fixture(), s = scope) => candidateApi.adaptLocalKordoc(bytes(f), s);
async function edit(c, index, change) {
  const raw = JSON.parse(c.blocks[index].json);
  change(raw);
  return candidateApi.editLocalBlock(c, c.blocks[index].id, JSON.stringify(raw));
}
function api() {
  assert.equal(
    typeof candidateApi.materializeLocalAnalysisInput,
    "function",
    "API_ABSENT: materializeLocalAnalysisInput export; not behavioral RED",
  );
  return candidateApi.materializeLocalAnalysisInput;
}
function safeError(error) {
  assert.match(error.message, /^LOCAL_[A-Z0-9_]+$/);
  return true;
}
function verifyProjection(json, c, original) {
  assert.equal(typeof json, "string");
  const ir = JSON.parse(json);
  assert.deepEqual(
    ir.blocks,
    c.blocks.map((b) => JSON.parse(b.json)),
  );
  const rest = { ...ir };
  delete rest.blocks;
  const before = { ...original };
  delete before.blocks;
  assert.deepEqual(rest, before);
  assert.equal(ir.blocks.length, original.blocks.length);
  assert.deepEqual(
    ir.blocks.map((b) => b.pageNumber),
    original.blocks.map((b) => b.pageNumber),
  );
  assert.ok(byteLength(json) <= 4 * MiB);
  assert.equal(reviewDataSchema.safeParse(ir).success, false);
  for (const key of [
    "binding",
    "provenance",
    "contentDigest",
    "seenBlocks",
    "sourceRef",
    "identityMatched",
  ])
    assert.equal(Object.hasOwn(ir, key), false);
  return ir;
}
function tableWithCells(n) {
  return {
    type: "table",
    pageNumber: 1,
    table: { rows: 1, cols: n, cells: [Array.from({ length: n }, () => ({ text: "" }))] },
  };
}
function aggregateCellsFixture() {
  const f = fixture();
  f.metadata = { cells: [Array.from({ length: 10000 }, () => ({ text: "" }))] };
  f.blocks = [{ type: "paragraph", pageNumber: 1, text: "initial" }];
  return f;
}

// Premise tests use only already implemented APIs, without faking WeakSet minting.
test("premise: supported edits change blocks while inputJson remains the original IR", async () => {
  const original = await adapt(),
    changed = await edit(original, 0, (b) => {
      b.text = "가상 수정 A";
    });
  assert.equal(changed.inputJson, original.inputJson);
  assert.equal(JSON.parse(changed.inputJson).blocks[0].text, "가상 원문 A");
  assert.equal(JSON.parse(changed.blocks[0].json).text, "가상 수정 A");
  assert.notEqual(changed.contentDigest, original.contentDigest);
});
test("premise: legal edit can create a global raw-block id duplicate", async () => {
  const c = await edit(await adapt(), 1, (b) => {
    b.id = "synthetic-a";
  });
  assert.equal(JSON.parse(c.blocks[0].json).id, JSON.parse(c.blocks[1].json).id);
});
test("premise: metadata plus current block cells can exceed whole-IR budget after legal edit", async () => {
  const c = await adapt(aggregateCellsFixture());
  const next = await candidateApi.editLocalBlock(
    c,
    c.blocks[0].id,
    JSON.stringify(tableWithCells(10001)),
  );
  assert.equal(JSON.parse(next.inputJson).metadata.cells[0].length, 10000);
  assert.equal(JSON.parse(next.blocks[0].json).table.cells[0].length, 10001);
});

test("unedited materialization is equivalent to original IR and has no operational promotion", async () => {
  const project = api(),
    f = fixture(),
    c = await adapt(f),
    before = clone(c);
  assert.deepEqual(verifyProjection(await project(c, scope), c, f), f);
  assert.deepEqual(c, before);
  assert.equal(c.binding.identityVerified, false);
  assert.equal(c.provenance.sourcePdfDigest.status, "unknown");
});
test("materialization uses all latest edits and preserves metadata and original provenance", async () => {
  const project = api(),
    f = fixture(),
    original = await adapt(f);
  let c = await edit(original, 0, (b) => {
    b.text = "편집한 가상 문장";
  });
  c = await edit(c, 1, (b) => {
    b.table.cells[0][0].text = "7";
    b.table.cells[0][1].text = "0";
  });
  const before = clone(c),
    ir = verifyProjection(await project(c, scope), c, f);
  assert.equal(ir.blocks[0].text, "편집한 가상 문장");
  assert.deepEqual(
    ir.blocks[1].table.cells[0].map((x) => x.text),
    ["7", "0"],
  );
  assert.equal(c.inputJson, original.inputJson);
  assert.deepEqual(c.provenance, original.provenance);
  assert.deepEqual(c, before);
  assert.deepEqual(JSON.parse(original.inputJson), f);
});
test("unsupported blocks and double-digit block indices retain original array order", async () => {
  const project = api(),
    f = fixture();
  f.blocks = Array.from({ length: 12 }, (_, i) => ({
    type: i === 8 ? "image" : "paragraph",
    pageNumber: i < 6 ? 1 : 2,
    ...(i === 8 ? { src: "https://invalid.example/x" } : { text: `가상 ${i}` }),
  }));
  let c = await adapt(f);
  c = await edit(c, 10, (b) => {
    b.text = "가상 10 수정";
  });
  const ir = verifyProjection(await project(c, scope), c, f);
  assert.equal(ir.blocks[10].text, "가상 10 수정");
  assert.equal(ir.blocks[2].text, "가상 2");
  assert.equal(c.blocks[8].support, "unsupported");
  assert.equal(ir.blocks[8].type, "image");
});
test("CRLF, NFD, surrogate pair and inert markup are not display-normalized", async () => {
  const project = api(),
    f = fixture(),
    text = `  ${"가상 기록".normalize("NFD")}\r\n🧪\t<img src=x>\u202e  `;
  const c = await edit(await adapt(f), 0, (b) => {
    b.text = text;
  });
  const ir = verifyProjection(await project(c, scope), c, f);
  assert.equal(ir.blocks[0].text, text);
  assert.notEqual(ir.blocks[0].text, candidateApi.localDisplayText(text));
});
test("mark-only revision does not alter materialized text or analysis fingerprint", async () => {
  const project = api(),
    c = await adapt(),
    before = await project(c, scope);
  const marked = await candidateApi.markLocalBlock(c, c.blocks[1].id);
  assert.notEqual(marked.contentDigest, c.contentDigest);
  assert.equal(marked.seenBlocks.length, 1);
  const after = await project(marked, scope);
  assert.equal(after, before);
  assert.equal(
    await fingerprintLocalNarrativeInput(after),
    await fingerprintLocalNarrativeInput(before),
  );
});
test("semantic-neutral block JSON formatting preserves analysis fingerprint", async () => {
  const project = api(),
    c = await adapt(),
    before = await project(c, scope);
  const raw = JSON.parse(c.blocks[0].json);
  const next = await candidateApi.editLocalBlock(
    c,
    c.blocks[0].id,
    JSON.stringify(Object.fromEntries(Object.entries(raw).reverse()), null, 2),
  );
  const after = await project(next, scope);
  assert.deepEqual(JSON.parse(before), JSON.parse(after));
  assert.equal(
    await fingerprintLocalNarrativeInput(before),
    await fingerprintLocalNarrativeInput(after),
  );
});
test("actual cell edit changes analysis fingerprint", async () => {
  const project = api(),
    c = await adapt(),
    before = await project(c, scope);
  const next = await edit(c, 1, (b) => {
    b.table.cells[0][0].text = "1";
  });
  const after = await project(next, scope);
  assert.notEqual(
    await fingerprintLocalNarrativeInput(before),
    await fingerprintLocalNarrativeInput(after),
  );
});
test("existing store-read minted candidate remains materializable", async () => {
  const project = api(),
    c = await edit(await adapt(), 0, (b) => {
      b.text = "저장된 가상 편집";
    }),
    store = candidateApi.createLocalDraftStore();
  try {
    await store.save(scope, 0, c);
    const saved = store.read(scope);
    assert.ok(saved);
    assert.equal(await project(saved.candidate, scope), await project(c, scope));
  } finally {
    store.dispose();
  }
});
for (const variant of ["clone", "plain object", "null"])
  test(`reject unminted candidate: ${variant}`, async () => {
    const project = api(),
      c = await adapt();
    const forged =
      variant === "clone"
        ? clone(c)
        : variant === "null"
          ? null
          : { kind: "trace.local-candidate-draft" };
    await assert.rejects(project(forged, scope), safeError);
  });
for (const [name, change] of [
  [
    "block text",
    (c) => {
      const b = JSON.parse(c.blocks[0].json);
      b.text = "MUTATION_CANARY";
      c.blocks[0].json = JSON.stringify(b);
    },
  ],
  [
    "inputJson",
    (c) => {
      c.inputJson = "{}";
    },
  ],
  [
    "binding",
    (c) => {
      c.binding.studentId = "other-synthetic";
    },
  ],
  [
    "identity",
    (c) => {
      c.binding.identityVerified = true;
    },
  ],
  [
    "provenance",
    (c) => {
      c.provenance.sourcePdfDigest = { status: "observed", value: "0".repeat(64) };
    },
  ],
  [
    "digest",
    (c) => {
      c.contentDigest = "0".repeat(64);
    },
  ],
  [
    "block order",
    (c) => {
      c.blocks.reverse();
    },
  ],
  [
    "block count",
    (c) => {
      c.blocks.pop();
    },
  ],
  [
    "page metadata",
    (c) => {
      c.blocks[0].page = 2;
    },
  ],
  [
    "id metadata",
    (c) => {
      c.blocks[0].id = "p2-b99";
    },
  ],
  [
    "seen marks",
    (c) => {
      c.seenBlocks = ["p1-b999"];
    },
  ],
])
  test(`reject direct mutation before check: ${name}`, async () => {
    const project = api(),
      c = await adapt();
    change(c);
    await assert.rejects(project(c, scope), safeError);
  });
for (const changed of [
  { ...scope, viewerId: "other-viewer" },
  { ...scope, studentId: "other-student" },
  { viewerId: "", studentId: scope.studentId },
  { viewerId: scope.viewerId, studentId: "x".repeat(201) },
  null,
])
  test(`reject wrong or malformed scope ${JSON.stringify(changed)}`, async () => {
    const project = api(),
      c = await adapt();
    await assert.rejects(project(c, changed), safeError);
  });
test("scope snapshot uses call-time scope even if caller changes it during hash await", async () => {
  const project = api(),
    c = await adapt(),
    requested = { ...scope };
  const pending = project(c, requested);
  requested.viewerId = "late-viewer";
  requested.studentId = "late-student";
  verifyProjection(await pending, c, fixture());
});
test("wrong initial scope cannot become authorized by mutation during hash await", async () => {
  const project = api(),
    c = await adapt(),
    requested = { ...scope, studentId: "wrong-initial" };
  const pending = project(c, requested);
  requested.studentId = scope.studentId;
  await assert.rejects(pending, safeError);
});
test("candidate snapshot excludes mutation after invocation", async () => {
  const project = api(),
    c = await adapt(),
    before = clone(c);
  const pending = project(c, scope);
  c.blocks[0].json = JSON.stringify({
    type: "paragraph",
    pageNumber: 1,
    text: "LATE_MUTATION_CANARY",
  });
  c.inputJson = "{}";
  c.binding.studentId = "late-student";
  const text = await pending;
  verifyProjection(text, before, fixture());
  assert.equal(text.includes("LATE_MUTATION_CANARY"), false);
  await assert.rejects(project(c, scope), safeError);
});
test("global duplicate raw IDs created by legitimate edit are rejected by projection", async () => {
  const project = api(),
    original = await adapt(),
    next = await edit(original, 1, (b) => {
      b.id = "synthetic-a";
    });
  assert.equal(JSON.parse(next.blocks[0].json).id, JSON.parse(next.blocks[1].json).id);
  await assert.rejects(project(next, scope), safeError);
  verifyProjection(await project(original, scope), original, fixture());
});
test("valid type change remains allowed while original page and position stay fixed", async () => {
  const project = api(),
    original = await adapt(),
    next = await candidateApi.editLocalBlock(
      original,
      original.blocks[0].id,
      JSON.stringify(tableWithCells(2)),
    );
  const ir = verifyProjection(await project(next, scope), next, fixture());
  assert.equal(ir.blocks[0].type, "table");
  assert.equal(next.blocks[0].id, original.blocks[0].id);
});
test("accepted edited analysis above one MiB is not re-limited as an imported file", async () => {
  const project = api(),
    f = fixture();
  f.blocks = Array.from({ length: 13 }, () => ({ type: "paragraph", pageNumber: 1, text: "" }));
  const original = await adapt(f);
  assert.ok(byteLength(original.inputJson) < MiB);
  let c = original;
  for (let i = 0; i < c.blocks.length; i++)
    c = await edit(c, i, (b) => {
      b.text = String(i % 10).repeat(90000);
    });
  const text = await project(c, scope);
  assert.ok(byteLength(text) > MiB);
  assert.ok(byteLength(text) <= 4 * MiB);
  const ir = verifyProjection(text, c, f);
  assert.equal(ir.blocks[12].text.length, 90000);
  assert.equal(c.inputJson, original.inputJson);
});
test("whole-IR cell budget includes preserved metadata at 20000 and 20001", async () => {
  const project = api(),
    f = aggregateCellsFixture(),
    original = await adapt(f);
  const edge = await candidateApi.editLocalBlock(
    original,
    original.blocks[0].id,
    JSON.stringify(tableWithCells(10000)),
  );
  verifyProjection(await project(edge, scope), edge, f);
  const over = await candidateApi.editLocalBlock(
    original,
    original.blocks[0].id,
    JSON.stringify(tableWithCells(10001)),
  );
  await assert.rejects(project(over, scope), safeError);
});
test("whole-IR node budget combines preserved metadata and legal edited block", async () => {
  const project = api(),
    f = fixture();
  f.metadata = { payload: Array(110000).fill(0) };
  f.blocks = [{ type: "paragraph", pageNumber: 1, text: "" }];
  assert.ok(byteLength(JSON.stringify(f)) < MiB);
  const original = await adapt(f);
  verifyProjection(await project(original, scope), original, f);
  const over = await edit(original, 0, (b) => {
    b.payload = Array(100000).fill(0);
  });
  assert.equal(JSON.parse(over.blocks[0].json).payload.length, 100000);
  await assert.rejects(project(over, scope), safeError);
});
test("whole-IR depth budget counts enclosing root and blocks array", async () => {
  const project = api(),
    f = fixture(),
    original = await adapt(f);
  const nested = (n) => {
    let value = 0;
    while (n--) value = [value];
    return value;
  };
  const edge = await edit(original, 0, (b) => {
    b.payload = nested(29);
  });
  verifyProjection(await project(edge, scope), edge, f);
  const over = await edit(original, 0, (b) => {
    b.payload = nested(30);
  });
  await assert.rejects(project(over, scope), safeError);
});
test("maximum supported string length remains lossless after legal editing", async () => {
  const project = api(),
    f = fixture(),
    value = "가".repeat(100000);
  const c = await edit(await adapt(f), 0, (b) => {
    b.text = value;
  });
  assert.equal(verifyProjection(await project(c, scope), c, f).blocks[0].text, value);
});

test("grade analyzer consumes edited projected credits, not original inputJson", async () => {
  const project = api(),
    f = localNarrativeFixture(),
    c = await adapt(f.data);
  const next = await edit(c, 2, (b) => {
    b.table.cells[1][3].text = "4";
  });
  const context = JSON.stringify(f.proposedContext.courseContext);
  const before = await analyzeLocalSemantic(next.inputJson, context);
  const after = await analyzeLocalSemantic(await project(next, scope), context);
  const credit = (e) =>
    e.gradeTables.find((t) => t.blockId === "p1-b2").rows[0].fields.credits.value;
  assert.equal(credit(before), 2);
  assert.equal(credit(after), 4);
});
function attendanceFixture() {
  const top = Array.from({ length: 15 }, () => cell());
  top[0] = { ...cell("학년"), rowSpan: 2 };
  top[1] = { ...cell("수업일수"), rowSpan: 2 };
  top[14] = { ...cell("특기사항"), rowSpan: 2 };
  ["결석일수", "지각", "조퇴", "결과"].forEach((text, i) => {
    top[2 + i * 3] = { ...cell(text), colSpan: 3 };
  });
  const sub = Array.from({ length: 15 }, (_, i) =>
    cell(i >= 2 && i < 14 ? ["질병", "미인정", "기타"][(i - 2) % 3] : ""),
  );
  const f = fixture();
  f.blocks = [
    {
      type: "table",
      pageNumber: 1,
      table: {
        rows: 3,
        cols: 15,
        cells: [top, sub, ["1", "190", ...Array(12).fill("0"), "PRIVATE_NOTE_CANARY"].map(cell)],
      },
    },
  ];
  return f;
}
test("attendance analyzer consumes edited numeric cells without exposing notes", async () => {
  const project = api(),
    c = await adapt(attendanceFixture()),
    next = await edit(c, 0, (b) => {
      b.table.cells[2][2].text = "3";
    });
  const context = JSON.stringify({ tableKinds: { "p1-b0": "attendance" } });
  const before = await analyzeLocalAttendance(next.inputJson, context),
    after = await analyzeLocalAttendance(await project(next, scope), context);
  assert.equal(before.attendanceTables[0].rows[0].fields["absence.illness"].value, 0);
  assert.equal(after.attendanceTables[0].rows[0].fields["absence.illness"].value, 3);
  assert.equal(JSON.stringify(after).includes("PRIVATE_NOTE_CANARY"), false);
});
test("narrative edited body consumes new input; old hints stay stale until explicitly rebound", async () => {
  const project = api(),
    f = localNarrativeFixture(),
    original = await adapt(f.data);
  const originalText = await project(original, scope);
  const oldContext = {
    ...f.proposedContext,
    parentDataDigest: await fingerprintLocalNarrativeInput(originalText),
  };
  const next = await edit(original, 4, (b) => {
    b.table.cells[1][0].text += " 편집한 가상 결론.";
  });
  const currentText = await project(next, scope);
  assert.notEqual(await fingerprintLocalNarrativeInput(currentText), oldContext.parentDataDigest);
  const stale = await analyzeLocalNarratives(currentText, JSON.stringify(oldContext));
  assert.ok(stale.issues.some((i) => i.code === "HINTS_STALE"));
  assert.equal(stale.narratives.length, 1);
  assert.equal(stale.narratives[0].association.rule, "unresolved");
  const freshContext = {
    ...f.proposedContext,
    parentDataDigest: await fingerprintLocalNarrativeInput(currentText),
  };
  const fresh = await analyzeLocalNarratives(currentText, JSON.stringify(freshContext));
  assert.equal(fresh.narratives.length, 2);
  assert.ok(fresh.narratives[1].segments[0].text.endsWith(" 편집한 가상 결론."));
  assert.equal(next.inputJson, original.inputJson);
  assert.equal(fresh.sourceVerification, "unverified");
});
