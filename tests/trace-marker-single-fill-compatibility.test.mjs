// Public Node-only pretests for the new singleton OR diagnostic compatibility.
// APIs already exist: positive failures are DIAGNOSTIC_COMPATIBILITY_RED.
// No browser/native reachability or Map/source authority is established here.
import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import ts from "typescript";
import { transformWithOxc } from "vite";
import * as api from "../scripts/p8-parser-breakpoint-diagnostic.mjs";

const read = (name) =>
  readFile(new URL("../lib/trace/record-extract/" + name, import.meta.url), "utf8");
const [bridge, sparse, parser, observed, rectClip] = await Promise.all([
  read("two-pass-pixel-bridge.ts"),
  read("sparse-pixel-provenance.ts"),
  read("neis-parser.ts"),
  read("observed-read.ts"),
  read("rect-clip-observer.ts"),
]);
const CURRENT_SHA = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const OLD_SHA = "31ad767b55872c3f9a2dae690f3dffa02d03d1aa3e740ef8f65509e7c74cd090";
const sha = (value) => createHash("sha256").update(value).digest("hex");
// Independent expected syntax, not selected from a diagnostic/candidate result.
const terms = [
  '(row.source.kind === "text-fill" && composedFlags?.[row.paintId] === 1)',
  '(row.source.kind === "text-fill" && row.disturbedAt !== null && singleFillProofs?.has(row.paintId) === true && singleFillProofs.get(row.paintId) === row.disturbedAt)',
  "((!row.verified || row.disturbedAt !== null) && glyphGroupFlags?.[row.source.paintId] === 1)",
];
const expected = terms.join(" || ");
function all(root, predicate) {
  const result = [];
  const walk = (node) => {
    if (predicate(node)) result.push(node);
    ts.forEachChild(node, walk);
  };
  walk(root);
  return result;
}
function only(values) {
  assert.equal(values.length, 1, "UNIQUE_PUBLIC_AST_ANCHOR");
  return values[0];
}
function parse(code) {
  const file = ts.createSourceFile(
    "public.ts",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  assert.equal(file.parseDiagnostics.length, 0, "PUBLIC_SOURCE_SYNTAX");
  return file;
}
function oracle(code) {
  const file = parse(code);
  const call = only(
    all(
      file,
      (node) =>
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === "reply" &&
        node.arguments.length === 2 &&
        ts.isStringLiteral(node.arguments[1]) &&
        node.arguments[1].text === "glyph-contribution-not-verified",
    ),
  );
  const guard = call.parent.parent,
    body = guard.parent,
    loop = body.parent;
  assert.ok(ts.isIfStatement(guard) && ts.isBlock(body) && ts.isForOfStatement(loop));
  assert.equal(body.statements.length, 4);
  const composed = only(
    all(
      body.statements[2],
      (node) =>
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === "composed",
    ),
  );
  return { file, call, body, loop, composed };
}
function replace(code, node, file, text) {
  return code.slice(0, node.getStart(file)) + text + code.slice(node.end);
}
function tree(node, file) {
  if (ts.isParenthesizedExpression(node)) return tree(node.expression, file);
  const children = node.getChildren(file);
  return children.length
    ? [node.kind, ...children.map((child) => tree(child, file))]
    : [node.kind, node.getText(file)];
}
const expectedFile = parse("const value = " + expected + ";");
const expectedTree = tree(
  expectedFile.statements[0].declarationList.declarations[0].initializer,
  expectedFile,
);
const transpile = (code) =>
  ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
  }).outputText;
async function forms(code) {
  return [
    ["raw-TS", code],
    ["ESNext", transpile(code)],
    [
      "Vite-Oxc",
      (await transformWithOxc(code, "/virtual/single-fill-compat.ts", { target: "esnext" })).code,
    ],
  ];
}
const currentForms = await forms(bridge);
for (const name of [
  "markerGlyphPlan",
  "markerGlyphRelationPlan",
  "markerReplyPlan",
  "attachParserDiagnostic",
])
  assert.equal(typeof api[name], "function", "API_EXISTS_PREMISE: " + name);
for (const name of ["markerGlyphExpression", "markerGlyphRelationExpression"])
  assert.equal(typeof api[name], "string", "API_EXISTS_PREMISE: " + name);

test("singleton diagnostic premise: current bridge has the independently fixed exact three-term tree", () => {
  assert.equal(sha(bridge), CURRENT_SHA);
  for (const [name, code] of currentForms) {
    const o = oracle(code);
    assert.deepEqual(tree(o.composed.initializer, o.file), expectedTree, name);
  }
});
for (const [name, code] of currentForms)
  test(`DIAGNOSTIC_COMPATIBILITY_RED: ${name} singleton reason13 and relation plan`, () => {
    const o = oracle(code),
      wanted = { start: o.call.getStart(o.file), end: o.call.end };
    const sites = api
      .markerReplyPlan(code)
      .calls.filter((site) => site.reasonIndices.length === 1 && site.reasonIndices[0] === 13);
    assert.equal(sites.length, 1, "EXACT_ONE_REASON13_SITE");
    assert.deepEqual({ start: sites[0].start, end: sites[0].end }, wanted);
    // Execute both current APIs even while the first positive is still RED.
    const outcomes = [
      () => api.markerGlyphPlan(code),
      () => api.markerGlyphRelationPlan(code, sparse),
    ].map((run) => {
      try {
        return { plan: run() };
      } catch (error) {
        return { error };
      }
    });
    for (const outcome of outcomes) {
      assert.ifError(outcome.error);
      assert.deepEqual(outcome.plan.call, wanted);
    }
  });

const singletonMutations = [
  ["has key source.paintId", terms[1].replace("has(row.paintId)", "has(row.source.paintId)")],
  ["get key disturbedAt", terms[1].replace("get(row.paintId)", "get(row.disturbedAt)")],
  ["get result equals own paintId", terms[1].replace("=== row.disturbedAt", "=== row.paintId")],
  ["has strict true removed", terms[1].replace(" === true", "")],
  ["get becomes optional", terms[1].replace("singleFillProofs.get", "singleFillProofs?.get")],
  ["null guard inverted", terms[1].replace("!== null", "=== null")],
  ["singleton accepts text-stroke", terms[1].replace('"text-fill"', '"text-stroke"')],
];
const initializerMutations = singletonMutations.map(([name, singleton]) => [
  name,
  [terms[0], singleton, terms[2]].join(" || "),
]);
initializerMutations.push(
  ["OR terms reordered", [terms[1], terms[0], terms[2]].join(" || ")],
  ["OR tree regrouped", `${terms[0]} || (${terms[1]} || ${terms[2]})`],
  [
    "singleton AND terms reordered",
    `${terms[0]} || (row.disturbedAt !== null && row.source.kind === "text-fill" && singleFillProofs?.has(row.paintId) === true && singleFillProofs.get(row.paintId) === row.disturbedAt) || ${terms[2]}`,
  ],
);
for (const [name, expression] of initializerMutations)
  test(`singleton diagnostic rejects exact-tree mutation: ${name}`, async () => {
    const o = oracle(bridge);
    const mutant = replace(bridge, o.composed.initializer, o.file, expression);
    assert.notEqual(mutant, bridge, "REAL_PUBLIC_MUTATION");
    assert.notDeepEqual(
      tree(oracle(mutant).composed.initializer, oracle(mutant).file),
      expectedTree,
    );
    for (const [form, code] of await forms(mutant)) {
      if (name === "OR tree regrouped" && form === "Vite-Oxc") {
        // Source audit still rejects raw/ESNext regrouping. Vite normalizes
        // this one tree to identical full code, which cannot recover the
        // original parentheses from its compiled observation alone.
        const normal = currentForms.find(([kind]) => kind === "Vite-Oxc")[1];
        assert.equal(code, normal, "VITE_NORMALIZATION_FULL_CODE_IDENTICAL");
        const actual = oracle(code),
          original = oracle(normal);
        assert.deepEqual(
          tree(actual.composed.initializer, actual.file),
          tree(original.composed.initializer, original.file),
          "VITE_NORMALIZATION_AST_IDENTICAL",
        );
        assert.deepEqual(api.markerGlyphPlan(code).call, api.markerGlyphPlan(normal).call);
        assert.deepEqual(
          api.markerGlyphRelationPlan(code, sparse).call,
          api.markerGlyphRelationPlan(normal, sparse).call,
        );
        continue;
      }
      assert.throws(
        () => api.markerGlyphPlan(code),
        /PARSER_DIAGNOSTIC_PREMISE/,
        name + ":" + form,
      );
      assert.throws(
        () => api.markerGlyphRelationPlan(code, sparse),
        /PARSER_DIAGNOSTIC_PREMISE/,
        name + ":" + form,
      );
    }
  });

for (const name of ["row", "composed"])
  test(`singleton diagnostic preserves ${name} const, shadow and assignment protection`, async () => {
    const o = oracle(bridge);
    const node = name === "row" ? o.loop.initializer : o.composed.parent;
    const variants = [
      replace(bridge, node, o.file, node.getText(o.file).replace(/^const\b/, "let")),
      replace(bridge, o.loop, o.file, `{ const ${name} = null;\n${o.loop.getText(o.file)}\n}`),
      bridge + `\n${name} = ${name};\n`,
    ];
    for (const mutant of variants) {
      assert.notEqual(mutant, bridge, "REAL_BINDING_MUTATION");
      for (const [form, code] of await forms(mutant)) {
        assert.throws(
          () => api.markerGlyphPlan(code),
          /PARSER_DIAGNOSTIC_PREMISE/,
          name + ":" + form,
        );
        assert.throws(
          () => api.markerGlyphRelationPlan(code, sparse),
          /PARSER_DIAGNOSTIC_PREMISE/,
          name + ":" + form,
        );
      }
    }
  });

test("singleton diagnostics sample scalars without calls, writes, Map names or methods", () => {
  for (const expression of [api.markerGlyphExpression, api.markerGlyphRelationExpression]) {
    const file = parse("(" + expression + ");");
    for (const node of all(file, () => true)) {
      assert.ok(
        !ts.isCallExpression(node) &&
          !ts.isNewExpression(node) &&
          !ts.isTaggedTemplateExpression(node) &&
          !ts.isDeleteExpression(node) &&
          !ts.isAwaitExpression(node) &&
          !ts.isYieldExpression(node) &&
          !ts.isArrowFunction(node) &&
          !ts.isFunctionExpression(node),
      );
      if (ts.isBinaryExpression(node))
        assert.ok(
          node.operatorToken.kind < ts.SyntaxKind.FirstAssignment ||
            node.operatorToken.kind > ts.SyntaxKind.LastAssignment,
        );
      if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node))
        assert.ok(
          node.operator !== ts.SyntaxKind.PlusPlusToken &&
            node.operator !== ts.SyntaxKind.MinusMinusToken,
        );
      if (ts.isIdentifier(node))
        assert.ok(!["singleFillProofs", "Map", "has", "get"].includes(node.text), node.text);
    }
  }
});

class FakeSession extends EventEmitter {
  detaches = 0;
  async send() {
    return {};
  }
  async detach() {
    this.detaches++;
  }
}
function attachProbe(bridgeSource) {
  const session = new FakeSession();
  let connects = 0;
  const page = {
    url: () => "http://127.0.0.1:32201/",
    context: () => ({
      newCDPSession: async () => {
        connects++;
        return session;
      },
    }),
  };
  return {
    session,
    connects: () => connects,
    attach: () =>
      api.attachParserDiagnostic(page, {
        source: parser,
        observedSource: observed,
        bridgeSource,
        rectClipSource: rectClip,
        markerDetails: true,
      }),
  };
}
test("DIAGNOSTIC_COMPATIBILITY_RED: full current bridge pin replaces old 31ad pin", () => {
  assert.equal(sha(bridge), CURRENT_SHA, "WHOLE_CURRENT_SOURCE_HASH");
  assert.equal(api.BRIDGE_SHA256, CURRENT_SHA, "CURRENT_FULL_PIN_REQUIRED");
  assert.notEqual(api.BRIDGE_SHA256, OLD_SHA, "OLD_PIN_NO_LONGER_ACCEPTED");
});
test("DIAGNOSTIC_COMPATIBILITY_RED: exact full current source passes raw attach pin", async () => {
  const probe = attachProbe(bridge);
  const diagnostic = await probe.attach();
  try {
    assert.equal(probe.connects(), 1);
    assert.equal(diagnostic.report().ready, false);
  } finally {
    await diagnostic.stop();
  }
  assert.equal(probe.session.detaches, 1);
});
test("one-byte full-source mutation fails before any CDP connection", async () => {
  const at = bridge.indexOf(" ");
  assert.ok(at >= 0);
  const changed = bridge.slice(0, at) + "\t" + bridge.slice(at + 1);
  assert.equal(Buffer.byteLength(changed), Buffer.byteLength(bridge));
  const changedBytes = Buffer.from(changed),
    originalBytes = Buffer.from(bridge);
  assert.equal(
    [...changedBytes].filter((value, index) => value !== originalBytes[index]).length,
    1,
  );
  assert.notEqual(sha(changed), CURRENT_SHA);
  parse(changed); // Syntax still valid: this failure must be a full-byte pin gate.
  const probe = attachProbe(changed);
  await assert.rejects(probe.attach(), /PARSER_DIAGNOSTIC_PREMISE/);
  assert.equal(probe.connects(), 0, "RAW_PIN_REJECTS_BEFORE_CONNECTION");
});
