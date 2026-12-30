// Public synthetic V8 frames only. No product functions or student data.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { chromium } from "playwright";
import * as diagnostic from "../../scripts/p8-parser-breakpoint-diagnostic.mjs";

let browser;
before(async () => {
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
});
const good = () => ({
  source: { kind: "text-fill" },
  verified: true,
  clipLoss: 0,
  occludedSameColor: 0,
  boundaryContact: false,
  disturbedAt: null,
});
async function inspect(input) {
  assert.equal(typeof diagnostic.markerGlyphExpression, "string", "MARKER_GLYPH_API_ABSENT");
  const context = await browser.newContext({ serviceWorkers: "block" });
  let session, timer, evaluated, failure, frameName;
  try {
    const page = await context.newPage();
    await page.route("**/*", (r) => r.abort());
    session = await context.newCDPSession(page);
    await session.send("Debugger.enable");
    session.once("Debugger.paused", async (event) => {
      try {
        const frame = event.callFrames[1];
        frameName = frame.functionName;
        evaluated = await session.send("Debugger.evaluateOnCallFrame", {
          callFrameId: frame.callFrameId,
          expression: diagnostic.markerGlyphExpression,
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
      globalThis.__glyphTouches = 0;
      function inspectSynthetic(input) {
        const rows = [input.row];
        for (const row of rows) {
          if (input.getter)
            Object.defineProperty(row, "clipLoss", {
              get() {
                if (input.getter === "side-effect") globalThis.__glyphTouches++;
                return 1;
              },
            });
          const composed = input.composed;
          const reply = (status, reason) => {
            debugger;
            return { status, reason };
          };
          const value = reply("refuse", "glyph-contribution-not-verified");
          return {
            resumed: value.status === "refuse",
            composed,
            rowExists: row !== undefined,
            touches: globalThis.__glyphTouches,
          };
        }
      }
      return inspectSynthetic(input);
    }, input);
    const result = await Promise.race([
      execution,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("SYNTHETIC_GLYPH_TIMEOUT")), 8000);
      }),
    ]);
    assert.equal(failure, undefined);
    assert.equal(frameName, "inspectSynthetic");
    assert.equal(result.resumed, true);
    assert.equal(result.touches, 0);
    return evaluated;
  } finally {
    clearTimeout(timer);
    await session?.detach();
    await context.close();
  }
}

test(
  "marker glyph V8: every mask is read from caller block scope",
  { timeout: 60000 },
  async () => {
    for (let mask = 0; mask < 32; mask++) {
      const row = good();
      row.verified = !(mask & 1);
      row.clipLoss = mask & 2 ? 2 : 0;
      row.occludedSameColor = mask & 4 ? 3 : 0;
      row.boundaryContact = !!(mask & 8);
      row.disturbedAt = mask & 16 ? 0 : null;
      const r = await inspect({ row, composed: false });
      assert.equal(r.exceptionDetails, undefined);
      assert.equal(r.result.value, mask);
    }
  },
);
test("marker glyph V8: composed suppresses only unverified and disturbed", async () => {
  const r = await inspect({
    row: {
      ...good(),
      verified: false,
      clipLoss: 1,
      occludedSameColor: 1,
      boundaryContact: true,
      disturbedAt: 0,
    },
    composed: true,
  });
  assert.equal(r.exceptionDetails, undefined);
  assert.equal(r.result.value, 14);
});
test(
  "marker glyph V8: malformed numeric or unavailable values are unknown",
  { timeout: 30000 },
  async () => {
    for (const change of [
      { clipLoss: NaN },
      { occludedSameColor: Infinity },
      { disturbedAt: undefined },
      { verified: 0 },
      { source: null },
      { source: { kind: "geometry-fill" } },
      { clipLoss: 2 ** 53 },
      { clipLoss: -1 },
    ]) {
      const r = await inspect({ row: { ...good(), ...change }, composed: false });
      assert.equal(r.exceptionDetails, undefined);
      assert.equal(r.result.value, -1);
    }
    const r = await inspect({ row: good() });
    assert.equal(r.result.value, -1);
  },
);
test("marker glyph V8: side-effecting getter refuses without executing mutation", async () => {
  const r = await inspect({ row: good(), composed: false, getter: "side-effect" });
  assert.ok(r.exceptionDetails);
});
test("marker glyph V8: pure getter limitation, not a no-getter proof", async () => {
  const r = await inspect({ row: good(), composed: false, getter: "pure" });
  assert.equal(r.exceptionDetails, undefined);
  assert.equal(r.result.value, 2);
});
