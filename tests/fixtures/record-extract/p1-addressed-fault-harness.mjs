// Public frozen-reference callback faults only. No candidate/product adapter.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { Script } from "node:vm";
import { gunzipSync } from "node:zlib";
import ts from "typescript";
import { createServer } from "vite";
import { chromium } from "playwright";
import {
  P1_REFERENCE_PINS,
  prepareP1FrozenReference,
  createP1FrozenReferencePlugin,
} from "./p1-frozen-browser-harness.mjs";

const hash = (value) => createHash("sha256").update(value).digest("hex");
function setup(condition, message) {
  if (!condition) throw new Error(`P1_ADDRESSED_SETUP: ${message}`);
}
function integer(value, name, minimum = 0) {
  setup(Number.isSafeInteger(value) && value >= minimum, `${name}: safe integer required`);
  return value;
}
function normalizedCharges(value) {
  setup(Array.isArray(value), "caller expectedCharges array required");
  return value.map((charge, ordinal) => {
    setup(
      Object.hasOwn(value, ordinal) &&
        charge &&
        ["visit", "read"].includes(charge.type) &&
        charge.thisOk === true &&
        charge.argc === 1,
      "invalid expected charge",
    );
    integer(charge.n, "expected charge n");
    return { type: charge.type, n: charge.n, thisOk: charge.thisOk, argc: charge.argc };
  });
}

/** Reads only the chief-owned public synthetic frozen fixtures; writes none. */
export function loadP1AddressedReference({ root, caseId }) {
  setup(typeof root === "string" && root.length > 0, "explicit root required");
  setup(typeof caseId === "string" && /^[a-z0-9-]+$/.test(caseId), "invalid public caseId");
  const directory = resolve(root, "tests/browser/fixtures/p1-full-reference-20261101");
  const index = JSON.parse(readFileSync(resolve(directory, "index.json"), "utf8"));
  setup(
    index?.schemaVersion === 1 &&
      index.sourceHash === P1_REFERENCE_PINS.source &&
      index.chromium === P1_REFERENCE_PINS.browser &&
      Array.isArray(index.cases),
    "public fixture index metadata mismatch",
  );
  const entries = index.cases.filter((entry) => entry.id === caseId);
  setup(
    entries.length === 1 && entries[0].file === `${caseId}.json.gz`,
    "missing/duplicate public fixture",
  );
  const entry = entries[0];
  const compressed = readFileSync(resolve(directory, entry.file));
  setup(hash(compressed) === entry.sha256, "compressed reference hash mismatch");
  const bytes = gunzipSync(compressed);
  setup(hash(bytes) === entry.uncompressedSha256, "uncompressed reference hash mismatch");
  const reference = JSON.parse(bytes);
  setup(
    reference.accepted === true &&
      reference.id === caseId &&
      reference.metadata?.sourceHash === P1_REFERENCE_PINS.source &&
      reference.metadata.compressedSourceHash === P1_REFERENCE_PINS.gzip,
    "not the successful pinned original reference",
  );
  setup(
    reference.metadata.sourceHooks === true &&
      reference.metadata.nativeHooks === true &&
      reference.metadata.faultInjection === false,
    "complete original reference required",
  );
  const charges = normalizedCharges(reference.charges);
  setup(charges.length === entry.chargeCount, "reference callback coverage mismatch");
  return {
    reference,
    provenance: {
      caseId,
      compressedHash: entry.sha256,
      uncompressedHash: entry.uncompressedSha256,
      sourceHash: reference.metadata.sourceHash,
      chargeHash: hash(JSON.stringify(charges)),
      addressNamespace: "frozen-original-charge",
    },
  };
}

// Evaluated in the same browser realm as the actual accounting callbacks.
// onCharge intentionally has NO audit safe()/guard wrapper around the throw.
function installAddressedFault({ expectedCharges, target, snapshot }) {
  const sentinel = target
    ? new Error(target.action === "limit" ? "PDF_RASTER_LIMIT" : "P1_ADDRESSED_ORDINARY_FAULT")
    : null;
  const attemptedPrefix = [],
    callbacksAfterFault = [],
    nativeAfterFault = [],
    cleanupErrors = [];
  let setupError = null,
    hit = 0,
    productEnded = false;
  let attemptedVisits = 0,
    attemptedReadBytes = 0,
    committedVisits = 0,
    committedReadBytes = 0;
  let committedBefore = { visits: 0, readBytes: 0 },
    caughtError = null,
    errorIdentity = false,
    preHarnessCleanup = null,
    postCleanup = null;
  function passive(action) {
    try {
      return action();
    } catch (error) {
      setupError ??= `observer: ${String(error?.message ?? error)}`;
    }
  }
  const committed = () => ({ visits: committedVisits, readBytes: committedReadBytes });
  function onCharge(type, n, thisOk, argc) {
    if (productEnded) return; // Final hygiene is outside the primary fault window.
    const ordinal = attemptedPrefix.length;
    const charge = { type, n, thisOk, argc };
    attemptedPrefix.push(charge);
    if (type === "visit") attemptedVisits += n;
    else attemptedReadBytes += n;
    if (hit && !productEnded) callbacksAfterFault.push({ ordinal, ...charge });
    if (!hit) {
      const expectedEntry = expectedCharges[ordinal];
      if (
        !expectedEntry ||
        expectedEntry.type !== type ||
        expectedEntry.n !== n ||
        expectedEntry.thisOk !== thisOk ||
        expectedEntry.argc !== argc
      ) {
        setupError = `original callback prefix mismatch at ordinal ${ordinal}`;
        throw new Error(`P1_ADDRESSED_SETUP: ${setupError}`);
      }
      if (target && ordinal === target.ordinal) {
        if (target.type !== type || target.n !== n) {
          setupError = `target mismatch at ordinal ${ordinal}`;
          throw new Error(`P1_ADDRESSED_SETUP: ${setupError}`);
        }
        committedBefore = committed();
        hit = 1;
        throw sentinel;
      }
    }
    if (type === "visit") committedVisits += n;
    else committedReadBytes += n;
  }
  function nativeAttempt(op) {
    passive(() => {
      if (hit && !productEnded)
        nativeAfterFault.push({ op, afterAttemptedOrdinal: attemptedPrefix.length - 1 });
    });
  }
  function capture(error, valuesUndefined, resultUndefined, actualVisits, actualDebt) {
    passive(() => {
      productEnded = true;
      caughtError = error ? { name: error.name, message: error.message } : null;
      errorIdentity = error !== null && error === sentinel;
      preHarnessCleanup = {
        ...snapshot(),
        valuesUndefined,
        resultUndefined,
        actualCommitted: { visits: actualVisits, readBytes: actualDebt },
      };
    });
  }
  return {
    onCharge,
    nativeAttempt,
    capture,
    cleanupError(error) {
      passive(() => cleanupErrors.push({ name: error.name, message: error.message }));
    },
    afterCleanup(valuesUndefined, resultUndefined) {
      passive(() => {
        postCleanup = { ...snapshot(), valuesUndefined, resultUndefined };
      });
    },
    finish() {
      if (target && !hit && setupError === null)
        setupError = "target was not reached in the original callback stream";
      if (!target && setupError === null && attemptedPrefix.length !== expectedCharges.length)
        setupError = "no-fault original callback stream ended early";
      return {
        fault: {
          hit,
          setupError,
          ordinal: target?.ordinal ?? null,
          type: target?.type ?? null,
          action: target?.action ?? null,
          addressNamespace: "frozen-original-charge",
          committedBefore,
          committedAfter: committed(),
          attemptedPrefix,
          attemptedTotals: { visits: attemptedVisits, readBytes: attemptedReadBytes },
          errorIdentity,
          caughtError,
          callbacksAfterFault,
          nativeAfterFault,
          cleanupErrors,
        },
        preHarnessCleanup,
        postCleanup,
      };
    },
  };
}

function parse(source) {
  const tree = ts.createSourceFile(
    "p1-addressed-evaluator.mjs",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  setup(tree.parseDiagnostics.length === 0, "evaluator parse failure");
  return tree;
}
function find(tree, predicate) {
  const found = [];
  function walk(node) {
    if (predicate(node)) found.push(node);
    ts.forEachChild(node, walk);
  }
  walk(tree);
  return found;
}
function only(nodes, name) {
  setup(nodes.length === 1, `${name}: expected one AST seam`);
  return nodes[0];
}
function once(source, anchor, replacement, name) {
  setup(source.split(anchor).length === 2, `${name}: text anchor drift`);
  return source.replace(anchor, replacement);
}

/** Hash/AST preparation only; does not launch a browser or execute observations. */
export function prepareP1AddressedFaultReference({ root }) {
  const prepared = prepareP1FrozenReference({ root });
  const original = prepared.evaluator.toString();
  setup(
    hash(original) === prepared.metadata.evaluatorHash,
    "prepared original evaluator hash drift",
  );
  const tree = parse(`(${original})`);
  const arrow = only(
    find(
      tree,
      (n) =>
        ts.isArrowFunction(n) &&
        n.parameters.length === 1 &&
        ts.isObjectBindingPattern(n.parameters[0].name) &&
        n.parameters[0].name.elements.some((e) => e.name.getText(tree) === "numericObservation"),
    ),
    "prepared outer evaluator",
  );
  let adapted = original;
  const parameter = arrow.parameters[0].name.getText(tree);
  adapted = once(
    adapted,
    parameter,
    parameter.replace(/\}$/, ", addressedTarget, expectedCharges }"),
    "parameters",
  );
  const auditDeclaration = only(
    find(
      tree,
      (n) => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === "p1Audit",
    ),
    "p1Audit declaration",
  );
  const auditStatement = auditDeclaration.parent.parent.getText(tree);
  adapted = once(
    adapted,
    auditStatement,
    auditStatement +
      `\n        const p1Fault = (${installAddressedFault.toString()})({ expectedCharges, target: addressedTarget, snapshot: () => { const rows = surfaces.map((canvas, surfaceIndex) => ({ surfaceIndex, width: canvas.width, height: canvas.height })); return { surfaces: rows, allReleased: rows.every((row) => row.width === 0 && row.height === 0) }; } });`,
    "runtime installation",
  );
  const seams = {};
  for (const [methodName, type] of [
    ["consumeVisits", "visit"],
    ["consumeReadBytes", "read"],
  ]) {
    const method = only(
      find(tree, (n) => ts.isMethodDeclaration(n) && n.name.getText(tree) === methodName),
      methodName,
    );
    const push = only(
      method.body.statements.filter(
        (n) =>
          ts.isExpressionStatement(n) &&
          ts.isCallExpression(n.expression) &&
          n.expression.expression.getText(tree) === "events.push",
      ),
      `${methodName} actual charge log`,
    );
    const methodText = method.getText(tree),
      pushText = push.getText(tree);
    const injected = once(
      methodText,
      pushText,
      pushText +
        `\n                p1Fault.onCharge(${JSON.stringify(type)}, n, this === input.accounting, arguments.length);`,
      methodName,
    );
    adapted = once(adapted, methodText, injected, `${methodName} replacement`);
    seams[methodName] = 1;
  }
  adapted = once(
    adapted,
    'if (active) p1Audit.native("attempt", op, this, args);',
    'if (active) { p1Fault.nativeAttempt(op); p1Audit.native("attempt", op, this, args); }',
    "native attempt observation",
  );
  adapted = once(
    adapted,
    "        document.createElement = function (...args) {\n          const c =",
    '        document.createElement = function (...args) {\n          if (active) p1Fault.nativeAttempt("createElement");\n          const c =',
    "createElement attempt observation",
  );
  adapted = once(
    adapted,
    "          accepted = true;\n        } catch (e) {\n          error = e.message;",
    "          accepted = true;\n          p1Fault.capture(null, values === undefined, result === undefined, visits, debt);\n        } catch (e) {\n          error = e.message;\n          p1Fault.capture(e, values === undefined, result === undefined, visits, debt);",
    "pre-harness-cleanup outcome",
  );
  adapted = once(
    adapted,
    "          result?.dispose();\n          lease?.dispose();\n          active = false;",
    "          try { result?.dispose(); } catch (cleanupError) { p1Fault.cleanupError(cleanupError); }\n          try { lease?.dispose(); } catch (cleanupError) { p1Fault.cleanupError(cleanupError); }\n          p1Fault.afterCleanup(values === undefined, result === undefined);\n          active = false;",
    "hygiene outcome",
  );
  adapted = once(
    adapted,
    "        return {\n          events,",
    "        return {\n          addressed: p1Fault.finish(),\n          events,",
    "fault DTO return",
  );
  const finalTree = parse(`(${adapted})`);
  const injectedCalls = find(
    finalTree,
    (n) => ts.isCallExpression(n) && n.expression.getText(finalTree) === "p1Fault.onCharge",
  );
  setup(injectedCalls.length === 2, "actual callback injection count drift");
  for (const call of injectedCalls) {
    let ancestor = call.parent;
    while (ancestor && !ts.isMethodDeclaration(ancestor)) ancestor = ancestor.parent;
    setup(
      ancestor && ["consumeVisits", "consumeReadBytes"].includes(ancestor.name.getText(finalTree)),
      "injection escaped the actual accounting method",
    );
  }
  const printer = ts.createPrinter({ removeComments: true });
  const preservedAst = [];
  for (const name of ["scenes", "shape", "state", "pixels", "expected", "fresh", "nativeRead"]) {
    const declaration = (ast) =>
      only(
        find(
          ast,
          (n) => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name,
        ),
        name,
      );
    const before = hash(printer.printNode(ts.EmitHint.Unspecified, declaration(tree), tree));
    setup(
      before ===
        hash(printer.printNode(ts.EmitHint.Unspecified, declaration(finalTree), finalTree)),
      `protected oracle AST changed: ${name}`,
    );
    preservedAst.push({ name, sha256: before });
  }
  return {
    prepared,
    evaluator: new Script(`(${adapted})`).runInNewContext(),
    metadata: {
      adapterVersion: 1,
      originalEvaluatorHash: hash(original),
      addressedEvaluatorHash: hash(adapted),
      addressNamespace: "frozen-original-charge",
      seams,
      preservedAst,
      recoveryMode: "same page, fresh capture after original cleanup; same lease not tested",
    },
  };
}

function parity(actual, reference) {
  const fields = {};
  for (const key of [
    "accepted",
    "values",
    "stats",
    "visits",
    "debt",
    "charges",
    "audit",
    "auditStatus",
    "reads",
  ])
    fields[key] =
      hash(JSON.stringify(actual[key]) ?? "undefined") ===
      hash(JSON.stringify(reference[key]) ?? "undefined");
  return { checked: true, equal: Object.values(fields).every(Boolean), fields };
}

/** Frozen original addresses only. Browser execution belongs to the chief. */
export function createP1AddressedFaultHarness({ root }) {
  const adapter = prepareP1AddressedFaultReference({ root });
  let browser, server, cache, origin;
  async function start() {
    setup(!browser && !server, "already started");
    cache = await mkdtemp(resolve(tmpdir(), "p1-addressed-reference-"));
    server = await createServer({
      root,
      configFile: false,
      envFile: false,
      cacheDir: cache,
      optimizeDeps: { noDiscovery: true },
      logLevel: "error",
      publicDir: false,
      server: { host: "127.0.0.1", port: 0, hmr: false, ws: false, watch: null },
      plugins: [createP1FrozenReferencePlugin(adapter.prepared)],
    });
    await server.listen();
    origin = server.resolvedUrls.local[0];
    browser = await chromium.launch({ headless: true });
    setup(browser.version() === P1_REFERENCE_PINS.browser, "Chromium pin mismatch");
  }
  async function close() {
    await browser?.close();
    await server?.close();
    if (cache) await rm(cache, { recursive: true, force: true });
    browser = server = undefined;
  }
  async function run({ caseId, expectedCharges, target = null, recovery = true }) {
    setup(browser && origin, "start before run");
    setup(typeof recovery === "boolean", "recovery must be boolean");
    const { reference, provenance } = loadP1AddressedReference({ root, caseId });
    const expected = normalizedCharges(expectedCharges);
    setup(
      hash(JSON.stringify(expected)) === provenance.chargeHash,
      "caller expectedCharges differ from the hash-verified original",
    );
    if (target !== null) {
      integer(target.ordinal, "target ordinal");
      integer(target.n, "target n");
      setup(
        ["visit", "read"].includes(target.type) && ["limit", "ordinary"].includes(target.action),
        "unsupported target",
      );
      setup(
        expected[target.ordinal]?.type === target.type && expected[target.ordinal].n === target.n,
        "target does not identify the original callback",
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
          body: "<!doctype html><title>P1 original callback fault</title>",
        });
      if (!url.pathname.startsWith("/@id/") && !url.pathname.startsWith("/@vite/")) {
        forbiddenLocal++;
        return route.abort();
      }
      return route.continue();
    });
    async function execute(addressedTarget) {
      const raw = await page.evaluate(adapter.evaluator, {
        kind: reference.metadata.kind,
        strategy: reference.metadata.strategy,
        limits: {},
        fault: "",
        accounting: reference.accountingMode,
        numericObservation: true,
        nativeHooks: true,
        readbackOverride: reference.metadata.readbackOverride,
        readbackRows: reference.readback.e ? reference.readback.value : undefined,
        expectedCharges: expected,
        addressedTarget,
      });
      setup(
        external === 0 && forbiddenLocal === 0,
        "non-public/local-only request boundary violated",
      );
      const { addressed, ...originalResult } = raw;
      setup(
        addressed && addressed.fault.setupError === null,
        addressed?.fault.setupError ?? "missing addressed fault DTO",
      );
      originalResult.metadata = {
        ...adapter.prepared.metadata,
        emittedJavaScriptHashes: { ...adapter.prepared.metadata.emittedJavaScriptHashes },
        browser: browser.version(),
        kind: reference.metadata.kind,
        strategy: reference.metadata.strategy,
        accounting: reference.accountingMode,
        sourceHooks: true,
        nativeHooks: true,
        readbackOverride: reference.metadata.readbackOverride,
        readback: raw.readback,
        sceneHash: hash(raw.sceneJSON),
        faultInjection: addressedTarget !== null,
        budgetTotals:
          addressedTarget === null
            ? "successful no-fault callbacks; attempted callbacks remain in charges"
            : "attempted versus committed original callback prefixes are separate",
      };
      delete originalResult.sceneJSON;
      return { originalResult, ...addressed };
    }
    try {
      await page.goto(origin);
      const primary = await execute(target);
      const noFaultParity =
        target === null
          ? parity(primary.originalResult, reference)
          : { checked: false, equal: null, fields: {} };
      let recovered = {
        requested: recovery && target !== null,
        attempted: false,
        samePage: true,
        sameLease: false,
        mode: "fresh-capture-after-original-cleanup",
        sameLeaseRecovery: "not-tested",
      };
      if (recovered.requested) {
        try {
          const next = await execute(null);
          recovered = {
            ...recovered,
            attempted: true,
            accepted: next.originalResult.accepted,
            error: next.originalResult.error ?? null,
            setupError: null,
            parity: parity(next.originalResult, reference),
            preHarnessCleanup: next.preHarnessCleanup,
            postCleanup: next.postCleanup,
          };
        } catch (error) {
          recovered = {
            ...recovered,
            attempted: true,
            accepted: false,
            error: null,
            setupError: String(error.message),
            parity: { checked: false, equal: null, fields: {} },
          };
        }
      }
      return {
        ...primary.originalResult,
        ...primary,
        recovery: recovered,
        noFaultParity,
        adapterMetadata: { ...adapter.metadata, provenance, target, browser: browser.version() },
      };
    } finally {
      await page.close();
    }
  }
  return { start, close, run, adapter };
}
