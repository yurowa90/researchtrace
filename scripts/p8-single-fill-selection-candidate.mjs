// Opt-in local aggregate observation of the first rejection in tile traversal.
// Never imported by the product. Selected/balanced does not prove completion:
// hosts must classify any bridge/reader exception or valid:false as partial.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import ts from "typescript";

const SOURCE_SHA = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const PREFIX = "__p8SingleFillSelection";
const fields = [
  "Candidate",
  "EarlierOverwrite",
  "LaterOverwrite",
  "EarlierSupport",
  "IneligibleSupport",
  "MultipleSupport",
  "NoRear",
  "Selected",
];
const variable = (name) => PREFIX + name;
const valid = variable("Valid"),
  sealed = variable("Sealed"),
  pending = variable("Pending");
const hash = (source) => createHash("sha256").update(source).digest("hex");
const requireValue = (ok) => {
  if (!ok) throw Error("SINGLE_FILL_SELECTION_PREMISE");
};
const all = (node, predicate) => {
  const result = [];
  const walk = (part) => {
    if (predicate(part)) result.push(part);
    ts.forEachChild(part, walk);
  };
  walk(node);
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
const wrap = (label, body) =>
  `/* P8_SINGLE_FILL_SELECTION:BEGIN:${label} */\n${body}\n/* P8_SINGLE_FILL_SELECTION:END:${label} */`;
const badState = `typeof ${valid} !== "boolean" || typeof ${sealed} !== "boolean" || !${valid} || ${sealed}`;
const badNumber = (value, cap = 10000000) =>
  `(typeof ${value} !== "number" || !(${value} >= 0) || ${value} % 1 !== 0 || ${value} > ${cap})`;
function increment(name) {
  const target = variable(name);
  return `if (${badNumber(target)} || ${target} >= 10000000) ${valid} = false;
    if (${valid}) ${target}++;`;
}
function instrument(source) {
  requireValue(hash(source) === SOURCE_SHA);
  for (const name of [
    PREFIX,
    "P8_SINGLE_FILL_SELECTION",
    "readSingleFillSelectionDiagnostic",
    "__p8SingleFillCounter",
    "P8_SINGLE_FILL_COUNTER",
    "readSingleFillCounterDiagnostic",
  ])
    requireValue(!source.includes(name));
  const file = ts.createSourceFile("bridge.ts", source, ts.ScriptTarget.Latest, true);
  requireValue(file.parseDiagnostics.length === 0);
  const text = (node) => compact(node, file);
  const marker = only(
    all(
      file,
      (node) =>
        ts.isIfStatement(node) &&
        ts.isBlock(node.thenStatement) &&
        ts.isPropertyAccessExpression(node.expression) &&
        named(node.expression.expression, "markerGroups") &&
        node.expression.name.text === "size",
    ),
  );
  const call = only(
    all(
      marker,
      (node) =>
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        named(node.expression.expression, "tileCandidates") &&
        node.expression.name.text === "forEach",
    ),
  );
  requireValue(call.arguments.length === 2 && named(call.arguments[0], "pixels"));
  const callback = call.arguments[1];
  requireValue(
    ts.isArrowFunction(callback) &&
      ts.isBlock(callback.body) &&
      callback.parameters.length === 1 &&
      named(callback.parameters[0].name, "id"),
  );
  requireValue(ts.isExpressionStatement(call.parent) && ts.isBlock(call.parent.parent));
  const body = call.parent.parent;
  requireValue(ts.isForOfStatement(body.parent) && named(body.parent.expression, "paints"));
  const candidate = only(
    body.statements.filter(
      (node) =>
        ts.isIfStatement(node) &&
        text(node.expression) === "!eligible[front]" &&
        ts.isContinueStatement(node.thenStatement) &&
        !node.elseStatement,
    ),
  );
  const after = only(
    body.statements.filter(
      (node) =>
        ts.isIfStatement(node) &&
        text(node.expression) === "!isolated||rear<0" &&
        ts.isContinueStatement(node.thenStatement) &&
        !node.elseStatement,
    ),
  );
  const statements = [...body.statements],
    ci = statements.indexOf(candidate),
    fi = statements.indexOf(call.parent);
  requireValue(ci >= 0 && fi === ci + 3 && statements[fi + 1] === after);
  requireValue(
    text(statements[ci + 1]) === "constpixels=support.paints[front].support;" &&
      text(statements[ci + 2]) === "letrear=-1,isolated=true;",
  );
  const overwrite = only(
    all(
      callback,
      (node) =>
        ts.isIfStatement(node) &&
        text(node.expression) ===
          "overlaps(pixels,other.opaqueOverwritePixels)||overlaps(pixels,other.fullyClearedPixels)",
    ),
  );
  const support = only(
    all(
      callback,
      (node) =>
        ts.isIfStatement(node) &&
        text(node.expression) === "other.id<=front||!eligible[other.id]||rear!==-1",
    ),
  );
  for (const gate of [overwrite, support])
    requireValue(
      gate.parent === callback.body &&
        !gate.elseStatement &&
        ts.isBlock(gate.thenStatement) &&
        gate.thenStatement.statements.length === 2 &&
        text(gate.thenStatement.statements[0]) === "isolated=false;" &&
        text(gate.thenStatement.statements[1]) === "return;",
    );
  requireValue(
    callback.body.statements.length === 7 &&
      text(callback.body.statements[0]) === "visitMarker();" &&
      text(callback.body.statements[1]) === "if(!isolated||id===front)return;" &&
      text(callback.body.statements[2]) === "constother=support!.paints[id];" &&
      callback.body.statements[3] === overwrite &&
      text(callback.body.statements[4]) === "if(!overlaps(pixels,other.support))return;" &&
      callback.body.statements[5] === support &&
      text(callback.body.statements[6]) === "rear=other.id;",
  );

  // These inserts observe existing locals after the original predicates have
  // selected a branch. No overlap predicate is called or instrumented twice.
  const idGuard = `${badNumber("id", 9007199254740991)} || ${badNumber("other.id", 9007199254740991)} ||
    ${badNumber("front", 9007199254740991)} || id !== other.id || other.id === front`;
  const rejectGuard = `${badState} || ${pending} !== 0 || ${idGuard}`;
  const markerBlock = `if (${badState} || ${pending} !== 0 || singleFillObservations !== undefined) ${valid} = false;`;
  const candidateBlock = `if (${badState} || ${pending} !== 0) ${valid} = false;
    if (${valid}) { ${increment("Candidate")} }`;
  const overwriteBlock = `if (${rejectGuard}) ${valid} = false;
    if (${valid}) {
      if (other.id < front) ${pending} = 1;
      else if (other.id > front) ${pending} = 2;
      else ${valid} = false;
    }`;
  const supportBlock = `if (${rejectGuard}) ${valid} = false;
    if (${valid}) {
      if (other.id <= front) ${pending} = 3;
      else if (!eligible[other.id]) ${pending} = 4;
      else if (rear !== -1) ${pending} = 5;
      else ${valid} = false;
    }`;
  const commits = fields
    .slice(1, 6)
    .map(
      (name, index) =>
        `${index ? "else " : ""}if (${pending} === ${index + 1}) { ${increment(name)} }`,
    )
    .join("\n");
  // A callback may already have rejected before a later accounted visit throws.
  // Commit only here, after normal forEach completion, and never in callbacks.
  const afterBlock = `if (${badState} || typeof isolated !== "boolean" ||
      typeof rear !== "number" || !(rear >= -1) || rear % 1 !== 0 || rear > 9007199254740991) ${valid} = false;
    if (${valid}) {
      if (!isolated) {
        ${commits}
        else ${valid} = false;
      } else if (${pending} !== 0) ${valid} = false;
      else if (rear < 0) { ${increment("NoRear")} }
      else { ${increment("Selected")} }
      if (${valid}) ${pending} = 0;
    }`;
  const state =
    fields.map((name) => `let ${variable(name)} = 0;`).join("\n") +
    `
let ${pending} = 0;
let ${valid} = true;
let ${sealed} = false;
export function readSingleFillSelectionDiagnostic() {
  if (${badState} || ${pending} !== 0 ||
      ${fields.map((name) => badNumber(variable(name))).join(" ||\n      ")} ||
      ${fields.slice(1).map(variable).join(" + ")} !== ${variable("Candidate")}) ${valid} = false;
  ${sealed} = true;
  return Object.freeze({
    candidate: ${variable("Candidate")}, earlierOverwrite: ${variable("EarlierOverwrite")},
    laterOverwrite: ${variable("LaterOverwrite")}, earlierSupport: ${variable("EarlierSupport")},
    ineligibleSupport: ${variable("IneligibleSupport")}, multipleSupport: ${variable("MultipleSupport")},
    noRear: ${variable("NoRear")}, selected: ${variable("Selected")}, valid: ${valid}
  });
}`;
  const inserts = [
    [marker.thenStatement.statements[0].getStart(file), "marker", markerBlock],
    [statements[ci + 1].getStart(file), "candidate", candidateBlock],
    [overwrite.thenStatement.statements[0].getStart(file), "overwrite", overwriteBlock],
    [support.thenStatement.statements[0].getStart(file), "support", supportBlock],
    [after.getStart(file), "after", afterBlock],
    [source.length, "state", state],
  ].map(([at, label, content]) => ({ at, text: wrap(label, content) }));
  requireValue(new Set(inserts.map((entry) => entry.at)).size === 6);
  let code = source;
  for (const entry of [...inserts].sort((a, b) => b.at - a.at))
    code = code.slice(0, entry.at) + entry.text + code.slice(entry.at);
  let restored = code;
  for (const entry of inserts) {
    requireValue(restored.split(entry.text).length === 2);
    restored = restored.replace(entry.text, "");
  }
  requireValue(restored === source && hash(restored) === SOURCE_SHA);
  requireValue(
    ts.createSourceFile("instrumented.ts", code, ts.ScriptTarget.Latest, true).parseDiagnostics
      .length === 0,
  );
  return code;
}

export async function createSingleFillSelectionCandidate(
  root,
  {
    enabled = false,
    markerDetails = false,
    markerCauseDetails = false,
    markerGlyphDetails = false,
    markerGlyphRelations = false,
  } = {},
) {
  const options = [
    enabled,
    markerDetails,
    markerCauseDetails,
    markerGlyphDetails,
    markerGlyphRelations,
  ];
  requireValue(options.every((value) => typeof value === "boolean"));
  requireValue(!enabled || !options.slice(1).some(Boolean));
  const id = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
  const source = enabled ? await readFile(id, "utf8") : undefined;
  const code = enabled ? instrument(source) : undefined;
  let applied = false;
  return {
    name: "local-single-fill-selection-diagnostic",
    enforce: "pre",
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
