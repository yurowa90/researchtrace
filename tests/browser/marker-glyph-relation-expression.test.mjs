// Synthetic caller frames only. Coordinator runs Chromium outside sandbox.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { chromium } from "playwright";
import * as api from "../../scripts/p8-parser-breakpoint-diagnostic.mjs";

let browser;
before(async () => {
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
});
const row = (id, kind, glyph = 0, order = 10) => ({
  paintId: id,
  source: {
    paintId: id,
    kind,
    operatorOrder: order,
    glyphOrdinal: kind.startsWith("text-") ? glyph : null,
    callOrdinal: id,
  },
  verified: id !== 0,
  disturbedAt: id === 0 ? 1 : null,
  clipLoss: 0,
  occludedSameColor: 0,
  boundaryContact: false,
});
const sample = () => ({
  rows: [row(0, "text-fill"), row(1, "text-stroke")],
  index: 0,
  groups: [0, 0],
  composition: [0, 0],
});
async function inspect(input, expression = api.markerGlyphRelationExpression) {
  assert.equal(typeof expression, "string", "RELATION_API_ABSENT");
  const context = await browser.newContext({ serviceWorkers: "block" });
  let session, timer, evaluated, failure;
  try {
    const page = await context.newPage();
    await page.route("**/*", (r) => r.abort());
    session = await context.newCDPSession(page);
    await session.send("Debugger.enable");
    session.once("Debugger.paused", async (event) => {
      try {
        assert.equal(event.callFrames[1].functionName, "inspectSyntheticRelation");
        evaluated = await session.send("Debugger.evaluateOnCallFrame", {
          callFrameId: event.callFrames[1].callFrameId,
          expression,
          returnByValue: true,
          throwOnSideEffect: true,
          silent: true,
        });
      } catch (e) {
        failure = e;
      } finally {
        await session.send("Debugger.resume");
      }
    });
    const execution = page.evaluate((input) => {
      globalThis.__relationTouches = 0;
      function inspectSyntheticRelation(input) {
        const assessments = input.rows.map((value) => {
          const copy = { ...value, source: { ...value.source } };
          if (input.getter && value.paintId === 0)
            Object.defineProperty(copy, "disturbedAt", {
              get() {
                if (input.getter === "effect") globalThis.__relationTouches++;
                return 1;
              },
            });
          Object.freeze(copy.source);
          return Object.freeze(copy);
        });
        Object.freeze(assessments);
        let composedFlags =
          input.composition === null ? undefined : new Uint8Array(input.composition);
        let glyphGroupFlags = input.groups === null ? undefined : new Uint8Array(input.groups);
        const selected = input.detached
          ? { ...assessments[input.index] }
          : assessments[input.index];
        for (const row of [selected]) {
          const composed =
            (row.source.kind === "text-fill" && composedFlags?.[row.paintId] === 1) ||
            ((!row.verified || row.disturbedAt !== null) &&
              glyphGroupFlags?.[row.source.paintId] === 1);
          const reply = () => {
            debugger;
            return true;
          };
          const resumed = reply();
          return {
            resumed,
            composed,
            rows: assessments.length,
            touches: globalThis.__relationTouches,
          };
        }
      }
      return inspectSyntheticRelation(input);
    }, input);
    const result = await Promise.race([
      execution,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("PUBLIC_RELATION_TIMEOUT")), 8000);
      }),
    ]);
    assert.equal(failure, undefined);
    assert.equal(result.resumed, true);
    assert.equal(result.touches, 0);
    return evaluated;
  } finally {
    clearTimeout(timer);
    await session?.detach();
    await context.close();
  }
}

test("relation V8 prerequisite: retained Uint8Array index is call-free readable", async () => {
  const value = await inspect(
    sample(),
    "composedFlags[row.paintId]+glyphGroupFlags[row.source.paintId]",
  );
  assert.equal(value.exceptionDetails, undefined);
  assert.equal(value.result.value, 0);
});
test("relation V8: exact self stroke and absent flags", async () => {
  for (const [groups, composition, expected] of [
    [[0, 0], [0, 0], 106],
    [null, null, 102],
  ]) {
    const value = await inspect({ ...sample(), groups, composition });
    assert.equal(value.exceptionDetails, undefined);
    assert.equal(value.result.value, expected);
  }
});
test("relation V8: each disturber kind follows independent mixed radix", async () => {
  for (const [kind, glyph, dc, pair] of [
    ["text-fill", 0, 0, 0],
    ["text-stroke", 0, 1, 1],
    ["text-fill", 1, 2, 0],
    ["text-stroke", 1, 3, 0],
    ["geometry-fill", null, 4, 0],
    ["geometry-stroke", null, 5, 0],
    ["image", null, 6, 0],
  ]) {
    const s = sample();
    s.rows[1] = row(1, kind, glyph);
    const value = await inspect(s);
    assert.equal(value.exceptionDetails, undefined);
    assert.equal(value.result.value, ((((0 * 2 + pair) * 7 + dc) * 2 + 1) * 2 + 1) * 3 + 1);
  }
});
test("relation V8: invalid source identities and contradictory flags fail closed", async () => {
  const cases = [];
  for (const disturbedAt of [-1, 0, 2, 2 ** 53]) {
    const s = sample();
    s.rows[0].disturbedAt = disturbedAt;
    cases.push(s);
  }
  {
    const s = sample();
    s.rows[1].source.paintId = 0;
    cases.push(s);
  }
  {
    const s = sample();
    s.rows[1].source.kind = "future-kind";
    cases.push(s);
  }
  {
    const s = sample();
    s.rows[0].clipLoss = 1;
    cases.push(s);
  }
  cases.push(
    { ...sample(), detached: true },
    { ...sample(), groups: [1, 0] },
    { ...sample(), composition: [1, 0] },
    { ...sample(), groups: [] },
  );
  for (const s of cases) {
    const value = await inspect(s);
    assert.equal(value.exceptionDetails, undefined);
    assert.equal(value.result.value, -1);
  }
});
test("relation V8: unavailable variables are not valid observations", async () => {
  const value = await inspect(sample(), "notCapturedSourceSlots");
  assert.ok(value.exceptionDetails);
});
test("relation V8: side-effecting getter is blocked; pure getter remains a limitation", async () => {
  // Install getter on a field read only by the relation expression, not composed.
  const bad = await inspect({ ...sample(), getter: "effect" });
  assert.ok(bad.exceptionDetails);
  const pure = await inspect({ ...sample(), getter: "pure" });
  assert.equal(pure.exceptionDetails, undefined);
  assert.equal(pure.result.value, 106);
});
