// Public source/omission characterization. No product acceptance expectation.
import { viteZodPrefix } from "./vite-zod-path.mjs";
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
  SINGLE_FILL_CASES,
  SINGLE_FILL_SHA256,
  SINGLE_FILL_EDGE_CASES,
  SINGLE_FILL_EDGE_SHA256,
  singleFillFixture,
} from "../fixtures/record-extract/single-fill-preflight-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const assets = "/trace-pdfjs/6.3.289/",
  pdfPrefix = "/tests/fixtures/record-extract/pdf/";
const bridgeFile = "lib/trace/record-extract/two-pass-pixel-bridge.ts";
const bridgeSha = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const cases = [...SINGLE_FILL_CASES, ...SINGLE_FILL_EDGE_CASES];
const sourceHashes = { ...SINGLE_FILL_SHA256, ...SINGLE_FILL_EDGE_SHA256 };
// Frozen current-product characterization for the ORIGINAL three PDFs only.
// New edge controls deliberately have no product acceptance/state expectation.
function originalCharacterization(kind) {
  assert.ok(SINGLE_FILL_CASES.includes(kind));
  const rows = [0, 1].map((slot) => ({
    slot,
    paintId: 7 + slot,
    source: {
      paintId: 7 + slot,
      operatorOrder: 30 + 10 * slot,
      callOrdinal: 0,
      glyphOrdinal: 0,
      kind: "text-fill",
    },
    verified: kind === "apart",
    disturbedAt: kind === "apart" ? null : slot === 0 ? 8 : kind === "covered" ? 9 : null,
    clipLoss: 0,
    occludedSameColor: kind !== "apart" && slot === 1 ? 20 : 0,
    boundaryContact: false,
    composedText: false,
    glyphGroupContribution: false,
  }));
  return {
    rows,
    inspection: {
      status: kind === "apart" ? "verified" : "refuse",
      reason: kind === "apart" ? null : "glyph-contribution-not-verified",
      stage: "glyph-guard-reached",
    },
  };
}
// Pinned source bytes first, then decode only declared content object 10 by Length.
function sourceDeclarations(bytes, spec) {
  const text = bytes.toString("latin1");
  const end = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(text);
  assert.ok(end, "SOURCE_XREF");
  const xref = text.slice(Number(end[1])).split(/\r?\n/);
  assert.deepEqual(xref.slice(0, 2), ["xref", "0 11"]);
  const offset = Number(xref[12].slice(0, 10));
  const header = /^10 0 obj\n<< \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/.exec(
    text.slice(offset),
  );
  assert.ok(header, "SOURCE_CONTENT10_HEADER");
  const start = offset + header[0].length,
    length = Number(header[1]);
  assert.equal(text.slice(start + length, start + length + 18), "\nendstream\nendobj\n");
  const source = inflateSync(bytes.subarray(start, start + length)).toString("ascii");
  const normalize = (s) => s.trim().split(/\s+/).join(" ");
  const rectangles = (source.match(/\bq\b[\s\S]*?\bQ\b/g) ?? [])
    .filter((s) => /\bre\b/.test(s))
    .map(normalize);
  const expected =
    spec.kind === "covered"
      ? ["q 1 1 1 rg 20 880 30 70 re f Q"]
      : spec.kind === "edge-earlier-nontext"
        ? ["q 0.5 g 30 880 4 70 re f Q"]
        : spec.kind === "edge-later-cover"
          ? ["q 1 1 1 rg 20 880 14 70 re f Q"]
          : [];
  assert.deepEqual(rectangles, expected, "EXACT_SOURCE_RECT_DECLARATIONS");
  assert.equal((source.match(/\bre\b/g) ?? []).length, expected.length, "NO_EXTRA_SOURCE_RECT");
  const glyphs = [...source.matchAll(/BT\b[\s\S]*?\bET/g)];
  assert.equal(glyphs.length, 2, "EXACT_SOURCE_TEXT_BLOCKS");
  for (const [i, glyph] of glyphs.entries())
    assert.equal(
      normalize(glyph[0]),
      `BT /F1+0 40 Tf 0 Tr 100 Tz 0 Tc 0 Tw 0 Ts 1 0 0 1 ${spec.glyphs[i].x} 900 Tm (H) Tj ET`,
    );
  if (expected.length) {
    const at = source.indexOf(expected[0]);
    assert.equal(source.split(expected[0]).length, 2, "SOURCE_RECT_ONCE");
    if (spec.earlierNontext) assert.ok(at < glyphs[0].index, "EARLIER_RECT_BEFORE_FRONT");
    else assert.ok(at > glyphs[1].index + glyphs[1][0].length, "COVER_AFTER_GLYPHS");
  }
}
let server, browser, cache, origin, zodPrefix;
before(async () => {
  assert.equal(hash(await readFile(resolve(root, bridgeFile))), bridgeSha);
  assert.equal(
    hash(await readFile(resolve(root, "public/trace-pdfjs/6.3.289/pdf.mjs"))),
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
  );
  for (const kind of cases) {
    assert.match(sourceHashes[kind], /^[a-f0-9]{64}$/, "GENERATED_HASH_REQUIRED");
    const spec = singleFillFixture(kind);
    const bytes = await readFile(resolve(root, pdfPrefix.slice(1), spec.filename));
    assert.equal(hash(bytes), sourceHashes[kind]);
    sourceDeclarations(bytes, spec);
  }
  zodPrefix = await viteZodPrefix(root);
  cache = await mkdtemp(resolve(tmpdir(), "single-fill-preflight-"));
  server = await createServer({
    configFile: false,
    envDir: false,
    root,
    cacheDir: cache,
    optimizeDeps: { noDiscovery: true },
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, hmr: false },
    plugins: [
      {
        name: "single-fill-native-crosscheck",
        enforce: "pre",
        transform(code, id) {
          if (id.split("?")[0] !== resolve(root, bridgeFile)) return;
          assert.equal(hash(code), bridgeSha);
          const native =
            '            if (source.kind === "image") {\n              if (!paint.imageTicket';
          const gate = "              for (const row of assessments) {";
          assert.equal(code.split(native).length, 2);
          assert.equal(code.split(gate).length, 2);
          return {
            code: code
              .replace(
                native,
                `            if (paint.glyph) globalThis.__SINGLE_FILL_NATIVE__?.(pass, {
              source:{...paint.source}, method:paint.method, args:[...paint.args],
              glyph:{fontRef:paint.glyph.fontRef,fontChar:paint.glyph.fontChar,unicode:paint.glyph.unicode}
            });\n` + native,
              )
              .replace(gate, "              globalThis.__SINGLE_FILL_GATE__?.(paintId);\n" + gate),
            map: null,
          };
        },
      },
    ],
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

// The oracle branch completes in a fresh page BEFORE a second page imports TRACE.
// Shared code below handles original PDF.js source and native records only.
async function characterize({ spec, expected, product }) {
  const need = (ok, code) => {
    if (!ok) throw Error(code);
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const hex = (buffer) =>
    Array.from(new Uint8Array(buffer))
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
  const digest = async (bytes) => hex(await crypto.subtle.digest("SHA-256", bytes));
  const assets = "/trace-pdfjs/6.3.289/";
  let api, bridge, budget, loading, inspection, pixels;
  if (product) {
    const [b, r, a, s, l, p] = await Promise.all([
      import("/lib/trace/record-extract/two-pass-pixel-bridge.ts"),
      import("/lib/trace/record-extract/pinned-page-replay.ts"),
      import("/lib/trace/record-extract/read-adapter.ts"),
      import("/lib/trace/record-extract/pdf-structure.ts"),
      import("/lib/trace/record-extract/ruled-layout.ts"),
      import("/lib/trace/record-extract/pixel-region-index.ts"),
    ]);
    api = { ...b, ...r, ...a, ...s, ...l, ...p };
    // FontFace ownership precedes this product page's PDF.js document/font load.
    bridge = api.createTwoPassPixelBridge(document);
    budget = api.createPixelRegionBudget();
  }
  const pdfjs = await import(assets + "pdf.mjs");
  need(pdfjs.version === "6.3.289", "PINNED_PDFJS");
  pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
  const response = await fetch("/tests/fixtures/record-extract/pdf/" + spec.filename);
  need(response.ok, "PUBLIC_PDF_REQUIRED");
  const bytes = await response.arrayBuffer();
  need((await digest(bytes)) === expected, "PUBLIC_PDF_SHA");
  const proto = CanvasRenderingContext2D.prototype,
    originals = new Map(),
    active = new Map();
  const nativeTransform = proto.getTransform,
    canvases = [],
    contexts = [],
    events = [[], []],
    gates = [];
  const textKeys = [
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
  let descriptors,
    omit = new Set(),
    skipped = [];
  const matrix = (ctx) => {
    const m = Reflect.apply(nativeTransform, ctx, []);
    return [m.a, m.b, m.c, m.d, m.e, m.f];
  };
  const capture = (ctx, method, args) => ({
    method,
    args: [...args],
    ctm: matrix(ctx),
    state: Object.fromEntries(textKeys.filter((k) => k in ctx).map((k) => [k, ctx[k]])),
  });
  const origin = (call) => [
    call.ctm[0] * call.args[1] + call.ctm[2] * call.args[2] + call.ctm[4],
    call.ctm[1] * call.args[1] + call.ctm[3] * call.args[2] + call.ctm[5],
  ];
  const canonical = (call) => {
    const matches = descriptors.filter(
      (d) =>
        call.method === "fillText" &&
        call.args[0] === d.fontChar &&
        same(origin(call), d.deviceOrigin),
    );
    need(matches.length === 1, "SOURCE_NATIVE_NOT_UNIQUE");
    const d = matches[0],
      name = d.loadedName;
    const font =
      typeof call.state.font === "string"
        ? /^40px\s+(?:"([^"\n]+)"|'([^'\n]+)'|([^\s,'"]+))\s*,\s*monospace$/.exec(call.state.font)
        : null;
    need(font && (font[1] ?? font[2] ?? font[3]) === name, "DOCUMENT_OWN_FONT_BINDING");
    need(
      call.args.length === 3 &&
        call.state.globalAlpha === 1 &&
        call.state.fillStyle === d.fillStyle,
      "SOURCE_NATIVE_STYLE",
    );
    need(
      call.state.globalCompositeOperation === "source-over" &&
        call.state.filter === "none" &&
        call.state.shadowBlur === 0 &&
        call.state.shadowOffsetX === 0 &&
        call.state.shadowOffsetY === 0,
      "FIXED_NATIVE_STATE",
    );
    need(
      document.documentElement.dir === "ltr" &&
        ["inherit", "ltr"].includes(call.state.direction) &&
        ["start", "left"].includes(call.state.textAlign),
      "FIXED_LTR_ALIGNMENT",
    );
    // Each raw state is retained in the report. The original-only branch proves
    // start/left full-RGBA equality for these fixed LTR source calls below.
    return {
      ...call,
      state: {
        ...call.state,
        font: "40px @OWN_SOURCE_FONT@, monospace",
        textAlign: "left",
      },
      slot: d.slot,
    };
  };
  const select = (calls, d) => {
    const found = calls
      .map((call, index) => ({ call, index }))
      .filter(
        ({ call }) =>
          call.method === "fillText" &&
          call.args[0] === d.fontChar &&
          same(origin(call), d.deviceOrigin),
      );
    need(found.length === 1, "SOURCE_NATIVE_NOT_UNIQUE");
    canonical(found[0].call);
    return found[0].index;
  };
  const report = { product, source: [], cleanup: {} };
  try {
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
    need(pdf.numPages === 1, "ONE_PUBLIC_PAGE");
    const page = await pdf.getPage(1),
      viewport = page.getViewport({ scale: 1 });
    need(viewport.width === 750 && viewport.height === 1050, "FIXED_GRID");
    const raw = await page.getOperatorList();
    const refs = [
      ...new Set(
        raw.fnArray.flatMap((op, i) => (op === pdfjs.OPS.setFont ? [raw.argsArray[i][0]] : [])),
      ),
    ];
    await Promise.all(refs.map((id) => new Promise((resolve) => page.commonObjs.get(id, resolve))));
    let state = {
      ctm: [1, 0, 0, 1, 0, 0],
      tm: null,
      size: 0,
      mode: 0,
      hscale: 100,
      tc: 0,
      tw: 0,
      rise: 0,
      fontRef: null,
      fillStyle: null,
    };
    const stack = [];
    descriptors = [];
    for (let order = 0; order < raw.fnArray.length; order++) {
      const op = raw.fnArray[order],
        args = raw.argsArray[order];
      if (op === pdfjs.OPS.save) stack.push({ ...state });
      else if (op === pdfjs.OPS.restore) {
        need(stack.length > 0, "SOURCE_STACK");
        state = stack.pop();
      } else if (op === pdfjs.OPS.transform) {
        need(same(args, [1, 0, 0, 1, 0, 0]), "FIXED_SOURCE_CTM");
      } else if (op === pdfjs.OPS.setTextMatrix) state = { ...state, tm: [...args[0]] };
      else if (op === pdfjs.OPS.setFont) state = { ...state, fontRef: args[0], size: args[1] };
      else if (op === pdfjs.OPS.setTextRenderingMode) state = { ...state, mode: args[0] };
      else if (op === pdfjs.OPS.setHScale) state = { ...state, hscale: args[0] };
      else if (op === pdfjs.OPS.setCharSpacing) state = { ...state, tc: args[0] };
      else if (op === pdfjs.OPS.setWordSpacing) state = { ...state, tw: args[0] };
      else if (op === pdfjs.OPS.setTextRise) state = { ...state, rise: args[0] };
      else if (op === pdfjs.OPS.setFillRGBColor) {
        need(typeof args[0] === "string", "SOURCE_RGB_FORM");
        state = { ...state, fillStyle: args[0] };
      } else if ([pdfjs.OPS.clip, pdfjs.OPS.eoClip].includes(op)) throw Error("NO_SOURCE_CLIP");
      else if (op === pdfjs.OPS.showText) {
        const slot = descriptors.length,
          declaration = spec.glyphs[slot];
        need(declaration, "EXACT_TWO_GLYPHS");
        need(Array.isArray(args[0]) && args[0].length === 1, "ONE_SOURCE_GLYPH_PER_OPERATOR");
        const glyph = args[0][0];
        need(
          glyph.unicode === "H" && glyph.width === 500 && typeof glyph.fontChar === "string",
          "FIXED_H_SOURCE",
        );
        need(
          state.size === 40 &&
            state.mode === 0 &&
            state.hscale === 100 &&
            state.tc === 0 &&
            state.tw === 0 &&
            state.rise === 0,
          "FIXED_TEXT_STATE",
        );
        need(same(state.tm, [1, 0, 0, 1, declaration.x, 900]), "FIXED_SOURCE_ORIGIN");
        need(state.fillStyle === "#121212", "FIXED_SOURCE_GLYPH_COLOR");
        const font = page.commonObjs.get(state.fontRef);
        need(typeof font.loadedName === "string" && font.loadedName.length > 0, "OWN_SOURCE_FONT");
        descriptors.push({
          slot,
          order,
          ordinal: 0,
          fontRef: state.fontRef,
          loadedName: font.loadedName,
          fontChar: glyph.fontChar,
          unicode: glyph.unicode,
          deviceOrigin: [declaration.x, 150],
          fillStyle: state.fillStyle,
          mode: state.mode,
          matrix: [...state.tm],
        });
      }
    }
    need(descriptors.length === 2 && stack.length === 0, "EXACT_SOURCE_SHAPE");
    report.source = descriptors;
    for (const method of ["fillText", "strokeText"]) {
      const descriptor = Object.getOwnPropertyDescriptor(proto, method);
      originals.set(method, descriptor);
      Object.defineProperty(proto, method, {
        ...descriptor,
        value: function (...args) {
          const rows = active.get(this);
          if (rows) {
            const call = capture(this, method, args),
              index = rows.length;
            rows.push(call);
            if (omit.has(index)) {
              skipped.push({ index, call });
              return;
            }
          }
          return Reflect.apply(descriptor.value, this, args);
        },
      });
    }
    if (!product) {
      const canvas = document.createElement("canvas");
      canvases.push(canvas);
      const raster = async (ids) => {
        canvas.width = 750;
        canvas.height = 1050;
        const ctx = canvas.getContext("2d", { willReadFrequently: true }),
          calls = [];
        active.set(ctx, calls);
        omit = new Set(ids);
        skipped = [];
        try {
          await page.render({
            canvas,
            canvasContext: ctx,
            viewport,
            background: "rgb(255,255,255)",
          }).promise;
        } finally {
          active.delete(ctx);
        }
        return {
          rgba: new Uint8Array(ctx.getImageData(0, 0, 750, 1050).data),
          calls,
          skipped: [...skipped],
        };
      };
      const baseline = await raster([]);
      need(
        baseline.calls.length === 2 && baseline.calls.every((c) => c.method === "fillText"),
        "EXACT_TWO_NATIVE_FILLS",
      );
      const indices = descriptors.map((d) => select(baseline.calls, d));
      need(new Set(indices).size === 2, "UNIQUE_NATIVE_ADDRESSES");
      const proof = (value, slot) => {
        need(
          same(value.calls, baseline.calls) &&
            value.skipped.length === 1 &&
            value.skipped[0].index === indices[slot] &&
            same(value.skipped[0].call, baseline.calls[indices[slot]]),
          "EXACT_OMISSION_ADDRESS",
        );
      };
      const difference = (a, b) => {
        need(a.length === 750 * 1050 * 4 && a.length === b.length, "FULL_RGBA");
        let count = 0;
        for (let i = 0; i < a.length; i += 4)
          if (
            a[i] !== b[i] ||
            a[i + 1] !== b[i + 1] ||
            a[i + 2] !== b[i + 2] ||
            a[i + 3] !== b[i + 3]
          )
            count++;
        return count;
      };
      report.omissions = [];
      for (let slot = 0; slot < 2; slot++) {
        const removed = await raster([indices[slot]]);
        proof(removed, slot);
        report.omissions.push(difference(baseline.rgba, removed.rgba));
      }
      const repeated = await raster([]);
      need(
        same(repeated.calls, baseline.calls) && difference(repeated.rgba, baseline.rgba) === 0,
        "REPEATED_ORIGINAL",
      );
      // Two real harness negatives, independent of any bridge events/flags.
      let wrongPosition = false,
        wrongOmission = false,
        wrongFontFamily = false;
      try {
        select(baseline.calls, { ...descriptors[0], deviceOrigin: [spec.glyphs[0].x + 1, 150] });
      } catch (error) {
        wrongPosition = error.message === "SOURCE_NATIVE_NOT_UNIQUE";
      }
      const wrong = await raster([indices[1]]);
      try {
        proof(wrong, 0);
      } catch (error) {
        wrongOmission = error.message === "EXACT_OMISSION_ADDRESS";
      }
      const native = baseline.calls[indices[0]];
      try {
        canonical({
          ...native,
          state: {
            ...native.state,
            font: native.state.font.replace(
              descriptors[0].loadedName,
              descriptors[0].loadedName + "0",
            ),
          },
        });
      } catch (error) {
        wrongFontFamily = error.message === "DOCUMENT_OWN_FONT_BINDING";
      }
      need(wrongPosition && wrongOmission && wrongFontFamily, "HARNESS_NEGATIVES");
      report.negatives = [wrongPosition, wrongOmission, wrongFontFamily];
      const support = (call) => {
        const scratch = document.createElement("canvas");
        scratch.width = 750;
        scratch.height = 1050;
        const ctx = scratch.getContext("2d", { alpha: true, willReadFrequently: true });
        try {
          for (const [key, value] of Object.entries(call.state)) ctx[key] = value;
          ctx.setTransform(...call.ctm);
          Reflect.apply(originals.get("fillText").value, ctx, call.args);
          const rgba = ctx.getImageData(0, 0, 750, 1050).data,
            result = [];
          // Product replay explicitly selects left; baseline PDF.js uses start.
          // Prove their equivalence here using the original native method only.
          need(document.documentElement.dir === "ltr", "SOURCE_LTR_DOCUMENT");
          scratch.width = 750;
          for (const [key, value] of Object.entries(call.state)) ctx[key] = value;
          ctx.textAlign = call.state.textAlign === "start" ? "left" : "start";
          ctx.setTransform(...call.ctm);
          Reflect.apply(originals.get("fillText").value, ctx, call.args);
          need(
            difference(rgba, ctx.getImageData(0, 0, 750, 1050).data) === 0,
            "ORIGINAL_START_LEFT_RGBA_EQUAL",
          );
          for (let pixel = 0; pixel < 750 * 1050; pixel++)
            if (rgba[pixel * 4 + 3] > 0) result.push(pixel);
          return {
            pixels: result,
            alpha: new Map(result.map((pixel) => [pixel, rgba[pixel * 4 + 3]])),
          };
        } finally {
          scratch.width = scratch.height = 0;
        }
      };
      const isolated = indices.map((index) => support(baseline.calls[index]));
      const supports = isolated.map((entry) => entry.pixels),
        front = new Set(supports[0]),
        rear = new Set(supports[1]);
      need(front.size > 0 && rear.size > 0, "NONEMPTY_ISOLATED_ALPHA");
      const targetPixels = [
        Math.floor(spec.target[0] * 750) - 1,
        Math.floor(spec.target[1] * 1050) - 1,
        Math.ceil(spec.target[2] * 750) + 1,
        Math.ceil(spec.target[3] * 1050) + 1,
      ];
      need(
        supports.every((pixels) =>
          pixels.every((pixel) => {
            const x = pixel % 750,
              y = Math.floor(pixel / 750);
            return (
              x < targetPixels[0] ||
              x >= targetPixels[2] ||
              y < targetPixels[1] ||
              y >= targetPixels[3]
            );
          }),
        ),
        "ISOLATED_ALPHA_OUTSIDE_TARGET_WITH_MARGIN",
      );
      const intersection = supports[0].filter((pixel) => rear.has(pixel)).length;
      let expandedIntersection = 0;
      for (const pixel of supports[0]) {
        const x = pixel % 750,
          y = Math.floor(pixel / 750);
        let hit = false;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) if (rear.has((y + dy) * 750 + x + dx)) hit = true;
        if (hit) expandedIntersection++;
      }
      // Fixed PDF rect [20,880,30,70] -> device [20,100,50,170].
      need(
        supports[0].every((pixel) => {
          const x = pixel % 750,
            y = Math.floor(pixel / 750);
          return x >= 22 && x + 1 <= 48 && y >= 102 && y + 1 <= 168;
        }),
        "FRONT_SUPPORT_COVER_2PX_MARGIN",
      );
      const rearOutside = supports[1].filter((pixel) => {
        const x = pixel % 750,
          y = Math.floor(pixel / 750);
        return x < 20 || x + 1 > 50 || y < 100 || y + 1 > 170;
      }).length;
      need(rearOutside > 0, "REAR_SUPPORT_OUTSIDE_COVER");
      if (spec.kind === "apart") need(expandedIntersection === 0, "APART_ONE_PIXEL_EXPANSION");
      else need(intersection > 0, "ACTUAL_PARTIAL_SUPPORT");
      need(
        report.omissions[1] > 0 &&
          (spec.kind === "covered" ? report.omissions[0] === 0 : report.omissions[0] > 0),
        "INDEPENDENT_OMISSION_PREMISE",
      );
      report.support = {
        sizes: supports.map((p) => p.length),
        intersection,
        expandedIntersection,
        rearOutside,
        frontCoverMargin: 2,
      };
      if (spec.kind.startsWith("edge")) {
        const shared = supports[0].filter((pixel) => rear.has(pixel));
        const frontAA = shared.filter((pixel) => isolated[0].alpha.get(pixel) < 255).length;
        need(
          shared.length > 0 &&
            frontAA > 0 &&
            shared.every((pixel) => isolated[1].alpha.get(pixel) < 255),
          "EDGE_SHARED_ALPHA_PREMISE",
        );
        const insideRect = (pixel, rect) => {
          const x = pixel % 750,
            y = Math.floor(pixel / 750);
          return (
            x < rect[0] + rect[2] &&
            x + 1 > rect[0] &&
            y < 1050 - rect[1] &&
            y + 1 > 1050 - rect[1] - rect[3]
          );
        };
        report.edgePremises = { intersection: shared.length, frontAA, rearSharedAllAA: true };
        if (spec.earlierNontext) {
          const aa = supports[0].filter((pixel) => isolated[0].alpha.get(pixel) < 255);
          const hits = aa.filter((pixel) => insideRect(pixel, spec.earlierNontext.rect)).length;
          const moved = [...spec.earlierNontext.rect];
          moved[0] += 20;
          const movedHits = aa.filter((pixel) => insideRect(pixel, moved)).length;
          need(hits > 0 && movedHits === 0, "EARLIER_RECT_FRONT_AA_AND_MOVED_NEGATIVE");
          Object.assign(report.edgePremises, { earlierFrontAA: hits, movedRectHits: movedHits });
        }
        if (spec.laterCover) {
          const contacts = supports.map(
            (pixels) => pixels.filter((pixel) => insideRect(pixel, spec.laterCover)).length,
          );
          need(
            contacts[0] > 0 && contacts[1] === 0 && report.omissions[0] > 0,
            "LATER_COVER_SOURCE_PREMISE",
          );
          report.edgePremises.laterCoverContacts = contacts;
        }
      }
      report.startLeftNativeEqual = true;
      report.baselineSha256 = await digest(baseline.rgba);
      report.calls = baseline.calls.map(canonical);
      report.rawNativeCalls = baseline.calls;
    } else {
      const source = api.snapshotPdfOperators(raw, pdfjs.OPS.constructPath),
        controller = new AbortController();
      const replay = api.createPinnedPageReplay({
        signal: controller.signal,
        page,
        source,
        OPS: pdfjs.OPS,
        viewport,
      });
      globalThis.__SINGLE_FILL_NATIVE__ = (pass, row) => events[pass].push(row);
      globalThis.__SINGLE_FILL_GATE__ = (paintId) => gates.push(paintId);
      let structure,
        passes = 0;
      const frames = [],
        calls = [];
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
          const pass = passes++,
            rows = [];
          calls[pass] = rows;
          active.set(context, rows);
          canvases.push(canvas);
          contexts.push(context);
          const task = replay.render({ canvas, context, operationsFilter });
          return {
            cancel: () => task.cancel(),
            promise: task.promise
              .then(async () => {
                frames[pass] = await digest(
                  new Uint8Array(context.getImageData(0, 0, 750, 1050).data),
                );
              })
              .finally(() => active.delete(context)),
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
      need(passes === 2 && pixels.finalFrameVerified, "PRODUCT_TWO_NATIVE_PASSES");
      report.frames = frames;
      report.calls = calls.map((rows) => rows.map(canonical));
      report.rawNativeCalls = calls;
      need(same(report.calls[0], report.calls[1]), "PRODUCT_NATIVE_CALLS_EQUAL");
      const before = JSON.stringify(pixels.assessments);
      report.rows = descriptors.map((d) => {
        const glyphs = output.glyphs.filter(
          (g) => g.operatorOrder === d.order && g.glyphOrdinal === 0,
        );
        need(
          glyphs.length === 1 &&
            glyphs[0].fontRef === d.fontRef &&
            glyphs[0].fontChar === d.fontChar &&
            glyphs[0].unicode === "H" &&
            glyphs[0].paints.length === 1,
          "PRODUCT_SOURCE_GLYPH_JOIN",
        );
        const glyph = glyphs[0],
          paint = glyph.paints[0];
        need(paint.kind === "fill", "PRODUCT_MODE0_FILL");
        const rows = pixels.assessments.filter(
          (a) =>
            a.source.operatorOrder === d.order &&
            a.source.glyphOrdinal === 0 &&
            a.source.callOrdinal === paint.callOrdinal &&
            a.source.kind === "text-fill",
        );
        need(rows.length === 1, "PRODUCT_ASSESSMENT_JOIN");
        const row = rows[0];
        for (let pass = 0; pass < 2; pass++) {
          const match = events[pass].filter(
            (e) =>
              e.source.paintId === row.paintId &&
              e.source.operatorOrder === d.order &&
              e.source.glyphOrdinal === 0 &&
              e.source.callOrdinal === paint.callOrdinal &&
              e.source.kind === "text-fill",
          );
          need(
            match.length === 1 &&
              match[0].glyph.fontRef === d.fontRef &&
              match[0].glyph.fontChar === d.fontChar &&
              match[0].glyph.unicode === "H",
            "PRODUCT_NATIVE_EVENT_JOIN",
          );
          const index = select(calls[pass], d);
          need(
            match[0].method === calls[pass][index].method &&
              same(match[0].args, calls[pass][index].args),
            "PRODUCT_EVENT_CROSSCHECK_ONLY",
          );
        }
        return {
          slot: d.slot,
          paintId: row.paintId,
          source: { ...row.source },
          verified: row.verified,
          disturbedAt: row.disturbedAt,
          clipLoss: row.clipLoss,
          occludedSameColor: row.occludedSameColor,
          boundaryContact: row.boundaryContact,
          composedText: pixels.composedText(row.paintId),
          glyphGroupContribution: pixels.glyphGroupContribution(row.paintId),
        };
      });
      const cells = api.closedCells(1, structure.rules, output.layoutItems),
        target = cells?.filter((c) => same([c.x0, c.y0, c.x1, c.y1], spec.target));
      need(target?.length === 1 && target[0].items.length === 0, "ORIGINAL_EMPTY_TARGET");
      const tile = [
        target[0].x0,
        target[0].y0,
        target[0].x1 - target[0].x0,
        target[0].y1 - target[0].y0,
      ];
      need(
        structure.textPaints.every(
          (p) =>
            !(
              p.bbox[0] < tile[0] + tile[2] &&
              p.bbox[0] + p.bbox[2] > tile[0] &&
              p.bbox[1] < tile[1] + tile[3] &&
              p.bbox[1] + p.bbox[3] > tile[1]
            ),
        ),
        "SOURCE_BBOX_OUTSIDE_TARGET",
      );
      const marker = pixels
        .geometry()
        .filter(
          (g) =>
            g.segments.length === 1 &&
            same(
              [g.segments[0].x0, g.segments[0].y0, g.segments[0].x1, g.segments[0].y1],
              [spec.target[0], spec.target[1], spec.target[2], spec.target[3]],
            ),
        );
      need(marker.length === 1, "ORIGINAL_MARKER");
      need(
        !pixels.glyphGroupContribution(999999) &&
          !pixels.glyphGroupContribution(marker[0].paintId) &&
          !pixels.composedText(999999) &&
          !pixels.composedText(marker[0].paintId),
        "NO_UNKNOWN_OR_NONTEXT_GLYPH_FLAGS",
      );
      pixels.assertCurrentSourceFonts();
      inspection = pixels.inspectMarker(marker[0].paintId, [tile]);
      pixels.assertCurrentSourceFonts();
      report.inspection = {
        status: inspection.status,
        reason: inspection.status === "verified" ? null : inspection.reason,
        stage: gates.includes(marker[0].paintId) ? "glyph-guard-reached" : "before-glyph-guard",
      };
      report.assessmentsUnchanged = before === JSON.stringify(pixels.assessments);
    }
  } finally {
    delete globalThis.__SINGLE_FILL_NATIVE__;
    delete globalThis.__SINGLE_FILL_GATE__;
    try {
      if (bridge) {
        bridge.dispose();
        report.cleanup.retainedBytes = api.getPixelRegionStats(budget).retainedBytes;
        api.disposePixelRegionBudget(budget);
      }
      report.cleanup.released = canvases.every((c) =>
        product ? c.width === 0 && c.height === 0 : true,
      );
      if (inspection) {
        try {
          void inspection.status;
          report.cleanup.inspectionRevoked = false;
        } catch {
          report.cleanup.inspectionRevoked = true;
        }
      }
      report.cleanup.contextsRestored = contexts.every((ctx) =>
        ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
          (key) => !Object.hasOwn(ctx, key),
        ),
      );
    } finally {
      for (const [method, descriptor] of originals)
        Object.defineProperty(proto, method, descriptor);
      for (const canvas of canvases) canvas.width = canvas.height = 0;
      await loading?.destroy();
    }
  }
  return report;
}

async function run(spec, product) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage(),
      denied = [],
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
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
          body: '<!doctype html><html dir="ltr"><title>Public single fill preflight</title></html>',
        });
      const pdfs = cases.map((kind) => pdfPrefix + singleFillFixture(kind).filename);
      if (
        url.pathname.startsWith(assets) ||
        pdfs.includes(url.pathname) ||
        (product && (url.pathname.startsWith("/lib/trace/") || url.pathname.startsWith(zodPrefix)))
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const report = await page.evaluate(characterize, {
      spec,
      expected: sourceHashes[spec.kind],
      product,
    });
    assert.deepEqual(denied, []);
    assert.deepEqual(errors, []);
    return report;
  } finally {
    await context.close();
  }
}

test(
  "single mode0 fills: independent original omissions before current-product characterization",
  { timeout: 300000 },
  async (t) => {
    for (const kind of cases) {
      const spec = singleFillFixture(kind),
        independent = await run(spec, false);
      assert.deepEqual(independent.negatives, [true, true, true]);
      assert.equal(independent.startLeftNativeEqual, true);
      // Fresh product page imports TRACE only after every independent prerequisite.
      const product = await run(spec, true);
      assert.deepEqual(
        product.frames,
        [independent.baselineSha256, independent.baselineSha256],
        "FULL_ORIGINAL_RGBA_PARITY",
      );
      assert.deepEqual(
        product.calls,
        [independent.calls, independent.calls],
        "DOCUMENT_OWN_FONT_BOUND_NATIVE_PARITY",
      );
      assert.equal(product.assessmentsUnchanged, true);
      assert.deepEqual(product.cleanup, {
        retainedBytes: 0,
        released: true,
        inspectionRevoked: true,
        contextsRestored: true,
      });
      const [front, rear] = product.rows;
      const gap =
        kind === "partial" &&
        independent.omissions.every((n) => n > 0) &&
        front.disturbedAt === rear.paintId &&
        !front.composedText;
      if (SINGLE_FILL_CASES.includes(kind)) {
        assert.deepEqual(
          { rows: product.rows, inspection: product.inspection },
          originalCharacterization(kind),
          "ORIGINAL_THREE_CURRENT_PRODUCT_STATE_FROZEN",
        );
        assert.equal(gap, kind === "partial", "ORIGINAL_PARTIAL_FRONT_GAP");
      }
      t.diagnostic(
        "PUBLIC_SINGLE_FILL_PREFLIGHT=" +
          JSON.stringify({
            kind,
            source: independent.source,
            omissions: independent.omissions,
            support: independent.support,
            edgePremises: independent.edgePremises ?? null,
            negativeHarnessChecks: independent.negatives,
            baselineSha256: independent.baselineSha256,
            independentNativeCalls: independent.rawNativeCalls,
            productNativeCalls: product.rawNativeCalls,
            rows: product.rows,
            inspection: product.inspection,
            partialFrontDisturbanceGap: gap,
            cleanup: product.cleanup,
          }),
      );
    }
  },
);
