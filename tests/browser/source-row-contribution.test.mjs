// Public page3 characterization only. A glyph contribution is not parser acceptance.
// Run by the coordinator outside the browser sandbox; no product file is changed.
import { viteZodPrefix } from "./vite-zod-path.mjs";
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { createMarkerByteCandidate } from "../../scripts/p8-marker-byte-candidate.mjs";
import { sourceCapacityFixture } from "../fixtures/record-extract/source-capacity-corpus.mjs";
import { addSourceRowPlanProbe } from "../fixtures/record-extract/source-row-plan-probe.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const assets = "/trace-pdfjs/6.3.289/";
const pdfPath = "/tests/fixtures/record-extract/pdf/synthetic-source-capacity.pdf";
const pdfSHA = "7da9b278dbb5dc9d1c86d2fa89c01244ace0ebda30c1a2d90660e18fe11ec528";
const pins = {
  "lib/trace/record-extract/two-pass-pixel-bridge.ts":
    "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
  "lib/trace/record-extract/glyph-ink-observer.ts":
    "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64",
  "lib/trace/record-extract/observed-read.ts":
    "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa",
  "scripts/p8-marker-byte-candidate.mjs":
    "5fc1cba491e22276eaa68510ad30ab7c21a22d2021c153a616e9cc5783d45b12",
  "tests/fixtures/record-extract/source-capacity-corpus.mjs":
    "6eb31330bfd303cf5e4844fe14d20449699bcf5b164dd838222bf3e6c5265135",
  "public/trace-pdfjs/6.3.289/pdf.mjs":
    "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e",
};
const hash = (value) => createHash("sha256").update(value).digest("hex");
const capturePNG = process.env.TRACE_SOURCE_ROW_CAPTURE_PNG === "1";
assert.ok([undefined, "1"].includes(process.env.TRACE_SOURCE_ROW_CAPTURE_PNG));
let server, browser, cache, origin, zodPrefix, candidate;
const applied = new Set();
let planProbeApplied = false;

const runtimePinFile = "tests/fixtures/record-extract/source-row-runtime-pins.json";
const runtimePinSha = "ff12165ebc6eb8c74c9c2b05acb196763b0fe2b2992e4ed3bd921ae84b85d785";
let runtimePins;
const servedProductModules = new Set();
async function verifyRuntimePins() {
  const bytes = await readFile(resolve(root, runtimePinFile));
  assert.equal(hash(bytes), runtimePinSha, "FROZEN_RUNTIME_MANIFEST");
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.productModules.length, 28);
  assert.equal(Object.keys(manifest.files).length, 327);
  // The immutable 2026-11-04 manifest includes 93 duplicate PDF.js copies
  // ("LICENSE 2", "name 2.wasm", ...). Clean installs ship the originals.
  // Every original is mandatory. Verify any present copy too, but never serve it.
  const required = new Set();
  for (const [file, sha] of Object.entries(manifest.files)) {
    assert.ok(
      !file.split("/").includes("..") &&
        (file.startsWith("lib/trace/") ||
          file.startsWith("public/trace-pdfjs/6.3.289/") ||
          file === "package.json" ||
          file === "pnpm-lock.yaml"),
      "PUBLIC_RUNTIME_PATH_ONLY",
    );
    const original = file.startsWith("public" + assets) ? file.replace(/ 2(?=\.|$)/, "") : file;
    if (original !== file) {
      assert.equal(manifest.files[original], sha, "FROZEN_COPY_MISMATCH: " + file);
      try {
        assert.equal(hash(await readFile(resolve(root, file))), sha, "FROZEN_COPY: " + file);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    } else {
      assert.equal(hash(await readFile(resolve(root, file))), sha, "FROZEN_RUNTIME_FILE: " + file);
      required.add(file);
    }
  }
  assert.equal(required.size, 234);
  runtimePins = { ...manifest, required };
}

before(async () => {
  await verifyRuntimePins();
  for (const [path, sha] of Object.entries(pins))
    assert.equal(hash(await readFile(resolve(root, path))), sha, "FROZEN_MODULE: " + path);
  assert.equal(hash(await readFile(resolve(root, pdfPath.slice(1)))), pdfSHA, "FROZEN_PUBLIC_PDF");
  const diagnostic = JSON.parse(
    await readFile(resolve(root, "docs/P8_SOURCE_ROW_REJECTION_20261104.json"), "utf8"),
  );
  assert.equal(diagnostic.sourceFixtureSha256, pdfSHA, "DIAGNOSTIC_SOURCE_CORRESPONDENCE");
  const declaration = sourceCapacityFixture().pages[2];
  assert.equal(declaration.page, 3);
  assert.equal(declaration.hasImages, false);
  assert.equal(
    declaration.items.filter((i) => i.y >= 0.115 && i.y < 0.84).length,
    28,
    "DECLARED_PAGE3_NARRATIVE_LINES",
  );
  candidate = await createMarkerByteCandidate({ root, enabled: true });
  zodPrefix = await viteZodPrefix(root);
  cache = await mkdtemp(resolve(tmpdir(), "public-source-row-"));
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
        ...candidate,
        async transform(code, id) {
          const changed = await candidate.transform.call(this, code, id);
          if (changed) applied.add(id);
          if (id === resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts")) {
            assert.ok(changed, "PLAN_PROBE_FOLLOWS_AUTHENTICATED_B8");
            const observed = addSourceRowPlanProbe(
              changed.code,
              "lib/trace/record-extract/two-pass-pixel-bridge.ts",
            );
            let restored = observed.code;
            for (const insertion of [...observed.insertions].reverse()) {
              assert.equal(restored.split(insertion).length, 2);
              restored = restored.replace(insertion, "");
            }
            assert.equal(restored, changed.code, "PLAN_PROBE_EXACT_B8_RECOVERY");
            planProbeApplied = true;
            return { code: observed.code, map: null };
          }
          return changed;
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
  await verifyRuntimePins();
});

// This function is serialized into two DIFFERENT browser contexts. The original
// branch imports PDF.js only. Its native calls/frames stay inside that context.
async function prepare({ product, assets, pdfPath, pdfSHA, capturePNG }) {
  const W = 750,
    H = 1050,
    PAGE = 3;
  const need = (value, label) => {
    if (!value) throw Error("SOURCE_ROW_PREMISE: " + label);
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const digest = async (bytes) =>
    [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
  const hashObject = (v) => digest(new TextEncoder().encode(JSON.stringify(v)));
  const base64 = (bytes) => {
    let text = "";
    for (let start = 0; start < bytes.length; start += 16384)
      text += String.fromCharCode(...bytes.subarray(start, start + 16384));
    return btoa(text);
  };
  const equalRGBA = (a, b) =>
    a.length === W * H * 4 && a.length === b.length && a.every((value, i) => value === b[i]);
  const proto = CanvasRenderingContext2D.prototype;
  // Nontext calls, including opaque Path2D arguments, stay entirely unwrapped.
  const methods = ["fillText", "strokeText"];
  const originals = new Map(
    methods.map((name) => [name, Object.getOwnPropertyDescriptor(proto, name)]),
  );
  const nativeTransform = proto.getTransform;
  const nativeDash = proto.getLineDash;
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
    "strokeStyle",
    "globalAlpha",
    "globalCompositeOperation",
    "filter",
    "shadowBlur",
    "shadowOffsetX",
    "shadowOffsetY",
    "shadowColor",
    "lineWidth",
    "lineCap",
    "lineJoin",
    "miterLimit",
    "lineDashOffset",
  ];
  const active = new Map(),
    canvases = [],
    contexts = [];
  const report = { product, page: PAGE, error: null, cleanup: {}, correspondenceUnknown: true };
  let api,
    bridge,
    budget,
    loading,
    pdf,
    pdfPage,
    viewport,
    raw,
    pixels,
    sourceCatalog,
    fonts,
    baseline,
    plainFrame,
    settled = false,
    failed = false,
    cleanupPromise;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  const tasks = new Set();
  const matrix = (ctx) => {
    const m = Reflect.apply(nativeTransform, ctx, []);
    return [m.a, m.b, m.c, m.d, m.e, m.f];
  };
  const canonicalFont = (value) => {
    // Fixed public fixture scope: normal pixel-size shorthand, one actual
    // family token and its declared generic fallback. Escapes/system shorthand
    // and ambiguous family bindings fail closed rather than being rewritten.
    const parsed =
      /^((?:normal ){0,2}[0-9]+(?:\.[0-9]+)?px) ("[A-Za-z_][A-Za-z0-9_-]*"|[A-Za-z_][A-Za-z0-9_-]*), (sans-serif|serif|monospace)$/u.exec(
        value,
      );
    need(
      parsed && Number.parseFloat(parsed[1].replace(/^(?:normal )+/u, "")) > 0,
      "FIXED_PUBLIC_FONT_SHORTHAND",
    );
    const family = parsed[2][0] === '"' ? parsed[2].slice(1, -1) : parsed[2];
    const matches = fonts.flatMap((font, index) => (font.loadedName === family ? [index] : []));
    need(
      matches.length === 1 && parsed[3] === fonts[matches[0]].fallbackName,
      "EXACT_NATIVE_FONT_FAMILY_TOKEN",
    );
    return { index: matches[0], value: `${parsed[1]} "@font:${matches[0]}", ${parsed[3]}` };
  };
  const canonicalState = (ctx) => {
    const state = {};
    for (const name of keys)
      if (name in ctx) {
        const value = ctx[name];
        need(["string", "number"].includes(typeof value), "SCALAR_NATIVE_STATE");
        state[name] = name === "font" ? canonicalFont(value).value : value;
      }
    state.lineDash = Reflect.apply(nativeDash, ctx, []);
    return state;
  };
  const trace = () => ({
    order: -1,
    ordinal: 0,
    calls: [],
    operations: [],
    omit: new Set(),
    skipped: [],
    alignmentControl: false,
    nativeAlignmentVerifiedCalls: 0,
  });
  const advance = (state, order) => {
    state.order = order;
    state.ordinal = 0;
  };
  const address = (order, ordinal, method) => `${order}/${ordinal}/${method}`;
  const callSource = (row, glyph) => ({
    operatorOrder: row.source.operatorOrder,
    glyphOrdinal: row.source.glyphOrdinal,
    callOrdinal: row.source.callOrdinal,
    kind: row.source.kind,
    fontIndex: fonts.findIndex((font) => font.ref === glyph.fontRef),
  });
  const glyphKey = (order, ordinal) => `${order}/${ordinal}`;
  const stateSample = (calls) =>
    Promise.all(
      calls.slice(0, 4).map(async (call) => ({
        operatorOrder: call.order,
        callOrdinal: call.ordinal,
        method: call.method,
        direction: call.state.direction,
        textAlign: call.state.textAlign,
        textBaseline: call.state.textBaseline,
        ctmHash: await hashObject(call.ctm),
        argsHash: await hashObject(call.args),
        fontHash: await hashObject(call.state.font),
        stateHash: await hashObject(call.state),
      })),
    );
  const restore = () =>
    (cleanupPromise ??= (async () => {
      const errors = [];
      const attempt = (fn) => {
        try {
          fn();
        } catch (error) {
          errors.push(String(error));
        }
      };
      clearTimeout(timer);
      for (const task of tasks) attempt(() => task.cancel());
      attempt(() => bridge?.dispose());
      if (budget) {
        attempt(() => {
          report.cleanup.retainedBytes = api.getPixelRegionStats(budget).retainedBytes;
        });
        attempt(() => api.disposePixelRegionBudget(budget));
      }
      if (pixels) {
        try {
          void pixels.finalFrameVerified;
          report.cleanup.pixelsRevoked = false;
        } catch {
          report.cleanup.pixelsRevoked = true;
        }
      }
      report.cleanup.contextCount = contexts.length;
      report.cleanup.contextsRestored =
        contexts.length > 0 &&
        contexts.every((ctx) =>
          ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
            (name) => !Object.hasOwn(ctx, name),
          ),
        );
      report.cleanup.bridgeCanvasesReleased =
        !product || canvases.every((c) => c.width === 0 && c.height === 0);
      for (const [name, descriptor] of originals)
        attempt(() => Object.defineProperty(proto, name, descriptor));
      report.cleanup.prototypeRestored = [...originals].every(([name, descriptor]) => {
        const current = Object.getOwnPropertyDescriptor(proto, name);
        return (
          current.value === descriptor.value &&
          current.configurable === descriptor.configurable &&
          current.enumerable === descriptor.enumerable &&
          current.writable === descriptor.writable
        );
      });
      for (const canvas of canvases) canvas.width = canvas.height = 0;
      report.cleanup.loadingDestroyed = false;
      try {
        if (loading) {
          await loading.destroy();
          report.cleanup.loadingDestroyed = true;
        }
      } catch (error) {
        errors.push(String(error));
      }
      report.cleanup.errors = errors;
      delete globalThis.__SOURCE_ROW_PLAN__;
      delete globalThis.__P8_SOURCE_ROW_SESSION__;
      return report.cleanup;
    })());
  try {
    if (product) {
      report.planObservation = { events: [], eventCount: 0, hookFault: false, complete: false };
      globalThis.__SOURCE_ROW_PLAN__ = (...values) => {
        const observed = report.planObservation;
        try {
          observed.eventCount++;
          if (observed.eventCount > 64 || !values.every(Number.isSafeInteger)) {
            observed.hookFault = true;
            observed.complete = false;
            return;
          }
          observed.events.push(values);
        } catch {
          observed.hookFault = true;
          observed.complete = false;
        }
      };
      const modules = await Promise.all([
        import("/lib/trace/record-extract/two-pass-pixel-bridge.ts"),
        import("/lib/trace/record-extract/pinned-page-replay.ts"),
        import("/lib/trace/record-extract/read-adapter.ts"),
        import("/lib/trace/record-extract/pdf-structure.ts"),
        import("/lib/trace/record-extract/pixel-region-index.ts"),
      ]);
      api = Object.assign({}, ...modules);
      // FontFace capture MUST precede this context's PDF.js/font loading.
      bridge = api.createTwoPassPixelBridge(document);
      budget = api.createPixelRegionBudget();
    }
    const pdfjs = await import(assets + "pdf.mjs");
    need(pdfjs.version === "6.3.289", "PINNED_PDFJS");
    pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
    const response = await fetch(pdfPath);
    need(response.ok, "PUBLIC_PDF_FETCH");
    const bytes = await response.arrayBuffer();
    need((await digest(bytes)) === pdfSHA, "PUBLIC_PDF_PIN");
    loading = pdfjs.getDocument({
      data: bytes,
      fontExtraProperties: true,
      isEvalSupported: false,
      verbosity: 0,
      cMapUrl: assets + "cmaps/",
      cMapPacked: true,
      standardFontDataUrl: assets + "standard_fonts/",
      wasmUrl: assets + "wasm/",
      iccUrl: assets + "iccs/",
    });
    pdf = await loading.promise;
    need(pdf.numPages === 10, "FROZEN_TEN_PAGES_UNMODIFIED");
    pdfPage = await pdf.getPage(PAGE);
    viewport = pdfPage.getViewport({ scale: 1 });
    need(
      pdfPage.pageNumber === PAGE && viewport.width === W && viewport.height === H,
      "PAGE3_GRID",
    );
    raw = await pdfPage.getOperatorList();
    const refs = [
      ...new Set(
        raw.fnArray.flatMap((op, index) =>
          op === pdfjs.OPS.setFont ? [raw.argsArray[index][0]] : [],
        ),
      ),
    ];
    await Promise.all(
      refs.map((id) => new Promise((resolve) => pdfPage.commonObjs.get(id, resolve))),
    );
    fonts = await Promise.all(
      refs.map(async (ref) => {
        const font = pdfPage.commonObjs.get(ref),
          data = font.data;
        need(data instanceof Uint8Array && data.byteLength > 0, "PUBLIC_NATIVE_FONT_BYTES");
        return {
          ref,
          loadedName: font.loadedName,
          fallbackName: font.fallbackName,
          bytes: data.byteLength,
          byteHash: await digest(data),
          matrix: Array.from(font.fontMatrix),
          vertical: font.vertical,
          type3: font.isType3Font,
        };
      }),
    );
    need(
      fonts.length > 0 && fonts.every((font) => typeof font.loadedName === "string"),
      "NATIVE_FONTS_READY",
    );
    report.invalidFonts = refs.filter(
      (ref) => pdfPage.commonObjs.get(ref).isInvalidPDFjsFont === true,
    ).length;
    need(report.invalidFonts === 0, "NO_JOINED_INVALID_FONT_NATIVE_CALLS");
    report.fontBindings = fonts.map(
      ({ bytes, byteHash, matrix, vertical, type3, fallbackName }, index) => ({
        index,
        bytes,
        byteHash,
        matrix,
        vertical,
        type3,
        fallbackName,
      }),
    );
    report.fontSourceHash = await hashObject(
      raw.fnArray.flatMap((op, order) =>
        op === pdfjs.OPS.setFont
          ? [[order, refs.indexOf(raw.argsArray[order][0]), raw.argsArray[order][1]]]
          : [],
      ),
    );
    sourceCatalog = new Map();
    let fontRef,
      stack = [];
    for (let order = 0; order < raw.fnArray.length; order++) {
      const op = raw.fnArray[order];
      if (op === pdfjs.OPS.save) stack.push(fontRef);
      if (op === pdfjs.OPS.restore) {
        need(stack.length > 0, "SOURCE_STATE_STACK");
        fontRef = stack.pop();
      }
      if (op === pdfjs.OPS.setFont) fontRef = raw.argsArray[order][0];
      if (op !== pdfjs.OPS.showText) continue;
      const glyphs = raw.argsArray[order][0];
      need(Array.isArray(glyphs) && refs.includes(fontRef), "ORIGINAL_SHOWTEXT_SOURCE");
      let ordinal = 0;
      for (const glyph of glyphs) {
        if (typeof glyph === "number") continue; // TJ spacing is not a glyph ordinal.
        need(
          glyph && typeof glyph.fontChar === "string" && typeof glyph.unicode === "string",
          "SOURCE_GLYPH_SHAPE",
        );
        sourceCatalog.set(glyphKey(order, ordinal++), { fontRef, glyph });
      }
    }
    need(sourceCatalog.size > 0 && sourceCatalog.size < 5000, "BOUNDED_PUBLIC_GLYPHS");
    const sourceHash = async (order, ordinal) => {
      const { fontRef, glyph } = sourceCatalog.get(glyphKey(order, ordinal));
      return hashObject({
        order,
        ordinal,
        fontIndex: refs.indexOf(fontRef),
        fontChar: glyph.fontChar,
        unicode: glyph.unicode,
        width: glyph.width,
        isSpace: glyph.isSpace,
        isInFont: glyph.isInFont,
      });
    };
    if (!product) {
      // Independent reference: no TRACE import, no prototype wrapper and no
      // operationsFilter. Only after completion is observation installed.
      need(
        [...originals].every(
          ([name, descriptor]) =>
            Object.getOwnPropertyDescriptor(proto, name).value === descriptor.value,
        ),
        "UNWRAPPED_NATIVE_REFERENCE",
      );
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      canvases.push(canvas);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      need(ctx !== null, "PURE_REFERENCE_CONTEXT");
      contexts.push(ctx);
      need(ctx.textAlign === "start", "PURE_REFERENCE_DEFAULT_START_ALIGNMENT");
      const task = pdfPage.render({
        canvas,
        canvasContext: ctx,
        viewport,
        background: "rgb(255,255,255)",
      });
      tasks.add(task);
      try {
        await task.promise;
      } finally {
        tasks.delete(task);
      }
      plainFrame = new Uint8Array(ctx.getImageData(0, 0, W, H).data);
      report.originalReferenceUnwrapped = true;
      if (capturePNG) report.png = canvas.toDataURL("image/png").split(",")[1];
    }
    for (const [method, descriptor] of originals) {
      need(typeof descriptor?.value === "function", "ORIGINAL_CANVAS_METHOD");
      Object.defineProperty(proto, method, {
        ...descriptor,
        value: function (...args) {
          const current = active.get(this);
          if (current) {
            if (current.alignmentControl) {
              // Observe only. Context setup selected left before rendering;
              // PDF.js establishes actual direction later at native text entry.
              need(this.direction === "ltr", "ORIGINAL_ALIGNMENT_CONTROL_LTR");
              need(this.textAlign === "left", "ORIGINAL_ALIGNMENT_CONTROL_EXPLICIT_LEFT");
            }
            need(
              args.every((arg) => ["string", "number"].includes(typeof arg)),
              "SCALAR_MAIN_CANVAS_ARGS",
            );
            const text = method === "fillText" || method === "strokeText";
            const ordinal = text ? current.ordinal++ : null;
            const call = {
              order: current.order,
              ordinal,
              method,
              args: [...args],
              ctm: matrix(this),
              state: canonicalState(this),
              fontIndex: canonicalFont(this.font).index,
            };
            need(current.calls.length < 20_000, "BOUNDED_NATIVE_CALLS");
            current.calls.push(call);
            if (text && current.omit.has(address(current.order, ordinal, method))) {
              current.skipped.push(call);
              return undefined;
            }
          }
          if (current?.alignmentControl) current.nativeAlignmentVerifiedCalls++;
          // Same receiver/arguments; native result and thrown value pass through untouched.
          return Reflect.apply(descriptor.value, this, args);
        },
      });
    }
    controller.signal.addEventListener(
      "abort",
      () => {
        for (const task of tasks) task.cancel();
      },
      { once: true },
    );
    const raster = async (omissions = []) => {
      need(!controller.signal.aborted, "CHARACTERIZATION_DEADLINE");
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      canvases.push(canvas);
      const ctx = canvas.getContext("2d", { willReadFrequently: true }),
        current = trace();
      need(ctx !== null, "ORIGINAL_OBSERVATION_CONTEXT");
      contexts.push(ctx);
      need(document.documentElement.dir === "ltr", "ORIGINAL_DOCUMENT_LTR");
      need(ctx.textAlign === "start", "ORIGINAL_ALIGNMENT_CONTROL_INITIAL_START");
      // Initial direction can be inherit; every actual native text call must
      // independently observe ltr. No state changes occur in native forwarding.
      const initialDirection = ctx.direction;
      const alignmentSetup = {
        initialDirection,
        initialTextAlign: ctx.textAlign,
        requestedTextAlign: "left",
      };
      ctx.textAlign = "left";
      need(ctx.textAlign === "left", "ORIGINAL_ALIGNMENT_SETUP_LEFT");
      current.alignmentControl = true;
      current.omit = new Set(omissions);
      need(current.omit.size === omissions.length, "UNIQUE_OMISSION_REQUESTS");
      active.set(ctx, current);
      const task = pdfPage.render({
        canvas,
        canvasContext: ctx,
        viewport,
        recordOperations: true,
        background: "rgb(255,255,255)",
        operationsFilter(order) {
          advance(current, order);
          current.operations.push([order, true]);
          return true;
        },
      });
      tasks.add(task);
      try {
        await task.promise;
      } finally {
        tasks.delete(task);
        active.delete(ctx);
      }
      return {
        rgba: new Uint8Array(ctx.getImageData(0, 0, W, H).data),
        calls: current.calls,
        skipped: current.skipped,
        operations: current.operations,
        alignmentSetup,
        nativeAlignmentVerifiedCalls: current.nativeAlignmentVerifiedCalls,
        initialDirection,
        canvas,
      };
    };
    const lookup = (calls, target) => {
      const source = sourceCatalog.get(glyphKey(target.operatorOrder, target.glyphOrdinal));
      need(source && refs.indexOf(source.fontRef) === target.fontIndex, "NATIVE_SOURCE_FONT_JOIN");
      const method =
        target.kind === "text-fill"
          ? "fillText"
          : target.kind === "text-stroke"
            ? "strokeText"
            : null;
      need(method !== null, "TEXT_ONLY_UNIQUE_OMISSION_ADDRESS");
      const matches = calls.filter(
        (call) =>
          call.order === target.operatorOrder &&
          call.ordinal === target.callOrdinal &&
          call.method === method,
      );
      need(
        matches.length === 1 &&
          matches[0].args.length === 3 &&
          matches[0].args[0] === source.glyph.fontChar &&
          matches[0].fontIndex === target.fontIndex,
        "UNIQUE_NATIVE_GLYPH_CALL",
      );
      return matches[0];
    };
    if (!product) {
      baseline = await raster();
      const repeat = await raster();
      need(equalRGBA(plainFrame, baseline.rgba), "UNWRAPPED_AND_RECORDED_ORIGINAL_FULL_RGBA_EXACT");
      need(equalRGBA(baseline.rgba, repeat.rgba), "ORIGINAL_REPEAT_FULL_RGBA_EXACT");
      need(
        same(baseline.calls, repeat.calls) && !repeat.skipped.length,
        "ORIGINAL_REPEAT_TEXT_HISTORY_EXACT",
      );
      need(same(baseline.operations, repeat.operations), "ORIGINAL_REPEAT_OPERATOR_ORDER_EXACT");
      need(
        baseline.nativeAlignmentVerifiedCalls > 0 &&
          baseline.nativeAlignmentVerifiedCalls === repeat.nativeAlignmentVerifiedCalls &&
          baseline.nativeAlignmentVerifiedCalls === baseline.calls.length,
        "ORIGINAL_NATIVE_LTR_LEFT_CALLS_OBSERVED",
      );
      report.alignmentControl = {
        observationContextOnly: true,
        requiredDirection: "ltr",
        initialTextAlign: "start",
        explicitTextAlign: "left",
        initialDirections: [baseline.initialDirection, repeat.initialDirection],
        nativeForwardingStateChanges: 0,
        originalStartVsObservedLeftFullRGBAExact: true,
        repeatFullRGBAExact: true,
        setupStages: { baseline: baseline.alignmentSetup, repeat: repeat.alignmentSetup },
        nativeVerifiedCalls: {
          baseline: baseline.nativeAlignmentVerifiedCalls,
          repeat: repeat.nativeAlignmentVerifiedCalls,
        },
      };
      report.originalRepeatExact = true;
      report.frame = base64(baseline.rgba);
      report.frameHash = await digest(baseline.rgba);
      report.callHash = await hashObject(baseline.calls);
      report.textStateSample = await stateSample(baseline.calls);
      report.operationHash = await hashObject(baseline.operations);
      report.nativeCalls = baseline.calls.length;
      // Test-owned closure only; no original objects, fonts or source data leave this context.
      globalThis.__P8_SOURCE_ROW_SESSION__ = {
        async match(selected) {
          const joined = [];
          for (const target of selected) {
            const call = lookup(baseline.calls, target);
            need(
              (await hashObject(call)) === target.callHash &&
                (await sourceHash(target.operatorOrder, target.glyphOrdinal)) === target.sourceHash,
              "INDEPENDENT_NATIVE_SOURCE_TUPLE_AND_STATE_EXACT",
            );
            joined.push(target.paintId);
          }
          return joined;
        },
        async repeat() {
          const value = await raster();
          need(
            equalRGBA(value.rgba, baseline.rgba) &&
              same(value.calls, baseline.calls) &&
              same(value.operations, baseline.operations) &&
              value.skipped.length === 0,
            "ORIGINAL_AFTER_NEGATIVES_EXACT",
          );
          return {
            frameHash: await digest(value.rgba),
            textCallHistoryExact: true,
            operatorOrderExact: true,
            skippedCalls: value.skipped.length,
          };
        },
        async pair(front, rear) {
          const targets = [front, rear],
            addresses = [];
          for (const target of targets) {
            const call = lookup(baseline.calls, target);
            need(
              (await hashObject(call)) === target.callHash &&
                (await sourceHash(target.operatorOrder, target.glyphOrdinal)) === target.sourceHash,
              "PAIR_AUTHENTICATED_SOURCE_AND_NATIVE_CALL",
            );
            addresses.push(address(call.order, call.ordinal, call.method));
          }
          need(addresses[0] !== addresses[1], "PAIR_DISTINCT_EXACT_NATIVE_ADDRESSES");
          const masks = [],
            counts = [],
            skippedCounts = [];
          for (const omitted of [[addresses[0]], [addresses[1]], addresses]) {
            const value = await raster(omitted);
            const expectedSkipped = baseline.calls.filter((call) =>
              omitted.includes(address(call.order, call.ordinal, call.method)),
            );
            need(
              same(value.calls, baseline.calls) &&
                same(value.operations, baseline.operations) &&
                expectedSkipped.length === omitted.length &&
                same(value.skipped, expectedSkipped),
              "PAIR_EXACT_SKIPS_AND_COMPLETE_TEXT_OPERATOR_HISTORY",
            );
            const mask = new Uint8Array(W * H);
            let changed = 0;
            for (let pixel = 0; pixel < W * H; pixel++) {
              const offset = pixel * 4;
              if (
                [0, 1, 2, 3].some(
                  (channel) => value.rgba[offset + channel] !== baseline.rgba[offset + channel],
                )
              ) {
                mask[pixel] = 1;
                changed++;
              }
            }
            masks.push(mask);
            counts.push(changed);
            skippedCounts.push(value.skipped.length);
          }
          let union = 0,
            overlap = 0,
            jointOutsideUnion = 0,
            unionOutsideJoint = 0;
          // Original full-frame differences only, never product support. Include
          // joint-only changes too; the finite raster is the explicit list cap.
          const changedMaskPixels = [];
          for (let pixel = 0; pixel < W * H; pixel++) {
            const either = masks[0][pixel] || masks[1][pixel];
            const mask = masks[0][pixel] | (masks[1][pixel] << 1) | (masks[2][pixel] << 2);
            if (mask) {
              need(changedMaskPixels.length < W * H, "CHANGED_MASK_RASTER_BOUND");
              changedMaskPixels.push([pixel, mask]);
            }
            if (either) union++;
            if (masks[0][pixel] && masks[1][pixel]) overlap++;
            if (masks[2][pixel] && !either) jointOutsideUnion++;
            if (either && !masks[2][pixel]) unionOutsideJoint++;
          }
          // These are independent observations, not positive-contribution
          // expectations. Only finite raster-count/set arithmetic is required.
          need(
            [...counts, union, overlap, jointOutsideUnion, unionOutsideJoint].every(
              (count) => Number.isSafeInteger(count) && count >= 0 && count <= W * H,
            ),
            "PAIR_RASTER_COUNT_BOUNDS",
          );
          need(
            union === counts[0] + counts[1] - overlap &&
              overlap <= Math.min(counts[0], counts[1]) &&
              union >= Math.max(counts[0], counts[1]) &&
              unionOutsideJoint <= union &&
              jointOutsideUnion <= counts[2] &&
              counts[2] === union - unionOutsideJoint + jointOutsideUnion,
            "PAIR_DIFFERENCE_SET_ARITHMETIC",
          );
          const repeat = await raster();
          need(
            equalRGBA(repeat.rgba, baseline.rgba) &&
              same(repeat.calls, baseline.calls) &&
              same(repeat.operations, baseline.operations) &&
              repeat.skipped.length === 0,
            "ORIGINAL_AFTER_PAIR_OMISSIONS_EXACT",
          );
          return {
            front: front.paintId,
            rear: rear.paintId,
            changedPixels: { front: counts[0], rear: counts[1], joint: counts[2] },
            union,
            overlap,
            jointOutsideUnion,
            unionOutsideJoint,
            changedMaskObservation: { width: W, height: H, pixels: changedMaskPixels },
            skippedCalls: skippedCounts,
            repeatFrameHash: await digest(repeat.rgba),
            repeatFullRGBAExact: true,
            textCallHistoryExact: true,
            operatorOrderExact: true,
            nontextCallAudit: "not-observed",
            productSupportInsideOutside: "awaiting-changed-pixel-membership",
          };
        },
        async omit(selected) {
          const results = [];
          for (const target of selected) {
            const call = lookup(baseline.calls, target);
            need(
              (await hashObject(call)) === target.callHash &&
                (await sourceHash(target.operatorOrder, target.glyphOrdinal)) === target.sourceHash,
              "OMISSION_AUTHENTICATED_CALL",
            );
            const key = address(call.order, call.ordinal, call.method);
            const value = await raster([key]);
            need(
              same(value.calls, baseline.calls) &&
                value.skipped.length === 1 &&
                same(value.skipped[0], call),
              "OMISSION_ONE_EXACT_TEXT_CALL",
            );
            need(
              same(value.operations, baseline.operations),
              "OMISSION_FULL_LATER_OPERATOR_ORDER_EXACT",
            );
            let changed = 0;
            for (let pixel = 0; pixel < W * H; pixel++) {
              const start = pixel * 4;
              if (
                [0, 1, 2, 3].some(
                  (channel) => value.rgba[start + channel] !== baseline.rgba[start + channel],
                )
              )
                changed++;
            }
            results.push({
              paintId: target.paintId,
              changedPixels: changed,
              textCallHistoryExact: true,
              laterOperatorOrderExact: true,
              nontextCallAudit: "not-observed",
              productSupportInsideOutside: "individual-run-not-queried",
            });
          }
          const repeated = await raster();
          need(
            equalRGBA(repeated.rgba, baseline.rgba) &&
              same(repeated.calls, baseline.calls) &&
              same(repeated.operations, baseline.operations) &&
              repeated.skipped.length === 0,
            "ORIGINAL_AFTER_OMISSIONS_EXACT",
          );
          return results;
        },
        dispose: restore,
      };
    } else {
      const source = api.snapshotPdfOperators(raw, pdfjs.OPS.constructPath);
      const replay = api.createPinnedPageReplay({
        signal: controller.signal,
        page: pdfPage,
        source,
        OPS: pdfjs.OPS,
        viewport,
      });
      const frames = [],
        calls = [],
        operations = [];
      let passes = 0;
      const output = await bridge.observePage({
        signal: controller.signal,
        operators: source,
        OPS: pdfjs.OPS,
        viewport,
        supportedPaints: "fill-and-stroke",
        supportedClips: "rectangular-end-path",
        supportedGeometry: "source-paths",
        regionBudget: budget,
        resolveFont: (ref) => pdfPage.commonObjs.get(ref),
        render({ canvas, context, operationsFilter }) {
          const pass = passes++,
            current = trace();
          need(pass < 2, "EXACTLY_TWO_BRIDGE_PASSES");
          active.set(context, current);
          canvases.push(canvas);
          contexts.push(context);
          const task = replay.render({
            canvas,
            context,
            operationsFilter(order) {
              advance(current, order);
              const allowed = operationsFilter(order);
              current.operations.push([order, allowed]);
              return allowed;
            },
          });
          tasks.add(task);
          return {
            cancel: () => task.cancel(),
            promise: task.promise
              .then(() => {
                frames[pass] = new Uint8Array(context.getImageData(0, 0, W, H).data);
                calls[pass] = current.calls;
                operations[pass] = current.operations;
              })
              .finally(() => {
                tasks.delete(task);
                active.delete(context);
              }),
          };
        },
        getTextPaints: () =>
          api.collectPageStructure(
            source,
            { page: PAGE, width: W, height: H, transform: viewport.transform },
            pdfjs.OPS,
            replay.getRecordedBBoxes(),
            { sourceRules: true },
          ).textPaints ?? [],
      });
      pixels = output.pixels;
      need(
        passes === 2 && pixels.finalFrameVerified && equalRGBA(frames[0], frames[1]),
        "BRIDGE_TWO_FULL_RGBA_EXACT",
      );
      need(same(calls[0], calls[1]), "BRIDGE_NATIVE_CALL_HISTORY_EXACT");
      need(
        same(operations[0], operations[1]) &&
          operations.every((rows) => rows.every((row) => row[1] === true)),
        "BRIDGE_BOTH_FULL_OPERATOR_ORDERS_EXACT",
      );
      const assessments = pixels.assessments;
      const glyphs = new Map();
      for (const glyph of output.glyphs) {
        const key = glyphKey(glyph.operatorOrder, glyph.glyphOrdinal);
        need(!glyphs.has(key), "UNIQUE_PUBLIC_GLYPH_SOURCE");
        glyphs.set(key, glyph);
      }
      const body = [];
      for (const row of assessments) {
        if (row.source.kind !== "text-fill" && row.source.kind !== "text-stroke") continue;
        const glyph = glyphs.get(glyphKey(row.source.operatorOrder, row.source.glyphOrdinal));
        need(glyph, "ASSESSMENT_SOURCE_GLYPH_EXISTS");
        const paint = glyph.paints.filter(
          (p) =>
            p.callOrdinal === row.source.callOrdinal &&
            p.kind === (row.source.kind === "text-fill" ? "fill" : "stroke"),
        );
        need(paint.length === 1, "ASSESSMENT_PAINT_TUPLE_UNIQUE");
        const rawGlyph = sourceCatalog.get(
          glyphKey(row.source.operatorOrder, row.source.glyphOrdinal),
        );
        need(
          rawGlyph &&
            rawGlyph.fontRef === glyph.fontRef &&
            rawGlyph.glyph.fontChar === glyph.fontChar &&
            rawGlyph.glyph.unicode === glyph.unicode,
          "AUTHENTIC_ORIGINAL_GLYPH_JOIN",
        );
        if (
          paint[0].bbox &&
          paint[0].bbox[0] >= 0.04 &&
          paint[0].bbox[0] < 0.96 &&
          paint[0].bbox[1] >= 0.085 &&
          paint[0].bbox[1] < 0.895
        )
          body.push({ row, glyph });
      }
      body.sort(
        (a, b) =>
          a.row.source.operatorOrder - b.row.source.operatorOrder ||
          a.row.source.glyphOrdinal - b.row.source.glyphOrdinal ||
          a.row.source.callOrdinal - b.row.source.callOrdinal,
      );
      const disturbed = body.filter(
        ({ row }) => !row.verified && row.disturbedAt !== null && !pixels.composedText(row.paintId),
      );
      const verified = body.find(({ row }) => row.verified);
      const chosen = [...disturbed.slice(0, 3), ...(verified ? [verified] : [])];
      need(disturbed.length > 0 && chosen.length > 0, "DISTURBED_BODY_ROW_OBSERVED");
      report.selected = [];
      for (const { row, glyph } of chosen) {
        const target = { paintId: row.paintId, ...callSource(row, glyph) };
        const call = lookup(calls[0], target);
        report.selected.push({
          ...target,
          callHash: await hashObject(call),
          sourceHash: await sourceHash(target.operatorOrder, target.glyphOrdinal),
          verified: row.verified,
          disturbedAt: row.disturbedAt,
          clipLoss: row.clipLoss,
          occludedSameColor: row.occludedSameColor,
          boundaryContact: row.boundaryContact,
          composed: pixels.composedText(row.paintId),
          glyphGroupContribution: pixels.glyphGroupContribution(row.paintId),
        });
      }
      const first = disturbed[0]?.row;
      const rear = first ? assessments.filter((row) => row.paintId === first.disturbedAt) : [];
      need(!first || rear.length === 1, "FIRST_DISTURBANCE_ASSESSMENT_UNIQUE");
      let rearTarget;
      if (first) {
        const row = rear[0];
        need(
          row.paintId > first.paintId &&
            (row.source.kind === "text-fill" || row.source.kind === "text-stroke"),
          "FIRST_DISTURBANCE_LATER_TEXT_PREMISE",
        );
        const glyph = glyphs.get(glyphKey(row.source.operatorOrder, row.source.glyphOrdinal));
        const rawGlyph = sourceCatalog.get(
          glyphKey(row.source.operatorOrder, row.source.glyphOrdinal),
        );
        need(
          glyph &&
            rawGlyph &&
            glyph.fontRef === rawGlyph.fontRef &&
            glyph.fontChar === rawGlyph.glyph.fontChar &&
            glyph.unicode === rawGlyph.glyph.unicode &&
            glyph.paints.filter(
              (paint) =>
                paint.callOrdinal === row.source.callOrdinal &&
                paint.kind === (row.source.kind === "text-fill" ? "fill" : "stroke"),
            ).length === 1,
          "FIRST_DISTURBANCE_AUTHENTIC_SOURCE_GLYPH_PAINT_JOIN",
        );
        const target = { paintId: row.paintId, ...callSource(row, glyph) };
        const call = lookup(calls[0], target);
        rearTarget = {
          ...target,
          callHash: await hashObject(call),
          sourceHash: await sourceHash(target.operatorOrder, target.glyphOrdinal),
        };
      }
      report.firstPair = first
        ? {
            front: first.paintId,
            selectionLabel: "firstDisturbedNonComposedBodyPair",
            rear: rear[0].paintId,
            rearSource: { ...rear[0].source },
            rearVerified: rear[0].verified,
            sourceOrderLater: rear[0].paintId > first.paintId,
            internalPlan: "unobserved-private",
            markerSingleFillProof: "unobserved-private",
            rearTarget,
          }
        : null;
      // This helper has a deliberately fixed PUBLIC target. Do not transfer its
      // observations to another glyph with equal flags or to a different PDF.
      need(
        PAGE === 3 &&
          pdfSHA === "7da9b278dbb5dc9d1c86d2fa89c01244ace0ebda30c1a2d90660e18fe11ec528" &&
          report.firstPair !== null,
        "FIXED_PUBLIC_PLAN_FIXTURE",
      );
      const observedPlan = report.planObservation,
        events = observedPlan.events;
      // The earliest disturbed glyph depends on the host raster. Bind the
      // fixed probe directly to the two original text calls on this page.
      report.fixedTargets = [];
      for (const paintId of [363, 364]) {
        const matches = body.filter(({ row }) => row.paintId === paintId);
        need(matches.length === 1, "FIXED_PLAN_BODY_GLYPH_UNIQUE");
        const [{ row, glyph }] = matches;
        const target = { paintId, ...callSource(row, glyph) };
        report.fixedTargets.push({
          ...target,
          callHash: await hashObject(lookup(calls[0], target)),
          sourceHash: await sourceHash(target.operatorOrder, target.glyphOrdinal),
        });
        const rows = events.filter((event) => event[0] === 2 && event[1] === target.paintId);
        need(
          rows.length === 1 &&
            same(rows[0].slice(1, 6), [
              target.paintId,
              target.operatorOrder,
              target.glyphOrdinal,
              target.callOrdinal,
              target.kind === "text-fill" ? 1 : 2,
            ]),
          "PRIVATE_PLAN_TARGET_EXACT_PUBLIC_SOURCE_TUPLE",
        );
      }
      const completed = (stage) => {
        const rows = events.filter((event) => event[0] === stage);
        need(rows.length === 1, "PLAN_STAGE_OBSERVED_ONCE_" + stage);
        return rows[0];
      };
      const planned = completed(1),
        proofEnter = completed(13),
        proofComplete = completed(14),
        finalFlags = completed(15);
      need(
        !observedPlan.hookFault && observedPlan.eventCount <= 64,
        "COMPLETE_BOUNDED_PLAN_RECORDER",
      );
      observedPlan.complete = true;
      observedPlan.summary = {
        scope: "fixed-public-page3-F363-D364; diagnostic only",
        markerGroups: planned[4],
        eligibleCount: planned[2],
        pairCount: planned[3],
        frontEligible: events.some((event) => event[0] === 3 && event[1] === 363),
        rearEligible: events.some((event) => event[0] === 3 && event[1] === 364),
        exactPairAllocated: events.some(
          (event) => event[0] === 4 && event[1] === 363 && event[2] === 364,
        ),
        finalFrontFlag: finalFlags[1],
        finalRearFlag: finalFlags[2],
        singleFillObservations: proofEnter[2],
        proofMapAllocated: proofComplete[2] === 1,
        proofMapSize: proofComplete[3],
        exactPairSelected: events.some(
          (event) => event[0] === 10 && event[1] === 363 && event[2] === 364,
        ),
        exactPairProofIssued: events.some(
          (event) => event[0] === 12 && event[1] === 363 && event[2] === 364,
        ),
        proofAbsenceScope: "only after complete issuance stage; no Map lookup",
        publicConsumerCalls: events.filter((event) => event[0] === 16).length,
        markerConsumerCalls: events.filter((event) => event[0] === 17).length,
      };
      if (report.firstPair.front === 363 && report.firstPair.rear === 364) {
        report.firstPair.internalPlan = "observed-test-probe";
        report.firstPair.markerSingleFillProof =
          "issuance-stage-observed; consumption-unobserved-unless-event17";
      }
      report.bodyRows = body.length;
      report.disturbedRows = disturbed.length;
      report.paintCount = pixels.paintCount;
      report.glyphCount = output.glyphs.length;
      report.frames = await Promise.all(frames.map(digest));
      report.frame = base64(frames[0]);
      report.callHash = await hashObject(calls[0]);
      report.textStateSample = await stateSample(calls[0]);
      report.operationHash = await hashObject(operations[0]);
      report.nativeCalls = calls[0].length;
      report.stats = pixels.stats;
      report.passes = pixels.passes;
      report.omissionStop =
        "changed-pixel membership only; complete support and actual query/owner binding remain unverified";
      report.ownerQueryBinding = "unverified; authored body rectangle only";
      report.nontextCallAudit = "not-observed";
      // Keep this exact page/session alive until the host returns independently
      // rendered masks. The existing index/budget owns support; no new index,
      // budget, cached verdict or product acceptance is created here.
      let membershipStarted = false;
      globalThis.__P8_SOURCE_ROW_SESSION__ = {
        membership({ front, rear, changedMaskObservation }) {
          need(!membershipStarted, "MEMBERSHIP_ONCE_PER_SESSION");
          membershipStarted = true;
          for (const [target, expected] of [
            [front, report.selected[0]],
            [rear, rearTarget],
          ]) {
            need(target && expected, "MEMBERSHIP_BOUND_PAIR");
            for (const key of [
              "paintId",
              "operatorOrder",
              "glyphOrdinal",
              "callOrdinal",
              "kind",
              "fontIndex",
              "callHash",
              "sourceHash",
            ])
              need(Object.is(target[key], expected[key]), "MEMBERSHIP_EXACT_SOURCE_NATIVE_TUPLE");
            const joined = assessments.filter((row) => row.paintId === target.paintId);
            need(
              joined.length === 1 &&
                joined[0].source.paintId === target.paintId &&
                ["operatorOrder", "glyphOrdinal", "callOrdinal", "kind"].every((key) =>
                  Object.is(joined[0].source[key], target[key]),
                ),
              "MEMBERSHIP_UNIQUE_ASSESSMENT_SOURCE",
            );
          }
          need(
            front.paintId !== rear.paintId && report.selected[0].disturbedAt === rear.paintId,
            "MEMBERSHIP_EXACT_FIRST_PAIR",
          );
          const observation = changedMaskObservation;
          need(
            observation?.width === W &&
              observation.height === H &&
              Array.isArray(observation.pixels) &&
              observation.pixels.length <= W * H,
            "MEMBERSHIP_ORIGINAL_RASTER_LIST",
          );
          let previous = -1;
          for (const entry of observation.pixels) {
            need(
              Array.isArray(entry) &&
                entry.length === 2 &&
                Number.isSafeInteger(entry[0]) &&
                entry[0] > previous &&
                entry[0] < W * H &&
                Number.isSafeInteger(entry[1]) &&
                entry[1] >= 1 &&
                entry[1] <= 7,
              "MEMBERSHIP_SORTED_UNIQUE_CHANGED_PIXELS",
            );
            previous = entry[0];
          }
          const channelCounts = () => ({
            front: 0,
            frontOutside: 0,
            rear: 0,
            rearOutside: 0,
            both: 0,
            either: 0,
            neither: 0,
          });
          const groups = Object.fromEntries(
            ["front", "rear", "joint", "union", "jointOutsideUnion"].map((name) => [
              name,
              { pixels: 0, support: channelCounts(), clipped: channelCounts() },
            ]),
          );
          need(pixels.finalFrameVerified === true, "MEMBERSHIP_ORIGINAL_SESSION_LIVE");
          const before = api.getPixelRegionStats(budget);
          let callbacks = 0;
          for (const [pixel, mask] of observation.pixels) {
            const x = pixel % W,
              y = Math.floor(pixel / W);
            const rect = [(x + 0.25) / W, (y + 0.25) / H, 0.5 / W, 0.5 / H];
            // Exactly the bridge's normalized -> device arithmetic. Keep both
            // endpoints strictly within this pixel despite floating point roundoff.
            const left = rect[0] * W,
              top = rect[1] * H;
            const width = (rect[0] + rect[2]) * W - left;
            const height = (rect[1] + rect[3]) * H - top;
            need(
              rect.every(Number.isFinite) &&
                rect[0] + rect[2] <= 1 &&
                rect[1] + rect[3] <= 1 &&
                width > 0 &&
                height > 0 &&
                left > x &&
                left + width < x + 1 &&
                top > y &&
                top + height < y + 1,
              "MEMBERSHIP_STRICT_PIXEL_INTERIOR_AFTER_NORMALIZATION",
            );
            const member = {};
            for (const channel of ["support", "clipped"]) {
              let flags = 0;
              // Non-reentrant numeric callback. Do not stop early or call a
              // product method here; every index visit remains fully charged.
              pixels.visit(rect, channel, (id) => {
                need(
                  Number.isSafeInteger(id) && id >= 0 && id < report.paintCount,
                  "MEMBERSHIP_AUTHENTIC_PAINT_ID",
                );
                callbacks++;
                const bit = id === front.paintId ? 1 : id === rear.paintId ? 2 : 0;
                need(!bit || !(flags & bit), "MEMBERSHIP_NO_DUPLICATE_PAIR_ID");
                flags |= bit;
              });
              member[channel] = flags;
            }
            for (const [name, includes] of [
              ["front", mask & 1],
              ["rear", mask & 2],
              ["joint", mask & 4],
              ["union", mask & 3],
              ["jointOutsideUnion", mask & 4 && !(mask & 3)],
            ]) {
              if (!includes) continue;
              const group = groups[name];
              group.pixels++;
              for (const channel of ["support", "clipped"]) {
                const flags = member[channel],
                  counts = group[channel];
                if (flags & 1) counts.front++;
                else counts.frontOutside++;
                if (flags & 2) counts.rear++;
                else counts.rearOutside++;
                if (flags === 3) counts.both++;
                if (flags) counts.either++;
                else counts.neither++;
              }
            }
          }
          // The raster list cap is not a promise that every possible list fits
          // the existing query/visit caps. Any visit error propagates unchanged;
          // no partial membership report is returned after a resource failure.
          need(pixels.finalFrameVerified === true, "MEMBERSHIP_SAME_SESSION_STILL_LIVE");
          const after = api.getPixelRegionStats(budget);
          const delta = Object.fromEntries(
            ["queries", "visits", "retainedBytes", "peakBytes"].map((key) => [
              key,
              after[key] - before[key],
            ]),
          );
          need(
            delta.queries === observation.pixels.length * 2 &&
              Number.isSafeInteger(delta.visits) &&
              delta.visits >= 0 &&
              delta.retainedBytes === 0 &&
              delta.peakBytes >= 0,
            "MEMBERSHIP_EXISTING_BUDGET_ACCOUNTING",
          );
          return {
            scope: "changed-pixel membership only; no complete support or final-occlusion proof",
            front: front.paintId,
            rear: rear.paintId,
            queriedPixels: observation.pixels.length,
            callbacks,
            groups,
            budget: { before, after, delta },
          };
        },
        dispose: restore,
      };
    }
    report.sourceGlyphCount = sourceCatalog.size;
    report.operatorCount = raw.fnArray.length;
    report.operatorHash = await hashObject(Array.from(raw.fnArray));
    report.fontCount = fonts.length;
    settled = true;
  } catch (error) {
    failed = true;
    report.error = {
      thrownUndefined: error === undefined,
      name: error?.name ?? null,
      message: error?.message ?? String(error),
    };
  } finally {
    if (failed || !settled) {
      try {
        await restore();
      } catch (cleanupError) {
        report.cleanup.cleanupError = String(cleanupError);
      }
    }
  }
  return report;
}

async function open(product) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage(),
    denied = [],
    errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await context.route("**/*", (route) => {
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
        body: "<!doctype html><html dir='ltr'><title>Public source row contribution</title></html>",
      });
    const asset =
      url.pathname.startsWith(assets) && runtimePins.required.has("public" + url.pathname);
    const productModuleRequest =
      product &&
      url.pathname.startsWith("/lib/trace/") &&
      runtimePins.productModules.includes(url.pathname.slice(1));
    if (productModuleRequest) servedProductModules.add(url.pathname.slice(1));
    if (
      url.pathname === pdfPath ||
      asset ||
      productModuleRequest ||
      (product && url.pathname.startsWith(zodPrefix))
    )
      return route.continue();
    denied.push(url.pathname);
    return route.abort();
  });
  await page.goto(origin);
  return { context, page, denied, errors };
}

test(
  "public page3: original/repeat and B8 bridge rows with exact native source addresses",
  { timeout: 240_000 },
  async (t) => {
    const original = await open(false);
    let observed;
    try {
      const baseline = await original.page.evaluate(prepare, {
        product: false,
        assets,
        pdfPath,
        pdfSHA,
        capturePNG,
      });
      t.diagnostic(
        JSON.stringify({
          phase: "original",
          error: baseline.error,
          cleanup: baseline.cleanup,
          nativeCalls: baseline.nativeCalls,
          frameHash: baseline.frameHash,
          originalReferenceUnwrapped: baseline.originalReferenceUnwrapped,
          alignmentControl: baseline.alignmentControl,
          textStateSample: baseline.textStateSample,
        }),
      );
      assert.equal(baseline.error, null, "ORIGINAL_NATIVE_PRECONDITION");
      assert.equal(baseline.originalRepeatExact, true);
      assert.equal(baseline.originalReferenceUnwrapped, true);
      assert.equal(baseline.alignmentControl.originalStartVsObservedLeftFullRGBAExact, true);
      if (capturePNG)
        await writeFile(
          resolve(root, "work/source-row-contribution-public-page3.png"),
          Buffer.from(baseline.png, "base64"),
          { flag: "wx" },
        );
      observed = await open(true);
      const product = await observed.page.evaluate(prepare, {
        product: true,
        assets,
        pdfPath,
        pdfSHA,
        capturePNG: false,
      });
      t.diagnostic(
        JSON.stringify({
          phase: "bridge",
          error: product.error,
          cleanup: product.cleanup,
          bodyRows: product.bodyRows,
          disturbedRows: product.disturbedRows,
          selected: product.selected,
          firstPair: product.firstPair,
          stats: product.stats,
          textStateSample: product.textStateSample,
          planObservation: product.planObservation,
        }),
      );
      assert.equal(product.error, null, "BRIDGE_NATIVE_PRECONDITION");
      assert.equal(product.planObservation.hookFault, false);
      assert.equal(product.planObservation.complete, true);
      assert.equal(planProbeApplied, true);
      assert.deepEqual(
        await original.page.evaluate(
          (targets) => globalThis.__P8_SOURCE_ROW_SESSION__.match(targets),
          product.fixedTargets,
        ),
        [363, 364],
      );
      const hostPair = process.platform === "linux" ? [276, 277] : [363, 364];
      assert.deepEqual([product.firstPair.front, product.firstPair.rear], hostPair);
      assert.equal(
        product.firstPair.internalPlan,
        hostPair[0] === 363 ? "observed-test-probe" : "unobserved-private",
      );
      assert.equal(
        product.firstPair.markerSingleFillProof,
        hostPair[0] === 363
          ? "issuance-stage-observed; consumption-unobserved-unless-event17"
          : "unobserved-private",
      );
      assert.ok(
        Buffer.from(baseline.frame, "base64").equals(Buffer.from(product.frame, "base64")),
        "ORIGINAL_AND_BOTH_BRIDGE_FULL_RGBA_EXACT",
      );
      assert.deepEqual(product.frames, [baseline.frameHash, baseline.frameHash]);
      assert.equal(product.sourceGlyphCount, baseline.sourceGlyphCount);
      assert.equal(
        product.operatorHash,
        baseline.operatorHash,
        "FULL_ORIGINAL_OPERATOR_LIST_EXACT",
      );
      assert.equal(
        product.operationHash,
        baseline.operationHash,
        "FULL_EXECUTED_OPERATOR_ORDER_EXACT",
      );
      assert.deepEqual(
        product.fontBindings,
        baseline.fontBindings,
        "ACTUAL_NATIVE_FONT_BYTES_AND_GEOMETRY_EXACT",
      );
      assert.equal(
        product.fontSourceHash,
        baseline.fontSourceHash,
        "ORIGINAL_SET_FONT_REFERENCE_STRUCTURE_EXACT",
      );
      assert.equal(product.callHash, baseline.callHash, "TEXT_CALL_STATE_HISTORY_EXACT");
      const joined = await original.page.evaluate(
        (selected) => globalThis.__P8_SOURCE_ROW_SESSION__.match(selected),
        product.selected,
      );
      assert.deepEqual(
        joined,
        product.selected.map((row) => row.paintId),
      );
      const front = product.selected[0],
        rear = product.firstPair.rearTarget;
      assert.equal(front.paintId, product.firstPair.front);
      assert.equal(rear.paintId, product.firstPair.rear);
      assert.deepEqual(
        await original.page.evaluate(
          (targets) => globalThis.__P8_SOURCE_ROW_SESSION__.match(targets),
          [front, rear],
        ),
        [front.paintId, rear.paintId],
      );
      for (const [mutant, message] of [
        [
          { ...front, operatorOrder: product.operatorCount },
          /SOURCE_ROW_PREMISE: NATIVE_SOURCE_FONT_JOIN/u,
        ],
        [
          { ...front, callOrdinal: baseline.nativeCalls + 1 },
          /SOURCE_ROW_PREMISE: UNIQUE_NATIVE_GLYPH_CALL/u,
        ],
        [
          { ...front, callHash: (front.callHash[0] === "0" ? "1" : "0") + front.callHash.slice(1) },
          /SOURCE_ROW_PREMISE: INDEPENDENT_NATIVE_SOURCE_TUPLE_AND_STATE_EXACT/u,
        ],
        [
          {
            ...front,
            sourceHash: (front.sourceHash[0] === "0" ? "1" : "0") + front.sourceHash.slice(1),
          },
          /SOURCE_ROW_PREMISE: INDEPENDENT_NATIVE_SOURCE_TUPLE_AND_STATE_EXACT/u,
        ],
        [
          { ...front, fontIndex: front.fontIndex + product.fontCount },
          /SOURCE_ROW_PREMISE: NATIVE_SOURCE_FONT_JOIN/u,
        ],
        [
          { ...front, kind: "geometry-fill" },
          /SOURCE_ROW_PREMISE: TEXT_ONLY_UNIQUE_OMISSION_ADDRESS/u,
        ],
      ])
        await assert.rejects(
          original.page.evaluate(
            (target) => globalThis.__P8_SOURCE_ROW_SESSION__.match([target]),
            mutant,
          ),
          message,
        );
      const afterNegatives = await original.page.evaluate(() =>
        globalThis.__P8_SOURCE_ROW_SESSION__.repeat(),
      );
      assert.equal(afterNegatives.frameHash, baseline.frameHash);
      const pair = await original.page.evaluate(
        ({ front, rear }) => globalThis.__P8_SOURCE_ROW_SESSION__.pair(front, rear),
        { front, rear },
      );
      assert.deepEqual(pair.skippedCalls, [1, 1, 2]);
      assert.equal(pair.repeatFrameHash, baseline.frameHash);
      const membership = await observed.page.evaluate(
        (request) => globalThis.__P8_SOURCE_ROW_SESSION__.membership(request),
        { front, rear, changedMaskObservation: pair.changedMaskObservation },
      );
      for (const name of ["front", "rear", "joint"])
        assert.equal(membership.groups[name].pixels, pair.changedPixels[name]);
      assert.equal(membership.groups.union.pixels, pair.union);
      assert.equal(membership.groups.jointOutsideUnion.pixels, pair.jointOutsideUnion);
      assert.equal(membership.queriedPixels, pair.union + pair.jointOutsideUnion);
      assert.equal(membership.budget.delta.queries, membership.queriedPixels * 2);
      // Membership is an observation, not an expected positive product verdict.
      // Do not dump the bounded raw mask list into the diagnostic summary.
      delete pair.changedMaskObservation;
      pair.productSupportInsideOutside = "observed-on-changed-pixels-only";
      // Independent whole-frame differences do not certify product support or
      // establish that these are the whole reader's first rejected glyphs.
      const omissions = await original.page.evaluate(
        (selected) => globalThis.__P8_SOURCE_ROW_SESSION__.omit(selected),
        product.selected,
      );
      const cleanup = await original.page.evaluate(() =>
        globalThis.__P8_SOURCE_ROW_SESSION__.dispose(),
      );
      product.cleanup = await observed.page.evaluate(() =>
        globalThis.__P8_SOURCE_ROW_SESSION__.dispose(),
      );
      for (const value of [product.cleanup, cleanup]) {
        assert.deepEqual(value.errors, []);
        assert.equal(value.prototypeRestored, true);
        assert.equal(value.contextsRestored, true);
        assert.ok(value.contextCount > 0);
        assert.equal(value.loadingDestroyed, true);
      }
      assert.equal(product.cleanup.retainedBytes, 0);
      assert.equal(product.cleanup.pixelsRevoked, true);
      assert.equal(product.cleanup.bridgeCanvasesReleased, true);
      assert.deepEqual(original.denied, []);
      assert.deepEqual(observed.denied, []);
      assert.deepEqual(original.errors, []);
      assert.deepEqual(observed.errors, []);
      assert.ok(applied.has(resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts")));
      assert.ok(applied.has(resolve(root, "lib/trace/record-extract/glyph-ink-observer.ts")));
      // assertApplied requires the reader too; this page-only test deliberately
      // never imports it and verifies only the two modules actually executed.
      t.diagnostic(
        JSON.stringify({
          page: 3,
          runtimeManifestSha256: runtimePinSha,
          frozenRuntimeFiles: Object.keys(runtimePins.files).length,
          requiredOriginalFiles: runtimePins.required.size,
          servedProductModules: [...servedProductModules].sort(),
          fixtureSHA: pdfSHA,
          sourceGlyphs: product.sourceGlyphCount,
          bodyRows: product.bodyRows,
          disturbedRows: product.disturbedRows,
          passes: product.passes,
          framesExact: true,
          correspondenceUnknown: true,
          alignmentControl: baseline.alignmentControl,
          selected: product.selected,
          firstPair: product.firstPair,
          planObservation: product.planObservation,
          afterNegatives,
          pair,
          membership,
          omissions,
          omissionStop: product.omissionStop,
          stats: product.stats,
          cleanup: product.cleanup,
        }),
      );
    } finally {
      try {
        await original.page.evaluate(async () => {
          await globalThis.__P8_SOURCE_ROW_SESSION__?.dispose();
        });
      } finally {
        try {
          if (observed)
            await observed.page.evaluate(async () => {
              await globalThis.__P8_SOURCE_ROW_SESSION__?.dispose();
            });
        } finally {
          try {
            await original.context.close();
          } finally {
            await observed?.context.close();
          }
        }
      }
    }
  },
);
