// Node/Vite diagnostic only; never imported by product modules.
// All line values are 1-based INPUT-GENERATED TS lines, measured before this
// probe is added. Earlier B8/capacity insertions therefore legitimately shift
// them away from raw-file line numbers. Each insertion manifest string states
// that basis and the matching pinned raw inventory line. Raw pins authenticate
// the reference target inventory, not arbitrary
// earlier transformations; those layers retain their own source validation.
//
// __CAPACITY_REJECTION__ optional numeric events:
//  1,line                    parser fail('UNSUPPORTED_CONTENT',...) call
//  2,line,grades,attendance,activities  parser final-guard counts BEFORE clearing
// 11,line,page               executed true branch inside semantic-anchor scope
// 12,line,page               executed true branch inside unsupported-pixels scope
// 21,line,page,bits          semantic contribution branch (consumer keeps first)
// 22,line,page,bits,clipLoss,sameColor  unsupported-pixels row branch
// 23,line,page,operator,glyph,call,kind,rowPaintId,disturbedAt  rejecting tuple
// 24,line,page,ownerExists,owner,ambiguous,cellExists,x0,y0,x1,y1,blank,queryCount
// 25,line,page,index,exists,x,y,w,h  first FOUR query slots, absent slots use -1
// 30,page,Number(result)     actual public semantic query result before return
// 31,page,index,Number(value) evaluated parser disjunct, in original short-circuit order
// 32,page,Number(value)      already-computed protected-paint query result
// 33,page                   parser protected-page guard fail call
// Nested-helper true events are executed branches, not overall query refusals.
// Bits 0..5: verified, contributes, disturbed, clipLoss, sameColor, boundary.
// Event22 bits 0..7: row exists, verified, composed, disturbed, clipLoss,
// sameColor, boundary, blank. No additional Unicode trim is performed.
// Missing-row amounts are -1; otherwise
// amounts are the existing bounded pixel counters, without another calculation.
// Event23 kind: 1=fill, 2=stroke, 0=other; missing IDs/null disturbance use -1.
// Event24 missing owner/ambiguity/cell bounds use -1. Coordinates are normalized
// finite scalars, not integer pixels. Query slots beyond four are NOT observed;
// the recorder must explicitly report truncation from event24's queryCount.
// At this pinned branch glyph/paint/row are bridge-owned verification results;
// expectedOwner/cell are the reader's private source/closed-cell reconstruction.
// Query boxes are the pinned parser's numeric arrays in this full-parser test.
// This probe does not claim inert reads for arbitrary caller Proxy/accessors.
// No hook errors are caught here. The browser harness must supply a nonthrowing
// recorder and mark recorder faults separately. With no hook, results and
// original first errors (including undefined) are preserved.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import ts from "typescript";

const PARSER = "lib/trace/record-extract/neis-parser.ts";
const READER = "lib/trace/record-extract/observed-read.ts";
const pins = {
  [PARSER]: "09d25629ce9e23d1fa45315305a1aa26ebb064cb417dd9e7b78356ef32a08c41",
  [READER]: "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa",
};
const marker = "P8_SOURCE_CAPACITY_REJECTION";
function parse(source, relative) {
  const ast = ts.createSourceFile(relative, source, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0, "REJECTION_PROBE_VALID_INPUT_TS");
  return ast;
}
function nodes(root, predicate) {
  const found = [];
  (function walk(node) {
    if (predicate(node)) found.push(node);
    ts.forEachChild(node, walk);
  })(root);
  return found;
}
const identifier = (node, name) => ts.isIdentifier(node) && node.text === name;
const unsupportedFail = (node) =>
  ts.isCallExpression(node) &&
  identifier(node.expression, "fail") &&
  ts.isStringLiteral(node.arguments[0]) &&
  node.arguments[0].text === "UNSUPPORTED_CONTENT";
function scope(ast, name) {
  const bindings = nodes(
    ast,
    (node) => ts.isVariableDeclaration(node) && identifier(node.name, name),
  );
  assert.equal(bindings.length, 1, "ONE_PINNED_SCOPE: " + name);
  const fn = bindings[0].initializer;
  assert.ok(fn && ts.isArrowFunction(fn) && ts.isBlock(fn.body), "PINNED_ARROW_SCOPE");
  return fn.body;
}
function inventory(ast, relative) {
  if (relative === PARSER) return nodes(ast, unsupportedFail).map((node) => ({ event: 1, node }));
  const result = [];
  for (const [name, event] of [
    ["unsupportedSemanticAnchor", 11],
    ["unsupportedPixels", 12],
  ])
    for (const statement of nodes(
      scope(ast, name),
      (node) => ts.isReturnStatement(node) && node.expression?.kind === ts.SyntaxKind.TrueKeyword,
    ))
      result.push({ event, node: statement.expression });
  return result;
}
function contributionBranch(ast) {
  const matches = nodes(
    scope(ast, "unsupportedSemanticAnchor"),
    (node) =>
      ts.isIfStatement(node) &&
      ts.isReturnStatement(node.thenStatement) &&
      node.thenStatement.expression?.kind === ts.SyntaxKind.TrueKeyword &&
      nodes(node.expression, (n) => identifier(n, "contributes")).length > 0,
  );
  assert.equal(matches.length, 1, "ONE_PINNED_CONTRIBUTION_BRANCH");
  return matches[0];
}
function pixelContributionBranch(ast) {
  const matches = nodes(
    scope(ast, "unsupportedPixels"),
    (node) =>
      ts.isIfStatement(node) &&
      ts.isReturnStatement(node.thenStatement) &&
      node.thenStatement.expression?.kind === ts.SyntaxKind.TrueKeyword &&
      nodes(node.expression, (n) => identifier(n, "composed")).length > 0 &&
      nodes(
        node.expression,
        (n) =>
          ts.isPropertyAccessExpression(n) &&
          identifier(n.expression, "glyph") &&
          n.name.text === "unicode",
      ).length > 0,
  );
  assert.equal(matches.length, 1, "ONE_PINNED_PIXEL_CONTRIBUTION_BRANCH");
  return matches[0];
}
function queryReturn(ast) {
  const methods = nodes(
    ast,
    (node) =>
      ts.isMethodDeclaration(node) && node.name?.getText(ast) === "hasUnsupportedSemanticAnchor",
  );
  assert.equal(methods.length, 1, "ONE_PUBLIC_SEMANTIC_QUERY_METHOD");
  const returns = nodes(
    methods[0],
    (node) =>
      ts.isReturnStatement(node) && node.expression && identifier(node.expression, "result"),
  );
  assert.equal(returns.length, 1, "ONE_ACTUAL_QUERY_RESULT_RETURN");
  return returns[0];
}
function preclear(ast) {
  const matches = nodes(ast, (node) => {
    if (!ts.isBlock(node) || node.statements.length !== 4) return false;
    for (let i = 0; i < 3; i++) {
      const statement = node.statements[i];
      if (!ts.isExpressionStatement(statement) || !ts.isBinaryExpression(statement.expression))
        return false;
      const expression = statement.expression;
      if (
        expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        expression.left.getText(ast) !==
          "result.data." + ["grades", "attendance", "activities"][i] ||
        !ts.isArrayLiteralExpression(expression.right) ||
        expression.right.elements.length !== 0
      )
        return false;
    }
    const last = node.statements[3];
    return ts.isReturnStatement(last) && last.expression && unsupportedFail(last.expression);
  });
  assert.equal(matches.length, 1, "ONE_PINNED_FINAL_GUARD_PRECLEAR");
  return matches[0];
}
function protectedPageGuard(ast) {
  const bindings = nodes(
    ast,
    (node) => ts.isVariableDeclaration(node) && identifier(node.name, "unsupportedProtectedPaint"),
  );
  assert.equal(bindings.length, 1, "ONE_PINNED_PROTECTED_PAINT_RESULT");
  const binding = bindings[0],
    statement = binding.parent.parent;
  assert.ok(ts.isVariableStatement(statement) && ts.isBlock(statement.parent));
  const block = statement.parent,
    guard = block.statements[block.statements.indexOf(statement) + 1];
  assert.ok(
    guard &&
      ts.isIfStatement(guard) &&
      ts.isReturnStatement(guard.thenStatement) &&
      unsupportedFail(guard.thenStatement.expression),
    "PINNED_PROTECTED_PAGE_GUARD",
  );
  const disjuncts = [];
  (function collect(node) {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
      collect(node.left);
      collect(node.right);
    } else disjuncts.push(node);
  })(guard.expression);
  assert.equal(disjuncts.length, 3, "THREE_PROTECTED_PAGE_DISJUNCTS");
  return { statement, guard, disjuncts };
}
function assertReaderPageBinding(ast, sites) {
  const loops = nodes(
    ast,
    (node) =>
      ts.isForStatement(node) &&
      ts.isVariableDeclarationList(node.initializer) &&
      node.initializer.declarations.length === 1 &&
      identifier(node.initializer.declarations[0].name, "number"),
  );
  assert.equal(loops.length, 1, "ONE_READER_PAGE_NUMBER_LOOP");
  const loop = loops[0],
    declaration = loop.initializer.declarations[0];
  assert.equal(declaration.getText(ast), "number = 1", "ORIGINAL_READER_PAGE_INITIALIZER");
  assert.equal(loop.condition.getText(ast), "number <= count", "ORIGINAL_READER_PAGE_CONDITION");
  assert.equal(loop.incrementor.getText(ast), "number++", "ORIGINAL_READER_PAGE_INCREMENT");
  const host = {
    getSourceFile: (name) => (name === ast.fileName ? ast : undefined),
    getDefaultLibFileName: () => "",
    writeFile: () => {},
    getCurrentDirectory: () => "",
    getDirectories: () => [],
    fileExists: (name) => name === ast.fileName,
    readFile: (name) => (name === ast.fileName ? ast.text : undefined),
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
  };
  const checker = ts
    .createProgram({
      rootNames: [ast.fileName],
      options: { noLib: true, noResolve: true },
      host,
    })
    .getTypeChecker();
  for (const site of sites) {
    let ancestor = site;
    while (ancestor && ancestor !== loop.body) ancestor = ancestor.parent;
    assert.ok(ancestor === loop.body, "PROBE_SITE_IN_ORIGINAL_PAGE_LOOP");
    const symbol = checker
      .getSymbolsInScope(site, ts.SymbolFlags.Value)
      .find((entry) => entry.name === "number");
    assert.ok(
      symbol?.valueDeclaration === declaration,
      "PROBE_NUMBER_HAS_ORIGINAL_LEXICAL_BINDING",
    );
  }
}

const reference = new Map();
for (const relative of [PARSER, READER]) {
  const source = readFileSync(new URL("../../../" + relative, import.meta.url), "utf8");
  assert.equal(
    createHash("sha256").update(source).digest("hex"),
    pins[relative],
    "RAW_REJECTION_REFERENCE_PIN",
  );
  reference.set(relative, { source, ast: parse(source, relative) });
}

export function addSourceCapacityRejectionProbe(source, relative) {
  assert.equal(typeof source, "string", "REJECTION_PROBE_SOURCE_STRING");
  relative = typeof relative === "string" ? relative.replace(/^\//u, "") : relative;
  if (!reference.has(relative)) return { code: source, insertions: [] };
  assert.equal(source.includes(marker), false, "NO_DUPLICATE_REJECTION_PROBE");
  const ast = parse(source, relative),
    raw = reference.get(relative).ast;
  const targets = inventory(ast, relative),
    original = inventory(raw, relative);
  const signatures = (rows, file) =>
    rows.map(({ event, node }) => event + ":" + node.getText(file)).sort();
  assert.deepEqual(
    signatures(targets, ast),
    signatures(original, raw),
    "PINNED_TARGET_MULTISET_PRESERVED",
  );
  assert.ok(targets.length > 0);
  if (relative === READER) {
    assertReaderPageBinding(ast, [...targets.map(({ node }) => node), queryReturn(ast)]);
    assertReaderPageBinding(raw, [...original.map(({ node }) => node), queryReturn(raw)]);
    assert.equal(
      scope(ast, "unsupportedPixels").getText(ast),
      scope(raw, "unsupportedPixels").getText(raw),
      "EXACT_PIXEL_REJECTION_CONTEXT",
    );
  }
  const edits = [];
  let serial = 0;
  const line = (node) => ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
  const rawLine = (node) => raw.getLineAndCharacterOfPosition(node.getStart(raw)).line + 1;
  const tag = (event, at, label, rawAt) =>
    `${marker}:input-generated-line=${at};raw-line=${rawAt};event=${event};id=${serial++};${label}`;
  const pageGuard = relative === PARSER ? protectedPageGuard(ast) : undefined,
    rawPageGuard = relative === PARSER ? protectedPageGuard(raw) : undefined;
  if (pageGuard) {
    assert.equal(rawLine(rawPageGuard.guard), 1835, "PINNED_PROTECTED_PAGE_GUARD_LINE");
    assert.equal(
      rawLine(rawPageGuard.guard.thenStatement),
      1852,
      "PINNED_PROTECTED_PAGE_FAIL_LINE",
    );
    assert.equal(
      pageGuard.guard.getText(ast),
      rawPageGuard.guard.getText(raw),
      "EXACT_PROTECTED_PAGE_GUARD",
    );
    assert.equal(
      pageGuard.statement.getText(ast),
      rawPageGuard.statement.getText(raw),
      "EXACT_PROTECTED_PAINT_QUERY",
    );
    for (const [index, node] of pageGuard.disjuncts.entries()) {
      const label = tag(
        31,
        line(node),
        "protected-page-disjunct-" + index,
        rawLine(rawPageGuard.disjuncts[index]),
      );
      edits.push({
        at: node.getStart(ast),
        text:
          `(/*${label}:begin*/((__capacityRejectionValue: boolean) => (` +
          `globalThis.__CAPACITY_REJECTION__?.(31, page.page, ${index}, Number(__capacityRejectionValue)), ` +
          `__capacityRejectionValue))(`,
      });
      edits.push({ at: node.end, text: `)/*${label}:end*/)` });
    }
    const statement = pageGuard.statement,
      label = tag(32, line(statement), "protected-paint-result", rawLine(rawPageGuard.statement));
    edits.push({
      at: statement.end,
      text: `\n/*${label}*/globalThis.__CAPACITY_REJECTION__?.(32, page.page, Number(unsupportedProtectedPaint));`,
    });
  }
  for (const [index, { event, node }] of targets.entries()) {
    const at = line(node),
      label = tag(event, at, "branch", rawLine(original[index].node));
    let call = `globalThis.__CAPACITY_REJECTION__?.(${event}, ${at}${event === 1 ? "" : ", number"})`;
    if (event === 1 && node === pageGuard.guard.thenStatement.expression)
      call += `, globalThis.__CAPACITY_REJECTION__?.(33, page.page)`;
    if (event === 11) {
      const branch = contributionBranch(ast),
        rawBranch = contributionBranch(raw);
      assert.equal(
        branch.expression.getText(ast),
        rawBranch.expression.getText(raw),
        "EXACT_CONTRIBUTION_CONDITION",
      );
      if (node === branch.thenStatement.expression)
        call +=
          `, globalThis.__CAPACITY_REJECTION__?.(21, ${at}, number, ` +
          `(row.verified ? 1 : 0) + (contributes ? 2 : 0) + (row.disturbedAt !== null ? 4 : 0) + ` +
          `(row.clipLoss > 0 ? 8 : 0) + (row.occludedSameColor > 0 ? 16 : 0) + (row.boundaryContact ? 32 : 0))`;
    }
    if (event === 12) {
      const branch = pixelContributionBranch(ast),
        rawBranch = pixelContributionBranch(raw);
      assert.equal(rawLine(rawBranch.thenStatement.expression), 1508, "PINNED_PIXEL_ROW_SITE");
      assert.equal(
        branch.expression.getText(ast),
        rawBranch.expression.getText(raw),
        "EXACT_PIXEL_CONTRIBUTION_CONDITION",
      );
      if (node === branch.thenStatement.expression) {
        call +=
          `, globalThis.__CAPACITY_REJECTION__?.(22, ${at}, number, ` +
          `(row ? 1 : 0) + (row?.verified ? 2 : 0) + (composed ? 4 : 0) + ` +
          `(row && row.disturbedAt !== null ? 8 : 0) + (row && row.clipLoss > 0 ? 16 : 0) + ` +
          `(row && row.occludedSameColor > 0 ? 32 : 0) + (row?.boundaryContact ? 64 : 0) + (blank ? 128 : 0), ` +
          `row ? row.clipLoss : -1, row ? row.occludedSameColor : -1)`;
        call +=
          `, globalThis.__CAPACITY_REJECTION__?.(23, ${at}, number, glyph.operatorOrder, glyph.glyphOrdinal, ` +
          `paint.callOrdinal, paint.kind === "fill" ? 1 : paint.kind === "stroke" ? 2 : 0, ` +
          `row ? row.paintId : -1, row?.disturbedAt ?? -1)` +
          `, globalThis.__CAPACITY_REJECTION__?.(24, ${at}, number, expectedOwner ? 1 : 0, ` +
          `expectedOwner?.owner ?? -1, expectedOwner ? (expectedOwner.ambiguous ? 1 : 0) : -1, ` +
          `expectedCell ? 1 : 0, expectedCell?.x0 ?? -1, expectedCell?.y0 ?? -1, ` +
          `expectedCell?.x1 ?? -1, expectedCell?.y1 ?? -1, blank ? 1 : 0, boxes.length)`;
        for (let slot = 0; slot < 4; slot++)
          call +=
            `, globalThis.__CAPACITY_REJECTION__?.(25, ${at}, number, ${slot}, ` +
            `(boxes.length > ${slot} ? 1 : 0), ` +
            [0, 1, 2, 3]
              .map((coordinate) => `boxes.length > ${slot} ? boxes[${slot}][${coordinate}] : -1`)
              .join(", ") +
            `)`;
      }
    }
    edits.push({ at: node.getStart(ast), text: `(/*${label}:begin*/${call}, ` });
    edits.push({ at: node.end, text: `/*${label}:end*/)` });
  }
  if (relative === PARSER) {
    const block = preclear(ast),
      rawBlock = preclear(raw),
      statement = block.statements[0];
    assert.equal(block.getText(ast), rawBlock.getText(raw), "EXACT_FINAL_GUARD_CLEARING_BLOCK");
    const at = line(statement),
      label = tag(2, at, "preclear", rawLine(rawBlock.statements[0]));
    edits.push({
      at: statement.getStart(ast),
      text:
        `/*${label}*/globalThis.__CAPACITY_REJECTION__?.(2, ${at}, result.data.grades.length, ` +
        `result.data.attendance.length, result.data.activities.length);\n`,
    });
  } else {
    const statement = queryReturn(ast),
      at = line(statement),
      label = tag(30, at, "public-query-result", rawLine(queryReturn(raw)));
    assert.equal(
      statement.getText(ast),
      queryReturn(raw).getText(raw),
      "ORIGINAL_PUBLIC_QUERY_RETURN",
    );
    edits.push({
      at: statement.getStart(ast),
      text: `/*${label}*/globalThis.__CAPACITY_REJECTION__?.(30, number, Number(result));\n`,
    });
  }
  edits.sort((a, b) => b.at - a.at);
  let code = source;
  const insertions = [];
  for (const edit of edits) {
    assert.equal(code.includes(edit.text), false);
    code = code.slice(0, edit.at) + edit.text + code.slice(edit.at);
    insertions.push(edit.text);
  }
  parse(code, relative);
  let recovered = code;
  for (const insertion of [...insertions].reverse()) {
    assert.equal(recovered.split(insertion).length, 2, "ONE_REJECTION_INSERTION");
    recovered = recovered.replace(insertion, "");
  }
  assert.equal(recovered, source, "EXACT_INPUT_RECOVERY_INCLUDING_EARLIER_TRANSFORMS");
  return { code, insertions };
}
