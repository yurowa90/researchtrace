// Public source plans and call-free expressions for the opt-in CDP diagnostic.
import ts from "typescript";

export const PDF_STRUCTURE_SHA256 =
  "1d2f8c6f017e9098406f15b80f8a1fd1518ee36d94b335c70d34661254a250ad";
export const MARKER_CAUSE_REASONS = Object.freeze([
  "unsupported-source-diagonal",
  "native-group-not-verified",
  "actual-marker-clip",
  "actual-marker-body-not-present",
  "source-boundary-not-closed",
  "member-clipped-or-page-boundary",
  "native-member-color-mismatch",
  "native-final-reference-missing",
  "source-corners-do-not-match-tiles",
  "tiles-not-exact-rectangle-union",
  "tile-source-boundary-not-closed",
  "global-glyph-support-contact",
  "source-text-in-target-tiles",
  "glyph-contribution-not-verified",
  "native-marker-outside-fixed-observation",
]);
const PAGE = Object.freeze([0, 0, 1, 1]);
const finiteBox = PAGE.map(
  (_, i) => `(typeof text.bbox[${i}]==="number"&&text.bbox[${i}]>-1/0&&text.bbox[${i}]<1/0)`,
).join("&&");
const pageBox = PAGE.map((value, i) => `text.bbox[${i}]===${value}`).join("&&");
export const markerTextExpression =
  `(typeof sourceText==="boolean"&&sourceText===true&&typeof text==="object"&&text!==null&&` +
  `typeof text.visible==="boolean"&&typeof text.bbox==="object"&&text.bbox!==null&&text.bbox.length===4&&${finiteBox})` +
  `?(text.visible?2:0)+((${pageBox})?1:0):-1`;
export const markerReplyExpression =
  `(typeof status==="string"&&typeof reason==="string")?(` +
  MARKER_CAUSE_REASONS.map(
    (reason, i) =>
      `(status===${JSON.stringify(i === 7 ? "unknown" : "refuse")}&&reason===${JSON.stringify(reason)})?${i}:`,
  ).join("") +
  "-1):-1";

const requireValue = (condition) => {
  if (!condition) throw new Error("PARSER_DIAGNOSTIC_PREMISE");
};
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
const compact = (node, file) => node.getText(file).replace(/\s+/gu, "").replaceAll("!.", ".");
const span = (node, file) => ({ start: node.getStart(file), end: node.end });
function positions(file, code) {
  return {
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
const declared = (file, name) =>
  only(
    all(
      file,
      (node) =>
        ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name,
    ),
  );
const isLoop = (node) =>
  ts.isForOfStatement(node) ||
  ts.isForInStatement(node) ||
  ts.isForStatement(node) ||
  ts.isWhileStatement(node) ||
  ts.isDoStatement(node);
function loopOwner(node, body) {
  let parent = node.parent;
  while (parent && parent !== body && !isLoop(parent)) {
    requireValue(!ts.isFunctionLike(parent));
    parent = parent.parent;
  }
  return parent === body ? null : parent;
}

export function markerPagePlan(pdfStructureSource, observedSource) {
  const file = parse(pdfStructureSource),
    declaration = declared(file, "PAGE");
  requireValue(
    ts.isVariableDeclarationList(declaration.parent) &&
      (declaration.parent.flags & ts.NodeFlags.Const) !== 0,
  );
  let initializer = declaration.initializer;
  if (initializer && ts.isAsExpression(initializer)) initializer = initializer.expression;
  requireValue(
    initializer &&
      ts.isArrayLiteralExpression(initializer) &&
      initializer.elements.length === 4 &&
      initializer.elements.every(ts.isNumericLiteral),
  );
  const page = initializer.elements.map((value) => Number(value.text));
  requireValue(page.every((value, i) => Number.isFinite(value) && value === PAGE[i]));
  const push = only(
    all(
      file,
      (node) =>
        ts.isCallExpression(node) && compact(node.expression, file) === "result.textPaints.push",
    ),
  );
  requireValue(push.arguments.length === 1 && ts.isObjectLiteralExpression(push.arguments[0]));
  const properties = push.arguments[0].properties;
  requireValue(
    properties.length === 3 &&
      properties.every(
        (property) =>
          ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property),
      ),
  );
  const propertyValue = (name) => {
    const property = only(
      properties.filter((item) => item.name && compact(item.name, file) === name),
    );
    return ts.isPropertyAssignment(property)
      ? compact(property.initializer, file)
      : property.name.text;
  };
  requireValue(
    propertyValue("bbox") === "bbox??[...PAGE]" &&
      propertyValue("order") === "order" &&
      propertyValue("visible") === "visible",
  );
  const producerWrites = all(
    file,
    (node) =>
      ts.isBinaryExpression(node) &&
      compact(node.left, file).startsWith("result.textPaints") &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment,
  );
  requireValue(
    producerWrites.length === 1 &&
      compact(producerWrites[0].left, file) === "result.textPaints" &&
      producerWrites[0].operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      compact(producerWrites[0].right, file) === "[]",
  );

  const observed = parse(observedSource);
  const imported = all(
    observed,
    (node) =>
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === "./pdf-structure",
  );
  requireValue(
    imported.length === 1 &&
      imported[0].importClause?.namedBindings &&
      ts.isNamedImports(imported[0].importClause.namedBindings) &&
      imported[0].importClause.namedBindings.elements.some(
        (item) => item.name.text === "collectPageStructure" && !item.propertyName,
      ),
  );
  const assignments = all(
    observed,
    (node) =>
      ts.isBinaryExpression(node) &&
      ts.isIdentifier(node.left) &&
      node.left.text === "structure" &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment,
  );
  requireValue(
    assignments.length === 2 &&
      assignments.every(
        (node) =>
          node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isCallExpression(node.right) &&
          compact(node.right.expression, observed) === "collectPageStructure",
      ),
  );
  requireValue(
    all(
      observed,
      (node) =>
        ts.isBinaryExpression(node) &&
        compact(node.left, observed).startsWith("structure.textPaints") &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment,
    ).length === 0,
  );
  const method = only(
    all(
      observed,
      (node) => ts.isMethodDeclaration(node) && compact(node.name, observed) === "getTextPaints",
    ),
  );
  requireValue(method.body?.statements.length === 6);
  const returns = all(method.body, ts.isReturnStatement);
  requireValue(
    returns.length === 1 &&
      returns[0] === method.body.statements.at(-1) &&
      returns[0].expression &&
      compact(returns[0].expression, observed) === "structure.textPaints",
  );
  requireValue(
    assignments.filter(
      (node) =>
        node.getStart(observed) >= method.body.getStart(observed) && node.end <= method.body.end,
    ).length === 1,
  );
  return { page };
}

export function markerTextBreakPlan(code) {
  const file = parse(code),
    declaration = declared(file, "prepareMarkers");
  requireValue(
    declaration.initializer &&
      ts.isArrowFunction(declaration.initializer) &&
      ts.isBlock(declaration.initializer.body),
  );
  const body = declaration.initializer.body;
  const breaks = all(body, ts.isBreakStatement);
  requireValue(breaks.length === 2 && breaks.every((node) => !node.label));
  const textBreak = only(
    breaks.filter(
      (node) => compact(loopOwner(node, body).expression, file) === "structure.textPaints??[]",
    ),
  );
  const cellBreak = only(
    breaks.filter((node) => compact(loopOwner(node, body).expression, file) === "sourceCells"),
  );
  requireValue(cellBreak !== textBreak && ts.isBlock(textBreak.parent));
  const block = textBreak.parent,
    condition = block.parent;
  requireValue(
    ts.isIfStatement(condition) &&
      condition.thenStatement === block &&
      !condition.elseStatement &&
      block.statements.length === 2 &&
      compact(block.statements[0], file) === "sourceText=true;" &&
      block.statements[1] === textBreak,
  );
  const predicate = condition.expression;
  requireValue(
    ts.isCallExpression(predicate) &&
      compact(predicate.expression, file) === "tiles.some" &&
      predicate.arguments.length === 1,
  );
  const arrow = predicate.arguments[0];
  requireValue(
    ts.isArrowFunction(arrow) &&
      arrow.parameters.length === 1 &&
      compact(arrow.parameters[0].name, file) === "tile" &&
      ts.isCallExpression(arrow.body) &&
      compact(arrow.body.expression, file) === "overlaps" &&
      arrow.body.arguments.length === 2 &&
      compact(arrow.body.arguments[0], file) === "tile" &&
      compact(arrow.body.arguments[1], file) === "text.bbox",
  );
  const inspect = only(
    all(
      body,
      (node) =>
        ts.isCallExpression(node) &&
        compact(node.expression, file) === "output.pixels.inspectMarker",
    ),
  );
  requireValue(
    inspect.arguments.length === 2 &&
      compact(inspect.arguments[0], file) === "row.paintId" &&
      compact(inspect.arguments[1], file) === "tiles",
  );
  const gates = all(body, ts.isContinueStatement).filter(
    (node) => compact(loopOwner(node, body).expression, file) !== "finalHazards",
  );
  requireValue(gates.length === 13 && gates.every((node) => !node.label));
  const sourceContinue = only(
    gates.filter(
      (node) =>
        ts.isIfStatement(node.parent) && compact(node.parent.expression, file) === "sourceText",
    ),
  );
  const statusContinue = only(
    gates.filter(
      (node) =>
        ts.isIfStatement(node.parent) &&
        compact(node.parent.expression, file) ===
          'inspection.status!=="verified"||inspection.markerPaintId!==row.paintId',
    ),
  );
  return {
    entries: [{ kind: "markerText", ...span(textBreak, file) }],
    inspectCall: span(inspect, file),
    sourceTextContinueOrdinal: gates.indexOf(sourceContinue),
    statusContinueOrdinal: gates.indexOf(statusContinue),
    ...positions(file, code),
  };
}

export function markerReplyPlan(code) {
  const file = parse(code);
  const method = only(
    all(
      file,
      (node) => ts.isMethodDeclaration(node) && compact(node.name, file) === "inspectMarker",
    ),
  );
  const reply = declared(file, "reply");
  requireValue(
    reply.getStart(file) >= method.getStart(file) &&
      reply.end <= method.end &&
      ts.isVariableDeclarationList(reply.parent) &&
      (reply.parent.flags & ts.NodeFlags.Const) !== 0,
  );
  const arrow = reply.initializer;
  requireValue(
    arrow &&
      ts.isArrowFunction(arrow) &&
      arrow.parameters.length === 2 &&
      arrow.parameters.every(
        (parameter, i) =>
          ts.isIdentifier(parameter.name) &&
          parameter.name.text === ["status", "reason"][i] &&
          !parameter.initializer &&
          !parameter.dotDotDotToken,
      ),
  );
  requireValue(
    ts.isCallExpression(arrow.body) &&
      compact(arrow.body.expression, file) === "Object.freeze" &&
      arrow.body.arguments.length === 1,
  );
  const object = arrow.body.arguments[0];
  requireValue(
    ts.isObjectLiteralExpression(object) &&
      object.properties.length === 2 &&
      object.properties.every(
        (property, i) =>
          ts.isGetAccessorDeclaration(property) &&
          compact(property.name, file) === ["status", "reason"][i],
      ),
  );
  const calls = all(
    method,
    (node) =>
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "reply",
  );
  requireValue(
    calls.length === 10 &&
      calls.every((node) => ts.isReturnStatement(node.parent) && node.parent.expression === node),
  );
  const refs = all(file, (node) => ts.isIdentifier(node) && node.text === "reply");
  requireValue(
    refs.length === 11 &&
      refs.every((node) => node === reply.name || calls.some((call) => call.expression === node)),
  );
  const groupReasons = [];
  for (const node of all(file, () => true)) {
    if (
      ts.isBinaryExpression(node) &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === "reason" &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      requireValue(
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isStringLiteral(node.right) &&
          ["group", "markerGroup"].includes(compact(node.left.expression, file)),
      );
      if (!groupReasons.includes(node.right.text)) groupReasons.push(node.right.text);
    }
    if (ts.isCallExpression(node) && compact(node.expression, file) === "Object.assign")
      requireValue(
        !node.arguments.length ||
          !["group", "markerGroup"].includes(compact(node.arguments[0], file)),
      );
    if (ts.isSpreadAssignment(node))
      requireValue(!["group", "markerGroup"].includes(compact(node.expression, file)));
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "group" &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    )
      requireValue(
        node.initializer.properties.every(
          (property) =>
            !ts.isSpreadAssignment(property) &&
            property.name &&
            compact(property.name, file) !== "reason",
        ),
      );
  }
  requireValue(JSON.stringify(groupReasons) === JSON.stringify(MARKER_CAUSE_REASONS.slice(1, 7)));
  const mapped = calls.map((call) => {
    requireValue(call.arguments.length === 2 && ts.isStringLiteral(call.arguments[0]));
    const status = call.arguments[0].text,
      reason = call.arguments[1];
    let reasonIndices;
    if (ts.isStringLiteral(reason)) {
      const index = MARKER_CAUSE_REASONS.indexOf(reason.text);
      requireValue(index >= 0 && (index === 7 ? status === "unknown" : status === "refuse"));
      reasonIndices = [index];
    } else {
      requireValue(compact(reason, file) === "group.reason" && status === "refuse");
      reasonIndices = [1, 2, 3, 4, 5, 6];
    }
    return { ...span(call, file), status, reasonIndices };
  });
  requireValue(
    JSON.stringify(mapped.map((call) => call.reasonIndices)) ===
      JSON.stringify([[0], [1, 2, 3, 4, 5, 6], [7], [8], [9], [10], [11], [12], [13], [14]]),
  );
  return {
    entries: [
      { kind: "markerReply", start: arrow.body.getStart(file), end: object.getStart(file) },
    ],
    calls: mapped,
    groupReasons,
    ...positions(file, code),
  };
}
