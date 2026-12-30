// Public synthetic pretests. API_ABSENT is not a behavioral RED.
import test from "node:test";
import assert from "node:assert/strict";
import {
  localJointNarrativeFixture,
  replaceJointCatalogue,
} from "./fixtures/record-extract/local-joint-narrative-corpus.mjs";
import {
  analyzeLocalNarratives,
  fingerprintLocalNarrativeInput,
} from "../lib/trace/record-extract/local-narrative.ts";
const clone = (x) => structuredClone(x);
const cell = (text) => ({ text, rowSpan: 1, colSpan: 1 });
async function prepare(f = localJointNarrativeFixture()) {
  const raw = JSON.stringify(f.data),
    ctx = { ...f.context, parentDataDigest: await fingerprintLocalNarrativeInput(raw) };
  const context = JSON.stringify(ctx),
    base = await analyzeLocalNarratives(raw, context);
  return {
    f,
    raw,
    context,
    base,
    scope: {
      parentDataDigest: base.parentDataDigest,
      narrativeContextDigest: base.contextDigest,
      excludedCatalogueTables: [],
    },
  };
}
async function run(p, scope = p.scope) {
  let m;
  try {
    m = await import("../lib/trace/record-extract/local-joint-narratives.ts");
  } catch (e) {
    if (e.code === "ERR_MODULE_NOT_FOUND" && e.message.includes("/local-joint-narratives.ts"))
      assert.fail("API_ABSENT: local-joint-narratives; not behavioral RED");
    throw e;
  }
  assert.equal(typeof m.analyzeLocalJointNarratives, "function", "API_ABSENT");
  const result = await m.analyzeLocalJointNarratives(
    p.raw,
    p.context,
    typeof scope === "string" ? scope : JSON.stringify(scope),
  );
  assert.deepEqual(await analyzeLocalNarratives(p.raw, p.context), p.base);
  assert.equal(result.kind, "trace.local-joint-narratives-unverified");
  assert.equal(result.mappingVersion, "TRACE-local-joint-narratives-1");
  assert.equal(result.sourceVerification, "unverified");
  assert.equal(result.identity, "unknown");
  assert.equal(result.parentDataDigest, p.base.parentDataDigest);
  assert.equal(result.contextDigest, p.base.contextDigest);
  assert.match(result.jointDigest, /^[a-f0-9]{64}$/u);
  assert.equal(result.coverage.candidates, result.coverage.joined + result.coverage.deferred);
  assert.equal(result.joints.length, result.coverage.joined);
  return result;
}
const has = (out, code) =>
  assert.ok(
    out.issues.some((i) => i.code === code),
    code,
  );
function joined(out, p, count = 1) {
  assert.equal(out.joints.length, count);
  for (const j of out.joints) {
    assert.equal(j.subjects.length, 2);
    assert.equal(j.association.verification, "unverified");
    assert.deepEqual(j.segment, p.base.narratives[j.narrativeIndex].segments[0]);
    for (const s of j.subjects) {
      const i = s.title.input,
        b = p.f.data.blocks[Number(i.blockId.split("-b")[1])];
      assert.equal(s.title.text, b.table.cells[i.row][i.col].text.slice(i.start, i.end));
      assert.equal(s.subject.state, "value");
      assert.equal(s.subject.value, s.title.text.normalize("NFC"));
      assert.deepEqual(s.subject.inputs[0], i);
      assert.ok(s.subject.inputs.length >= 2);
    }
  }
}
function extraTable(f, block) {
  f.data.blocks.push({ pageNumber: 1, ...block });
  return `p1-b${f.data.blocks.length - 1}`;
}
const exclude = (id) => ({ blockId: id, reason: "caller-non-catalogue-unverified" });
test("joint fixture establishes deferred base and exact raw body before new API", async () => {
  const p = await prepare();
  assert.equal(p.base.issues.filter((i) => i.code === "JOINT_SUBJECT_DEFERRED").length, 1);
  assert.equal(p.base.narratives[0].subject.state, "ambiguous");
  assert.equal(p.base.narratives[0].segments[0].text, " 관찰함. 🧪\r\n");
});
test("joint retains one raw body and both exact catalogue title references", async () => {
  const p = await prepare(),
    out = await run(p);
  joined(out, p);
  const j = out.joints[0];
  assert.deepEqual(
    j.subjects.map((s) => s.subject.value),
    ["가상 수학 A", "가상 수학 B"],
  );
  assert.deepEqual(
    j.subjects.map((s) => [s.title.input.start, s.title.input.end]),
    [
      [0, 7],
      [8, 15],
    ],
  );
  assert.equal(j.semester.state, "missing");
  assert.equal(j.grade.value, 1);
});
test("joint explicit semester retains real evidence for both parts", async () => {
  const p = await prepare(
    localJointNarrativeFixture({ title: "(1학기) 가상 수학 A·가상 수학 B:" }),
  );
  const out = await run(p);
  joined(out, p);
  assert.equal(out.joints[0].semester.state, "value");
  assert.equal(out.joints[0].semester.value, 1);
  assert.ok(out.joints[0].semester.inputs.length >= 3);
});
test("joint full registered single name in other semester blocks split bypass", async () => {
  const f = replaceJointCatalogue(
    localJointNarrativeFixture({ title: "(1학기) 가상 수학 A·가상 수학 B:" }),
    ["가상 수학 A", "가상 수학 B", "가상 수학 A·가상 수학 B"],
  );
  f.data.blocks[2].table.cells[3][0].text = "2";
  const out = await run(await prepare(f));
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_FULL_NAME_REGISTERED");
});
test("joint retains unresolved same-name row as blocking evidence", async () => {
  const f = replaceJointCatalogue(localJointNarrativeFixture(), [
    "가상 수학 A",
    "가상 수학 B",
    "가상 수학 A",
  ]);
  f.data.blocks[2].table.cells[3][1].text = "";
  const out = await run(await prepare(f));
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_COMPONENT_UNRESOLVED");
});
test("joint counts ambiguous decompositions before binding filters", async () => {
  for (const unresolved of [false, true]) {
    const f = replaceJointCatalogue(
      localJointNarrativeFixture({ title: "가상 A·가상 B·가상 C:" }),
      ["가상 A", "가상 B·가상 C", "가상 A·가상 B", "가상 C"],
    );
    if (unresolved) f.data.blocks[2].table.cells[3][1].text = "";
    const out = await run(await prepare(f));
    assert.equal(out.joints.length, 0);
    has(out, "JOINT_DECOMPOSITION_MULTIPLE");
  }
});
test("joint supports registered name containing dot with unique second cut", async () => {
  const p = await prepare(
    replaceJointCatalogue(localJointNarrativeFixture({ title: "가상 A·B·가상 C:" }), [
      "가상 A·B",
      "가상 C",
    ]),
  );
  const out = await run(p);
  joined(out, p);
  assert.deepEqual(
    out.joints[0].subjects.map((s) => s.subject.value),
    ["가상 A·B", "가상 C"],
  );
});
test("joint never doubles same named subject", async () => {
  const out = await run(
    await prepare(localJointNarrativeFixture({ title: "가상 수학 A·가상 수학 A:" })),
  );
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_DECOMPOSITION_NONE");
});
test("joint does not fold internal whitespace or create raw delimiter from Greek dot", async () => {
  for (const title of [
    "가상  수학 A·가상 수학 B:",
    "가상 수학 A\u0387가상 수학 B:",
    "\u00a0가상 수학 A·가상 수학 B:",
  ]) {
    const out = await run(await prepare(localJointNarrativeFixture({ title })));
    assert.equal(out.joints.length, 0);
  }
});
test("joint raw NFD title positions remain original while names are NFC", async () => {
  const p = await prepare(
    localJointNarrativeFixture({ title: "가상 수학 A·가상 수학 B:".normalize("NFD") }),
  );
  const out = await run(p);
  joined(out, p);
  assert.notEqual(out.joints[0].subjects[0].title.text, out.joints[0].subjects[0].subject.value);
});
test("joint supported bare semester and ASCII trim preserve offset grammar", async () => {
  for (const title of [
    "1학기 가상 수학 A\t·\t가상 수학 B:",
    "(1학기)\t가상 수학 A · 가상 수학 B：",
  ]) {
    const p = await prepare(localJointNarrativeFixture({ title }));
    const out = await run(p);
    joined(out, p);
    assert.equal(out.joints[0].semester.value, 1);
  }
});
test("joint explicit semester missing or different never gains a value", async () => {
  for (const sem of ["", "2"]) {
    const f = replaceJointCatalogue(
      localJointNarrativeFixture({ title: "(1학기) 가상 수학 A·가상 수학 B:" }),
      ["가상 수학 A", "가상 수학 B"],
    );
    f.data.blocks[2].table.cells[1][0].text = sem;
    const out = await run(await prepare(f));
    assert.equal(out.joints.length, 0);
  }
});
test("joint duplicate semester rows do not invent missing semester", async () => {
  const f = replaceJointCatalogue(localJointNarrativeFixture(), [
    "가상 수학 A",
    "가상 수학 B",
    "가상 수학 A",
  ]);
  f.data.blocks[2].table.cells[3][0].text = "2";
  const p = await prepare(f),
    out = await run(p);
  joined(out, p);
  assert.equal(out.joints[0].semester.state, "missing");
  assert.equal(out.joints[0].subjects[0].subject.inputs.length, 3);
});
test("joint component group conflict remains deferred", async () => {
  const f = replaceJointCatalogue(localJointNarrativeFixture(), ["가상 수학 A", "가상 수학 B"]);
  f.data.blocks[2].table.cells[2][1].text = "과학";
  const out = await run(await prepare(f));
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_COMPONENT_GROUP_CONFLICT");
});
test("joint unaccounted table blocks candidate without caller scope exclusion", async () => {
  const f = localJointNarrativeFixture();
  extraTable(f, {
    type: "table",
    table: { rows: 1, cols: 3, cells: [[cell("가상 틀"), cell("/"), cell("1")]] },
  });
  const out = await run(await prepare(f));
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_CATALOGUE_UNACCOUNTED");
});
test("joint explicit noncatalogue exclusion preserves assumption and raw input", async () => {
  const f = localJointNarrativeFixture(),
    id = extraTable(f, {
      type: "table",
      table: { rows: 1, cols: 3, cells: [[cell("가상 틀"), cell("/"), cell("1")]] },
    }),
    p = await prepare(f);
  p.scope.excludedCatalogueTables = [exclude(id)];
  const out = await run(p);
  joined(out, p);
  assert.deepEqual(out.excludedCatalogueInputs, [{ blockId: id }]);
});
test("joint selected catalogue table cannot be caller excluded", async () => {
  const p = await prepare();
  p.scope.excludedCatalogueTables = [exclude("p1-b2")];
  const out = await run(p);
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_EXCLUSION_INVALID");
});
test("joint raw grade captions cannot be hidden by noncatalogue exclusion", async () => {
  const f = localJointNarrativeFixture(),
    id = extraTable(f, {
      type: "table",
      table: { rows: 1, cols: 3, cells: [[cell("학기"), cell("교과"), cell("과목")]] },
    }),
    p = await prepare(f);
  p.scope.excludedCatalogueTables = [exclude(id)];
  const out = await run(p);
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_EXCLUSION_INVALID");
});
test("joint duplicate missing nontable narrative or unused exclusions reject batch", async () => {
  for (const ids of [["p1-b0"], ["p1-b999"], ["p1-b4"], ["p1-b0", "p1-b0"]]) {
    const p = await prepare();
    p.scope.excludedCatalogueTables = ids.map(exclude);
    const out = await run(p);
    assert.equal(out.joints.length, 0);
    has(out, "JOINT_EXCLUSION_INVALID");
  }
});
test("joint stale scope binds neither replacement data nor old narrative request", async () => {
  for (const field of ["parentDataDigest", "narrativeContextDigest"]) {
    const p = await prepare();
    p.scope[field] = "0".repeat(64);
    const out = await run(p);
    assert.equal(out.joints.length, 0);
    has(out, "JOINT_BINDING_MISMATCH");
  }
});
test("joint batch processes multiple independent candidate anchors", async () => {
  const f = localJointNarrativeFixture(),
    title = f.title;
  f.data.blocks[4].table.cells[1][0].text += title + f.body;
  f.context.anchorHints.push({ ...f.context.anchorHints[0], start: 26, end: 42 });
  const p = await prepare(f),
    out = await run(p);
  joined(out, p, 2);
  assert.equal(out.coverage.candidates, 2);
});
test("joint missing body and stale base hints remain unaccepted", async () => {
  const p = await prepare(localJointNarrativeFixture({ body: "  " }));
  assert.equal((await run(p)).joints.length, 0);
  const stale = await prepare();
  stale.context = JSON.stringify({
    ...JSON.parse(stale.context),
    parentDataDigest: "0".repeat(64),
  });
  stale.base = await analyzeLocalNarratives(stale.raw, stale.context);
  stale.scope.narrativeContextDigest = stale.base.contextDigest;
  assert.equal((await run(stale)).joints.length, 0);
});
test("joint section and grade scope never pool catalogue rows", async () => {
  for (const marker of ["[2학년]", "7. 교과학습발달상황"]) {
    const f = localJointNarrativeFixture();
    f.data.blocks.splice(4, 0, { type: "heading", pageNumber: 1, text: marker });
    if (marker.startsWith("7."))
      f.data.blocks.splice(5, 0, { type: "paragraph", pageNumber: 1, text: "[1학년]" });
    const ni = f.data.blocks.length - 1,
      id = `p1-b${ni}`;
    f.context.blockKinds = { [id]: "subject" };
    f.context.anchorHints = [{ ...f.context.anchorHints[0], blockId: id }];
    const out = await run(await prepare(f));
    assert.equal(out.joints.length, 0);
  }
});
test("joint long dot title fails without unbounded cut enumeration", async () => {
  const out = await run(
    await prepare(localJointNarrativeFixture({ title: "가상" + "·".repeat(5000) + ":" })),
  );
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_TITLE_LIMIT");
});
test("joint deterministic output binds even unrelated raw metadata", async () => {
  const p = await prepare(),
    a = await run(p),
    b = await run(p);
  assert.deepEqual(a, b);
  p.f.data.metadata.extra = "synthetic change";
  const c = await run(await prepare(p.f));
  assert.notEqual(c.parentDataDigest, a.parentDataDigest);
  assert.notEqual(c.jointDigest, a.jointDigest);
  const text = JSON.stringify(a.issues);
  assert.ok(!text.includes(p.f.body));
  assert.ok(!text.includes(p.f.title));
});

test("joint exclusion cannot hide headerless names even whitespace variants", async () => {
  for (const text of ["가상 수학 A", "가상  수학 A", "가상수학A", "가상 수학 A·가상 수학 B"]) {
    const f = localJointNarrativeFixture(),
      id = extraTable(f, { type: "table", table: { rows: 1, cols: 1, cells: [[cell(text)]] } }),
      p = await prepare(f);
    p.scope.excludedCatalogueTables = [exclude(id)];
    const out = await run(p);
    assert.equal(out.joints.length, 0);
    has(out, "EXCLUSION_NAME_COLLISION");
  }
});
test("joint excludes neither invalid grid nor unselected narrative profile", async () => {
  for (const bad of [true, false]) {
    const f = localJointNarrativeFixture(),
      id = extraTable(
        f,
        bad
          ? {
              type: "table",
              table: { rows: 1, cols: 1, cells: [[{ text: "가상 틀", rowSpan: 0, colSpan: 1 }]] },
            }
          : clone(f.data.blocks[4]),
      ),
      p = await prepare(f);
    p.scope.excludedCatalogueTables = [exclude(id)];
    const out = await run(p);
    assert.equal(out.joints.length, 0);
    has(out, "JOINT_EXCLUSION_INVALID");
  }
});
test("joint scope schema rejects extra keys duplicate members and oversized input", async () => {
  const p = await prepare();
  await assert.rejects(run(p, { ...p.scope, extra: "x" }), /JOINT_CONTEXT_INVALID/u);
  const text = JSON.stringify(p.scope).replace(
    "{",
    '{"parentDataDigest":"' + "0".repeat(64) + '",',
  );
  await assert.rejects(run(p, text), /CONTEXT_DUPLICATE_KEY/u);
  await assert.rejects(run(p, " ".repeat(65537)), /ROOT_LIMIT_EXCEEDED/u);
});
test("joint scope divergence in semantic catalogue blocks guessing", async () => {
  const f = localJointNarrativeFixture();
  f.data.blocks.unshift(
    { type: "paragraph", pageNumber: 1, text: "교과학습발달상황" },
    { type: "paragraph", pageNumber: 1, text: "[1학년]" },
    clone(f.data.blocks[2]),
  );
  f.context.courseContext.tableKinds = { "p1-b2": "main", "p1-b5": "main", "p1-b6": "liberal" };
  f.context.blockKinds = { "p1-b7": "subject" };
  f.context.anchorHints = f.context.anchorHints.map((x) => ({ ...x, blockId: "p1-b7" }));
  const out = await run(await prepare(f));
  assert.equal(out.joints.length, 0);
  has(out, "CATALOGUE_SCOPE_DIVERGENT");
});
test("joint unmatched catalogue reference blocks all candidates", async () => {
  const f = localJointNarrativeFixture();
  f.context.courseContext.tableKinds["p1-b999"] = "main";
  const out = await run(await prepare(f));
  assert.equal(out.joints.length, 0);
  has(out, "CATALOGUE_CONTEXT_INCONSISTENT");
});
test("joint exclusion assumption and reliance are explicit and digest bound", async () => {
  const f = localJointNarrativeFixture(),
    id = extraTable(f, { type: "table", table: { rows: 1, cols: 1, cells: [[cell("가상 틀")]] } }),
    p = await prepare(f);
  p.scope.excludedCatalogueTables = [exclude(id)];
  const out = await run(p);
  joined(out, p);
  assert.deepEqual(out.assumptions, ["caller-declared-non-catalogue-unverified"]);
  assert.deepEqual(out.joints[0].relianceOnExclusions, [id]);
  const partial = await run(p, { ...p.scope, excludedCatalogueTables: [] });
  assert.notEqual(partial.jointDigest, out.jointDigest);
});

test("joint strict exclusion order cannot normalize stale request", async () => {
  const f = localJointNarrativeFixture(),
    x = extraTable(f, { type: "table", table: { rows: 1, cols: 1, cells: [[cell("가상 틀 X")]] } }),
    y = extraTable(f, { type: "table", table: { rows: 1, cols: 1, cells: [[cell("가상 틀 Y")]] } }),
    p = await prepare(f);
  p.scope.excludedCatalogueTables = [exclude(x), exclude(y)];
  joined(await run(p), p);
  p.scope.excludedCatalogueTables.reverse();
  const out = await run(p);
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_EXCLUSION_INVALID");
});
test("joint a bad pair does not erase another good anchor in the same block", async () => {
  const f = localJointNarrativeFixture();
  f.data.blocks[4].table.cells[1][0].text += "가상 수학 A·가상 과학 C:" + f.body;
  f.context.anchorHints.push({ ...f.context.anchorHints[0], start: 26, end: 42 });
  const p = await prepare(f),
    out = await run(p);
  joined(out, p);
  assert.equal(out.coverage.candidates, 2);
  assert.equal(out.coverage.deferred, 1);
  assert.equal(out.joints[0].narrativeIndex, 0);
  has(out, "JOINT_COMPONENT_GROUP_CONFLICT");
});
test("joint unaccounted table in grade1 does not erase independent grade2 candidate", async () => {
  const f = localJointNarrativeFixture();
  extraTable(f, { type: "table", table: { rows: 1, cols: 1, cells: [[cell("가상 틀")]] } });
  extraTable(f, { type: "heading", text: "[2학년]" });
  const catalogue = extraTable(f, clone(f.data.blocks[2])),
    narrative = extraTable(f, clone(f.data.blocks[4]));
  f.context.courseContext.tableKinds[catalogue] = "main";
  f.context.blockKinds[narrative] = "subject";
  f.context.anchorHints.push({ ...f.context.anchorHints[0], blockId: narrative });
  const p = await prepare(f),
    out = await run(p);
  joined(out, p);
  assert.equal(out.coverage.candidates, 2);
  assert.equal(out.coverage.deferred, 1);
  assert.equal(out.joints[0].grade.value, 2);
  has(out, "JOINT_CATALOGUE_UNACCOUNTED");
});

test("joint selected catalogue whitespace variant whole name blocks weaker exclusion bypass", async () => {
  const f = replaceJointCatalogue(localJointNarrativeFixture(), [
    "가상 수학 A",
    "가상 수학 B",
    "가상수학A·가상수학B",
  ]);
  const out = await run(await prepare(f));
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_FULL_NAME_REGISTERED");
});
test("joint selected catalogue component variant blocks even another semester", async () => {
  const f = replaceJointCatalogue(localJointNarrativeFixture(), [
    "가상 수학 A",
    "가상 수학 B",
    "가상수학A",
  ]);
  f.data.blocks[2].table.cells[3][0].text = "2";
  const out = await run(await prepare(f));
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_COMPONENT_VARIANT");
});
test("joint unresolved catalogue name cannot disappear from unique pair proof", async () => {
  const f = replaceJointCatalogue(localJointNarrativeFixture(), ["가상 수학 A", "가상 수학 B", ""]);
  const out = await run(await prepare(f));
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_CATALOGUE_NAME_UNRESOLVED");
});
test("joint variant alternative split cannot be filtered out before uniqueness", async () => {
  const f = replaceJointCatalogue(localJointNarrativeFixture({ title: "가상 A·가상 B·가상 C:" }), [
    "가상 A",
    "가상 B·가상 C",
    "가상A·가상B",
    "가상 C",
  ]);
  const out = await run(await prepare(f));
  assert.equal(out.joints.length, 0);
  has(out, "JOINT_COMPONENT_VARIANT");
});
test("joint large header normalization work is independent of candidate count in same table", async () => {
  const f = localJointNarrativeFixture(),
    header = " ".repeat(20000) + "과목/세부능력및특기사항";
  f.data.blocks[4].table.cells[0][0].text = header;
  f.data.blocks[4].table.cells[1][0].text += f.title + f.body;
  const one = await prepare(clone(f));
  f.context.anchorHints.push({ ...f.context.anchorHints[0], start: 26, end: 42 });
  const two = await prepare(f),
    native = String.prototype.normalize;
  async function count(p) {
    let calls = 0;
    String.prototype.normalize = function (...args) {
      if (String(this) === header) calls++;
      return Reflect.apply(native, this, args);
    };
    try {
      const out = await run(p);
      assert.ok(out.joints.length > 0);
      return calls;
    } finally {
      String.prototype.normalize = native;
    }
  }
  const a = await count(one),
    b = await count(two);
  assert.ok(a > 0);
  assert.equal(b, a, "same large header must not be normalized again per candidate");
});
