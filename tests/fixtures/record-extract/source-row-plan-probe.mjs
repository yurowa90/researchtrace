// Test-only numeric observations. Never imported by product/browser modules.
// Raw pins authenticate anchors; the caller separately authenticates prior B8
// layers. Removing our insertion strings exactly restores that B8 input.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import ts from "typescript";

const BRIDGE = "lib/trace/record-extract/two-pass-pixel-bridge.ts";
const SHA = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const original = readFileSync(new URL("../../../" + BRIDGE, import.meta.url), "utf8");
assert.equal(createHash("sha256").update(original).digest("hex"), SHA, "PLAN_RAW_BRIDGE_PIN");
const PREFIX = "P8_SOURCE_ROW_PLAN";
// Fixed PUBLIC fixture only. The harness MUST bind these IDs to its independently
// checked page3 F/D tuple and frozen PDF before interpreting any event.
// 1=plan complete(counts); 2=target source/slot/support scalars; 3=eligible assignment;
// 4=pair allocated; 5=native finish success; 6=numericProbe catch reached;
// 7=flag cleared; 8=unsuccessful pair; 9=propagation; 10=single-fill selected;
// 11=single-fill final valid/contributed; 12=actual proof set;
// 13=proof stage entered; 14=proof stage complete; 15=final flags/counts;
// 16=existing public composedText call; 17=existing inspectMarker composed result.
// An absent event is not absence of a proof unless its containing stage completed
// and the harness's complete-recorder/fixed-target checks succeeded.
const target = (id) => `(${id} === 363 || ${id} === 364)`;
const pairTarget = (value) =>
  `(${target(value + ".earlierPaintId")} || ${target(value + ".laterPaintId")})`;
const singleTarget = (value) => `(${target(value + ".front")} || ${target(value + ".rear")})`;
const emit = (event, operands, filter) =>
  filter
    ? `if (globalThis.__SOURCE_ROW_PLAN__ && ${filter}) globalThis.__SOURCE_ROW_PLAN__?.(${event}, ${operands});`
    : `globalThis.__SOURCE_ROW_PLAN__?.(${event}, ${operands});`;
function validTS(code) {
  const ast = ts.createSourceFile(BRIDGE, code, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0, "PLAN_PROBE_VALID_TS");
  return ast;
}
const rawAST = validTS(original);

export function addSourceRowPlanProbe(source, relative) {
  assert.equal(typeof source, "string");
  if (relative !== BRIDGE) return { code: source, insertions: [] };
  assert.equal(source.includes(PREFIX), false, "PLAN_PROBE_ALREADY_APPLIED");
  validTS(source);
  const edits = [];
  let serial = 0;
  const locate = (anchor) => {
    assert.equal(original.split(anchor).length, 2, "ONE_RAW_PLAN_ANCHOR");
    assert.equal(source.split(anchor).length, 2, "ONE_INPUT_PLAN_ANCHOR");
    assert.equal(original.split(anchor.trim()).length, 2, "ONE_RAW_PLAN_EXPRESSION");
    assert.equal(source.split(anchor.trim()).length, 2, "ONE_INPUT_PLAN_EXPRESSION");
    return source.indexOf(anchor);
  };
  const insertion = (anchor, at, label, text) => {
    const rawLine = rawAST.getLineAndCharacterOfPosition(original.indexOf(anchor)).line + 1;
    const tag = `${PREFIX}:${serial++}:${label}:raw-line=${rawLine}`;
    edits.push({ at, order: serial, text: `/*${tag}*/${text}` });
  };
  const before = (anchor, label, text) => insertion(anchor, locate(anchor), label, text + "\n");
  const after = (anchor, label, text) =>
    insertion(anchor, locate(anchor) + anchor.length, label, "\n" + text);
  const wrap = (anchor, body, label, text) => {
    const at = locate(anchor) + anchor.indexOf(body);
    assert.ok(at >= 0 && anchor.split(body).length === 2);
    assert.equal(original.split(body).length, 2, "ONE_RAW_WRAPPED_STATEMENT");
    assert.equal(source.split(body).length, 2, "ONE_INPUT_WRAPPED_STATEMENT");
    insertion(anchor, at, label + "-open", "{\n");
    insertion(anchor, at + body.length, label + "-close", "\n" + text + "\n}");
  };
  const planEnd = "        } finally {\n          release(plannerInputBytes);\n        }";
  after(
    planEnd,
    "plan-complete",
    emit(
      1,
      "paints.length, plan.eligiblePaintIds.length, plan.pairs.length, markerGroups.size, witnessGroups.length",
    ),
  );
  for (const id of [363, 364]) {
    const paint = `paints[${id}]`,
      ink = `support!.paints[${id}]`;
    after(
      planEnd,
      "target-source-" + id,
      emit(
        2,
        `${paint}?.source.paintId ?? -1, ${paint}?.source.operatorOrder ?? -1, ` +
          `${paint}?.source.glyphOrdinal ?? -1, ${paint}?.source.callOrdinal ?? -1, ` +
          `${paint}?.source.kind === "text-fill" ? 1 : ${paint}?.source.kind === "text-stroke" ? 2 : 0, ` +
          `${paint}?.sourceSlot?.state.mode ?? -1, ${paint}?.sourceSlot?.rawIndex ?? -1, ` +
          `${ink}?.support.length ?? -1, ${ink}?.clipped.length ?? -1, ${ink}?.pageBoundaryContact ? 1 : 0`,
      ),
    );
  }
  wrap(
    "        for (const id of plan.eligiblePaintIds) composedFlags[id] = 1;",
    "composedFlags[id] = 1;",
    "eligible",
    emit(3, "id, composedFlags[id]", target("id")),
  );
  after(
    "          pairs.push(pair);",
    "pair-created",
    emit(
      4,
      "pair.earlierPaintId, pair.laterPaintId, pair.pixels.length, pair.success ? 1 : 0",
      pairTarget("pair"),
    ),
  );
  after(
    "              prior.success = result.preserved;",
    "native-finish",
    emit(5, "prior.earlierPaintId, prior.laterPaintId, prior.success ? 1 : 0", pairTarget("prior")),
  );
  before(
    '            if (!(error instanceof Error) || error.message !== "PDF_PIXEL_INK_NOT_VERIFIED")',
    "numeric-catch",
    emit(6, "pair.earlierPaintId, pair.laterPaintId", pairTarget("pair")),
  );
  after("            failedComposition.push(id);", "flag-cleared", emit(7, "id", target("id")));
  before(
    "            failComposition(pair.earlierPaintId);",
    "pair-unsuccessful",
    emit(8, "pair.earlierPaintId, pair.laterPaintId, pair.success ? 1 : 0", pairTarget("pair")),
  );
  before(
    "          if (prior) failComposition(prior.earlierPaintId);",
    "propagation",
    emit(
      9,
      "id, prior?.earlierPaintId ?? -1, next?.laterPaintId ?? -1",
      `(${target("id")} || ${target("prior?.earlierPaintId")} || ${target("next?.laterPaintId")})`,
    ),
  );
  after(
    "                singleFillObservations.push(observation);",
    "single-selected",
    emit(
      10,
      "observation.front, observation.rear, observation.valid ? 1 : 0, observation.contributed ? 1 : 0, observation.pixels.length",
      singleTarget("observation"),
    ),
  );
  before(
    "            if (observation.valid && observation.contributed) count++;",
    "single-final",
    emit(
      11,
      "observation.front, observation.rear, observation.valid ? 1 : 0, observation.contributed ? 1 : 0",
      singleTarget("observation"),
    ),
  );
  wrap(
    "              if (observation.valid && observation.contributed)\n                singleFillProofs.set(observation.front, observation.rear);",
    "singleFillProofs.set(observation.front, observation.rear);",
    "proof-issued",
    emit(
      12,
      "observation.front, observation.rear, singleFillProofs.size",
      singleTarget("observation"),
    ),
  );
  before(
    "        if (singleFillObservations) {\n          let count = 0;",
    "proof-stage-enter",
    emit(13, "markerGroups.size, singleFillObservations?.length ?? 0, singleFillProofs ? 1 : 0"),
  );
  before(
    "        // Precharge the surviving deep copy while the sparse pool is still live:",
    "proof-stage-complete",
    emit(14, "markerGroups.size, singleFillProofs ? 1 : 0, singleFillProofs?.size ?? 0"),
  );
  before(
    "        release(paints.length * 8);\n        for (const pair of pairs) {",
    "flags-final",
    emit(
      15,
      "composedFlags?.[363] ?? -1, composedFlags?.[364] ?? -1, markerGroups.size, " +
        "singleFillProofs ? 1 : 0, singleFillProofs?.size ?? 0, glyphGroupFlags?.[363] ?? 0, glyphGroupFlags?.[364] ?? 0, compositionVisits",
    ),
  );
  before(
    "            return composedFlags?.[paintId] === 1;",
    "public-composed",
    emit(16, "paintId, composedFlags?.[paintId] ?? -1", target("paintId")),
  );
  const composed =
    "                  ((!row.verified || row.disturbedAt !== null) &&\n                    glyphGroupFlags?.[row.source.paintId] === 1);";
  after(
    composed,
    "marker-composed",
    emit(17, "row.paintId, row.disturbedAt ?? -1, composed ? 1 : 0", target("row.paintId")),
  );
  edits.sort((a, b) => b.at - a.at || b.order - a.order);
  let code = source;
  const insertions = [];
  for (const edit of edits) {
    assert.equal(code.includes(edit.text), false);
    code = code.slice(0, edit.at) + edit.text + code.slice(edit.at);
    insertions.push(edit.text);
  }
  validTS(code);
  let restored = code;
  for (const text of [...insertions].reverse()) {
    assert.equal(restored.split(text).length, 2, "ONE_PLAN_INSERTION");
    restored = restored.replace(text, "");
  }
  assert.equal(restored, source, "PLAN_EXACT_B8_INPUT_RECOVERY");
  return { code, insertions };
}
