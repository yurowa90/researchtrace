// Minimum-stroke policy pretests; synthetic public corpus only.
// Companion negatives remain in protected-pixel-parser.test.mjs (thick8, mixed, extended, internal, cover).
// Fractional scale is a public page adapter experiment, not a new reader scale API.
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
      pen: row.pen,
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
    if (file === resolve(root, "lib/trace/record-extract/native-geometry-owner.ts")) {
      source = replaceOnce(
        source,
        "          input.beforeGeometry?.(event);",
        `          if (event?.method === 'stroke') {
            const c = event.context, t = c.getTransform();
            globalThis.__MINIMUM_NATIVE__?.push({page:globalThis.__MINIMUM_PAGE__,pass:globalThis.__MINIMUM_PASS__,source:{...event.source},geometry:event.geometry,
              frozen:!!event.geometry?.pen && Object.isFrozen(event.geometry.pen) && [event.geometry.pen.sourceTransform,event.geometry.pen.nativeTransform,event.geometry.pen.dash].every(Object.isFrozen),
              actual:{nativeLineWidth:c.lineWidth,lineCap:c.lineCap,lineJoin:c.lineJoin,miterLimit:c.miterLimit,dash:c.getLineDash(),dashOffset:c.lineDashOffset,nativeTransform:[t.a,t.b,t.c,t.d,t.e,t.f]}});
          }
          input.beforeGeometry?.(event);`,
      );
      return { code: source, map: null };
    }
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
        "        if (!sourceCells) reject();",
        `        if (!sourceCells) reject();
        globalThis.__PUBLIC_PIXEL_PARSER_TRACE__?.calls.push({kind:"source-cells",page:number,
          cells:sourceCells.map(({x0,y0,x1,y1})=>({x0,y0,x1,y1})),
          paths:captured.fnArray.flatMap((op,order)=>op===OPS.constructPath ? [{order,
            stroke:captured.argsArray[order][0]===OPS.stroke,
            commands:Array.from(captured.argsArray[order][1][0] ?? [])}] : [])});`,
      );
      source = replaceOnce(
        source,
        "            const effect = evidence.effects.get(id);",
        `            const effect = evidence.effects.get(id);
            globalThis.__PUBLIC_PIXEL_PARSER_TRACE__?.calls.push({kind:"nontext-decision",
              page:number,route:globalThis.__PUBLIC_PIXEL_PARSER_TRACE__.active,paintId:id,
              source:{...row.source},clipLoss:row.clipLoss,boundaryContact:row.boundaryContact,
              occludedSameColor:row.occludedSameColor,disturbedAt:row.disturbedAt,
              effect:effect ? {...effect} : null,border:evidence.borders.has(id)});`,
      );
      source = replaceOnce(
        source,
        "            return true;\n          }\n          return false;\n        };\n        const unsupportedSemanticAnchor = (items: readonly TextItem[]): boolean => {",
        `            globalThis.__PUBLIC_PIXEL_PARSER_TRACE__?.calls.push({kind:"nontext-reject",
              page:number,route:globalThis.__PUBLIC_PIXEL_PARSER_TRACE__.active,paintId:id});
            return true;
          }
          return false;
        };
        const unsupportedSemanticAnchor = (items: readonly TextItem[]): boolean => {`,
      );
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

async function readPublic(kind, scale = 1) {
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
      async ({ name, context, scale }) => {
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
        // Independent owned native context: Canvas normalizes the requested
        // double through its intrinsic setter/getter. No epsilon/fround model.
        const widthCanvas = document.createElement("canvas");
        widthCanvas.width = widthCanvas.height = 1;
        let nativeCanonicalWidth;
        try {
          const widthContext = widthCanvas.getContext("2d");
          const widthDescriptor = Object.getOwnPropertyDescriptor(
            CanvasRenderingContext2D.prototype,
            "lineWidth",
          );
          const requested = 0.525 * (1 / (scale * 0.525));
          Reflect.apply(widthDescriptor.set, widthContext, [requested]);
          nativeCanonicalWidth = Reflect.apply(widthDescriptor.get, widthContext, []);
        } finally {
          widthCanvas.width = widthCanvas.height = 0;
        }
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
        globalThis.__MINIMUM_NATIVE__ = [];
        const digest = async (data) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)))
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("");
        const frameJobs = [],
          originals = new Map(),
          frames = [],
          baselines = [],
          frameFailures = [];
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
              const getViewport = current.getViewport.bind(current);
              current.getViewport = (options) =>
                getViewport({ ...options, scale: options.scale * scale });
              originals.set(number, { current, render });
              current.render = (options) => {
                renders.push(number);
                canvases.push(options.canvas);
                contexts.push(options.canvasContext);
                globalThis.__MINIMUM_PAGE__ = number;
                globalThis.__MINIMUM_PASS__ = renders.filter((n) => n === number).length;
                const task = render(options);
                frameJobs.push(
                  task.promise
                    .then(async () => {
                      const c = options.canvas,
                        ctx = options.canvasContext;
                      const owned = new Uint8ClampedArray(
                        ctx.getImageData(0, 0, c.width, c.height).data,
                      );
                      frames.push({ page: number, hash: await digest(owned) });
                    })
                    .catch((error) => {
                      // Observe cancellation immediately; do not create a second
                      // unhandled rejection or replace the reader's root error.
                      frameFailures.push({
                        page: number,
                        name: error.name,
                        message: error.message,
                      });
                    }),
                );
                return task;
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
          await Promise.all(frameJobs);
          const native = JSON.parse(JSON.stringify(globalThis.__MINIMUM_NATIVE__));
          for (const [number, { current, render }] of readerError ? [] : originals) {
            const viewport = current.getViewport({ scale: 1 }),
              canvas = document.createElement("canvas");
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            try {
              await render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
              baselines.push({
                page: number,
                hash: await digest(
                  canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data,
                ),
              });
            } finally {
              canvas.width = canvas.height = 0;
            }
          }
          await reader.destroy();
          return {
            native,
            nativeCanonicalWidth,
            frames,
            baselines,
            scale,
            result,
            readerError,
            frameFailures,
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
        scale,
        name: protectedPixelFilename(kind),
        context: { ...protectedPixelFixture().context, extractorVersion: "TRACE-extract-2" },
      },
    );
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    assert.equal(
      value.readerError,
      undefined,
      "NATIVE PREREQUISITE: renderer/source/clip failure is NOT parser rejection evidence: " +
        JSON.stringify({ readerError: value.readerError, frameFailures: value.frameFailures }),
    );
    assert.deepEqual(
      value.frameFailures,
      [],
      "NATIVE PREREQUISITE: all observed render tasks must succeed",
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

function prerequisite(value) {
  const pre = "NATIVE PREREQUISITE: not a reader-policy RED";
  assert.equal(value.baselines.length, 3, pre);
  for (const baseline of value.baselines) {
    const frames = value.frames.filter((row) => row.page === baseline.page);
    assert.equal(frames.length, 2, pre);
    assert.ok(
      frames.every((row) => row.hash === baseline.hash),
      pre,
    );
  }
  const native = value.native.filter((row) => row.page === 2);
  const first = native.filter((row) => row.pass === 1),
    second = native.filter((row) => row.pass === 2);
  assert.ok(first.length > 0, pre);
  assert.deepEqual(
    first.map((row) => ({
      page: row.page,
      source: row.source,
      geometry: row.geometry,
      actual: row.actual,
    })),
    second.map((row) => ({
      page: row.page,
      source: row.source,
      geometry: row.geometry,
      actual: row.actual,
    })),
    pre,
  );
  const minimum = first.filter(
    (row) => row.source.operatorOrder === 4 && row.geometry?.pen?.minimumDeviceStroke === true,
  );
  assert.ok(minimum.length > 0, pre + ": source/native minimum pen metadata missing");
  for (const row of minimum) {
    assert.equal(row.source.kind, "geometry-stroke", pre);
    assert.ok(Number.isFinite(row.actual.nativeLineWidth) && row.actual.nativeLineWidth > 0, pre);
    assert.equal(row.frozen, true, pre);
    const pen = row.geometry.pen;
    for (const [key, value] of Object.entries(row.actual))
      assert.deepEqual(pen[key], value, pre + ": " + key);
    assert.equal(pen.sourceLineWidth, 0.525, pre + ": public source width");
    assert.deepEqual(
      pen.sourceTransform,
      [value.scale, 0, 0, -value.scale, 0, 1050 * value.scale],
      pre,
    );
    assert.equal(
      pen.nativeLineWidth,
      value.nativeCanonicalWidth,
      pre + ": native canonical minimum width",
    );
    assert.ok(row.geometry.segments.length > 0, pre);
    const joined = value.trace.calls
      .filter((c) => c.kind === "geometry" && c.page === 2)
      .flatMap((c) => c.rows)
      .find(
        (g) =>
          g.operatorOrder === row.source.operatorOrder && g.callOrdinal === row.source.callOrdinal,
      );
    assert.ok(joined, pre);
    assert.deepEqual(joined.pen, row.geometry.pen, pre);
    assert.deepEqual(joined.segments, row.geometry.segments, pre);
  }
}
for (const scale of [1, 1.25])
  test(`source-bound minimum stroke preserves normal parser at scale ${scale}`, async () => {
    const value = await readPublic("base", scale);
    prerequisite(value);
    // Only this point is the functional policy RED, after actual metadata,
    // two-pass native state and independent full-frame prerequisites succeed.
    assertNormal(value);
    assertConsumption(value, "body", true);
    assertConsumption(value, "summary", false);
    assertConsumption(value, "protected", false);
  });

// These are public PDF source operands, not invented source descriptors. The
// captured operator, native two-pass geometry and reader paintId must all join.
function rectanglePrerequisite(value, kind, bounds, rawCorners, consume = true) {
  const pre = "RECTANGLE PREREQUISITE: not a reader-policy verdict";
  const [x0, y0, x1, y1] = bounds;
  const expected = [
    [x0, y1, x1, y1],
    [x1, y1, x1, y0],
    [x1, y0, x0, y0],
    [x0, y0, x0, y1],
  ];
  const matches = value.native.filter(
    (row) =>
      row.page === 2 &&
      row.pass === 1 &&
      row.geometry?.segments.length === 4 &&
      JSON.stringify(row.geometry.segments.map((s) => [s.x0, s.y0, s.x1, s.y1])) ===
        JSON.stringify(expected),
  );
  assert.equal(matches.length, 1, pre + ": one native target rectangle");
  const native = matches[0],
    pen = native.geometry.pen;
  assert.equal(native.frozen, true, pre);
  assert.equal(native.source.kind, "geometry-stroke", pre);
  assert.equal(pen.sourceLineWidth, 0.525, pre);
  assert.equal(pen.minimumDeviceStroke, true, pre);
  assert.equal(pen.nativeLineWidth, 1, pre);
  assert.equal(pen.lineCap, "butt", pre);
  assert.equal(pen.lineJoin, "miter", pre);
  assert.equal(pen.miterLimit, 10, pre);
  assert.deepEqual(pen.dash, [], pre);
  assert.equal(pen.dashOffset, 0, pre);
  assert.deepEqual(pen.sourceTransform, [1, 0, 0, -1, 0, 1050], pre);
  for (const [key, actual] of Object.entries(native.actual))
    assert.deepEqual(pen[key], actual, pre + ": native " + key);
  const source = value.trace.calls.find((c) => c.kind === "source-cells" && c.page === 2);
  assert.ok(source, pre + ": actual closedCells inventory");
  const path = source.paths.find((p) => p.order === native.source.operatorOrder);
  assert.ok(path?.stroke, pre + ": captured native-source stroke join");
  const commands = rawCorners.flatMap(([x, y], i) => [i === 0 ? 0 : 1, x, y]);
  commands.push(...(kind === "open-return-L" ? [1, ...rawCorners[0]] : [4]));
  assert.deepEqual(path.commands, commands, pre + ": explicit MLLLZ versus returning L");
  const exactCells = (b) =>
    source.cells.filter((c) => [c.x0, c.y0, c.x1, c.y1].every((v, i) => v === b[i]));
  if (kind === "multi-cell-Z") {
    assert.equal(
      exactCells(bounds).length,
      0,
      pre + ": enclosing two cells is not one minimal cell",
    );
    for (const b of [
      [0.24, 0.485, 0.52, 0.53],
      [0.52, 0.485, 0.64, 0.53],
    ])
      assert.equal(exactCells(b).length, 1, pre + ": both original minimal cells survive");
    assert.ok(
      value.native.some(
        (r) =>
          r.page === 2 &&
          r.pass === 1 &&
          r.geometry?.segments.some(
            (s) =>
              s.x0 === 0.52 &&
              s.x1 === 0.52 &&
              Math.min(s.y0, s.y1) === 0.485 &&
              Math.max(s.y0, s.y1) === 0.53,
          ),
      ),
      pre + ": actual native internal divider survives",
    );
  } else assert.equal(exactCells(bounds).length, 1, pre + ": exact one minimal cell");
  const joined = value.trace.calls
    .filter((c) => c.kind === "geometry" && c.page === 2)
    .flatMap((c) => c.rows)
    .find(
      (g) =>
        g.operatorOrder === native.source.operatorOrder &&
        g.callOrdinal === native.source.callOrdinal,
    );
  assert.ok(joined, pre + ": actual reader geometry query");
  assert.deepEqual(joined.segments, native.geometry.segments, pre);
  assert.deepEqual(joined.pen, pen, pre);
  if (consume) {
    const decisions = value.trace.calls.filter(
      (c) =>
        c.kind === "nontext-decision" &&
        c.page === 2 &&
        c.route === "protected" &&
        c.paintId === joined.paintId,
    );
    assert.ok(decisions.length > 0, pre + ": target must reach actual protected nontext policy");
    for (const decision of decisions) {
      assert.equal(decision.source.operatorOrder, native.source.operatorOrder, pre);
      assert.equal(decision.source.callOrdinal, native.source.callOrdinal, pre);
      assert.equal(decision.border, true, pre);
      assert.equal(decision.clipLoss, 0, pre);
      assert.equal(decision.occludedSameColor, 0, pre);
      assert.equal(decision.boundaryContact, false, pre);
      assert.equal(decision.disturbedAt, null, pre);
      assert.equal(decision.effect?.intersectsTextSupport, false, pre);
      assert.ok(decision.effect?.changedPixels > 0, pre + ": actual native support");
    }
    for (const channel of ["support", "clipped"])
      assert.ok(
        value.trace.calls.some(
          (c) =>
            c.kind === "visit" &&
            c.page === 2 &&
            c.route === "protected" &&
            c.channel === channel &&
            c.ids.includes(joined.paintId),
        ),
        pre + ": target " + channel + " consumption",
      );
  }
  return joined.paintId;
}

test("explicit closed minimum rectangle preserves wide-bbox normal parser", async () => {
  const value = await readPublic("wide-bbox-border");
  prerequisite(value);
  rectanglePrerequisite(
    value,
    "wide-bbox-border",
    [0.24, 0.485, 0.52, 0.53],
    [
      [180, 493.5],
      [390, 493.5],
      [390, 540.75],
      [180, 540.75],
    ],
  );
  rectanglePrerequisite(
    value,
    "wide-bbox-border",
    [0.46, 0.27, 0.59, 0.29],
    [
      [345, 745.5],
      [442.5, 745.5],
      [442.5, 766.5],
      [345, 766.5],
    ],
    false,
  );
  assertNormal(value);
  assertConsumption(value, "body", true);
  assertConsumption(value, "summary", false);
  assertConsumption(value, "protected", false);
});

for (const kind of ["open-return-L", "multi-cell-Z"])
  test(`${kind}: actual target rectangle cannot receive the single-cell closure exemption`, async () => {
    const value = await readPublic(kind);
    prerequisite(value);
    const right = kind === "multi-cell-Z" ? 0.64 : 0.52;
    const paintId = rectanglePrerequisite(
      value,
      kind,
      [0.24, 0.485, right, 0.53],
      [
        [180, 493.5],
        [right * 750, 493.5],
        [right * 750, 540.75],
        [180, 540.75],
      ],
    );
    const rejections = value.trace.calls.filter(
      (c) => c.kind === "nontext-reject" && c.page === 2 && c.route === "protected",
    );
    // An earlier divider/other paint rejection is NOT this functional verdict.
    assert.ok(rejections.length > 0, "READER POLICY: protected region must reject nontext target");
    assert.ok(
      rejections.every((c) => c.paintId === paintId),
      "RECTANGLE PREREQUISITE: another paint rejected first; target verdict not established",
    );
    // The original blank body remains valid. This regression concerns the
    // rectangle's AA support in the adjacent protected cell, not its own body.
    assertConsumption(value, "body", true);
    assertConsumption(value, "summary", false);
    assertConsumption(value, "protected", true);
    assert.ok(value.result.issues.some((issue) => issue.code === "UNSUPPORTED_CONTENT"));
  });
