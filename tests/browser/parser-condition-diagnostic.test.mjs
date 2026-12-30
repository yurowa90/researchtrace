// Public pure fixtures in Chromium: exact parser-condition observations only.
// No registered ink is supplied, so this suite does not cover anchor consumers.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { readFile, realpath, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { attachParserDiagnostic } from "../../scripts/p8-parser-breakpoint-diagnostic.mjs";
import { ruledRecordFixture, ruledText } from "../fixtures/record-extract/ruled-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const parserPath = "/lib/trace/record-extract/neis-parser.ts";
const observedPath = "/lib/trace/record-extract/observed-read.ts";
const source = await readFile(resolve(root, parserPath.slice(1)), "utf8");
const observedSource = await readFile(resolve(root, observedPath.slice(1)), "utf8");
let server, browser, cache, origin, dependencyPrefix;

before(async () => {
  dependencyPrefix = "/@fs" + (await realpath(resolve(root, "node_modules"))) + "/";
  cache = await mkdtemp(resolve(tmpdir(), "p8-parser-condition-"));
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
  try {
    await browser?.close();
  } finally {
    try {
      await server?.close();
    } finally {
      if (cache) await rm(cache, { recursive: true, force: true });
    }
  }
});

// Mirrors the hand-authored total geometry in trace-extract-p8-credit-total.
function fixture(kind) {
  const value = ruledRecordFixture(),
    page = value.pages[1];
  if (kind === "required" || kind === "both") {
    const selected = page.items.filter(
      (item) =>
        item.text === "4" && item.x >= 0.4 && item.x < 0.46 && item.y > 0.16 && item.y < 0.215,
    );
    assert.equal(selected.length, 1, "SYNTHETIC_CREDIT_SELECTOR");
    page.items = page.items.filter((item) => item !== selected[0]);
  }
  if (["summary-control", "summary", "both"].includes(kind)) {
    const xs = [0.04, 0.4, 0.46, 0.59, 0.65, 0.8, 0.85, 0.91, 0.96];
    for (let index = 0; index < xs.length - 1; index++) {
      const x0 = xs[index],
        x1 = xs[index + 1],
        y0 = 0.27,
        y1 = 0.29;
      page.structure.rules.push(
        { x0, y0, x1, y1: y0 },
        { x0: x1, y0, x1, y1 },
        { x0: x1, y0: y1, x1: x0, y1 },
        { x0, y0: y1, x1: x0, y1: y0 },
      );
    }
    ruledText(page, "이수학점합계", 0.046, 0.2745, 0.15, 0.011);
    if (kind === "summary-control") ruledText(page, "7", 0.406, 0.2745, 0.025, 0.011);
  }
  return value;
}

async function run(value, observe) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  let diagnostic;
  try {
    const page = await context.newPage(),
      denied = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.method() !== "GET" || url.origin !== new URL(origin).origin) {
        denied.push(url.origin + url.pathname);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Public parser boolean conditions</title>",
        });
      const allowed = [
        "/lib/trace/record-extract/",
        "/lib/trace/review-model",
        "/node_modules/",
        "/@vite/",
        "/@id/",
      ];
      if (
        url.pathname.startsWith(dependencyPrefix) ||
        allowed.some((p) => url.pathname.startsWith(p))
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    if (observe)
      diagnostic = await attachParserDiagnostic(page, {
        source,
        conditionDetails: true,
        observedSource,
      });
    await page.evaluate(async () => {
      await import("/lib/trace/record-extract/neis-parser.ts");
      await import("/lib/trace/record-extract/observed-read.ts");
    });
    if (diagnostic) {
      const [parserResponse, observedResponse] = await Promise.all([
        fetch(new URL(parserPath, origin)),
        fetch(new URL(observedPath, origin)),
      ]);
      assert.equal(parserResponse.ok, true);
      assert.equal(observedResponse.ok, true);
      await diagnostic.start({
        expectedCompiled: await parserResponse.text(),
        expectedObserved: await observedResponse.text(),
      });
    }
    const result = await page.evaluate(async (input) => {
      const { parseNativeRecord } = await import("/lib/trace/record-extract/neis-parser.ts");
      return parseNativeRecord(input.pages, input.context);
    }, value);
    await diagnostic?.stop();
    assert.deepEqual(denied, []);
    assert.deepEqual(errors, []);
    return { result, report: diagnostic?.report() };
  } finally {
    try {
      await diagnostic?.stop();
    } finally {
      await context.close();
    }
  }
}

const requiredFlags = [false, false, false, false, false, false, true];
const summaryFlags = [false, false, false, false, true];
const requiredCondition = { site: "grade-required", flags: requiredFlags };
const summaryCondition = { site: "grade-summary", flags: summaryFlags };
const continuationCodes = Array(5).fill("CONTINUATION_AMBIGUOUS");
const expectations = [
  { kind: "normal", conditions: [], codes: [], lengths: [4, 2, 7] },
  { kind: "summary-control", conditions: [], codes: [], lengths: [4, 2, 7] },
  {
    kind: "required",
    conditions: [requiredCondition],
    codes: ["NUMERIC_INVALID", ...continuationCodes],
    lengths: [2, 2, 5],
  },
  {
    kind: "summary",
    conditions: [summaryCondition],
    codes: ["NUMERIC_INVALID", "TABLE_UNRECOGNIZED", ...continuationCodes, "TABLE_UNRECOGNIZED"],
    lengths: [2, 2, 5],
  },
  {
    kind: "both",
    conditions: [
      requiredCondition,
      { site: "grade-summary", flags: [false, true, false, false, true] },
    ],
    codes: [
      "NUMERIC_INVALID",
      "NUMERIC_INVALID",
      "TABLE_UNRECOGNIZED",
      ...continuationCodes,
      "TABLE_UNRECOGNIZED",
    ],
    lengths: [2, 2, 5],
  },
];

for (const expected of expectations) {
  test(`CDP conditions ${expected.kind}: off/on/off preserves JSON and exact booleans`, async () => {
    const value = fixture(expected.kind),
      original = JSON.stringify(value);
    const offBefore = await run(value, false),
      on = await run(value, true),
      offAfter = await run(value, false);
    assert.equal(JSON.stringify(value), original);
    assert.equal(JSON.stringify(on.result), JSON.stringify(offBefore.result));
    assert.equal(JSON.stringify(offAfter.result), JSON.stringify(offBefore.result));
    for (const entry of [offBefore, on, offAfter]) {
      assert.equal(entry.result.identity, "matched");
      assert.deepEqual(
        entry.result.issues.map((issue) => issue.code),
        expected.codes,
      );
      assert.ok(entry.result.issues.every((issue) => issue.severity === "blocking"));
      assert.deepEqual(
        [
          entry.result.data.grades.length,
          entry.result.data.attendance.length,
          entry.result.data.activities.length,
        ],
        expected.lengths,
      );
    }
    const report = on.report;
    assert.equal(report.ready, true);
    assert.equal(
      report.valid,
      true,
      "Unavailable/optimized locals must fail: " + JSON.stringify(report),
    );
    assert.equal(report.stopped, true);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.conditions, expected.conditions);
    assert.equal(
      report.sites
        .filter((site) => site.id.startsWith("issue:"))
        .reduce((sum, site) => sum + site.count, 0),
      expected.codes.length,
    );
    assert.equal(
      report.sites
        .filter((site) => site.id.startsWith("fail:"))
        .reduce((sum, site) => sum + site.count, 0),
      0,
    );
    assert.deepEqual(report.snapshots, []);
    assert.ok(Array.isArray(report.anchorSites));
    for (const entry of report.anchorSites) {
      assert.ok(["no-paint", "source-binding", "paint-status", "hazard"].includes(entry.reason));
      assert.equal(entry.count, 0, "Pure fixtures do not exercise registered anchor consumers");
    }
    for (const entry of report.conditions)
      assert.ok(entry.flags.every((flag) => typeof flag === "boolean"));
    assert.equal(offBefore.report, undefined);
    assert.equal(offAfter.report, undefined);
  });
}
