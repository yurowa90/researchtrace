// Public white fixture only. Faults instrument generated candidate code, never disk products.
// Internal first-error identity and the outer public error code are separate assertions.
import { viteZodPrefix } from "./vite-zod-path.mjs";
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import ts from "typescript";
import {
  SINGLE_FILL_BACKGROUND_SHA256,
  singleFillBackgroundFixture,
} from "../fixtures/record-extract/single-fill-background-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const bridgePath = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
const rawSha = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const candidatePath = resolve(root, "scripts/p8-single-fill-background-candidate.mjs");
const candidateSha = "7368c22b0dea1bf022f1918d2dd6043fda9aaaee731f26fe11be1a36c84f9388";
const frozenGeneratedSha = "726d7b176c3c9bc62bd396d0b07e210325c24ef20404f941318914e0518c6274";
const hook = "globalThis.__P8_BACKGROUND_FAULT__";
const spec = singleFillBackgroundFixture("white");
const assets = "/trace-pdfjs/6.3.289/",
  pdfPrefix = "/tests/fixtures/record-extract/pdf/";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
let browser,
  server,
  cache,
  origin,
  zodPrefix,
  generatedSha,
  transformed = 0,
  originalHash;
const parse = (code) => ts.createSourceFile("candidate.ts", code, ts.ScriptTarget.Latest, true);
function all(node, predicate) {
  const found = [];
  const walk = (n) => {
    if (predicate(n)) found.push(n);
    ts.forEachChild(n, walk);
  };
  walk(node);
  return found;
}
function only(rows, label) {
  assert.equal(rows.length, 1, label);
  return rows[0];
}
const named = (node, name) => !!node && ts.isIdentifier(node) && node.text === name;
function instrument(candidate) {
  assert.equal(hash(candidate), generatedSha, "EXACT_GENERATED_CODE_SNAPSHOT");
  const file = parse(candidate);
  assert.equal(file.parseDiagnostics.length, 0);
  const additions = [];
  const add = (at, label, body) =>
    additions.push({
      at,
      text: `/* BG_FAULT_BEGIN:${label} */\n${body}\n/* BG_FAULT_END:${label} */`,
    });
  const marked = (label) => {
    const begin = `/* P8_SINGLE_FILL_BACKGROUND:BEGIN:${label} */`,
      end = `/* P8_SINGLE_FILL_BACKGROUND:END:${label} */`;
    assert.equal(candidate.split(begin).length, 2);
    assert.equal(candidate.split(end).length, 2);
    return { start: candidate.indexOf(begin), end: candidate.indexOf(end) + end.length };
  };
  const issuance = marked("issuance"),
    copy = marked("dependencyCopy"),
    scratch = marked("scratchRelease");
  add(
    issuance.start,
    "beforeIssuance",
    `${hook}?.beforeIssuance(singleFillObservations, effects, paints);`,
  );
  add(
    issuance.end,
    "afterValidation",
    `${hook}?.afterValidation(singleFillObservations, effects);`,
  );
  add(copy.start, "beforeDependencyReserve", `${hook}?.beforeDependencyReserve();`);
  add(
    scratch.end,
    "scratchReleased",
    `${hook}?.scratchReleased(__p8SingleFillBackgroundScratchHeld);`,
  );
  const arrow = (name) =>
    only(
      all(
        file,
        (n) =>
          ts.isVariableDeclaration(n) &&
          named(n.name, name) &&
          n.initializer &&
          ts.isArrowFunction(n.initializer),
      ),
      name,
    ).initializer;
  const reserve = arrow("reserveSingleFill"),
    visit = arrow("visitMarker"),
    close = arrow("closeSingleFillWork");
  for (const fn of [reserve, visit, close]) assert.ok(ts.isBlock(fn.body));
  add(
    reserve.body.statements[0].getStart(file),
    "reserveFailure",
    `if (${hook}?.reserveFailure(bytes)) {
    const fault = resourceError(); ${hook}.born(fault); throw fault;
  }`,
  );
  add(
    visit.body.statements[0].getStart(file),
    "visitFailure",
    `if (${hook}?.visitFailure()) {
    const fault = resourceError(); ${hook}.born(fault); throw fault;
  }`,
  );
  add(
    close.body.end - 1,
    "workClosed",
    `${hook}?.workClosed(singleFillWorking, singleFillObservations === undefined);`,
  );
  const deps = only(
    file.statements.filter(
      (n) => ts.isFunctionDeclaration(n) && named(n.name, "singleFillBackgroundDependenciesValid"),
    ),
    "dependency helper",
  );
  add(deps.body.statements[0].getStart(file), "dependencyEntry", `${hook}?.dependencyEntry();`);
  const globalCheck = only(
    all(
      file,
      (n) =>
        ts.isIfStatement(n) &&
        n.expression.getText(file).replace(/\s+/g, "").includes("effects.length!==paints.length"),
    ),
    "unchanged global check",
  );
  add(
    globalCheck.getStart(file),
    "beforeGlobal",
    `${hook}?.beforeGlobal(effects, singleFillProofs?.size ?? 0,
    singleFillRetained !== undefined, getPixelRegionStats(regionBudget).retainedBytes);`,
  );
  const bridgeFactory = only(
    file.statements.filter(
      (n) => ts.isFunctionDeclaration(n) && named(n.name, "createTwoPassPixelBridge"),
    ),
    "bridge factory declaration",
  );
  const observePage = only(
    all(bridgeFactory, (n) => ts.isMethodDeclaration(n) && named(n.name, "observePage")),
    "bridge observePage method",
  );
  assert.ok(ts.isObjectLiteralExpression(observePage.parent));
  assert.ok(ts.isReturnStatement(observePage.parent.parent));
  assert.equal(observePage.parent.parent.parent, bridgeFactory.body);
  const outerTry = only(
    observePage.body.statements.filter(
      (n) => ts.isTryStatement(n) && n.catchClause && n.finallyBlock,
    ),
    "observePage direct try/catch/finally",
  );
  const outerCatch = outerTry.catchClause;
  // Other catches also revoke the budget. Bind the direct method boundary and
  // its complete cleanup/error-cloning body, not the shared first statement.
  assert.deepEqual(
    outerCatch.block.statements.map((n) => n.getText(file).replace(/\s+/g, "")),
    [
      "revokeClosedBudget(regionBudget);",
      "regionLifetime?.dispose();",
      "if(resultSession){resultSession.revoke();}",
      "region?.dispose();",
      "releaseStrokeBuffers();",
      "if(errorinstanceofError&&error.message===LIMIT)thrownewError(LIMIT);",
      "returnreject();",
    ],
    "outer failure boundary",
  );
  assert.equal(outerTry.finallyBlock.statements[0].getText(file), "closeSingleFillWork();");
  assert.equal(outerCatch.variableDeclaration.name.getText(file), "error");
  add(
    outerCatch.block.statements[0].getStart(file),
    "outerFailure",
    `${hook}?.outerFailure(error);`,
  );
  let output = candidate;
  for (const insertion of [...additions].sort((a, b) => b.at - a.at))
    output = output.slice(0, insertion.at) + insertion.text + output.slice(insertion.at);
  let restored = output;
  for (const insertion of additions) {
    assert.equal(restored.split(insertion.text).length, 2);
    restored = restored.replace(insertion.text, "");
  }
  assert.equal(restored, candidate, "FAULT_INSERT_REMOVAL_EXACT_CANDIDATE");
  assert.equal(parse(output).parseDiagnostics.length, 0);
  return output;
}
before(async () => {
  const raw = await readFile(bridgePath, "utf8");
  assert.equal(hash(raw), rawSha);
  assert.equal(
    hash(await readFile(candidatePath)),
    candidateSha,
    "FROZEN_CANDIDATE_IMPLEMENTATION",
  );
  assert.match(SINGLE_FILL_BACKGROUND_SHA256.white ?? "", /^[a-f0-9]{64}$/);
  assert.equal(
    hash(await readFile(resolve(root, pdfPrefix.slice(1), spec.filename))),
    SINGLE_FILL_BACKGROUND_SHA256.white,
  );
  assert.equal(
    hash(await readFile(resolve(root, "public", assets.slice(1), "pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  const api = await import("../../scripts/p8-single-fill-background-candidate.mjs");
  assert.equal(typeof api.createSingleFillBackgroundCandidate, "function", "BACKGROUND_API_ABSENT");
  const candidate = await api.createSingleFillBackgroundCandidate(root, { enabled: true });
  const prepared = await candidate.transform(raw, bridgePath),
    generated = typeof prepared === "string" ? prepared : prepared.code;
  generatedSha = hash(generated);
  assert.equal(generatedSha, frozenGeneratedSha, "FROZEN_GENERATED_CANDIDATE");
  const faultCode = instrument(generated);
  cache = await mkdtemp(resolve(tmpdir(), "single-fill-background-fault-"));
  zodPrefix = await viteZodPrefix(root);
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [
      {
        name: "public-generated-background-fault",
        enforce: "pre",
        configResolved(config) {
          candidate.configResolved(config);
        },
        async transform(code, id) {
          if (id !== bridgePath) return;
          assert.equal(code, raw);
          const result = await candidate.transform(code, id),
            value = typeof result === "string" ? result : result.code;
          assert.equal(value, generated);
          assert.equal(hash(value), generatedSha);
          transformed++;
          return { code: faultCode, map: null };
        },
      },
    ],
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
  const original = await run("original");
  assert.equal(original.frames.length, 1);
  originalHash = original.frames[0];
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

async function run(mode) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage(),
      denied = [],
      errors = [],
      product = mode !== "original";
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.method() !== "GET" || url.origin !== new URL(origin).origin || url.search) {
        denied.push(url.pathname);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html dir="ltr"><title>Public background faults</title></html>',
          headers: {
            "Content-Security-Policy":
              "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; font-src 'self' data: blob:; img-src data: blob:; base-uri 'none'; form-action 'none'; frame-src 'none'",
          },
        });
      if (
        url.pathname === pdfPrefix + spec.filename ||
        url.pathname.startsWith(assets) ||
        (product && (url.pathname.startsWith("/lib/trace/") || url.pathname.startsWith(zodPrefix)))
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const report = await page.evaluate(
      async ({ mode, product, spec, expected, assets, pdfPrefix }) => {
        const need = (ok, code) => {
          if (!ok) throw Error(code);
        };
        const sha = async (bytes) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("");
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        const result = {
          frames: [],
          error: null,
          returned: false,
          inspection: null,
          events: {
            beforeIssuance: 0,
            afterValidation: 0,
            copy: 0,
            dependencyEntries: 0,
            global: 0,
            localInvalid: false,
            tamperApplied: 0,
            restored: false,
            maxProofs: 0,
            positiveRetainedBeforeGlobal: false,
            workClosed: 0,
            workZero: true,
            scratchReleased: 0,
            scratchZero: true,
            injected: 0,
            outerFailure: 0,
            internalIdentity: false,
            internalCode: null,
          },
          cleanup: {},
        };
        const events = result.events,
          borrowed = [],
          contexts = [];
        let api, bridge, budget, loading, pixels, inspection, sourceOrders;
        let depId,
          savedRow,
          savedId,
          reserveArmed = false,
          visitArmed = false,
          visitCount = 0,
          born;
        globalThis.__P8_BACKGROUND_FAULT__ = {
          beforeDependencyReserve() {
            events.copy++;
            reserveArmed = mode === "deps-reserve";
          },
          reserveFailure(bytes) {
            if (!reserveArmed) return false;
            need(bytes === 72, "EXACT_ONE_DEP_RESERVATION");
            reserveArmed = false;
            return true;
          },
          dependencyEntry() {
            events.dependencyEntries++;
            if (mode === "deps-visit") {
              visitArmed = true;
              visitCount = 0;
            }
          },
          visitFailure() {
            if (!visitArmed || ++visitCount !== 2) return false;
            visitArmed = false;
            return true; // helper entry succeeds; first dependency visit fails
          },
          born(error) {
            need(!born, "FIRST_INJECTION_ONLY");
            born = error;
            events.injected++;
          },
          beforeIssuance(observations, effects, paints) {
            events.beforeIssuance++;
            need(observations?.length === 1, "ONE_SELECTED_WHITE_FRONT");
            const observation = observations[0];
            need(
              observation.valid && observation.contributed && observation.dependencies.length === 1,
              "POSITIVE_PREDEP_CONTROL",
            );
            depId = observation.dependencies[0];
            savedRow = effects[depId];
            savedId = savedRow?.paintId;
            need(
              savedRow &&
                savedId === depId &&
                savedRow.changedPixels === 0 &&
                savedRow.intersectsEarlierTextSupport === false,
              "ORIGINAL_BACKGROUND_NOOP_EFFECT",
            );
            need(
              paints[depId].source.kind === "geometry-fill" &&
                paints[depId].source.operatorOrder === sourceOrders.background &&
                paints[observation.front].source.operatorOrder === sourceOrders.front &&
                paints[observation.rear].source.operatorOrder === sourceOrders.rear,
              "SOURCE_DEPENDENCY_BINDING",
            );
            if (mode === "dep-id" || mode === "transient-id") {
              savedRow.paintId = -1;
              events.tamperApplied++;
            }
            if (mode === "dep-missing") {
              effects.length = depId; // real absence + length mismatch, not a sparse-array hole
              events.tamperApplied++;
            }
          },
          afterValidation(observations) {
            events.afterValidation++;
            need(observations?.length === 1, "SAME_SELECTED_FRONT");
            events.localInvalid = observations[0].valid === false;
            if (mode === "transient-id") {
              savedRow.paintId = savedId;
              events.restored = true;
            }
          },
          beforeGlobal(effects, proofs, retained, retainedBytes) {
            events.global++;
            events.maxProofs = Math.max(events.maxProofs, proofs);
            events.positiveRetainedBeforeGlobal = retained === true && retainedBytes > 0;
            if (mode === "post-issuance-id") {
              need(
                proofs === 1 && retained && retainedBytes > 0,
                "PROOF_RETAINED_BEFORE_GLOBAL_FAULT",
              );
              need(effects[depId] === savedRow, "SAME_BACKGROUND_EFFECT");
              savedRow.paintId = -1;
              events.tamperApplied++;
            }
          },
          outerFailure(error) {
            events.outerFailure++;
            events.internalIdentity = born !== undefined && error === born;
            events.internalCode = error.message;
          },
          workClosed(bytes, absent) {
            events.workClosed++;
            events.workZero &&= bytes === 0 && absent;
          },
          scratchReleased(held) {
            events.scratchReleased++;
            events.scratchZero &&= held === 0;
          },
        };
        try {
          if (product) {
            const [b, r, a, s, l, p] = await Promise.all([
              import("/lib/trace/record-extract/two-pass-pixel-bridge.ts"),
              import("/lib/trace/record-extract/pinned-page-replay.ts"),
              import("/lib/trace/record-extract/read-adapter.ts"),
              import("/lib/trace/record-extract/pdf-structure.ts"),
              import("/lib/trace/record-extract/ruled-layout.ts"),
              import("/lib/trace/record-extract/pixel-region-index.ts"),
            ]);
            need(
              b === (await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts")),
              "CANONICAL_BRIDGE",
            );
            api = { ...b, ...r, ...a, ...s, ...l, ...p };
            bridge = api.createTwoPassPixelBridge(document);
            budget = api.createPixelRegionBudget();
          }
          const pdfjs = await import(assets + "pdf.mjs");
          need(pdfjs.version === "6.3.289", "PINNED_PDFJS");
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const response = await fetch(pdfPrefix + spec.filename);
          need(response.ok, "PUBLIC_WHITE_FIXTURE");
          const bytes = await response.arrayBuffer();
          need((await sha(bytes)) === expected, "PUBLIC_WHITE_SHA");
          loading = pdfjs.getDocument({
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
          const pdf = await loading.promise;
          need(pdf.numPages === 1, "ONE_PAGE");
          const page = await pdf.getPage(1),
            viewport = page.getViewport({ scale: 1 });
          need(viewport.width === 750 && viewport.height === 1050, "FIXED_GRID");
          const raw = await page.getOperatorList();
          const glyphs = raw.fnArray.flatMap((op, i) => (op === pdfjs.OPS.showText ? [i] : []));
          const backgrounds = raw.fnArray.flatMap((op, i) =>
            op === pdfjs.OPS.constructPath &&
            raw.argsArray[i]?.[0] === pdfjs.OPS.fill &&
            raw.argsArray[i]?.[2] &&
            same(Array.from(raw.argsArray[i][2]), [25, 890, 70, 935])
              ? [i]
              : [],
          );
          need(
            glyphs.length === 2 && backgrounds.length === 1 && backgrounds[0] < glyphs[0],
            "SOURCE_ONLY_WHITE_BINDING",
          );
          sourceOrders = { background: backgrounds[0], front: glyphs[0], rear: glyphs[1] };
          const refs = [
            ...new Set(
              raw.fnArray.flatMap((op, i) =>
                op === pdfjs.OPS.setFont ? [raw.argsArray[i][0]] : [],
              ),
            ),
          ];
          await Promise.all(refs.map((id) => new Promise((done) => page.commonObjs.get(id, done))));
          const frame = async (ctx) => sha(new Uint8Array(ctx.getImageData(0, 0, 750, 1050).data));
          if (!product) {
            const canvas = document.createElement("canvas");
            canvas.width = 750;
            canvas.height = 1050;
            borrowed.push(canvas);
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            await page.render({
              canvas,
              canvasContext: ctx,
              viewport,
              background: "rgb(255,255,255)",
            }).promise;
            result.frames.push(await frame(ctx));
            result.returned = true;
          } else {
            const source = api.snapshotPdfOperators(raw, pdfjs.OPS.constructPath),
              controller = new AbortController();
            const replay = api.createPinnedPageReplay({
              page,
              source,
              OPS: pdfjs.OPS,
              viewport,
              signal: controller.signal,
            });
            let structure;
            try {
              const output = await bridge.observePage({
                signal: controller.signal,
                operators: source,
                OPS: pdfjs.OPS,
                viewport,
                supportedPaints: "fill-and-stroke",
                supportedClips: "rectangular-end-path",
                supportedGeometry: "source-paths",
                regionBudget: budget,
                resolveFont: (id) => page.commonObjs.get(id),
                render({ canvas, context, operationsFilter }) {
                  borrowed.push(canvas);
                  contexts.push(context);
                  const task = replay.render({ canvas, context, operationsFilter });
                  return {
                    cancel: () => task.cancel(),
                    promise: task.promise.then(async () => {
                      result.frames.push(await frame(context));
                    }),
                  };
                },
                getTextPaints: () =>
                  (structure = api.collectPageStructure(
                    source,
                    { page: 1, width: 750, height: 1050, transform: viewport.transform },
                    pdfjs.OPS,
                    replay.getRecordedBBoxes(),
                    { sourceRules: true },
                  )).textPaints ?? [],
              });
              pixels = output.pixels;
              need(
                pixels.finalFrameVerified && result.frames.length === 2,
                "COMPLETE_NATIVE_PASSES",
              );
              result.returned = true;
              const before = JSON.stringify(pixels.assessments),
                effectsBefore = JSON.stringify(pixels.paintEffects());
              const markers = pixels
                .geometry()
                .filter(
                  (g) =>
                    g.segments.length === 1 &&
                    same(
                      [g.segments[0].x0, g.segments[0].y0, g.segments[0].x1, g.segments[0].y1],
                      spec.target,
                    ),
                );
              const cells = api.closedCells(1, structure.rules, output.layoutItems);
              const targets = cells?.filter((c) => same([c.x0, c.y0, c.x1, c.y1], spec.target));
              need(
                markers.length === 1 && targets?.length === 1 && targets[0].items.length === 0,
                "EXACT_EMPTY_MARKER_TARGET",
              );
              const target = targets[0],
                tile = [target.x0, target.y0, target.x1 - target.x0, target.y1 - target.y0];
              need(
                (structure.textPaints ?? []).every(
                  ({ bbox }) =>
                    !(
                      bbox[0] < tile[0] + tile[2] &&
                      bbox[0] + bbox[2] > tile[0] &&
                      bbox[1] < tile[1] + tile[3] &&
                      bbox[1] + bbox[3] > tile[1]
                    ),
                ),
                "SOURCE_BBOX_HOLD_UNCHANGED",
              );
              pixels.assertCurrentSourceFonts();
              inspection = pixels.inspectMarker(markers[0].paintId, [tile]);
              pixels.assertCurrentSourceFonts();
              result.inspection = {
                status: inspection.status,
                reason: inspection.status === "verified" ? null : inspection.reason,
              };
              result.publicUnchanged =
                before === JSON.stringify(pixels.assessments) &&
                effectsBefore === JSON.stringify(pixels.paintEffects());
            } catch (error) {
              result.error = error.message;
            }
            result.cleanup.retainedBeforeDispose = api.getPixelRegionStats(budget).retainedBytes;
          }
        } finally {
          try {
            bridge?.dispose();
            if (budget)
              result.cleanup.retainedBytes = api.getPixelRegionStats(budget).retainedBytes;
            if (inspection) {
              try {
                void inspection.status;
                result.cleanup.inspectionRevoked = false;
              } catch {
                result.cleanup.inspectionRevoked = true;
              }
            }
            if (product) {
              result.cleanup.canvasReleased =
                borrowed.length > 0 && borrowed.every((c) => c.width === 0 && c.height === 0);
              result.cleanup.contextsRestored = contexts.every((ctx) =>
                ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
                  (key) => !Object.hasOwn(ctx, key),
                ),
              );
            }
          } finally {
            if (budget) api.disposePixelRegionBudget(budget);
            for (const canvas of borrowed) canvas.width = canvas.height = 0;
            await loading?.destroy();
            delete globalThis.__P8_BACKGROUND_FAULT__;
          }
        }
        return result;
      },
      { mode, product, spec, expected: SINGLE_FILL_BACKGROUND_SHA256.white, assets, pdfPrefix },
    );
    assert.deepEqual(denied, [], "NO_UNAPPROVED_REQUESTS");
    assert.deepEqual(errors, [], "NO_PAGE_ERRORS");
    return report;
  } finally {
    await context.close();
  }
}
function cleanup(report) {
  assert.equal(report.cleanup.retainedBytes, 0);
  assert.equal(report.cleanup.canvasReleased, true);
  assert.equal(report.cleanup.contextsRestored, true);
  assert.ok(report.events.workClosed > 0);
  assert.equal(report.events.workZero, true);
  assert.equal(report.events.scratchReleased, 1);
  assert.equal(report.events.scratchZero, true);
  assert.ok(report.frames.length > 0);
  for (const frame of report.frames) assert.equal(frame, originalHash, "ORIGINAL_FULL_RGBA_HASH");
}
test("background faults: positive generated control and disposal", { timeout: 90000 }, async () => {
  const r = await run("control");
  cleanup(r);
  assert.equal(transformed > 0, true);
  assert.equal(r.error, null);
  assert.equal(r.returned, true);
  assert.deepEqual(r.inspection, { status: "verified", reason: null });
  assert.equal(r.publicUnchanged, true);
  assert.equal(r.events.maxProofs, 1);
  assert.equal(r.events.positiveRetainedBeforeGlobal, true);
  assert.equal(r.events.localInvalid, false);
  assert.equal(r.cleanup.inspectionRevoked, true);
});
for (const mode of ["dep-id", "dep-missing"])
  test(
    `background faults: ${mode} invalidates locally then reaches existing global rejection`,
    { timeout: 90000 },
    async () => {
      const r = await run(mode);
      cleanup(r);
      assert.equal(r.error, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
      assert.equal(r.returned, false);
      assert.equal(r.events.beforeIssuance, 1);
      assert.equal(r.events.afterValidation, 1);
      assert.equal(r.events.localInvalid, true);
      assert.equal(r.events.global, 1);
      assert.equal(r.events.maxProofs, 0);
      assert.equal(r.events.positiveRetainedBeforeGlobal, false);
      assert.equal(r.events.outerFailure, 1);
      assert.equal(r.events.tamperApplied, 1);
      assert.equal(r.events.internalCode, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
      assert.equal(r.cleanup.retainedBeforeDispose, 0);
    },
  );
test(
  "background faults: transient ID restore cannot restore observation validity",
  { timeout: 90000 },
  async () => {
    const r = await run("transient-id");
    cleanup(r);
    assert.equal(r.error, null);
    assert.equal(r.returned, true);
    assert.equal(r.events.restored, true);
    assert.equal(r.events.tamperApplied, 1);
    assert.equal(r.events.localInvalid, true);
    assert.equal(r.events.maxProofs, 0);
    assert.equal(r.events.outerFailure, 0);
    assert.deepEqual(r.inspection, { status: "refuse", reason: "glyph-contribution-not-verified" });
    assert.equal(r.publicUnchanged, true);
    assert.equal(r.cleanup.inspectionRevoked, true);
  },
);
for (const mode of ["deps-reserve", "deps-visit"])
  test(
    `background faults: ${mode} preserves internal error and public code without issuing`,
    { timeout: 90000 },
    async () => {
      const r = await run(mode);
      cleanup(r);
      assert.equal(r.error, "PDF_RASTER_LIMIT");
      assert.equal(r.returned, false);
      assert.equal(r.events.injected, 1);
      assert.equal(r.events.outerFailure, 1);
      assert.equal(r.events.internalIdentity, true);
      assert.equal(r.events.internalCode, "PDF_RASTER_LIMIT");
      assert.equal(r.events.global, 0);
      assert.equal(r.events.maxProofs, 0);
      assert.equal(r.cleanup.retainedBeforeDispose, 0);
      assert.equal(r.frames.length, mode === "deps-reserve" ? 1 : 2);
      assert.equal(r.events.copy, 1);
      if (mode === "deps-visit") {
        assert.equal(r.events.beforeIssuance, 1);
        assert.equal(r.events.dependencyEntries, 1);
        assert.equal(r.events.afterValidation, 0);
      }
      // The outer bridge intentionally clones LIMIT. No public exception identity assertion.
    },
  );
test(
  "background faults: positive retained proof is revoked by subsequent global rejection",
  { timeout: 90000 },
  async () => {
    const r = await run("post-issuance-id");
    cleanup(r);
    assert.equal(r.error, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
    assert.equal(r.returned, false);
    assert.equal(r.events.localInvalid, false);
    assert.equal(r.events.maxProofs, 1);
    assert.equal(r.events.positiveRetainedBeforeGlobal, true);
    assert.equal(r.events.outerFailure, 1);
    assert.equal(r.events.tamperApplied, 1);
    assert.equal(r.events.internalCode, "PDF_TWO_PASS_PIXELS_NOT_VERIFIED");
    assert.equal(r.cleanup.retainedBeforeDispose, 0, "REVOKED_BEFORE_EXTRA_EXPLICIT_DISPOSE");
  },
);
