// Independent public pretests. Native/source prerequisites are separate from
// missing temporal API and reader-policy RED. No authority or decision mocks.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdir, mkdtemp, rm, realpath } from "node:fs/promises";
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
  noopBackgroundFilename,
  noopBackgroundFixture,
} from "../fixtures/record-extract/noop-background-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const observation = {
  name: "public-noop-observation-only",
  enforce: "pre",
  transform(code, id) {
    const file = id.split("?")[0];
    function append(anchor, extra) {
      assert.equal(code.split(anchor).length, 2, "public observation anchor changed: " + anchor);
      code = code.replace(anchor, anchor + extra);
    }
    if (file === resolve(root, "lib/trace/record-extract/native-geometry-owner.ts")) {
      append(
        "          input.beforeGeometry?.(event);",
        "\n          globalThis.__NOOP_BEFORE__?.(event);",
      );
      append(
        "            input.afterGeometry?.(event, result);",
        "\n            globalThis.__NOOP_AFTER__?.(event);",
      );
    } else if (file === resolve(root, "lib/trace/record-extract/glyph-ink-observer.ts")) {
      append(
        "                if (event && hooksAlive()) beforeNative?.(event);",
        "\n                if (event && hooksAlive()) globalThis.__NOOP_TEXT_BEFORE__?.(event);",
      );
      append(
        "                  afterNative?.(event, result);",
        "\n                  globalThis.__NOOP_TEXT_AFTER__?.(event);",
      );
    } else if (file === resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts")) {
      append(
        "        const paintEffects = copyOwned(effects);",
        "\n        globalThis.__NOOP_BRIDGE__?.({effects: paintEffects, assessments, paints, support});",
      );
    } else if (file === resolve(root, "lib/trace/record-extract/observed-read.ts")) {
      append(
        "      assertObservedPageSet(finalPages);",
        "\n      globalThis.__NOOP_PAGES__?.(finalPages);",
      );
    } else return;
    return { code, map: null };
  },
};
let server, browser, origin, cache, dependencyPrefix;
before(async () => {
  await mkdir(resolve(root, "work"), { recursive: true });
  dependencyPrefix = "/@fs" + (await realpath(resolve(root, "node_modules"))) + "/";
  cache = await mkdtemp(resolve(root, "work/public-noop-"));
  server = await createServer({
    configFile: false,
    root,
    cacheDir: cache,
    plugins: [observation],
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
  const tab = await browser.newPage(),
    external = [],
    errors = [];
  tab.on("pageerror", (error) => errors.push(error.message));
  await tab.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(origin).origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Public no-op pretests</title>",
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
    await tab.goto(origin);
    const value = await tab.evaluate(
      async ({ name, context }) => {
        const { createObservedRecordReader, requireObservedInk } =
          await import("/lib/trace/record-extract/observed-read.ts");
        const assets = "/trace-pdfjs/6.3.289/";
        const pdfjs = await import(assets + "pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const response = await fetch("/tests/fixtures/record-extract/pdf/" + name);
        if (!response.ok) throw Error("PUBLIC_NOOP_FIXTURE_NOT_GENERATED");
        const bytes = await response.arrayBuffer();
        const hash = async (data) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)))
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("");
        context.sha256 = await hash(bytes);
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
        const native = [],
          nativeText = [],
          bridges = [],
          pending = new WeakMap(),
          pendingText = new WeakMap();
        let currentPage = 0,
          currentPass = 0;
        let originalPages;
        globalThis.__NOOP_PAGES__ = (pages) => {
          originalPages = pages;
        };
        // Public target-region reads are test-owned observations, independent
        // from bridge tile deltas and support masks. Original native calls and
        // return values are untouched. Positive glyph contribution means an
        // actual native glyph darkened this opaque-page pixel in BOTH passes.
        globalThis.__NOOP_TEXT_BEFORE__ = (event) => {
          if (currentPage !== 2 || event.kind !== "fill") return;
          pendingText.set(
            event,
            new Uint8ClampedArray(event.context.getImageData(34, 660, 546, 19).data),
          );
        };
        globalThis.__NOOP_TEXT_AFTER__ = (event) => {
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
              page: currentPage,
              pass: currentPass,
              source: {
                operatorOrder: event.operatorOrder,
                glyphOrdinal: event.glyphOrdinal,
                callOrdinal: event.callOrdinal,
                kind: "text-fill",
              },
              contribution,
            });
        };
        globalThis.__NOOP_BEFORE__ = (event) => {
          if (currentPage !== 2 || event.source?.kind !== "geometry-fill") return;
          const c = event.context.canvas;
          pending.set(
            event,
            new Uint8ClampedArray(event.context.getImageData(0, 0, c.width, c.height).data),
          );
        };
        globalThis.__NOOP_AFTER__ = (event) => {
          const previous = pending.get(event);
          if (!previous) return;
          pending.delete(event);
          const c = event.context.canvas;
          const next = event.context.getImageData(0, 0, c.width, c.height).data;
          // Reuse existing full native reads; diagnostic truncation never
          // changes changedPixels, support, or the assertions below.
          const diagnostic = name === "synthetic-noop-background-late-samecolor.pdf";
          const changedRGBA = [];
          let changedPixels = 0;
          for (let i = 0; i < previous.length; i += 4)
            if (
              previous[i] !== next[i] ||
              previous[i + 1] !== next[i + 1] ||
              previous[i + 2] !== next[i + 2] ||
              previous[i + 3] !== next[i + 3]
            ) {
              changedPixels++;
              if (diagnostic && changedRGBA.length < 256)
                changedRGBA.push([
                  i / 4,
                  Array.from(previous.slice(i, i + 4)),
                  Array.from(next.slice(i, i + 4)),
                ]);
            }
          const priorPixels = new Set(
            (diagnostic ? nativeText : [])
              .filter((row) => row.pass === currentPass)
              .flatMap((row) => row.contribution.map(([pixel]) => pixel)),
          );
          const priorContributionRGBA = [];
          for (const pixel of priorPixels) {
            if (priorContributionRGBA.length === 4096) break;
            const i = pixel * 4;
            priorContributionRGBA.push([
              pixel,
              Array.from(previous.slice(i, i + 4)),
              Array.from(next.slice(i, i + 4)),
            ]);
          }
          native.push({
            page: currentPage,
            pass: currentPass,
            source: { ...event.source },
            changedPixels,
            changedRGBA,
            changedRGBAOmitted: changedPixels - changedRGBA.length,
            priorContributionRGBA,
            priorContributionRGBAOmitted: priorPixels.size - priorContributionRGBA.length,
          });
        };
        globalThis.__NOOP_BRIDGE__ = ({ effects, assessments, paints, support }) => {
          if (currentPage !== 2) return;
          bridges.push({
            effects: effects.map((row) => ({ ...row })),
            assessments: assessments.map((row) => ({ ...row, source: { ...row.source } })),
            paints: paints.map((paint, index) => ({
              source: { ...paint.source },
              support: [...support.paints[index].support],
              clipped: [...support.paints[index].clipped],
            })),
          });
        };
        const originals = new Map(),
          wrapped = new WeakSet(),
          renders = [],
          frames = [],
          baselines = [],
          jobs = [],
          failures = [],
          canvases = [],
          contexts = [];
        let result, readerError, corePixel, coreEvidence;
        try {
          const pdf = await loading.promise,
            getPage = pdf.getPage.bind(pdf);
          pdf.getPage = async (number) => {
            const page = await getPage(number);
            if (!wrapped.has(page)) {
              wrapped.add(page);
              const render = page.render.bind(page);
              originals.set(number, { page, render });
              page.render = (options) => {
                renders.push(number);
                canvases.push(options.canvas);
                contexts.push(options.canvasContext);
                currentPage = number;
                currentPass = renders.filter((n) => n === number).length;
                const task = render(options);
                jobs.push(
                  task.promise
                    .then(async () => {
                      const c = options.canvas;
                      const data = new Uint8ClampedArray(
                        options.canvasContext.getImageData(0, 0, c.width, c.height).data,
                      );
                      frames.push({ page: number, hash: await hash(data) });
                    })
                    .catch((error) => failures.push({ name: error.name, message: error.message })),
                );
                return task;
              };
            }
            return page;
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
          await Promise.all(jobs);
          // Independent original renderer on a fresh canvas; no replacement
          // renderer, raster fixture, or synthesized bridge result is accepted.
          for (const [number, { page, render }] of originals) {
            const viewport = page.getViewport({ scale: 1 }),
              canvas = document.createElement("canvas");
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            try {
              await render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
              const data = canvas
                .getContext("2d")
                .getImageData(0, 0, canvas.width, canvas.height).data;
              baselines.push({ page: number, hash: await hash(data) });
              if (number === 2 && bridges.length === 1) {
                const text = bridges[0].paints.filter((p) => p.source.kind === "text-fill");
                outer: for (const paint of text)
                  for (const pixel of paint.support) {
                    const x = pixel % canvas.width,
                      y = Math.floor(pixel / canvas.width),
                      i = pixel * 4;
                    if (
                      x >= 34 &&
                      x < 580 &&
                      y >= 660 &&
                      y < 679 &&
                      data[i] < 255 &&
                      data[i + 1] === data[i] &&
                      data[i + 2] === data[i] &&
                      data[i + 3] === 255
                    ) {
                      const contributions = [1, 2].map((pass) =>
                        nativeText.find(
                          (row) =>
                            row.pass === pass &&
                            row.source.operatorOrder === paint.source.operatorOrder &&
                            row.source.glyphOrdinal === paint.source.glyphOrdinal &&
                            row.source.callOrdinal === paint.source.callOrdinal &&
                            row.contribution.some(
                              ([point, before, after]) =>
                                point === pixel && before > after && after === data[i],
                            ),
                        ),
                      );
                      if (contributions.every(Boolean)) {
                        corePixel = [x, y, data[i]];
                        coreEvidence = {
                          source: { ...paint.source },
                          passes: contributions.map((row) => row.pass),
                          contribution: contributions.map((row) =>
                            row.contribution.find(([point]) => point === pixel),
                          ),
                        };
                        break outer;
                      }
                    }
                  }
              }
            } finally {
              canvas.width = canvas.height = 0;
            }
          }
          const original = originalPages?.[1];
          const proof = original && requireObservedInk(original)?.pixels;
          const rejects = (run) => {
            try {
              run();
              return false;
            } catch {
              return true;
            }
          };
          const effects = proof?.paintEffects();
          const capability = {
            real: !!proof,
            frozen: !!effects && Object.isFrozen(effects) && effects.every(Object.isFrozen),
            cloneUnregistered: !!original && requireObservedInk({ ...original }) === undefined,
            copiedProofRejected:
              !!proof &&
              rejects(() => requireObservedInk({ ...original, textInk: { pixels: proof } })),
            unknownNumericProofRejected:
              !!proof &&
              rejects(() =>
                requireObservedInk({
                  ...original,
                  textInk: {
                    pixels: {
                      paintEffects: () => [
                        { paintId: 0, changedPixels: 0, intersectsEarlierTextSupport: false },
                      ],
                      assessments: () => [{ paintId: 0, source: { paintId: 0, kind: "unknown" } }],
                    },
                  },
                }),
              ),
          };
          await reader.destroy();
          capability.revoked = !!proof && rejects(() => proof.paintEffects());
          return {
            result,
            readerError,
            failures,
            renders,
            frames,
            baselines,
            bridges,
            native,
            corePixel,
            coreEvidence,
            nativeText,
            context,
            capability,
            released: canvases.every((c) => c.width === 0 && c.height === 0),
            restored: contexts.every((c) =>
              [
                "fill",
                "stroke",
                "fillText",
                "strokeText",
                "clip",
                "save",
                "restore",
                "drawImage",
              ].every((key) => !Object.hasOwn(c, key)),
            ),
          };
        } finally {
          delete globalThis.__NOOP_BEFORE__;
          delete globalThis.__NOOP_AFTER__;
          delete globalThis.__NOOP_BRIDGE__;
          delete globalThis.__NOOP_PAGES__;
          delete globalThis.__NOOP_TEXT_BEFORE__;
          delete globalThis.__NOOP_TEXT_AFTER__;
          await reader.destroy();
          await loading.destroy();
        }
      },
      {
        name: noopBackgroundFilename(kind),
        context: { ...noopBackgroundFixture().context, extractorVersion: "TRACE-extract-2" },
      },
    );
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    return value;
  } finally {
    await tab.close();
  }
}

function prerequisites(value) {
  const pre = "NATIVE PREREQUISITE, not policy/API RED";
  assert.equal(value.readerError, undefined, pre + ": " + value.readerError);
  assert.deepEqual(value.failures, [], pre);
  assert.deepEqual(value.renders, [1, 1, 2, 2, 3, 3], pre);
  assert.equal(value.baselines.length, 3, pre);
  for (const baseline of value.baselines) {
    const rows = value.frames.filter((r) => r.page === baseline.page);
    assert.equal(rows.length, 2, pre);
    assert.ok(
      rows.every((r) => r.hash === baseline.hash),
      pre + ": full RGBA mismatch",
    );
  }
  assert.equal(value.bridges.length, 1, pre + ": genuine bridge output missing");
  assert.equal(value.released, true, pre);
  assert.equal(value.restored, true, pre);
  assert.equal(value.result.identity, "matched", pre);
  for (const canary of Object.values(CANARIES))
    assert.equal(JSON.stringify(value.result).includes(canary), false);
  const first = value.native.filter((r) => r.pass === 1),
    second = value.native.filter((r) => r.pass === 2);
  assert.deepEqual(
    first.map(({ source, changedPixels }) => ({ source, changedPixels })),
    second.map(({ source, changedPixels }) => ({ source, changedPixels })),
    pre,
  );
  const bridge = value.bridges[0];
  for (const paint of bridge.paints.filter((p) => p.source.kind === "geometry-fill")) {
    const matches = first.filter(
      (r) =>
        r.source.operatorOrder === paint.source.operatorOrder &&
        r.source.callOrdinal === paint.source.callOrdinal &&
        r.source.kind === paint.source.kind,
    );
    assert.equal(matches.length, 1, pre + ": native/source join");
    const effect = bridge.effects.find((r) => r.paintId === paint.source.paintId);
    assert.ok(effect, pre + ": actual effect missing");
    assert.equal(
      effect.changedPixels,
      matches[0].changedPixels,
      pre + ": native per-paint RGBA mismatch",
    );
  }
  return bridge;
}

function fillEvidence(bridge) {
  const fills = bridge.paints.filter((p) => p.source.kind === "geometry-fill");
  assert.equal(fills.length, 1, "FIXTURE PREREQUISITE: exactly one authored fill");
  const fill = fills[0],
    id = fill.source.paintId;
  const text = bridge.paints.filter(
    (p) => p.source.kind === "text-fill" || p.source.kind === "text-stroke",
  );
  const intersects = (rows) => {
    const points = new Set(rows.flatMap((p) => p.support));
    return fill.support.some((pixel) => points.has(pixel));
  };
  const effect = bridge.effects.find((row) => row.paintId === id);
  return {
    fill,
    effect,
    row: bridge.assessments.find((r) => r.paintId === id),
    earlier: intersects(text.filter((p) => p.source.paintId < id)),
    future: intersects(text.filter((p) => p.source.paintId > id)),
    earlierCount: text.filter((p) => p.source.paintId < id).length,
    all: intersects(text),
  };
}
function normal(value) {
  assert.equal(
    value.result.issues.some((i) => i.severity === "blocking"),
    false,
    "POLICY RED: genuine no-op background must be admitted",
  );
  assert.deepEqual(
    value.result.data.grades.map((r) => [
      r.grade,
      r.semester,
      r.subject,
      r.credits,
      r.achievement,
      r.rank,
      r.rawScore,
      r.subjectMean,
    ]),
    EXPECTED_GRADES,
  );
  assert.deepEqual(
    value.result.data.grades.map((r) => r.rawValues),
    EXPECTED_RAW,
  );
  assert.deepEqual(
    value.result.data.attendance.map((r) => r.schoolDays),
    [190, 110],
  );
  assert.equal(value.result.data.activities.length, 7);
  for (const row of [
    ...value.result.data.grades,
    ...value.result.data.attendance,
    ...value.result.data.activities,
  ]) {
    assert.ok(row.sourceRef.length > 0);
    for (const ref of row.sourceRef) {
      assert.equal(ref.attachmentId, value.context.attachmentId);
      assert.equal(ref.sha256, value.context.sha256);
      assert.equal(ref.method, "pdf-text");
      assert.equal(ref.layoutVersion, "TRACE-neis-ruled-1");
    }
  }
}

test("public no-op control measures an authentic opaque-page text-contribution pixel for PDF generation", async () => {
  const value = await readPublic("control");
  prerequisites(value);
  normal(value);
  assert.ok(
    value.corePixel,
    "FIXTURE PREREQUISITE: no actual grayscale opaque-page pixel with native glyph contribution in both passes",
  );
  assert.deepEqual(value.coreEvidence.passes, [1, 2]);
  assert.ok(
    value.coreEvidence.contribution.every(
      ([, before, after]) => before > after && after === value.corePixel[2],
    ),
  );
  console.log("PUBLIC_NOOP_CORE_PIXEL=" + value.corePixel.join(","));
  console.log("PUBLIC_NOOP_CORE_EVIDENCE=" + JSON.stringify(value.coreEvidence));
});

test("public no-op evidence remains owned, unforgeable and revoked after destroy", async () => {
  const value = await readPublic("control");
  prerequisites(value);
  assert.deepEqual(value.capability, {
    real: true,
    frozen: true,
    cloneUnregistered: true,
    copiedProofRejected: true,
    unknownNumericProofRejected: true,
    revoked: true,
  });
});

for (const kind of ["before-all", "prior-disjoint", "blank-body"]) {
  test(`public ${kind} authentic source/native prerequisites and temporal effect API`, async () => {
    const value = await readPublic(kind),
      e = fillEvidence(prerequisites(value));
    assert.equal(e.effect.changedPixels, 0, "FIXTURE PREREQUISITE: fill must be native unchanged");
    assert.equal(e.earlier, false);
    assert.equal(e.future, kind !== "blank-body");
    assert.equal(e.effect.intersectsTextSupport, e.all);
    if (kind === "prior-disjoint")
      assert.ok(e.earlierCount > 0, "FIXTURE PREREQUISITE: prior disjoint text required");
    if (kind === "before-all") assert.equal(e.earlierCount, 0);
    if (kind === "blank-body")
      assert.ok(e.earlierCount > 0, "FIXTURE PREREQUISITE: spatial no-op after prior text");
    assert.equal(
      e.effect.intersectsEarlierTextSupport,
      false,
      "API RED: authenticated earlier-text support evidence missing or incorrect",
    );
  });
  test(`public ${kind} normal reader admits the unchanged fill`, async () => {
    const value = await readPublic(kind),
      e = fillEvidence(prerequisites(value));
    assert.equal(e.effect.changedPixels, 0);
    assert.equal(e.earlier, false);
    normal(value);
  });
}
for (const kind of [
  "late-white",
  "late-samecolor",
  "before-samecolor",
  "clipped-noop",
  "visible-fill",
]) {
  test(`public ${kind} retains temporal, clip and nontext rejection`, async () => {
    const value = await readPublic(kind);
    if (kind === "late-samecolor") {
      const fills = value.bridges.flatMap((b) =>
        b.paints
          .filter((paint) => paint.source.kind === "geometry-fill")
          .map((fill) => {
            const native = value.native
              .filter(
                (row) =>
                  row.source.operatorOrder === fill.source.operatorOrder &&
                  row.source.callOrdinal === fill.source.callOrdinal &&
                  row.source.kind === fill.source.kind,
              )
              .map((row) => {
                const rgba = row.priorContributionRGBA.filter(([pixel]) =>
                  fill.support.includes(pixel),
                );
                const seen = new Set(rgba.map(([pixel]) => pixel));
                return {
                  ...row,
                  priorContributionRGBA: rgba,
                  missingNativeJoin: fill.support.filter((pixel) => !seen.has(pixel)),
                };
              });
            return {
              source: fill.source,
              support: fill.support,
              native,
              missingNativePasses: [1, 2].filter((pass) => !native.some((r) => r.pass === pass)),
              effect: b.effects.find((row) => row.paintId === fill.source.paintId),
              earlierNativeText: value.nativeText.flatMap((row) => {
                const paint = b.paints.find(
                  (paint) =>
                    paint.source.paintId < fill.source.paintId &&
                    paint.source.kind === row.source.kind &&
                    paint.source.operatorOrder === row.source.operatorOrder &&
                    paint.source.glyphOrdinal === row.source.glyphOrdinal &&
                    paint.source.callOrdinal === row.source.callOrdinal,
                );
                const contribution = row.contribution.filter(([pixel]) =>
                  fill.support.includes(pixel),
                );
                return paint && contribution.length
                  ? [{ pass: row.pass, source: row.source, contribution }]
                  : [];
              }),
              disturbedText: b.assessments.filter((row) => row.disturbedAt === fill.source.paintId),
            };
          }),
      );
      console.log(
        "PUBLIC_LATE_SAMECOLOR_DIAGNOSTIC=" +
          JSON.stringify({
            fills,
            missingBridgeFill: fills.length === 0,
            changedRGBACopyLimit: 256,
            priorContributionRGBACopyLimit: 4096,
          }),
      );
    }
    const bridge = prerequisites(value),
      e = fillEvidence(bridge);
    if (kind === "late-samecolor") {
      assert.equal(
        e.effect.changedPixels,
        0,
        "FIXTURE PREREQUISITE: late samecolor MUST be native unchanged",
      );
      assert.equal(
        e.earlier,
        true,
        "FIXTURE PREREQUISITE: actual earlier glyph support intersection",
      );
      for (const pass of [1, 2])
        assert.ok(
          value.nativeText.some(
            (native) =>
              native.pass === pass &&
              bridge.paints.some(
                (paint) =>
                  paint.source.kind === "text-fill" &&
                  paint.source.paintId < e.fill.source.paintId &&
                  paint.source.operatorOrder === native.source.operatorOrder &&
                  paint.source.glyphOrdinal === native.source.glyphOrdinal &&
                  paint.source.callOrdinal === native.source.callOrdinal &&
                  native.contribution.some(
                    ([pixel, before, after]) =>
                      before > after &&
                      paint.support.includes(pixel) &&
                      e.fill.support.includes(pixel),
                  ),
              ),
          ),
          "FIXTURE PREREQUISITE: native unchanged cover must overlap actual positive earlier glyph contribution",
        );
      assert.ok(
        bridge.assessments.some(
          (r) =>
            (r.source.kind === "text-fill" || r.source.kind === "text-stroke") &&
            r.disturbedAt === e.fill.source.paintId,
        ),
        "FIXTURE PREREQUISITE: unchanged opaque overwrite must disturb prior text",
      );
    } else if (kind === "clipped-noop") {
      assert.equal(e.effect.changedPixels, 0);
      assert.ok(e.row.clipLoss > 0);
    } else
      assert.ok(e.effect.changedPixels > 0, "FIXTURE PREREQUISITE: actual changed pixels required");
    if (kind === "late-white") assert.equal(e.earlier, true);
    assert.ok(
      value.result.issues.some((i) => i.severity === "blocking"),
      "unsafe fill must retain blocking rejection",
    );
  });
}
