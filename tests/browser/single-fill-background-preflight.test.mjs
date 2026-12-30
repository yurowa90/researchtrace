// Public, original-PDF-only prerequisite oracle. TRACE imports are denied.
// No candidate output selects source coordinates, native calls or expected facts.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { createServer } from "vite";
import { chromium } from "playwright";
import {
  SINGLE_FILL_BACKGROUND_CASES,
  SINGLE_FILL_BACKGROUND_SHA256,
  singleFillBackgroundFixture,
} from "../fixtures/record-extract/single-fill-background-corpus.mjs";
import {
  SINGLE_FILL_EDGE_SHA256,
  singleFillFixture,
} from "../fixtures/record-extract/single-fill-preflight-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const assets = "/trace-pdfjs/6.3.289/";
const pdfPrefix = "/tests/fixtures/record-extract/pdf/";
const hash = (value) => createHash("sha256").update(value).digest("hex");
let server, browser, cache, origin, edgeOracle;
function content10(bytes) {
  const text = bytes.toString("latin1"),
    end = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(text);
  assert.ok(end, "PUBLIC_XREF");
  const xref = text.slice(Number(end[1])).split(/\r?\n/);
  assert.deepEqual(xref.slice(0, 2), ["xref", "0 11"]);
  const at = Number(xref[12].slice(0, 10));
  const header = /^10 0 obj\n<< \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/.exec(
    text.slice(at),
  );
  assert.ok(header, "PUBLIC_CONTENT10");
  const start = at + header[0].length,
    length = Number(header[1]);
  assert.equal(text.slice(start + length, start + length + 18), "\nendstream\nendobj\n");
  return inflateSync(bytes.subarray(start, start + length)).toString("ascii");
}
before(async () => {
  assert.equal(
    hash(await readFile(resolve(root, "public", assets.slice(1), "pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  const edge = singleFillFixture("edge");
  const edgeBytes = await readFile(resolve(root, pdfPrefix.slice(1), edge.filename));
  assert.equal(hash(edgeBytes), SINGLE_FILL_EDGE_SHA256.edge);
  const edgeContent = content10(edgeBytes);
  assert.equal(/\bre\b/.test(edgeContent), false, "ORIGINAL_EDGE_HAS_NO_RECT_FILL");
  for (const kind of SINGLE_FILL_BACKGROUND_CASES) {
    const spec = singleFillBackgroundFixture(kind),
      expected = SINGLE_FILL_BACKGROUND_SHA256[kind];
    assert.match(expected ?? "", /^[a-f0-9]{64}$/, "FROZEN_GENERATED_HASH_REQUIRED");
    const bytes = await readFile(resolve(root, pdfPrefix.slice(1), spec.filename));
    assert.equal(hash(bytes), expected);
    assert.equal(
      content10(bytes),
      spec.sourcePrefix + edgeContent,
      "ONLY_DECLARED_PREFIX_ORIGINAL_SUFFIX",
    );
    assert.deepEqual(spec.backgroundRect, [25, 890, 45, 45]);
    assert.deepEqual(spec.backgroundDeviceRect, [25, 115, 45, 45]);
    assert.equal(spec.backgroundArea, 2025);
    assert.ok(25 < 32.28 && 70 > 62.68 && 890 < 898.28 && 935 > 925.56);
    assert.equal(
      spec.sourcePrefix.split(spec.backgroundCommand).length,
      2,
      "ONE_DECLARED_BACKGROUND",
    );
  }
  cache = await mkdtemp(resolve(tmpdir(), "single-fill-background-preflight-"));
  server = await createServer({
    root,
    configFile: false,
    envDir: false,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
  // A separate original document and FontFace lifetime completes before all cases.
  edgeOracle = await original(
    { ...edge, frontGlyphIndex: 0, rearGlyphIndex: 1 },
    SINGLE_FILL_EDGE_SHA256.edge,
  );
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

async function original(spec, expected) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage(),
      denied = [],
      errors = [];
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
          headers: {
            "Content-Security-Policy":
              "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; font-src 'self' data: blob:; img-src data: blob:; base-uri 'none'; form-action 'none'; frame-src 'none'",
          },
          body: '<!doctype html><html dir="ltr"><title>Public original background prerequisite</title></html>',
        });
      if (url.pathname === pdfPrefix + spec.filename || url.pathname.startsWith(assets))
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const report = await page.evaluate(
      async ({ spec, expected, assets, pdfPrefix }) => {
        const need = (value, code) => {
          if (!value) throw Error(code);
        };
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        const sha = async (bytes) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
            .map((v) => v.toString(16).padStart(2, "0"))
            .join("");
        const W = 750,
          H = 1050,
          N = W * H;
        const pdfjs = await import(assets + "pdf.mjs");
        need(pdfjs.version === "6.3.289", "PINNED_PDFJS");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const response = await fetch(pdfPrefix + spec.filename);
        need(response.ok, "PUBLIC_SOURCE_REQUIRED");
        const bytes = await response.arrayBuffer();
        need((await sha(bytes)) === expected, "PUBLIC_SOURCE_SHA");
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
        const proto = CanvasRenderingContext2D.prototype;
        const descriptors = new Map(
          ["fillText", "fill"].map((key) => [key, Object.getOwnPropertyDescriptor(proto, key)]),
        );
        const transform = proto.getTransform;
        const canvases = [];
        try {
          const pdf = await loading.promise;
          need(pdf.numPages === 1, "ONE_PAGE");
          const page = await pdf.getPage(1),
            viewport = page.getViewport({ scale: 1 });
          need(viewport.width === W && viewport.height === H, "FIXED_VIEWPORT");
          const raw = await page.getOperatorList();
          const refs = [
            ...new Set(
              raw.fnArray.flatMap((op, i) =>
                op === pdfjs.OPS.setFont ? [raw.argsArray[i][0]] : [],
              ),
            ),
          ];
          await Promise.all(refs.map((id) => new Promise((done) => page.commonObjs.get(id, done))));
          const color = (rgb) =>
            "#" +
            rgb
              .map((v) =>
                Math.round(v * 255)
                  .toString(16)
                  .padStart(2, "0"),
              )
              .join("");
          let state = {
            fontRef: null,
            size: 0,
            mode: 0,
            hscale: 100,
            tc: 0,
            tw: 0,
            rise: 0,
            tm: null,
            fill: null,
          };
          const stack = [],
            glyphs = [],
            backgrounds = [];
          for (let order = 0; order < raw.fnArray.length; order++) {
            const op = raw.fnArray[order],
              args = raw.argsArray[order];
            if (op === pdfjs.OPS.save) stack.push({ ...state });
            else if (op === pdfjs.OPS.restore) {
              need(stack.length > 0, "SOURCE_STACK");
              state = stack.pop();
            } else if (op === pdfjs.OPS.transform)
              need(same(args, [1, 0, 0, 1, 0, 0]), "SOURCE_IDENTITY_CTM");
            else if (op === pdfjs.OPS.setFont) {
              state.fontRef = args[0];
              state.size = args[1];
            } else if (op === pdfjs.OPS.setTextMatrix) state.tm = Array.from(args[0]);
            else if (op === pdfjs.OPS.setTextRenderingMode) state.mode = args[0];
            else if (op === pdfjs.OPS.setHScale) state.hscale = args[0];
            else if (op === pdfjs.OPS.setCharSpacing) state.tc = args[0];
            else if (op === pdfjs.OPS.setWordSpacing) state.tw = args[0];
            else if (op === pdfjs.OPS.setTextRise) state.rise = args[0];
            else if (op === pdfjs.OPS.setFillRGBColor) state.fill = args[0];
            else if ([pdfjs.OPS.clip, pdfjs.OPS.eoClip].includes(op)) need(false, "NO_SOURCE_CLIP");
            else if (op === pdfjs.OPS.showText) {
              const declaration = spec.glyphs[glyphs.length],
                glyph = args[0];
              need(
                declaration &&
                  glyph.length === 1 &&
                  glyph[0].unicode === "H" &&
                  glyph[0].width === 500,
                "DECLARED_H_ONLY",
              );
              const size = declaration.fontSize ?? 40;
              need(
                state.size === size &&
                  state.mode === 0 &&
                  state.hscale === 100 &&
                  state.tc === 0 &&
                  state.tw === 0 &&
                  state.rise === 0,
                "EXACT_TEXT_STATE",
              );
              need(same(state.tm, [1, 0, 0, 1, declaration.x, declaration.y]), "EXACT_TEXT_MATRIX");
              need(
                state.fill === color(declaration.fillRGB ?? [0.07, 0.07, 0.07]),
                "EXACT_TEXT_COLOR",
              );
              glyphs.push({
                order,
                size,
                loadedName: page.commonObjs.get(state.fontRef).loadedName,
                fontChar: glyph[0].fontChar,
                fill: state.fill,
                deviceOrigin: [declaration.x, H - declaration.y],
              });
            } else if (
              op === pdfjs.OPS.constructPath &&
              spec.backgroundRect &&
              args?.[2] &&
              same(Array.from(args[2]), [25, 890, 70, 935])
            ) {
              need(
                args[0] === pdfjs.OPS.fill && state.fill === color(spec.backgroundRGB),
                "EXACT_BACKGROUND_OPERATOR",
              );
              backgrounds.push({ order, fill: state.fill });
            }
          }
          need(
            stack.length === 0 && glyphs.length === spec.glyphs.length,
            "EXACT_SOURCE_GLYPH_COUNT",
          );
          need(
            backgrounds.length === (spec.backgroundRect ? 1 : 0),
            "EXACT_SOURCE_BACKGROUND_COUNT",
          );
          const bgOrder = backgrounds[0]?.order;
          if (spec.backgroundRect) {
            need(bgOrder < glyphs[spec.frontGlyphIndex].order, "BACKGROUND_BEFORE_FRONT");
            if (spec.earlierGlyph) need(glyphs[0].order < bgOrder, "PRIOR_TEXT_BEFORE_BACKGROUND");
          }
          const canvas = document.createElement("canvas");
          canvases.push(canvas);
          const keys = [
            "font",
            "direction",
            "textAlign",
            "textBaseline",
            "fontKerning",
            "fontStretch",
            "fontVariantCaps",
            "letterSpacing",
            "wordSpacing",
            "textRendering",
            "fillStyle",
            "globalAlpha",
            "globalCompositeOperation",
            "filter",
            "shadowBlur",
            "shadowOffsetX",
            "shadowOffsetY",
            "shadowColor",
          ];
          const capture = (ctx, method, args, order) => {
            const m = Reflect.apply(transform, ctx, []);
            return {
              method,
              args: [...args],
              order,
              ctm: [m.a, m.b, m.c, m.d, m.e, m.f],
              state: Object.fromEntries(keys.filter((k) => k in ctx).map((k) => [k, ctx[k]])),
            };
          };
          const read = (ctx) => new Uint8Array(ctx.getImageData(0, 0, W, H).data);
          let active,
            order = -1,
            omitOrder = null,
            calls = [],
            skipped = [],
            bg,
            beforeF;
          for (const method of ["fillText", "fill"]) {
            const descriptor = descriptors.get(method);
            Object.defineProperty(proto, method, {
              ...descriptor,
              value: function (...args) {
                if (this !== active) return Reflect.apply(descriptor.value, this, args);
                const glyph =
                  method === "fillText" ? glyphs.find((g) => g.order === order) : undefined;
                if (method === "fillText") {
                  need(glyph, "NATIVE_TEXT_EXACT_SOURCE_DISPATCH");
                  const call = capture(this, method, args, order),
                    m = call.ctm;
                  const nativeSize = Math.min(100, Math.max(16, glyph.size)); // pinned PDF.js 12076
                  const font =
                    /^(\d+(?:\.\d+)?)px\s+(?:"([^"\n]+)"|'([^'\n]+)'|([^\s,'"]+))\s*,\s*monospace$/.exec(
                      call.state.font,
                    );
                  need(
                    font &&
                      Number(font[1]) === nativeSize &&
                      (font[2] ?? font[3] ?? font[4]) === glyph.loadedName,
                    "NATIVE_FONT_BINDING",
                  );
                  need(
                    args.length === 3 &&
                      args[0] === glyph.fontChar &&
                      same(
                        [
                          m[0] * args[1] + m[2] * args[2] + m[4],
                          m[1] * args[1] + m[3] * args[2] + m[5],
                        ],
                        glyph.deviceOrigin,
                      ),
                    "NATIVE_GLYPH_ORIGIN",
                  );
                  need(
                    m[0] === glyph.size / nativeSize &&
                      m[3] === glyph.size / nativeSize &&
                      m[1] === 0 &&
                      m[2] === 0,
                    "NATIVE_FONT_SCALE",
                  );
                  need(call.state.fillStyle === glyph.fill, "NATIVE_SOURCE_COLOR");
                  calls.push(call);
                  if (order === glyphs[spec.frontGlyphIndex].order) beforeF = read(this);
                  if (order === omitOrder) {
                    skipped.push(order);
                    return;
                  }
                }
                if (method === "fill" && order === bgOrder) {
                  need(bg === undefined, "BACKGROUND_NATIVE_ONCE");
                  bg = { call: capture(this, method, args, order), before: read(this) };
                }
                const result = Reflect.apply(descriptor.value, this, args);
                if (method === "fill" && order === bgOrder) bg.after = read(this);
                return result;
              },
            });
          }
          const raster = async (omitted = null) => {
            canvas.width = W;
            canvas.height = H;
            active = canvas.getContext("2d", { willReadFrequently: true });
            order = -1;
            omitOrder = omitted;
            calls = [];
            skipped = [];
            bg = undefined;
            beforeF = undefined;
            try {
              await page.render({
                canvas,
                canvasContext: active,
                viewport,
                background: "rgb(255,255,255)",
                operationsFilter(index) {
                  order = index;
                  return true;
                },
              }).promise;
            } finally {
              active = undefined;
            }
            const result = { rgba: read(canvas.getContext("2d")), calls, skipped, bg, beforeF };
            need(result.calls.length === glyphs.length && result.beforeF, "EXACT_NATIVE_GLYPHS");
            need(!!result.bg === !!spec.backgroundRect, "EXACT_NATIVE_BACKGROUND");
            for (const call of [...result.calls, ...(result.bg ? [result.bg.call] : [])])
              need(
                call.state.globalAlpha === 1 &&
                  call.state.globalCompositeOperation === "source-over" &&
                  call.state.filter === "none" &&
                  call.state.shadowBlur === 0 &&
                  call.state.shadowOffsetX === 0 &&
                  call.state.shadowOffsetY === 0 &&
                  ["rgba(0, 0, 0, 0)", "#00000000"].includes(call.state.shadowColor),
                "OPAQUE_SOURCE_OVER_NO_EFFECTS",
              );
            return result;
          };
          const baseline = await raster();
          const signature = (calls) =>
            calls.map((call) => ({
              order: call.order,
              args: call.args,
              ctm: call.ctm,
              state: call.state,
            }));
          const difference = (a, b) => {
            const ids = [];
            for (let p = 0; p < N; p++)
              if ([0, 1, 2, 3].some((c) => a[p * 4 + c] !== b[p * 4 + c])) ids.push(p);
            return ids;
          };
          const replay = (call, align) => {
            const scratch = document.createElement("canvas");
            canvases.push(scratch);
            scratch.width = W;
            scratch.height = H;
            const ctx = scratch.getContext("2d", { alpha: true, willReadFrequently: true });
            for (const [key, value] of Object.entries(call.state)) ctx[key] = value;
            if (align) ctx.textAlign = align;
            ctx.setTransform(...call.ctm);
            Reflect.apply(descriptors.get(call.method).value, ctx, call.args);
            const rgba = read(ctx);
            scratch.width = scratch.height = 0;
            return rgba;
          };
          const alpha = baseline.calls.map((call) => {
            need(
              ["inherit", "ltr"].includes(call.state.direction) &&
                ["start", "left"].includes(call.state.textAlign),
              "FIXED_LTR",
            );
            const original = replay(call),
              left = replay(call, "left");
            need(difference(original, left).length === 0, "ORIGINAL_START_LEFT_EXACT");
            const result = new Map();
            for (let p = 0; p < N; p++) if (original[p * 4 + 3]) result.set(p, original[p * 4 + 3]);
            need(result.size > 0, "ALL_DECLARED_GLYPHS_HAVE_ALPHA");
            return result;
          });
          const f = alpha[spec.frontGlyphIndex],
            r = alpha[spec.rearGlyphIndex];
          const omitted = [];
          for (const index of [spec.frontGlyphIndex, spec.rearGlyphIndex]) {
            const removal = await raster(glyphs[index].order);
            need(
              same(signature(removal.calls), signature(baseline.calls)) &&
                same(removal.skipped, [glyphs[index].order]),
              "EXACT_SINGLE_GLYPH_OMISSION",
            );
            const diff = difference(baseline.rgba, removal.rgba);
            need(
              diff.every((p) => alpha[index].has(p)),
              "OMISSION_CHANGES_ONLY_OWN_SUPPORT",
            );
            omitted.push({
              total: diff.length,
              own: diff.filter(
                (p) =>
                  !alpha[
                    index === spec.frontGlyphIndex ? spec.rearGlyphIndex : spec.frontGlyphIndex
                  ].has(p),
              ).length,
            });
          }
          const repeated = await raster();
          need(
            same(signature(repeated.calls), signature(baseline.calls)) &&
              difference(repeated.rgba, baseline.rgba).length === 0,
            "REPEATED_ORIGINAL_EXACT",
          );
          const shared = [...f.keys()].filter((p) => r.has(p));
          const result = {
            sourceGlyphCount: glyphs.length,
            backgroundCount: Number(!!baseline.bg),
            alphaSizes: [f.size, r.size],
            shared: shared.length,
            rearSharedAllAA: shared.length > 0 && shared.every((p) => r.get(p) < 255),
            beforeFWhite: [...f.keys()].every((p) =>
              [0, 1, 2, 3].every((c) => baseline.beforeF[p * 4 + c] === 255),
            ),
            omissions: omitted,
            bgChanged: 0,
            bgChangedOnPair: 0,
            priorBackground: 0,
            priorPair: 0,
            bgSupport: 0,
            bgContainsPair: false,
          };
          if (baseline.bg) {
            need(
              baseline.bg.call.state.fillStyle === backgrounds[0].fill,
              "BACKGROUND_NATIVE_COLOR",
            );
            need(same(baseline.bg.call.ctm, [1, 0, 0, -1, 0, H]), "BACKGROUND_NATIVE_CTM");
            const bgAlpha = replay(baseline.bg.call),
              support = new Set();
            for (let p = 0; p < N; p++) if (bgAlpha[p * 4 + 3]) support.add(p);
            need(
              support.size === 2025 &&
                [...support].every((p) => {
                  const x = p % W,
                    y = Math.floor(p / W);
                  return x >= 25 && x < 70 && y >= 115 && y < 160 && bgAlpha[p * 4 + 3] === 255;
                }),
              "BACKGROUND_INDEPENDENT_RECT_ALPHA",
            );
            const changes = difference(baseline.bg.before, baseline.bg.after);
            need(
              changes.every((p) => support.has(p)),
              "BACKGROUND_CHANGES_INSIDE_SOURCE_SUPPORT",
            );
            result.bgSupport = support.size;
            result.bgChanged = changes.length;
            result.bgChangedOnPair = changes.filter((p) => f.has(p) || r.has(p)).length;
            result.bgContainsPair = [...f.keys(), ...r.keys()].every((p) => support.has(p));
            for (let i = 0; i < glyphs.length; i++)
              if (glyphs[i].order < bgOrder) {
                result.priorBackground += [...alpha[i].keys()].filter((p) => support.has(p)).length;
                result.priorPair += [...alpha[i].keys()].filter((p) => f.has(p) || r.has(p)).length;
              }
            need(
              difference(repeated.bg.before, baseline.bg.before).length === 0 &&
                difference(repeated.bg.after, baseline.bg.after).length === 0,
              "REPEATED_BACKGROUND_EXACT",
            );
          }
          const chunks = [];
          for (let i = 0; i < baseline.rgba.length; i += 32768)
            chunks.push(String.fromCharCode(...baseline.rgba.subarray(i, i + 32768)));
          result.rgba = btoa(chunks.join(""));
          result.sha256 = await sha(baseline.rgba);
          return result;
        } finally {
          for (const [key, descriptor] of descriptors)
            Object.defineProperty(proto, key, descriptor);
          for (const canvas of canvases) canvas.width = canvas.height = 0;
          await loading.destroy();
        }
      },
      { spec, expected, assets, pdfPrefix },
    );
    assert.deepEqual(denied, [], "TRACE_EXTERNAL_AND_WRITE_REQUESTS_DENIED");
    assert.deepEqual(errors, [], "NO_PAGE_ERRORS");
    return report;
  } finally {
    await context.close();
  }
}

for (const kind of SINGLE_FILL_BACKGROUND_CASES)
  test(`original background prerequisite: ${kind}`, { timeout: 90000 }, async (t) => {
    const spec = singleFillBackgroundFixture(kind);
    const observed = await original(spec, SINGLE_FILL_BACKGROUND_SHA256[kind]);
    assert.equal(observed.backgroundCount, 1);
    assert.equal(observed.bgContainsPair, true);
    assert.equal(observed.rearSharedAllAA, true);
    assert.ok(
      observed.omissions.every((row) => row.total > 0 && row.own > 0),
      "INDEPENDENT_FINAL_OWN_CONTRIBUTIONS",
    );
    const white = kind === "white",
      gray = kind === "gray",
      partial = kind === "partial-noop";
    const whiteHistory = kind.startsWith("white-on-white");
    const outsideHistory = kind.endsWith("outside-pair");
    assert.equal(observed.beforeFWhite, !gray);
    if (white || whiteHistory) assert.equal(observed.bgChanged, 0);
    else assert.ok(observed.bgChanged > 0, "WHOLE_BACKGROUND_NOT_NOOP");
    if (spec.earlierGlyph) assert.ok(observed.priorBackground > 0, "INDEPENDENT_PRIOR_TEXT_ALPHA");
    else assert.equal(observed.priorBackground, 0);
    if (outsideHistory || partial) {
      assert.equal(observed.priorPair, 0, "HISTORY_TEST_NOT_EARLIER_SUPPORT_CONFOUND");
      assert.equal(observed.bgChangedOnPair, 0, "PAIR_LOCAL_NOOP_IS_INSUFFICIENT");
    }
    if (spec.earlierGlyph && !outsideHistory)
      assert.ok(observed.priorPair > 0, "SAME_POSITION_HISTORY_IS_CONFOUNDED_CONTROL");
    if (!gray) {
      assert.ok(
        Buffer.from(observed.rgba, "base64").equals(Buffer.from(edgeOracle.rgba, "base64")),
        "FULL_ORIGINAL_EDGE_RGBA_EXACT",
      );
      assert.deepEqual(
        observed.omissions,
        edgeOracle.omissions,
        "EDGE_OMISSION_CONTRIBUTIONS_UNCHANGED",
      );
      assert.deepEqual(observed.alphaSizes, edgeOracle.alphaSizes);
    } else assert.notEqual(observed.sha256, edgeOracle.sha256);
    const eligibleBackgroundPremise =
      observed.bgChanged === 0 &&
      observed.priorBackground === 0 &&
      observed.beforeFWhite &&
      observed.bgContainsPair &&
      observed.omissions[0].own > 0;
    assert.equal(
      eligibleBackgroundPremise,
      white,
      "EXPLICIT_ALLOWED_CANDIDATE_PREMISE_NOT_PRODUCT_PROOF",
    );
    const numericPublic = { ...observed };
    delete numericPublic.rgba;
    t.diagnostic("PUBLIC_BACKGROUND_ORIGINAL=" + JSON.stringify({ kind, ...numericPublic }));
  });
