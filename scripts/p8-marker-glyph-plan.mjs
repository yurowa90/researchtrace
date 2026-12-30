// Call-free observation of the pinned reason13 guard. Not imported by products.
import ts from "typescript";
import { markerReplyPlan } from "./p8-marker-cause-plan.mjs";

const integer = (value) =>
  `(typeof ${value}==="number"&&${value}>=0&&${value}<=9007199254740991&&${value}%1===0)`;
export const markerGlyphExpression =
  `(typeof row==="object"&&row!==null&&typeof row.source==="object"&&row.source!==null&&` +
  `typeof row.source.kind==="string"&&(row.source.kind==="text-fill"||row.source.kind==="text-stroke")&&` +
  `typeof composed==="boolean"&&typeof row.verified==="boolean"&&` +
  `typeof row.boundaryContact==="boolean"&&${integer("row.clipLoss")}&&` +
  `${integer("row.occludedSameColor")}&&(row.disturbedAt===null||${integer("row.disturbedAt")}))?` +
  `((!row.verified&&!composed)?1:0)+(row.clipLoss>0?2:0)+` +
  `(row.occludedSameColor>0?4:0)+(row.boundaryContact?8:0)+` +
  `((row.disturbedAt!==null&&!composed)?16:0):-1`;

const requireValue = (condition) => {
  if (!condition) throw new Error("PARSER_DIAGNOSTIC_PREMISE");
};
const all = (root, predicate) => {
  const found = [];
  const walk = (node) => {
    if (predicate(node)) found.push(node);
    ts.forEachChild(node, walk);
  };
  walk(root);
  return found;
};
const only = (rows) => {
  requireValue(rows.length === 1);
  return rows[0];
};
// Skip lexical trivia only; whitespace inside string literals is semantic.
const compact = (node, file) => {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    true,
    ts.LanguageVariant.Standard,
    node.getText(file),
  );
  let result = "";
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan())
    result += scanner.getTokenText();
  return result;
};
// Ignore only redundant AST parentheses; preserve operator grouping and literal text.
const sameExpression = (node, expected, file) => {
  const expectedFile = ts.createSourceFile(
    "expected.ts",
    `const value = ${expected};`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  requireValue(expectedFile.parseDiagnostics.length === 0);
  const reference = expectedFile.statements[0].declarationList.declarations[0].initializer;
  const tree = (part, source) => {
    if (ts.isParenthesizedExpression(part)) return tree(part.expression, source);
    const children = part.getChildren(source);
    return children.length
      ? [part.kind, ...children.map((child) => tree(child, source))]
      : [part.kind, part.getText(source)];
  };
  return JSON.stringify(tree(node, file)) === JSON.stringify(tree(reference, expectedFile));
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
    ts.isNamespaceImport(node) ||
    ts.isCatchClause(node)) &&
  node.name &&
  ts.isIdentifier(node.name);
const ancestors = (node) => {
  const result = [];
  for (let parent = node.parent; parent; parent = parent.parent) result.push(parent);
  return result;
};
const scope = (node) =>
  ancestors(node).find(
    (parent) => ts.isBlock(parent) || ts.isFunctionLike(parent) || ts.isSourceFile(parent),
  );
const isConst = (node) =>
  ts.isVariableDeclaration(node) &&
  ts.isVariableDeclarationList(node.parent) &&
  (node.parent.flags & ts.NodeFlags.Const) !== 0;

export function markerGlyphPlan(code) {
  requireValue(typeof code === "string");
  const file = ts.createSourceFile(
    "public.ts",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  requireValue(file.parseDiagnostics.length === 0);
  const nodes = all(file, () => true);
  const calls = nodes.filter(
    (node) =>
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "reply" &&
      node.arguments.length === 2 &&
      ts.isStringLiteral(node.arguments[1]) &&
      node.arguments[1].text === "glyph-contribution-not-verified",
  );
  const call = only(calls);
  requireValue(compact(call, file) === 'reply("refuse","glyph-contribution-not-verified")');
  const statement = call.parent,
    guard = statement.parent,
    body = guard.parent,
    loop = body.parent;
  requireValue(
    ts.isReturnStatement(statement) &&
      statement.expression === call &&
      ts.isIfStatement(guard) &&
      guard.thenStatement === statement &&
      !guard.elseStatement &&
      ts.isBlock(body) &&
      ts.isForOfStatement(loop) &&
      loop.statement === body &&
      !loop.awaitModifier,
  );
  requireValue(body.statements.length === 4 && body.statements[3] === guard);
  const [visit, kind, composedStatement] = body.statements;
  requireValue(compact(visit, file) === "visitMarker();");
  requireValue(
    compact(kind, file) ===
      'if(row.source.kind!=="text-fill"&&row.source.kind!=="text-stroke")continue;',
  );
  requireValue(
    sameExpression(
      guard.expression,
      "(!row.verified&&!composed)||row.clipLoss||row.occludedSameColor||row.boundaryContact||(row.disturbedAt!==null&&!composed)",
      file,
    ),
  );
  requireValue(
    ts.isVariableStatement(composedStatement) &&
      composedStatement.declarationList.declarations.length === 1,
  );
  const composed = composedStatement.declarationList.declarations[0];
  requireValue(
    isConst(composed) &&
      compact(composed.name, file) === "composed" &&
      sameExpression(
        composed.initializer,
        '(row.source.kind==="text-fill"&&composedFlags?.[row.paintId]===1)||(row.source.kind==="text-fill"&&row.disturbedAt!==null&&singleFillProofs?.has(row.paintId)===true&&singleFillProofs.get(row.paintId)===row.disturbedAt)||((!row.verified||row.disturbedAt!==null)&&glyphGroupFlags?.[row.source.paintId]===1)',
        file,
      ),
  );
  requireValue(
    ts.isVariableDeclarationList(loop.initializer) && loop.initializer.declarations.length === 1,
  );
  const row = loop.initializer.declarations[0];
  requireValue(
    isConst(row) &&
      compact(row.name, file) === "row" &&
      !row.initializer &&
      compact(loop.expression, file) === "assessments",
  );

  const declarations = nodes.filter(binding);
  const producers = new Map();
  for (const name of ["assessments", "copyOwned", "owned", "visitMarker"])
    producers.set(name, only(declarations.filter((node) => node.name.text === name)));
  const assessments = producers.get("assessments"),
    copyOwned = producers.get("copyOwned");
  requireValue(
    isConst(assessments) &&
      compact(assessments.initializer, file) === "copyOwned(provenance.paints)",
  );
  requireValue(
    isConst(copyOwned) &&
      ts.isArrowFunction(copyOwned.initializer) &&
      copyOwned.initializer.parameters.length === 1 &&
      compact(copyOwned.initializer.parameters[0].name, file) === "value" &&
      compact(copyOwned.initializer.body, file) === "owned(value,resourceError)",
  );
  requireValue(
    ts.isFunctionDeclaration(producers.get("owned")) &&
      isConst(producers.get("visitMarker")) &&
      ts.isArrowFunction(producers.get("visitMarker").initializer),
  );
  const chain = ancestors(call);
  for (const declaration of [...producers.values()]) {
    requireValue(chain.includes(scope(declaration)));
    requireValue(declaration.getStart(file) < call.getStart(file));
  }
  for (const name of ["row", "composed"])
    requireValue(
      declarations.filter(
        (node) =>
          node.name.text === name &&
          node !== row &&
          node !== composed &&
          chain.includes(scope(node)),
      ).length === 0,
    );
  const protectedNames = new Set([
    "assessments",
    "copyOwned",
    "owned",
    "visitMarker",
    "row",
    "composed",
  ]);
  const assigned = (node) => {
    if (ts.isIdentifier(node)) return protectedNames.has(node.text);
    if (ts.isArrayLiteralExpression(node)) return node.elements.some(assigned);
    if (ts.isSpreadElement(node)) return assigned(node.expression);
    if (ts.isObjectLiteralExpression(node))
      return node.properties.some((property) =>
        ts.isShorthandPropertyAssignment(property)
          ? assigned(property.name)
          : ts.isPropertyAssignment(property)
            ? assigned(property.initializer)
            : ts.isSpreadAssignment(property) && assigned(property.expression),
      );
    if (ts.isParenthesizedExpression(node)) return assigned(node.expression);
    return false;
  };
  for (const node of nodes) {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    )
      requireValue(!assigned(node.left));
    if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken)
    )
      requireValue(!assigned(node.operand));
    if (
      (ts.isForInStatement(node) || ts.isForOfStatement(node)) &&
      !ts.isVariableDeclarationList(node.initializer)
    )
      requireValue(!assigned(node.initializer));
  }
  const planned = only(
    markerReplyPlan(code).calls.filter(
      (entry) => entry.reasonIndices.length === 1 && entry.reasonIndices[0] === 13,
    ),
  );
  const span = { start: call.getStart(file), end: call.end };
  requireValue(planned.start === span.start && planned.end === span.end);
  return {
    call: span,
    location: (offset) => file.getLineAndCharacterOfPosition(offset),
    offset(point) {
      const starts = file.getLineStarts();
      requireValue(
        Number.isSafeInteger(point.lineNumber) &&
          point.lineNumber >= 0 &&
          point.lineNumber < starts.length &&
          Number.isSafeInteger(point.columnNumber) &&
          point.columnNumber >= 0 &&
          point.columnNumber <=
            (starts[point.lineNumber + 1] ?? code.length) - starts[point.lineNumber],
      );
      return starts[point.lineNumber] + point.columnNumber;
    },
  };
}
