// Independent cap policy pretests; public source/native evidence only.
// Original native renders and actual reader predicates are never replaced.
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
} from "../fixtures/record-extract/protected-pixel-corpus.mjs";

import {
  strokeCapFilename,
  strokeCapFixture,
} from "../fixtures/record-extract/stroke-cap-corpus.mjs";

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
            globalThis.__CAP_NATIVE__?.push({page:globalThis.__CAP_PAGE__,pass:globalThis.__CAP_PASS__,source:{...event.source},geometry:event.geometry,
              frozen:!!event.geometry?.pen && Object.isFrozen(event.geometry.pen) && [event.geometry.pen.sourceTransform,event.geometry.pen.nativeTransform,event.geometry.pen.dash].every(Object.isFrozen),
              actual:{nativeLineWidth:c.lineWidth,lineCap:c.lineCap,lineJoin:c.lineJoin,miterLimit:c.miterLimit,dash:c.getLineDash(),dashOffset:c.lineDashOffset,nativeTransform:[t.a,t.b,t.c,t.d,t.e,t.f]}});
          }
          globalThis.__CAP_STROKE_BEFORE__?.(event);
          input.beforeGeometry?.(event);`,
      );
      source = replaceOnce(
        source,
        "            input.afterGeometry?.(event, result);",
        "            input.afterGeometry?.(event, result);\n            globalThis.__CAP_STROKE_AFTER__?.(event);",
      );
      return { code: source, map: null };
    }
    if (file === resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts")) {
      source = replaceOnce(
        source,
        "        const paintEffects = copyOwned(effects);",
        "        const paintEffects = copyOwned(effects);\n        globalThis.__CAP_SUPPORT__?.({effects:paintEffects, paints, support});",
      );
      return { code: source, map: null };
    }
    if (file === resolve(root, "lib/trace/record-extract/glyph-ink-observer.ts")) {
      source = replaceOnce(
        source,
        "                if (event && hooksAlive()) beforeNative?.(event);",
        "                if (event && hooksAlive()) beforeNative?.(event);\n                if(event && hooksAlive()) globalThis.__CAP_TEXT_BEFORE__?.(event);",
      );
      source = replaceOnce(
        source,
        "                  afterNative?.(event, result);",
        "                  afterNative?.(event, result);\n                  globalThis.__CAP_TEXT_AFTER__?.(event);",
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
        "          const evidence = prepare(),\n            ids = new Set<number>();",
        `          const evidence = prepare(),
            ids = new Set<number>();
          if (number === 2) for (const [paintId,g] of evidence.geometryById) {
            const s=g.segments[0];
            const target=g.segments.length===1 && (g.pen?.lineCap!=="butt" ||
              (s.y0===s.y1 && s.y0>.485 && s.y0<.486 && Math.min(s.x0,s.x1)===.24 && Math.max(s.x0,s.x1)===.52));
            if(target) globalThis.__PUBLIC_PIXEL_PARSER_TRACE__?.calls.push({kind:"cap-probe",page:number,
              route:globalThis.__PUBLIC_PIXEL_PARSER_TRACE__.active,paintId,blank,boxes:boxes.map(b=>[...b]),
              interior:pixels.hasStrokeInteriorPixels(paintId,boxes),border:evidence.borders.has(paintId),
              geometry:g,effect:evidence.effects.get(paintId),assessment:evidence.assessments.get(paintId)});
          }`,
      );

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
  cache = await mkdtemp(resolve(root, "work/public-stroke-cap-"));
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

async function readPublic(kind, scale = 1, mutateCap = false) {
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
      async ({ name, context, scale, mutateCap }) => {
        globalThis.__PUBLIC_PIXEL_PARSER_TRACE__ = { active: null, runs: [], calls: [] };
        const capSupport = [],
          sourceCaps = [],
          mutations = [];
        globalThis.__CAP_SUPPORT__ = (data) => {
          if (globalThis.__CAP_PAGE__ !== 2) return;
          capSupport.push({
            effects: data.effects.map((r) => ({ ...r })),
            paints: data.paints.map((p, i) => ({
              source: { ...p.source },
              geometry: p.geometry,
              support: [...data.support.paints[i].support],
              clipped: [...data.support.paints[i].clipped],
            })),
          });
        };
        const pendingText = new WeakMap(),
          nativeText = [];
        globalThis.__CAP_TEXT_BEFORE__ = (event) => {
          if (globalThis.__CAP_PAGE__ !== 2 || event.kind !== "fill") return;
          pendingText.set(
            event,
            new Uint8ClampedArray(event.context.getImageData(34, 660, 546, 19).data),
          );
        };
        globalThis.__CAP_TEXT_AFTER__ = (event) => {
          const previous = pendingText.get(event);
          if (!previous) return;
          pendingText.delete(event);
          const next = event.context.getImageData(34, 660, 546, 19).data;
          const contribution = [];
          for (let i = 0; i < next.length; i += 4) {
            if (
              previous[i + 3] === 255 &&
              next[i + 3] === 255 &&
              previous[i] === previous[i + 1] &&
              previous[i] === previous[i + 2] &&
              next[i] === next[i + 1] &&
              next[i] === next[i + 2] &&
              next[i] < previous[i]
            ) {
              const offset = i / 4,
                x = 34 + (offset % 546),
                y = 660 + Math.floor(offset / 546);
              contribution.push([y * event.context.canvas.width + x, previous[i], next[i]]);
            }
          }
          if (contribution.length)
            nativeText.push({
              page: globalThis.__CAP_PAGE__,
              pass: globalThis.__CAP_PASS__,
              source: {
                operatorOrder: event.operatorOrder,
                glyphOrdinal: event.glyphOrdinal,
                callOrdinal: event.callOrdinal,
                kind: "text-fill",
              },
              contribution,
            });
        };
        const pendingStroke = new WeakMap(),
          nativeStroke = [];
        globalThis.__CAP_STROKE_BEFORE__ = (event) => {
          if (
            globalThis.__CAP_PAGE__ === 2 &&
            event.method === "stroke" &&
            event.geometry?.pen.lineCap !== "butt"
          )
            pendingStroke.set(
              event,
              new Uint8ClampedArray(event.context.getImageData(34, 660, 546, 19).data),
            );
        };
        globalThis.__CAP_STROKE_AFTER__ = (event) => {
          const previous = pendingStroke.get(event);
          if (!previous) return;
          pendingStroke.delete(event);
          const next = event.context.getImageData(34, 660, 546, 19).data,
            changed = [];
          for (let i = 0; i < next.length; i += 4)
            if ([0, 1, 2, 3].some((c) => next[i + c] !== previous[i + c])) {
              const offset = i / 4;
              changed.push(
                (660 + Math.floor(offset / 546)) * event.context.canvas.width + 34 + (offset % 546),
              );
            }
          nativeStroke.push({
            pass: globalThis.__CAP_PASS__,
            source: { ...event.source },
            changed,
          });
        };
        let endpointPixel;
        const capDescriptor = Object.getOwnPropertyDescriptor(
          CanvasRenderingContext2D.prototype,
          "lineCap",
        );
        if (mutateCap)
          Object.defineProperty(CanvasRenderingContext2D.prototype, "lineCap", {
            ...capDescriptor,
            set(value) {
              Reflect.apply(capDescriptor.set, this, [value === "round" ? "square" : value]);
              if (value === "round")
                mutations.push({
                  requested: value,
                  actual: Reflect.apply(capDescriptor.get, this, []),
                });
            },
          });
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
        globalThis.__CAP_NATIVE__ = [];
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
              const operators = await current.getOperatorList();
              sourceCaps.push({
                page: number,
                caps: operators.fnArray.flatMap((op, i) =>
                  op === pdfjs.OPS.setLineCap ? [operators.argsArray[i][0]] : [],
                ),
              });
              const render = current.render.bind(current);
              const getViewport = current.getViewport.bind(current);
              current.getViewport = (options) =>
                getViewport({ ...options, scale: options.scale * scale });
              originals.set(number, { current, render });
              current.render = (options) => {
                renders.push(number);
                canvases.push(options.canvas);
                contexts.push(options.canvasContext);
                globalThis.__CAP_PAGE__ = number;
                globalThis.__CAP_PASS__ = renders.filter((n) => n === number).length;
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
          const native = JSON.parse(JSON.stringify(globalThis.__CAP_NATIVE__));
          for (const [number, { current, render }] of readerError ? [] : originals) {
            const viewport = current.getViewport({ scale: 1 }),
              canvas = document.createElement("canvas");
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            try {
              await render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
              const rgba = canvas
                .getContext("2d")
                .getImageData(0, 0, canvas.width, canvas.height).data;
              baselines.push({ page: number, hash: await digest(rgba) });
              if (number === 2 && capSupport.length === 1) {
                outer: for (const p of capSupport[0].paints)
                  if (p.source.kind === "text-fill") {
                    const effect = capSupport[0].effects.find(
                      (r) => r.paintId === p.source.paintId,
                    );
                    if (!effect || effect.changedPixels <= 0) continue;
                    for (const pixel of p.support) {
                      const x = pixel % canvas.width,
                        y = Math.floor(pixel / canvas.width),
                        i = pixel * 4;
                      if (
                        x >= 34 &&
                        x < 580 &&
                        y >= 660 &&
                        y < 680 &&
                        rgba[i] > 32 &&
                        rgba[i] < 255 &&
                        rgba[i] === rgba[i + 1] &&
                        rgba[i] === rgba[i + 2] &&
                        rgba[i + 3] === 255
                      ) {
                        const changedBoth = [1, 2].every((pass) =>
                          nativeText.some(
                            (row) =>
                              row.pass === pass &&
                              row.source.operatorOrder === p.source.operatorOrder &&
                              row.source.glyphOrdinal === p.source.glyphOrdinal &&
                              row.source.callOrdinal === p.source.callOrdinal &&
                              row.contribution.some(
                                ([point, before, after]) =>
                                  point === pixel && before > after && after === rgba[i],
                              ),
                          ),
                        );
                        if (changedBoth) {
                          endpointPixel = [x, y];
                          break outer;
                        }
                      }
                    }
                  }
              }
            } finally {
              canvas.width = canvas.height = 0;
            }
          }
          await reader.destroy();
          return {
            native,
            nativeCanonicalWidth,
            capSupport,
            sourceCaps,
            mutations,
            endpointPixel,
            nativeText,
            nativeStroke,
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
          delete globalThis.__CAP_SUPPORT__;
          delete globalThis.__CAP_TEXT_BEFORE__;
          delete globalThis.__CAP_TEXT_AFTER__;
          delete globalThis.__CAP_STROKE_BEFORE__;
          delete globalThis.__CAP_STROKE_AFTER__;
          if (mutateCap)
            Object.defineProperty(CanvasRenderingContext2D.prototype, "lineCap", capDescriptor);
        }
      },
      {
        scale,
        mutateCap,
        name: strokeCapFilename(kind),
        context: { ...strokeCapFixture().context, extractorVersion: "TRACE-extract-2" },
      },
    );
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    if (kind === "unknown-cap" || mutateCap) return value;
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

function capEvidence(value, kind) {
  const pre = "CAP NATIVE PREREQUISITE: not policy RED";
  assert.equal(value.baselines.length, 3, pre);
  for (const baseline of value.baselines) {
    const frames = value.frames.filter((r) => r.page === baseline.page);
    assert.equal(frames.length, 2, pre);
    assert.ok(
      frames.every((r) => r.hash === baseline.hash),
      pre + ": original full RGBA differs from observed passes",
    );
  }
  assert.equal(value.capSupport.length, 1, pre);
  const data = value.capSupport[0];
  const cap = kind.includes("square") ? "square" : kind.includes("round") ? "round" : "butt";
  const candidates = data.paints.filter(
    (p) =>
      p.source.kind === "geometry-stroke" &&
      p.geometry?.segments.length === 1 &&
      p.geometry.pen.lineCap === cap &&
      (cap !== "butt" ||
        (() => {
          const s = p.geometry.segments[0];
          return (
            s.y0 === s.y1 &&
            s.y0 > 0.485 &&
            s.y0 < 0.486 &&
            Math.min(s.x0, s.x1) === 0.24 &&
            Math.max(s.x0, s.x1) === 0.52
          );
        })()),
  );
  assert.equal(candidates.length, 1, pre + ": unique authored target cap paint");
  const paint = candidates[0],
    pen = paint.geometry.pen,
    id = paint.source.paintId;
  assert.ok(paint.support.length > 0, pre + ": actual target stroke support");
  const native = value.native.filter(
    (r) =>
      r.page === 2 &&
      r.source.operatorOrder === paint.source.operatorOrder &&
      r.source.callOrdinal === paint.source.callOrdinal,
  );
  assert.deepEqual(
    native.map((r) => r.pass),
    [1, 2],
    pre,
  );
  assert.deepEqual(native[0].geometry, native[1].geometry, pre);
  assert.deepEqual(native[0].actual, native[1].actual, pre);
  for (const row of native) {
    assert.equal(row.frozen, true, pre);
    for (const [key, actual] of Object.entries(row.actual))
      assert.deepEqual(pen[key], actual, pre + ": source/native " + key);
  }
  const source = value.sourceCaps.find((r) => r.page === 2);
  assert.ok(
    source.caps.includes(cap === "round" ? 1 : cap === "square" ? 2 : 0),
    pre + ": actual PDF cap operand",
  );
  assert.deepEqual(pen.sourceTransform, pen.nativeTransform, pre);
  assert.equal(pen.sourceTransform[1], 0);
  assert.equal(pen.sourceTransform[2], 0);
  assert.equal(Math.abs(pen.sourceTransform[0]), Math.abs(pen.sourceTransform[3]));
  assert.equal(pen.sourceLineWidth, kind.startsWith("thick-") ? 8 : 0.525, pre);
  assert.equal(pen.minimumDeviceStroke, !kind.startsWith("thick-"), pre);
  assert.equal(
    pen.nativeLineWidth,
    kind.startsWith("thick-") ? 8 : value.nativeCanonicalWidth,
    pre,
  );
  assert.equal(pen.lineJoin, "miter", pre);
  assert.deepEqual(pen.dash, [], pre);
  const text = data.paints.filter(
    (p) => p.source.kind === "text-fill" || p.source.kind === "text-stroke",
  );
  const intersects = (rows) => {
    const pixels = new Set(rows.flatMap((p) => p.support));
    return paint.support.some((p) => pixels.has(p));
  };
  const all = intersects(text),
    earlier = intersects(text.filter((p) => p.source.paintId < id));
  const effect = data.effects.find((e) => e.paintId === id);
  assert.equal(effect.intersectsTextSupport, all, pre + ": actual all-text support intersection");
  assert.equal(
    effect.intersectsEarlierTextSupport,
    earlier,
    pre + ": actual earlier-text support intersection",
  );
  const probes = value.trace.calls.filter((r) => r.kind === "cap-probe" && r.paintId === id);
  assert.ok(probes.length > 0, pre + ": target must be examined in genuine reader query");
  return { data, paint, pen, effect, probes, all, earlier, id };
}
function positivePrerequisite(value, kind) {
  const evidence = capEvidence(value, kind);
  const probes = evidence.probes.filter(
    (p) =>
      p.blank &&
      p.boxes.some((b) => b[0] <= 0.38 && b[0] + b[2] >= 0.38 && b[1] <= 0.5 && b[1] + b[3] >= 0.5),
  );
  assert.ok(probes.length > 0, "CAP FIXTURE PREREQUISITE: real blank-body query must run");
  assert.ok(
    probes.some((p) => p.interior === true),
    "CAP FIXTURE PREREQUISITE: actual hasStrokeInteriorPixels must be true; old fallback must not already admit this fixture",
  );
  for (const p of probes) {
    assert.equal(p.border, true);
    assert.equal(p.assessment.clipLoss, 0);
    assert.equal(p.assessment.boundaryContact, false);
    assert.equal(p.assessment.occludedSameColor, 0);
    assert.equal(p.assessment.disturbedAt, null);
  }
  assert.equal(evidence.all, false);
  return evidence;
}
test("public stroke-cap butt control establishes genuine interior pixel and native endpoint candidate", async () => {
  const v = await readPublic("butt");
  positivePrerequisite(v, "butt");
  assertNormal(v);
  assertConsumption(v, "body", true);
  assertConsumption(v, "summary", false);
  assertConsumption(v, "protected", false);
  assert.ok(
    v.endpointPixel,
    "CAP FIXTURE PREREQUISITE: no native text-contribution pixel for endpoint fixtures",
  );
  console.log("CAP_ENDPOINT_PIXEL=" + v.endpointPixel.join(","));
});
for (const kind of ["round", "square"])
  test(`public minimum ${kind} cap preserves normal reader after native prerequisites`, async () => {
    const v = await readPublic(kind);
    positivePrerequisite(v, kind);
    // Only this assertion is the intended new policy RED.
    assertNormal(v);
    assertConsumption(v, "body", true);
    assertConsumption(v, "summary", false);
    assertConsumption(v, "protected", false);
  });
for (const kind of [
  "thick-round",
  "thick-square",
  "internal-round",
  "internal-square",
  "clip-round",
  "clip-square",
])
  test(`public ${kind} retains nonminimal/internal/clip rejection`, async () => {
    const v = await readPublic(kind),
      e = capEvidence(v, kind);
    if (kind.startsWith("thick-")) {
      assert.equal(e.pen.minimumDeviceStroke, false);
      assert.ok(e.probes.some((p) => p.interior));
    }
    if (kind.startsWith("internal-")) assert.ok(e.probes.every((p) => p.border === false));
    if (kind.startsWith("clip-")) assert.ok(e.probes.some((p) => p.assessment.clipLoss > 0));
    assert.ok(v.result.issues.some((i) => i.severity === "blocking"));
  });
for (const kind of [
  "endpoint-before-round",
  "endpoint-before-square",
  "endpoint-after-round",
  "endpoint-after-square",
])
  test(`public ${kind} rejects actual cap-endpoint intersection with text`, async () => {
    const v = await readPublic(kind),
      e = capEvidence(v, kind),
      after = kind.includes("-after-");
    assert.equal(e.all, true, "ENDPOINT PREREQUISITE: actual stroke/text support must intersect");
    assert.equal(e.earlier, after);
    const segment = e.paint.geometry.segments[0],
      end = Math.max(segment.x0, segment.x1) * 750;
    const text = e.data.paints.filter(
      (p) =>
        p.source.kind === "text-fill" &&
        (after ? p.source.paintId < e.id : p.source.paintId > e.id),
    );
    const textPixels = new Set(text.flatMap((p) => p.support));
    const capOnly = e.paint.support.filter((pixel) => pixel % 750 > end && textPixels.has(pixel));
    assert.ok(
      capOnly.length > 0,
      "ENDPOINT PREREQUISITE: actual overlapping pixel square must be wholly beyond the source segment endpoint",
    );
    if (after) {
      assert.ok(
        e.effect.changedPixels > 0,
        "ENDPOINT PREREQUISITE: native late cap must alter existing text pixels",
      );
      for (const pass of [1, 2])
        assert.ok(
          v.nativeStroke.some(
            (row) =>
              row.pass === pass &&
              row.source.operatorOrder === e.paint.source.operatorOrder &&
              row.source.callOrdinal === e.paint.source.callOrdinal &&
              row.changed.some((pixel) => capOnly.includes(pixel)),
          ),
          "ENDPOINT PREREQUISITE: actual late native cap changes an endpoint text-support pixel in both passes",
        );
    }
    for (const pass of [1, 2])
      assert.ok(
        v.nativeText.some(
          (row) =>
            row.pass === pass &&
            text.some(
              (p) =>
                p.source.operatorOrder === row.source.operatorOrder &&
                p.source.glyphOrdinal === row.source.glyphOrdinal &&
                p.source.callOrdinal === row.source.callOrdinal,
            ) &&
            row.contribution.some(
              ([pixel, before, afterValue]) => capOnly.includes(pixel) && before > afterValue,
            ),
        ),
        "ENDPOINT PREREQUISITE: endpoint intersection has actual ordered native text contribution in both passes",
      );
    assert.ok(v.result.issues.some((i) => i.severity === "blocking"));
    // Endpoint variants are authentic temporal/source negatives. Their added
    // stroke is also non-border; they are NOT claimed to isolate only the cap gate.
  });
test("public unknown PDF line-cap operand remains fail-closed", async () => {
  const v = await readPublic("unknown-cap");
  assert.ok(
    v.sourceCaps.some((r) => r.page === 2 && r.caps.includes(3)),
    "SOURCE PREREQUISITE: actual unsupported PDF cap operand",
  );
  assert.equal(v.readerError, "PDF_OBSERVED_READ_NOT_VERIFIED");
  assert.equal(v.released, true);
  assert.equal(v.restored, true);
});
test("public source round versus actual native square mismatch remains fail-closed", async () => {
  const v = await readPublic("round", 1, true);
  assert.ok(v.sourceCaps.some((r) => r.page === 2 && r.caps.includes(1)));
  assert.ok(v.mutations.some((r) => r.requested === "round" && r.actual === "square"));
  assert.equal(v.readerError, "PDF_OBSERVED_READ_NOT_VERIFIED");
  assert.equal(v.released, true);
  assert.equal(v.restored, true);
});
