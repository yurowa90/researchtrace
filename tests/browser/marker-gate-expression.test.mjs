// Test-only JavaScript frames. This is V8 side-effect behavior, not PDF parsing.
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

for (const kind of ["diagonal", "horizontal", "side-effect-getter", "pure-getter"])
  test(
    `marker enum V8 ${kind}: resume with no observation side effect`,
    { timeout: 15000 },
    async () => {
      assert.equal(
        typeof diagnostic.markerGate0Expression,
        "string",
        "MARKER_DIAGNOSTIC_NOT_IMPLEMENTED",
      );
      const context = await browser.newContext({ serviceWorkers: "block" });
      let session, timer;
      try {
        const page = await context.newPage();
        await page.route("**/*", (r) => r.abort());
        session = await context.newCDPSession(page);
        await session.send("Debugger.enable");
        let evaluation, error;
        session.once("Debugger.paused", async (e) => {
          try {
            evaluation = await session.send("Debugger.evaluateOnCallFrame", {
              callFrameId: e.callFrames[0].callFrameId,
              expression: diagnostic.markerGate0Expression,
              returnByValue: true,
              throwOnSideEffect: true,
              silent: true,
            });
          } catch (e) {
            error = e;
          } finally {
            await session.send("Debugger.resume");
          }
        });
        const execution = page.evaluate((kind) => {
          globalThis.__markerGetterTouches = 0;
          const segment = { x0: 0, y0: 0, x1: 1, y1: kind === "horizontal" ? 0 : 1 };
          if (kind === "side-effect-getter")
            Object.defineProperty(segment, "x0", {
              get() {
                globalThis.__markerGetterTouches++;
                return 0;
              },
            });
          if (kind === "pure-getter")
            Object.defineProperty(segment, "x0", {
              get() {
                return 0;
              },
            });
          const row = { segments: [segment] };
          // Keep the exact locals live without reading the getter after the pause.
          debugger;
          return { resumed: row.segments.length === 1, touches: globalThis.__markerGetterTouches };
        }, kind);
        const done = await Promise.race([
          execution,
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error("PUBLIC_CDP_TIMEOUT")), 8000);
          }),
        ]);
        assert.equal(error, undefined);
        assert.equal(done.resumed, true);
        assert.equal(done.touches, 0);
        if (kind === "side-effect-getter") assert.ok(evaluation.exceptionDetails);
        else {
          assert.equal(evaluation.exceptionDetails, undefined);
          assert.equal(evaluation.result.value, kind === "horizontal" ? 0 : 1);
        }
      } finally {
        clearTimeout(timer);
        await session?.detach();
        await context.close();
      }
    },
  );
