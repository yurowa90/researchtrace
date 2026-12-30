// Numeric-only, mask17 relation observation. Never imported by the application.
import { createHash } from "node:crypto";
import ts from "typescript";
import { markerGlyphPlan } from "./p8-marker-glyph-plan.mjs";

export const SPARSE_SHA256 = "7779dc9cca25d76f059940277f79aa915c2753d31390d10cb17aa8cd72be1025";
const requireValue = (condition) => {
  if (!condition) throw new Error("PARSER_DIAGNOSTIC_PREMISE");
};
const integer = (value) =>
  `(typeof ${value}==="number"&&${value}>=0&&${value}<=9007199254740991&&${value}%1===0)`;
const object = (value) => `(typeof ${value}==="object"&&${value}!==null)`;
const textKind = (value) => `(${value}==="text-fill"||${value}==="text-stroke")`;
const kinds = ["text-fill", "text-stroke", "geometry-fill", "geometry-stroke", "image"];
// These helpers construct the string only. The emitted paused-frame expression
// contains no calls, writes, local bindings, arrays or objects.
const shape = (value, index) => {
  const source = `${value}.source`,
    kind = `${source}.kind`;
  return (
    `(${object(value)}&&${object(source)}&&typeof ${kind}==="string"&&` +
    `(${kinds.map((name) => `${kind}===${JSON.stringify(name)}`).join("||")})&&` +
    `typeof ${value}.paintId==="number"&&${value}.paintId===${index}&&` +
    `typeof ${source}.paintId==="number"&&${source}.paintId===${index}&&` +
    `${integer(`${source}.operatorOrder`)}&&` +
    `(${textKind(kind)}?${integer(`${source}.glyphOrdinal`)}:${source}.glyphOrdinal===null))`
  );
};
const next = "assessments[row.paintId+1]",
  previous = "assessments[row.paintId-1]";
const disturber = "assessments[row.disturbedAt]";
const sameGlyph = (value) =>
  `(${value}.source.operatorOrder===row.source.operatorOrder&&${value}.source.glyphOrdinal===row.source.glyphOrdinal)`;
const pair =
  `(row.source.kind==="text-fill"?` +
  `(row.paintId+1<assessments.length&&${next}.source.kind==="text-stroke"&&${sameGlyph(next)}?1:0):` +
  `(row.paintId>0&&${previous}.source.kind==="text-fill"&&${sameGlyph(previous)}?1:0))`;
const dc =
  `(${disturber}.source.kind==="text-fill"?(${sameGlyph(disturber)}?0:2):` +
  `${disturber}.source.kind==="text-stroke"?(${sameGlyph(disturber)}?1:3):` +
  `${disturber}.source.kind==="geometry-fill"?4:${disturber}.source.kind==="geometry-stroke"?5:6)`;
const group = `(typeof glyphGroupFlags==="undefined"?0:1)`;
const composition = `(typeof composedFlags==="undefined"?0:composedFlags[row.paintId]===0?1:2)`;
const valid =
  `${object("row")}&&${object("row.source")}&&` +
  `typeof row.source.kind==="string"&&${textKind("row.source.kind")}&&` +
  `typeof composed==="boolean"&&composed===false&&row.verified===false&&` +
  `row.clipLoss===0&&row.occludedSameColor===0&&row.boundaryContact===false&&` +
  `${object("assessments")}&&${integer("assessments.length")}&&assessments.length>0&&` +
  `${integer("row.paintId")}&&row.paintId<assessments.length&&` +
  `assessments[row.paintId]===row&&${shape("row", "row.paintId")}&&` +
  `${integer("row.disturbedAt")}&&row.disturbedAt>row.paintId&&row.disturbedAt<assessments.length&&` +
  `${shape(disturber, "row.disturbedAt")}&&` +
  `(row.source.kind==="text-fill"?(row.paintId+1>=assessments.length||${shape(next, "row.paintId+1")}):` +
  `(row.paintId===0||${shape(previous, "row.paintId-1")}))&&` +
  `(typeof glyphGroupFlags==="undefined"||(${object("glyphGroupFlags")}&&glyphGroupFlags[row.source.paintId]===0))&&` +
  `(typeof composedFlags==="undefined"||(${object("composedFlags")}&&` +
  `(composedFlags[row.paintId]===0||(row.source.kind==="text-stroke"&&composedFlags[row.paintId]===1))))`;
export const markerGlyphRelationExpression =
  `(${valid})?` +
  `(((((row.source.kind==="text-fill"?0:1)*2+${pair})*7+${dc})*2+` +
  `(row.disturbedAt===row.paintId+1?1:0))*2+${group})*3+${composition}:-1`;

export function decodeMarkerGlyphRelation(code) {
  requireValue(Number.isInteger(code) && code >= 0 && code < 336);
  let remaining = code;
  const c = remaining % 3;
  remaining = Math.floor(remaining / 3);
  const g = remaining % 2;
  remaining = Math.floor(remaining / 2);
  const adj = remaining % 2;
  remaining = Math.floor(remaining / 2);
  const dc = remaining % 7;
  remaining = Math.floor(remaining / 7);
  const pair = remaining % 2;
  const own = Math.floor(remaining / 2);
  return { own, pair, dc, adj, g, c };
}

const all = (root, predicate) => {
  const found = [];
  const visit = (node) => {
    if (predicate(node)) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
};
const only = (rows) => {
  requireValue(rows.length === 1);
  return rows[0];
};
const parse = (code) => {
  requireValue(typeof code === "string");
  const file = ts.createSourceFile(
    "public.ts",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  requireValue(file.parseDiagnostics.length === 0);
  return file;
};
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
const ancestors = (node) => {
  const chain = [];
  for (let parent = node.parent; parent; parent = parent.parent) chain.push(parent);
  return chain;
};
const binding = (node) =>
  (ts.isVariableDeclaration(node) ||
    ts.isParameter(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isClassDeclaration(node) ||
    ts.isClassExpression(node) ||
    ts.isBindingElement(node) ||
    ts.isImportSpecifier(node) ||
    ts.isImportClause(node) ||
    ts.isNamespaceImport(node)) &&
  node.name &&
  ts.isIdentifier(node.name);
const assignment = (node) =>
  ts.isBinaryExpression(node) &&
  node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
  node.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
const assignedNames = (node) => {
  if (ts.isIdentifier(node)) return [node.text];
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isSpreadElement(node) ||
    ts.isSpreadAssignment(node)
  )
    return assignedNames(node.expression);
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(assignedNames);
  if (ts.isObjectLiteralExpression(node))
    return node.properties.flatMap((part) =>
      ts.isShorthandPropertyAssignment(part)
        ? assignedNames(part.name)
        : ts.isPropertyAssignment(part)
          ? assignedNames(part.initializer)
          : ts.isSpreadAssignment(part)
            ? assignedNames(part.expression)
            : [],
    );
  return [];
};

function sourceKinds(file) {
  const types = all(file, (node) => ts.isTypeAliasDeclaration(node) && node.name.text === "Source");
  requireValue(types.length <= 1);
  if (types.length) {
    const type = types[0].type;
    requireValue(ts.isTypeLiteralNode(type));
    const members = type.members;
    requireValue(
      members.length === 5 &&
        members.every((node) => ts.isPropertySignature(node) && !node.questionToken),
    );
    const named = (name) => only(members.filter((node) => compact(node.name, file) === name));
    for (const name of ["paintId", "operatorOrder", "callOrdinal"])
      requireValue(named(name).type.kind === ts.SyntaxKind.NumberKeyword);
    const ordinal = named("glyphOrdinal").type;
    requireValue(
      ts.isUnionTypeNode(ordinal) &&
        ordinal.types.length === 2 &&
        ordinal.types.some((node) => node.kind === ts.SyntaxKind.NumberKeyword) &&
        ordinal.types.some(
          (node) => ts.isLiteralTypeNode(node) && node.literal.kind === ts.SyntaxKind.NullKeyword,
        ),
    );
    const kind = named("kind").type;
    requireValue(
      ts.isUnionTypeNode(kind) &&
        kind.types.length === kinds.length &&
        kinds.every(
          (name) =>
            kind.types.filter(
              (node) =>
                ts.isLiteralTypeNode(node) &&
                ts.isStringLiteral(node.literal) &&
                node.literal.text === name,
            ).length === 1,
        ),
    );
  }
  // These runtime source constructors also remain in served JS after types erase.
  const objects = all(file, ts.isObjectLiteralExpression);
  const properties = (object) => object.properties.filter(ts.isPropertyAssignment);
  const property = (object, name) =>
    properties(object).find((node) => compact(node.name, file) === name);
  const glyph = only(
    objects.filter(
      (object) =>
        property(object, "kind") &&
        compact(property(object, "kind").initializer, file) ===
          'event.kind==="fill"?"text-fill":"text-stroke"',
    ),
  );
  requireValue(compact(property(glyph, "glyphOrdinal").initializer, file) === "event.glyphOrdinal");
  const nontext = only(
    objects.filter(
      (object) =>
        property(object, "kind") &&
        compact(property(object, "kind").initializer, file) === "event.source.kind" &&
        property(object, "glyphOrdinal"),
    ),
  );
  requireValue(property(nontext, "glyphOrdinal").initializer.kind === ts.SyntaxKind.NullKeyword);
}

function sparseProducer(source) {
  requireValue(
    typeof source === "string" &&
      createHash("sha256").update(source).digest("hex") === SPARSE_SHA256,
  );
  const file = parse(source);
  const writes = all(
    file,
    (node) =>
      assignment(node) &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === "disturbedAt",
  );
  const write = only(writes),
    block = write.parent.parent;
  requireValue(
    write.operatorToken.kind === ts.SyntaxKind.QuestionQuestionEqualsToken &&
      compact(write.left, file) === "assessments[prior].disturbedAt" &&
      compact(write.right, file) === "row.paintId",
  );
  requireValue(
    ts.isExpressionStatement(write.parent) &&
      ts.isBlock(block) &&
      block.statements.length === 2 &&
      block.statements[0] === write.parent &&
      compact(block.statements[1], file) === "assessments[prior].verified=false;",
  );
  const guard = block.parent;
  requireValue(
    ts.isIfStatement(guard) &&
      guard.thenStatement === block &&
      !guard.elseStatement &&
      compact(guard.expression, file) ===
        "(different||isOverwrite)&&text(assessments[prior].source.kind)",
  );
  const text = only(all(file, (node) => binding(node) && node.name.text === "text"));
  requireValue(
    ts.isFunctionDeclaration(text) &&
      text.parameters.length === 1 &&
      compact(text.parameters[0].name, file) === "kind" &&
      text.body.statements.length === 1 &&
      compact(text.body.statements[0], file) === 'returnkind==="text-fill"||kind==="text-stroke";',
  );
}

export function markerGlyphRelationPlan(bridgeCode, sparseSource) {
  sparseProducer(sparseSource);
  const plan = markerGlyphPlan(bridgeCode),
    file = parse(bridgeCode),
    nodes = all(file, () => true);
  sourceKinds(file);
  const call = only(
    nodes.filter(
      (node) =>
        ts.isCallExpression(node) &&
        node.getStart(file) === plan.call.start &&
        node.end === plan.call.end,
    ),
  );
  const chain = ancestors(call);
  for (const name of ["composedFlags", "glyphGroupFlags"]) {
    const declaration = only(nodes.filter((node) => binding(node) && node.name.text === name));
    requireValue(
      ts.isVariableDeclaration(declaration) &&
        !declaration.initializer &&
        ts.isVariableDeclarationList(declaration.parent) &&
        (declaration.parent.flags & ts.NodeFlags.Let) !== 0 &&
        (declaration.parent.flags & ts.NodeFlags.Const) === 0 &&
        declaration.getStart(file) < call.getStart(file),
    );
    const scope = ancestors(declaration).find(
      (node) => ts.isBlock(node) || ts.isFunctionLike(node) || ts.isSourceFile(node),
    );
    requireValue(chain.includes(scope));
    let allocations = 0;
    for (const node of nodes) {
      if (assignment(node) && assignedNames(node.left).includes(name)) {
        requireValue(
          ts.isIdentifier(node.left) &&
            node.left.text === name &&
            node.operatorToken.kind === ts.SyntaxKind.EqualsToken,
        );
        if (ts.isIdentifier(node.right) && node.right.text === "undefined") continue;
        requireValue(
          ts.isNewExpression(node.right) &&
            compact(node.right, file) === "newUint8Array(paints.length)",
        );
        allocations++;
      }
      if (
        (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
        (node.operator === ts.SyntaxKind.PlusPlusToken ||
          node.operator === ts.SyntaxKind.MinusMinusToken)
      )
        requireValue(!assignedNames(node.operand).includes(name));
      if (
        (ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
        !ts.isVariableDeclarationList(node.initializer)
      )
        requireValue(!assignedNames(node.initializer).includes(name));
    }
    requireValue(allocations === 1);
  }
  return plan;
}
