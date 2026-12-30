// Opt-in, local-only aggregate diagnostic. Never imported by the product build.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import ts from "typescript";

const SOURCE_SHA = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const PREFIX = "__p8SingleFillCounter";
const hash = (source) => createHash("sha256").update(source).digest("hex");
const requireValue = (ok) => {
  if (!ok) throw Error("SINGLE_FILL_COUNTER_PREMISE");
};
const all = (node, match) => {
  const result = [];
  const visit = (part) => {
    if (match(part)) result.push(part);
    ts.forEachChild(part, visit);
  };
  visit(node);
  return result;
};
const only = (rows) => {
  requireValue(rows.length === 1);
  return rows[0];
};
const named = (node, name) => !!node && ts.isIdentifier(node) && node.text === name;
const variable = (name) => PREFIX + name;
const valid = variable("Valid"),
  sealed = variable("Sealed");
const wrap = (label, body) =>
  `/* P8_SINGLE_FILL_COUNTER:BEGIN:${label} */\n${body}\n/* P8_SINGLE_FILL_COUNTER:END:${label} */`;
function increment(name, value, extra = "false") {
  const target = variable(name);
  // No callback, re-evaluation of a product predicate, allocation or loop.
  // Values are existing locals (or the length of the internal native array).
  return `if (typeof ${valid} !== "boolean" || typeof ${sealed} !== "boolean" ||
      !${valid} || ${sealed} || ${extra} ||
      typeof (${value}) !== "number" || ! ((${value}) >= 0) ||
      (${value}) % 1 !== 0 || (${value}) > 10000000 - ${target}) ${valid} = false;
    if (${valid}) ${target} += (${value});`;
}
function instrument(source) {
  requireValue(hash(source) === SOURCE_SHA);
  for (const name of [PREFIX, "P8_SINGLE_FILL_COUNTER", "readSingleFillCounterDiagnostic"])
    requireValue(!source.includes(name));
  const file = ts.createSourceFile("bridge.ts", source, ts.ScriptTarget.Latest, true);
  requireValue(file.parseDiagnostics.length === 0);
  const marker = only(
    all(
      file,
      (n) =>
        ts.isIfStatement(n) &&
        ts.isBlock(n.thenStatement) &&
        ts.isPropertyAccessExpression(n.expression) &&
        named(n.expression.expression, "markerGroups") &&
        n.expression.name.text === "size",
    ),
  );
  const eligible = only(
    all(
      marker,
      (n) =>
        ts.isIfStatement(n) &&
        ts.isBinaryExpression(n.expression) &&
        named(n.expression.left, "eligibleCount"),
    ),
  );
  let selectionTry = eligible.parent;
  while (selectionTry && !ts.isTryStatement(selectionTry)) selectionTry = selectionTry.parent;
  requireValue(selectionTry?.finallyBlock && eligible.parent === selectionTry.tryBlock);
  const contribution = only(all(file, (n) => ts.isIfStatement(n) && named(n.expression, "count")));
  const countLoop = only(
    contribution.parent.statements.filter(
      (n) => ts.isForOfStatement(n) && named(n.expression, "singleFillObservations"),
    ),
  );
  requireValue(countLoop.end < contribution.getStart(file));
  const state =
    ["MarkerPages", "Eligible", "Selected", "Contributed"]
      .map((n) => `let ${variable(n)} = 0;`)
      .join("\n") +
    `
let ${valid} = true;
let ${sealed} = false;
export function readSingleFillCounterDiagnostic() {
  if (typeof ${valid} !== "boolean" || typeof ${sealed} !== "boolean" || ${sealed}) ${valid} = false;
  ${sealed} = true;
  return Object.freeze({
    markerPages: ${variable("MarkerPages")}, eligible: ${variable("Eligible")},
    selected: ${variable("Selected")}, contributed: ${variable("Contributed")}, valid: ${valid}
  });
}`;
  const inserts = [
    [
      marker.thenStatement.statements[0].getStart(file),
      "marker",
      increment("MarkerPages", "1", "singleFillObservations !== undefined"),
    ],
    [eligible.getStart(file), "eligible", increment("Eligible", "eligibleCount")],
    [
      selectionTry.tryBlock.end - 1,
      "selected",
      increment("Selected", "singleFillObservations?.length ?? 0"),
    ],
    [contribution.getStart(file), "contributed", increment("Contributed", "count")],
    [source.length, "state", state],
  ].map(([at, label, body]) => ({ at, label, text: wrap(label, body) }));
  requireValue(new Set(inserts.map((i) => i.at)).size === 5);
  let code = source;
  for (const insertion of [...inserts].sort((a, b) => b.at - a.at))
    code = code.slice(0, insertion.at) + insertion.text + code.slice(insertion.at);
  let restored = code;
  for (const insertion of inserts) {
    requireValue(restored.split(insertion.text).length === 2);
    restored = restored.replace(insertion.text, "");
  }
  requireValue(restored === source && hash(restored) === SOURCE_SHA);
  requireValue(
    ts.createSourceFile("instrumented.ts", code, ts.ScriptTarget.Latest, true).parseDiagnostics
      .length === 0,
  );
  return code;
}

export async function createSingleFillCounterCandidate(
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
  requireValue(options.every((v) => typeof v === "boolean"));
  requireValue(!enabled || !options.slice(1).some(Boolean));
  const id = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
  const source = enabled ? await readFile(id, "utf8") : undefined;
  const code = enabled ? instrument(source) : undefined;
  let applied = false;
  return {
    name: "local-single-fill-counter-diagnostic",
    enforce: "pre",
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
