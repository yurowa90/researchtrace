// T8–T14 B8 public native pretests; coordinator executes Chromium.
// Baseline is the exact inverse of marker-byte layers: source-byte plus B7.
// Fault setup fills the SAME marker counter inside the selected added fontGuard,
// then executes the original guard. Generic accounting remains untrusted.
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

const root = fileURLToPath(new URL("../../", import.meta.url));
const bridgeId = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
const readerId = resolve(root, "lib/trace/record-extract/observed-read.ts");
const glyphId = resolve(root, "lib/trace/record-extract/glyph-ink-observer.ts");
const glyphSha = "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64";
const assets = "/trace-pdfjs/6.3.289/";
const fixture = "/tests/fixtures/record-extract/pdf/synthetic-marker-single-owner-full-base.pdf";
const inputSha = "8e7f4cf0ed0ce440c589583a78129846d1bfd73b0aa33ff422129faf6236dbfc";
const edgeFixture = "/tests/fixtures/record-extract/pdf/synthetic-single-fill-preflight-edge.pdf";
const edgeSha = "dc31fad255292888b757c34fd24f3c1fa717aec1c568722765c1fd29dc073371";
const candidateSha = "5fc1cba491e22276eaa68510ad30ab7c21a22d2021c153a616e9cc5783d45b12";
const hook = "globalThis.__MARKER_BYTE_CANDIDATE__";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const names = ["two-pass-pixel-bridge.ts", "glyph-ink-observer.ts", "observed-read.ts"];
const ids = [bridgeId, glyphId, readerId];
const pins = [
  "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
  glyphSha,
  "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa",
];
let server, browser, cache, origin, zodPrefix, original, control, baseline, prepared, runtimeSource;
function nodes(node, predicate) {
  const found = [];
  (function walk(n) {
    if (predicate(n)) found.push(n);
    ts.forEachChild(n, walk);
  })(node);
  return found;
}
function one(rows) {
  assert.equal(rows.length, 1, "UNIQUE_B8_TEST_SEAM");
  return rows[0];
}
function undo(code, layers) {
  for (const layer of [...layers].reverse())
    for (const { before, after } of [...layer.edits].reverse()) {
      assert.equal(code.split(after).length, 2, "EXACT_LAYER_INVERSE");
      code = code.replace(after, () => before);
    }
  return code;
}
// Test-only insertions, separately reversed against exact candidate/layer bytes.
function instrument(code, module, legacy = false) {
  const ast = ts.createSourceFile(module, code, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0);
  const adds = [],
    add = (at, text) => adds.push({ at, text });
  const vars = (name) =>
    nodes(
      ast,
      (n) => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name,
    );
  if (module === names[0]) {
    const helper = one(
      nodes(ast, (n) => ts.isFunctionDeclaration(n) && n.name?.text === "markerSupportTextFree"),
    );
    add(helper.body.getStart(ast) + 1, `\n${hook}?.entry(env); try {\n`);
    add(helper.body.end - 1, `\n} catch(error) { ${hook}?.boundary(error); throw error; }\n`);
    const prop = one(
      nodes(ast, (n) => ts.isPropertyAssignment(n) && n.name.getText(ast) === "fontGuard"),
    );
    const arrow = prop.initializer;
    assert.ok(ts.isArrowFunction(arrow));
    if (legacy) {
      assert.ok(ts.isCallExpression(arrow.body));
      add(arrow.body.getStart(ast), `{ ${hook}?.beforeFont(__b8Counter); try { return `);
      add(arrow.body.end, `; } finally { ${hook}?.afterFont(); } }`);
      const visit = one(vars("visitMarker")).initializer;
      const inc = one(
        nodes(visit, (n) => ts.isExpressionStatement(n) && n.getText(ast) === "markerVisits += n;"),
      );
      add(inc.getStart(ast), `${hook}?.charge(n,markerVisits);\n`);
      add(
        visit.end,
        `; const __b8Counter={visit:visitMarker,count:()=>markerVisits}; ${hook}?.init(__b8Counter)`,
      );
    } else {
      assert.ok(ts.isBlock(arrow.body));
      add(arrow.body.getStart(ast) + 1, `\n${hook}?.beforeFont(markerCounter); try {\n`);
      add(arrow.body.end - 1, `\n} finally { ${hook}?.afterFont(); }\n`);
      const call = one(
        nodes(
          arrow,
          (n) =>
            ts.isCallExpression(n) &&
            n.expression.getText(ast) === "pixels.assertCurrentSourceFonts",
        ),
      );
      // AFTER markerGuardActive=true: reentrancy actually exercises the latch.
      add(call.parent.getStart(ast), `if (!${hook}?.skipInner()) { `);
      add(call.parent.end, " }");
      const init = one(
        nodes(
          ast,
          (n) =>
            ts.isBinaryExpression(n) &&
            n.left.getText(ast) === "markerCounter" &&
            ts.isCallExpression(n.right) &&
            n.right.expression.getText(ast) === "createClosedMarkerAccounting",
        ),
      );
      add(
        init.parent.end,
        `\n${hook}?.init(markerCounter,resident,peak,maxPeak,imagesEnabled);\n${hook}?.registeredProbe(() => {
        const __probe=()=>markerCounter.visit(8_000_001); registerCall(__probe);
        return invokeRegisteredBridgeFunction(__probe,undefined,[],(error,own)=>${hook}?.registered(error,own));
      });\n`,
      );
      const first = one(
        nodes(
          ast,
          (n) => ts.isExpressionStatement(n) && n.getText(ast) === "markerGuardFirst = error;",
        ),
      );
      add(first.end, `\n${hook}?.first(error);\n`);
      const caught = one(nodes(arrow, (n) => ts.isCatchClause(n)));
      add(caught.block.getStart(ast) + 1, `\n${hook}?.wrapperCatch(error,markerGuardFailed);\n`);
    }
    const calls = nodes(
      helper,
      (n) => ts.isCallExpression(n) && n.expression.getText(ast) === "env.fontGuard",
    );
    assert.equal(calls.length, 2);
    for (const call of calls) add(call.parent.getStart(ast), `${hook}?.ordinary(env);\n`);
    const resource = one(vars("resourceError")).initializer;
    const ret = one(nodes(resource, (n) => ts.isReturnStatement(n)));
    add(
      ret.getStart(ast),
      `${hook}?.created(error,producer.owns(error),bridgeInvocation?.producer===producer,
      bridgeInvocation ? resourceApply(resourceSetHas,bridgeInvocation.born,[error]) : false);\n`,
    );
    const reserve = one(
      vars("reserve").filter(
        (n) => nodes(n, (n) => ts.isIdentifier(n) && n.text === "resident").length > 0,
      ),
    ).initializer;
    add(
      reserve.body.getStart(ast) + 1,
      `\n${hook}?.reserveBefore(bytes,resident,peak,maxPeak);\n${hook}?.reserve(bytes,()=>reserve(maxPeak-resident),(error)=>producer.owns(error));\n`,
    );
    add(reserve.body.end - 1, `\n${hook}?.reserveAfter(bytes,resident,peak,maxPeak);\n`);
    const workspaceReserve = one(
      nodes(
        ast,
        (n) =>
          ts.isCallExpression(n) &&
          n.expression.getText(ast) === "reserve" &&
          n.arguments.length === 1 &&
          n.arguments[0].getText(ast) === "workspace",
      ),
    );
    add(
      workspaceReserve.parent.getStart(ast),
      `${hook}?.workspace(0,imagesEnabled,maxPeak,resident,peak,workspace);\n`,
    );
    add(
      workspaceReserve.parent.end,
      `\n${hook}?.workspace(1,imagesEnabled,maxPeak,resident,peak,workspace);\n`,
    );
    const guard = one(
      nodes(
        ast,
        (n) => ts.isMethodDeclaration(n) && n.name.getText(ast) === "assertCurrentSourceFonts",
      ),
    );
    add(
      one(nodes(guard, (n) => ts.isCatchClause(n))).block.getStart(ast) + 1,
      `\n${hook}?.bridgeCatch(error);\n`,
    );
    const query = one(
      nodes(helper, (n) => ts.isCallExpression(n) && n.expression.getText(ast) === "region.visit"),
    );
    add(query.parent.getStart(ast), `${hook}?.beforeQuery();\n`);
    add(query.parent.end, `\n${hook}?.afterQuery();\n`);
    const min = one(
      nodes(
        ast,
        (n) =>
          ts.isBinaryExpression(n) &&
          n.left.getText(ast) === "minimumVisits" &&
          n.operatorToken.kind === ts.SyntaxKind.GreaterThanToken,
      ),
    );
    let condition = min;
    while (condition.parent && !ts.isIfStatement(condition.parent)) condition = condition.parent;
    assert.ok(ts.isIfStatement(condition.parent));
    add(
      condition.parent.getStart(ast),
      `${hook}?.minimum(minimumVisits,${legacy ? "markerVisits" : "markerCounter.count()"});\n`,
    );
    add(condition.parent.end, `\n${hook}?.minimumPassed();\n`);
  } else if (module === names[1]) {
    const guard = one(vars("assertSourceFonts")).initializer;
    const catcher = one(
      nodes(
        guard,
        (n) =>
          ts.isCatchClause(n) &&
          n.block.statements.some(
            (s) =>
              ts.isExpressionStatement(s) &&
              ts.isBinaryExpression(s.expression) &&
              s.expression.left.getText(ast) === "sourceGuardFailed",
          ),
      ),
    );
    add(catcher.block.getStart(ast) + 1, `\n${hook}?.glyphCatch(error,callbackFailure);\n`);
    const brand = one(
      nodes(
        guard,
        (n) =>
          ts.isBinaryExpression(n) &&
          n.left.getText(ast) === "closedComparison" &&
          ts.isCallExpression(n.right),
      ),
    );
    add(brand.parent.end, `\n${hook}?.brand(requested,closedComparison);\n`);
    const visit = one(
      nodes(
        guard,
        (n) => ts.isCallExpression(n) && n.expression.getText(ast) === "requested.visit",
      ),
    );
    add(visit.parent.getStart(ast), "{ ");
    add(visit.parent.end, ` ${hook}?.afterRequestedVisit(); }`);
    const compare = one(
      nodes(ast, (n) => ts.isFunctionDeclaration(n) && n.name?.text === "equalSourceFontBytes"),
    );
    const loop = one(
      nodes(
        compare,
        (n) => ts.isForStatement(n) && n.initializer?.getText(ast) === "let first = 0",
      ),
    );
    const lengthVisit = one(
      nodes(
        compare,
        (n) =>
          ts.isCallExpression(n) &&
          n.expression.getText(ast) === "accounting.visit" &&
          n.getStart(ast) < loop.getStart(ast),
      ),
    );
    add(lengthVisit.parent.getStart(ast), `${hook}?.beforeByteLength(a,b);\n`);
    const mismatch = one(
      nodes(
        loop,
        (n) =>
          ts.isReturnStatement(n) &&
          ts.isIfStatement(n.parent) &&
          n.parent.expression.getText(ast) === "a[i] !== b[i]",
      ),
    );
    add(mismatch.getStart(ast), `{ ${hook}?.byteMismatch(i); `);
    add(mismatch.end, " }");
    const byte = one(
      nodes(
        loop,
        (n) => ts.isCallExpression(n) && n.expression.getText(ast) === "accounting.visit",
      ),
    );
    add(byte.parent.getStart(ast), `${hook}?.byteStep(first,n,metrics.closedByteVisits);\n`);
    add(byte.parent.end, `\n${hook}?.byteDone();\n`);
    if (!legacy) {
      const factory = one(
        nodes(
          ast,
          (n) => ts.isFunctionDeclaration(n) && n.name?.text === "createClosedMarkerAccounting",
        ),
      );
      const inc = one(
        nodes(factory, (n) => ts.isExpressionStatement(n) && n.getText(ast) === "count += n;"),
      );
      add(inc.getStart(ast), `${hook}?.charge(n,count);\n`);
    }
  }
  let changed = code;
  for (const row of [...adds].sort((a, b) => b.at - a.at))
    changed = changed.slice(0, row.at) + row.text + changed.slice(row.at);
  assert.equal(new Set(adds.map((row) => row.at)).size, adds.length);
  let delta = 0;
  const ranges = [...adds]
    .sort((a, b) => a.at - b.at)
    .map((row) => {
      const start = row.at + delta;
      delta += row.text.length;
      return { start, text: row.text };
    });
  let restored = changed;
  for (const { start, text } of ranges.reverse()) {
    assert.equal(restored.slice(start, start + text.length), text);
    restored = restored.slice(0, start) + restored.slice(start + text.length);
  }
  assert.equal(restored, code, "TEST_PROBES_REVERSE_TO_EXACT_PREPARED_MODULE");
  assert.equal(
    ts.createSourceFile(module, changed, ts.ScriptTarget.Latest, true).parseDiagnostics.length,
    0,
    "TEST_PROBE_SYNTAX",
  );
  return changed;
}

async function serve(flavor) {
  await server?.close();
  if (cache) await rm(cache, { recursive: true, force: true });
  cache = await mkdtemp(resolve(tmpdir(), "public-marker-byte-candidate-"));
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
        name: "test-only-B8-observation-and-fault",
        enforce: "pre",
        transform(code, id) {
          const i = ids.indexOf(id.split("?")[0]);
          if (i < 0) return;
          assert.equal(id, ids[i], "CANONICAL_MODULE_ONLY");
          assert.equal(hash(code), pins[i]);
          return { code: prepared[flavor][i], map: null };
        },
      },
    ],
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
}
before(async () => {
  const { createMarkerByteCandidate } = await import("../../scripts/p8-marker-byte-candidate.mjs");
  assert.equal(
    typeof createMarkerByteCandidate,
    "function",
    "B8_API_REQUIRED_BEFORE_BROWSER_LAUNCH",
  );
  assert.equal(
    hash(await readFile(resolve(root, "scripts/p8-marker-byte-candidate.mjs"))),
    candidateSha,
  );
  const candidate = await createMarkerByteCandidate({ root, enabled: true });
  assert.equal(candidate.manifest.metadataBytes, 512);
  const raw = await Promise.all(ids.map((id) => readFile(id, "utf8")));
  raw.forEach((code, i) => assert.equal(hash(code), pins[i]));
  const final = await Promise.all(
    raw.map(async (code, i) => (await candidate.transform(code, ids[i])).code),
  );
  candidate.assertApplied();
  const b7 = final.map((code, i) => {
    const layers = candidate.manifest.layers.filter((l) => l.module.endsWith(names[i]));
    assert.equal(undo(code, layers), raw[i], "ALL_LAYERS_REVERSE_TO_RAW");
    return undo(
      code,
      layers.filter((l) => l.name === "marker-byte"),
    );
  });
  const catchText = (code) => {
    const a = ts.createSourceFile("g.ts", code, ts.ScriptTarget.Latest, true);
    return one(
      nodes(
        a,
        (n) =>
          ts.isCatchClause(n) &&
          n.block.getText(a).includes('error.message === "PDF_INK_GEOMETRY_LIMIT"'),
      ),
    ).getText(a);
  };
  assert.equal(catchText(final[1]), catchText(raw[1]), "GLYPH_CATCH_BYTE_IDENTICAL");
  assert.equal(catchText(b7[1]), catchText(raw[1]));
  prepared = {
    candidate: final.map((code, i) => instrument(code, names[i])),
    baseline: b7.map((code, i) => instrument(code, names[i], true)),
  };
  runtimeSource = ts.transpile(candidate.runtimeSource, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ES2022,
  });
  assert.equal(hash(await readFile(resolve(root, fixture.slice(1)))), inputSha);
  assert.equal(hash(await readFile(resolve(root, edgeFixture.slice(1)))), edgeSha);
  assert.equal(
    hash(await readFile(resolve(root, "public", assets.slice(1), "pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  zodPrefix = await viteZodPrefix(root);
  await serve("baseline");
  browser = await chromium.launch({ headless: true });
  original = await readCase("native");
  baseline = await readCase("control");
  await serve("candidate");
  control = await readCase("control");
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

async function readCase(mode, plan = null) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage(),
      denied = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await context.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.method() !== "GET" || url.origin !== new URL(origin).origin || url.search) {
        denied.push(request.method() + " " + url.origin + url.pathname);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          headers: {
            "Content-Security-Policy":
              "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; font-src 'self' data: blob:; img-src data: blob:; base-uri 'none'; form-action 'none'; frame-src 'none'",
          },
          body: '<!doctype html><html dir="ltr"><title>Public H0 marker byte budget</title></html>',
        });
      if (
        url.pathname === fixture ||
        url.pathname.startsWith(assets) ||
        (mode !== "native" &&
          (url.pathname.startsWith("/lib/trace/") || url.pathname.startsWith(zodPrefix)))
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const report = await page.evaluate(
      async ({ mode, fixture, inputSha, plan }) => {
        const need = (ok, label) => {
          if (!ok) throw Error("H0_BYTE_BUDGET_PREMISE_" + label);
        };
        const digest = async (buffer) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)))
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("");
        const frame = (ctx) => {
          const bytes = ctx.getImageData(0, 0, 750, 1050).data,
            chunks = [];
          for (let i = 0; i < bytes.length; i += 32768)
            chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
          return btoa(chunks.join(""));
        };
        const thrown = (fn) => {
          try {
            fn();
            return { threw: false };
          } catch (error) {
            return { threw: true, error };
          }
        };
        const report = {
          mode,
          frames: [],
          passes: 0,
          proofCalls: 0,
          inspection: null,
          events: null,
          cleanup: {},
        };
        let api, bridge, budget, loading, pixels, controller, markerId;
        const canvases = [],
          contexts = [],
          tile = [0.24, 0.485, 0.52 - 0.24, 0.53 - 0.485];
        let counter,
          registeredProbe,
          envGuard,
          born,
          first,
          boundary,
          foreign,
          bornCaptured = false,
          armed = false,
          active = 0,
          ordinaryCalls = 0,
          pendingByte = null,
          fillingReserve = false,
          reserveFilled = false,
          abortInjected = false,
          restoreMismatch;
        const events = {
          entries: 0,
          fontCalls: 0,
          queryAttempts: 0,
          queryCompleted: 0,
          created: 0,
          createdOwned: false,
          createdInInvocation: false,
          createdBorn: false,
          glyphCatches: 0,
          glyphCallbackSame: false,
          glyphOriginSame: false,
          bridgeCatches: 0,
          bridgeSame: false,
          wrapperCatches: 0,
          wrapperSawNormalized: false,
          firstSame: false,
          boundarySame: false,
          initCount: null,
          initializations: 0,
          initMemory: null,
          initImagesEnabled: null,
          plannerWorkspace: [],
          reserveCalls: 0,
          reserveBytes: 0,
          reserveBeforeInitCalls: 0,
          reserveBeforeInitBytes: 0,
          firstReservation: null,
          largestReservation: null,
          peakIncreaseCount: 0,
          lastPeakReservation: null,
          charged: 0,
          chargeCalls: 0,
          chargeContiguous: true,
          lastChargedCount: 0,
          starts: [],
          ends: [],
          queryCounts: [],
          brands: [],
          latePlans: [],
          firstBytePlans: [],
          byteAttempts: 0,
          byteCompleted: 0,
          byteFailure: null,
          minimum: [],
          minimumPassed: 0,
          sourceMismatch: null,
          actualMismatch: null,
          filled: 0,
          filledCount: null,
          registeredOwn: null,
          registeredSame: false,
          foreignOwned: null,
          swallowed: false,
          reentryAttempt: false,
        };
        globalThis.__MARKER_BYTE_CANDIDATE__ = {
          init(value, resident, peak, maxPeak, imagesEnabled) {
            counter = value;
            events.initializations++;
            events.initCount = value.count();
            if (resident !== undefined) events.initMemory = [resident, peak, maxPeak];
            if (imagesEnabled !== undefined) events.initImagesEnabled = imagesEnabled ? 1 : 0;
          },
          charge(n, before) {
            events.chargeContiguous &&= before === events.lastChargedCount;
            events.charged += n;
            events.chargeCalls++;
            events.lastChargedCount = before + n;
          },
          minimum(n, count) {
            need(!armed, "MINIMUM_PRECEDES_POST_OBSERVE_GUARDS");
            events.minimum.push([n, count]);
          },
          minimumPassed() {
            events.minimumPassed++;
          },
          registeredProbe(fn) {
            registeredProbe = fn;
          },
          registered(error, own) {
            events.registeredOwn = own;
            events.registeredSame = Object.is(error, born);
          },
          entry(env) {
            events.entries++;
            envGuard = env.fontGuard;
          },
          ordinary(env) {
            if (!armed) return;
            ordinaryCalls++;
            if (mode === `ordinary-${ordinaryCalls}`) {
              env.visit(8_000_000 - counter.count());
              events.filled++;
              events.filledCount = counter.count();
              env.visit();
            }
          },
          beforeFont(value) {
            if (!armed) return;
            need(value === counter, "ONE_SHARED_COUNTER");
            active++;
            events.fontCalls++;
            events.starts.push(counter.count());
            const guard = events.fontCalls;
            if (mode === `guard-${guard}`) {
              counter.visit(8_000_000 - counter.count());
              events.filled++;
              events.filledCount = counter.count();
            }
          },
          afterFont() {
            if (armed) {
              events.ends.push(counter.count());
              active--;
            }
          },
          skipInner() {
            if (!armed || !active) return false;
            if (mode === "swallowed") {
              const caught = thrown(() => counter.visit(8_000_001));
              need(caught.threw, "REAL_SWALLOWED_OVERFLOW");
              events.swallowed = Object.is(caught.error, born);
              return true;
            }
            if (mode === "reentry" && !events.reentryAttempt) {
              events.reentryAttempt = true;
              envGuard();
            }
            return false;
          },
          created(error, owned, inInvocation, inBorn) {
            if (!armed) return;
            events.created++;
            if (!bornCaptured) {
              born = error;
              bornCaptured = true;
              events.createdOwned = owned;
              events.createdInInvocation = inInvocation;
              events.createdBorn = inBorn;
            }
            if (pendingByte) events.byteFailure = { ...pendingByte, count: counter.count() };
          },
          first(error) {
            if (armed) {
              first = error;
              events.firstSame = Object.is(error, born);
            }
          },
          wrapperCatch(error, failed) {
            if (armed) {
              events.wrapperCatches++;
              events.wrapperSawNormalized = failed && !Object.is(error, born);
            }
          },
          boundary(error) {
            boundary = error;
            events.boundarySame = bornCaptured && Object.is(error, born);
          },
          brand(requested, closed) {
            if (armed && active) events.brands.push([requested === counter, closed]);
          },
          glyphCatch(error, callbackFailure) {
            if (!armed) return;
            events.glyphCatches++;
            events.glyphCallbackSame = Object.is(error, callbackFailure);
            events.glyphOriginSame = bornCaptured && Object.is(error, born);
          },
          bridgeCatch(error) {
            if (armed) {
              events.bridgeCatches++;
              events.bridgeSame = bornCaptured && Object.is(error, born);
            }
          },
          beforeQuery() {
            if (armed) {
              events.queryAttempts++;
              events.queryCounts.push(counter.count());
            }
          },
          afterQuery() {
            if (armed) {
              events.queryCompleted++;
              events.queryCounts.push(counter.count());
            }
          },
          beforeByteLength(a, b) {
            if (!armed || !active || mode !== "source-mismatch") return;
            need(
              events.sourceMismatch === null && events.fontCalls === 1,
              "ONE_ACTUAL_SOURCE_MISMATCH",
            );
            need(
              a instanceof Uint8Array &&
                b instanceof Uint8Array &&
                a.length === b.length &&
                a.length > 8 &&
                a[0] === b[0],
              "BOUND_SOURCE_BYTES_ORIGINALLY_EQUAL",
            );
            const old = a[0];
            a[0] = old ^ 1;
            restoreMismatch = () => {
              a[0] = old;
            };
            need(a[0] !== b[0], "SOURCE_FIRST_BYTE_ACTUALLY_CHANGED");
            counter.visit(8_000_000 - counter.count() - 2);
            events.sourceMismatch = {
              original: old,
              changed: a[0],
              expected: b[0],
              length: a.length,
              countBeforeLength: counter.count(),
            };
          },
          byteMismatch(index) {
            if (armed && active) events.actualMismatch = { index, count: counter.count() };
          },
          byteStep(index, length, metric) {
            if (!armed || !active) return;
            events.byteAttempts++;
            const guard = events.fontCalls;
            if (!events.firstBytePlans[guard - 1])
              events.firstBytePlans[guard - 1] = { index, length, count: counter.count() };
            if (!events.latePlans[guard - 1] && index + 8 >= length)
              events.latePlans[guard - 1] = { index, length, count: counter.count(), metric };
            pendingByte = { guard, index, length, metric };
            if (mode === `late-${guard}` && index === plan.index && length === plan.length) {
              counter.visit(8_000_000 - counter.count());
              events.filled++;
              events.filledCount = counter.count();
            }
          },
          byteDone() {
            if (armed && active) {
              events.byteCompleted++;
              pendingByte = null;
            }
          },
          afterRequestedVisit() {
            if (armed && active && mode === "abort-after" && !abortInjected) {
              abortInjected = true;
              controller.abort();
            }
          },
          workspace(stage, imagesEnabled, maxPeak, resident, peak, workspace) {
            need(events.plannerWorkspace.length < 2, "ONE_PLANNER_WORKSPACE_PRE_POST_PAIR");
            events.plannerWorkspace.push([
              stage,
              imagesEnabled ? 1 : 0,
              maxPeak,
              resident,
              peak,
              workspace,
            ]);
          },
          reserveBefore(bytes, resident, peak, maxPeak) {
            events.reserveCalls++;
            events.reserveBytes += bytes;
            const row = [bytes, resident, peak, maxPeak];
            if (!events.firstReservation) events.firstReservation = row;
            if (!events.largestReservation || bytes > events.largestReservation[0])
              events.largestReservation = row;
            if (!counter) {
              events.reserveBeforeInitCalls++;
              events.reserveBeforeInitBytes += bytes;
            }
          },
          reserveAfter(bytes, resident, peak, maxPeak) {
            // Fixed-size numeric summaries only; no per-reservation event list.
            const before = resident - bytes;
            if (peak > (events.lastPeakReservation?.[2] ?? 0)) {
              events.peakIncreaseCount++;
              events.lastPeakReservation = [bytes, before, peak, maxPeak];
            }
          },
          reserve(bytes, fill, owns) {
            if (!armed || !active || bytes !== 256 || fillingReserve) return;
            if (mode === "foreign") {
              events.foreignOwned = owns(foreign);
              throw foreign;
            }
            if (mode === "reserve" && !reserveFilled) {
              reserveFilled = true;
              fillingReserve = true;
              try {
                fill();
              } finally {
                fillingReserve = false;
              }
            }
          },
        };
        try {
          if (mode !== "native") {
            const modules = await Promise.all([
              import("/lib/trace/record-extract/two-pass-pixel-bridge.ts"),
              import("/lib/trace/record-extract/pinned-page-replay.ts"),
              import("/lib/trace/record-extract/read-adapter.ts"),
              import("/lib/trace/record-extract/pdf-structure.ts"),
              import("/lib/trace/record-extract/pixel-region-index.ts"),
            ]);
            api = Object.assign({}, ...modules);
            bridge = api.createTwoPassPixelBridge(document);
            budget = api.createPixelRegionBudget();
            controller = new AbortController();
          }
          const assets = "/trace-pdfjs/6.3.289/",
            pdfjs = await import(assets + "pdf.mjs");
          need(pdfjs.version === "6.3.289", "PINNED_PDFJS");
          pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
          const response = await fetch(fixture);
          need(response.ok, "INPUT_FETCH");
          const bytes = await response.arrayBuffer();
          need((await digest(bytes)) === inputSha, "INPUT_SHA");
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
          const doc = await loading.promise;
          need(doc.numPages === 3, "THREE_PAGES");
          const page = await doc.getPage(2),
            viewport = page.getViewport({ scale: 1 });
          need(viewport.width === 750 && viewport.height === 1050, "FIXED_GRID");
          if (mode === "native") {
            const canvas = document.createElement("canvas");
            canvases.push(canvas);
            canvas.width = 750;
            canvas.height = 1050;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            await page.render({
              canvas,
              canvasContext: ctx,
              viewport,
              background: "rgb(255,255,255)",
            }).promise;
            report.frames.push(frame(ctx));
          } else {
            const raw = await page.getOperatorList();
            const refs = [
              ...new Set(
                raw.fnArray.flatMap((op, i) =>
                  op === pdfjs.OPS.setFont ? [raw.argsArray[i][0]] : [],
                ),
              ),
            ];
            await Promise.all(
              refs.map((ref) => new Promise((done) => page.commonObjs.get(ref, done))),
            );
            const source = api.snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
            const replay = api.createPinnedPageReplay({
              signal: controller.signal,
              page,
              source,
              OPS: pdfjs.OPS,
              viewport,
            });
            const proofs = [];
            const output = await bridge.observePage({
              signal: controller.signal,
              operators: source,
              OPS: pdfjs.OPS,
              viewport,
              supportedPaints: "fill-and-stroke",
              supportedClips: "rectangular-end-path",
              supportedGeometry: "source-paths",
              regionBudget: budget,
              resolveFont: (ref) => page.commonObjs.get(ref),
              render({ canvas, context, operationsFilter }) {
                const pass = report.passes++;
                canvases.push(canvas);
                contexts.push(context);
                const task = replay.render({ canvas, context, operationsFilter });
                return {
                  cancel: () => task.cancel(),
                  promise: task.promise.then(() => {
                    report.frames[pass] = frame(context);
                  }),
                };
              },
              getTextPaints() {
                report.proofCalls++;
                const rows = api.collectPageStructure(
                  source,
                  { page: 2, width: 750, height: 1050, transform: viewport.transform },
                  pdfjs.OPS,
                  replay.getRecordedBBoxes(),
                  { sourceRules: true },
                ).textPaints;
                need(Array.isArray(rows), "SOURCE_PROOFS");
                proofs.push(rows);
                return rows;
              },
            });
            pixels = output.pixels;
            need(
              pixels.finalFrameVerified && pixels.passes === 2 && report.proofCalls === 2,
              "TWO_NATIVE_PASSES_AND_B4",
            );
            need(
              JSON.stringify(proofs[0]) === JSON.stringify(proofs[1]),
              "UNMODIFIED_PROOF_CONTENT",
            );
            const geometry = pixels
              .geometry()
              .filter(
                (g) =>
                  g.callOrdinal === 0 &&
                  g.segments.length === 1 &&
                  g.segments[0].x0 === 0.24 &&
                  g.segments[0].y0 === 0.485 &&
                  g.segments[0].x1 === 0.52 &&
                  g.segments[0].y1 === 0.53,
              );
            need(geometry.length === 1, "EXACT_SOURCE_MARKER");
            markerId = geometry[0].paintId;
            need(
              source.fnArray[geometry[0].operatorOrder] === pdfjs.OPS.constructPath,
              "ORIGINAL_MARKER_ORDER",
            );
            const last = proofs[1].at(-1),
              box = last.bbox;
            need(
              last.visible === true &&
                box[0] === 0.2265625 &&
                box[1] === 0.4921875 &&
                box[0] + box[2] === 0.2421875 &&
                box[1] + box[3] === 0.5078125,
              "FROZEN_ORIGINAL_INTRUSIVE_PROBE_PROOF",
            );
            pixels.assertCurrentSourceFonts();
            armed = true;
            if (mode === "foreign") {
              const internal = await import("/lib/trace/record-extract/internal-resource-error.ts");
              foreign = internal.createInternalResourceProducer().createError();
            }
            if (mode === "abort-before") controller.abort();
            const beforeCount = counter.count();
            const outer = thrown(() => {
              if (mode === "registered") registeredProbe();
              else {
                const reply = pixels.inspectMarker(markerId, [tile]);
                report.inspection = {
                  status: reply.status,
                  reason: reply.status === "verified" ? null : reply.reason,
                };
              }
            });
            report.counterBefore = beforeCount;
            report.counterAfter = counter.count();
            report.firstSame = bornCaptured && Object.is(first, born);
            report.boundarySame = bornCaptured && Object.is(boundary, born);
            armed = false;
            report.outerThrew = outer.threw;
            report.outerSame = outer.threw && bornCaptured && Object.is(outer.error, born);
            report.outerForeignSame = outer.threw && Object.is(outer.error, foreign);
            report.outerError = outer.threw
              ? outer.error === undefined
                ? "undefined"
                : typeof outer.error?.message === "string"
                  ? outer.error.message
                  : "opaque-sentinel"
              : null;
            if (outer.threw && mode !== "registered") {
              report.reuseRejected = thrown(() => pixels.inspectMarker(markerId, [tile])).threw;
              report.statsRevoked = thrown(() => {
                void pixels.stats;
              }).threw;
            }
            report.events = { ...events };
            if (!outer.threw) report.stats = { ...pixels.stats };
          }
        } finally {
          restoreMismatch?.();
          delete globalThis.__MARKER_BYTE_CANDIDATE__;
          if (bridge) {
            report.cleanup.retainedBeforeDispose = api.getPixelRegionStats(budget).retainedBytes;
            bridge.dispose();
            report.cleanup.retainedAfterDispose = api.getPixelRegionStats(budget).retainedBytes;
            report.cleanup.canvasesReleased =
              canvases.length === 2 && canvases.every((c) => c.width === 0 && c.height === 0);
            report.cleanup.contextsRestored = contexts.every((ctx) =>
              ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
                (key) => !Object.hasOwn(ctx, key),
              ),
            );
            if (pixels)
              report.cleanup.outputRevoked = thrown(() => {
                void pixels.finalFrameVerified;
              }).threw;
          }
          if (budget) api.disposePixelRegionBudget(budget);
          for (const canvas of canvases) canvas.width = canvas.height = 0;
          await loading?.destroy();
        }
        return report;
      },
      { mode, fixture, inputSha, plan },
    );
    assert.deepEqual(denied, [], "LOOPBACK_GET_ALLOWLIST_ONLY");
    assert.deepEqual(errors, [], "NO_PAGE_ERRORS");
    if (mode !== "native") {
      assert.equal(report.passes, 2);
      assert.equal(report.proofCalls, 2);
      assert.equal(report.frames.length, 2);
      const expected = Buffer.from(original.frames[0], "base64");
      assert.equal(expected.length, 750 * 1050 * 4);
      for (const rgba of report.frames)
        assert.equal(
          Buffer.compare(Buffer.from(rgba, "base64"), expected),
          0,
          "FULL_ORIGINAL_RGBA_EXACT",
        );
      assert.equal(report.cleanup.retainedAfterDispose, 0);
      assert.equal(report.cleanup.canvasesReleased, true);
      assert.equal(report.cleanup.contextsRestored, true);
      assert.equal(report.cleanup.outputRevoked, true);
    }
    return report;
  } finally {
    await context.close();
  }
}

function invalidated(value) {
  assert.equal(value.outerThrew, true);
  assert.notEqual(value.inspection?.status, "verified");
  assert.equal(value.reuseRejected, true);
  assert.equal(value.statsRevoked, true);
  assert.equal(value.cleanup.retainedBeforeDispose, 0);
}

// G1 runs the existing edge source through real native planning. Its budget
// boundary is before verification pass 2, unlike the H0 post-observe probes.
async function readMinimumCase(mode) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage(),
      denied = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await context.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.method() !== "GET" || url.origin !== new URL(origin).origin || url.search) {
        denied.push(request.method() + " " + url.origin + url.pathname);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          headers: {
            "Content-Security-Policy":
              "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; font-src 'self' data: blob:; img-src data: blob:; base-uri 'none'; form-action 'none'; frame-src 'none'",
          },
          body: "<!doctype html><html><title>Public edge minimum budget</title></html>",
        });
      if (
        url.pathname === edgeFixture ||
        url.pathname.startsWith(assets) ||
        url.pathname.startsWith("/lib/trace/") ||
        url.pathname.startsWith(zodPrefix)
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const report = await page.evaluate(
      async ({ mode, fixture, sha }) => {
        const need = (ok, label) => {
          if (!ok) throw Error("EDGE_MINIMUM_PREMISE_" + label);
        };
        const digest = async (bytes) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("");
        const result = {
          calls: [],
          passed: 0,
          created: 0,
          atCheck: false,
          owned: false,
          passes: 0,
          frames: [],
          completed: false,
          outerError: null,
          outerSame: false,
          cleanup: {},
        };
        let counter,
          checking = false,
          born,
          bridge,
          budget,
          loading,
          api,
          pixels;
        const canvases = [],
          contexts = [];
        const observation = {};
        for (const name of [
          "entry",
          "boundary",
          "ordinary",
          "beforeFont",
          "afterFont",
          "skipInner",
          "registeredProbe",
          "registered",
          "first",
          "wrapperCatch",
          "brand",
          "glyphCatch",
          "bridgeCatch",
          "beforeQuery",
          "afterQuery",
          "beforeByteLength",
          "byteMismatch",
          "byteStep",
          "byteDone",
          "afterRequestedVisit",
          "workspace",
          "reserveBefore",
          "reserveAfter",
          "reserve",
          "charge",
        ])
          observation[name] = () => {};
        observation.init = (value) => {
          counter = value;
        };
        observation.minimum = (n, count) => {
          need(
            result.calls.length === 0 && Number.isSafeInteger(n) && n > 0 && n <= 8_000_000 - count,
            "ACTUAL_POSITIVE_NATIVE_MINIMUM",
          );
          if (mode !== "control")
            counter.visit(8_000_000 - n + (mode === "one-short" ? 1 : 0) - count);
          result.calls.push([n, count, counter.count()]);
          checking = true;
        };
        observation.minimumPassed = () => {
          result.passed++;
          checking = false;
        };
        observation.created = (error, owned) => {
          result.created++;
          result.atCheck = checking;
          result.owned = owned;
          born = error;
        };
        globalThis.__MARKER_BYTE_CANDIDATE__ = observation;
        try {
          const modules = await Promise.all([
            import("/lib/trace/record-extract/two-pass-pixel-bridge.ts"),
            import("/lib/trace/record-extract/pinned-page-replay.ts"),
            import("/lib/trace/record-extract/read-adapter.ts"),
            import("/lib/trace/record-extract/pdf-structure.ts"),
            import("/lib/trace/record-extract/pixel-region-index.ts"),
          ]);
          api = Object.assign({}, ...modules);
          bridge = api.createTwoPassPixelBridge(document);
          budget = api.createPixelRegionBudget();
          const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
          need(pdfjs.version === "6.3.289", "PDFJS");
          pdfjs.GlobalWorkerOptions.workerSrc = "/trace-pdfjs/6.3.289/pdf.worker.mjs";
          const response = await fetch(fixture);
          need(response.ok, "INPUT_FETCH");
          const bytes = await response.arrayBuffer();
          need((await digest(bytes)) === sha, "SOURCE_SHA");
          loading = pdfjs.getDocument({
            data: new Uint8Array(bytes),
            fontExtraProperties: true,
            isEvalSupported: false,
            verbosity: 0,
            cMapUrl: "/trace-pdfjs/6.3.289/cmaps/",
            cMapPacked: true,
            standardFontDataUrl: "/trace-pdfjs/6.3.289/standard_fonts/",
            wasmUrl: "/trace-pdfjs/6.3.289/wasm/",
            iccUrl: "/trace-pdfjs/6.3.289/iccs/",
          });
          const doc = await loading.promise;
          need(doc.numPages === 1, "ONE_PAGE");
          const page = await doc.getPage(1),
            viewport = page.getViewport({ scale: 1 });
          need(viewport.width === 750 && viewport.height === 1050, "GRID");
          const raw = await page.getOperatorList();
          const refs = [
            ...new Set(
              raw.fnArray.flatMap((op, i) =>
                op === pdfjs.OPS.setFont ? [raw.argsArray[i][0]] : [],
              ),
            ),
          ];
          await Promise.all(
            refs.map((ref) => new Promise((done) => page.commonObjs.get(ref, done))),
          );
          const source = api.snapshotPdfOperators(raw, pdfjs.OPS.constructPath),
            signal = new AbortController().signal;
          const replay = api.createPinnedPageReplay({
            signal,
            page,
            source,
            OPS: pdfjs.OPS,
            viewport,
          });
          try {
            const output = await bridge.observePage({
              signal,
              operators: source,
              OPS: pdfjs.OPS,
              viewport,
              supportedPaints: "fill-and-stroke",
              supportedClips: "rectangular-end-path",
              supportedGeometry: "source-paths",
              regionBudget: budget,
              resolveFont: (ref) => page.commonObjs.get(ref),
              render({ canvas, context, operationsFilter }) {
                const pass = result.passes++;
                canvases.push(canvas);
                contexts.push(context);
                const task = replay.render({ canvas, context, operationsFilter });
                return {
                  cancel: () => task.cancel(),
                  promise: task.promise.then(async () => {
                    const copy = new Uint8Array(context.getImageData(0, 0, 750, 1050).data);
                    result.frames[pass] = await digest(copy);
                  }),
                };
              },
              getTextPaints() {
                return api.collectPageStructure(
                  source,
                  { page: 1, width: 750, height: 1050, transform: viewport.transform },
                  pdfjs.OPS,
                  replay.getRecordedBBoxes(),
                  { sourceRules: true },
                ).textPaints;
              },
            });
            pixels = output.pixels;
            result.completed = pixels.finalFrameVerified;
          } catch (error) {
            result.outerError = error?.message ?? "opaque";
            result.outerSame = Object.is(error, born);
          }
          result.counter = counter.count();
        } finally {
          delete globalThis.__MARKER_BYTE_CANDIDATE__;
          if (bridge) {
            result.cleanup.retainedBeforeDispose = api.getPixelRegionStats(budget).retainedBytes;
            bridge.dispose();
            result.cleanup.retained = api.getPixelRegionStats(budget).retainedBytes;
            result.cleanup.canvases =
              canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0);
            result.cleanup.contexts = contexts.every((ctx) =>
              ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
                (key) => !Object.hasOwn(ctx, key),
              ),
            );
            if (pixels) {
              try {
                void pixels.finalFrameVerified;
                result.cleanup.revoked = false;
              } catch {
                result.cleanup.revoked = true;
              }
            }
          }
          if (budget) api.disposePixelRegionBudget(budget);
          await loading?.destroy();
        }
        return result;
      },
      { mode, fixture: edgeFixture, sha: edgeSha },
    );
    assert.deepEqual(denied, []);
    assert.deepEqual(errors, []);
    assert.equal(report.cleanup.retained, 0);
    assert.equal(report.cleanup.canvases, true);
    assert.equal(report.cleanup.contexts, true);
    return report;
  } finally {
    await context.close();
  }
}

test(
  "G1: actual edge native minimumVisits permits exact remaining and rejects one short",
  { timeout: 180000 },
  async (t) => {
    const normal = await readMinimumCase("control"),
      exact = await readMinimumCase("exact"),
      short = await readMinimumCase("one-short");
    assert.equal(normal.completed, true);
    assert.equal(normal.calls.length, 1);
    assert.equal(normal.passed, 1);
    const minimum = normal.calls[0][0];
    assert.ok(Number.isSafeInteger(minimum) && minimum > 0);
    for (const value of [exact, short]) {
      assert.equal(value.calls.length, 1);
      assert.equal(value.calls[0][0], minimum);
      assert.equal(
        value.frames[0],
        normal.frames[0],
        "FIRST_NATIVE_PASS_UNCHANGED_BY_LATER_COUNTER_FILL",
      );
      assert.ok(value.passes >= 1);
    }
    assert.equal(8_000_000 - exact.calls[0][2], minimum);
    assert.equal(exact.passed, 1, "ORIGINAL_IF_ACTUALLY_PASSED");
    assert.equal(exact.atCheck, false, "ANY_LATER_EXHAUSTION_IS_SEPARATE_FROM_ADMISSION");
    assert.equal(8_000_000 - short.calls[0][2], minimum - 1);
    assert.equal(short.passed, 0);
    assert.equal(short.atCheck, true);
    assert.equal(short.created, 1);
    assert.equal(short.owned, true);
    assert.equal(short.outerError, "PDF_RASTER_LIMIT");
    assert.equal(short.outerSame, false, "ORIGINAL_OBSERVEPAGE_NORMALIZATION_REMAINS");
    assert.equal(short.cleanup.retainedBeforeDispose, 0);
    assert.equal(short.counter, short.calls[0][2], "IF_REJECTION_ADDS_NO_COUNTER_VISIT");
    t.diagnostic(
      JSON.stringify({
        normal,
        exact,
        short,
        scope: "native observePage minimum admission; not post-observe wrapper identity",
      }),
    );
  },
);

test(
  "G5: actual first source byte mismatch at the cap stops before every later chunk",
  { timeout: 90000 },
  async (t) => {
    const value = await readCase("source-mismatch");
    invalidated(value);
    assert.equal(value.events.fontCalls, 1);
    assert.equal(value.events.brands[0][0], true);
    assert.equal(value.events.brands[0][1], true);
    assert.equal(value.events.sourceMismatch.countBeforeLength, 8_000_000 - 2);
    assert.equal(value.events.sourceMismatch.original, value.events.sourceMismatch.expected);
    assert.notEqual(value.events.sourceMismatch.changed, value.events.sourceMismatch.expected);
    assert.ok(value.events.sourceMismatch.length > 8);
    assert.deepEqual(value.events.actualMismatch, { index: 0, count: 8_000_000 });
    assert.equal(value.events.byteAttempts, 1);
    assert.equal(value.events.byteCompleted, 1);
    assert.equal(value.counterAfter, 8_000_000);
    assert.equal(value.events.created, 0);
    assert.equal(value.events.firstSame, false);
    assert.equal(value.events.glyphCatches, 1);
    assert.equal(value.outerSame, false);
    assert.equal(value.outerError, "PDF_GLYPH_INK_NOT_VERIFIED");
    assert.equal(value.events.queryAttempts, 0);
    t.diagnostic(
      JSON.stringify({
        sourceMismatch: value.events.sourceMismatch,
        actualMismatch: value.events.actualMismatch,
        scope:
          "mutated actual source bytes after original rendering; no invented visit after generic failure",
      }),
    );
  },
);
function resource(value, guard, queries) {
  invalidated(value);
  assert.equal(value.events.entries, 1);
  assert.equal(value.events.fontCalls, guard);
  assert.equal(value.events.queryAttempts, queries);
  assert.equal(value.events.queryCompleted, queries);
  assert.equal(value.events.created, 1, "ACTUAL_PRODUCER_RESOURCE_CREATED");
  assert.equal(value.events.createdOwned, true);
  assert.equal(value.events.createdInInvocation, false, "POST_OBSERVE_DIRECT_BOUNDARY_SCOPE");
  assert.equal(value.events.createdBorn, false);
  assert.equal(value.outerError, "PDF_RASTER_LIMIT");
  assert.equal(value.outerSame, true);
  assert.equal(value.events.boundarySame, true);
  assert.equal(value.events.filled, 1);
  assert.equal(value.events.filledCount, 8_000_000);
  assert.equal(value.counterAfter, 8_000_000, "FAILED_VISIT_NEVER_INCREMENTS_COUNTER");
}
test("T8/T9: same page counter, both guards and both actual queries; exact source-byte+B7 baseline", (t) => {
  const memory = (value) => ({
    stats: value.stats,
    initCount: value.events.initCount,
    initializations: value.events.initializations,
    initMemory: value.events.initMemory,
    initImagesEnabled: value.events.initImagesEnabled,
    plannerWorkspace: value.events.plannerWorkspace,
    reserveCalls: value.events.reserveCalls,
    reserveBytes: value.events.reserveBytes,
    reserveBeforeInitCalls: value.events.reserveBeforeInitCalls,
    reserveBeforeInitBytes: value.events.reserveBeforeInitBytes,
    firstReservation: value.events.firstReservation,
    largestReservation: value.events.largestReservation,
    peakIncreaseCount: value.events.peakIncreaseCount,
    lastPeakReservation: value.events.lastPeakReservation,
  });
  t.diagnostic(
    JSON.stringify({
      scope: "metadata debit and original planner workspace conservation",
      baseline: memory(baseline),
      candidate: memory(control),
    }),
  );
  for (const value of [baseline, control]) {
    assert.equal(value.inspection.status, "verified");
    assert.equal(value.outerThrew, false);
    assert.equal(value.events.entries, 1);
    assert.equal(value.events.initializations, 1);
    assert.equal(value.events.initCount, 0);
    assert.equal(value.events.fontCalls, 2);
    assert.equal(value.events.queryCompleted, 2);
    assert.equal(value.events.created, 0);
    assert.equal(value.events.chargeContiguous, true);
    assert.equal(
      value.events.charged,
      value.counterAfter,
      "EVERY_SUCCESSFUL_WEIGHTED_VISIT_INCLUDED",
    );
    const [a, b] = value.events.starts,
      [c, d] = value.events.ends;
    assert.ok(c > a && d > b && b > c, "INTERVENING_HELPER_QUERY_WORK_IS_NOT_A_GUARD_RESET");
    assert.ok(value.counterAfter >= d);
    assert.equal(
      value.counterAfter,
      a + (c - a) + (b - c) + (d - b) + (value.counterAfter - d),
      "PREFIX_GUARDS_QUERY_HELPER_AND_POST_HELPER_WORK_INCLUDED",
    );
  }
  assert.ok(control.events.brands.length >= 2);
  assert.ok(control.events.brands.every(([same, closed]) => same && closed));
  assert.ok(control.events.byteAttempts > 0);
  assert.equal(control.events.byteAttempts, control.events.byteCompleted);
  // Raw bridge reserves all remaining planner workspace (2481–2500).
  // Verify the actual metadata debit and the matching workspace reduction;
  // a peak +512 expectation is invalid when both paths reach the fixed cap.
  const cap = 128 * 2 ** 20;
  assert.deepEqual(control.events.initMemory, [512, 512, cap]);
  assert.equal(control.events.initImagesEnabled, 0);
  assert.equal(control.events.reserveBeforeInitCalls, 1);
  assert.equal(control.events.reserveBeforeInitBytes, 512);
  assert.deepEqual(control.events.firstReservation, [512, 0, 0, cap]);
  const [baseBefore, baseAfter] = baseline.events.plannerWorkspace;
  const [nextBefore, nextAfter] = control.events.plannerWorkspace;
  for (const before of [baseBefore, nextBefore]) {
    assert.equal(before[0], 0);
    assert.equal(before[1], 0);
    assert.equal(before[2], cap);
    assert.equal(before[3] + before[5], cap);
  }
  assert.equal(nextBefore[3] - baseBefore[3], 512, "METADATA_STILL_DEBITED_AT_PLANNER");
  assert.equal(baseBefore[5] - nextBefore[5], 512, "NO_NEW_WORKSPACE_CREDIT");
  for (const after of [baseAfter, nextAfter]) {
    assert.equal(after[0], 1);
    assert.equal(after[3], cap);
    assert.equal(after[4], cap);
  }
  assert.equal(control.stats.peakBytes, cap);
  assert.equal(baseline.stats.peakBytes, cap);
  assert.equal(control.stats.readBytes, baseline.stats.readBytes);
  assert.equal(control.stats.regionRetainedBytes, baseline.stats.regionRetainedBytes);
  assert.ok(
    control.counterAfter < baseline.counterAfter,
    "CLOSED_UNIT8_REPLACES_GENERIC_BYTE_COST",
  );
});
for (const guard of [1, 2]) {
  test(
    `T10: guard ${guard} real overflow vs ordinary env.visit at same boundary`,
    { timeout: 120000 },
    async (t) => {
      const ordinary = await readCase(`ordinary-${guard}`),
        value = await readCase(`guard-${guard}`);
      resource(ordinary, guard - 1, guard === 1 ? 0 : 2);
      resource(value, guard, guard === 1 ? 0 : 2);
      assert.equal(value.events.glyphCatches, 1);
      assert.equal(value.events.glyphCallbackSame, true);
      assert.equal(value.events.glyphOriginSame, true);
      assert.equal(value.events.bridgeSame, false, "EXISTING_GLYPH_NORMALIZATION_PRESERVED");
      assert.equal(value.events.wrapperSawNormalized, true);
      assert.equal(value.events.firstSame, true, "ONLY_PRIVATE_WRAPPER_RESTORES_FIRST_OBJECT");
      assert.equal(ordinary.events.glyphCatches, 0);
      t.diagnostic(
        JSON.stringify({
          guard,
          ordinary: ordinary.events,
          guarded: value.events,
          scope: "post-observe direct inspectMarker; observePage outer normalization not covered",
        }),
      );
    },
  );
  test(
    `T10: guard ${guard} overflow at a real final closed-byte chunk`,
    { timeout: 90000 },
    async (t) => {
      const plan = control.events.latePlans[guard - 1];
      assert.ok(
        plan && plan.index >= 0 && plan.index < plan.length && plan.index + 8 >= plan.length,
      );
      const value = await readCase(`late-${guard}`, plan);
      resource(value, guard, guard === 1 ? 0 : 2);
      assert.deepEqual(value.events.byteFailure, {
        guard,
        index: plan.index,
        length: plan.length,
        metric: value.events.byteFailure.metric,
        count: 8_000_000,
      });
      assert.ok(value.events.byteFailure.metric > 0);
      assert.equal(
        value.events.byteAttempts,
        value.events.byteCompleted + 1,
        "ACTUAL_BYTE_VISIT_FAILED",
      );
      assert.equal(value.events.glyphOriginSame, true);
      assert.equal(value.events.firstSame, true);
      t.diagnostic(JSON.stringify({ guard, plan, failure: value.events.byteFailure }));
    },
  );
}
test(
  "T11: abort before a guard has no visits; abort after a real visit remains generic",
  { timeout: 120000 },
  async () => {
    const before = await readCase("abort-before"),
      after = await readCase("abort-after");
    invalidated(before);
    invalidated(after);
    assert.equal(before.counterAfter, before.counterBefore);
    assert.equal(before.events.fontCalls, 0);
    assert.equal(after.events.fontCalls, 1);
    assert.ok(after.counterAfter > after.counterBefore);
    for (const value of [before, after]) {
      assert.equal(value.events.created, 0);
      assert.notEqual(value.outerError, "PDF_RASTER_LIMIT");
    }
  },
);
test(
  "T11: reserve exhaustion is outside byte-failure restoration scope",
  { timeout: 90000 },
  async () => {
    const value = await readCase("reserve");
    invalidated(value);
    assert.equal(value.events.created, 1);
    assert.equal(value.events.createdOwned, true);
    assert.equal(value.events.firstSame, false);
    assert.equal(value.outerSame, false);
    assert.equal(value.outerError, "PDF_GLYPH_INK_NOT_VERIFIED");
  },
);
test(
  "T12: private wrapper restores a real resource even if inner test guard swallows it",
  { timeout: 90000 },
  async () => {
    const value = await readCase("swallowed");
    invalidated(value);
    assert.equal(value.events.swallowed, true);
    assert.equal(value.outerSame, true);
    assert.equal(value.outerError, "PDF_RASTER_LIMIT");
    assert.equal(value.events.boundarySame, true);
    assert.equal(value.events.glyphCatches, 0, "INNER_GUARD_STUB_FAULT_IS_NOT_NATIVE_FONT_PROOF");
    assert.equal(
      value.counterAfter,
      value.events.starts[0],
      "INVALID_WEIGHT_DOES_NOT_CHANGE_COUNT",
    );
  },
);
test(
  "T13: reenter only after real markerGuardActive latch; no guard visit is issued",
  { timeout: 90000 },
  async () => {
    const value = await readCase("reentry");
    invalidated(value);
    assert.equal(value.events.reentryAttempt, true);
    assert.equal(value.events.created, 0);
    assert.equal(value.counterAfter, value.events.starts[0]);
    assert.notEqual(value.outerError, "PDF_RASTER_LIMIT");
  },
);
test(
  "T14: original registered producer scope marks genuine overflow born; count unchanged",
  { timeout: 90000 },
  async () => {
    const value = await readCase("registered");
    assert.equal(value.outerThrew, true);
    assert.equal(value.outerSame, true);
    assert.equal(value.outerError, "PDF_RASTER_LIMIT");
    assert.equal(value.counterAfter, value.counterBefore);
    assert.equal(value.events.createdOwned, true);
    assert.equal(value.events.createdInInvocation, true);
    assert.equal(value.events.createdBorn, true);
    assert.equal(value.events.registeredOwn, true);
    assert.equal(value.events.registeredSame, true);
    assert.equal(value.events.entries, 0, "REGISTERED_PRODUCER_PROBE_NOT_A_MARKER_APPROVAL");
  },
);
test(
  "T14: another producer's reserve failure is not current marker ownership",
  { timeout: 90000 },
  async () => {
    const value = await readCase("foreign");
    invalidated(value);
    assert.equal(value.events.foreignOwned, false);
    assert.equal(value.events.created, 0);
    assert.equal(value.outerForeignSame, false);
    assert.equal(value.outerError, "PDF_GLYPH_INK_NOT_VERIFIED");
  },
);
test("T8 minimumVisits arithmetic supplement uses real counter; NOT native branch coverage", async () => {
  const runtime = await import(
    "data:text/javascript;base64," + Buffer.from(runtimeSource).toString("base64")
  );
  const sentinel = Object.freeze({ public: "minimum-counter-probe" });
  const counter = runtime.createClosedMarkerAccounting(
    () => {},
    () => {
      throw sentinel;
    },
  );
  counter.visit(8_000_000 - 37);
  const ast = ts.createSourceFile("bridge.ts", prepared.candidate[0], ts.ScriptTarget.Latest, true);
  const check = one(
    nodes(
      ast,
      (n) =>
        ts.isBinaryExpression(n) &&
        n.left.getText(ast) === "minimumVisits" &&
        n.operatorToken.kind === ts.SyntaxKind.GreaterThanToken,
    ),
  );
  assert.equal(check.right.getText(ast), "8_000_000 - markerCounter.count()");
  assert.equal(37 > 8_000_000 - counter.count(), false);
  assert.equal(38 > 8_000_000 - counter.count(), true);
  assert.throws(
    () => counter.visit(38),
    (e) => e === sentinel,
  );
  assert.equal(counter.count(), 8_000_000 - 37);
});
