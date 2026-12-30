// Public B4 pretests. Missing candidate API is premise RED, never behavior RED.
// Only the new parity else is executed; original observer validation/cleanup is
// separately covered by the coordinator's native tests, not mocked here.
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
const sourceSha = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const hash = (value) => createHash("sha256").update(value).digest("hex");
let api = {},
  modulePresent = true;
try {
  await readFile(resolve(root, "scripts/p8-marker-source-proof-candidate.mjs"), "utf8");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  modulePresent = false;
}
if (modulePresent) api = await import("../scripts/p8-marker-source-proof-candidate.mjs");
function needApi() {
  assert.equal(
    typeof api.createMarkerSourceProofCandidate,
    "function",
    "API_ABSENT: createMarkerSourceProofCandidate",
  );
  assert.equal(hash(source), sourceSha, "RAW_BRIDGE_PREMISE");
}
async function plugin(options = { enabled: true }) {
  needApi();
  const value = await api.createMarkerSourceProofCandidate({ root, ...options });
  assert.equal(value.enforce, "pre");
  assert.equal(typeof value.transform, "function");
  return value;
}
const codeOf = (value) => (typeof value === "string" ? value : value?.code);
function parse(text) {
  const ast = ts.createSourceFile("public-bridge.ts", text, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0, "VALID_TYPESCRIPT");
  return ast;
}
const named = (node, name) => !!node && ts.isIdentifier(node) && node.text === name;
function assignmentIf(ast) {
  const matches = [];
  function walk(node) {
    if (
      ts.isIfStatement(node) &&
      ts.isBinaryExpression(node.expression) &&
      named(node.expression.left, "pass") &&
      node.expression.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
      ts.isNumericLiteral(node.expression.right) &&
      node.expression.right.text === "0" &&
      ts.isExpressionStatement(node.thenStatement) &&
      ts.isBinaryExpression(node.thenStatement.expression) &&
      named(node.thenStatement.expression.left, "sourceTextPaints") &&
      node.thenStatement.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      named(node.thenStatement.expression.right, "texts")
    )
      matches.push(node);
    ts.forEachChild(node, walk);
  }
  walk(ast);
  assert.equal(matches.length, 1, "UNIQUE_PASS_ZERO_ASSIGNMENT");
  const node = matches[0];
  assert.ok(ts.isBlock(node.parent) && ts.isMethodDeclaration(node.parent.parent));
  assert.equal(node.parent.parent.name.getText(ast), "getTextPaints");
  return node;
}
async function extracted() {
  const candidate = await plugin();
  const code = codeOf(await candidate.transform(source, bridgePath));
  assert.equal(typeof code, "string", "TRANSFORM_APPLIED");
  const original = assignmentIf(parse(source)),
    ast = parse(code),
    changed = assignmentIf(ast);
  assert.equal(original.elseStatement, undefined);
  assert.ok(changed.elseStatement && ts.isBlock(changed.elseStatement));
  assert.equal(changed.thenStatement.end, original.end, "INSERTION_AFTER_ORIGINAL_IF_ONLY");
  const addition = code.slice(original.end, changed.end);
  assert.match(addition, /^\s+else\s*\{/);
  assert.equal(
    code.slice(0, original.end) + code.slice(changed.end),
    source,
    "ELSE_REMOVAL_RECOVERS_RAW_BYTES",
  );
  const body = changed.elseStatement.getText(ast);
  const javascript = ts.transpileModule(
    `(function(sourceTextPaints, texts, visitMarker, reject) ${body})`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } },
  ).outputText;
  const fn = vm.runInNewContext(javascript, Object.create(null), { timeout: 1000 });
  assert.equal(typeof fn, "function");
  return fn;
}
function rows() {
  return [
    { order: 2, visible: true, bbox: [0.1, 0.2, 0.3, 0.4] },
    { order: 7, visible: false, bbox: [0, 0, 1, 1] },
    { order: 15, visible: true, bbox: [0.3, 0.6, 0.1, 0.2] },
  ];
}
const rejected = Object.freeze({ kind: "public-parity-rejection" });
function invoke(fn, a, b, visit = () => {}) {
  return fn(a, b, visit, () => {
    throw rejected;
  });
}
function thrown(action) {
  try {
    action();
  } catch (error) {
    return { threw: true, error };
  }
  return { threw: false };
}

test("B4 candidate absence is explicit API premise RED", () => needApi());

test("B4 default-off and explicit off do not transform even a changed input", async () => {
  for (const options of [{}, { enabled: false }]) {
    const p = await plugin(options);
    assert.equal(codeOf(await p.transform(source + "\n", bridgePath)), undefined);
  }
});

test("B4 canonical transform is one reversible else, with disk source unchanged", async () => {
  await extracted();
  assert.equal(await readFile(bridgePath, "utf8"), source);
  assert.equal(hash(await readFile(bridgePath)), sourceSha);
});

test("B4 query and foreign ids are unapplied; canonical source tampering rejects", async () => {
  const p = await plugin();
  for (const id of [bridgePath + "?probe=1", bridgePath + "?", bridgePath + ".other"])
    assert.equal(codeOf(await p.transform(source, id)), undefined);
  await assert.rejects(async () => p.transform(source + "\n", bridgePath));
});

test("B4 equal independent clones cost exactly 1+5N, including empty and hidden/PAGE rows", async () => {
  const fn = await extracted();
  for (const a of [[], rows().slice(0, 1), rows()]) {
    const b = structuredClone(a),
      beforeA = structuredClone(a),
      beforeB = structuredClone(b);
    let visits = 0;
    invoke(fn, a, b, (n = 1) => {
      assert.equal(n, 1);
      visits += n;
    });
    assert.equal(visits, 1 + 5 * a.length);
    assert.deepEqual(a, beforeA);
    assert.deepEqual(b, beforeB);
  }
});

test("B4 length, source order, row order and visible differences reject", async () => {
  const fn = await extracted();
  for (const mutate of [
    (a) => a.pop(),
    (a) => a.push(structuredClone(a[0])),
    (a) => {
      a[1].order++;
    },
    (a) => a.reverse(),
    (a) => {
      a[0].visible = false;
    },
  ]) {
    const a = rows(),
      b = structuredClone(a);
    mutate(b);
    const outcome = thrown(() => invoke(fn, a, b));
    assert.equal(outcome.threw, true);
    assert.equal(outcome.error, rejected);
  }
});

test("B4 each bbox coordinate is compared, with signed zero preserved", async () => {
  const fn = await extracted();
  for (let j = 0; j < 4; j++) {
    const a = rows(),
      b = structuredClone(a);
    b[2].bbox[j] += 0.01;
    assert.equal(thrown(() => invoke(fn, a, b)).error, rejected);
    if (j >= 2) continue; // Signed zero is a valid origin, not a positive extent.
    a[0].bbox[j] = 0;
    b.splice(0, b.length, ...structuredClone(a));
    b[0].bbox[j] = -0;
    assert.equal(thrown(() => invoke(fn, a, b)).error, rejected);
    a[0].bbox[j] = -0;
    assert.doesNotThrow(() => invoke(fn, a, b));
  }
});

test("B4 bbox length and nonfinite coordinate mutations cannot pass parity", async () => {
  const fn = await extracted();
  // No new duplicate-order/profile rule is required. These probes isolate bbox
  // shape/finite parity only; original observer validation remains authoritative.
  for (const mutate of [
    (a) => a[0].bbox.pop(),
    (a) => a[0].bbox.push(0),
    (a) => {
      a[0].bbox[0] = NaN;
    },
    (a) => {
      a[0].bbox[1] = Infinity;
    },
    (a) => {
      a[0].bbox[2] = -Infinity;
    },
  ]) {
    const a = rows(),
      b = structuredClone(a);
    mutate(b);
    assert.equal(thrown(() => invoke(fn, a, b)).error, rejected);
  }
  // Unreachable producer shapes still fail the isolated parity block closed.
  for (const invalid of [null, undefined, {}, 1]) {
    assert.equal(thrown(() => invoke(fn, rows(), invalid)).error, rejected);
    const b = rows();
    b[0] = invalid;
    assert.equal(thrown(() => invoke(fn, rows(), b)).error, rejected);
    const c = rows();
    c[0].bbox = invalid;
    assert.equal(thrown(() => invoke(fn, rows(), c)).error, rejected);
  }
  // owned() already rejects these numbers before parity in native use.
  for (const number of [NaN, Infinity, -Infinity]) {
    const a = rows();
    a[1].bbox[3] = number;
    assert.equal(thrown(() => invoke(fn, a, structuredClone(a))).error, rejected);
  }
});

test("B4 exact independent visit budget succeeds; one less propagates original limit", async () => {
  const fn = await extracted(),
    a = rows(),
    cost = 1 + 5 * a.length;
  for (const limit of [cost, cost - 1]) {
    const error = Object.freeze({ kind: "public-visit-limit" });
    let visits = 0;
    const outcome = thrown(() =>
      invoke(fn, a, structuredClone(a), () => {
        if (visits === limit) throw error;
        visits++;
      }),
    );
    assert.equal(visits, limit);
    assert.equal(outcome.threw, limit !== cost);
    if (outcome.threw) assert.equal(outcome.error, error);
  }
});

test("B4 every visit position preserves sentinel and undefined throws without input mutation", async () => {
  const fn = await extracted(),
    a = rows(),
    b = structuredClone(a),
    cost = 1 + 5 * a.length;
  const original = structuredClone(a);
  for (const value of [undefined, Object.freeze({ kind: "public-first-error" })])
    for (let faultAt = 1; faultAt <= cost; faultAt++) {
      let visits = 0,
        rejects = 0;
      const outcome = thrown(() =>
        fn(
          a,
          b,
          () => {
            if (++visits === faultAt) throw value;
          },
          () => {
            rejects++;
            throw rejected;
          },
        ),
      );
      assert.equal(outcome.threw, true);
      assert.equal(outcome.error, value);
      assert.equal(visits, faultAt);
      assert.equal(rejects, 0, "VISIT_ERROR_NOT_REPLACED_BY_PARITY_REJECT");
      assert.deepEqual(a, original);
      assert.deepEqual(b, original);
    }
});
