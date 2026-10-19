// Independent public pretests. Requires the generated PDFs; never skips a
// missing fixture. Publishing geometry alone must NOT satisfy these contracts.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, mkdir, rm, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { CANARIES } from "../fixtures/record-extract/corpus.mjs";
import {
  EXPECTED_GRADES,
  EXPECTED_RAW,
  protectedPixelFilename,
  protectedPixelFixture,
} from "../fixtures/record-extract/protected-pixel-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const parserFile = resolve(root, "lib/trace/record-extract/neis-parser.ts");
const readerFile = resolve(root, "lib/trace/record-extract/observed-read.ts");
function replaceOnce(source, needle, replacement) {
  assert.equal(source.split(needle).length, 2, `public observer anchor changed: ${needle}`);
  return source.replace(needle, replacement);
}

// Server-only observational hooks. They invoke the ORIGINAL predicate exactly
// once and retain its return/throw. No registry entry, pixel query, assessment,
// geometry row, or acceptance decision is manufactured by instrumentation.
const routeHelper = `
function __publicPixelRoute(route, page, run) {
  const trace = globalThis.__PUBLIC_PIXEL_PARSER_TRACE__;
  if (!trace) return run();
  const previous = trace.active;
  const record = { route, page, start: trace.calls.length, outcome: null };
  trace.runs.push(record);
  trace.active = route;
  try {
    const result = run();
    record.outcome = route === "body" ? result?.kind === "explicit-empty" : result;
    return result;
  } catch (error) {
    record.threw = true;
    throw error;
  } finally {
    record.end = trace.calls.length;
    trace.active = previous;
  }
}
`;
const noteHelper = `
function __publicPixelNote(kind, page, rows) {
  const trace = globalThis.__PUBLIC_PIXEL_PARSER_TRACE__;
  if (trace) trace.calls.push({
    kind, page, route: trace.active,
    rows: rows.map(row => kind === "geometry" ? {
      paintId: row.paintId, operatorOrder: row.operatorOrder,
      callOrdinal: row.callOrdinal,
      segments: row.segments.map(segment => ({ ...segment })),
    } : {
      paintId: row.paintId, source: { ...row.source },
      verified: row.verified, clipLoss: row.clipLoss,
      occludedSameColor: row.occludedSameColor, disturbedAt: row.disturbedAt,
    }),
  });
  return rows;
}
`;
const observationPlugin = {
  name: "public-protected-pixel-consumption",
  enforce: "pre",
  transform(source, id) {
    const file = id.split("?")[0];
    if (file === parserFile) {
      source = replaceOnce(
        source,
        "      end: Position,\n    ) => {",
        '      end: Position,\n    ) => __publicPixelRoute("body", header.page, () => {',
      );
      source = replaceOnce(
        source,
        "    };\n    for (const header of gradeHeaders)",
        "    });\n    for (const header of gradeHeaders)",
      );
      const start = "          const markedBlank =";
      const end = "\n          if (\n            !courses.length";
      assert.equal(source.split(start).length, 2);
      const at = source.indexOf(start);
      const stop = source.indexOf(end, at);
      assert.ok(stop > at, "summary predicate end must remain observable");
      const expression = source.slice(at + start.length, stop).trim();
      assert.ok(expression.endsWith(";"));
      source =
        source.slice(0, at) +
        `${start} __publicPixelRoute("summary", sourcePage.page, () => (\n${expression.slice(0, -1)}\n));` +
        source.slice(stop);
      source = replaceOnce(
        source,
        "const unsupportedProtectedPaint = pageInk?.hasUnsupportedProtectedPaint(permitted) ?? false;",
        'const unsupportedProtectedPaint = __publicPixelRoute("protected", page.page, () => pageInk?.hasUnsupportedProtectedPaint(permitted) ?? false);',
      );
      return { code: routeHelper + source, map: null };
    }
    if (file === readerFile) {
      source = replaceOnce(
        source,
        "return guarded(() => output.pixels.assessments);",
        'return __publicPixelNote("assessments", number, guarded(() => output.pixels.assessments));',
      );
      source = replaceOnce(
        source,
        "return guarded(() => output.pixels.geometry());",
        'return __publicPixelNote("geometry", number, guarded(() => output.pixels.geometry()));',
      );
      source = replaceOnce(
        source,
        "output.pixels.visit(rect, channel, (id) => guarded(() => callback(id)));",
        `const trace = globalThis.__PUBLIC_PIXEL_PARSER_TRACE__;
              const event = { kind: "visit", page: number, route: trace?.active ?? null,
                rect: [...rect], channel, ids: [] };
              trace?.calls.push(event);
              output.pixels.visit(rect, channel, (id) => guarded(() => {
                event.ids.push(id);
                return callback(id);
              }));`,
      );
      return { code: noteHelper + source, map: null };
    }
  },
};

let server, browser, origin, cache, dependencyPrefix;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  dependencyPrefix = "/@fs" + (await realpath(resolve(root, "node_modules"))) + "/";
  cache = await mkdtemp(resolve(root, "work/public-pixel-parser-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [observationPlugin],
    optimizeDeps: { noDiscovery: true },
    server: { host: "127.0.0.1", port: 0 },
    logLevel: "error",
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

async function readPublic(kind) {
  const page = await browser.newPage();
  const external = [],
    errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(origin).origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public protected pixel parser</title>",
      });
    const allowed = [
      "/lib/trace/record-extract/",
      "/lib/trace/review-model",
      "/trace-pdfjs/6.3.289/",
      "/tests/fixtures/record-extract/pdf/",
      "/node_modules/",
      "/@vite/",
      "/@id/",
    ];
    return url.pathname.startsWith(dependencyPrefix) ||
      allowed.some((prefix) => url.pathname.startsWith(prefix))
      ? route.continue()
      : route.abort();
  });
  try {
    await page.goto(origin);
    const value = await page.evaluate(
      async ({ name, context }) => {
        globalThis.__PUBLIC_PIXEL_PARSER_TRACE__ = { active: null, runs: [], calls: [] };
        const { createObservedRecordReader } =
          await import("/lib/trace/record-extract/observed-read.ts");
        const assets = "/trace-pdfjs/6.3.289/";
        const pdfjs = await import(assets + "pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const response = await fetch("/tests/fixtures/record-extract/pdf/" + name);
        if (!response.ok) throw Error("PUBLIC_PROTECTED_PIXEL_FIXTURE_NOT_GENERATED");
        const bytes = await response.arrayBuffer();
        context.sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("");
        const reader = createObservedRecordReader(document, pdfjs);
        const loading = pdfjs.getDocument({
          data: new Uint8Array(bytes),
          fontExtraProperties: true,
          isEvalSupported: false,
          verbosity: 0,
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          standardFontDataUrl: assets + "standard_fonts/",
          wasmUrl: assets + "wasm/",
          iccUrl: assets + "iccs/",
        });
        const renders = [],
          canvases = [],
          contexts = [];
        let result, readerError;
        try {
          const pdf = await loading.promise;
          const getPage = pdf.getPage.bind(pdf),
            wrapped = new WeakSet();
          pdf.getPage = async (number) => {
            const current = await getPage(number);
            if (!wrapped.has(current)) {
              wrapped.add(current);
              const render = current.render.bind(current);
              current.render = (options) => {
                renders.push(number);
                canvases.push(options.canvas);
                contexts.push(options.canvasContext);
                return render(options);
              };
            }
            return current;
          };
          try {
            result = await reader.read(
              pdf,
              { ...context, layoutVersion: "TRACE-auto-2" },
              new AbortController().signal,
            );
          } catch (error) {
            readerError = /^PDF_[A-Z0-9_]+$/.test(error.message)
              ? error.message
              : "UNEXPECTED_PUBLIC_READER_ERROR";
          }
          await reader.destroy();
          return {
            result,
            readerError,
            context,
            renders,
            trace: globalThis.__PUBLIC_PIXEL_PARSER_TRACE__,
            released: canvases.every((canvas) => canvas.width === 0 && canvas.height === 0),
            restored: contexts.every((ctx) =>
              ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
                (key) => !Object.hasOwn(ctx, key),
              ),
            ),
          };
        } finally {
          await reader.destroy();
          await loading.destroy();
          delete globalThis.__PUBLIC_PIXEL_PARSER_TRACE__;
        }
      },
      {
        name: protectedPixelFilename(kind),
        context: { ...protectedPixelFixture().context, extractorVersion: "TRACE-extract-2" },
      },
    );
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    assert.equal(
      value.readerError,
      undefined,
      "renderer/source/clip failure is NOT parser rejection evidence",
    );
    assert.deepEqual(value.renders, [1, 1, 2, 2, 3, 3]);
    assert.equal(value.released, true);
    assert.equal(value.restored, true);
    assert.equal(value.result.identity, "matched");
    for (const canary of Object.values(CANARIES))
      assert.equal(JSON.stringify(value.result).includes(canary), false);
    return value;
  } finally {
    await page.close();
  }
}

function assertConsumption(value, route, expectedOutcome) {
  const run = value.trace.runs.find((entry) => entry.route === route && entry.page === 2);
  assert.ok(run, `normal parser ${route} must execute on page 2`);
  assert.equal(run.threw, undefined);
  assert.equal(run.outcome, expectedOutcome);
  const calls = value.trace.calls.slice(run.start, run.end);
  const visits = calls.filter((call) => call.kind === "visit" && call.page === 2);
  assert.ok(
    visits.some((call) => call.channel === "support"),
    `${route} must consume actual support`,
  );
  assert.ok(
    visits.some((call) => call.channel === "clipped"),
    `${route} must consume actual clipped pixels`,
  );
  // Evidence may be cached before a predicate; require real reader API calls
  // before this decision, and join each visited id to the returned native rows.
  const evidence = value.trace.calls.slice(0, run.end).filter((call) => call.page === 2);
  const assessments = new Map(
    evidence
      .filter((call) => call.kind === "assessments")
      .flatMap((call) => call.rows)
      .map((row) => [row.paintId, row]),
  );
  const geometry = new Map(
    evidence
      .filter((call) => call.kind === "geometry")
      .flatMap((call) => call.rows)
      .map((row) => [row.paintId, row]),
  );
  assert.ok(assessments.size > 0, `${route} must read genuine assessments`);
  assert.ok(geometry.size > 0, `${route} must read source-bound stroke geometry`);
  const ids = new Set(visits.flatMap((call) => call.ids));
  assert.ok(ids.size > 0, `${route} must examine observed paint, not an empty mock`);
  let strokeJoins = 0;
  for (const id of ids) {
    const assessment = assessments.get(id);
    assert.ok(assessment, `paint ${id} must have assessment provenance`);
    if (assessment.source.kind !== "geometry-stroke") continue;
    const row = geometry.get(id);
    assert.ok(row, `stroke ${id} must have native source segments`);
    assert.equal(row.operatorOrder, assessment.source.operatorOrder);
    assert.equal(row.callOrdinal, assessment.source.callOrdinal);
    assert.ok(row.segments.length > 0);
    strokeJoins++;
  }
  // Negative marker queries may short-circuit before reaching a border. The
  // normal cases must exercise at least one actual AA border paint join.
  if ((route === "body" && expectedOutcome) || (route !== "body" && !expectedOutcome))
    assert.ok(strokeJoins > 0, `${route} must authenticate border paint`);
}

function assertNormal(value) {
  const result = value.result;
  assert.equal(
    result.issues.some((issue) => issue.severity === "blocking"),
    false,
  );
  assert.deepEqual(
    result.data.grades.map((row) => [
      row.grade,
      row.semester,
      row.subject,
      row.credits,
      row.achievement,
      row.rank,
      row.rawScore,
      row.subjectMean,
    ]),
    EXPECTED_GRADES,
  );
  assert.deepEqual(
    result.data.grades.map((row) => row.rawValues),
    EXPECTED_RAW,
  );
  assert.deepEqual(
    result.data.attendance.map((row) => row.schoolDays),
    [190, 110],
  );
  assert.equal(result.data.activities.length, 7);
  assert.equal(
    result.data.grades.some(
      (row) => row.credits === 0 || row.achievement === "P" || row.subject.includes("합계"),
    ),
    false,
  );
  for (const row of [...result.data.grades, ...result.data.attendance, ...result.data.activities]) {
    assert.ok(row.sourceRef?.length > 0);
    for (const ref of row.sourceRef) {
      assert.equal(ref.attachmentId, value.context.attachmentId);
      assert.equal(ref.sha256, value.context.sha256);
      assert.equal(ref.method, "pdf-text");
      assert.equal(ref.extractorVersion, value.context.extractorVersion);
      assert.equal(ref.layoutVersion, "TRACE-neis-ruled-1");
      assert.ok([1, 2, 3].includes(ref.page));
      assert.ok(ref.bbox.length === 4 && ref.bbox.every(Number.isFinite));
      assert.ok(ref.bbox[2] > 0 && ref.bbox[3] > 0 && ref.bbox[1] + ref.bbox[3] < 0.92);
    }
  }
  const science = result.data.activities.find(
    (row) => row.kind === "subject" && row.subject === "가상 과학",
  );
  assert.deepEqual([...new Set(science.sourceRef.map((ref) => ref.page))], [2, 3]);
}

function assertMarkerConsumed(value, route) {
  const run = value.trace.runs.find((entry) => entry.route === route && entry.page === 2);
  const calls = value.trace.calls.slice(0, run.end).filter((call) => call.page === 2);
  const fills = calls
    .filter((call) => call.kind === "assessments")
    .flatMap((call) => call.rows)
    .filter((row) => row.source.kind === "geometry-fill")
    .sort((a, b) => b.source.operatorOrder - a.source.operatorOrder);
  // The generator emits exactly one fill, after the page's text. This checks
  // the specific offending native source, not merely unrelated border pixels.
  assert.ok(fills.length > 0, "the appended real fill must have native provenance");
  const marker = fills[0];
  for (const channel of ["support", "clipped"])
    assert.ok(
      value.trace.calls
        .slice(run.start, run.end)
        .some(
          (call) =>
            call.kind === "visit" && call.channel === channel && call.ids.includes(marker.paintId),
        ),
      `${route} must consume the offending fill's ${channel}`,
    );
  if (route === "protected")
    assert.ok(
      calls
        .filter((call) => call.kind === "assessments")
        .flatMap((call) => call.rows)
        .some(
          (row) =>
            row.source.kind.startsWith("text-") &&
            row.disturbedAt === marker.paintId &&
            !row.verified,
        ),
      "white cover must disturb a genuine source glyph before parser refusal",
    );
}

function assertBodyStrokeConsumed(value) {
  const run = value.trace.runs.find((entry) => entry.route === "body" && entry.page === 2);
  const calls = value.trace.calls.slice(0, run.end).filter((call) => call.page === 2);
  const geometry = calls.filter((call) => call.kind === "geometry").flatMap((call) => call.rows);
  const matches = geometry.filter((row) => {
    if (row.segments.length !== 1) return false;
    const segment = row.segments[0];
    // Independently specified viewport coordinates normalized by page size, not a bbox or a
    // copied corpus lookup. One M/L segment is the entire offending paint.
    return (
      segment.segmentOrdinal === 0 &&
      segment.x0 === 225 / 750 &&
      segment.y0 === 525 / 1050 &&
      segment.x1 === 240 / 750 &&
      segment.y1 === 525 / 1050
    );
  });
  assert.equal(
    new Set(matches.map((row) => row.paintId)).size,
    1,
    "the exact open interior stroke must have one native source paint",
  );
  const marker = matches[0];
  const assessment = calls
    .filter((call) => call.kind === "assessments")
    .flatMap((call) => call.rows)
    .find((row) => row.paintId === marker.paintId);
  assert.ok(assessment, "interior stroke must have a genuine assessment");
  assert.equal(assessment.source.kind, "geometry-stroke");
  assert.equal(assessment.source.operatorOrder, marker.operatorOrder);
  assert.equal(assessment.source.callOrdinal, marker.callOrdinal);
  for (const channel of ["support", "clipped"])
    assert.ok(
      value.trace.calls
        .slice(run.start, run.end)
        .some(
          (call) =>
            call.kind === "visit" &&
            call.page === 2 &&
            call.channel === channel &&
            call.ids.includes(marker.paintId),
        ),
      `body must consume the exact open interior stroke's ${channel}`,
    );
}

function assertAppendedBodyPathConsumed(value, expectedSegments) {
  const run = value.trace.runs.find((entry) => entry.route === "body" && entry.page === 2);
  const calls = value.trace.calls.slice(0, run.end).filter((call) => call.page === 2);
  const rows = calls.filter((call) => call.kind === "geometry").flatMap((call) => call.rows);
  const matches = rows
    .filter(
      (row) =>
        row.segments.length === expectedSegments.length &&
        row.segments.every((segment, index) => {
          const expected = expectedSegments[index];
          return (
            segment.segmentOrdinal === index &&
            segment.x0 === expected[0] / 750 &&
            segment.y0 === expected[1] / 1050 &&
            segment.x1 === expected[2] / 750 &&
            segment.y1 === expected[3] / 1050
          );
        }),
    )
    .sort((a, b) => b.operatorOrder - a.operatorOrder);
  assert.ok(matches.length > 0, "the entire appended path must match native source segments");
  const marker = matches[0];
  // Thick-border repeats an existing centerline. The appended, last source
  // paint is the marker; an earlier thin rule cannot satisfy this assertion.
  assert.equal(marker.operatorOrder, Math.max(...rows.map((row) => row.operatorOrder)));
  const assessment = calls
    .filter((call) => call.kind === "assessments")
    .flatMap((call) => call.rows)
    .find((row) => row.paintId === marker.paintId);
  assert.ok(assessment);
  assert.equal(assessment.source.kind, "geometry-stroke");
  assert.equal(assessment.source.operatorOrder, marker.operatorOrder);
  assert.equal(assessment.source.callOrdinal, marker.callOrdinal);
  for (const channel of ["support", "clipped"])
    assert.ok(
      value.trace.calls
        .slice(run.start, run.end)
        .some(
          (call) =>
            call.kind === "visit" &&
            call.page === 2 &&
            call.channel === channel &&
            call.ids.includes(marker.paintId),
        ),
      `body must consume the appended whole path's ${channel}`,
    );
}

test("combined public base consumes pixels in all three normal parser paths", async () => {
  const value = await readPublic("base");
  assertNormal(value);
  assertConsumption(value, "body", true);
  assertConsumption(value, "summary", false);
  assertConsumption(value, "protected", false);
});

test("wide stroke bbox preserves actual empty interiors and all raw/source fields", async () => {
  const baseline = await readPublic("base");
  const value = await readPublic("wide-bbox-border");
  assertNormal(baseline);
  assertNormal(value);
  for (const route of ["body", "summary", "protected"])
    assertConsumption(value, route, route === "body");
  for (const route of ["body", "summary"]) {
    const run = value.trace.runs.find((entry) => entry.route === route && entry.page === 2);
    const calls = value.trace.calls.slice(0, run.end).filter((call) => call.page === 2);
    const wide = calls
      .filter((call) => call.kind === "geometry")
      .flatMap((call) => call.rows)
      .filter((row) => row.segments.length === 4);
    assert.ok(
      wide.some((row) =>
        value.trace.calls
          .slice(run.start, run.end)
          .some((call) => call.kind === "visit" && call.ids.includes(row.paintId)),
      ),
      `${route} must actually examine the combined rectangle stroke`,
    );
  }
  // sourceVersion and every sourceRef legitimately identify different PDF
  // bytes. Normalize only that exact verified hash, keeping all ref geometry.
  const normalize = (input, hash) =>
    JSON.parse(
      JSON.stringify(input, (_key, entry) => (entry === hash ? "THIS_FIXTURE_HASH" : entry)),
    );
  assert.deepEqual(
    normalize(value.result.data, value.context.sha256),
    normalize(baseline.result.data, baseline.context.sha256),
  );
});

for (const [kind, route, outcome] of [
  ["body-marker", "body", false],
  ["summary-marker", "summary", true],
  ["protected-cover", "protected", true],
])
  test(`actual ${kind} is rejected by its intended parser pixel consumer`, async () => {
    const value = await readPublic(kind);
    assertConsumption(value, route, outcome);
    assertMarkerConsumed(value, route);
    assert.ok(value.result.issues.some((issue) => issue.severity === "blocking"));
    if (route === "summary")
      assert.equal(
        value.result.data.grades.some((row) => ["가상 수학", "가상 과학"].includes(row.subject)),
        false,
      );
    if (route === "body")
      assert.equal(
        value.result.data.grades.some((row) => row.subjectGroup === "교양"),
        false,
      );
    if (route === "protected") {
      assert.ok(value.result.issues.some((issue) => issue.code === "UNSUPPORTED_CONTENT"));
      for (const key of ["grades", "attendance", "activities"])
        assert.deepEqual(value.result.data[key], []);
    }
  });

test("open interior body stroke changes explicit-empty admission to parser refusal", async () => {
  const value = await readPublic("body-stroke");
  // This is a functional assertion BEFORE the query instrumentation checks:
  // the former bbox path admits explicit-empty here, even if dummy queries
  // are added. A late global UNSUPPORTED_CONTENT cannot satisfy this test.
  const body = value.trace.runs.find((entry) => entry.route === "body" && entry.page === 2);
  assert.ok(body, "the normal empty-liberal body predicate must execute");
  assert.equal(body.threw, undefined);
  assert.equal(body.outcome, false, "an open interior stroke is not an explicit-empty body");
  assertConsumption(value, "body", false);
  assertBodyStrokeConsumed(value);
  assert.ok(value.result.issues.some((issue) => issue.severity === "blocking"));
  assert.equal(
    value.result.data.grades.some((row) => row.subjectGroup === "교양"),
    false,
  );
});

for (const [kind, expectedSegments, reason] of [
  [
    "body-thick-border",
    [[180, 509.25, 390, 509.25]],
    "a boundary centerline does not excuse thick interior ink",
  ],
  [
    "body-mixed-path",
    [
      [180, 509.25, 390, 509.25],
      [285, 519.75, 285, 540.75],
    ],
    "one valid edge does not excuse another segment in the same paint",
  ],
  [
    "body-extended-border",
    [[180, 509.25, 735, 509.25]],
    "a matched portion does not authenticate the unowned extension",
  ],
])
  test(`source-bound body refuses ${kind}`, async () => {
    const value = await readPublic(kind);
    const body = value.trace.runs.find((entry) => entry.route === "body" && entry.page === 2);
    assert.ok(body, "renderer or global hazard rejection is not this parser regression");
    assert.equal(body.threw, undefined);
    assert.equal(body.outcome, false, reason);
    assertConsumption(value, "body", false);
    assertAppendedBodyPathConsumed(value, expectedSegments);
    assert.ok(value.result.issues.some((issue) => issue.severity === "blocking"));
    assert.equal(
      value.result.data.grades.some((row) => row.subjectGroup === "교양"),
      false,
    );
  });

// Next independent stage: white-only/erased-marker history, same-color glyph
// origin, fully clipped expected glyphs, and explicit expired-proof rejection.
// Cell-sized fills remain unsupported: stroke metadata is not a fill exemption.
// These boundary regressions check native whole-paint identity and the parser
// verdict, not an independent per-segment raster attribution or a width API.
