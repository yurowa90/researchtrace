// Public synthetic pretests. Missing candidate API is premise RED, not product RED.
// Only marked inserts and the original selection callback are evaluated in VM.
// Native RGBA/stats, cold canonical URL identity and host completion are root gates.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const bridgePath = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
const source = await readFile(bridgePath, "utf8");
const pinned = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const sha = (text) => createHash("sha256").update(text).digest("hex");
const prefix = "__p8SingleFillSelection";
const fields = [
  "candidate",
  "earlierOverwrite",
  "laterOverwrite",
  "earlierSupport",
  "ineligibleSupport",
  "multipleSupport",
  "noRear",
  "selected",
];
const labels = ["state", "marker", "candidate", "overwrite", "support", "after"];
let api = {};
try {
  api = await import("../scripts/p8-single-fill-selection-candidate.mjs");
} catch (error) {
  if (
    error.code !== "ERR_MODULE_NOT_FOUND" ||
    !error.message.includes("p8-single-fill-selection-candidate.mjs")
  )
    throw error;
}
function needApi() {
  assert.equal(
    typeof api.createSingleFillSelectionCandidate,
    "function",
    "API_ABSENT: createSingleFillSelectionCandidate",
  );
  assert.equal(sha(source), pinned, "PUBLIC_BRIDGE_PREMISE");
}
const parse = (text) => ts.createSourceFile("public.ts", text, ts.ScriptTarget.Latest, true);
const named = (node, name) => !!node && ts.isIdentifier(node) && node.text === name;
function all(node, predicate) {
  const result = [];
  const walk = (part) => {
    if (predicate(part)) result.push(part);
    ts.forEachChild(part, walk);
  };
  walk(node);
  return result;
}
function only(rows, reason) {
  assert.equal(rows.length, 1, reason);
  return rows[0];
}
async function plugin(options = { enabled: true }) {
  needApi();
  const result = await api.createSingleFillSelectionCandidate(root, options);
  assert.equal(result.enforce, "pre");
  for (const key of ["transform", "assertApplied", "configResolved"])
    assert.equal(typeof result[key], "function", key);
  return result;
}
const codeOf = (result) => (typeof result === "string" ? result : result?.code);
function blocks(code) {
  const found = labels
    .map((label) => {
      const begin = `/* P8_SINGLE_FILL_SELECTION:BEGIN:${label} */`;
      const end = `/* P8_SINGLE_FILL_SELECTION:END:${label} */`;
      assert.equal(code.split(begin).length, 2, label);
      assert.equal(code.split(end).length, 2, label);
      const start = code.indexOf(begin),
        bodyStart = start + begin.length,
        bodyEnd = code.indexOf(end);
      assert.ok(bodyEnd >= bodyStart);
      return { label, start, end: bodyEnd + end.length, body: code.slice(bodyStart, bodyEnd) };
    })
    .sort((a, b) => a.start - b.start);
  let removed = 0;
  for (let i = 0; i < found.length; i++) {
    if (i) assert.ok(found[i - 1].end <= found[i].start);
    found[i].originalOffset = found[i].start - removed;
    removed += found[i].end - found[i].start;
  }
  let restored = code;
  for (const b of [...found].reverse())
    restored = restored.slice(0, b.start) + restored.slice(b.end);
  assert.equal(restored, source, "INDEPENDENT_REVERSE_BYTES");
  return Object.fromEntries(found.map((b) => [b.label, b]));
}
async function transformed() {
  const p = await plugin();
  p.configResolved({ server: { hmr: false } });
  const code = codeOf(await p.transform(source, bridgePath));
  assert.equal(typeof code, "string");
  await p.assertApplied();
  return { code, parts: blocks(code) };
}
function anchors(code) {
  const file = parse(code);
  assert.equal(file.parseDiagnostics.length, 0);
  const marker = only(
    all(
      file,
      (n) =>
        ts.isIfStatement(n) &&
        ts.isBlock(n.thenStatement) &&
        ts.isPropertyAccessExpression(n.expression) &&
        named(n.expression.expression, "markerGroups") &&
        n.expression.name.text === "size",
    ),
    "marker block",
  );
  const call = only(
    all(
      marker,
      (n) =>
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        named(n.expression.expression, "tileCandidates") &&
        n.expression.name.text === "forEach",
    ),
    "tile forEach",
  );
  const callback = call.arguments[1];
  assert.ok(ts.isArrowFunction(callback) && ts.isBlock(callback.body));
  const compact = (n) => n.getText(file).replace(/\s+/g, "");
  const overwrite = only(
    all(
      callback,
      (n) =>
        ts.isIfStatement(n) &&
        compact(n.expression) ===
          "overlaps(pixels,other.opaqueOverwritePixels)||overlaps(pixels,other.fullyClearedPixels)",
    ),
    "overwrite",
  );
  const support = only(
    all(
      callback,
      (n) =>
        ts.isIfStatement(n) &&
        compact(n.expression) === "other.id<=front||!eligible[other.id]||rear!==-1",
    ),
    "support rejection",
  );
  const body = call.parent.parent;
  const candidate = only(
    body.statements.filter(
      (n) =>
        ts.isIfStatement(n) &&
        compact(n.expression) === "!eligible[front]" &&
        ts.isContinueStatement(n.thenStatement),
    ),
    "candidate eligibility",
  );
  const after = only(
    body.statements.filter(
      (n) =>
        ts.isIfStatement(n) &&
        compact(n.expression) === "!isolated||rear<0" &&
        ts.isContinueStatement(n.thenStatement),
    ),
    "after guard",
  );
  return { file, marker, call, callback, overwrite, support, body, candidate, after };
}
function harness({ code, parts }) {
  const ast = parse(parts.state.body);
  const read = only(
    ast.statements.filter(
      (n) => ts.isFunctionDeclaration(n) && named(n.name, "readSingleFillSelectionDiagnostic"),
    ),
    "sole read export",
  );
  assert.ok(read.modifiers?.some((n) => n.kind === ts.SyntaxKind.ExportKeyword));
  const vars = ast.statements.filter(ts.isVariableStatement);
  assert.ok(vars.every((n) => (n.declarationList.flags & ts.NodeFlags.Let) !== 0 && !n.modifiers));
  const declarations = vars.flatMap((n) => [...n.declarationList.declarations]);
  assert.equal(declarations.length, 11, "8 counters + pending + 2 booleans only");
  assert.ok(declarations.every((n) => ts.isIdentifier(n.name) && n.name.text.startsWith(prefix)));
  assert.equal(ast.statements.length, vars.length + 1);
  const nums = declarations.filter(
    (n) => n.initializer && ts.isNumericLiteral(n.initializer) && n.initializer.text === "0",
  );
  assert.equal(nums.length, 9);
  const valid = only(
    declarations.filter((n) => n.initializer?.kind === ts.SyntaxKind.TrueKeyword),
    "valid",
  ).name.text;
  const sealed = only(
    declarations.filter((n) => n.initializer?.kind === ts.SyntaxKind.FalseKeyword),
    "sealed",
  ).name.text;
  const returned = only(all(read, ts.isObjectLiteralExpression), "one return shape");
  const names = {};
  for (const key of fields) {
    const prop = only(
      returned.properties.filter((n) => ts.isPropertyAssignment(n) && named(n.name, key)),
      key,
    );
    assert.ok(ts.isIdentifier(prop.initializer));
    names[key] = prop.initializer.text;
  }
  const pending = only(
    nums.filter((n) => !Object.values(names).includes(n.name.text)),
    "pending slot",
  ).name.text;
  const context = vm.createContext(Object.create(null));
  const run = (text) =>
    vm.runInContext(
      ts.transpileModule(text, {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
      }).outputText,
      context,
      { timeout: 1000 },
    );
  run(
    parts.state.body.replace(/\bexport\s+(?=function\s+readSingleFillSelectionDiagnostic\b)/, ""),
  );
  const a = anchors(code);
  // Original callback/conditions, with insertions. No product allocation or downstream witness code.
  run(`function runCandidate() { ${code.slice(a.candidate.end, a.after.getStart(a.file))}
    return { isolated, rear }; }`);
  return {
    context,
    names,
    valid,
    sealed,
    pending,
    run,
    step(label, values = {}) {
      Object.assign(context, values);
      run(parts[label].body);
    },
    trial(fixture, fault) {
      const { rows, front, eligible, order } = fixture;
      let callbacks = 0;
      Object.assign(context, {
        front,
        paint: { source: { paintId: front } },
        paints: rows,
        support: { paints: rows },
        eligible,
        overlaps: (a, b) => {
          const set = new Set(b);
          return a.some((p) => set.has(p));
        },
        visitMarker: () => {
          callbacks++;
          if (fault?.callback === callbacks) throw fault.error;
        },
        tileCandidates: {
          forEach(_pixels, callback) {
            for (let i = 0; i < order.length; i++) {
              if (fault?.accounting === i) throw fault.error;
              callback(order[i]);
            }
          },
        },
      });
      return run("runCandidate()");
    },
    read() {
      const value = run("readSingleFillSelectionDiagnostic()");
      assert.ok(Object.isFrozen(value));
      assert.deepEqual(Object.keys(value).sort(), [...fields, "valid"].sort());
      for (const field of fields)
        assert.ok(
          Number.isSafeInteger(value[field]) && value[field] >= 0 && value[field] <= 10000000,
        );
      assert.equal(typeof value.valid, "boolean");
      return JSON.parse(JSON.stringify(value));
    },
  };
}
const expected = (field, valid = true, candidate = 1) => ({
  ...Object.fromEntries(
    fields.map((name) => [name, name === "candidate" ? candidate : Number(name === field)]),
  ),
  valid,
});
function fixture(kind) {
  const rows = Array.from({ length: 5 }, (_, id) => ({
    id,
    support: [],
    opaqueOverwritePixels: [],
    fullyClearedPixels: [],
  }));
  rows[2].support = [1, 17]; // Sorted, unique throughout: order changes only in synthetic callbacks.
  const eligible = new Uint8Array([0, 0, 1, 1, 1]);
  const order = [0, 1, 2, 3, 4];
  if (kind === "earlierOverwrite") rows[1].opaqueOverwritePixels = [1];
  if (kind === "laterOverwrite") rows[3].fullyClearedPixels = [1];
  if (kind === "earlierSupport") rows[1].support = [1];
  if (kind === "ineligibleSupport") {
    rows[3].support = [1];
    eligible[3] = 0;
  }
  if (kind === "multipleSupport") {
    rows[3].support = [1];
    rows[4].support = [17];
  }
  if (kind === "selected") rows[3].support = [17];
  return { rows, eligible, order, front: 2 };
}
// Independent set predicate: selection iff no overwrite/early/ineligible support,
// and exactly one later eligible overlap. Callback traversal order cannot change this.
function selectable(f) {
  const own = new Set(f.rows[f.front].support);
  const hit = (pixels) => pixels.some((p) => own.has(p));
  let count = 0;
  for (const other of f.rows) {
    if (other.id === f.front) continue;
    if (hit(other.opaqueOverwritePixels) || hit(other.fullyClearedPixels)) return false;
    if (hit(other.support)) {
      if (other.id <= f.front || !f.eligible[other.id]) return false;
      count++;
    }
  }
  return count === 1;
}

test("selection plugin: default/off, exact ID and mandatory application", async () => {
  needApi();
  for (const options of [undefined, { enabled: false }]) {
    const p =
      options === undefined
        ? await api.createSingleFillSelectionCandidate(root)
        : await plugin(options);
    assert.equal(await p.transform("ignored", bridgePath), undefined);
    p.configResolved({ server: { hmr: true } });
    await p.assertApplied();
  }
  const p = await plugin();
  for (const id of [
    bridgePath + "?v=1",
    bridgePath + "?import",
    bridgePath + ".other",
    "two-pass-pixel-bridge.ts",
  ])
    assert.equal(await p.transform(source, id), undefined);
  await assert.rejects(async () => p.assertApplied());
  await p.transform(source, bridgePath);
  await p.assertApplied();
});
test("selection plugin: marker options and HMR are exclusive before execution", async () => {
  needApi();
  for (const key of [
    "markerDetails",
    "markerCauseDetails",
    "markerGlyphDetails",
    "markerGlyphRelations",
  ])
    await assert.rejects(() =>
      api.createSingleFillSelectionCandidate(root, { enabled: true, [key]: true }),
    );
  for (const config of [{}, { server: {} }, { server: { hmr: true } }, { server: { hmr: {} } }]) {
    const p = await plugin();
    await assert.rejects(async () => p.configResolved(config));
  }
  (await plugin()).configResolved({ server: { hmr: false } });
});
test("selection plugin: raw-pin rejection of prefix mutations and simultaneous plugins", async () => {
  // Prefix mutations fail the full raw-source pin. This does not directly execute
  // instrument()'s later identifier-collision guard branch.
  for (const mutation of [
    source + "\n",
    ...[
      prefix,
      "P8_SINGLE_FILL_SELECTION",
      "__p8SingleFillCounter",
      "P8_SINGLE_FILL_COUNTER",
      "readSingleFillSelectionDiagnostic",
    ].map((s) => source + `\n// ${s}`),
  ]) {
    await assert.rejects(async () => (await plugin()).transform(mutation, bridgePath));
  }
  needApi();
  const oldApi = await import("../scripts/p8-single-fill-counter-candidate.mjs");
  const old = await oldApi.createSingleFillCounterCandidate(root, { enabled: true });
  const current = await plugin();
  const oldCode = codeOf(await old.transform(source, bridgePath));
  const newCode = codeOf(await current.transform(source, bridgePath));
  await assert.rejects(async () => current.transform(oldCode, bridgePath));
  await assert.rejects(async () => old.transform(newCode, bridgePath));
});
test("selection inserts: six unique AST sites, reverse bytes, private writes and no calls", async () => {
  const t = await transformed(),
    a = anchors(source),
    p = t.parts;
  const within = (label, lo, hi) =>
    assert.ok(p[label].originalOffset >= lo && p[label].originalOffset <= hi, label);
  within(
    "marker",
    a.marker.thenStatement.getStart(a.file) + 1,
    a.marker.thenStatement.statements[0].getStart(a.file),
  );
  const body = [...a.body.statements],
    ci = body.indexOf(a.candidate),
    fi = body.indexOf(a.call.parent);
  assert.equal(body[fi + 1], a.after, "forEach and original continue are adjacent");
  within("candidate", a.candidate.end, body[ci + 1].getStart(a.file));
  within("after", a.call.parent.end, a.after.getStart(a.file));
  for (const [label, gate] of [
    ["overwrite", a.overwrite],
    ["support", a.support],
  ]) {
    assert.equal(gate.thenStatement.statements.length, 2);
    assert.equal(gate.thenStatement.statements[0].getText(a.file), "isolated = false;");
    assert.ok(ts.isReturnStatement(gate.thenStatement.statements[1]));
    within(
      label,
      gate.thenStatement.getStart(a.file) + 1,
      gate.thenStatement.statements[0].getStart(a.file),
    );
  }
  assert.equal(p.state.originalOffset, source.length);
  const generated = parse(t.code);
  assert.equal(generated.parseDiagnostics.length, 0);
  only(
    generated.statements.filter(
      (n) => ts.isFunctionDeclaration(n) && named(n.name, "readSingleFillSelectionDiagnostic"),
    ),
    "top-level read",
  );
  for (const label of labels.filter((n) => n !== "state")) {
    const ast = parse(p[label].body);
    assert.equal(ast.parseDiagnostics.length, 0);
    assert.equal(
      all(
        ast,
        (n) =>
          ts.isCallExpression(n) ||
          ts.isNewExpression(n) ||
          ts.isFunctionLike(n) ||
          ts.isIterationStatement(n, false) ||
          ts.isArrayLiteralExpression(n) ||
          ts.isObjectLiteralExpression(n) ||
          ts.isAwaitExpression(n) ||
          ts.isDeleteExpression(n) ||
          ts.isThrowStatement(n),
      ).length,
      0,
      label,
    );
    for (const n of all(
      ast,
      (n) =>
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        n.operatorToken.kind <= ts.SyntaxKind.LastAssignment,
    ))
      assert.ok(ts.isIdentifier(n.left) && n.left.text.startsWith(prefix));
    for (const n of all(
      ast,
      (n) =>
        (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) &&
        [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(n.operator),
    ))
      assert.ok(ts.isIdentifier(n.operand) && n.operand.text.startsWith(prefix));
  }
  harness(t);
});
test("selection VM: seven independent outcomes and structural selection oracle", async () => {
  const t = await transformed();
  for (const field of fields.slice(1)) {
    const h = harness(t),
      f = fixture(field),
      outcome = h.trial(f);
    assert.equal(outcome.isolated && outcome.rear >= 0, selectable(f));
    assert.deepEqual(h.read(), expected(field));
  }
});
test("selection VM: overwrite and original support short-circuit priorities", async () => {
  const t = await transformed();
  const cases = [
    [
      "earlierOverwrite",
      (f) => {
        f.rows[1].support = [1];
      },
    ],
    [
      "earlierSupport",
      (f) => {
        f.eligible[1] = 0;
      },
    ],
    [
      "ineligibleSupport",
      (f) => {
        f.rows[4].support = [17];
        f.order = [4, 3, 2, 1, 0];
      },
    ],
  ];
  for (const [field, mutate] of cases) {
    const h = harness(t),
      f = fixture(field);
    mutate(f);
    h.trial(f);
    assert.deepEqual(h.read(), expected(field));
  }
});
test("selection VM: duplicate-callback stress preserves first rejection only", async () => {
  const t = await transformed(),
    f = fixture("earlierSupport");
  f.rows[3].fullyClearedPixels = [17];
  // Only the callback traversal is changed; paint IDs and sorted support never change.
  // Deliberately repeated callbacks stress the rejection guard. This is not
  // evidence for the real tile index's queryCandidates deduplication.
  for (const [order, field] of [
    [[1, 3, 1, 4, 2], "earlierSupport"],
    [[3, 1, 3, 4, 2], "laterOverwrite"],
  ]) {
    const h = harness(t);
    f.order = order;
    const result = h.trial(f);
    assert.equal(selectable(f), false);
    assert.equal(result.isolated && result.rear >= 0, false);
    assert.deepEqual(h.read(), expected(field));
  }
});
test("selection VM: all unique five-ID permutations preserve selected/noRear outcomes", async () => {
  function* permutations(ids) {
    if (ids.length === 0) {
      yield [];
      return;
    }
    for (let i = 0; i < ids.length; i++)
      for (const suffix of permutations([...ids.slice(0, i), ...ids.slice(i + 1)]))
        yield [ids[i], ...suffix];
  }
  const t = await transformed();
  for (const field of ["selected", "noRear"]) {
    const f = fixture(field);
    // Frozen fixture meaning and independent Set intersection establish the
    // expectation before the candidate runs; support arrays remain sorted.
    const oracle = selectable(f);
    assert.equal(oracle, field === "selected");
    const expectedCounts = expected(field);
    const seen = new Set();
    for (const order of permutations([0, 1, 2, 3, 4])) {
      assert.equal(new Set(order).size, 5);
      seen.add(order.join(","));
      f.order = order;
      assert.equal(selectable(f), oracle);
      const h = harness(t),
        outcome = h.trial(f);
      assert.equal(outcome.isolated && outcome.rear >= 0, oracle);
      const diagnostic = h.read();
      assert.deepEqual(diagnostic, expectedCounts);
      assert.equal(
        fields.slice(1).reduce((sum, key) => sum + diagnostic[key], 0),
        1,
      );
    }
    assert.equal(seen.size, 120, "all 5! distinct callback orders");
  }
});
test("selection VM: callback and accounting throws leave pending without committing outcome", async () => {
  const t = await transformed();
  for (const fault of [{ callback: 2 }, { accounting: 1 }]) {
    const h = harness(t),
      f = fixture("earlierOverwrite"),
      error = new Error("SYNTHETIC_FIRST_ERROR");
    f.order = [1, 3];
    assert.throws(
      () => h.trial(f, { ...fault, error }),
      (caught) => caught === error,
    );
    assert.ok(h.run(h.pending) > 0, "pending survives incomplete forEach");
    assert.deepEqual(h.read(), expected(null, false));
    h.trial(fixture("selected"));
    assert.deepEqual(h.read(), expected(null, false), "invalid freezes all counters");
  }
});
test("selection VM: id shape/mismatch/self cannot silently become a reason", async () => {
  const t = await transformed();
  for (const field of ["earlierOverwrite", "earlierSupport"])
    for (const id of [2, 3, NaN, Infinity, 1.5, -1, true, "1", 9007199254740992]) {
      const h = harness(t),
        f = fixture(field);
      f.rows[1].id = id;
      // B2 observes an already-taken rejection branch, not every candidate row.
      // Keep the original support rejection true even for the mismatched later ID.
      f.eligible[3] = 0;
      h.trial(f);
      assert.deepEqual(h.read(), expected(null, false));
    }
});
test("selection VM: unbalanced counts, pending and impossible branch states invalidate", async () => {
  const t = await transformed();
  const missing = harness(t);
  missing.step("candidate");
  assert.deepEqual(missing.read(), expected(null, false));
  for (const entry of ["candidate", "marker"]) {
    const h = harness(t);
    h.run(`${h.pending} = 1`);
    h.step(entry, { singleFillObservations: undefined });
    assert.deepEqual(h.read(), expected(null, false, 0));
  }
  for (const values of [
    { isolated: false, rear: -1 },
    { isolated: true, rear: -1 },
  ]) {
    const h = harness(t);
    h.step("candidate");
    if (values.isolated) h.run(`${h.pending} = 1`);
    h.step("after", values);
    assert.deepEqual(h.read(), expected(null, false));
  }
});
test("selection VM: second read, late update, invalid booleans and residual observation freeze", async () => {
  const t = await transformed(),
    h = harness(t);
  h.trial(fixture("selected"));
  const first = h.read();
  h.trial(fixture("noRear"));
  assert.deepEqual(h.read(), expected("selected", false));
  assert.deepEqual(first, expected("selected"));
  const twice = harness(t);
  twice.read();
  assert.deepEqual(twice.read(), expected(null, false, 0));
  for (const key of ["valid", "sealed"]) {
    const bad = harness(t);
    bad.run(`${bad[key]} = 0`);
    bad.step("marker", { singleFillObservations: undefined });
    bad.trial(fixture("selected"));
    assert.deepEqual(bad.read(), expected(null, false, 0));
  }
  const residual = harness(t);
  residual.step("marker", { singleFillObservations: [] });
  residual.trial(fixture("selected"));
  assert.deepEqual(residual.read(), expected(null, false, 0));
});
test("selection VM: exact cap succeeds, overflow freezes balanced prior counts", async () => {
  const t = await transformed(),
    h = harness(t);
  // Test-only lexical state assignment avoids ten million loops; no debug export is added.
  h.run(`${h.names.candidate}=9999999; ${h.names.noRear}=9999999;`);
  h.trial(fixture("noRear"));
  assert.equal(h.run(h.names.candidate), 10000000);
  assert.equal(h.run(h.names.noRear), 10000000);
  h.trial(fixture("selected"));
  const value = h.read();
  assert.deepEqual(value, { ...expected(null, false, 10000000), noRear: 10000000 });
});
test("selection VM: selected then downstream reserve failure is balanced but host partial", async () => {
  const h = harness(await transformed()),
    error = new Error("SYNTHETIC_RESERVE_ERROR");
  let completed = false,
    failure;
  try {
    h.trial(fixture("selected"));
    throw error;
  } catch (caught) {
    failure = caught;
  }
  const diagnostic = h.read();
  assert.equal(failure, error);
  assert.deepEqual(diagnostic, expected("selected"));
  assert.equal(
    completed && !failure && diagnostic.valid,
    false,
    "balanced selection is not bridge completion",
  );
});
test("selection VM: cold modules start independent, empty valid snapshot is numeric only", async () => {
  const t = await transformed(),
    a = harness(t),
    b = harness(t);
  a.trial(fixture("selected"));
  assert.deepEqual(a.read(), expected("selected"));
  assert.deepEqual(b.read(), expected(null, true, 0));
});
