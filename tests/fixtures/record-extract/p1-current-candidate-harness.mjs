// Current product candidate only. Expected values/charges derive separately
// from the hash-verified public frozen reference, never from this candidate.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { Script } from "node:vm";
import ts from "typescript";
import { createServer, transformWithOxc } from "vite";
import { chromium } from "playwright";
import { P1_REFERENCE_PINS } from "./p1-frozen-browser-harness.mjs";
import {
  prepareP1AddressedFaultReference,
  loadP1AddressedReference,
} from "./p1-addressed-fault-harness.mjs";
import { buildP1VisitManifest } from "./p1-independent-visit-manifest.mjs";

const MODULE_ID = "\0p1-current-candidate.ts";
const MODULE_URL = "/@id/__x00__p1-current-candidate.ts";
const SOURCE_PATH = "lib/trace/record-extract/page-support.ts";
const FROZEN_HELPER_HASH = "e4c002f05a8177cd0ec4f36737d9be8b3a565eafb8aa30cd745ecf52042a3909";
const ADDRESSED_HELPER_HASH = "57e101dee56620e5851811ec9bd6fe6f9ebeb73abd663a8adb39ca5287fb7f81";
const hash = (value) => createHash("sha256").update(value).digest("hex");
function setup(condition, message) {
  if (!condition) throw new Error(`P1_CURRENT_CANDIDATE_SETUP: ${message}`);
}
function once(source, anchor, replacement, name = "instrumentation") {
  setup(source.split(anchor).length === 2, `${name}: expected one source seam`);
  return source.replace(anchor, replacement);
}
function parse(source, name = "candidate.ts", kind = ts.ScriptKind.TS) {
  const tree = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, kind);
  setup(tree.parseDiagnostics.length === 0, `${name}: parse failure`);
  return tree;
}
function find(tree, predicate) {
  const result = [];
  function walk(node) {
    if (predicate(node)) result.push(node);
    ts.forEachChild(node, walk);
  }
  walk(tree);
  return result;
}
function only(nodes, name) {
  setup(nodes.length === 1, `${name}: expected one AST seam`);
  return nodes[0];
}
function normalizeCharges(charges) {
  setup(Array.isArray(charges), "expectedCharges must be an array");
  const normalized = [];
  for (let ordinal = 0; ordinal < charges.length; ordinal++) {
    const c = charges[ordinal];
    setup(
      Object.hasOwn(charges, ordinal) &&
        c &&
        ["visit", "read"].includes(c.type) &&
        Number.isSafeInteger(c.n) &&
        c.n >= 0 &&
        c.thisOk === true &&
        c.argc === 1,
      "invalid expected callback",
    );
    normalized.push({ type: c.type, n: c.n, thisOk: c.thisOk, argc: c.argc });
  }
  return normalized;
}

function instrumentCandidate(root, source) {
  const helper = readFileSync(
    resolve(root, "tests/fixtures/record-extract/p1-frozen-browser-harness.mjs"),
    "utf8",
  );
  setup(hash(helper) === FROZEN_HELPER_HASH, "frozen instrumentation helper hash drift");
  const tree = parse(helper, "frozen-helper.mjs", ts.ScriptKind.JS);
  const declaration = only(
    tree.statements.filter(
      (n) => ts.isFunctionDeclaration(n) && n.name?.text === "instrumentReference",
    ),
    "private instrumentReference",
  );
  const instrumentText = declaration.getText(tree);
  // Only the final legacy fallback's indentation differs because current
  // product has a pre-existing P11 branch. No broad whitespace/regex matching.
  const frozenPrefix = "                  recordLeaf(pass, start, p, alpha),\n                );";
  const candidatePrefix =
    "                    recordLeaf(pass, start, p, alpha),\n                  );";
  const suffix = "\n            } finally {\n              free(canvas);";
  const frozenEnd = frozenPrefix + suffix,
    candidateEnd = candidatePrefix + suffix;
  setup(source.split(candidateEnd).length === 2, "current final leaf fallback anchor drift");
  const seamCounts = {};
  const instrument = new Script(`(${instrumentText})`).runInNewContext({
    parse: (code) => parse(code),
    once(code, anchor, replacement) {
      const adaptedEnd = anchor === frozenEnd;
      const key = adaptedEnd ? "current-leaf-end" : hash(anchor);
      seamCounts[key] = (seamCounts[key] ?? 0) + 1;
      if (adaptedEnd) {
        const adjusted = once(replacement, frozenPrefix, candidatePrefix, "leaf end replacement");
        return once(code, candidateEnd, adjusted, "current leaf end");
      }
      return once(code, anchor, replacement);
    },
  });
  const instrumented = instrument(source);
  setup(
    seamCounts["current-leaf-end"] === 1 && Object.values(seamCounts).every((n) => n === 1),
    "candidate hook seam count mismatch",
  );
  return { instrumented, instrumentationFunctionHash: hash(instrumentText), seamCounts };
}

/** Static preparation only. No server, browser or observation is started. */
export function prepareP1CurrentCandidate({ root }) {
  setup(typeof root === "string" && root.length > 0, "explicit root required");
  const addressedBytes = readFileSync(
    resolve(root, "tests/fixtures/record-extract/p1-addressed-fault-harness.mjs"),
  );
  setup(hash(addressedBytes) === ADDRESSED_HELPER_HASH, "addressed wrapper hash drift");
  const oracle = prepareP1AddressedFaultReference({ root });
  const originalEvaluator = oracle.evaluator.toString();
  setup(
    hash(originalEvaluator) === oracle.metadata.addressedEvaluatorHash,
    "addressed evaluator hash drift",
  );
  let evaluator = once(
    originalEvaluator,
    '"/@id/__x00__p1-frozen-reference.ts"',
    JSON.stringify(MODULE_URL),
    "separate candidate module URL",
  );
  // No-fault runs collect the entire current trace even while P1 is absent.
  // Targeted faults alone enforce the caller's independently derived prefix.
  evaluator = once(
    evaluator,
    "if (!hit) {",
    "if (!hit && expectedCharges !== null) {",
    "optional no-fault prefix enforcement",
  );
  evaluator = once(
    evaluator,
    "!target && setupError === null && attemptedPrefix.length !== expectedCharges.length",
    "!target && expectedCharges !== null && setupError === null && attemptedPrefix.length !== expectedCharges.length",
    "optional no-fault completeness",
  );
  evaluator = once(
    evaluator,
    '"frozen-original-charge"',
    '"candidate-expected-manifest-charge"',
    "candidate fault address namespace",
  );
  const evaluatorTree = parse(`(${evaluator})`, "candidate-evaluator.mjs", ts.ScriptKind.JS);
  const originalTree = parse(`(${originalEvaluator})`, "addressed-evaluator.mjs", ts.ScriptKind.JS);
  const protectedAst = [];
  const printer = ts.createPrinter({ removeComments: true });
  for (const name of ["scenes", "shape", "state", "pixels", "expected", "fresh", "nativeRead"]) {
    const node = (ast) =>
      only(
        find(
          ast,
          (n) => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name,
        ),
        name,
      );
    const before = hash(
      printer.printNode(ts.EmitHint.Unspecified, node(originalTree), originalTree),
    );
    setup(
      before ===
        hash(printer.printNode(ts.EmitHint.Unspecified, node(evaluatorTree), evaluatorTree)),
      `independent oracle AST changed: ${name}`,
    );
    protectedAst.push({ name, sha256: before });
  }
  setup(
    find(
      evaluatorTree,
      (n) => ts.isCallExpression(n) && n.expression.getText(evaluatorTree) === "p1Fault.onCharge",
    ).length === 2,
    "actual callback fault seam drift",
  );
  const source = readFileSync(resolve(root, SOURCE_PATH), "utf8");
  parse(source);
  const audited = instrumentCandidate(root, source);
  const dependencies = ["native-transform-recipe", "internal-resource-error"].map((name) => {
    const path = `lib/trace/record-extract/${name}.ts`,
      code = readFileSync(resolve(root, path), "utf8");
    parse(code);
    return { name, path, code, sha256: hash(code) };
  });
  const snapshots = [
    { path: SOURCE_PATH, sha256: hash(source) },
    ...dependencies.map(({ path, sha256 }) => ({ path, sha256 })),
  ];
  return {
    root,
    source,
    instrumented: audited.instrumented,
    dependencies,
    snapshots,
    evaluator: new Script(`(${evaluator})`).runInNewContext(),
    metadata: {
      adapterVersion: 1,
      actualSourcePath: SOURCE_PATH,
      actualSourceHash: hash(source),
      instrumentedCandidateHash: hash(audited.instrumented),
      evaluatorHash: hash(evaluator),
      reusedAddressedEvaluatorHash: hash(originalEvaluator),
      independentOracleEvaluatorHash: oracle.prepared.metadata.evaluatorHash,
      frozenInstrumentationFunctionHash: audited.instrumentationFunctionHash,
      instrumentationSeams: audited.seamCounts,
      protectedAst,
      dependencyHashes: dependencies.map(({ name, sha256 }) => ({ name, sha256 })),
      emittedCandidateJavaScriptHashes: {},
      sourceHooks: true,
      nativeHooks: true,
      candidateModuleURL: MODULE_URL,
      addressNamespace: "candidate-expected-manifest-charge",
      recoveryMode: "same page fresh capture; same lease not tested",
      auditBoundary:
        "common frozen audit hooks; candidate readsEnd is after the full leaf branch, including any trailing close",
    },
  };
}

/** Shared static transform seam; serves current candidate under its own IDs. */
export function createP1CurrentCandidatePlugin(prepared) {
  const dependencyId = (name) => `\0p1-current-${name}.ts`;
  async function compile(code, id) {
    const result = await transformWithOxc(code, id.replace(/^\0/, ""), {
      lang: "ts",
      sourcemap: false,
    });
    prepared.metadata.emittedCandidateJavaScriptHashes[id.replace(/^\0/, "")] = hash(result.code);
    return { code: result.code, map: result.map ?? null };
  }
  return {
    name: "p1-isolated-current-candidate",
    resolveId(id) {
      if (id === MODULE_ID) return id;
      for (const dep of prepared.dependencies) if (id === dependencyId(dep.name)) return id;
    },
    async load(id) {
      if (id === MODULE_ID)
        return compile(
          once(
            prepared.instrumented,
            '"./native-transform-recipe"',
            '"\\0p1-current-native-transform-recipe.ts"',
            "candidate native transform import",
          ),
          id,
        );
      for (const dep of prepared.dependencies)
        if (id === dependencyId(dep.name)) {
          const code =
            dep.name === "native-transform-recipe"
              ? once(
                  dep.code,
                  '"./internal-resource-error"',
                  '"\\0p1-current-internal-resource-error.ts"',
                  "candidate internal resource import",
                )
              : dep.code;
          return compile(code, id);
        }
    },
  };
}

function compareCharges(actual, expected) {
  let ordinal = 0;
  for (; ordinal < Math.min(actual.length, expected.length); ordinal++) {
    if (
      ["type", "n", "thisOk", "argc"].some((key) => actual[ordinal][key] !== expected[ordinal][key])
    )
      break;
  }
  const equal = ordinal === actual.length && ordinal === expected.length;
  return {
    checked: true,
    equal,
    expectedCount: expected.length,
    actualCount: actual.length,
    firstMismatch: equal
      ? null
      : { ordinal, expected: expected[ordinal] ?? null, actual: actual[ordinal] ?? null },
  };
}
function referenceParity(actual, reference) {
  const fields = {};
  for (const key of ["values", "stats"])
    fields[key] =
      hash(JSON.stringify(actual[key]) ?? "undefined") ===
      hash(JSON.stringify(reference[key]) ?? "undefined");
  fields.independentOracle =
    hash(JSON.stringify(actual.values) ?? "undefined") ===
    hash(JSON.stringify(actual.expected) ?? "undefined");
  return {
    checked: true,
    equal: actual.accepted === true && Object.values(fields).every(Boolean),
    fields,
  };
}

/** Execution is reserved to the authorized native coordinator. */
export function createP1CurrentCandidateHarness({ root }) {
  const prepared = prepareP1CurrentCandidate({ root });
  let browser, server, cache, origin;
  async function start() {
    setup(!browser && !server, "already started");
    cache = await mkdtemp(resolve(tmpdir(), "p1-current-candidate-"));
    server = await createServer({
      root,
      configFile: false,
      envFile: false,
      cacheDir: cache,
      optimizeDeps: { noDiscovery: true },
      publicDir: false,
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0, hmr: false, ws: false, watch: null },
      plugins: [createP1CurrentCandidatePlugin(prepared)],
    });
    await server.listen();
    origin = server.resolvedUrls.local[0];
    browser = await chromium.launch({ headless: true });
    setup(
      browser.version() === P1_REFERENCE_PINS.browser,
      "browser/frozen reference version mismatch",
    );
  }
  async function close() {
    await browser?.close();
    await server?.close();
    if (cache) await rm(cache, { recursive: true, force: true });
    browser = server = undefined;
  }
  async function run({ caseId, expectedCharges, target = null, recovery = true, limits = {} }) {
    setup(browser && origin, "start before run");
    setup(typeof recovery === "boolean", "recovery must be boolean");
    setup(
      limits && typeof limits === "object" && !Array.isArray(limits),
      "limits must be an object",
    );
    for (const key of Object.keys(limits))
      setup(
        ["readBytes", "peakBytes"].includes(key) &&
          Number.isSafeInteger(limits[key]) &&
          limits[key] >= 0,
        "unsupported limit",
      );
    for (const snapshot of prepared.snapshots)
      setup(
        hash(readFileSync(resolve(root, snapshot.path))) === snapshot.sha256,
        "current source changed after snapshot; create a new harness",
      );
    const { reference, provenance: frozenProvenance } = loadP1AddressedReference({ root, caseId });
    const manifest = buildP1VisitManifest(reference);
    const expected = normalizeCharges(expectedCharges ?? manifest.charges);
    setup(
      hash(JSON.stringify(expected)) === hash(JSON.stringify(normalizeCharges(manifest.charges))),
      "caller expectation differs from the independent frozen manifest",
    );
    if (target !== null) {
      setup(
        Number.isSafeInteger(target.ordinal) &&
          target.ordinal >= 0 &&
          Number.isSafeInteger(target.n) &&
          target.n >= 0 &&
          ["visit", "read"].includes(target.type) &&
          ["ordinary", "limit"].includes(target.action),
        "invalid candidate target",
      );
      setup(
        expected[target.ordinal]?.type === target.type && expected[target.ordinal].n === target.n,
        "target is not the independently derived manifest callback",
      );
    }
    const page = await browser.newPage();
    let external = 0,
      forbiddenLocal = 0;
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) {
        external++;
        return route.abort();
      }
      if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204, body: "" });
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>P1 current product candidate</title>",
        });
      if (!url.pathname.startsWith("/@id/") && !url.pathname.startsWith("/@vite/")) {
        forbiddenLocal++;
        return route.abort();
      }
      return route.continue();
    });
    async function execute(addressedTarget, executionLimits = limits) {
      const raw = await page.evaluate(prepared.evaluator, {
        kind: reference.metadata.kind,
        strategy: reference.metadata.strategy,
        limits: executionLimits,
        fault: "",
        accounting: reference.accountingMode,
        numericObservation: true,
        nativeHooks: true,
        readbackOverride: reference.metadata.readbackOverride,
        readbackRows: reference.readback.e ? reference.readback.value : undefined,
        addressedTarget,
        expectedCharges: addressedTarget === null ? null : expected,
      });
      setup(
        external === 0 && forbiddenLocal === 0,
        "local public module request boundary violated",
      );
      const { addressed, ...candidateResult } = raw;
      setup(
        addressed && addressed.fault.setupError === null,
        addressed?.fault.setupError ?? "missing candidate fault DTO",
      );
      candidateResult.metadata = {
        ...prepared.metadata,
        emittedCandidateJavaScriptHashes: { ...prepared.metadata.emittedCandidateJavaScriptHashes },
        sourceHash: prepared.metadata.actualSourceHash,
        candidateSourceHash: prepared.metadata.actualSourceHash,
        referenceSourceHash: reference.metadata.sourceHash,
        browser: browser.version(),
        kind: reference.metadata.kind,
        strategy: reference.metadata.strategy,
        accounting: reference.accountingMode,
        readback: raw.readback,
        limits: { ...executionLimits },
        sceneHash: hash(raw.sceneJSON),
        faultInjection: addressedTarget !== null,
      };
      setup(
        candidateResult.metadata.sceneHash === reference.metadata.sceneHash,
        "public scene differs from frozen reference",
      );
      delete candidateResult.sceneJSON;
      return { candidateResult, ...addressed };
    }
    try {
      await page.goto(origin);
      const primary = await execute(target);
      const comparison =
        target === null
          ? compareCharges(primary.candidateResult.charges, expected)
          : { checked: false, equal: null, firstMismatch: null };
      const outputParity =
        target === null
          ? referenceParity(primary.candidateResult, reference)
          : { checked: false, equal: null, fields: {} };
      let recovered = {
        requested: recovery && target !== null,
        attempted: false,
        samePage: true,
        sameLease: false,
        mode: "fresh-capture-after-candidate-cleanup",
        sameLeaseRecovery: "not-tested",
      };
      if (recovered.requested) {
        try {
          const next = await execute(null, {});
          const trace = compareCharges(next.candidateResult.charges, expected),
            output = referenceParity(next.candidateResult, reference);
          recovered = {
            ...recovered,
            attempted: true,
            accepted: next.candidateResult.accepted,
            error: next.candidateResult.error ?? null,
            setupError: null,
            parity: { checked: true, equal: trace.equal && output.equal, trace, output },
            preHarnessCleanup: next.preHarnessCleanup,
            postCleanup: next.postCleanup,
          };
        } catch (error) {
          recovered = {
            ...recovered,
            attempted: true,
            accepted: false,
            setupError: String(error.message),
            parity: { checked: false, equal: null },
          };
        }
      }
      const provenance = {
        actualSourcePath: SOURCE_PATH,
        actualSourceHash: prepared.metadata.actualSourceHash,
        instrumentedCandidateHash: prepared.metadata.instrumentedCandidateHash,
        frozenReference: frozenProvenance,
        expectationSource: "buildP1VisitManifest(hash-verified frozen reference)",
        addressNamespace: "candidate-expected-manifest-charge",
      };
      return {
        ...primary.candidateResult,
        ...primary,
        comparison,
        referenceParity: outputParity,
        recovery: recovered,
        provenance,
      };
    } finally {
      await page.close();
    }
  }
  return { start, close, run, prepared };
}
