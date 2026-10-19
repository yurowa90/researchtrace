// Astra independent proposal. These arrays are synthetic oracle inputs, not authenticated observations.
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluatePixelProvenance } from "../lib/trace/record-extract/pixel-provenance.ts";

const W = [255, 255, 255, 255],
  K = [0, 0, 0, 255],
  G = [128, 128, 128, 255];
function fixture(steps) {
  const width = 3,
    height = 1;
  let frame = [...W, ...W, ...W];
  const initialRGBA = frame.slice(),
    manifest = [];
  const events = steps.map((s, paintId) => {
    const kind = s.kind ?? "text-fill";
    const source = {
      paintId,
      operatorOrder: paintId,
      callOrdinal: 0,
      kind,
      glyphOrdinal: kind.startsWith("text") ? paintId : null,
    };
    manifest.push({ ...source });
    const beforeRGBA = frame.slice(),
      support = s.support ?? [1],
      clipped = s.clipped ?? support;
    for (const pixel of clipped) frame.splice(pixel * 4, 4, ...(s.color ?? K));
    return {
      source,
      support: [...support],
      clipped: [...clipped],
      beforeRGBA,
      afterRGBA: frame.slice(),
      boundaryContact: s.boundaryContact ?? false,
      outsidePage: "unknown",
      opaqueOverwritePixels: [...(s.opaqueOverwritePixels ?? [])],
      fullyClearedPixels: [...(s.fullyClearedPixels ?? [])],
    };
  });
  return { width, height, initialRGBA, manifest, events };
}
const evaluate = (steps) => evaluatePixelProvenance(fixture(steps)).paints;
const whiteOverwrite = (support = [1]) => ({
  kind: "geometry-fill",
  color: W,
  support,
  opaqueOverwritePixels: support,
});

test("clean glyph is admitted but entirely unchanged text adds no observed contribution", () => {
  const input = fixture([{}, {}]);
  assert.notDeepEqual(input.events[0].beforeRGBA, input.events[0].afterRGBA);
  assert.deepEqual(input.events[1].beforeRGBA, input.events[1].afterRGBA);
  const p = evaluatePixelProvenance(input).paints;
  assert.equal(p[0].verified, true);
  assert.equal(p[1].verified, false);
  assert.equal(p[0].disturbedAt, null);
});
test("unchanged white text on explicit white initial pixels has no observed contribution", () => {
  const input = fixture([{ color: W }]);
  assert.deepEqual(input.events[0].beforeRGBA, input.events[0].afterRGBA);
  assert.equal(evaluatePixelProvenance(input).paints[0].verified, false);
});
test("partly shared same-colour text remains valid when another support pixel actually changes", () => {
  const input = fixture([
    { support: [0], color: G },
    { support: [0, 1], color: G },
  ]);
  const second = input.events[1];
  assert.deepEqual(second.beforeRGBA.slice(0, 4), second.afterRGBA.slice(0, 4));
  assert.deepEqual(second.beforeRGBA.slice(4, 8), W);
  assert.deepEqual(second.afterRGBA.slice(4, 8), G);
  const p = evaluatePixelProvenance(input).paints;
  assert.equal(p[0].verified, true);
  assert.equal(p[1].verified, true);
  assert.equal(p[0].disturbedAt, null);
  assert.equal(p[1].occludedSameColor, 0);
});
test("nontext origin survives text-to-text same-colour sharing", () => {
  const p = evaluate([{ kind: "geometry-fill" }, {}, {}]);
  for (const i of [1, 2]) {
    assert.equal(p[i].verified, false);
    assert.ok(p[i].occludedSameColor > 0);
  }
});
test("changed pixels do not hide unchanged same-colour contamination", () => {
  const p = evaluate([{ kind: "geometry-fill", support: [1] }, { support: [1, 2] }]);
  assert.equal(p[1].verified, false);
  assert.ok(p[1].occludedSameColor > 0);
});
test("erasure then redraw never revives the first glyph", () => {
  const p = evaluate([{}, whiteOverwrite(), { opaqueOverwritePixels: [1] }]);
  assert.equal(p[0].verified, false);
  assert.equal(p[0].disturbedAt, 1);
  assert.equal(p[2].verified, true);
});
test("disturbance keeps the first responsible paint id", () => {
  const p = evaluate([{}, { kind: "geometry-fill", color: G }, whiteOverwrite(), {}]);
  assert.equal(p[0].disturbedAt, 1);
  assert.equal(p[0].verified, false);
});
test("opaque replacement ends current nontext origin not old history", () => {
  const p = evaluate([
    { kind: "geometry-fill" },
    {},
    whiteOverwrite(),
    { opaqueOverwritePixels: [1] },
  ]);
  assert.equal(p[1].verified, false);
  assert.equal(p[1].disturbedAt, 2);
  assert.equal(p[3].verified, true);
});
test("origin lifetime is pixel local", () => {
  const p = evaluate([
    { kind: "geometry-fill", support: [0, 1] },
    whiteOverwrite([0]),
    { support: [0], opaqueOverwritePixels: [0] },
    { support: [1] },
  ]);
  assert.equal(p[2].verified, true);
  assert.equal(p[3].verified, false);
});
test("clip loss inside D blocks the glyph", () => {
  const p = evaluate([{ support: [0, 1], clipped: [1] }]);
  assert.equal(p[0].clipLoss, 1);
  assert.equal(p[0].verified, false);
});
test("fully clipped paint is not a registered blank", () => {
  const p = evaluate([{ support: [1], clipped: [] }]);
  assert.equal(p[0].clipLoss, 1);
  assert.equal(p[0].verified, false);
});
test("finite page boundary retains unknown outside and can be verified", () => {
  const p = evaluate([{ support: [0], boundaryContact: true }]);
  assert.equal(p[0].boundaryContact, true);
  assert.equal(p[0].outsidePage, "unknown");
  assert.equal(p[0].clipLoss, 0);
  assert.equal(p[0].verified, true);
});
for (const field of ["paintId", "operatorOrder", "callOrdinal", "glyphOrdinal"])
  test(`source join rejects mismatched ${field}`, () => {
    const input = fixture([{}]);
    input.events[0].source[field]++;
    assert.throws(() => evaluatePixelProvenance(input));
  });
test("source join rejects mismatched kind", () => {
  const input = fixture([{}]);
  input.events[0].source.kind = "text-stroke";
  assert.throws(() => evaluatePixelProvenance(input));
});
const mutations = [
  (i) => i.events.pop(),
  (i) => i.events.push(structuredClone(i.events[0])),
  (i) => i.events.reverse(),
  (i) => {
    i.events[1].beforeRGBA[0] = 7;
  },
  (i) => {
    i.events[0].afterRGBA[0] = 7;
  },
  (i) => {
    i.events[0].support = [i.width * i.height];
  },
  (i) => {
    i.events[0].clipped = [0, 1];
  },
  (i) => {
    i.events[0].outsidePage = 0;
  },
];
for (const [index, mutate] of mutations.entries())
  test(`invalid observation sequence ${index}`, () => {
    const input = fixture([{}, {}]);
    mutate(input);
    assert.throws(() => evaluatePixelProvenance(input));
  });
const NEAR_WHITE = [254, 254, 254, 255];
function replacementCase(proven) {
  return fixture([
    { kind: "geometry-fill", color: NEAR_WHITE, opaqueOverwritePixels: [1] },
    { color: NEAR_WHITE, opaqueOverwritePixels: [1] },
    { kind: "geometry-fill", color: W, opaqueOverwritePixels: proven ? [1] : [] },
  ]);
}
test("same before after RGBA cannot certify complete overwrite", () => {
  const uncertain = replacementCase(false),
    proven = replacementCase(true);
  assert.deepEqual(
    uncertain.events.map((e) => [e.beforeRGBA, e.afterRGBA]),
    proven.events.map((e) => [e.beforeRGBA, e.afterRGBA]),
  );
  const a = evaluatePixelProvenance(uncertain),
    b = evaluatePixelProvenance(proven);
  assert.deepEqual(a.currentOrigins(1), [0, 1, 2]);
  assert.deepEqual(b.currentOrigins(1), [2]);
  for (const result of [a, b]) {
    assert.equal(result.paints[1].verified, false);
    assert.equal(result.paints[1].disturbedAt, 2);
  }
});
test("omitted overwrite sideband means no proof", () => {
  const input = replacementCase(false);
  delete input.events[2].opaqueOverwritePixels;
  assert.deepEqual(evaluatePixelProvenance(input).currentOrigins(1), [0, 1, 2]);
});
test("same-colour opaque text cannot launder nontext origin", () => {
  const input = fixture([
    { kind: "geometry-fill", opaqueOverwritePixels: [1] },
    { opaqueOverwritePixels: [1] },
    { opaqueOverwritePixels: [1] },
  ]);
  const result = evaluatePixelProvenance(input);
  assert.deepEqual(result.currentOrigins(1), [0, 1, 2]);
  assert.equal(result.paints[1].verified, false);
  assert.equal(result.paints[2].verified, false);
});
test("proved replacement affects only its named pixel", () => {
  const input = fixture([
    { kind: "geometry-fill", color: NEAR_WHITE, support: [0, 1], opaqueOverwritePixels: [0, 1] },
    { kind: "geometry-fill", color: W, support: [0, 1], opaqueOverwritePixels: [0] },
  ]);
  const r = evaluatePixelProvenance(input);
  assert.deepEqual(r.currentOrigins(0), [1]);
  assert.deepEqual(r.currentOrigins(1), [0, 1]);
});
test("proof outside clipped support is rejected", () => {
  const input = replacementCase(true);
  input.events[2].opaqueOverwritePixels = [0, 1];
  assert.throws(() => evaluatePixelProvenance(input));
});
test("proved replacement and redraw preserve earlier damage latch", () => {
  const input = fixture([
    { opaqueOverwritePixels: [1] },
    whiteOverwrite(),
    { opaqueOverwritePixels: [1] },
  ]);
  const r = evaluatePixelProvenance(input);
  assert.equal(r.paints[0].disturbedAt, 1);
  assert.equal(r.paints[0].verified, false);
  assert.equal(r.paints[2].verified, true);
  assert.deepEqual(r.currentOrigins(1), [2]);
});
test("proved complete clear ends current origins without repairing history", () => {
  const input = fixture([
    { opaqueOverwritePixels: [1] },
    { kind: "clear", color: [0, 0, 0, 0], fullyClearedPixels: [1] },
  ]);
  const r = evaluatePixelProvenance(input);
  assert.deepEqual(r.currentOrigins(1), []);
  assert.equal(r.paints[0].disturbedAt, 1);
  assert.equal(r.paints[0].verified, false);
});
test("partial clear without proof retains conservative nontext origins", () => {
  const input = fixture([{ kind: "geometry-fill" }, { kind: "clear", color: [0, 0, 0, 128] }]);
  assert.ok(evaluatePixelProvenance(input).currentOrigins(1).includes(0));
});
test("clear proof requires clear kind and a transparent result", () => {
  const wrongKind = fixture([{ kind: "geometry-fill", fullyClearedPixels: [1] }]);
  const opaqueResult = fixture([{ kind: "clear", color: K, fullyClearedPixels: [1] }]);
  assert.throws(() => evaluatePixelProvenance(wrongKind));
  assert.throws(() => evaluatePixelProvenance(opaqueResult));
});
test("opaque overwrite proof requires opaque result and cannot describe clear", () => {
  const transparent = fixture([{ color: [0, 0, 0, 0], opaqueOverwritePixels: [1] }]);
  const clear = fixture([{ kind: "clear", opaqueOverwritePixels: [1] }]);
  assert.throws(() => evaluatePixelProvenance(transparent));
  assert.throws(() => evaluatePixelProvenance(clear));
});
test("partial AA text over nontext stays unverified despite changed RGBA", () => {
  const r = evaluatePixelProvenance(fixture([{ kind: "geometry-fill" }, { color: G }]));
  assert.deepEqual(r.currentOrigins(1), [0, 1]);
  assert.equal(r.paints[1].verified, false);
});
test("proved full different-colour text overwrite may replace nontext", () => {
  const r = evaluatePixelProvenance(
    fixture([{ kind: "geometry-fill" }, { color: G, opaqueOverwritePixels: [1] }]),
  );
  assert.deepEqual(r.currentOrigins(1), [1]);
  assert.equal(r.paints[1].verified, true);
});
test("unknown source kinds are refused even if manifest and event agree", () => {
  assert.throws(
    () =>
      evaluatePixelProvenance(
        fixture([{ kind: "arbitrary-unsupported-operation", opaqueOverwritePixels: [1] }]),
      ),
    /PDF_PIXEL_PROVENANCE_NOT_VERIFIED/,
  );
});
test("returned provenance does not retain mutable caller data", () => {
  const input = fixture([{ kind: "geometry-fill" }, {}]);
  const r = evaluatePixelProvenance(input);
  input.manifest[0].paintId = 99;
  input.events[0].source.paintId = 99;
  input.events[0].afterRGBA.fill(0);
  input.events[1].support.length = 0;
  const first = r.currentOrigins(1);
  first.length = 0;
  assert.deepEqual(r.currentOrigins(1), [0, 1]);
  assert.equal(r.paints[1].verified, false);
  assert.equal(r.paints[0].source.paintId, 0);
});
