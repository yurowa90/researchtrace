// Public P1 reference adapter only. This file does not import/register the
// original browser tests and never substitutes the current product module.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { Script } from "node:vm";
import { gunzipSync } from "node:zlib";
import ts from "typescript";
import { createServer, transformWithOxc } from "vite";
import { chromium } from "playwright";

export const P1_REFERENCE_PINS = Object.freeze({
  source: "6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1",
  gzip: "21bfb116e5a4dff86601d4c6bc81dae3991a29856c434833efd7578037588f57",
  originalHelper: "f133066b92983d981d9c30d527035928640b4f6522a8c5615e790b90a94d7dbb",
  nativeTransform: "3c2ebf29795d7ac01d63446b711f12846bb8979977947f16c6ed511bceebed02",
  internalResource: "99698deccaf329d5a6c9305e83329ef09a799b0faa4b02383b3d39d48881b074",
  browser: "151.0.7922.34",
});
const MODULE_ID = "\0p1-frozen-reference.ts";
const MODULE_URL = "/@id/__x00__p1-frozen-reference.ts";
const KINDS = Object.freeze([
  "sparse",
  "tall",
  "mixed",
  "fullwidth",
  "fragmented",
  "gap",
  "widthStep",
  "twin",
  "tall-rb4",
]);
const hash = (value) => createHash("sha256").update(value).digest("hex");
const setup = (condition, message) => assert.ok(condition, `P1_FROZEN_SETUP: ${message}`);
function once(source, anchor, replacement) {
  setup(source.split(anchor).length === 2, `anchor drift: ${anchor}`);
  return source.replace(anchor, replacement);
}
function parse(source) {
  const tree = ts.createSourceFile("p1-extracted.ts", source, ts.ScriptTarget.Latest, true);
  setup(tree.parseDiagnostics.length === 0, "TypeScript parse failure");
  return tree;
}
function nodes(tree, predicate) {
  const result = [];
  function walk(node) {
    if (predicate(node)) result.push(node);
    ts.forEachChild(node, walk);
  }
  walk(tree);
  return result;
}
function only(items, name) {
  setup(items.length === 1, `${name}: expected one AST node`);
  return items[0];
}
function normalized(node, tree) {
  return ts.createPrinter({ removeComments: true }).printNode(ts.EmitHint.Unspecified, node, tree);
}

// Installed inside the extracted evaluator. All observers catch their own
// errors; no audit callback may replace a product exception or fail a guard.
function installP1Audit({ enabled, events }) {
  const charges = [],
    audit = { events: [], visits: [], leaves: [], reads: [], pixels: [], native: [] };
  let auditError = null,
    currentLeaf = null,
    currentRead = null,
    currentPixel = null,
    pendingVisit = null;
  let visitTotal = 0,
    readTotal = 0;
  const contexts = new WeakMap();
  let contextCount = 0;
  function contextInfo(context) {
    if (!contexts.has(context))
      contexts.set(context, { id: contextCount++, canvasId: null, holders: [] });
    return contexts.get(context);
  }
  function attachContext(record, context) {
    const info = contextInfo(context);
    record.contextId = info.id;
    record.canvasId = info.canvasId;
    info.holders.push(record);
    return record;
  }
  const masks = new WeakMap();
  let maskCount = 0;
  const offset = () => charges.length;
  const mark = (kind, fields = {}) => {
    const value = {
      ordinal: audit.events.length,
      kind,
      chargeOffset: offset(),
      visitTotal,
      readTotal,
      ...fields,
    };
    audit.events.push(value);
    return value;
  };
  const scope = () => ({
    leafId: currentLeaf?.id ?? null,
    readId: currentRead?.id ?? null,
    pixelId: currentPixel?.id ?? null,
  });
  function safe(action) {
    try {
      return action();
    } catch (error) {
      auditError ??= { name: error?.name ?? "Error", message: String(error?.message ?? error) };
    }
  }
  const on = (kind, ...args) =>
    safe(() => {
      if (!enabled) return;
      if (kind === "visit") {
        const [count, L, C] = args;
        pendingVisit = mark("visitProbe", { count, L, C, ...scope() });
      } else if (kind === "leaf.ready") {
        const [context, tiles, pass, index, full, clippedOnly] = args;
        if (currentLeaf) throw new Error("nested leaf span");
        if (!masks.has(tiles)) masks.set(tiles, maskCount++); // Identity only: NO length/index/Tile reads.
        currentLeaf = {
          id: audit.leaves.length,
          pass,
          index,
          full,
          clippedOnly,
          canvasId: contextInfo(context).canvasId,
          maskId: masks.get(tiles),
          start: offset(),
          readIds: [],
        };
        attachContext(currentLeaf, context);
        audit.leaves.push(currentLeaf);
        mark(kind, { leafId: currentLeaf.id });
      } else if (kind === "leaf.readsEnd") {
        if (!currentLeaf || currentRead || currentPixel)
          throw new Error("unclosed read/pixel at leaf end");
        currentLeaf.readsEnd = offset();
        mark(kind, { leafId: currentLeaf.id });
      } else if (kind === "leaf.exit") {
        mark(kind, { leafId: currentLeaf?.id ?? null });
        if (currentLeaf) currentLeaf.end = offset();
        currentLeaf = null;
      } else if (kind === "read.enter") {
        const [context, resident, peak, limit, byteStart] = args;
        if (currentRead) throw new Error("nested read span");
        currentRead = {
          id: audit.reads.length,
          leafId: currentLeaf?.id ?? null,
          canvasId: contextInfo(context).canvasId,
          rowIndex: currentLeaf?.readIds.length ?? null,
          start: offset(),
          byteStart,
          admission: { resident, peak, limit },
          chunks: [],
          pixelIds: [],
        };
        attachContext(currentRead, context);
        audit.reads.push(currentRead);
        currentLeaf?.readIds.push(currentRead.id);
        mark(kind, { readId: currentRead.id });
      } else if (kind === "chunk.beforeReserve") {
        const [offsetY, rows, bytes, resident, peak, limit, byteStart] = args;
        if (!currentRead) throw new Error("chunk without read");
        const chunk = {
          ordinal: currentRead.chunks.length,
          offsetY,
          rows,
          bytes,
          byteStart,
          admission: { resident, peak, limit },
          beforeReserve: offset(),
        };
        currentRead.chunks.push(chunk);
        mark(kind, { readId: currentRead.id, chunkOrdinal: chunk.ordinal });
      } else if (kind === "chunk.nativeReturn") {
        const chunk = currentRead?.chunks.at(-1);
        if (!chunk) throw new Error("native return without chunk");
        chunk.nativeReturn = offset();
        mark(kind, { readId: currentRead.id, chunkOrdinal: chunk.ordinal });
      } else if (kind === "chunk.exit") {
        const chunk = currentRead?.chunks.at(-1);
        if (chunk) chunk.end = offset();
        mark(kind, { readId: currentRead?.id ?? null, chunkOrdinal: chunk?.ordinal ?? null });
      } else if (kind === "read.exit") {
        if (!currentRead || currentPixel) throw new Error("read exit with missing read/open pixel");
        currentRead.end = offset();
        mark(kind, { readId: currentRead.id });
        currentRead = null;
      } else if (kind === "pixel.begin") {
        const [pass, index, pixel, alpha] = args;
        if (!currentLeaf || !currentRead || currentPixel) throw new Error("invalid pixel scope");
        currentPixel = {
          id: audit.pixels.length,
          leafId: currentLeaf.id,
          readId: currentRead.id,
          pass,
          index,
          pixel,
          alpha,
          chunkOrdinal: currentRead.chunks.length - 1,
          start: offset(),
        };
        audit.pixels.push(currentPixel);
        currentRead.pixelIds.push(currentPixel.id);
        mark(kind, { pixelId: currentPixel.id });
      } else if (kind === "pixel.end") {
        if (!currentPixel) throw new Error("pixel end without begin");
        currentPixel.end = offset();
        mark(kind, { pixelId: currentPixel.id });
        currentPixel = null;
      } else throw new Error(`unknown audit hook ${kind}`);
    });
  function callback(type, n, thisOk, argc) {
    safe(() => {
      const ordinal = charges.length;
      charges.push({ type, n, thisOk, argc });
      if (type === "visit") {
        if (enabled) {
          if (
            !pendingVisit ||
            pendingVisit.chargeOffset !== ordinal ||
            pendingVisit.count + pendingVisit.L !== n
          )
            throw new Error("visit probe/callback mismatch");
          audit.visits.push({
            ordinal,
            count: pendingVisit.count,
            L: pendingVisit.L,
            C: pendingVisit.C,
            leafId: pendingVisit.leafId,
            readId: pendingVisit.readId,
            pixelId: pendingVisit.pixelId,
          });
          pendingVisit = null;
        }
        visitTotal += n;
      } else readTotal += n;
    });
  }
  function native(phase, op, context, args, error) {
    safe(() => {
      const entry = {
        ordinal: audit.native.length,
        phase,
        op,
        canvas: contextInfo(context).canvasId,
        box: args.map((v) =>
          typeof v === "number" || typeof v === "string" ? v : "native-object",
        ),
        chargeOffset: offset(),
      };
      if (phase === "throw")
        entry.error = { name: error?.name ?? "Error", message: String(error?.message ?? error) };
      audit.native.push(entry);
      if (enabled && op === "getImageData" && phase === "attempt") {
        const chunk = currentRead?.chunks.at(-1);
        if (!chunk) throw new Error("native read without source boundary");
        chunk.nativeAttempt = offset();
        chunk.box = { x: args[0], y: args[1], w: args[2], h: args[3] };
      }
    });
  }
  return {
    on,
    guard: safe,
    bindContext(context, id) {
      safe(() => {
        const info = contextInfo(context);
        if (info.canvasId !== null && info.canvasId !== id)
          throw new Error("context/canvas identity mismatch");
        info.canvasId = id;
        for (const record of info.holders) record.canvasId = id;
      });
    },
    callback,
    native,
    charges,
    audit,
    finish() {
      safe(() => {
        const original = events
          .filter((event) => event.kind === "charge")
          .map(({ type, n, thisOk, argc }) => ({ type, n, thisOk, argc }));
        if (JSON.stringify(original) !== JSON.stringify(charges))
          throw new Error("actual charge stream mismatch");
      });
      return { auditError, visitTotal, readTotal };
    },
  };
}

function instrumentReference(source) {
  const hook = (kind, args = "") =>
    `globalThis.__P1_FROZEN_AUDIT__?.(${JSON.stringify(kind)}${args ? ", " + args : ""});`;
  source = once(
    source,
    "        Reflect.apply(consume, receiver, [amount]);",
    `        ${hook("visit", "count, amount - count, closingVisits")}\n        Reflect.apply(consume, receiver, [amount]);`,
  );
  source = once(
    source,
    "  ) => {\n    visit();\n    const size = tile.width * tile.height * 4;",
    `  ) => {\n    ${hook("read.enter", "context, resident, peak, peakBytes, reads")}\n    visit();\n    const size = tile.width * tile.height * 4;`,
  );
  source = once(
    source,
    "      const chunkBytes = tile.width * rows * 4;\n      reserve(chunkBytes);",
    `      const chunkBytes = tile.width * rows * 4;\n      globalThis.__LEAF_PEAK__?.(resident, peak, peakBytes);\n      ${hook("chunk.beforeReserve", "offsetY, rows, chunkBytes, resident, peak, peakBytes, reads")}\n      reserve(chunkBytes);`,
  );
  source = once(
    source,
    "        const data = context.getImageData(tile.x, tile.y + offsetY, tile.width, rows).data;",
    `        const data = context.getImageData(tile.x, tile.y + offsetY, tile.width, rows).data;\n        ${hook("chunk.nativeReturn")}`,
  );
  source = once(
    source,
    "        unreserve(chunkBytes);",
    `        unreserve(chunkBytes);\n        ${hook("chunk.exit")}`,
  );
  source = once(
    source,
    "        chunk(y, Math.min(readbackRows, tile.height - y));\n      }\n  };",
    `        chunk(y, Math.min(readbackRows, tile.height - y));\n      }\n    ${hook("read.exit")}\n  };`,
  );
  source = once(
    source,
    "  const recordLeaf = (pass: number, index: number, pixel: number, alpha: number) => {",
    `  const recordLeaf = (pass: number, index: number, pixel: number, alpha: number) => {\n    ${hook("pixel.begin", "pass, index, pixel, alpha")}`,
  );
  source = once(
    source,
    "      out.push(pixel);\n      return;",
    `      out.push(pixel);\n      ${hook("pixel.end")}\n      return;`,
  );
  source = once(
    source,
    "    if (pass !== 1) return;",
    `    if (pass !== 1) { ${hook("pixel.end")} return; }`,
  );
  source = once(
    source,
    "      store(results![2][index], pixel);\n    }\n  };",
    `      store(results![2][index], pixel);\n    }\n    ${hook("pixel.end")}\n  };`,
  );
  source = once(
    source,
    "          if (end - start === 1) {\n            const canvas = raster(all[start], clipped);\n            try {",
    `          if (end - start === 1) {\n            const canvas = raster(all[start], clipped);\n            try {\n              ${hook("leaf.ready", "canvas, tiles, pass, start, tiles === full, clippedOnly")}\n              globalThis.__LEAF_ROLE__?.(pass, start, tiles === full ? 1 : 0, clippedOnly ? 1 : 0);`,
  );
  source = once(
    source,
    "                  recordLeaf(pass, start, p, alpha),\n                );\n            } finally {\n              free(canvas);",
    `                  recordLeaf(pass, start, p, alpha),\n                );\n              ${hook("leaf.readsEnd")}\n            } finally {\n              free(canvas);\n              ${hook("leaf.exit")}`,
  );
  source = once(
    source,
    "          const canvas = raster(all[i], clipped);\n          try {\n            read(canvas, full[0]",
    `          const canvas = raster(all[i], clipped);\n          try {\n            ${hook("leaf.ready", "canvas, full, pass, i, true, clippedOnly")}\n            globalThis.__LEAF_ROLE__?.(pass, i, 1, clippedOnly ? 1 : 0);\n            read(canvas, full[0]`,
  );
  source = once(
    source,
    "              recordLeaf(pass, i, p, alpha),\n            );\n          } finally {\n            free(canvas);",
    `              recordLeaf(pass, i, p, alpha),\n            );\n            ${hook("leaf.readsEnd")}\n          } finally {\n            free(canvas);\n            ${hook("leaf.exit")}`,
  );
  parse(source);
  return source;
}

/** Static preparation only: validates hashes/anchors/AST; launches no browser. */
export function prepareP1FrozenReference({ root }) {
  setup(typeof root === "string" && root.length > 0, "explicit root required");
  const read = (path) => readFileSync(resolve(root, path));
  const gzip = read("tests/browser/fixtures/p11-page-support-frozen-6d6ff3a2.ts.gz");
  setup(hash(gzip) === P1_REFERENCE_PINS.gzip, "compressed source hash drift");
  const source = gunzipSync(gzip).toString("utf8");
  setup(hash(source) === P1_REFERENCE_PINS.source, "frozen source hash drift");
  const original = read("tests/browser/page-support-leaf-grouping-pretests.test.mjs").toString(
    "utf8",
  );
  setup(hash(original) === P1_REFERENCE_PINS.originalHelper, "original P1 helper drift");
  const originalTree = parse(original);
  const run = only(
    originalTree.statements.filter((n) => ts.isFunctionDeclaration(n) && n.name?.text === "run"),
    "run",
  );
  const evaluate = only(
    nodes(
      run,
      (n) =>
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        n.expression.expression.getText(originalTree) === "page" &&
        n.expression.name.text === "evaluate",
    ),
    "page.evaluate",
  );
  setup(ts.isArrowFunction(evaluate.arguments[0]), "evaluate must be the original arrow");
  const originalEvaluator = evaluate.arguments[0].getText(originalTree);
  let evaluator = originalEvaluator;
  evaluator = once(
    evaluator,
    "{ kind, strategy, limits, fault, accounting, numericObservation }",
    "{ kind, strategy, limits, fault, accounting, numericObservation, nativeHooks, readbackOverride, readbackRows }",
  );
  evaluator = once(
    evaluator,
    '"/lib/trace/record-extract/page-support.ts"',
    JSON.stringify(MODULE_URL),
  );
  evaluator = once(
    evaluator,
    "        globalThis.__LEAF_PEAK__ =",
    `        const p1Audit = (${installP1Audit.toString()})({ enabled: numericObservation, events });\n        globalThis.__P1_FROZEN_AUDIT__ = p1Audit.on;\n        globalThis.__LEAF_PEAK__ =`,
  );
  evaluator = once(
    evaluator,
    "        for (const [op, descriptor] of descriptors)\n          Object.defineProperty",
    "        if (nativeHooks) {\n        for (const [op, descriptor] of descriptors)\n          Object.defineProperty",
  );
  evaluator = once(
    evaluator,
    "          return c;\n        };\n        try {",
    "          return c;\n        };\n        }\n        try {",
  );
  evaluator = once(
    evaluator,
    "                  row = canvasRows[id];",
    "                  row = canvasRows[id];\n                p1Audit.bindContext(this, id);",
  );
  evaluator = once(
    evaluator,
    "              return Reflect.apply(descriptor.value, this, args);",
    `              if (active) p1Audit.native("attempt", op, this, args);\n              let value;\n              try { value = Reflect.apply(descriptor.value, this, args); }\n              catch (error) { if (active) p1Audit.native("throw", op, this, args, error); throw error; }\n              if (active) p1Audit.native("return", op, this, args);\n              return value;`,
  );
  evaluator = once(
    evaluator,
    "              consumeVisits(n) {",
    "              consumeVisits(n) {\n                p1Audit.callback('visit', n, this === input.accounting, arguments.length);",
  );
  evaluator = once(
    evaluator,
    "              consumeReadBytes(n) {",
    "              consumeReadBytes(n) {\n                p1Audit.callback('read', n, this === input.accounting, arguments.length);",
  );
  evaluator = once(
    evaluator,
    "          if (!accounting) delete input.accounting;",
    `          if (accounting === "off") delete input.accounting;\n          if (accounting === "visits-only") delete input.accounting.consumeReadBytes;\n          if (readbackOverride) input.readbackRows = readbackRows;`,
  );
  evaluator = once(
    evaluator,
    "          delete globalThis.__LEAF_PEAK__;",
    "          delete globalThis.__P1_FROZEN_AUDIT__;\n          delete globalThis.__LEAF_PEAK__;",
  );
  evaluator = once(
    evaluator,
    "          accounting,\n          poisonCalls,",
    `          accounting: accounting !== "off",\n          accountingMode: accounting,\n          charges: p1Audit.charges,\n          audit: p1Audit.audit,\n          auditStatus: p1Audit.finish(),\n          sceneJSON: JSON.stringify(scenes),\n          readback: { own: Boolean(input && Object.hasOwn(input, "readbackRows")), value: input?.readbackRows ?? null, e: input?.readbackRows !== undefined ? 1 : 0 },\n          poisonCalls,`,
  );
  const originalEvaluatorAst = parse(originalEvaluator);
  for (const name of ["__LEAF_PEAK__", "__LEAF_ROLE__"]) {
    const assignment = only(
      nodes(
        originalEvaluatorAst,
        (n) =>
          ts.isExpressionStatement(n) &&
          ts.isBinaryExpression(n.expression) &&
          ts.isPropertyAccessExpression(n.expression.left) &&
          n.expression.left.expression.getText(originalEvaluatorAst) === "globalThis" &&
          n.expression.left.name.text === name,
      ),
      name,
    );
    const statement = assignment.getText(originalEvaluatorAst);
    const guarded = statement.replace(" => {", " => p1Audit.guard(() => {").replace(/\};$/, "});");
    setup(statement !== guarded, `guarded observer drift: ${name}`);
    evaluator = once(evaluator, statement, guarded);
  }
  const adaptedTree = parse(evaluator);
  const originalEvaluatorTree = parse(originalEvaluator);
  const preservedAst = [];
  for (const name of ["scenes", "shape", "state", "pixels", "expected", "fresh", "nativeRead"]) {
    const declaration = (tree) =>
      only(
        nodes(
          tree,
          (n) => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name,
        ),
        name,
      );
    const before = hash(normalized(declaration(originalEvaluatorTree), originalEvaluatorTree));
    const after = hash(normalized(declaration(adaptedTree), adaptedTree));
    setup(before === after, `preserved AST drift: ${name}`);
    preservedAst.push({ name, sha256: before });
  }
  const variantNode = (tree) =>
    only(
      nodes(
        tree,
        (n) => ts.isIfStatement(n) && n.expression.getText(tree).includes("includes(shape)"),
      ),
      "shape variants",
    );
  const variantHash = hash(normalized(variantNode(originalEvaluatorTree), originalEvaluatorTree));
  setup(
    variantHash === hash(normalized(variantNode(adaptedTree), adaptedTree)),
    "preserved AST drift: shape variants",
  );
  preservedAst.push({ name: "shapeVariants", sha256: variantHash });
  const positiveNode = only(
    originalTree.statements.filter(
      (n) => ts.isFunctionDeclaration(n) && n.name?.text === "positive",
    ),
    "positive",
  );
  let positive = positiveNode.getText(originalTree);
  positive = once(positive, "if (r.accounting) {", 'if (r.accountingMode === "both") {');
  positive = once(
    positive,
    "assert.equal(r.visits, 0);",
    'if (r.accountingMode === "off") assert.equal(r.visits, 0); else assert.ok(r.visits > 0);',
  );
  parse(positive);
  const dependencies = [
    ["native-transform-recipe", P1_REFERENCE_PINS.nativeTransform],
    ["internal-resource-error", P1_REFERENCE_PINS.internalResource],
  ].map(([name, expected]) => {
    const code = read(`lib/trace/record-extract/${name}.ts`).toString("utf8");
    setup(hash(code) === expected, `fixed current dependency drift: ${name}`);
    return { name, code, sha256: expected };
  });
  const instrumented = instrumentReference(source);
  return {
    source,
    instrumented,
    dependencies,
    evaluator: new Script(`(${evaluator})`).runInNewContext(),
    positive: new Script(`(${positive})`).runInNewContext({ assert }),
    metadata: {
      schemaVersion: 1,
      provenance: "frozen page-support plus hash-pinned current dependencies",
      sourceHash: hash(source),
      compressedSourceHash: hash(gzip),
      originalHelperHash: hash(original),
      originalEvaluatorHash: hash(originalEvaluator),
      evaluatorHash: hash(evaluator),
      transformHash: hash(instrumented),
      virtualTypeScriptHashes: {
        plain: hash(
          once(source, '"./native-transform-recipe"', '"\\0p1-fixed-native-transform-recipe.ts"'),
        ),
        instrumented: hash(
          once(
            instrumented,
            '"./native-transform-recipe"',
            '"\\0p1-fixed-native-transform-recipe.ts"',
          ),
        ),
      },
      emittedJavaScriptHashes: {},
      emittedJavaScriptHashStage: "explicit TS removal before Vite import analysis",
      transformHashStage: "source hooks before virtual import rewrite (TypeScript)",
      dependencyHashes: dependencies.map(({ name, sha256 }) => ({ name, sha256 })),
      preservedAst,
      adaptations: [
        "virtual frozen import",
        "source/native observation and audit collection",
        "accounting mode selection",
        "optional readbackRows override",
        "positive read-accounting branch only",
      ],
    },
  };
}

export function assertP1FrozenPositive(result, prepared) {
  setup(result.metadata.nativeHooks, "positive native assertions require external wrappers");
  setup(result.auditStatus.auditError === null, JSON.stringify(result.auditStatus.auditError));
  prepared.positive(result);
  assert.deepEqual(
    result.charges,
    result.events
      .filter((e) => e.kind === "charge")
      .map(({ type, n, thisOk, argc }) => ({ type, n, thisOk, argc })),
  );
  assert.ok(
    result.charges.every((e) => e.thisOk && e.argc === 1 && Number.isSafeInteger(e.n) && e.n >= 0),
  );
  assert.equal(result.auditStatus.visitTotal, result.visits);
  assert.equal(result.auditStatus.readTotal, result.debt);
  if (result.accountingMode === "visits-only")
    assert.ok(result.charges.every((e) => e.type === "visit"));
  if (result.accountingMode === "off") assert.deepEqual(result.charges, []);
}

async function compileVirtualTypeScript(code, id, prepared) {
  // Vite's automatic TS filter excludes null-prefixed virtual modules. Strip
  // types explicitly before import analysis, for reference and dependencies.
  const transformed = await transformWithOxc(code, id.replace(/^\0/, ""), {
    lang: "ts",
    sourcemap: false,
  });
  prepared.metadata.emittedJavaScriptHashes[id.replace(/^\0/, "")] = hash(transformed.code);
  return { code: transformed.code, map: transformed.map ?? null };
}

/** Shared by native start and browser-free Vite transform-response checks. */
export function createP1FrozenReferencePlugin(prepared) {
  return {
    name: "p1-independent-frozen-reference",
    resolveId(id) {
      if (id.startsWith(MODULE_ID)) return id;
      for (const dep of prepared.dependencies) if (id === `\0p1-fixed-${dep.name}.ts`) return id;
    },
    async load(id) {
      if (id.startsWith(MODULE_ID)) {
        const plain = id.includes("leaf-plain");
        const code = plain ? prepared.source : prepared.instrumented;
        return compileVirtualTypeScript(
          once(code, '"./native-transform-recipe"', '"\\0p1-fixed-native-transform-recipe.ts"'),
          id,
          prepared,
        );
      }
      for (const dep of prepared.dependencies)
        if (id === `\0p1-fixed-${dep.name}.ts`) {
          const code =
            dep.name === "native-transform-recipe"
              ? once(
                  dep.code,
                  '"./internal-resource-error"',
                  '"\\0p1-fixed-internal-resource-error.ts"',
                )
              : dep.code;
          return compileVirtualTypeScript(code, id, prepared);
        }
    },
  };
}

/** Browser launch/execution is reserved to the authorized native coordinator. */
export function createP1FrozenHarness({ root }) {
  const prepared = prepareP1FrozenReference({ root });
  let browser, server, cache, origin;
  async function start() {
    setup(!server && !browser, "harness already started");
    cache = await mkdtemp(resolve(tmpdir(), "p1-frozen-reference-"));
    server = await createServer({
      root,
      configFile: false,
      envFile: false,
      cacheDir: cache,
      optimizeDeps: { noDiscovery: true },
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0 },
      plugins: [createP1FrozenReferencePlugin(prepared)],
    });
    await server.listen();
    origin = server.resolvedUrls.local[0];
    browser = await chromium.launch({ headless: true });
    setup(browser.version() === P1_REFERENCE_PINS.browser, "Chromium baseline drift");
  }
  async function close() {
    await browser?.close();
    await server?.close();
    if (cache) await rm(cache, { recursive: true, force: true });
    browser = server = undefined;
  }
  async function run(options = {}) {
    const {
      kind = "sparse",
      accounting = "both",
      sourceHooks = true,
      nativeHooks = true,
      strategy = "bounded-replay",
      limits = {},
    } = options;
    setup(browser && origin, "start before run");
    setup(KINDS.includes(kind), "unsupported public kind");
    setup(["off", "visits-only", "both"].includes(accounting), "unsupported accounting mode");
    setup(
      typeof sourceHooks === "boolean" && typeof nativeHooks === "boolean",
      "boolean hook flags required",
    );
    setup(nativeHooks || !sourceHooks, "source audit requires native identity wrappers");
    setup(["bounded-replay", "adaptive", "reference"].includes(strategy), "unsupported strategy");
    const readbackOverride = Object.hasOwn(options, "readbackRows");
    if (options.readbackRows !== undefined)
      setup(
        Number.isSafeInteger(options.readbackRows) &&
          options.readbackRows >= 1 &&
          options.readbackRows <= 83,
        "readbackRows must fit original 83-row page",
      );
    const page = await browser.newPage();
    let external = 0;
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(origin).origin) {
        external++;
        return route.abort();
      }
      if (url.pathname.startsWith("/work/")) return route.abort();
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>P1 frozen public reference</title>",
        });
      return route.continue();
    });
    try {
      await page.goto(origin);
      const result = await page.evaluate(prepared.evaluator, {
        kind,
        strategy,
        limits,
        fault: "",
        accounting,
        numericObservation: sourceHooks,
        nativeHooks,
        readbackOverride,
        readbackRows: options.readbackRows,
      });
      setup(external === 0, "external request attempted");
      result.metadata = {
        ...prepared.metadata,
        emittedJavaScriptHashes: { ...prepared.metadata.emittedJavaScriptHashes },
        browser: browser.version(),
        kind,
        strategy,
        accounting,
        sourceHooks,
        nativeHooks,
        readbackOverride,
        readback: result.readback,
        sceneHash: hash(result.sceneJSON),
        faultInjection: false,
        budgetTotals: "successful no-fault callbacks; attempted callbacks remain in charges",
      };
      delete result.sceneJSON;
      return result;
    } finally {
      await page.close();
    }
  }
  return {
    start,
    close,
    run,
    prepared,
    positive: (result) => assertP1FrozenPositive(result, prepared),
  };
}
