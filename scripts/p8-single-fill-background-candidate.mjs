// Opt-in local candidate. The raw product and its existing pins stay unchanged.
// A selected earlier geometry fill remains provisional until whole-fill effects
// and the existing white/continuity/contribution/final-frame checks all pass.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import ts from "typescript";

const SOURCE_SHA = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const PREFIX = "__p8SingleFillBackground";
const manifest = Object.freeze({
  baseCommit: "0f21966c00a92a4a60585dec6dd1aaf7f784642f",
  bridgeSHA256: SOURCE_SHA,
});
const hash = (source) => createHash("sha256").update(source).digest("hex");
const requireValue = (condition) => {
  if (!condition) throw Error("SINGLE_FILL_BACKGROUND_PREMISE");
};
const all = (root, predicate) => {
  const result = [];
  const walk = (node) => {
    if (predicate(node)) result.push(node);
    ts.forEachChild(node, walk);
  };
  walk(root);
  return result;
};
const only = (values) => {
  requireValue(values.length === 1);
  return values[0];
};
const named = (node, name) => !!node && ts.isIdentifier(node) && node.text === name;
const compact = (node, file) => {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    true,
    ts.LanguageVariant.Standard,
    node.getText(file),
  );
  let text = "";
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan())
    text += scanner.getTokenText();
  return text;
};

// These two private declarations also run independently in the numeric pretests.
// They depend on no candidate/module state and never replace visit exceptions.
function singleFillBackgroundAllowed(paint, ink, id, visit) {
  visit();
  if (
    !Number.isSafeInteger(id) ||
    id < 0 ||
    !paint ||
    !paint.source ||
    !ink ||
    paint.source.paintId !== id ||
    ink.id !== id ||
    paint.source.kind !== "geometry-fill" ||
    paint.method !== "fill" ||
    paint.glyph !== undefined ||
    paint.imageTicket !== undefined ||
    paint.geometry !== undefined ||
    ink.fullyClearedPixels?.length !== 0 ||
    !ink.support?.length ||
    ink.support.length !== ink.clipped?.length ||
    ink.pageBoundaryContact !== false
  )
    return false;
  for (let index = 0; index < ink.support.length; index++) {
    visit();
    if (ink.support[index] !== ink.clipped[index]) return false;
  }
  return true;
}
function singleFillBackgroundDependenciesValid(dependencies, effects, paints, visit) {
  visit();
  if (!dependencies || !effects || !paints) return false;
  for (let index = 0; index < dependencies.length; index++) {
    visit();
    const id = dependencies[index];
    if (!Number.isSafeInteger(id) || id < 0) return false;
    const row = effects[id],
      paint = paints[id];
    if (
      !row ||
      row.paintId !== id ||
      !paint ||
      !paint.source ||
      paint.source.paintId !== id ||
      paint.source.kind !== "geometry-fill" ||
      paint.method !== "fill" ||
      row.changedPixels !== 0 ||
      row.intersectsEarlierTextSupport !== false
    )
      return false;
  }
  return true;
}

const wrap = (label, body) =>
  `/* P8_SINGLE_FILL_BACKGROUND:BEGIN:${label} */\n${body}\n/* P8_SINGLE_FILL_BACKGROUND:END:${label} */`;
function instrument(source) {
  requireValue(hash(source) === SOURCE_SHA);
  for (const name of [
    PREFIX,
    "P8_SINGLE_FILL_BACKGROUND",
    "singleFillBackgroundAllowed",
    "singleFillBackgroundDependenciesValid",
  ])
    requireValue(!source.includes(name));
  const file = ts.createSourceFile("bridge.ts", source, ts.ScriptTarget.Latest, true);
  requireValue(file.parseDiagnostics.length === 0);
  const text = (node) => compact(node, file);
  const bridge = only(
    file.statements.filter(
      (node) => ts.isFunctionDeclaration(node) && named(node.name, "createTwoPassPixelBridge"),
    ),
  );
  const observationType = only(
    all(
      bridge,
      (node) => ts.isTypeAliasDeclaration(node) && named(node.name, "SingleFillObservation"),
    ),
  );
  requireValue(
    ts.isTypeLiteralNode(observationType.type) && observationType.type.members.length > 0,
  );
  const marker = only(
    all(
      bridge,
      (node) =>
        ts.isIfStatement(node) &&
        ts.isBlock(node.thenStatement) &&
        text(node.expression) === "markerGroups.size",
    ),
  );
  const eligible = only(
    all(
      marker,
      (node) =>
        ts.isIfStatement(node) &&
        ts.isBlock(node.thenStatement) &&
        text(node.expression) === "eligibleCount>0",
    ),
  );
  let selectionTry = eligible.parent;
  while (selectionTry && !ts.isTryStatement(selectionTry)) selectionTry = selectionTry.parent;
  requireValue(selectionTry?.finallyBlock && eligible.parent === selectionTry.tryBlock);
  const releaseScratch = only(
    all(
      selectionTry.finallyBlock,
      (node) => ts.isExpressionStatement(node) && text(node) === "release(scratchBytes);",
    ),
  );
  const call = only(
    all(
      eligible,
      (node) => ts.isCallExpression(node) && text(node.expression) === "tileCandidates.forEach",
    ),
  );
  const callback = call.arguments[1];
  requireValue(
    call.arguments.length === 2 &&
      named(call.arguments[0], "pixels") &&
      ts.isArrowFunction(callback) &&
      ts.isBlock(callback.body) &&
      callback.parameters.length === 1 &&
      named(callback.parameters[0].name, "id"),
  );
  const callbackStatements = callback.body.statements;
  requireValue(
    callbackStatements.length === 7 &&
      text(callbackStatements[0]) === "visitMarker();" &&
      text(callbackStatements[1]) === "if(!isolated||id===front)return;" &&
      text(callbackStatements[2]) === "constother=support!.paints[id];",
  );
  const overwrite = callbackStatements[3],
    support = callbackStatements[5];
  requireValue(
    ts.isIfStatement(overwrite) &&
      text(overwrite.expression) ===
        "overlaps(pixels,other.opaqueOverwritePixels)||overlaps(pixels,other.fullyClearedPixels)" &&
      text(callbackStatements[4]) === "if(!overlaps(pixels,other.support))return;" &&
      ts.isIfStatement(support) &&
      text(support.expression) === "other.id<=front||!eligible[other.id]||rear!==-1" &&
      text(callbackStatements[6]) === "rear=other.id;",
  );
  for (const gate of [overwrite, support])
    requireValue(
      ts.isBlock(gate.thenStatement) &&
        gate.thenStatement.statements.length === 2 &&
        text(gate.thenStatement.statements[0]) === "isolated=false;" &&
        text(gate.thenStatement.statements[1]) === "return;",
    );
  requireValue(ts.isExpressionStatement(call.parent) && ts.isBlock(call.parent.parent));
  const frontBody = call.parent.parent;
  requireValue(
    ts.isForOfStatement(frontBody.parent) && named(frontBody.parent.expression, "paints"),
  );
  const candidate = only(
    frontBody.statements.filter(
      (node) => ts.isIfStatement(node) && text(node.expression) === "!eligible[front]",
    ),
  );
  requireValue(ts.isContinueStatement(candidate.thenStatement));
  const frontStatements = [...frontBody.statements],
    candidateIndex = frontStatements.indexOf(candidate),
    forEachIndex = frontStatements.indexOf(call.parent);
  requireValue(
    forEachIndex === candidateIndex + 3 &&
      text(frontStatements[forEachIndex + 1]) === "if(!isolated||rear<0)continue;",
  );
  const observation = only(
    all(
      frontBody,
      (node) =>
        ts.isVariableDeclaration(node) &&
        named(node.name, "observation") &&
        ts.isObjectLiteralExpression(node.initializer),
    ),
  );
  const observationStatement = observation.parent.parent;
  requireValue(
    ts.isVariableStatement(observationStatement) &&
      observationStatement.parent === frontBody &&
      text(frontStatements[frontStatements.indexOf(observationStatement) - 1]) ===
        "reserveSingleFill(256+pixels.length*10);",
  );
  const visitGuard = only(
    all(
      frontBody,
      (node) =>
        ts.isIfStatement(node) &&
        text(node.expression).startsWith("!Number.isSafeInteger(requiredReads)||"),
    ),
  );
  const count = only(
    all(bridge, (node) => ts.isIfStatement(node) && named(node.expression, "count")),
  );
  const issuance = count.parent;
  requireValue(
    ts.isBlock(issuance) &&
      ts.isIfStatement(issuance.parent) &&
      named(issuance.parent.expression, "singleFillObservations"),
  );
  const sparseVerified =
    issuance.parent.parent.statements[
      issuance.parent.parent.statements.indexOf(issuance.parent) - 1
    ];
  requireValue(text(sparseVerified) === "if(!provenance.finalFrameVerified)reject();");
  const countLoop = only(
    issuance.statements.filter(
      (node) => ts.isForOfStatement(node) && named(node.expression, "singleFillObservations"),
    ),
  );
  requireValue(
    ts.isBlock(countLoop.statement) &&
      countLoop.statement.statements.length === 2 &&
      text(countLoop.statement.statements[0]) === "visitMarker();" &&
      text(countLoop.statement.statements[1]) ===
        "if(observation.valid&&observation.contributed)count++;",
  );

  const held = PREFIX + "ScratchHeld",
    cache = PREFIX + "Allowed",
    scratch = PREFIX + "Scratch";
  const dependencyCount = PREFIX + "DependencyCount",
    copy = PREFIX + "Dependencies";
  const additions = [
    [
      bridge.getStart(file),
      "helpers",
      `${singleFillBackgroundAllowed.toString()}\n${singleFillBackgroundDependenciesValid.toString()}\n`,
    ],
    [
      observationType.type.members[0].getStart(file),
      "typeDependencies",
      "dependencies: Int32Array;",
    ],
    [
      marker.thenStatement.statements[0].getStart(file),
      "scratchState",
      `let ${held} = 0;\nlet ${cache}: Uint8Array | undefined;\nlet ${scratch}: Int32Array | undefined;\nlet ${dependencyCount} = 0;`,
    ],
    [
      eligible.thenStatement.statements[0].getStart(file),
      "scratchInit",
      `// Logical headers and exact typed payload; not a JavaScript heap/RSS bound.
      const ${PREFIX}ScratchBytes = 64 + 5 * paints.length;
      reserve(${PREFIX}ScratchBytes);
      ${held} = ${PREFIX}ScratchBytes;
      ${cache} = new Uint8Array(paints.length);
      ${scratch} = new Int32Array(paints.length);`,
    ],
    [
      frontStatements[candidateIndex + 1].getStart(file),
      "candidateReset",
      `${dependencyCount} = 0;`,
    ],
    [
      overwrite.getStart(file),
      "dependencyBranch",
      `// These producer kinds are disjoint under the pinned original pipeline:
      // plan IDs are text-fill; witnesses are text fill/stroke; backdrop/marker
      // members are geometry-stroke. No per-candidate membership/key-array scan.
      if (id === other.id && other.id < front) {
        visitMarker();
        if (${cache}![id] === 0) {
          ${cache}![id] = singleFillBackgroundAllowed(paints[id], other, id, visitMarker) ? 2 : 1;
        }
        if (${cache}![id] === 2) {
          if (overlaps(pixels, other.support)) {
            visitMarker();
            if (${dependencyCount} >= ${scratch}!.length) throw resourceError();
            ${scratch}![${dependencyCount}++] = id;
          }
          return;
        }
      }`,
    ],
    [
      observationStatement.getStart(file),
      "dependencyCopy",
      `// Reserve the owned copy/header envelope before allocation or any copy work.
      reserveSingleFill(64 + 8 * ${dependencyCount});
      const ${copy} = new Int32Array(${dependencyCount});
      for (let ${PREFIX}Index = 0; ${PREFIX}Index < ${dependencyCount}; ${PREFIX}Index++) {
        visitMarker();
        ${copy}[${PREFIX}Index] = ${scratch}![${PREFIX}Index];
      }`,
    ],
    [
      observation.initializer.properties[0].getStart(file),
      "dependencyField",
      `dependencies: ${copy},`,
    ],
    [
      visitGuard.getStart(file),
      "dependencyVisits",
      `// Dependency work only; the original whole-witness estimate remains a lower bound.
      minimumVisits += 1 + ${dependencyCount};`,
    ],
    [
      countLoop.statement.statements[1].getStart(file),
      "issuance",
      `// Reuse the original accounted count-loop visit for every observation.
      if (observation.valid && observation.contributed &&
          !singleFillBackgroundDependenciesValid(observation.dependencies, effects, paints, visitMarker))
        observation.valid = false;`,
    ],
    [
      releaseScratch.getStart(file),
      "scratchRelease",
      `${cache} = undefined;
      ${scratch} = undefined;
      if (${held}) {
        release(${held});
        ${held} = 0;
      }`,
    ],
  ].map(([at, label, body]) => ({ at, text: wrap(label, body) }));
  requireValue(new Set(additions.map((entry) => entry.at)).size === 11);
  let code = source;
  for (const entry of [...additions].sort((a, b) => b.at - a.at))
    code = code.slice(0, entry.at) + entry.text + code.slice(entry.at);
  let restored = code;
  for (const entry of additions) {
    requireValue(restored.split(entry.text).length === 2);
    restored = restored.replace(entry.text, "");
  }
  requireValue(restored === source && hash(restored) === SOURCE_SHA);
  requireValue(
    ts.createSourceFile("candidate.ts", code, ts.ScriptTarget.Latest, true).parseDiagnostics
      .length === 0,
  );
  return code;
}

export async function createSingleFillBackgroundCandidate(root, { enabled = false } = {}) {
  requireValue(typeof enabled === "boolean");
  const id = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
  const source = enabled ? await readFile(id, "utf8") : undefined;
  const code = enabled ? instrument(source) : undefined;
  let applied = false;
  return {
    name: "local-single-fill-background-candidate",
    enforce: "pre",
    manifest,
    configResolved(config) {
      requireValue(!enabled || config?.server?.hmr === false);
    },
    transform(value, resolvedId) {
      if (!enabled || resolvedId !== id) return;
      requireValue(value === source && hash(value) === SOURCE_SHA);
      applied = true;
      return { code, map: null };
    },
    assertApplied() {
      requireValue(!enabled || applied);
    },
  };
}
