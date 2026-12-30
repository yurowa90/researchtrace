// Public candidate pretests. API absence is premise RED; never a skipped pass.
// Helpers are extracted from private declarations, not exported by the candidate.
// Exact visit assertions below concern dependency work only: minimumVisits is
// still a lower bound for the entire witness, whose late errors remain possible.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const modulePath = resolve(root, "scripts/p8-single-fill-background-candidate.mjs");
const bridgePath = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
const bridge = await readFile(bridgePath, "utf8");
const pinned = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const hash = (s) => createHash("sha256").update(s).digest("hex");
let api = {},
  candidateSource = "";
try {
  candidateSource = await readFile(modulePath, "utf8");
  api = await import("../scripts/p8-single-fill-background-candidate.mjs");
} catch (error) {
  if (
    error.code !== "ENOENT" &&
    !(
      error.code === "ERR_MODULE_NOT_FOUND" &&
      error.message.includes("p8-single-fill-background-candidate.mjs")
    )
  )
    throw error;
}
function needApi() {
  assert.equal(
    typeof api.createSingleFillBackgroundCandidate,
    "function",
    "API_ABSENT: createSingleFillBackgroundCandidate",
  );
  assert.equal(hash(bridge), pinned, "RAW_BRIDGE_PREMISE");
}
const parse = (text) => ts.createSourceFile("public.ts", text, ts.ScriptTarget.Latest, true);
function all(node, predicate) {
  const result = [];
  const walk = (part) => {
    if (predicate(part)) result.push(part);
    ts.forEachChild(part, walk);
  };
  walk(node);
  return result;
}
const named = (n, text) => !!n && ts.isIdentifier(n) && n.text === text;
function only(rows, label) {
  assert.equal(rows.length, 1, label);
  return rows[0];
}
function privateHelper(name) {
  needApi();
  const ast = parse(candidateSource);
  const fn = only(
    ast.statements.filter((n) => ts.isFunctionDeclaration(n) && named(n.name, name)),
    name,
  );
  assert.ok(
    !fn.modifiers?.some((n) => n.kind === ts.SyntaxKind.ExportKeyword),
    "NO_DEBUG_HELPER_EXPORT",
  );
  const code = ts.transpileModule(fn.getText(ast), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.None,
    },
  }).outputText;
  return vm.runInNewContext(`${code}\n${name}`, Object.create(null), { timeout: 1000 });
}
async function plugin(enabled = true) {
  needApi();
  const p = await api.createSingleFillBackgroundCandidate(root, { enabled });
  assert.equal(p.enforce, "pre");
  for (const key of ["transform", "assertApplied", "configResolved"])
    assert.equal(typeof p[key], "function");
  return p;
}
const codeOf = (result) => (typeof result === "string" ? result : result?.code);
async function transformed() {
  const p = await plugin();
  p.configResolved({ server: { hmr: false } });
  const code = codeOf(await p.transform(bridge, bridgePath));
  assert.equal(typeof code, "string");
  await p.assertApplied();
  return code;
}
function fixture() {
  return {
    paint: {
      source: { paintId: 1, kind: "geometry-fill" },
      method: "fill",
      args: [],
      glyph: undefined,
      imageTicket: undefined,
      geometry: undefined,
    },
    ink: {
      id: 1,
      support: [3, 7, 11],
      clipped: [3, 7, 11],
      fullyClearedPixels: [],
      opaqueOverwritePixels: [3, 7, 11],
      pageBoundaryContact: false,
    },
  };
}
function dependencyFixture() {
  const paints = Array.from({ length: 4 }, (_, id) => ({
    source: { paintId: id, kind: "geometry-fill" },
    method: "fill",
  }));
  const effects = paints.map((_, id) => ({
    paintId: id,
    changedPixels: 0,
    intersectsEarlierTextSupport: false,
  }));
  return { paints, effects, dependencies: Int32Array.from([1, 3]) };
}

test("background issuance reuses the charged count loop, including invalid observations", async () => {
  const code = await transformed(),
    file = parse(code);
  const issuance = only(
    all(file, (n) => ts.isIfStatement(n) && named(n.expression, "singleFillObservations")),
    "original issuance block",
  );
  const call = only(
    all(
      issuance,
      (n) => ts.isCallExpression(n) && named(n.expression, "singleFillBackgroundDependenciesValid"),
    ),
    "dependency invocation",
  );
  const increment = only(
    all(
      issuance,
      (n) =>
        ts.isPostfixUnaryExpression(n) &&
        named(n.operand, "count") &&
        n.operator === ts.SyntaxKind.PlusPlusToken,
    ),
    "original count increment",
  );
  const loopOf = (node) => {
    for (let at = node.parent; at; at = at.parent) if (ts.isForOfStatement(at)) return at;
    return null;
  };
  const loop = loopOf(increment);
  assert.ok(loop && ts.isBlock(loop.statement));
  assert.equal(loopOf(call), loop, "NO_EXTRA_UNCHARGED_ISSUANCE_LOOP");
  assert.equal(loop.statement.statements[0].getText(file), "visitMarker();");
  assert.ok(loop.statement.statements[0].end < call.getStart(file));
  assert.ok(call.end < increment.getStart(file));
});

test("background candidate: default/off and exact resolved ID", async () => {
  needApi();
  for (const p of [await api.createSingleFillBackgroundCandidate(root), await plugin(false)]) {
    assert.equal(await p.transform("ignored bytes", bridgePath), undefined);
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
    assert.equal(await p.transform(bridge, id), undefined);
  await assert.rejects(async () => p.assertApplied());
  await p.transform(bridge, bridgePath);
  await p.assertApplied();
});
test("background candidate: full raw pin and HMR fail closed", async () => {
  for (const mutation of [bridge + "\n", bridge.replace("0xffffffff", "0xfffffffe")]) {
    assert.notEqual(mutation, bridge);
    await assert.rejects(async () => (await plugin()).transform(mutation, bridgePath));
  }
  for (const config of [{}, { server: {} }, { server: { hmr: true } }]) {
    const p = await plugin();
    await assert.rejects(async () => p.configResolved(config));
  }
});
test("background candidate: additive markers restore every original byte", async () => {
  const code = await transformed();
  const pattern =
    /\/\* P8_SINGLE_FILL_BACKGROUND:BEGIN:([a-zA-Z0-9_-]+) \*\/[\s\S]*?\/\* P8_SINGLE_FILL_BACKGROUND:END:\1 \*\//g;
  const blocks = [...code.matchAll(pattern)];
  assert.ok(blocks.length > 0, "MARKED_ADDITIONS_REQUIRED");
  assert.equal(new Set(blocks.map((b) => b[1])).size, blocks.length, "UNIQUE_LABELS");
  assert.equal(code.split("/* P8_SINGLE_FILL_BACKGROUND:BEGIN:").length - 1, blocks.length);
  assert.equal(code.split("/* P8_SINGLE_FILL_BACKGROUND:END:").length - 1, blocks.length);
  const restored = code.replace(pattern, "");
  assert.equal(restored, bridge, "EXACT_OUTSIDE_ADDITIONS_BYTE_INVARIANT");
  assert.equal(hash(restored), pinned);
  assert.equal(parse(code).parseDiagnostics.length, 0);
});
test("background Allowed: ordinary/evenodd fill, opaque or support-only, no input mutation", () => {
  const allowed = privateHelper("singleFillBackgroundAllowed");
  for (const opaque of [true, false])
    for (const args of [[], ["evenodd"]]) {
      const { paint, ink } = fixture();
      paint.args = args;
      if (!opaque) ink.opaqueOverwritePixels = [];
      const before = JSON.stringify({ paint, ink });
      let visits = 0;
      assert.equal(
        allowed(paint, ink, 1, () => visits++),
        true,
      );
      assert.equal(visits, 1 + ink.support.length, "ENTRY_AND_EACH_COMPARED_ELEMENT");
      assert.equal(JSON.stringify({ paint, ink }), before);
    }
});
test("background Allowed: identity, kind, method and unsupported metadata refuse", () => {
  const allowed = privateHelper("singleFillBackgroundAllowed");
  const mutations = [
    (f) => {
      f.paint.source.paintId = 2;
    },
    (f) => {
      f.ink.id = 2;
    },
    ...["text-fill", "text-stroke", "geometry-stroke", "image", "clear"].map((kind) => (f) => {
      f.paint.source.kind = kind;
    }),
    ...["stroke", "fillRect", "clearRect", "drawImage"].map((method) => (f) => {
      f.paint.method = method;
    }),
    ...["glyph", "imageTicket", "geometry"].flatMap((key) =>
      [null, {}].map((value) => (f) => {
        f.paint[key] = value;
      }),
    ),
  ];
  for (const mutate of mutations) {
    const f = fixture();
    mutate(f);
    assert.equal(
      allowed(f.paint, f.ink, 1, () => {}),
      false,
    );
  }
});
test("background Allowed: clear, empty, boundary and exact clip differences refuse", () => {
  const allowed = privateHelper("singleFillBackgroundAllowed");
  for (const mutate of [
    (f) => {
      f.ink.fullyClearedPixels = [3];
    },
    (f) => {
      f.ink.support = [];
      f.ink.clipped = [];
    },
    (f) => {
      f.ink.pageBoundaryContact = true;
    },
    (f) => {
      f.ink.clipped = [3, 7];
    },
    (f) => {
      f.ink.clipped = [3, 7, 12];
    }, // equal length is insufficient
  ]) {
    const f = fixture();
    mutate(f);
    assert.equal(
      allowed(f.paint, f.ink, 1, () => {}),
      false,
    );
  }
});
test("background Allowed: visit failures preserve helper first error and inputs", () => {
  const allowed = privateHelper("singleFillBackgroundAllowed");
  for (let at = 1; at <= 4; at++) {
    const f = fixture(),
      before = JSON.stringify(f),
      error = new Error("PUBLIC_VISIT_LIMIT");
    let visits = 0;
    assert.throws(
      () =>
        allowed(f.paint, f.ink, 1, () => {
          if (++visits === at) throw error;
        }),
      (caught) => caught === error,
    );
    assert.equal(visits, at);
    assert.equal(JSON.stringify(f), before);
  }
  // This helper identity check does not claim identity of the outer bridge error,
  // whose existing public boundary may replace resource errors with a new Error.
});
test("background DependenciesValid: exact entry plus E visits, immutable input", () => {
  const valid = privateHelper("singleFillBackgroundDependenciesValid");
  for (const ids of [[], [1], [1, 3]]) {
    const f = dependencyFixture();
    f.dependencies = Int32Array.from(ids);
    const before = JSON.stringify(f);
    let visits = 0;
    assert.equal(
      valid(f.dependencies, f.effects, f.paints, () => visits++),
      true,
    );
    assert.equal(visits, 1 + ids.length);
    assert.equal(JSON.stringify(f), before);
  }
});
test("background DependenciesValid: whole-fill change/history/local identity refuse", () => {
  const valid = privateHelper("singleFillBackgroundDependenciesValid");
  for (const mutate of [
    (f) => {
      f.effects[1] = undefined;
    },
    (f) => {
      f.effects[1].paintId = 2;
    },
    (f) => {
      f.paints[1].source.paintId = 2;
    },
    (f) => {
      f.paints[1].source.kind = "image";
    },
    (f) => {
      f.paints[1].method = "stroke";
    },
    (f) => {
      f.effects[1].changedPixels = 1;
    }, // includes changes away from F
    (f) => {
      f.effects[1].intersectsEarlierTextSupport = true;
    }, // also white-on-white
    (f) => {
      f.effects[1].changedPixels = undefined;
    },
    (f) => {
      f.effects[1].intersectsEarlierTextSupport = undefined;
    },
  ]) {
    const f = dependencyFixture();
    mutate(f);
    assert.equal(
      valid(f.dependencies, f.effects, f.paints, () => {}),
      false,
    );
  }
});
test("background DependenciesValid: dependency-specific exact budget and one-short", () => {
  const valid = privateHelper("singleFillBackgroundDependenciesValid");
  const f = dependencyFixture(),
    exact = 1 + f.dependencies.length;
  let used = 0;
  assert.equal(
    valid(f.dependencies, f.effects, f.paints, () => {
      assert.ok(++used <= exact);
    }),
    true,
  );
  assert.equal(used, exact);
  const error = new Error("PUBLIC_DEP_VISIT_LIMIT");
  used = 0;
  assert.throws(
    () =>
      valid(f.dependencies, f.effects, f.paints, () => {
        if (++used > exact - 1) throw error;
      }),
    (caught) => caught === error,
  );
  assert.equal(used, exact);
});
test("background DependenciesValid: transient tamper cannot authorize the saved decision", () => {
  const valid = privateHelper("singleFillBackgroundDependenciesValid");
  const f = dependencyFixture();
  f.effects[1].paintId = 2;
  const decision = valid(f.dependencies, f.effects, f.paints, () => {});
  f.effects[1].paintId = 1;
  assert.equal(decision, false);
  assert.equal(
    valid(f.dependencies, f.effects, f.paints, () => {}),
    true,
  );
  // Wiring must latch false into observation.valid; native fault tests exercise
  // the actual issuance/global-check sequence and cleanup, not this pure helper.
});
test("background candidate: local dependency validation precedes count, global check stays later", async () => {
  const code = await transformed(),
    file = parse(code);
  const call = only(
    all(
      file,
      (n) => ts.isCallExpression(n) && named(n.expression, "singleFillBackgroundDependenciesValid"),
    ),
    "one dependency validation call site",
  );
  const finish = only(
    all(file, (n) => ts.isCallExpression(n) && n.expression.getText(file) === "sparse.finish"),
    "sparse finish",
  );
  const count = only(
    all(file, (n) => ts.isIfStatement(n) && named(n.expression, "count")),
    "original count guard",
  );
  const globalCheck = only(
    all(
      file,
      (n) =>
        ts.isIfStatement(n) &&
        n.expression.getText(file).replace(/\s+/g, "").includes("effects.length!==paints.length"),
    ),
    "original effects global check",
  );
  assert.ok(
    finish.end < call.getStart(file) &&
      call.end < count.getStart(file) &&
      count.end < globalCheck.getStart(file),
  );
  const allowed = only(
    all(file, (n) => ts.isCallExpression(n) && named(n.expression, "singleFillBackgroundAllowed")),
    "cached eligibility call site",
  );
  assert.ok(allowed.getStart(file) < finish.getStart(file));
  // Exact raw restoration separately preserves BeforeF, own contribution,
  // R-only changes, closure, sparse/effects output and pre-existing error order.
});
test("background candidate: dependency-only input cost and reserve-before-allocation", async () => {
  const code = await transformed();
  const block = (label) => {
    const begin = `/* P8_SINGLE_FILL_BACKGROUND:BEGIN:${label} */`;
    const end = `/* P8_SINGLE_FILL_BACKGROUND:END:${label} */`;
    assert.equal(code.split(begin).length, 2);
    assert.equal(code.split(end).length, 2);
    return parse(code.slice(code.indexOf(begin) + begin.length, code.indexOf(end)));
  };
  // Follow only a unique local scalar assignment if reserve uses a local name.
  const resolveScalar = (expression, ast) => {
    if (!ts.isIdentifier(expression)) return expression;
    const definitions = all(
      ast,
      (n) =>
        (ts.isVariableDeclaration(n) && named(n.name, expression.text) && n.initializer) ||
        (ts.isBinaryExpression(n) &&
          named(n.left, expression.text) &&
          n.operatorToken.kind === ts.SyntaxKind.EqualsToken),
    );
    const definition = only(definitions, "unique local cost definition");
    assert.ok(definition.getStart(ast) < expression.getStart(ast));
    return ts.isVariableDeclaration(definition) ? definition.initializer : definition.right;
  };
  const evaluate = (expression, ast, value) => {
    assert.equal(all(expression, (n) => ts.isCallExpression(n) || ts.isNewExpression(n)).length, 0);
    const env = Object.create(null);
    const roots = all(
      expression,
      (n) =>
        ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n),
    );
    assert.ok(roots.length > 0, "cost depends on source input count");
    for (const root of roots) {
      let access = root;
      const path = [];
      while (ts.isPropertyAccessExpression(access.parent) && access.parent.expression === access) {
        access = access.parent;
        path.push(access.name.text);
      }
      let binding = value;
      for (const key of path.reverse()) binding = { [key]: binding };
      env[root.text] = binding;
    }
    return vm.runInNewContext(`(${expression.getText(ast)})`, env, { timeout: 1000 });
  };
  for (const [label, callee, base, unit, arrayKinds] of [
    ["scratchInit", "reserve", 64, 5, ["Uint8Array", "Int32Array"]],
    ["dependencyCopy", "reserveSingleFill", 64, 8, ["Int32Array"]],
  ]) {
    const ast = block(label);
    const reserve = only(
      all(ast, (n) => ts.isCallExpression(n) && named(n.expression, callee)),
      label,
    );
    assert.equal(reserve.arguments.length, 1);
    const expression = resolveScalar(reserve.arguments[0], ast);
    for (const count of [0, 1, 2, 308, 100000])
      assert.equal(evaluate(expression, ast, count), base + unit * count);
    const allocations = all(ast, ts.isNewExpression);
    assert.deepEqual(
      allocations.map((n) => n.expression.getText(ast)).sort(),
      [...arrayKinds].sort(),
    );
    for (const allocation of allocations)
      assert.ok(reserve.end < allocation.getStart(ast), "reserve succeeds before allocation");
  }
  const visits = block("dependencyVisits");
  const addition = only(
    all(
      visits,
      (n) =>
        ts.isBinaryExpression(n) &&
        named(n.left, "minimumVisits") &&
        n.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken,
    ),
    "dependency-specific admission",
  );
  for (const count of [0, 1, 2, 308])
    assert.equal(evaluate(addition.right, visits, count), 1 + count);
  const file = parse(code);
  const guard = only(
    all(
      file,
      (n) =>
        ts.isIfStatement(n) && n.expression.getText(file).replace(/\s+/g, "") === "eligibleCount>0",
    ),
    "nonzero guard",
  );
  const at = code.indexOf("/* P8_SINGLE_FILL_BACKGROUND:BEGIN:scratchInit */");
  assert.ok(at > guard.thenStatement.getStart(file) && at < guard.thenStatement.end);
  // Working/retained cleanup and whole-run peak/read/visit measurements are native
  // gates. Peak is a cumulative maximum, never asserted to return to zero here.
});
