// Public synthetic paused frames only; no student PDF or application state.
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

async function inspect(expression, input) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  let session, timer, evaluated, failure;
  try {
    const page = await context.newPage();
    await page.route("**/*", (r) => r.abort());
    session = await context.newCDPSession(page);
    await session.send("Debugger.enable");
    session.once("Debugger.paused", async (event) => {
      try {
        evaluated = await session.send("Debugger.evaluateOnCallFrame", {
          callFrameId: event.callFrames[0].callFrameId,
          expression,
          returnByValue: true,
          throwOnSideEffect: true,
          silent: true,
        });
      } catch (error) {
        failure = error;
      } finally {
        await session.send("Debugger.resume");
      }
    });
    const execution = page.evaluate((input) => {
      globalThis.__causeTouches = 0;
      globalThis.__causeCalls = 0;
      if (input.kind === "reply") {
        const reply = (status, reason) => {
          debugger;
          return Object.freeze({
            get status() {
              globalThis.__causeTouches++;
              return status;
            },
            get reason() {
              globalThis.__causeTouches++;
              return reason;
            },
          });
        };
        const argument = () => {
          globalThis.__causeCalls++;
          return input.reason;
        };
        const result = reply(input.status, argument());
        // Keep returned getters unobserved. Their invocation is not a diagnostic.
        return {
          resumed: typeof result === "object",
          touches: globalThis.__causeTouches,
          calls: globalThis.__causeCalls,
        };
      }
      let sourceText = input.sourceText;
      const text = { visible: input.visible, bbox: input.bbox };
      if (input.getter)
        Object.defineProperty(text, "bbox", {
          get() {
            if (input.getter === "side-effect") globalThis.__causeTouches++;
            return input.bbox;
          },
        });
      // These locals are live after the pause, just as the original break site.
      debugger;
      return {
        resumed: typeof text === "object" && sourceText === input.sourceText,
        touches: globalThis.__causeTouches,
        calls: 0,
      };
    }, input);
    const result = await Promise.race([
      execution,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("SYNTHETIC_CAUSE_TIMEOUT")), 8000);
      }),
    ]);
    assert.equal(failure, undefined);
    assert.equal(result.resumed, true);
    assert.equal(result.touches, 0);
    return { result, evaluated };
  } finally {
    clearTimeout(timer);
    await session?.detach();
    await context.close();
  }
}

for (const [name, input, expected] of [
  ["hidden non-page", { visible: false, bbox: [0.1, 0.2, 0.3, 0.4] }, 0],
  ["hidden page-shaped", { visible: false, bbox: [0, 0, 1, 1] }, 1],
  ["visible non-page", { visible: true, bbox: [0.1, 0.2, 0.3, 0.4] }, 2],
  ["visible page-shaped", { visible: true, bbox: [0, 0, 1, 1] }, 3],
  ["false flag", { visible: true, bbox: [0, 0, 1, 1], sourceText: false }, -1],
  ["malformed bbox", { visible: true, bbox: [0, 0, 1] }, -1],
  ["pure getter limitation", { visible: true, bbox: [0, 0, 1, 1], getter: "pure" }, 3],
])
  test(`marker cause V8 text ${name}`, { timeout: 15000 }, async () => {
    assert.equal(typeof diagnostic.markerTextExpression, "string", "MARKER_CAUSE_NOT_IMPLEMENTED");
    const { evaluated } = await inspect(diagnostic.markerTextExpression, {
      kind: "text",
      sourceText: true,
      ...input,
    });
    assert.equal(evaluated.exceptionDetails, undefined);
    assert.equal(evaluated.result.value, expected);
  });

test(
  "marker cause V8 text side-effecting getter is rejected without touching it",
  { timeout: 15000 },
  async () => {
    assert.equal(typeof diagnostic.markerTextExpression, "string", "MARKER_CAUSE_NOT_IMPLEMENTED");
    const { evaluated } = await inspect(diagnostic.markerTextExpression, {
      kind: "text",
      sourceText: true,
      visible: true,
      bbox: [0, 0, 1, 1],
      getter: "side-effect",
    });
    assert.ok(evaluated.exceptionDetails);
  },
);

test(
  "marker cause V8 reply enum preserves argument count and does not read result getters",
  { timeout: 60000 },
  async () => {
    assert.equal(typeof diagnostic.markerReplyExpression, "string", "MARKER_CAUSE_NOT_IMPLEMENTED");
    assert.equal(diagnostic.MARKER_CAUSE_REASONS.length, 15);
    for (const [index, reason] of diagnostic.MARKER_CAUSE_REASONS.entries()) {
      const { result, evaluated } = await inspect(diagnostic.markerReplyExpression, {
        kind: "reply",
        reason,
        status: index === 7 ? "unknown" : "refuse",
      });
      assert.equal(evaluated.exceptionDetails, undefined);
      assert.equal(evaluated.result.value, index);
      assert.equal(result.calls, 1);
    }
  },
);

test(
  "marker cause V8 reply rejects unknown reason and wrong status combination",
  { timeout: 15000 },
  async () => {
    assert.equal(typeof diagnostic.markerReplyExpression, "string", "MARKER_CAUSE_NOT_IMPLEMENTED");
    for (const [status, reason] of [
      ["refuse", "not-in-public-enum"],
      ["refuse", "native-final-reference-missing"],
      ["unknown", "actual-marker-clip"],
    ]) {
      const { result, evaluated } = await inspect(diagnostic.markerReplyExpression, {
        kind: "reply",
        status,
        reason,
      });
      assert.equal(evaluated.exceptionDetails, undefined);
      assert.equal(evaluated.result.value, -1);
      assert.equal(result.calls, 1);
    }
  },
);
