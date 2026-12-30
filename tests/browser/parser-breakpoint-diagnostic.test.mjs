import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import {
  attachParserDiagnostic,
  parserPlan,
} from "../../scripts/p8-parser-breakpoint-diagnostic.mjs";
import { ruledRecordFixture } from "../fixtures/record-extract/ruled-corpus.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url));
const source = await readFile(resolve(root, "lib/trace/record-extract/neis-parser.ts"), "utf8");
let server, browser, cache, origin;
before(async () => {
  cache = await mkdtemp(resolve(tmpdir(), "p8-parser-diagnostic-"));
  server = await createServer({
    configFile: false,
    envDir: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
});
async function run(fixture, observed, maxEvents = 2000, fault = null) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  let diagnostic;
  try {
    await page.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin !== new URL(origin).origin || req.method() !== "GET") return route.abort();
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Synthetic parser diagnostic</title>",
        });
      return route.continue();
    });
    await page.goto(origin);
    if (observed) {
      const original = context.newCDPSession.bind(context);
      context.newCDPSession = async (...args) => {
        const session = await original(...args),
          send = session.send.bind(session);
        let injected = false;
        session.send = async (method, params) => {
          if (!injected && method === fault) {
            injected = true;
            throw new Error("SYNTHETIC_PROTOCOL_FAULT");
          }
          const response = await send(method, params);
          if (
            ["bad-location", "out-of-range"].includes(fault) &&
            method === "Debugger.setBreakpoint"
          )
            response.actualLocation = {
              ...response.actualLocation,
              lineNumber: 0,
              columnNumber: fault === "out-of-range" ? 1e9 : 0,
            };
          return response;
        };
        return session;
      };
      diagnostic = await attachParserDiagnostic(page, { source, maxEvents });
    }
    await page.evaluate(async () => {
      window.parse = (await import("/lib/trace/record-extract/neis-parser.ts")).parseNativeRecord;
    });
    const expectedCompiled = await (
      await fetch(new URL("/lib/trace/record-extract/neis-parser.ts", origin))
    ).text();
    await diagnostic?.start({
      expectedCompiled:
        fault === "tampered-code" ? expectedCompiled + "\nvoid 0;" : expectedCompiled,
    });
    const result = await page.evaluate((f) => window.parse(f.pages, f.context), fixture);
    await diagnostic?.stop();
    return { result, report: diagnostic?.report() };
  } finally {
    await diagnostic?.stop();
    await context.close();
  }
}

test("public parser site plan identifies both entries, direct reset and exact call counts", () => {
  const p = parserPlan(source);
  assert.deepEqual(
    p.entries.map((e) => e.kind),
    ["issue", "fail", "reset"],
  );
  assert.equal(p.calls.filter((c) => c.kind === "issue").length, 54);
  assert.equal(p.calls.filter((c) => c.kind === "fail").length, 36);
});

for (const variant of ["normal", "numeric", "identity", "late", "direct-reset"])
  test(`CDP ${variant}: off/on/off full result equality and numeric-only site evidence`, async () => {
    const fixture = ruledRecordFixture();
    if (variant === "numeric") fixture.pages[0].items.find((i) => i.text === "190").text = "401";
    if (variant === "identity")
      fixture.pages[1].items.find((i) => i.text === "합성학생가").text = "합성학생나";
    if (variant === "late") {
      fixture.pages[1].structure.textPaints = [
        { bbox: [0.046, 0.63, 0.72, 0.011], order: 10, visible: false },
      ];
      fixture.pages[1].structure.hazards = [
        { bbox: [0.046, 0.63, 0.72, 0.011], reason: "hidden_text" },
      ];
    }
    if (variant === "direct-reset")
      fixture.pages[1].items.find((i) => i.text === "결론: 결과를 설명함.").text =
        "결론: " + "가".repeat(20001);
    const before = await run(fixture, false),
      observed = await run(fixture, true),
      afterRun = await run(fixture, false);
    assert.deepEqual(observed.result, before.result);
    assert.deepEqual(afterRun.result, before.result);
    const report = observed.report;
    assert.equal(report.ready, true);
    assert.equal(report.valid, true, JSON.stringify(report));
    assert.equal(report.stopped, true);
    assert.deepEqual(report.errors, []);
    assert.equal(
      report.sites.filter((s) => s.id.startsWith("issue:")).reduce((n, s) => n + s.count, 0),
      observed.result.issues.length,
    );
    if (variant === "normal") assert.equal(report.events, 0);
    if (variant === "late") {
      assert.deepEqual(
        report.snapshots.map((s) => s.counts),
        [[4, 2, 7]],
      );
      assert.equal(report.sites.find((s) => s.id.startsWith("fail:")).line, 1852);
    }
    if (variant === "identity")
      assert.deepEqual(
        report.snapshots.map((s) => s.counts),
        [[0, 0, 0]],
      );
    if (variant === "direct-reset")
      assert.deepEqual(
        report.snapshots.map((s) => s.counts),
        [
          [4, 2, 7],
          [0, 0, 0],
        ],
      );
    if (variant === "numeric") assert.ok(report.sites.some((s) => s.code === "NUMERIC_INVALID"));
    assert.equal(JSON.stringify(report).includes("합성학생"), false);
  });

test("diagnostic event exhaustion resumes and preserves the parser result", async () => {
  const fixture = ruledRecordFixture();
  fixture.pages[1].items.find((i) => i.text === "합성학생가").text = "합성학생나";
  const reference = await run(fixture, false),
    observed = await run(fixture, true, 1);
  assert.deepEqual(observed.result, reference.result);
  assert.equal(observed.report.valid, false);
  assert.deepEqual(observed.report.errors, ["EVENT_LIMIT"]);
  assert.equal(observed.report.stopped, true);
});

for (const fault of ["Debugger.resume", "Debugger.evaluateOnCallFrame"])
  test(
    `diagnostic ${fault} failure restores execution without changing result`,
    { timeout: 15000 },
    async () => {
      const fixture = ruledRecordFixture();
      fixture.context.expectedIdentity.grade = 0;
      const before = await run(fixture, false),
        observed = await run(fixture, true, 2000, fault);
      assert.deepEqual(observed.result, before.result);
      assert.equal(observed.report.valid, false);
      assert.equal(observed.report.stopped, true);
      assert.deepEqual(observed.report.errors, [
        fault === "Debugger.resume" ? "RESUME_FAILED" : "OBSERVATION_INVALID",
      ]);
    },
  );
for (const fault of ["bad-location", "out-of-range", "tampered-code"])
  test(
    `diagnostic rejects ${fault} before parser and closes session`,
    { timeout: 15000 },
    async () => {
      await assert.rejects(
        run(ruledRecordFixture(), true, 2000, fault),
        /PARSER_DIAGNOSTIC_PREMISE/,
      );
      const after = await run(ruledRecordFixture(), false);
      assert.equal(after.result.issues.length, 0);
    },
  );

test("checked public source offsets reject invalid coordinates before TypeScript internals", () => {
  const plan = parserPlan(source),
    lines = source.split("\n");
  for (const value of [
    { lineNumber: 0, columnNumber: 1e9 },
    { lineNumber: 0, columnNumber: lines[0].length + 2 },
    { lineNumber: lines.length, columnNumber: 0 },
    { lineNumber: -1, columnNumber: 0 },
    { lineNumber: 0, columnNumber: 0.5 },
    {},
  ])
    assert.throws(() => plan.offset(value), /PARSER_DIAGNOSTIC_PREMISE/);
  assert.equal(
    plan.offset({ lineNumber: lines.length - 1, columnNumber: lines.at(-1).length }),
    source.length,
  );
});
