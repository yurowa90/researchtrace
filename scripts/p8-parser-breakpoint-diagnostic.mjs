// Local, numeric-only CDP observation. Never imported by the application.
import { createHash } from "node:crypto";
import ts from "typescript";
import { markerGlyphExpression, markerGlyphPlan } from "./p8-marker-glyph-plan.mjs";
export { markerGlyphExpression, markerGlyphPlan };
import {
  markerGlyphRelationExpression,
  markerGlyphRelationPlan,
} from "./p8-marker-glyph-relation-plan.mjs";
export {
  markerGlyphRelationExpression,
  markerGlyphRelationPlan,
  decodeMarkerGlyphRelation,
} from "./p8-marker-glyph-relation-plan.mjs";
import {
  PDF_STRUCTURE_SHA256,
  MARKER_CAUSE_REASONS,
  markerTextExpression,
  markerReplyExpression,
  markerPagePlan,
  markerTextBreakPlan,
  markerReplyPlan,
} from "./p8-marker-cause-plan.mjs";
export {
  PDF_STRUCTURE_SHA256,
  MARKER_CAUSE_REASONS,
  markerTextExpression,
  markerReplyExpression,
  markerPagePlan,
  markerTextBreakPlan,
  markerReplyPlan,
};

export const PARSER_SHA256 = "09d25629ce9e23d1fa45315305a1aa26ebb064cb417dd9e7b78356ef32a08c41";
const path = "/lib/trace/record-extract/neis-parser.ts";
const observedPath = "/lib/trace/record-extract/observed-read.ts";
const bridgePath = "/lib/trace/record-extract/two-pass-pixel-bridge.ts";
export const OBSERVED_SHA256 = "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa";
export const BRIDGE_SHA256 = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
export const RECT_CLIP_SHA256 = "0c4f990665bd960bb9d57b1faadbbc4c99aa8802973d24aa1ef593f09272d049";
export const MARKER_GATES = 13;
const finiteMarkerCoordinates = ["x0", "y0", "x1", "y1"]
  .map((key) => `(typeof segment.${key}==="number"&&segment.${key}>-1/0&&segment.${key}<1/0)`)
  .join("&&");
// No calls, writes or predicate re-execution in the paused frame. The pinned
// producers supply recursively frozen plain data; arbitrary getters are not certified.
export const markerGate0Expression =
  `(typeof row!=="object"||row===null||typeof row.segments!=="object"||row.segments===null||` +
  `typeof row.segments.length!=="number"||!(row.segments.length>=0&&row.segments.length<=1000000&&row.segments.length%1===0))?2:` +
  `row.segments.length===0?(typeof segment==="undefined"?0:2):row.segments.length!==1?0:` +
  `(typeof segment!=="object"||segment===null||row.segments[0]!==segment||!(${finiteMarkerCoordinates}))?2:` +
  `(segment.x0===segment.x1||segment.y0===segment.y1)?0:1`;
const anchorReasons = ["no-paint", "source-binding", "paint-status", "hazard"];
export const conditionExpressions = Object.freeze({
  "grade-required":
    '(typeof subject==="string"&&typeof group==="string"&&typeof grade==="number"&&(semester.value===null||typeof semester.value==="number")&&(credits.value===null||typeof credits.value==="number")) ? [!subject,!group,subject.length>120,group.length>120,grade<1,semester.value===null,credits.value===null] : null',
  "grade-summary":
    '(typeof courses.length==="number"&&typeof group.rows==="number"&&typeof group.emptyPart==="boolean"&&typeof markedBlank==="boolean"&&(total.value===null||typeof total.value==="number")) ? [!courses.length,courses.length!==group.rows,!!group.emptyPart,!!markedBlank,total.value===null] : null',
  "anchor-paint-status":
    '(typeof row.verified==="boolean"&&typeof contributes==="boolean"&&(row.disturbedAt===null||typeof row.disturbedAt==="number")&&typeof row.clipLoss==="number"&&typeof row.occludedSameColor==="number"&&typeof row.boundaryContact==="boolean") ? [!row.verified&&!contributes,row.disturbedAt!==null&&!contributes,!!row.clipLoss,!!row.occludedSameColor,!!row.boundaryContact] : null',
});
const sha = (s) => createHash("sha256").update(s).digest("hex");
const countsExpression =
  "[result.data.grades.length,result.data.attendance.length,result.data.activities.length]";
const requireValue = (condition) => {
  if (!condition) throw new Error("PARSER_DIAGNOSTIC_PREMISE");
};
function positions(file, code) {
  return {
    location: (offset) => file.getLineAndCharacterOfPosition(offset),
    offset(l) {
      const starts = file.getLineStarts();
      requireValue(
        Number.isSafeInteger(l.lineNumber) &&
          l.lineNumber >= 0 &&
          l.lineNumber < starts.length &&
          Number.isSafeInteger(l.columnNumber) &&
          l.columnNumber >= 0,
      );
      requireValue(
        l.columnNumber <= (starts[l.lineNumber + 1] ?? code.length) - starts[l.lineNumber],
      );
      return starts[l.lineNumber] + l.columnNumber;
    },
  };
}

export function anchorReturnPlan(code) {
  const file = ts.createSourceFile(
    "observed.ts",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  requireValue(file.parseDiagnostics.length === 0);
  const functions = [];
  const find = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "checkGlyph"
    )
      functions.push(node.initializer);
    ts.forEachChild(node, find);
  };
  find(file);
  requireValue(functions.length === 1 && ts.isArrowFunction(functions[0]));
  const entries = [];
  const returns = (node) => {
    if (ts.isReturnStatement(node) && node.expression?.kind === ts.SyntaxKind.TrueKeyword)
      entries.push({ kind: `anchor:${entries.length}`, start: node.getStart(file), end: node.end });
    ts.forEachChild(node, returns);
  };
  returns(functions[0].body);
  requireValue(entries.length === 4);
  return { entries, ...positions(file, code) };
}

export function markerGatePlan(code) {
  const file = ts.createSourceFile(
    "observed.ts",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  requireValue(file.parseDiagnostics.length === 0);
  const named = [];
  const find = (node) => {
    if (
      (ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name) &&
      node.name.text === "prepareMarkers"
    )
      named.push(node);
    ts.forEachChild(node, find);
  };
  find(file);
  requireValue(
    named.length === 1 &&
      ts.isVariableDeclaration(named[0]) &&
      named[0].initializer &&
      ts.isArrowFunction(named[0].initializer) &&
      ts.isBlock(named[0].initializer.body),
  );
  const body = named[0].initializer.body;
  const loops = [],
    continues = [],
    segments = [];
  const isLoop = (node) =>
    ts.isForOfStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isForStatement(node) ||
    ts.isWhileStatement(node) ||
    ts.isDoStatement(node);
  const text = (node) =>
    node.getText(file).replace(/\s+/gu, "").replace("structure!.", "structure.");
  const walk = (node) => {
    if (isLoop(node)) loops.push(node);
    if (ts.isContinueStatement(node)) continues.push(node);
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "segment"
    )
      segments.push(node);
    ts.forEachChild(node, walk);
  };
  walk(body);
  // These six loops include the three owners of continues. Extra nested loops
  // cannot silently change a continue's target while preserving the gate count.
  const loopSpecs = [
    ["hazard", "finalHazards", null],
    ["row", "evidence.geometryById.values()", null],
    ["cell", "sourceCells", 1],
    ["text", "structure.textPaints??[]", 1],
    ["[id,candidate]", "candidates", null],
    ["boundaryId", "boundaryPaintIds", 4],
  ];
  requireValue(loops.length === loopSpecs.length && loops.every(ts.isForOfStatement));
  const owner = (node) => {
    let parent = node.parent;
    while (parent && parent !== body && !isLoop(parent)) parent = parent.parent;
    return parent === body ? null : parent;
  };
  for (let i = 0; i < loops.length; i++) {
    const loop = loops[i],
      [name, expression, parent] = loopSpecs[i];
    requireValue(
      !loop.awaitModifier &&
        ts.isVariableDeclarationList(loop.initializer) &&
        loop.initializer.declarations.length === 1 &&
        text(loop.initializer.declarations[0].name) === name &&
        text(loop.expression) === expression &&
        owner(loop) === (parent === null ? null : loops[parent]),
    );
  }
  requireValue(
    segments.length === 1 &&
      segments[0].initializer &&
      text(segments[0].initializer) === "row.segments[0]" &&
      segments[0].parent.parent.parent === loops[1].statement,
  );
  requireValue(continues.length === MARKER_GATES + 1 && continues.every((node) => !node.label));
  requireValue(
    continues.filter((node) => owner(node) === loops[0]).length === 1 &&
      continues.filter((node) => owner(node) === loops[1]).length === 11 &&
      continues.filter((node) => owner(node) === loops[4]).length === 2,
  );
  const gates = continues.filter((node) => owner(node) !== loops[0]);
  requireValue(gates.length === MARKER_GATES);
  return {
    entries: gates.map((node, i) => ({
      kind: `marker:${i}`,
      start: node.getStart(file),
      end: node.end,
    })),
    ...positions(file, code),
  };
}

export function parserPlan(code) {
  const file = ts.createSourceFile(
    "parser.ts",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  requireValue(file.parseDiagnostics.length === 0);
  const entries = [],
    calls = [],
    resets = [];
  const location = (offset) => file.getLineAndCharacterOfPosition(offset);
  const walk = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      ["issue", "fail"].includes(node.name.text)
    ) {
      requireValue(node.initializer && ts.isArrowFunction(node.initializer));
      const body = node.initializer.body;
      const first = ts.isBlock(body) ? body.statements[0] : body;
      entries.push({ kind: node.name.text, start: first.getStart(file), end: first.end });
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      ["issue", "fail"].includes(node.expression.text)
    ) {
      requireValue(!node.questionDotToken && !node.arguments.some(ts.isSpreadElement));
      const kind = node.expression.text;
      const ordinal = calls.filter((c) => c.kind === kind).length;
      calls.push({
        id: `${kind}:${ordinal}`,
        kind,
        start: node.getStart(file),
        end: node.end,
        line: location(node.getStart(file)).line + 1,
        code: ts.isStringLiteral(node.arguments[0]) ? node.arguments[0].text : "DYNAMIC",
      });
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      node.left.getText(file) === "result.data.grades" &&
      ts.isArrayLiteralExpression(node.right) &&
      node.right.elements.length === 0
    )
      resets.push({ kind: "reset", start: node.getStart(file), end: node.end });
    ts.forEachChild(node, walk);
  };
  walk(file);
  requireValue(
    entries.length === 2 &&
      entries.some((e) => e.kind === "issue") &&
      entries.some((e) => e.kind === "fail"),
  );
  const fail = entries.find((e) => e.kind === "fail");
  const extra = resets.filter((e) => e.start < fail.start || e.start >= fail.end);
  requireValue(resets.length === 2 && extra.length === 1);
  return {
    calls,
    entries: [...entries, ...extra],
    ...positions(file, code),
  };
}

export async function attachParserDiagnostic(
  page,
  {
    source,
    expectedSha256 = PARSER_SHA256,
    maxEvents = 2000,
    conditionDetails = false,
    observedSource,
    markerDetails = false,
    bridgeSource,
    rectClipSource,
    markerCauseDetails = false,
    markerGlyphDetails = false,
    markerGlyphRelations = false,
    sparseSource,
    pdfStructureSource,
  } = {},
) {
  requireValue(typeof markerDetails === "boolean");
  requireValue(typeof markerCauseDetails === "boolean" && (!markerCauseDetails || markerDetails));
  requireValue(
    typeof markerGlyphDetails === "boolean" && (!markerGlyphDetails || markerCauseDetails),
  );
  requireValue(
    typeof markerGlyphRelations === "boolean" && (!markerGlyphRelations || markerGlyphDetails),
  );
  requireValue(
    sha(source) === expectedSha256 &&
      Number.isSafeInteger(maxEvents) &&
      maxEvents > 0 &&
      maxEvents <= (markerDetails ? 2000 : 10000),
  );
  requireValue(typeof conditionDetails === "boolean");
  const needObserved = conditionDetails || markerDetails;
  if (needObserved) {
    requireValue(typeof observedSource === "string" && sha(observedSource) === OBSERVED_SHA256);
    if (conditionDetails) anchorReturnPlan(observedSource);
    if (markerDetails) {
      // Raw producer pins are not an attestation of their served HTTP modules.
      requireValue(
        typeof bridgeSource === "string" &&
          sha(bridgeSource) === BRIDGE_SHA256 &&
          typeof rectClipSource === "string" &&
          sha(rectClipSource) === RECT_CLIP_SHA256,
      );
      markerGatePlan(observedSource);
      if (markerCauseDetails) {
        requireValue(
          typeof pdfStructureSource === "string" &&
            sha(pdfStructureSource) === PDF_STRUCTURE_SHA256,
        );
        markerPagePlan(pdfStructureSource, observedSource);
        markerTextBreakPlan(observedSource);
        markerReplyPlan(bridgeSource);
        if (markerGlyphDetails) markerGlyphPlan(bridgeSource);
        if (markerGlyphRelations) markerGlyphRelationPlan(bridgeSource, sparseSource);
      }
    }
  }
  const original = parserPlan(source);
  requireValue(
    original.calls.filter((c) => c.kind === "issue").length === 54 &&
      original.calls.filter((c) => c.kind === "fail").length === 36,
  );
  const session = await page.context().newCDPSession(page);
  let targetId,
    observedId,
    bridgeId,
    compiled,
    compiledSha256,
    observedCompiledSha256,
    bridgeCompiledSha256,
    markerCompiled,
    textCompiled,
    replyCompiled,
    glyphCompiled,
    ready = false,
    stopped = false,
    valid = true,
    events = 0,
    pending = Promise.resolve(),
    stopPromise,
    detached = false;
  const bounded = async (promise) => {
    let timer;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("CDP_TIMEOUT")), 2000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  const send = (method, args) => bounded(session.send(method, args));
  const detach = async () => {
    if (!detached) {
      await bounded(session.detach());
      detached = true;
    }
  };
  const disable = async () => {
    try {
      await send("Debugger.disable");
    } catch {
      invalidate("DISABLE_FAILED");
    } finally {
      try {
        await detach();
      } catch {
        invalidate("DETACH_FAILED");
      }
    }
  };
  const ids = new Map(),
    counters = new Uint32Array(original.calls.length),
    anchorCounters = new Uint32Array(4),
    markerCounters = new Uint32Array(MARKER_GATES),
    textCauseCounters = new Uint32Array(4),
    replyCauseCounters = new Uint32Array(MARKER_CAUSE_REASONS.length),
    glyphMasks = new Uint32Array(32),
    glyphRelations = markerGlyphRelations ? new Uint32Array(336) : undefined,
    conditions = [],
    snapshots = [];
  let filteredOutOfScope = 0;
  const errors = new Set();
  const invalidate = (code) => {
    valid = false;
    errors.add(code);
  };
  const readConditions = async (frame, site) => {
    const response = await send("Debugger.evaluateOnCallFrame", {
      callFrameId: frame.callFrameId,
      expression: conditionExpressions[site],
      returnByValue: true,
      throwOnSideEffect: true,
      silent: true,
    });
    const values = response.result?.value;
    requireValue(
      !response.exceptionDetails &&
        Array.isArray(values) &&
        values.length === (site === "grade-required" ? 7 : 5) &&
        values.every((v) => typeof v === "boolean"),
    );
    requireValue(conditions.length < 64);
    conditions.push({ site, flags: values });
  };
  const inSpan = (frame, scriptId, plan, entry) => {
    if (!frame || frame.location?.scriptId !== scriptId) return false;
    const offset = plan.offset(frame.location);
    return offset >= entry.start && offset < entry.end;
  };
  const readCause = async (frame, expression, maximum, shapeError) => {
    const response = await send("Debugger.evaluateOnCallFrame", {
      callFrameId: frame.callFrameId,
      expression,
      returnByValue: true,
      throwOnSideEffect: true,
      silent: true,
    });
    const value = response.result?.value;
    requireValue(
      !response.exceptionDetails &&
        typeof value === "number" &&
        Number.isInteger(value) &&
        value >= -1 &&
        value <= maximum,
    );
    if (value === -1) {
      invalidate(shapeError);
      return null;
    }
    return value;
  };
  session.on("Debugger.scriptParsed", ({ url, scriptId }) => {
    if (detached) return;
    try {
      const u = new URL(url);
      if (u.origin === new URL(page.url()).origin && u.pathname === path && !u.search) {
        if (targetId && targetId !== scriptId) invalidate("DUPLICATE_SCRIPT");
        targetId = scriptId;
      }
      if (
        needObserved &&
        u.origin === new URL(page.url()).origin &&
        u.pathname === observedPath &&
        !u.search
      ) {
        if (observedId && observedId !== scriptId) invalidate("DUPLICATE_SCRIPT");
        observedId = scriptId;
      }
      if (
        markerCauseDetails &&
        u.origin === new URL(page.url()).origin &&
        u.pathname === bridgePath &&
        !u.search
      ) {
        if (bridgeId && bridgeId !== scriptId) invalidate("DUPLICATE_SCRIPT");
        bridgeId = scriptId;
      }
    } catch {
      /* Non-URL internal scripts are outside scope. */
    }
  });
  session.on("Debugger.paused", (event) => {
    if (detached) return;
    pending = pending.then(async () => {
      if (detached) return;
      try {
        if (++events > maxEvents) {
          invalidate("EVENT_LIMIT");
          await disable();
          return;
        }
        const kinds = event.hitBreakpoints.map((id) => ids.get(id)).filter(Boolean);
        requireValue(kinds.length === 1);
        const kind = kinds[0];
        if (kind === "markerText") {
          const frame = event.callFrames[0];
          requireValue(
            markerCauseDetails && inSpan(frame, observedId, textCompiled, textCompiled.entries[0]),
          );
          const value = await readCause(
            frame,
            markerTextExpression,
            3,
            "MARKER_TEXT_SHAPE_UNKNOWN",
          );
          if (value !== null) textCauseCounters[value]++;
          return;
        }
        if (kind === "markerReply") {
          requireValue(
            markerCauseDetails &&
              inSpan(event.callFrames[0], bridgeId, replyCompiled, replyCompiled.entries[0]),
          );
          const siteFrame = event.callFrames[1],
            callerFrame = event.callFrames[2];
          if (
            !siteFrame ||
            !callerFrame ||
            !inSpan(callerFrame, observedId, textCompiled, textCompiled.inspectCall)
          ) {
            invalidate("MARKER_CAUSE_CALLER_UNKNOWN");
            return;
          }
          const sites = replyCompiled.calls.filter((call) =>
            inSpan(siteFrame, bridgeId, replyCompiled, call),
          );
          if (sites.length !== 1) {
            invalidate("MARKER_CAUSE_CALLER_UNKNOWN");
            return;
          }
          const value = await readCause(
            event.callFrames[0],
            markerReplyExpression,
            MARKER_CAUSE_REASONS.length - 1,
            "MARKER_REPLY_SHAPE_UNKNOWN",
          );
          if (value !== null) {
            requireValue(
              sites[0].reasonIndices.includes(value) &&
                sites[0].status === (value === 7 ? "unknown" : "refuse"),
            );
            if (markerGlyphDetails && value === 13) {
              requireValue(
                sites[0].reasonIndices.length === 1 &&
                  sites[0].reasonIndices[0] === 13 &&
                  sites[0].start === glyphCompiled.call.start &&
                  sites[0].end === glyphCompiled.call.end &&
                  inSpan(siteFrame, bridgeId, glyphCompiled, glyphCompiled.call),
              );
              const mask = await readCause(
                siteFrame,
                markerGlyphExpression,
                31,
                "MARKER_GLYPH_SHAPE_UNKNOWN",
              );
              if (mask === null) return;
              if (mask === 0) {
                invalidate("MARKER_GLYPH_SHAPE_UNKNOWN");
                return;
              }
              let relation;
              if (markerGlyphRelations && mask === 17) {
                try {
                  relation = await readCause(
                    siteFrame,
                    markerGlyphRelationExpression,
                    335,
                    "MARKER_GLYPH_RELATION_SHAPE_UNKNOWN",
                  );
                } catch {
                  invalidate("MARKER_GLYPH_RELATION_SHAPE_UNKNOWN");
                  return;
                }
                if (relation === null) return;
              }
              // No await between related counters. Failed observation records none.
              replyCauseCounters[value]++;
              glyphMasks[mask]++;
              if (relation !== undefined) glyphRelations[relation]++;
            } else replyCauseCounters[value]++;
          }
          return;
        }
        if (kind.startsWith("marker:")) {
          const frame = event.callFrames[0],
            ordinal = Number(kind.slice(7));
          requireValue(
            markerDetails &&
              frame?.location.scriptId === observedId &&
              Number.isInteger(ordinal) &&
              ordinal >= 0 &&
              ordinal < MARKER_GATES,
          );
          const entry = markerCompiled.entries[ordinal],
            at = markerCompiled.offset(frame.location);
          requireValue(entry.kind === kind && at >= entry.start && at < entry.end);
          if (ordinal === 0) {
            const response = await send("Debugger.evaluateOnCallFrame", {
              callFrameId: frame.callFrameId,
              expression: markerGate0Expression,
              returnByValue: true,
              throwOnSideEffect: true,
              silent: true,
            });
            const value = response.result?.value;
            requireValue(
              !response.exceptionDetails &&
                typeof value === "number" &&
                Number.isInteger(value) &&
                value >= 0 &&
                value <= 2,
            );
            if (value === 2) {
              invalidate("MARKER_SHAPE_UNKNOWN");
              return;
            }
            if (value === 0) {
              filteredOutOfScope++;
              return;
            }
          }
          markerCounters[ordinal]++;
          return;
        }
        if (kind.startsWith("anchor:")) {
          requireValue(conditionDetails && event.callFrames[0]?.location.scriptId === observedId);
          const ordinal = Number(kind.slice(7));
          requireValue(Number.isInteger(ordinal) && ordinal >= 0 && ordinal < 4);
          anchorCounters[ordinal]++;
          if (ordinal === 2) await readConditions(event.callFrames[0], "anchor-paint-status");
          return;
        }
        requireValue(event.callFrames[0]?.location.scriptId === targetId);
        let site;
        if (kind !== "reset") {
          const caller = event.callFrames[1];
          requireValue(caller?.location.scriptId === targetId);
          const at = compiled.offset(caller.location);
          const matches = compiled.calls
            .map((c, i) => ({ c, i }))
            .filter(({ c }) => c.kind === kind && c.start <= at && at < c.end);
          requireValue(matches.length === 1);
          site = matches[0].i;
          counters[site]++;
          if (conditionDetails && original.calls[site].line === 1298)
            await readConditions(caller, "grade-required");
          if (conditionDetails && original.calls[site].line === 1546)
            await readConditions(caller, "grade-summary");
        }
        if (kind === "fail" || kind === "reset") {
          const response = await send("Debugger.evaluateOnCallFrame", {
            callFrameId: event.callFrames[0].callFrameId,
            expression: countsExpression,
            returnByValue: true,
            throwOnSideEffect: true,
            silent: true,
          });
          const values = response.result?.value;
          requireValue(
            !response.exceptionDetails &&
              Array.isArray(values) &&
              values.length === 3 &&
              values.every((n) => Number.isSafeInteger(n) && n >= 0),
          );
          requireValue(snapshots.length < 20);
          snapshots.push({
            kind,
            site: site === undefined ? null : original.calls[site].id,
            counts: values,
          });
        }
      } catch {
        invalidate("OBSERVATION_INVALID");
      } finally {
        try {
          if (!detached) await send("Debugger.resume");
        } catch {
          invalidate("RESUME_FAILED");
          await disable();
        }
      }
    });
  });
  try {
    await send("Debugger.enable");
  } catch {
    try {
      await detach();
    } catch {
      /* No protocol detail escapes. */
    }
    throw new Error("PARSER_DIAGNOSTIC_ENABLE_FAILED");
  }
  function stop() {
    if (stopPromise) return stopPromise;
    stopped = true;
    // Do not discard a pause accepted before stop. Drain through any events
    // already received while awaiting a protocol response; late detached events
    // are ignored by both the listener and the queued handler.
    const drain = async () => {
      let batch;
      do {
        batch = pending;
        await batch;
      } while (batch !== pending);
    };
    stopPromise = (async () => {
      await drain();
      for (const id of detached ? [] : ids.keys())
        try {
          await send("Debugger.removeBreakpoint", { breakpointId: id });
        } catch {
          invalidate("CLEANUP_FAILED");
        }
      await drain();
      try {
        await detach();
      } catch {
        invalidate("CLEANUP_FAILED");
      }
      // A pause can arrive while detach is pending. Its evaluation must settle
      // before stop resolves, so the completed report cannot change afterward.
      await drain();
      if (
        markerGlyphDetails &&
        ready &&
        (glyphMasks[0] !== 0 ||
          glyphMasks.reduce((sum, value) => sum + value, 0) !== replyCauseCounters[13])
      )
        invalidate("MARKER_GLYPH_INCONSISTENT");
      if (
        markerGlyphRelations &&
        ready &&
        glyphRelations.reduce((sum, value) => sum + value, 0) !== glyphMasks[17]
      )
        invalidate("MARKER_GLYPH_RELATION_INCONSISTENT");
      if (markerCauseDetails && ready && valid) {
        const texts = textCauseCounters.reduce((sum, value) => sum + value, 0);
        const replies = replyCauseCounters.reduce((sum, value) => sum + value, 0);
        if (
          texts !== markerCounters[textCompiled.sourceTextContinueOrdinal] ||
          replies > markerCounters[textCompiled.statusContinueOrdinal]
        )
          invalidate("MARKER_CAUSE_INCONSISTENT");
      }
    })();
    return stopPromise;
  }
  return {
    async start({ expectedCompiled, expectedObserved, expectedBridge }) {
      try {
        await send("Runtime.evaluate", { expression: "0", returnByValue: true });
        requireValue(!ready && !stopped && targetId && valid);
        const { scriptSource } = await send("Debugger.getScriptSource", {
          scriptId: targetId,
        });
        requireValue(typeof expectedCompiled === "string" && scriptSource === expectedCompiled);
        compiledSha256 = sha(scriptSource);
        compiled = parserPlan(scriptSource);
        requireValue(
          JSON.stringify(compiled.calls.map((c) => [c.id, c.code])) ===
            JSON.stringify(original.calls.map((c) => [c.id, c.code])),
        );
        const plans = [{ plan: compiled, scriptId: targetId }];
        if (needObserved) {
          requireValue(observedId && typeof expectedObserved === "string");
          const { scriptSource: observedCode } = await send("Debugger.getScriptSource", {
            scriptId: observedId,
          });
          requireValue(observedCode === expectedObserved);
          observedCompiledSha256 = sha(observedCode);
          if (conditionDetails)
            plans.push({ plan: anchorReturnPlan(observedCode), scriptId: observedId });
          if (markerDetails) {
            markerCompiled = markerGatePlan(observedCode);
            plans.push({ plan: markerCompiled, scriptId: observedId });
          }
          if (markerCauseDetails) {
            textCompiled = markerTextBreakPlan(observedCode);
            plans.push({ plan: textCompiled, scriptId: observedId });
          }
        }
        if (markerCauseDetails) {
          requireValue(bridgeId && typeof expectedBridge === "string");
          const { scriptSource: bridgeCode } = await send("Debugger.getScriptSource", {
            scriptId: bridgeId,
          });
          requireValue(bridgeCode === expectedBridge);
          bridgeCompiledSha256 = sha(bridgeCode);
          replyCompiled = markerReplyPlan(bridgeCode);
          if (markerGlyphDetails) {
            glyphCompiled = markerGlyphPlan(bridgeCode);
            if (markerGlyphRelations) {
              const relationPlan = markerGlyphRelationPlan(bridgeCode, sparseSource);
              requireValue(
                relationPlan.call.start === glyphCompiled.call.start &&
                  relationPlan.call.end === glyphCompiled.call.end,
              );
            }
            const sites = replyCompiled.calls.filter(
              (entry) => entry.reasonIndices.length === 1 && entry.reasonIndices[0] === 13,
            );
            requireValue(
              sites.length === 1 &&
                sites[0].start === glyphCompiled.call.start &&
                sites[0].end === glyphCompiled.call.end,
            );
          }
          plans.push({ plan: replyCompiled, scriptId: bridgeId });
        }
        for (const { plan, scriptId } of plans)
          for (const entry of plan.entries) {
            const begin = plan.location(entry.start),
              end = plan.location(entry.end);
            const loc = (p) => ({
              scriptId,
              lineNumber: p.line,
              columnNumber: p.character,
            });
            const possible = await send("Debugger.getPossibleBreakpoints", {
              start: loc(begin),
              end: loc(end),
              restrictToFunction: true,
            });
            requireValue(possible.locations.length > 0);
            const requested = possible.locations[0];
            const { breakpointId, actualLocation } = await send("Debugger.setBreakpoint", {
              location: requested,
            });
            ids.set(breakpointId, entry.kind);
            requireValue(
              actualLocation.scriptId === scriptId &&
                plan.offset(actualLocation) >= entry.start &&
                plan.offset(actualLocation) < entry.end,
            );
          }
        ready = true;
      } catch {
        await stop();
        throw new Error("PARSER_DIAGNOSTIC_PREMISE");
      }
    },
    stop,
    report() {
      return {
        compiledSha256,
        observedCompiledSha256,
        ready,
        valid: ready && valid,
        stopped,
        events,
        errors: [...errors],
        sites: original.calls.flatMap((c, i) =>
          counters[i] ? [{ id: c.id, line: c.line, code: c.code, count: counters[i] }] : [],
        ),
        snapshots: snapshots.map((s) => ({ ...s, counts: [...s.counts] })),
        conditions: conditions.map((s) => ({ site: s.site, flags: [...s.flags] })),
        anchorSites: anchorReasons.flatMap((reason, i) =>
          anchorCounters[i] ? [{ reason, count: anchorCounters[i] }] : [],
        ),
        ...(markerDetails ? { markers: { counts: [...markerCounters], filteredOutOfScope } } : {}),
        ...(markerCauseDetails
          ? {
              bridgeCompiledSha256,
              markerCauses: {
                sourceText: [...textCauseCounters],
                inspect: [...replyCauseCounters],
              },
            }
          : {}),
        // Invalid reports retain only paired numeric observations, under valid:false.
        ...(markerGlyphDetails ? { markerGlyphs: { masks: [...glyphMasks] } } : {}),
        ...(markerGlyphRelations ? { markerGlyphRelations: { classes: [...glyphRelations] } } : {}),
      };
    },
  };
}
