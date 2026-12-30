// Public pure premises. API_ABSENT TODOs are not behavioral RED or candidate PASS.
// No simulated receipt/brand is used to claim authority or native lifetime proof.
import assert from "node:assert/strict";
import test from "node:test";
import { access, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { createMarkerByteCandidate } from "../scripts/p8-marker-byte-candidate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const glyph = "lib/trace/record-extract/glyph-ink-observer.ts";
const reader = "lib/trace/record-extract/observed-read.ts";
const bridge = "lib/trace/record-extract/two-pass-pixel-bridge.ts";
const pins = {
  [glyph]: "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64",
  [reader]: "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa",
  [bridge]: "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
};
const hash = (text) => createHash("sha256").update(text).digest("hex");
const raw = Object.fromEntries(
  await Promise.all(
    Object.keys(pins).map(async (path) => [path, await readFile(resolve(root, path), "utf8")]),
  ),
);
const one = (values) => {
  assert.equal(values.length, 1, "OWNED_COMPARISON_AST_PREMISE");
  return values[0];
};
function nodes(ast, predicate) {
  const result = [];
  (function walk(node) {
    if (predicate(node)) result.push(node);
    ts.forEachChild(node, walk);
  })(ast);
  return result;
}
function parse(path, source, pinned = false) {
  if (pinned) assert.equal(hash(source), pins[path], "RAW_SOURCE_PIN");
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0, "SOURCE_SYNTAX_PREMISE");
  return ast;
}
const declaration = (ast, name) =>
  one(ast.statements.filter((node) => ts.isFunctionDeclaration(node) && node.name?.text === name));
const variable = (ast, name) =>
  one(
    nodes(
      ast,
      (node) =>
        ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name,
    ),
  );
const glyphAST = parse(glyph, raw[glyph], true),
  readerAST = parse(reader, raw[reader], true);
parse(bridge, raw[bridge], true);
const rawSame = declaration(glyphAST, "same").getText(glyphAST);
const rawSnapshot = declaration(glyphAST, "snapshot").getText(glyphAST);
const rawReject = declaration(glyphAST, "reject").getText(glyphAST);
const rawError = variable(glyphAST, "ERROR").getText(glyphAST);
function transpile(source) {
  const result = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  });
  assert.equal(result.diagnostics.length, 0);
  return result.outputText;
}
function harness() {
  const events = [],
    entries = [],
    labels = new WeakMap();
  let recording = false;
  const scope = {
    Object: new Proxy(Object, {
      get(target, key) {
        if (key === "keys")
          return (value) => {
            if (recording) events.push(["keys", labels.get(value)]);
            return Object.keys(value);
          };
        if (key === "getOwnPropertyDescriptor")
          return (value, name) => {
            if (recording) events.push(["descriptor", labels.get(value), name]);
            return Object.getOwnPropertyDescriptor(value, name);
          };
        return Reflect.get(target, key);
      },
    }),
    enter(source) {
      if (recording) entries.push(source);
    },
  };
  // Original function bodies are verbatim. A forwarding wrapper observes actual
  // recursive entry arguments; every comparison is performed by raw same().
  runInNewContext(
    transpile(`const ${rawError};\n${rawReject}\n${rawSnapshot}\n${rawSame}
    const originalSame = same;
    same = function(source, owned, accounting) {
      enter(source); return originalSame(source, owned, accounting);
    };
    globalThis.compare = same; globalThis.copy = snapshot;`),
    scope,
  );
  const accounting = {
    visit() {
      events.push(["visit"]);
    },
    reserve(bytes) {
      events.push(["reserve", bytes]);
    },
  };
  return {
    events,
    entries,
    labels,
    accounting,
    snapshot: scope.copy,
    compare(source, owned, counter = accounting) {
      recording = true;
      try {
        return scope.compare(source, owned, counter);
      } finally {
        recording = false;
      }
    },
  };
}
const capture = (fn) => {
  try {
    return { threw: false, value: fn() };
  } catch (error) {
    return { threw: true, error };
  }
};

test("raw SHA extraction rejects drift rather than silently testing a replacement", () => {
  for (const path of Object.keys(pins))
    assert.throws(() => parse(path, raw[path] + "\n", true), /RAW_SOURCE_PIN/);
});

test("raw snapshot owns nested values/key order independently of later source changes", () => {
  const h = harness();
  const source = { 9: 9, 2: 2, list: [{ text: "ab", n: 7 }], bytes: new Uint8Array([3, 4]) };
  const snapshot = h.snapshot(source);
  assert.equal(Object.getPrototypeOf(snapshot), null);
  assert.deepEqual(Object.keys(snapshot), ["2", "9", "list", "bytes"]);
  assert.notEqual(snapshot.list, source.list);
  assert.notEqual(snapshot.list[0], source.list[0]);
  assert.deepEqual(Array.from(snapshot.bytes), [3, 4]);
  source.list[0].text = "changed";
  source.bytes[0] = 99;
  assert.equal(snapshot.list[0].text, "ab");
  assert.equal(snapshot.bytes[0], 3);
  assert.equal(h.compare(source, snapshot), false);
});

test("raw two-property trace completes source shape before pinned-order values", () => {
  const h = harness(),
    owned = h.snapshot({ b: 2, a: 1 }),
    source = { a: 1, b: 2 };
  h.labels.set(source, "source");
  h.labels.set(owned, "snapshot");
  assert.equal(h.compare(source, owned), true);
  assert.deepEqual(h.entries, [source, 2, 1]);
  assert.deepEqual(h.events, [
    ["visit"],
    ["visit"],
    ["visit"],
    ["reserve", 80],
    ["keys", "snapshot"],
    ["visit"],
    ["reserve", 64],
    ["descriptor", "source", "a"],
    ["visit"],
    ["reserve", 64],
    ["descriptor", "source", "b"],
    ["visit"],
    ["reserve", 64],
    ["descriptor", "source", "b"],
    ["visit"],
    ["visit"],
    ["reserve", 64],
    ["descriptor", "source", "a"],
    ["visit"],
  ]);
});

test("nested raw comparison visits every declared leaf and charges independent sums", () => {
  const h = harness(),
    child = { x: 2, s: "ab" },
    list = [child, 7];
  const source = { list, flag: true },
    snapshot = h.snapshot(source);
  assert.equal(h.compare(source, snapshot), true);
  assert.deepEqual(h.entries, [source, list, child, 2, "ab", 7, true]);
  // Two K=2 objects: 2*(64+136*2); array/index and string work is visit-only.
  assert.equal(
    h.events.filter(([kind]) => kind === "reserve").reduce((n, e) => n + e[1], 0),
    672,
  );
  assert.equal(h.events.filter(([kind]) => kind === "visit").length, 23);
  assert.deepEqual(source, { list: [{ x: 2, s: "ab" }, 7], flag: true });
  const short = harness();
  child.x = 3;
  assert.equal(short.compare(source, snapshot), false);
  assert.deepEqual(short.entries, [source, list, child, 3]);
});

test("raw accounted accessor rejects before invoking it; generic behavior is separately preserved", () => {
  for (const accounted of [true, false]) {
    const h = harness(),
      owned = h.snapshot({ n: 7 });
    let gets = 0;
    const source = Object.defineProperty({}, "n", {
      enumerable: true,
      get() {
        gets++;
        return 7;
      },
    });
    assert.equal(h.compare(source, owned, accounted ? h.accounting : null), !accounted);
    assert.equal(gets, accounted ? 0 : 1);
    assert.deepEqual(h.entries, accounted ? [source] : [source, 7]);
  }
});

test("raw reserve and visit failures preserve undefined/sentinel and stop at the exact event", () => {
  for (const sentinel of [undefined, Object.freeze({ publicSentinel: true })]) {
    for (const failure of ["reserve", "visit"]) {
      const h = harness(),
        source = { n: 7 },
        owned = h.snapshot(source);
      const counter = {
        ...h.accounting,
        [failure](...args) {
          h.events.push([failure, ...args]);
          throw sentinel;
        },
      };
      const result = capture(() => h.compare(source, owned, counter));
      assert.equal(result.threw, true);
      assert.equal(result.error, sentinel);
      assert.deepEqual(h.entries, [source]);
      assert.deepEqual(
        h.events,
        failure === "visit" ? [["visit"]] : [["visit"], ["visit"], ["reserve", 72]],
      );
    }
  }
});

test("raw late descriptor reservation failure precedes value recursion and any source getter", () => {
  const h = harness(),
    source = { a: 1, b: 2 },
    owned = h.snapshot(source);
  let reserves = 0,
    getterCalls = 0;
  const sentinel = Object.freeze({ lateReserve: true });
  const result = capture(() =>
    h.compare(source, owned, {
      visit: h.accounting.visit,
      reserve(bytes) {
        h.events.push(["reserve", bytes]);
        if (++reserves === 4) {
          Object.defineProperty(source, "a", {
            enumerable: true,
            get() {
              getterCalls++;
              return 1;
            },
          });
          throw sentinel;
        }
      },
    }),
  );
  assert.equal(result.threw, true);
  assert.equal(result.error, sentinel);
  assert.equal(getterCalls, 0);
  assert.deepEqual(h.entries, [source]);
  assert.deepEqual(
    h.events.filter(([kind]) => kind === "descriptor").map((e) => e[2]),
    ["a", "b"],
  );
});

test("actual reader reserve block supplies exact-cap first failure without a fabricated budget", () => {
  const count = variable(readerAST, "sourceMetadataBytes"),
    reserve = variable(readerAST, "reserveSource");
  assert.equal(count.parent.parent.parent, reserve.parent.parent.parent);
  const scope = {};
  runInNewContext(
    transpile(`globalThis.makeReserve = () => {
    ${count.parent.parent.getText(readerAST)}
    ${reserve.parent.parent.getText(readerAST)}
    return { reserve: reserveSource, count: () => sourceMetadataBytes };
  };`),
    scope,
  );
  const budget = scope.makeReserve(),
    cap = 64 * 2 ** 20;
  budget.reserve(cap - 71);
  const h = harness(),
    source = { n: 7 },
    owned = h.snapshot(source);
  let first;
  const result = capture(() =>
    h.compare(source, owned, {
      visit: h.accounting.visit,
      reserve(bytes) {
        try {
          budget.reserve(bytes);
        } catch (error) {
          first = error;
          throw error;
        }
      },
    }),
  );
  assert.equal(result.threw, true);
  assert.equal(result.error, first);
  assert.equal(first.message, "PDF_INK_GEOMETRY_LIMIT");
  assert.equal(budget.count(), cap - 71);
  assert.deepEqual(h.entries, [source]);
  assert.equal(
    h.events.some(([kind]) => kind === "keys"),
    false,
  );
});

// No import of an existing node:test file. Missing candidate is a prerequisite,
// not a behavior failure. Any import failure of an EXISTING candidate propagates.
const candidatePath = resolve(root, "scripts/p8-owned-source-candidate.mjs");
let exists = true;
try {
  await access(candidatePath);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  exists = false;
}
const candidateModule = exists ? await import(pathToFileURL(candidatePath).href) : undefined;
const createCandidate = candidateModule?.createOwnedSourceCandidate;
if (exists)
  test("candidate build API prerequisite (not authority evidence)", () =>
    assert.equal(typeof createCandidate, "function", "API_ABSENT: createOwnedSourceCandidate"));
const candidateTest = (name, action) =>
  typeof createCandidate === "function" ? test(name, action) : test.todo("API_ABSENT: " + name);
// Actual producer metadata only; no synthetic successful authority.
async function ownedComparisonBody(body) {
  const { output } = await generated(true);
  const ast = parse(glyph, output[glyph]);
  const selected = ast.statements.filter((node) => {
    if (ts.isFunctionDeclaration(node))
      return /^(ownedSource|copyOwnedSourceRoots$|sameOwnedSource$|reject$)/u.test(
        node.name?.text ?? "",
      );
    return (
      ts.isVariableStatement(node) &&
      node.declarationList.declarations.some(
        (decl) => ts.isIdentifier(decl.name) && /^(ownedSource|ERROR$)/u.test(decl.name.text),
      )
    );
  });
  for (const name of ["copyOwnedSourceRoots", "sameOwnedSource"])
    assert.equal(
      selected.filter((node) => ts.isFunctionDeclaration(node) && node.name.text === name).length,
      1,
    );
  const budget = ts.transpileModule(
    await readFile(resolve(root, "lib/trace/record-extract/pixel-region-index.ts"), "utf8"),
    {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    },
  ).outputText;
  const runtime =
    "const pixel=(()=>{const exports={};" +
    budget +
    "\nreturn exports;})();\n" +
    "const {reservePixelRegionRetained}=pixel;\n" +
    transpile(selected.map((node) => node.getText(ast)).join("\n") + "\n" + rawSnapshot);
  const allocations = { keys: 0, descriptor: 0 };
  // Forward actual intrinsics, including captures made at module evaluation.
  const objectProxy = new Proxy(Object, {
    get(target, key) {
      if (key === "keys")
        return (...args) => {
          allocations.keys++;
          return Object.keys(...args);
        };
      if (key === "getOwnPropertyDescriptor")
        return (...args) => {
          allocations.descriptor++;
          return Object.getOwnPropertyDescriptor(...args);
        };
      return Reflect.get(target, key);
    },
  });
  const setup = [
    "const roots={operators:{list:[{x:2,s:'ab'},7],flag:true},OPS:{show:1},viewport:{width:1,height:1,transform:[1,0,0,1,0,0]}};",
    "const budget=pixel.createPixelRegionBudget();let working=0;",
    "const producerAccounting={regionBudget:budget,reserve(n){working+=n;},release(n){working-=n;if(working<0)throw Error('UNDERFLOW');},visit(){}};",
    "const output=copyOwnedSourceRoots(roots,producerAccounting,{aborted:false});",
    "const source=output.roots.operators,expected=snapshot(source),metadata=output.metadata.operators;",
    "let visits=0,reservations=0;",
    "const accounting={visit(){visits++;},reserve(){reservations++;}};",
    "const compare=(expect=expected,node=metadata)=>sameOwnedSource(source,expect,node,accounting);",
    "allocations.keys=0;allocations.descriptor=0;",
  ].join("\n");
  return JSON.parse(
    runInNewContext(
      runtime +
        "\nJSON.stringify((()=>{" +
        setup +
        "\ntry{" +
        body +
        "}finally{output.revoke();}})());",
      { Object: objectProxy, allocations },
      { timeout: 5000 },
    ),
  );
}

candidateTest(
  "P3 actual metadata preserves full leaf/string visits without repeated keys/descriptors",
  async () => {
    const report = await ownedComparisonBody(
      [
        "const results=[];for(let i=0;i<2;i++){visits=0;results.push([compare(),visits]);}",
        "return {results,reservations,allocations,unchanged:source.list[0].x===2&&source.list[0].s==='ab'&&source.list[1]===7&&source.flag===true};",
      ].join("\n"),
    );
    // Two K2 objects: 7 visits each; array entry/slots3; primitive leaves3;
    // string entry/two characters3. Independent total23, no guard scope visit here.
    assert.deepEqual(report, {
      results: [
        [true, 23],
        [true, 23],
      ],
      reservations: 0,
      allocations: { keys: 0, descriptor: 0 },
      unchanged: true,
    });
  },
);

candidateTest("P3 actual metadata preserves independent mismatch traversal prefixes", async () => {
  const report = await ownedComparisonBody(
    [
      "const results=[];for(let which=0;which<5;which++){",
      "const changed=snapshot(source);",
      "if(which===0)changed.list.length=1;",
      "if(which===1)changed.list[0].x=3;",
      "if(which===2)changed.list[0].s='ac';",
      "if(which===3)changed.list[1]=8;",
      "if(which===4)changed.flag=false;",
      "allocations.keys=0;allocations.descriptor=0;visits=0;",
      "results.push([compare(changed),visits,allocations.keys,allocations.descriptor]);}",
      "return {results,reservations,stillEqual:compare()};",
    ].join("\n"),
  );
  assert.deepEqual(report, {
    results: [
      [false, 7, 0, 0],
      [false, 15, 0, 0],
      [false, 19, 0, 0],
      [false, 21, 0, 0],
      [false, 23, 0, 0],
    ],
    reservations: 0,
    stillEqual: true,
  });
});

candidateTest("P3 damaged real metadata cannot accept source/snapshot identity alone", async () => {
  const report = await ownedComparisonBody(
    [
      // Deliberately strip a clone of the actual node, not an invented schema.
      "const descriptors=Object.getOwnPropertyDescriptors(metadata);",
      "for(const key of Reflect.ownKeys(descriptors))delete descriptors[key];",
      "const stripped=Object.create(Object.getPrototypeOf(metadata),descriptors);",
      "const accepted=[];for(const node of [stripped,output.metadata.OPS]){",
      "let yes=false;try{yes=sameOwnedSource(source,source,node,accounting)===true;}catch{}",
      "accepted.push(yes);}",
      "return {accepted,originalStillEqual:compare()};",
    ].join("\n"),
  );
  assert.deepEqual(report, { accepted: [false, false], originalStillEqual: true });
});

async function generated(enabled) {
  const plugin = await createCandidate({ root, ...(enabled === undefined ? {} : { enabled }) });
  plugin.configResolved?.({ server: { hmr: false } });
  const output = {};
  for (const path of Object.keys(pins)) {
    const transformed = await plugin.transform(raw[path], resolve(root, path));
    assert.equal(typeof transformed?.code, "string");
    parse(path, transformed.code);
    output[path] = transformed.code;
  }
  plugin.assertApplied();
  return { plugin, output };
}
async function b8Prepared() {
  const plugin = await createMarkerByteCandidate({ root, enabled: true }),
    output = {};
  for (const path of Object.keys(pins))
    output[path] = (await plugin.transform(raw[path], resolve(root, path))).code;
  plugin.assertApplied();
  return output;
}

candidateTest(
  "C1 default/explicit off equal real B8 prepared bytes; raw/query drift rejects",
  async () => {
    const baseline = await b8Prepared();
    for (const enabled of [undefined, false])
      assert.deepEqual((await generated(enabled)).output, baseline);
    const { plugin } = await generated(true);
    for (const path of Object.keys(pins)) {
      await assert.rejects(async () => plugin.transform(raw[path] + "\n", resolve(root, path)));
      await assert.rejects(async () =>
        plugin.transform(raw[path], resolve(root, path) + "?foreign=1"),
      );
    }
  },
);

candidateTest(
  "C1 reversible build layers restore actual raw bytes, including B8 layers",
  async () => {
    const { plugin, output } = await generated(true);
    assert.deepEqual(plugin.manifest.rawSHA256, pins);
    assert.ok(Array.isArray(plugin.manifest.layers) && plugin.manifest.layers.length > 0);
    for (const path of Object.keys(pins)) {
      let restored = output[path];
      for (const layer of [...plugin.manifest.layers]
        .reverse()
        .filter((entry) => entry.module === path))
        for (const edit of [...layer.edits].reverse()) {
          assert.equal(typeof edit.before, "string");
          assert.ok(edit.before.length > 0);
          assert.equal(typeof edit.after, "string");
          assert.ok(edit.after.length > 0);
          assert.equal(restored.split(edit.after).length, 2, "UNIQUE_INVERSE_LAYER_ANCHOR");
          restored = restored.replace(edit.after, () => edit.before);
        }
      assert.equal(restored, raw[path], "EXACT_RAW_INVERSE");
    }
  },
);

candidateTest(
  "C6 original same/snapshot/factory and reader remain byte-identical; helpers stay private",
  async () => {
    const { output } = await generated(true),
      baseline = await b8Prepared();
    const ast = parse(glyph, output[glyph]);
    for (const name of ["same", "snapshot", "createGlyphCandidateDocument"])
      assert.equal(
        declaration(ast, name).getText(ast),
        declaration(glyphAST, name).getText(glyphAST),
      );
    assert.equal(output[reader], baseline[reader]);
    const transformedReader = parse(reader, output[reader]);
    assert.equal(
      variable(transformedReader, "reserveSource").getText(transformedReader),
      variable(readerAST, "reserveSource").getText(readerAST),
    );
    for (const name of ["copyOwnedSourceRoots", "sameOwnedSource"]) {
      const helper = declaration(ast, name);
      assert.ok(
        !helper.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
      );
      assert.equal(
        nodes(
          ast,
          (node) =>
            ts.isExportSpecifier(node) &&
            (node.name.text === name || node.propertyName?.text === name),
        ).length,
        0,
      );
    }
    const originalAdapter = one(
      nodes(
        declaration(glyphAST, "createGlyphCandidateDocument"),
        (node) =>
          ts.isMethodDeclaration(node) && node.name.getText(glyphAST) === "observeCandidatePage",
      ),
    ).body.getText(glyphAST);
    assert.equal(
      nodes(ast, (node) => ts.isBlock(node) && node.getText(ast) === originalAdapter).length,
      2,
      "ORIGINAL_AND_OWNED_ADAPTER_BODY_BYTES_EXACT",
    );
  },
);

candidateTest(
  "C2 scope visit uses existing wrapper after fixed prelude and before shape comparisons",
  async () => {
    const { output } = await generated(true),
      ast = parse(glyph, output[glyph]);
    const guard = variable(ast, "assertSourceFonts").initializer;
    assert.ok(ts.isArrowFunction(guard));
    const firstIf = nodes(
      guard,
      (node) =>
        ts.isIfStatement(node) &&
        node.expression.getText(ast).includes("input.operators !== sourceInput"),
    )[0];
    assert.ok(firstIf);
    const preludes = nodes(
      guard,
      (node) =>
        ts.isForStatement(node) &&
        node.getText(ast) === "for (let i = 0; i < 32; i++) accounting?.visit();" &&
        node.end < firstIf.getStart(ast),
    );
    const prelude = one(preludes);
    const charged = nodes(
      guard,
      (node) =>
        ts.isCallExpression(node) &&
        node.expression.getText(ast) === "accounting.visit" &&
        node.arguments.length === 0 &&
        node.getStart(ast) > prelude.end &&
        node.end < firstIf.getStart(ast),
    );
    assert.equal(charged.length, 1, "SCOPE_VISIT_VIA_EXISTING_INVOKE_WRAPPER");
    const brandCalls = nodes(
      guard,
      (node) =>
        ts.isCallExpression(node) && node.expression.getText(ast) === "isClosedSourceAccounting",
    );
    assert.equal(brandCalls.length, 1);
    assert.equal(brandCalls[0].arguments[0].getText(ast), "requested");
    assert.ok(
      brandCalls[0].end <
        one(
          nodes(
            guard,
            (node) =>
              ts.isBinaryExpression(node) &&
              node.left.getText(ast) === "accounting" &&
              ts.isObjectLiteralExpression(node.right),
          ),
        ).getStart(ast),
    );
    assert.equal(
      nodes(
        guard,
        (node) => ts.isCallExpression(node) && node.expression.getText(ast) === "sameOwnedSource",
      ).length,
      6,
    );
    // Structure only: native tests must exercise real binding, dead state, error
    // latches and both passes. This assertion does not fabricate an authority.
  },
);
