// Public source-body conformance only: no bridge instance, renderer, PDF, native
// constructor, native cleanup, heap/RSS or actual resource producer is exercised.
// Lifecycle doubles supply constructor outcomes; all lease/selector transitions
// below execute AST-extracted product statements, never a rewritten lease model.
// Contract evolution: the original 2044 -> parent0f 89 tests remain pinned below.
// Active-peak AP tests compare frozen parent0f against CURRENT, with valid setup algebra.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import vm from "node:vm";

const ts = createRequire(import.meta.url)("typescript");
const pin = "2044b02a5a7bb043b65611a65dded78c6bc4f13c2411e36e16afcbee7fa6fbb5";
const sha = (value) => createHash("sha256").update(value).digest("hex");
const oldText = await readFile(
  new URL("./fixtures/record-extract/two-pass-bridge-before-backdrop-lease.txt", import.meta.url),
  "utf8",
);
const newText = await readFile(
  new URL("../lib/trace/record-extract/two-pass-pixel-bridge.ts", import.meta.url),
  "utf8",
);
assert.equal(sha(oldText), pin, "SETUP_ERROR: frozen bridge hash drift");
const parentPin = "0f24739a7850c4b8ab473fbb4a73dccde4f8fb151cdd48e2468c539b95b52da9";
const parentText = await readFile(
  new URL("./fixtures/record-extract/two-pass-bridge-before-active-peak.txt", import.meta.url),
  "utf8",
);
assert.equal(sha(parentText), parentPin, "SETUP_ERROR: parent0f hash drift");

function setup(condition, message) {
  assert.ok(condition, `SETUP_ERROR: ${message}`);
}
function extract(text, label) {
  const source = ts.createSourceFile(
    `${label}.ts`,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  setup(source.parseDiagnostics.length === 0, `${label}: TS parse`);
  const nodes = [];
  const walk = (node) => {
    nodes.push(node);
    ts.forEachChild(node, walk);
  };
  walk(source);
  const one = (predicate, description) => {
    const matches = nodes.filter(predicate);
    setup(matches.length === 1, `${label}: ${description} cardinality ${matches.length}`);
    return matches[0];
  };
  const named = (name) =>
    one((node) => ts.isVariableDeclaration(node) && node.name.getText(source) === name, name);
  const raw = (node) => node.getText(source);
  const close = named("closeBackdrop");
  const owner = close.parent.parent.parent;
  setup(ts.isBlock(owner), `${label}: close lexical block`);
  const declarations = owner.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations]);
  const state = declarations.filter(
    (node) => /^backdrop/.test(raw(node.name)) && !ts.isArrowFunction(node.initializer ?? node),
  );
  const statement = (node) =>
    `${node.parent.flags & ts.NodeFlags.Const ? "const" : "let"} ${raw(node)};`;
  const functions = new Map();
  for (const name of ["closeBackdrop", "reserve", "release", "check", "resourceError"]) {
    const matches = declarations.filter((node) => raw(node.name) === name);
    setup(matches.length === 1, `${label}: owner ${name} cardinality ${matches.length}`);
    functions.set(name, matches[0]);
  }
  const verification = named("verification");
  setup(raw(verification.initializer) === "await run(1)", `${label}: run1 anchor`);
  const main = verification.parent.parent.parent;
  setup(ts.isBlock(main), `${label}: run1 block`);
  const statements = [...main.statements];
  const at = statements.indexOf(verification.parent.parent);
  const prior = statements
    .slice(0, at)
    .findLastIndex(
      (node) => ts.isForOfStatement(node) && raw(node.expression) === "markerGroups.values()",
    );
  setup(prior >= 0, `${label}: entry sideband loop anchor`);
  const after = statements.findIndex(
    (node, index) =>
      index > at &&
      ts.isIfStatement(node) &&
      raw(node.expression).includes("first.output.glyphCandidates.length"),
  );
  setup(after > at, `${label}: terminal glyph guard anchor`);
  const entry = statements
    .slice(prior + 1, at)
    .map(raw)
    .join("\n");
  const terminal = statements
    .slice(at + 1, after)
    .map(raw)
    .join("\n");
  const candidate = one(
    (node) =>
      ts.isIfStatement(node) &&
      raw(node.expression) === "pass === 1 && backdropCandidates.has(source.paintId)",
    "candidate branch",
  );
  const setupIf = one(
    (node) => ts.isIfStatement(node) && raw(node.expression) === "backdropCandidates.size",
    "initial nominal P setup",
  );
  setup(ts.isBlock(setupIf.thenStatement), `${label}: setup block`);
  const hint = named("finishExtraHint");
  const accounting = one(
    (node) => ts.isPropertyAssignment(node) && raw(node.name) === "finishPeakAccounting",
    "finishPeakAccounting",
  );
  setup(ts.isObjectLiteralExpression(accounting.initializer), `${label}: accounting object`);
  const reject = one(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === "reject",
    "reject",
  );
  // Include actual lexical arrow helpers referenced by selected source fragments,
  // e.g. selectionResident, without hard-coding a candidate helper implementation.
  let combined = [
    raw(setupIf),
    entry,
    terminal,
    raw(candidate),
    raw(hint),
    raw(accounting),
    ...[...functions.values()].map(raw),
  ].join("\n");
  let changed;
  do {
    changed = false;
    for (const declaration of declarations) {
      const name = raw(declaration.name);
      if (
        functions.has(name) ||
        !declaration.initializer ||
        !ts.isArrowFunction(declaration.initializer)
      )
        continue;
      if (new RegExp(`\\b${name}\\b`).test(combined)) {
        functions.set(name, declaration);
        combined += `\n${raw(declaration)}`;
        changed = true;
      }
    }
  } while (changed);
  const fragments = {
    setup: raw(setupIf),
    state: state.map(statement).join("\n"),
    functions: [...functions.values()].map(statement).join("\n"),
    reject: raw(reject),
    entry,
    terminal,
    candidate: raw(candidate),
    hint: statement(hint),
    accounting: raw(accounting.initializer),
    closeInitializer: raw(close.initializer),
    releaseInitializer: raw(functions.get("release").initializer),
  };
  const compact = (value) => value.replace(/\s+/g, " ").trim();
  const candidateBody = candidate.thenStatement.statements;
  setup(candidateBody, `${label}: candidate block statements`);
  const parts = [...candidateBody].map((node) => compact(raw(node)));
  const closeParts = [...close.initializer.body.statements].map((node) => compact(raw(node)));
  const trueAssignments = nodes.filter(
    (node) =>
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      raw(node.left) === "backdropReady" &&
      node.right.kind === ts.SyntaxKind.TrueKeyword,
  );
  const declarationTexts = declarations.map(statement).map(compact);
  const predicates = {
    P1: declarationTexts.includes("let backdropHeld = 0;"),
    P2: declarationTexts.includes("let backdropReady = false;"),
    P3: declarationTexts.includes("let backdropWindow = false;"),
    P4:
      closeParts.slice(0, 3).join(" ") ===
      "const held = backdropHeld, ready = backdropReady; backdropHeld = 0; backdropReady = false;",
    P5: closeParts.at(-1) === "if (held && ready) release(held);",
    P6:
      parts[0] ===
      "if (backdropObservation || backdropSupport || !backdropPool || backdropHeld || !backdropWindow) reject();",
    P7:
      parts.slice(1, 4).join(" ") ===
      "backdropReady = false; reserve(backdropPool); backdropHeld = backdropPool;",
    P8:
      trueAssignments.length === 1 &&
      parts.at(-1) === "backdropReady = true;" &&
      parts.at(-2)?.startsWith("backdropObservation = beginActualBackdropObservation("),
    P9: declarationTexts.includes(
      "const selectionResident = () => resident + (backdropWindow && !backdropHeld ? backdropPool : 0);",
    ),
  };
  const setupParts = [...setupIf.thenStatement.statements].map((node) => compact(raw(node)));
  // Accepted source forms for P10/P11/P12 and the inverse below are deliberate:
  // a separate let backdropActivePool = 0 statement in this lexical block;
  // A assignment immediately after P assignment and before reserve(backdropPool);
  // terminal P = 0 immediately followed by A = 0, each as its own statement.
  // declarationTexts normalizes individual declarations, so also require a real
  // standalone AST statement rather than accepting a comma-separated declaration.
  const standaloneDeclarationTexts = owner.statements
    .filter(ts.isVariableStatement)
    .map((node) => compact(raw(node)));
  const activePredicates = {
    ...predicates,
    P7:
      parts.slice(1, 4).join(" ") ===
      "backdropReady = false; reserve(backdropActivePool); backdropHeld = backdropActivePool;",
    P9: declarationTexts.includes(
      "const selectionResident = () => resident + (backdropWindow ? backdropPool - backdropHeld : 0);",
    ),
    P10: setupParts
      .join(" ")
      .includes(
        "backdropPool = pageBytes * 19 + 4096 + backdropReferenceLimit; backdropActivePool = pageBytes * 19 + 4096 + maxReferenceRetained; reserve(backdropPool);",
      ),
    P11: compact(terminal).includes("backdropPool = 0; backdropActivePool = 0;"),
    P12:
      declarationTexts.includes("let backdropActivePool = 0;") &&
      standaloneDeclarationTexts.includes("let backdropActivePool = 0;"),
  };
  return {
    label,
    sha: sha(text),
    fragments,
    predicates,
    activePredicates,
    parts,
    setupParts,
    declarationTexts,
    closeText: compact(raw(close.initializer)),
    readyTrueCount: trueAssignments.length,
  };
}

const OLD = extract(oldText, "frozen");
const PARENT = extract(parentText, "parent0f");
// Preserve every original 2044 -> 0f numeric expectation; these are historical controls.
const NEW = PARENT;
const CURRENT = extract(newText, "active-peak-current");
const P = 80;
const plain = (value) => JSON.parse(JSON.stringify(value));

function harness(extracted, options = {}) {
  const config = { resident: 180, maxPeak: 400, pool: P, ...options };
  const { fragments: f } = extracted;
  const program = `(() => {
    "use strict";
    const ERROR = "PDF_TWO_PASS_PIXELS_NOT_VERIFIED", LIMIT = "PDF_RASTER_LIMIT";
    const PEAK_LIMIT = config.peakLimit ?? 1000, READ_LIMIT = 768 * 2 ** 20;
    let maxReferenceRetained = config.R ?? 0;
    let resident = config.resident, maxPeak = config.maxPeak, peak = resident;
    let reads = 0, measuringPrelude = false, preludePeak = 0;
    let disposed = false, active = true;
    const signal = { aborted: false };
    const bridgeInvocation = undefined;
    let producerCalls = 0;
    const producer = { createError() { producerCalls++; return new Error(LIMIT); } };
    const calls = [], errors = {
      supportCtor: new Error("support-constructor"), observationCtor: new Error("observation-constructor"),
      observation: new Error("observation-dispose"), support: new Error("support-dispose"), primary: new Error("primary"),
    };
    let supportFault = "none", observationFault = "none", constructorFault = "none";
    let modeledUnreturnedResourceLive = false;
    let modeledSupportLive = false, modeledObservationLive = false;
    const row = { support: [...(config.row?.support ?? [])], clipped: [...(config.row?.clipped ?? [])], opaqueOverwritePixels: [...(config.row?.opaqueOverwritePixels ?? [])], fullyClearedPixels: [...(config.row?.fullyClearedPixels ?? [])], clipLoss: 0, pageBoundaryContact: false };
    const support = { paints: [row] }, paintAt = 0;
    const owner = {}, width = config.width ?? 1, height = config.height ?? 1, pageBytes = config.B ?? 4, paint = { token: {} }, event = { context: {} };
    const source = { paintId: 1 }, pass = 1, effectVisits = 0;
    const disposeOutcome = (which) => {
      calls.push(which + ".dispose");
      const fault = which === "support" ? supportFault : observationFault;
      if (which === "support") supportFault = "none"; else observationFault = "none";
      if (fault === "before") throw errors[which];
      if (fault === "undefined") throw undefined;
      if (which === "support") modeledSupportLive = false; else modeledObservationLive = false;
      if (fault === "after") throw errors[which];
    };
    // These are contract-boundary doubles, not native authorization or success receipts.
    const observePageSupport = () => {
      calls.push("support.constructor");
      if (constructorFault === "support-before") throw errors.supportCtor;
      if (constructorFault.startsWith("support-partial")) { modeledUnreturnedResourceLive = true; throw constructorFault.endsWith("undefined") ? undefined : errors.supportCtor; }
      modeledSupportLive = true;
      const actualRow = { ...row };
      if (constructorFault === "validation") actualRow.clipLoss = 1;
      if (constructorFault.startsWith("validation:")) {
        const [, key, mode] = constructorFault.split(":");
        actualRow[key] = mode === "length" ? [...row[key], 0] :
          mode === "value" ? row[key].map((value) => value + 1) :
          key === "clipLoss" ? 1 : true;
      }
      return { paints: [actualRow], dispose() { disposeOutcome("support"); } };
    };
    const beginActualBackdropObservation = () => {
      calls.push("observation.constructor");
      if (constructorFault === "observation-before") throw errors.observationCtor;
      if (constructorFault === "observation-partial") { modeledUnreturnedResourceLive = true; throw errors.observationCtor; }
      modeledObservationLive = true;
      return { dispose() { disposeOutcome("observation"); } };
    };
    let witnessPeakLimit = config.witnessPeakLimit ?? 160, groupPool = 0;
    ${f.state}
    ${f.reject}
    ${f.functions}
    if (!config.algebra) {
      backdropPool = config.pool;
      backdropReferenceLimit = 100;
    }
    if (config.candidates !== 0) backdropCandidates.add(1);
    const capture = (fn) => {
      try { return { threw: false, value: fn() }; }
      catch (error) {
        return { threw: true, errorType: error?.name, kind: error === undefined ? "undefined" : Object.keys(errors).find((key) => errors[key] === error) || error?.message || typeof error };
      }
    };
    const snapshot = () => ({ resident, peak, reads, producerCalls, calls: [...calls],
      callerHasNoHelper: !backdropObservation && !backdropSupport,
      modeledUnreturnedResourceLive, modeledSupportLive, modeledObservationLive });
    return {
      snapshot,
      prepare() { return capture(() => { ${f.setup} }); },
      algebra() { return { S: backdropReferenceLimit, P: backdropPool, A: typeof backdropActivePool === "number" ? backdropActivePool : null }; },
      enter() { ${f.entry} },
      construct(fault = "none") { constructorFault = fault; return capture(() => { ${f.candidate} }); },
      faults(observation, support) { observationFault = observation; supportFault = support; },
      close() { return capture(closeBackdrop); },
      closeWithPrimary() { return capture(() => { try { throw errors.primary; } finally { closeBackdrop(); } }); },
      terminal() { return capture(() => { ${f.terminal} }); },
      reserve(bytes) { return capture(() => reserve(bytes)); },
      pressure(cap) { maxPeak = Math.min(maxPeak, cap); },
      // Numeric callback fixtures do not claim naturally reachable active selectors.
      numericResident(value) { resident = value; },
      abort() { signal.aborted = true; },
      dispose() { disposed = true; },
      witness() {
        ${f.hint}
        let finishHeld = 0, selectedFinishExtra = finishExtraHint;
        const accounting = ${f.accounting};
        return { hint: finishExtraHint,
          select() { return capture(() => accounting.selectPeakLimit()); },
          retain(amount) { return capture(() => accounting.retainBytes(amount)); },
          release(amount) { return capture(() => accounting.releaseBytes(amount)); },
          held() { return finishHeld; },
        };
      },
    };
  })()`;
  const transpiled = ts.transpileModule(program, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
    reportDiagnostics: true,
  });
  setup(
    !transpiled.diagnostics?.some(
      (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
    ),
    `${extracted.label}: VM transpile`,
  );
  let value;
  try {
    value = new vm.Script(transpiled.outputText, {
      filename: `${extracted.label}-source-body.js`,
    }).runInNewContext({ config }, { timeout: 1000 });
  } catch (error) {
    throw new Error(`SETUP_ERROR: ${extracted.label}: VM construction`, { cause: error });
  }
  // ReferenceError/TypeError from a missing dependency is never capability RED.
  for (const name of ["prepare", "construct", "close", "closeWithPrimary", "terminal", "reserve"]) {
    const original = value[name];
    value[name] = (...args) => {
      const result = plain(original(...args));
      setup(
        !result.threw || !["ReferenceError", "TypeError", "SyntaxError"].includes(result.errorType),
        `${extracted.label}: ${name}: ${result.kind}`,
      );
      return result;
    };
  }
  const originalEnter = value.enter;
  value.enter = () => {
    try {
      return originalEnter();
    } catch (error) {
      throw new Error(`SETUP_ERROR: ${extracted.label}: entry fixture execution`, { cause: error });
    }
  };
  const originalWitness = value.witness;
  value.witness = () => {
    let callbacks;
    try {
      callbacks = originalWitness();
    } catch (error) {
      throw new Error(`SETUP_ERROR: ${extracted.label}: witness fixture construction`, {
        cause: error,
      });
    }
    for (const name of ["select", "retain", "release"]) {
      const original = callbacks[name];
      callbacks[name] = (...args) => {
        const result = plain(original(...args));
        setup(
          !result.threw ||
            !["ReferenceError", "TypeError", "SyntaxError"].includes(result.errorType),
          `${extracted.label}: witness.${name}: ${result.kind}`,
        );
        return result;
      };
    }
    return callbacks;
  };
  return value;
}

function started(which = NEW, options) {
  const h = harness(which, options);
  h.enter();
  return h;
}
function active(which = NEW, options) {
  const h = started(which, options);
  assert.equal(
    h.construct().threw,
    false,
    "SETUP_ERROR: contract doubles rejected by original candidate validation",
  );
  return h;
}
const ok = (result) => assert.equal(result.threw, false);

function closeMatrix(extracted, cell) {
  // Direct private-state boundary fixture, independent of the real candidate-entry
  // tests above. The baseline simply does not read held/ready/window. No substituted
  // close algorithm is supplied for a missing candidate implementation.
  const program = `(() => {
    "use strict";
    let resident = 180, backdropPool = 80, backdropHeld = cell.held;
    let backdropReady = cell.ready, backdropWindow = true;
    const calls = [], refunds = [], E_obs = new Error("obs"), E_sup = new Error("sup");
    const make = (kind, label, error) => kind === "absent" ? undefined : {
      dispose() { calls.push(label); if (kind === "E") throw error; if (kind === "undef") throw undefined; }
    };
    let backdropObservation = make(cell.obs, "obs", E_obs), backdropSupport = make(cell.sup, "sup", E_sup);
    const originalRelease = ${extracted.fragments.releaseInitializer};
    const release = (bytes) => { originalRelease(bytes); refunds.push(bytes); };
    const closeBackdrop = ${extracted.fragments.closeInitializer};
    const attempt = () => {
      let threw = false, identity = "none", errorType;
      try { closeBackdrop(); }
      catch (error) { threw = true; errorType = error?.name; identity = error === E_obs ? "E_obs" : error === E_sup ? "E_sup" : error === undefined ? "undefined" : "unexpected:" + String(error); }
      return { threw, identity, errorType, calls: [...calls], refunds: [...refunds], resident };
    };
    return [attempt(), attempt()];
  })()`;
  const compiled = ts.transpileModule(program, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  let result;
  try {
    result = plain(new vm.Script(compiled).runInNewContext({ cell }, { timeout: 1000 }));
  } catch (error) {
    throw new Error(`SETUP_ERROR: ${extracted.label}: close matrix VM`, { cause: error });
  }
  for (const attempt of result)
    setup(
      !attempt.identity.startsWith("unexpected:"),
      `${extracted.label}: unexpected close matrix exception ${attempt.identity}`,
    );
  return result;
}

for (const held of [80, 0])
  for (const ready of [true, false]) {
    for (const obs of ["absent", "ok", "E", "undef"])
      for (const sup of ["absent", "ok", "E", "undef"]) {
        // Repair1 L1 excludes ready=true with absent refs; it is not a native premise.
        if (ready && (obs === "absent" || sup === "absent")) continue;
        test(`MATRIX: held=${held} ready=${ready} obs=${obs} sup=${sup}, two actual-body closes`, () => {
          const baseline = closeMatrix(OLD, { held, ready, obs, sup });
          const actual = closeMatrix(NEW, { held, ready, obs, sup });
          const expectedRefunds = held && ready && obs === "ok" && sup === "ok" ? [80] : [];
          for (let i = 0; i < 2; i++) {
            assert.deepEqual(baseline[i].refunds, []);
            assert.deepEqual(
              { threw: actual[i].threw, identity: actual[i].identity, calls: actual[i].calls },
              {
                threw: baseline[i].threw,
                identity: baseline[i].identity,
                calls: baseline[i].calls,
              },
            );
            assert.deepEqual(
              actual[i].refunds,
              expectedRefunds,
              "CONTRACT_RED: source-body refund must require held, ready and both successful disposals",
            );
            assert.equal(actual[i].resident, expectedRefunds.length ? 100 : 180);
          }
        });
      }
  }

test("HISTORICAL SETUP: raw2044 to frozen parent0f; lifecycle-only P80/B4/S100", (t) => {
  assert.equal(OLD.sha, pin);
  for (const name of [
    "state",
    "functions",
    "reject",
    "terminal",
    "candidate",
    "hint",
    "accounting",
  ])
    assert.ok(OLD.fragments[name]);
  t.diagnostic(
    JSON.stringify({
      scope: "PARENT_ONLY_HISTORY",
      frozen: OLD.sha,
      parentSourceSHA: NEW.sha,
      evidence: "AST source-body VM only; no native construction, cleanup or renderer proof",
    }),
  );
});

test("PREDICATES: repair1 P1-P9 and exactly one ready=true assignment", () => {
  const missing = Object.entries(NEW.predicates)
    .filter(([, satisfied]) => !satisfied)
    .map(([name]) => name);
  assert.deepEqual(
    missing,
    [],
    `PREDICATE_ABSENT_PRE_IMPL: ${missing.join(",")}; not capability RED or extraction SETUP_ERROR`,
  );
  assert.equal(NEW.readyTrueCount, 1);
});

test("PREMISE: frozen source holds P across idle and normal close, disposes in original order", () => {
  const h = started(OLD);
  assert.equal(h.snapshot().resident, 180);
  ok(h.construct());
  ok(h.close());
  assert.equal(h.snapshot().resident, 180);
  assert.deepEqual(plain(h.snapshot().calls), [
    "support.constructor",
    "observation.constructor",
    "observation.dispose",
    "support.dispose",
  ]);
  ok(h.terminal());
  assert.equal(h.snapshot().resident, 100);
});

test("CAPABILITY: run1 idle returns P with no active helper references", () => {
  const h = started();
  assert.equal(h.snapshot().callerHasNoHelper, true);
  assert.equal(
    h.snapshot().resident,
    100,
    "GENUINE_CAPABILITY_RED: actual pre-run1 statements did not return inactive P",
  );
  assert.equal(h.snapshot().peak, 180);
});

test("CAPABILITY: completed constructors and two successful disposals refund once", () => {
  const h = active();
  assert.equal(h.snapshot().resident, 180);
  ok(h.close());
  assert.equal(h.snapshot().modeledSupportLive, false);
  assert.equal(h.snapshot().modeledObservationLive, false);
  assert.equal(
    h.snapshot().resident,
    100,
    "GENUINE_CAPABILITY_RED: source close did not refund completed lease",
  );
  ok(h.close());
  ok(h.terminal());
  assert.equal(h.snapshot().resident, 100);
});

for (const fault of [
  "support-before",
  "support-partial",
  "support-partial-undefined",
  "validation",
  "observation-before",
  "observation-partial",
]) {
  test(`GUARD: ${fault} never refunds unready lease, including repeated close`, () => {
    const h = started();
    const failure = h.construct(fault);
    assert.equal(failure.threw, true);
    assert.equal(
      failure.kind,
      fault.endsWith("undefined")
        ? "undefined"
        : fault === "validation"
          ? "PDF_TWO_PASS_PIXELS_NOT_VERIFIED"
          : fault.startsWith("support")
            ? "supportCtor"
            : "observationCtor",
    );
    assert.equal(h.snapshot().resident, 180);
    assert.equal(h.snapshot().modeledUnreturnedResourceLive, fault.includes("partial"));
    ok(h.close());
    ok(h.close());
    assert.equal(
      h.snapshot().resident,
      180,
      "SAFETY_FAILURE: unreturned constructor resources are not proven free",
    );
    assert.equal(h.snapshot().callerHasNoHelper, true);
    assert.deepEqual(
      plain(h.snapshot().calls),
      fault.startsWith("support")
        ? ["support.constructor"]
        : fault === "validation"
          ? ["support.constructor", "support.dispose"]
          : ["support.constructor", "observation.constructor", "support.dispose"],
    );
  });
}

for (const observationFault of ["none", "before", "after", "undefined"]) {
  for (const supportFault of ["none", "before", "after", "undefined"]) {
    if (observationFault === "none" && supportFault === "none") continue;
    test(`GUARD: dispose ${observationFault}/${supportFault} preserves old throw precedence and strands P`, () => {
      const old = active(OLD),
        next = active();
      old.faults(observationFault, supportFault);
      next.faults(observationFault, supportFault);
      const expected = old.close(),
        actual = next.close();
      assert.equal(expected.threw, true);
      assert.deepEqual(actual, expected);
      assert.equal(next.snapshot().resident, 180);
      assert.deepEqual(plain(next.snapshot().calls), plain(old.snapshot().calls));
      assert.deepEqual(next.close(), old.close());
      assert.equal(
        next.snapshot().resident,
        180,
        "SAFETY_FAILURE: retry credited previously unproven disposal",
      );
      assert.deepEqual(plain(next.snapshot().calls), plain(old.snapshot().calls));
    });
  }
}

for (const faults of [
  ["none", "none"],
  ["before", "none"],
  ["none", "before"],
  ["before", "undefined"],
]) {
  test(`GUARD: primary error plus close ${faults.join("/")} matches original local finally precedence`, () => {
    const old = active(OLD),
      next = active();
    old.faults(...faults);
    next.faults(...faults);
    assert.deepEqual(next.closeWithPrimary(), old.closeWithPrimary());
    // This boundary intentionally makes no claim about observePage's outer wrapping.
  });
}

test("GUARD: zero nominal pool produces no credit through idle/close/terminal", () => {
  const h = started(NEW, { pool: 0, resident: 100 });
  ok(h.close());
  ok(h.close());
  ok(h.terminal());
  assert.equal(h.snapshot().resident, 100);
});

test("CAPABILITY: candidate reacquire one-short fails before either constructor", () => {
  const h = started();
  h.pressure(179);
  const result = h.construct();
  assert.equal(
    result.threw,
    true,
    "GENUINE_CAPABILITY_RED: candidate did not attempt the real reacquire reserve",
  );
  assert.equal(result.kind, "PDF_RASTER_LIMIT");
  assert.deepEqual(plain(h.snapshot().calls), []);
  assert.equal(h.snapshot().resident, 100);
  ok(h.close());
  assert.equal(h.snapshot().resident, 100);
});

test("CAPABILITY: idle witness hint and selector use the old resident shadow, repeat is pure", () => {
  const old = harness(OLD, { resident: 300 });
  const h = started(NEW, { resident: 300 });
  h.numericResident(220); // Numeric boundary fixture, not a natural native invocation.
  const expected = old.witness(),
    actual = h.witness();
  assert.equal(expected.hint, 100);
  assert.equal(
    actual.hint,
    expected.hint,
    "GENUINE_CAPABILITY_RED: idle witness hint omitted P shadow",
  );
  const before = plain(h.snapshot());
  assert.deepEqual(plain(actual.select()), plain(expected.select()));
  assert.equal(actual.select().value, 210);
  assert.deepEqual(plain(h.snapshot()), before);
});

test("GUARD: active witness uses actual resident; terminal window has zero shadow", () => {
  const h = active(NEW, { resident: 300 });
  const w = h.witness();
  assert.equal(w.hint, 100);
  assert.equal(w.select().value, 210);
  ok(h.terminal());
  assert.equal(h.snapshot().resident, 220);
  const ended = h.witness();
  assert.equal(ended.hint, 160);
  assert.equal(ended.select().value, 250);
});

test("CAPABILITY: stranded lease keeps actual debt and selector shadow deliberately overcounts", () => {
  const h = active(NEW, { resident: 300 });
  h.faults("before", "none");
  assert.equal(h.close().threw, true);
  assert.equal(h.snapshot().resident, 300);
  const w = h.witness();
  assert.equal(
    w.hint,
    20,
    "CONTRACT_RED: stranded held=0 keeps debt and adds only selection shadow",
  );
  assert.equal(w.select().value, 170);
  assert.equal(h.snapshot().resident, 300);
});

test("GUARD: reserve checks actual numeric debt with exact/one-short and no shadow debit", () => {
  const exact = started(NEW, { resident: 300 });
  exact.numericResident(220);
  ok(exact.reserve(180));
  assert.equal(exact.snapshot().resident, 400);
  const short = started(NEW, { resident: 300 });
  short.numericResident(220);
  assert.equal(short.reserve(181).kind, "PDF_RASTER_LIMIT");
  assert.equal(short.snapshot().resident, 220);
  assert.equal(short.snapshot().producerCalls, 1);
});

test("GUARD: selected witness hint is not credit; failed retain creates no release obligation", () => {
  const h = active(NEW, { resident: 300 });
  const w = h.witness();
  assert.equal(w.select().value, 210);
  h.pressure(349);
  assert.equal(w.retain(50).kind, "PDF_RASTER_LIMIT");
  assert.equal(w.held(), 0);
  assert.equal(w.release(50).kind, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
  assert.equal(h.snapshot().resident, 300);
});

for (const end of ["abort", "dispose"]) {
  test(`GUARD: selector/retain reject ${end}; successful witness retain releases once after it`, () => {
    const h = active(NEW, { resident: 300 });
    const w = h.witness();
    assert.equal(w.select().value, 210);
    ok(w.retain(50));
    assert.equal(h.snapshot().resident, 350);
    h[end]();
    assert.equal(w.select().kind, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
    ok(w.release(50));
    assert.equal(h.snapshot().resident, 300);
    assert.equal(w.release(50).kind, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
    assert.equal(w.retain(50).kind, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
  });
}

// ACTIVE-PEAK CONTRACT (v2): valid algebra, PARENT0f versus CURRENT.
// The original P80/B4/S100 tests above intentionally remain frozen history.
const ALG = Object.freeze({
  algebra: true,
  B: 1000,
  width: 25,
  height: 10,
  R: 4120,
  resident: 10000,
  maxPeak: 80000,
  peakLimit: 200000,
  witnessPeakLimit: 60000,
});
const SMALL = Object.freeze({
  algebra: true,
  B: 4,
  width: 1,
  height: 1,
  R: 4096,
  resident: 1000,
  maxPeak: 20000,
  peakLimit: 30000,
  witnessPeakLimit: 9000,
});
function prepared(which, config = ALG) {
  const h = harness(which, config);
  ok(h.prepare());
  return h;
}
function entered(which, config = ALG) {
  const h = prepared(which, config);
  h.enter();
  return h;
}
function constructed(which, config = ALG, fault = "none") {
  const h = entered(which, config);
  const outcome = h.construct(fault);
  return { h, outcome };
}
const expectLimit = (value) => {
  assert.equal(value.threw, true);
  assert.equal(value.kind, "PDF_RASTER_LIMIT");
};

test("AP PREMISE: frozen parent0f setup executes actual S/P/read-charge statements", () => {
  assert.equal(PARENT.sha, parentPin);
  const h = prepared(PARENT);
  assert.deepEqual(plain(h.algebra()), { S: 6120, P: 29216, A: null });
  assert.equal(h.snapshot().resident, 39216);
  assert.equal(h.snapshot().peak, 39216);
  assert.equal(h.snapshot().reads, 6000);
  h.enter();
  assert.equal(h.snapshot().resident, 10000);
  ok(h.construct());
  assert.equal(h.snapshot().resident, 39216);
  ok(h.close());
  ok(h.close());
  ok(h.terminal());
  assert.equal(h.snapshot().resident, 10000);
});

test("AP GUARD: current setup retains nominal P and original read debt", (t) => {
  t.diagnostic(
    JSON.stringify({
      scope: "CURRENT_AP",
      currentSourceSHA: CURRENT.sha,
      parentSourceSHA: PARENT.sha,
      evidence: "AST source-body VM only; no native construction, cleanup or renderer proof",
    }),
  );
  const p = prepared(PARENT),
    n = prepared(CURRENT);
  assert.equal(n.algebra().S, 6120);
  assert.equal(n.algebra().P, 29216);
  assert.deepEqual(plain(n.snapshot()), plain(p.snapshot()));
  const exact = harness(CURRENT, { ...ALG, maxPeak: 39216 });
  ok(exact.prepare());
  const short = harness(CURRENT, { ...ALG, maxPeak: 39215 });
  expectLimit(short.prepare());
  assert.equal(short.snapshot().resident, 10000);
  assert.equal(short.snapshot().reads, 6000, "read precharge keeps its original order");
  assert.deepEqual(plain(short.snapshot().calls), []);
});

test("AP PREDICATES: evolved P7-P12, unchanged P1-P6/P8 and one ready=true", () => {
  const missing = Object.entries(CURRENT.activePredicates)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  assert.deepEqual(
    missing,
    [],
    "PREDICATE_ABSENT_PRE_IMPL: " + missing.join(",") + "; separate from numeric capability RED",
  );
  assert.equal(CURRENT.readyTrueCount, 1);
});

test("AP DECLARATION: active scalar has valid algebra A27216, not lifecycle A72", () => {
  const h = prepared(CURRENT);
  assert.equal(h.algebra().A, 27216, "DECLARATION_CONTRACT_RED: A absent/incorrect");
  assert.equal(h.algebra().P - h.algebra().A, 2000);
  assert.ok(h.algebra().A >= h.algebra().S);
  assert.equal(h.algebra().A, 4120 + 23096);
});

for (const [name, config, expected] of [
  ["B1000", ALG, { P: 29216, A: 27216, active: 37216, idle: 10000 }],
  ["B4", SMALL, { P: 8276, A: 8268, active: 9268, idle: 1000 }],
]) {
  test(
    "AP CAPABILITY: " + name + " actual active resident, two acquisitions and exact held refunds",
    () => {
      const p = entered(PARENT, config),
        n = entered(CURRENT, config);
      for (let count = 0; count < 2; count++) {
        assert.equal(p.snapshot().resident, expected.idle);
        assert.equal(n.snapshot().resident, expected.idle);
        ok(p.construct());
        ok(n.construct());
        assert.equal(p.snapshot().resident, expected.idle + expected.P);
        assert.equal(
          n.snapshot().resident,
          expected.active,
          "GENUINE_CAPABILITY_RED: real source acquire still reserves parent P",
        );
        assert.equal(p.snapshot().resident - n.snapshot().resident, 2 * config.B);
        ok(p.close());
        ok(n.close());
        ok(p.close());
        ok(n.close());
        assert.equal(
          n.snapshot().resident,
          expected.idle,
          "held A must refund once, never nominal P",
        );
      }
      ok(p.terminal());
      ok(n.terminal());
      assert.deepEqual(plain(n.snapshot().calls), plain(p.snapshot().calls));
      assert.equal(n.snapshot().resident, expected.idle);
      assert.ok(n.snapshot().peak <= p.snapshot().peak);
    },
  );

  test(
    "AP PREMISE: " + name + " parent P exact and A-target denial are independently valid",
    () => {
      const exact = entered(PARENT, config);
      exact.pressure(expected.idle + expected.P);
      ok(exact.construct());
      const denied = entered(PARENT, config);
      denied.pressure(expected.active);
      expectLimit(denied.construct());
      assert.equal(denied.snapshot().resident, expected.idle);
      assert.deepEqual(plain(denied.snapshot().calls), []);
      assert.equal(denied.snapshot().producerCalls, 1);
    },
  );

  test("AP CAPABILITY: " + name + " A exact admission at unchanged real reserve guard", () => {
    const h = entered(CURRENT, config);
    h.pressure(expected.active);
    const result = h.construct();
    assert.equal(
      result.threw,
      false,
      "GENUINE_CAPABILITY_RED: exact A admission refused: " + result.kind,
    );
    assert.equal(h.snapshot().resident, expected.active);
    assert.deepEqual(plain(h.snapshot().calls), ["support.constructor", "observation.constructor"]);
    ok(h.close());
    ok(h.close());
    assert.equal(h.snapshot().resident, expected.idle);
  });

  test("AP GUARD: " + name + " A one-short denies before helpers and never refunds", () => {
    const h = entered(CURRENT, config);
    h.pressure(expected.active - 1);
    expectLimit(h.construct());
    assert.equal(h.snapshot().producerCalls, 1);
    assert.equal(h.snapshot().resident, expected.idle);
    assert.deepEqual(plain(h.snapshot().calls), []);
    ok(h.close());
    ok(h.close());
    ok(h.terminal());
    assert.equal(h.snapshot().resident, expected.idle);
  });
}

test("AP GUARD: P0 setup/entry/terminal creates no active allocation or credit", () => {
  for (const which of [PARENT, CURRENT]) {
    const h = prepared(which, { ...SMALL, candidates: 0 });
    assert.equal(h.algebra().P, 0);
    h.enter();
    ok(h.close());
    ok(h.terminal());
    assert.equal(h.snapshot().resident, 1000);
    assert.equal(h.snapshot().reads, 0);
    assert.deepEqual(plain(h.snapshot().calls), []);
  }
});

test("AP CAPABILITY: constructor validation and partial failures strand actual A, never credit", () => {
  for (const fault of [
    "support-before",
    "support-partial",
    "support-partial-undefined",
    "validation",
    "observation-before",
    "observation-partial",
  ]) {
    const { h: p, outcome: po } = constructed(PARENT, ALG, fault);
    const { h: n, outcome: no } = constructed(CURRENT, ALG, fault);
    assert.equal(po.threw, true, "SETUP_ERROR: parent fault absent");
    assert.deepEqual(no, po);
    ok(p.close());
    ok(n.close());
    ok(p.close());
    ok(n.close());
    assert.deepEqual(plain(n.snapshot().calls), plain(p.snapshot().calls));
    assert.equal(p.snapshot().resident, 39216);
    assert.equal(
      n.snapshot().resident,
      37216,
      "GENUINE_CAPABILITY_RED: failed constructor must strand A, not P or zero: " + fault,
    );
  }
});

test("AP CAPABILITY: ready dispose failures preserve precedence, order and A strand", () => {
  for (const obs of ["none", "before", "after", "undefined"])
    for (const sup of ["none", "before", "after", "undefined"]) {
      if (obs === "none" && sup === "none") continue;
      const { h: p, outcome: po } = constructed(PARENT);
      const { h: n, outcome: no } = constructed(CURRENT);
      ok(po);
      ok(no);
      p.faults(obs, sup);
      n.faults(obs, sup);
      const a = p.close(),
        b = n.close();
      assert.equal(a.threw, true);
      assert.deepEqual(b, a);
      assert.deepEqual(n.close(), p.close());
      assert.deepEqual(plain(n.snapshot().calls), plain(p.snapshot().calls));
      assert.equal(
        n.snapshot().resident,
        37216,
        "GENUINE_CAPABILITY_RED: actual A debt must survive failed close " + obs + "/" + sup,
      );
    }
});

test("AP GUARD: primary/finally identity uses parent source and never rewrites throw precedence", () => {
  for (const pair of [
    ["none", "none"],
    ["before", "none"],
    ["none", "before"],
    ["before", "undefined"],
  ]) {
    const { h: p, outcome: po } = constructed(PARENT);
    const { h: n, outcome: no } = constructed(CURRENT);
    ok(po);
    ok(no);
    p.faults(...pair);
    n.faults(...pair);
    assert.deepEqual(n.closeWithPrimary(), p.closeWithPrimary());
  }
});

// Held72 is deliberately not the nominal P80. This sentinel matrix is lifecycle-only;
// it kills release(backdropPool), independently of the physically valid algebra tests.
for (const ready of [true, false])
  for (const obs of ["absent", "ok", "E", "undef"])
    for (const sup of ["absent", "ok", "E", "undef"]) {
      if (ready && (obs === "absent" || sup === "absent")) continue;
      test("AP MATRIX held72: ready=" + ready + " obs=" + obs + " sup=" + sup, () => {
        const cell = { held: 72, ready, obs, sup };
        const p = closeMatrix(PARENT, cell),
          n = closeMatrix(CURRENT, cell);
        const refund = ready && obs === "ok" && sup === "ok" ? [72] : [];
        for (let i = 0; i < 2; i++) {
          assert.deepEqual(n[i], p[i], "CONTRACT_RED: exact sentinel/order/held-refund parity");
          assert.deepEqual(n[i].refunds, refund);
          assert.equal(n[i].resident, refund.length ? 108 : 180);
        }
      });
    }

test("AP GUARD: two actual witness selectors preserve parent idle/active/post-window values", () => {
  const p = entered(PARENT),
    n = entered(CURRENT);
  for (const phase of ["idle", "active", "ended"]) {
    if (phase === "active") {
      ok(p.construct());
      ok(n.construct());
    }
    if (phase === "ended") {
      ok(p.terminal());
      ok(n.terminal());
    }
    const pw = p.witness(),
      nw = n.witness(),
      before = plain(n.snapshot());
    const expectedHint = phase === "ended" ? 60000 : 40784;
    const expectedSelect = phase === "ended" ? 95000 : 80392;
    assert.equal(pw.hint, expectedHint);
    assert.equal(pw.select().value, expectedSelect);
    assert.equal(nw.hint, pw.hint);
    assert.deepEqual(nw.select(), pw.select());
    assert.deepEqual(nw.select(), pw.select());
    assert.deepEqual(plain(n.snapshot()), before, "selectors must not grant credit");
  }
});

test("AP CAPABILITY: failed close keeps A debt; stranded shadow evolves without refunds", () => {
  const { h: p, outcome: po } = constructed(PARENT);
  const { h: n, outcome: no } = constructed(CURRENT);
  ok(po);
  ok(no);
  p.faults("before", "none");
  n.faults("before", "none");
  assert.deepEqual(n.close(), p.close());
  const pw = p.witness(),
    nw = n.witness();
  assert.equal(pw.hint, 11568);
  assert.equal(pw.select().value, 65784);
  assert.equal(
    nw.hint,
    13568,
    "GENUINE_CAPABILITY_RED: stranded A debt changes shadow by exactly 2B",
  );
  assert.equal(nw.select().value, 66784);
  assert.equal(n.snapshot().resident, 37216);
  ok(n.close());
  assert.equal(n.snapshot().resident, 37216);
});

test("AP CAPABILITY: witness retain uses live A debt, exact57608/one-short57607", () => {
  const { h, outcome } = constructed(CURRENT);
  ok(outcome);
  const w = h.witness();
  assert.equal(w.select().value, 80392);
  h.pressure(57608);
  const result = w.retain(20392);
  assert.equal(
    result.threw,
    false,
    "GENUINE_CAPABILITY_RED: retain must check live A debt, not parent/shadow credit",
  );
  assert.equal(w.held(), 20392);
  assert.equal(h.snapshot().resident, 57608);
  ok(w.release(20392));
  assert.equal(h.snapshot().resident, 37216);
  // Reuse the original frozen selection after lowering the live cap.
  h.pressure(57607);
  expectLimit(w.retain(20392));
  assert.equal(w.held(), 0);
  assert.equal(w.release(20392).kind, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
  assert.equal(h.snapshot().resident, 37216);
});

test("AP CAPABILITY: exact local admission may still refuse a fixed-cap tail", () => {
  const h = entered(CURRENT, SMALL);
  h.pressure(9268);
  const result = h.construct();
  assert.equal(result.threw, false, "GENUINE_CAPABILITY_RED: A exact target refused");
  expectLimit(h.reserve(8));
  assert.equal(h.snapshot().resident, 9268);
  ok(h.close());
  assert.equal(h.snapshot().resident, 1000);
  assert.equal(h.reserve(8269).kind, "PDF_RASTER_LIMIT", "cap must remain9268 after close");
  // No renderer/result exists here: target admission is not whole-page success.
});

function tokens(text) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text);
  const out = [];
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan())
    out.push(scanner.getTokenText());
  return out.join("\u0000");
}
test("AP STATIC: candidate validation, helper limits, close and entry unchanged", () => {
  const omitAmountStatements = (parts) => parts.filter((_, i) => i !== 2 && i !== 3);
  assert.deepEqual(omitAmountStatements(CURRENT.parts), omitAmountStatements(PARENT.parts));
  assert.equal(CURRENT.closeText, PARENT.closeText);
  assert.equal(tokens(CURRENT.fragments.entry), tokens(PARENT.fragments.entry));
  const withoutA = CURRENT.setupParts.filter(
    (part) => part !== "backdropActivePool = pageBytes * 19 + 4096 + maxReferenceRetained;",
  );
  assert.deepEqual(withoutA, PARENT.setupParts);
});

// Whole-file preservation uses exact UTF-8 bytes. A raw TypeScript scanner's
// scan() does not rescan template tails and is not a full-source normalizer.
// Keep the narrower entry-token check above, but never use it for this oracle.
const activeDeclarationLine = "      let backdropActivePool = 0;\n";
function inverseActiveSource(text) {
  if (text === parentText) return text; // unchanged-parent preimplementation control only
  let inverse = text;
  const replaceOne = (from, to, label) => {
    assert.equal(inverse.split(from).length - 1, 1, "CONTRACT_RED: inverse cardinality " + label);
    inverse = inverse.replace(from, to);
  };
  replaceOne(activeDeclarationLine, "", "active declaration");
  replaceOne(
    "          backdropActivePool = pageBytes * 19 + 4096 + maxReferenceRetained;\n",
    "",
    "active setup",
  );
  replaceOne(
    "              reserve(backdropActivePool);\n",
    "              reserve(backdropPool);\n",
    "active reserve",
  );
  replaceOne(
    "              backdropHeld = backdropActivePool;\n",
    "              backdropHeld = backdropPool;\n",
    "active held",
  );
  replaceOne(
    "      const selectionResident = () => resident + (backdropWindow ? backdropPool - backdropHeld : 0);\n",
    "      const selectionResident = () =>\n        resident + (backdropWindow && !backdropHeld ? backdropPool : 0);\n",
    "whole selector",
  );
  replaceOne("        backdropActivePool = 0;\n", "", "terminal active reset");
  return inverse;
}
// The six edits above describe da0b19e. Rebuild that exact revision from the
// frozen parent, independently of today's single-fill code and without git.
function historicalActiveSource() {
  const edits = [
    ["      let backdropPool = 0;\n", "      let backdropPool = 0;\n" + activeDeclarationLine],
    [
      "      const selectionResident = () =>\n        resident + (backdropWindow && !backdropHeld ? backdropPool : 0);\n",
      "      const selectionResident = () => resident + (backdropWindow ? backdropPool - backdropHeld : 0);\n",
    ],
    [
      "              reserve(backdropPool);\n              backdropHeld = backdropPool;\n",
      "              reserve(backdropActivePool);\n              backdropHeld = backdropActivePool;\n",
    ],
    [
      "\n          reserve(backdropPool);\n",
      "\n          backdropActivePool = pageBytes * 19 + 4096 + maxReferenceRetained;\n          reserve(backdropPool);\n",
    ],
    [
      "\n        backdropPool = 0;\n",
      "\n        backdropPool = 0;\n        backdropActivePool = 0;\n",
    ],
  ];
  return edits.reduce((text, [before, after]) => mutationOnce(text, before, after), parentText);
}

// bfa8c8f, 145ae72 and fd1aa3e added single-fill support after the AP change.
// Pin the entire UTF-8 file after undoing AP, not just the selected functions.
// Moving a declaration is still rejected independently by P12.
const singleFillInversePin = "3e56c5ef2d872603ca7ef9e5afb27d4cbf398af8cece062c0e8ee933ab1f8d92";
function assertInverseBytes(text) {
  assert.equal(
    sha(inverseActiveSource(text)),
    singleFillInversePin,
    "CONTRACT_RED: inverse byte equality",
  );
}
function assertApprovedActiveSource(text) {
  const extracted = extract(text, "inverse-negative");
  const missing = Object.entries(extracted.activePredicates)
    .filter(([, satisfied]) => !satisfied)
    .map(([name]) => name);
  assert.deepEqual(missing, [], "CONTRACT_RED: inverse AST predicates " + missing.join(","));
  assert.equal(extracted.readyTrueCount, 1, "CONTRACT_RED: inverse ready cardinality");
  assertInverseBytes(text);
}
test("AP STATIC: only the approved active-pool contract can differ from frozen0f", () => {
  const historical = historicalActiveSource();
  assert.equal(sha(historical), "31ad767b55872c3f9a2dae690f3dffa02d03d1aa3e740ef8f65509e7c74cd090");
  assert.deepEqual(Buffer.from(inverseActiveSource(historical)), Buffer.from(parentText));
  assert.deepEqual(CURRENT.fragments, extract(historical, "da0b19e").fragments);
  assertInverseBytes(newText);
});
function mutationOnce(text, from, to) {
  assert.equal(text.split(from).length - 1, 1, "SETUP_ERROR: negative mutation anchor cardinality");
  const mutated = text.replace(from, to);
  assert.notEqual(mutated, text, "SETUP_ERROR: negative mutation was a no-op");
  return mutated;
}
const inverseNegatives = [
  [
    "unrelated comment",
    (text) =>
      mutationOnce(
        text,
        "// Detach before disposal: a throwing or repeated close cannot refund.",
        "// Detach before disposal: changed comment.",
      ),
    "byte equality",
  ],
  [
    "unrelated whitespace",
    (text) =>
      mutationOnce(
        text,
        "      const backdropCandidates = new Set<number>();\n",
        "       const backdropCandidates = new Set<number>();\n",
      ),
    "byte equality",
  ],
  [
    "composition cap",
    (text) =>
      mutationOnce(
        text,
        "const COMPOSITION_VISIT_LIMIT = 32_000_000,",
        "const COMPOSITION_VISIT_LIMIT = 32_000_001,",
      ),
    "byte equality",
  ],
  [
    "reserve guard",
    (text) => mutationOnce(text, "bytes > maxPeak - resident", "bytes >= maxPeak - resident"),
    "byte equality",
  ],
  [
    "ABO limit",
    (text) =>
      mutationOnce(
        text,
        "                  peakBytes: pageBytes * 19 + 4096,\n",
        "                  peakBytes: pageBytes * 18 + 4096,\n",
      ),
    "byte equality",
  ],
  [
    "template literal internal text",
    (text) =>
      mutationOnce(
        text,
        "              `text-${paint.kind}`,\n",
        "              `text- ${paint.kind}`,\n",
      ),
    "byte equality",
  ],
  [
    "duplicate declaration",
    (text) =>
      mutationOnce(text, activeDeclarationLine, activeDeclarationLine + activeDeclarationLine),
    "cardinality active declaration",
  ],
  [
    "missing declaration",
    (text) => mutationOnce(text, activeDeclarationLine, ""),
    "AST predicates P12",
  ],
  [
    "moved declaration",
    (text) => activeDeclarationLine + mutationOnce(text, activeDeclarationLine, ""),
    "AST predicates P12",
  ],
];
for (const [name, mutate, expectedFailure] of inverseNegatives) {
  test("AP STATIC NEGATIVE: " + name + " must fail the composed source oracle", () => {
    const mutated = mutate(newText);
    if (name === "moved declaration") {
      // Byte inverse alone accepts this relocation. P12 must reject its scope.
      assertInverseBytes(mutated);
    }
    assert.throws(
      () => assertApprovedActiveSource(mutated),
      (error) =>
        error instanceof assert.AssertionError &&
        error.code === "ERR_ASSERTION" &&
        error.message.startsWith("CONTRACT_RED: inverse " + expectedFailure),
      "negative must fail the intended source assertion, not an unrelated setup/runtime error",
    );
  });
}

test("AP HB4: pinned full support read reserves before try and unreserves in finally", async () => {
  const text = await readFile(
    new URL("../lib/trace/record-extract/page-support.ts", import.meta.url),
    "utf8",
  );
  assert.equal(
    sha(text),
    "f0d229c85c20c8a0577a27dd7d6a5249c51134ab4e2be66e38a632cb7c861751",
    "CONTRACT_RED: helper source changed; re-review required",
  );
  const tree = ts.createSourceFile(
    "page-support.ts",
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  setup(tree.parseDiagnostics.length === 0, "support parse");
  const collect = (root, pred) => {
    const result = [];
    const visit = (node) => {
      if (pred(node)) result.push(node);
      ts.forEachChild(node, visit);
    };
    visit(root);
    return result;
  };
  const single = (list, label) => {
    setup(list.length === 1, label + " cardinality " + list.length);
    return list[0];
  };
  const core = single(
    collect(tree, (n) => ts.isFunctionDeclaration(n) && n.name?.text === "observePageSupportCore"),
    "support core",
  );
  const read = single(
    collect(core, (n) => ts.isVariableDeclaration(n) && n.name.getText(tree) === "read"),
    "core read",
  );
  const chunk = single(
    collect(read, (n) => ts.isVariableDeclaration(n) && n.name.getText(tree) === "chunk"),
    "read chunk",
  );
  const calls = (name) =>
    collect(read, (n) => ts.isCallExpression(n) && n.expression.getText(tree) === name);
  const reserveCall = single(calls("reserve"), "read reserve");
  const refundCall = single(calls("unreserve"), "read unreserve");
  assert.equal(reserveCall.arguments[0].getText(tree), "chunkBytes");
  assert.equal(refundCall.arguments[0].getText(tree), "chunkBytes");
  const statements = [...chunk.initializer.body.statements];
  const reserveAt = statements.indexOf(reserveCall.parent);
  assert.ok(reserveAt >= 0 && ts.isExpressionStatement(statements[reserveAt]));
  const guarded = statements[reserveAt + 1];
  assert.ok(
    ts.isTryStatement(guarded) && guarded.finallyBlock && !guarded.catchClause,
    "CONTRACT_RED: reserve must precede sibling try/finally, not be inside it",
  );
  assert.equal(refundCall.parent.parent, guarded.finallyBlock);
  assert.equal(guarded.finallyBlock.statements.length, 1);
  assert.ok(
    collect(
      guarded.tryBlock,
      (n) => ts.isCallExpression(n) && n.expression.getText(tree) === "context.getImageData",
    ).length === 1,
  );
  assert.ok(
    collect(
      guarded.tryBlock,
      (n) => ts.isCallExpression(n) && n.expression.getText(tree) === "onPixel",
    ).length === 1,
  );
  assert.equal(
    read.initializer.body.statements.at(-1).getText(tree).includes("chunk(0, tile.height)"),
    true,
  );
});

// CURRENT safety controls run even before active amounts are implemented.
// Expected debt is measured after actual acquisition, not replaced by parent P.
for (const fault of [
  "support-before",
  "support-partial",
  "support-partial-undefined",
  "validation",
  "observation-before",
  "observation-partial",
]) {
  test("AP CURRENT SAFETY: constructor " + fault + " preserves error and never refunds", () => {
    const { h: p, outcome: po } = constructed(PARENT, ALG, fault);
    const { h: n, outcome: no } = constructed(CURRENT, ALG, fault);
    const acquired = n.snapshot().resident;
    assert.equal(po.threw, true);
    assert.deepEqual(no, po);
    assert.equal(n.snapshot().modeledUnreturnedResourceLive, fault.includes("partial"));
    ok(p.close());
    ok(n.close());
    ok(p.close());
    ok(n.close());
    assert.equal(n.snapshot().resident, acquired);
    assert.equal(n.snapshot().callerHasNoHelper, true);
    assert.deepEqual(plain(n.snapshot().calls), plain(p.snapshot().calls));
  });
}
for (const key of [
  "support",
  "clipped",
  "opaqueOverwritePixels",
  "fullyClearedPixels",
  "clipLoss",
  "pageBoundaryContact",
]) {
  for (const mode of ["clipLoss", "pageBoundaryContact"].includes(key)
    ? ["scalar"]
    : ["length", "value"]) {
    test(
      "AP CURRENT SAFETY: validation " + key + "/" + mode + " rejects before observation",
      () => {
        // Nonempty expected arrays make equal-length value mismatch a real premise.
        const config = {
          ...ALG,
          R: 4128,
          row: { support: [0], clipped: [0], opaqueOverwritePixels: [0], fullyClearedPixels: [0] },
        };
        const { h: p, outcome: po } = constructed(PARENT, config, "validation:" + key + ":" + mode);
        const { h: n, outcome: no } = constructed(
          CURRENT,
          config,
          "validation:" + key + ":" + mode,
        );
        assert.equal(
          po.kind,
          "PDF_TWO_PASS_PIXELS_NOT_VERIFIED",
          "SETUP_ERROR: original mismatch was accepted",
        );
        assert.deepEqual(no, po);
        const acquired = n.snapshot().resident;
        assert.deepEqual(plain(n.snapshot().calls), ["support.constructor"]);
        ok(p.close());
        ok(n.close());
        ok(p.close());
        ok(n.close());
        assert.deepEqual(plain(n.snapshot().calls), ["support.constructor", "support.dispose"]);
        assert.equal(n.snapshot().resident, acquired);
      },
    );
  }
}
for (const obs of ["none", "before", "after", "undefined"])
  for (const sup of ["none", "before", "after", "undefined"]) {
    if (obs === "none" && sup === "none") continue;
    test(
      "AP CURRENT SAFETY: dispose " + obs + "/" + sup + " strands acquired debt after double close",
      () => {
        const { h: p, outcome: po } = constructed(PARENT),
          { h: n, outcome: no } = constructed(CURRENT);
        ok(po);
        ok(no);
        const acquired = n.snapshot().resident;
        p.faults(obs, sup);
        n.faults(obs, sup);
        assert.deepEqual(n.close(), p.close());
        assert.deepEqual(n.close(), p.close());
        assert.equal(n.snapshot().resident, acquired);
        assert.deepEqual(plain(n.snapshot().calls), plain(p.snapshot().calls));
        // No second construct assertion: RP-H hooksAlive, outside this extracted
        // boundary, prevents real public continuation after sticky hook failure.
      },
    );
  }
for (const end of ["abort", "dispose"]) {
  test("AP CURRENT SAFETY: " + end + " rejects selector/retain; outstanding release once", () => {
    const { h, outcome } = constructed(CURRENT);
    ok(outcome);
    const acquired = h.snapshot().resident,
      w = h.witness();
    assert.equal(w.select().value, 80392);
    assert.equal(w.select().value, 80392);
    ok(w.retain(20392));
    assert.equal(h.snapshot().resident, acquired + 20392);
    h[end]();
    assert.equal(w.select().kind, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
    assert.equal(w.retain(1).kind, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
    ok(w.release(20392));
    assert.equal(h.snapshot().resident, acquired);
    assert.equal(w.release(20392).kind, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
  });
}
test("AP CURRENT SAFETY: failed retain at live one-short incurs no release obligation", () => {
  const { h, outcome } = constructed(CURRENT);
  ok(outcome);
  const acquired = h.snapshot().resident,
    w = h.witness();
  ok(w.select());
  h.pressure(acquired + 20391);
  expectLimit(w.retain(20392));
  assert.equal(w.held(), 0);
  assert.equal(h.snapshot().resident, acquired);
  assert.equal(w.release(20392).kind, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
  const { h: exact, outcome: exactOutcome } = constructed(CURRENT);
  ok(exactOutcome);
  const ew = exact.witness();
  assert.equal(ew.select().value, 80392);
  exact.pressure(acquired + 20392);
  ok(ew.retain(20392));
  assert.equal(exact.snapshot().resident, acquired + 20392);
  ok(ew.release(20392));
  assert.equal(exact.snapshot().resident, acquired);
});

const pageReserveLine = "\n      const reserve = (bytes: number) => {\n";
test("G9: page memory uses the page reserve even with siblings and nested lookalikes", () => {
  const decoy = "const reserve = () => { throw Error('wrong reserve'); };";
  const nested = mutationOnce(
    newText,
    pageReserveLine,
    "\n      { " + decoy + " }" + pageReserveLine,
  );
  for (const text of [newText, nested, newText + "\nfunction unrelated() { " + decoy + " }"]) {
    const live = extract(text, "g9-owner");
    assert.deepEqual(live.fragments, CURRENT.fragments);
    const exact = harness(live, { resident: 220, maxPeak: 400 });
    ok(exact.reserve(180));
    assert.equal(exact.snapshot().resident, 400);
    const short = harness(live, { resident: 220, maxPeak: 400 });
    assert.equal(short.reserve(181).kind, "PDF_RASTER_LIMIT");
    assert.equal(short.snapshot().resident, 220);
    assert.equal(short.snapshot().producerCalls, 1);
  }
});
for (const [count, replacement] of [
  [0, pageReserveLine.replace("reserve", "renamedReserve")],
  [2, "\n      const reserve = () => {};" + pageReserveLine],
]) {
  test("G9: reject page reserve cardinality " + count + " despite tile reserve", () => {
    const change = mutationOnce(newText, pageReserveLine, replacement);
    assert.throws(() => extract(change, "g9-owner"), {
      message: "SETUP_ERROR: g9-owner: owner reserve cardinality " + count,
    });
  });
}

test("G9: unrelated changes to the single-fill reservation still fail the byte check", () => {
  const change = mutationOnce(
    newText,
    "accounting.reserve(bytes);",
    "accounting.reserve(bytes + 1);",
  );
  assert.throws(() => assertApprovedActiveSource(change), /CONTRACT_RED: inverse byte equality/);
});
