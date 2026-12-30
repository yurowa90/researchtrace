import assert from "node:assert/strict";
import { before, after } from "node:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

export async function createBackdropBrowserHarness({ baseline = "raw" } = {}) {
  assert.ok(baseline === "raw" || baseline === "parent");
  // Public pretests: inactive backdropPool lease. "baseline" serves the frozen
  // fixture text at the REAL bridge id (relative imports resolve unchanged);
  // "product" serves the working tree. Faults only LOWER maxPeak (Math.min) or
  // throw from public read/dispose seams. Logical ledger only, not heap/RSS/GC.
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const BRIDGE = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
  const SUPPORT = resolve(root, "lib/trace/record-extract/page-support.ts");
  const FIXTURE = resolve(
    root,
    baseline === "parent"
      ? "tests/fixtures/record-extract/two-pass-bridge-before-active-peak.txt"
      : "tests/fixtures/record-extract/two-pass-bridge-before-backdrop-lease.txt",
  );
  const RAW_SHA = "2044b02a5a7bb043b65611a65dded78c6bc4f13c2411e36e16afcbee7fa6fbb5";
  const PARENT_SHA = "0f24739a7850c4b8ab473fbb4a73dccde4f8fb151cdd48e2468c539b95b52da9";
  const FIXTURE_SHA = baseline === "parent" ? PARENT_SHA : RAW_SHA;
  const baselineVariant = baseline === "parent" ? "parent" : "baseline";
  const LIMIT = "PDF_RASTER_LIMIT";
  const sha = (text) => createHash("sha256").update(text).digest("hex");
  const WORKING_SHA = sha(await readFile(BRIDGE, "utf8"));
  const label = (kind) => (message) => `${kind}: ${message}`;
  const PREMISE = label("MISSING_PREMISE"),
    ANCHOR = label("MISSING_ANCHOR"),
    SETUP = label("SETUP_FAIL"),
    RED = label("RED");
  const G = "(globalThis as any)";
  const STATE = "nominalP: backdropPool, obs: !!backdropObservation, sup: !!backdropSupport";
  const LEASE = `held: typeof backdropHeld === "number" ? backdropHeld : null,
  ready: typeof backdropReady === "boolean" ? backdropReady : null,
  win: typeof backdropWindow === "boolean" ? backdropWindow : null,
  active: typeof backdropActivePool === "number" ? backdropActivePool : null`;

  // Frozen anchors: the implementation must leave each line byte-identical.
  const BRIDGE_PATCHES = [
    [
      "      const maxPeak = PEAK_LIMIT + (imagesEnabled ? 128 * 2 ** 20 : 0);",
      `      let maxPeak = PEAK_LIMIT + (imagesEnabled ? 128 * 2 ** 20 : 0);
      let __blTag: any = undefined;
      const __blE = (row: any) => ${G}.__BL_EVENT__?.(row);`,
    ],
    [
      `      const reserve = (bytes: number) => {
        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak - resident)
          throw resourceError();`,
      `      const reserve = (bytes: number) => {
        const __t = __blTag;
        if (__t?.k === "backdrop-acquire") __blTag = undefined;
        const __cap = ${G}.__BL_CAP__?.({ bytes, resident, tag: __t });
        if (typeof __cap === "number" && __cap < maxPeak) maxPeak = __cap;
        __blE({ type: "reserve", bytes, resident, maxPeak, reads, tag: __t?.k,
          tagCand: __t?.cand, paintId: __t?.paintId, ${STATE}, ${LEASE},
          ok: Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= maxPeak - resident });
        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak - resident)
          throw resourceError();`,
    ],
    [
      "      const release = (bytes: number) => {\n        resident -= bytes;\n      };",
      `      const release = (bytes: number) => {
        __blE({ type: "release", bytes, resident, reads, tag: __blTag?.k, ${STATE}, ${LEASE} });
        resident -= bytes;
      };`,
    ],
    [
      "            const data = context.getImageData(x, y, w, h).data;",
      `            ${G}.__BL_NATIVE_FAULT__?.(__blTag);
            const data = context.getImageData(x, y, w, h).data;
            __blE({ type: "read-native", x, y, w, h, tag: __blTag?.k });`,
    ],
    [
      "                tile.afterRGBA = read(event.context, tile.x, tile.y, tile.width, tile.height);",
      `                __blTag = { k: "after-read", paintId: pending.paint.source.paintId,
                  cand: backdropCandidates.has(pending.paint.source.paintId) };
                try {
                  tile.afterRGBA = read(event.context, tile.x, tile.y, tile.width, tile.height);
                } finally {
                  __blTag = undefined;
                }`,
    ],
    [
      "            if (pass === 1 && backdropCandidates.has(source.paintId)) {",
      `            if (pass === 1 && backdropCandidates.has(source.paintId)) {
              __blE({ type: "cand-before", paintId: source.paintId, resident, ${STATE}, ${LEASE} });
              ${G}.__BL_CTOR__ = undefined;
              ${G}.__BL_CAND__?.(source.paintId);`,
    ],
    [
      "              const ink = support!.paints[paintAt];",
      `              __blE({ type: "after-backdrop-done", paintId: pending.paint.source.paintId, resident, ${STATE}, ${LEASE} });
              const ink = support!.paints[paintAt];`,
    ],
    [
      "          charge(backdropCandidates.size * pageBytes * 6);",
      `          __blE({ type: "p-charge-before", reads, candidates: backdropCandidates.size, pageBytes });
          charge(backdropCandidates.size * pageBytes * 6);`,
    ],
    [
      "          backdropPool = pageBytes * 19 + 4096 + backdropReferenceLimit;",
      `          backdropPool = pageBytes * 19 + 4096 + backdropReferenceLimit;
          __blE({ type: "p-nominal", P: backdropPool, candidates: backdropCandidates.size,
            refLimit: backdropReferenceLimit, resident, reads });`,
    ],
    [
      "          const workspace = Math.min(PEAK_LIMIT, maxPeak - resident);",
      `          const workspace = Math.min(PEAK_LIMIT, maxPeak - resident);
          __blE({ type: "planner-workspace", workspace, resident });`,
    ],
    [
      "        reserve(sparsePool);",
      `        __blE({ type: "sparse-pool", sparsePool, oldSparsePool, available,
          required: requiredPassOneWorkspaceBytes, helperHeld });
        reserve(sparsePool);`,
    ],
    [
      "            witnessPool = witnessPeakLimit;",
      `            witnessPool = witnessPeakLimit;
            __blE({ type: "witness-pool", groups: witnessGroups.length, witnessPeakLimit });`,
    ],
    [
      "                      witnessFinishPeakLimit = witnessPeakLimit + finishExtraHint;",
      `                      witnessFinishPeakLimit = witnessPeakLimit + finishExtraHint;
                      __blE({ type: "witness-hint", finishExtraHint, witnessFinishPeakLimit, resident, ${STATE}, ${LEASE} });`,
    ],
    [
      "                            return witnessPeakLimit + selectedFinishExtra;",
      `                            __blE({ type: "witness-select", selectedFinishExtra, resident, ${STATE}, ${LEASE} });
                            return witnessPeakLimit + selectedFinishExtra;`,
    ],
    [
      "                            reserve(amount);\n                            finishHeld = amount;",
      `                            __blTag = { k: "witness-retain" };
                            try {
                              reserve(amount);
                            } finally {
                              __blTag = undefined;
                            }
                            finishHeld = amount;`,
    ],
    [
      "        const verification = await run(1);",
      `        __blE({ type: "run1-call", resident, reads, peak, nominalP: backdropPool,
          candidateOrdinals: [...backdropCandidates], witnessGroups: witnessGroups.length });
        {
          const __c = ${G}.__BL_RUN1_CAP__;
          if (typeof __c === "number" && __c < maxPeak) maxPeak = __c;
        }
        const verification = await run(1);
        __blE({ type: "run1-end", resident, reads, peak });`,
    ],
    [
      "      const closeBackdrop = () => {",
      `      const closeBackdrop = () => {
        __blE({ type: "close-enter", ${STATE}, ${LEASE} });`,
    ],
    [
      "              backdropSupport = observePageSupport({",
      `              ${G}.__BL_CTOR__ = "support";
              __blE({type:"acquired-state",paintId:source.paintId,resident,${STATE},${LEASE}});
              backdropSupport = observePageSupport({`,
    ],
    [
      "              const expected = support!.paints[paintAt],",
      `              __blE({ type: "support-return", paintId: source.paintId, supportRetained: backdropSupport.stats.retainedBytes, ${STATE}, ${LEASE} });
              const expected = support!.paints[paintAt],`,
    ],
    [
      "              backdropObservation = beginActualBackdropObservation({",
      `              ${G}.__BL_CTOR__ = "abo";
              backdropObservation = beginActualBackdropObservation({`,
    ],
    [
      "            pending = { event, paint, tiles, borrowed };",
      `            if (pass === 1 && backdropObservation && backdropSupport) {
              __blE({ type: "constructors-returned", paintId: source.paintId, supportRetained: backdropSupport.stats.retainedBytes, observationRetained: backdropObservation.stats().retainedBytes, ${STATE}, ${LEASE} });
              ${G}.__BL_CTOR__ = undefined;
            }
            pending = { event, paint, tiles, borrowed };`,
    ],
  ];
  const SUPPORT_PATCHES = [
    [
      "function release(context: CanvasRenderingContext2D): void {\n  context.canvas.width = context.canvas.height = 0;\n}",
      `function release(context: CanvasRenderingContext2D): void {
  ${G}.__BL_REL__?.(context);
  context.canvas.width = context.canvas.height = 0;
  ${G}.__BL_RELEASED__?.(context.canvas.width === 0 && context.canvas.height === 0);
}`,
    ],
    [
      "      const context = surface(owner.value, width, height);\n      surfaces.add(context);",
      `      const context = surface(owner.value, width, height);
      surfaces.add(context);
      ${G}.__BL_CTORFAULT__?.("support-alloc", context);`,
    ],
    [
      "  const replay = (applyClip: boolean) => {\n    const target = surface(owner, width, height);\n    scratches.add(target);",
      `  const replay = (applyClip: boolean) => {
    const target = surface(owner, width, height);
    scratches.add(target);
    ${G}.__BL_CTORFAULT__?.("abo-scratch", target);`,
    ],
    [
      "  let result: ActualBackdropReceipt | undefined;\n  const scratches = new Set<CanvasRenderingContext2D>();",
      `  let result: ActualBackdropReceipt | undefined;
  const scratches = new Set<CanvasRenderingContext2D>();
  ${G}.__BL_CTORFAULT__?.("abo-entry");`,
    ],
    [
      "    supportReceipts.set(result, {",
      `    ${G}.__BL_PS__?.("support-create", result);
    supportReceipts.set(result, {`,
    ],
    [
      "        live = false;\n        supportReceipts.delete(result);",
      `        ${G}.__BL_PS__?.("support-dispose", result);
        live = false;
        supportReceipts.delete(result);`,
    ],
    [
      '      phase = "disposed";\n      cleanup();\n    },\n  });\n}\n\ntype ActualRegionBinding',
      `      ${G}.__BL_PS__?.("abo-dispose");
      phase = "disposed";
      cleanup();
    },
  });
}

type ActualRegionBinding`,
    ],
  ];

  const LEASE_PATCHES = [
    [
      "if (backdropObservation || backdropSupport || !backdropPool || backdropHeld || !backdropWindow)\n                reject();",
      `if (backdropObservation || backdropSupport || !backdropPool || backdropHeld || !backdropWindow)
                reject();
              __blTag = { k: "backdrop-acquire", paintId: source.paintId };`,
    ],
    [
      "        if (held && ready) release(held);",
      `        __blTag = {k:"backdrop-refund"};
        try { if (held && ready) release(held); } finally { __blTag = undefined; }`,
    ],
  ];

  function overlay(variant, anchorErrors) {
    const apply = (file, code, patches) =>
      patches.reduce((s, [anchor, replacement]) => {
        if (s.split(anchor).length !== 2) {
          anchorErrors.push(`${file}: ${anchor.trim().slice(0, 70)}`);
          return s;
        }
        return s.replace(anchor, () => replacement);
      }, code);
    return {
      name: `backdrop-lease-${variant}`,
      enforce: "pre",
      load(id) {
        if ((variant === baselineVariant || variant === "bare") && id.split("?")[0] === BRIDGE)
          return readFile(FIXTURE, "utf8");
      },
      transform(code, id) {
        if (variant === "bare") return;
        const path = id.split("?")[0];
        if (path === SUPPORT)
          return { code: apply("page-support", code, SUPPORT_PATCHES), map: null };
        if (path !== BRIDGE) return;
        const loaded = JSON.stringify(`${variant}:${sha(code)}`);
        return {
          code:
            `${G}.__BL_LOADED__ = ${loaded};\n` +
            apply(
              "bridge",
              apply("bridge", code, BRIDGE_PATCHES),
              sha(code) === RAW_SHA ? [] : LEASE_PATCHES,
            ),
          map: null,
        };
      },
    };
  }

  // Existing native controls, observed outside the sandbox by the chief.
  // Fixture choice is fixed before faults; no fallback PDF or cap restoration.
  const PUBLIC_CONTROLS = JSON.parse(
    await readFile(resolve(root, "docs/P8_BACKDROP_PUBLIC_NATIVE_CONTROLS_20261027.json"), "utf8"),
  );
  assert.equal(PUBLIC_CONTROLS.bridgeSourceSha256, RAW_SHA, PREMISE("native control bridge pin"));
  if (baseline === "parent") {
    const parentControls = JSON.parse(
      await readFile(
        resolve(root, "docs/P8_ACTIVE_BACKDROP_NATIVE_CONTROLS_20261027.json"),
        "utf8",
      ),
    );
    assert.equal(
      parentControls.bridgeSourceSha256,
      PARENT_SHA,
      PREMISE("parent native controls source pin"),
    );
    assert.equal(parentControls.controls.length, 6, PREMISE("parent native controls count"));
    assert.ok(
      parentControls.controls.every((row) => row.status === "PASS"),
      PREMISE("parent native controls prerequisite"),
    );
  }
  const CASES = {
    cellDown: {
      name: "synthetic-marker-observation-cell-down.pdf",
      page: 2,
      sourceRules: true,
      candidates: [633],
      minimumCandidates: 1,
      witnessGroups: 0,
    },
    textSecond: {
      name: "synthetic-marker-observation-text-second-tile.pdf",
      page: 2,
      sourceRules: true,
      candidates: [635],
      minimumCandidates: 1,
      witnessGroups: 0,
    },
    a: {
      name: "synthetic-marker-observation-cell-neighbor-up.pdf",
      page: 2,
      sourceRules: true,
      candidates: [633, 634],
      minimumCandidates: 2,
      witnessGroups: 0,
    },
    b: {
      name: "synthetic-mode2-marker-minimal-normal.pdf",
      page: 1,
      sourceRules: true,
      candidates: [12],
      minimumCandidates: 1,
      witnessGroups: 2,
    },
    c: {
      name: "synthetic-marker-observation-global-future-glyph.pdf",
      page: 2,
      sourceRules: true,
      candidates: [633],
      minimumCandidates: 1,
      witnessGroups: 0,
    },
    p0: {
      name: "synthetic-native-2022.pdf",
      page: 1,
      sourceRules: false,
      candidates: [],
      minimumCandidates: 0,
      witnessGroups: 0,
    },
  };

  const servers = {};
  let browser;
  before(async () => {
    const fixture = await readFile(FIXTURE, "utf8").catch(() => {
      throw new Error(SETUP("baseline fixture missing"));
    });
    if (sha(fixture) !== FIXTURE_SHA) throw new Error(PREMISE("fixture SHA is not 2044…"));
    for (const fixture of Object.values(CASES)) {
      const known = PUBLIC_CONTROLS.controls.find((row) => row.fixture === fixture.name);
      assert.equal(known?.status, "PASS", PREMISE("public normal control missing"));
      assert.equal(known.pageNumber, fixture.page, PREMISE("public control page changed"));
      assert.deepEqual(
        known.setup.candidateOrdinals,
        fixture.candidates,
        PREMISE("candidate schedule changed"),
      );
      assert.equal(
        known.setup.witnessGroupCount,
        fixture.witnessGroups,
        PREMISE("witness schedule changed"),
      );
      assert.equal(
        sha(await readFile(resolve(root, "tests/fixtures/record-extract/pdf", fixture.name))),
        known.sha256,
        PREMISE("public fixture SHA changed"),
      );
    }
    for (const variant of ["bare", baselineVariant, "product"]) {
      const anchorErrors = [];
      const cache = await mkdtemp(resolve(tmpdir(), `backdrop-lease-${variant}-`));
      const server = await createServer({
        configFile: false,
        envDir: false,
        root,
        cacheDir: cache,
        plugins: [overlay(variant, anchorErrors)],
        optimizeDeps: { noDiscovery: true },
        server: { host: "127.0.0.1", port: 0, hmr: false },
        logLevel: "error",
      });
      await server.listen();
      servers[variant] = { server, cache, anchorErrors, origin: server.resolvedUrls.local[0] };
    }
    browser = await chromium.launch({ headless: true });
  });
  after(async () => {
    await browser?.close();
    for (const { server, cache } of Object.values(servers)) {
      await server.close();
      await rm(cache, { recursive: true, force: true });
    }
  });

  async function run(variant, opt = {}) {
    const { origin, anchorErrors } = servers[variant];
    const fixture = CASES[opt.pdf ?? "a"];
    assert.ok(fixture, SETUP("unknown public fixture selector"));
    const page = await browser.newPage(),
      external = [],
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() !== "GET" || url.origin !== new URL(origin).origin) {
        external.push(url.origin);
        return route.abort();
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>lease</title>",
        });
      return route.continue();
    });
    try {
      await page.goto(origin);
      const value = await page.evaluate(
        async ({ opt, fixture, instrumented }) => {
          const g = globalThis,
            events = [],
            calls = [[], []],
            frames = [];
          const marked = new WeakSet(),
            stuck = [],
            releaseZero = [];
          const supports = [],
            fired = new Set(),
            controller = new AbortController();
          let phase = 0,
            context,
            bridge,
            loading,
            output,
            failure = null,
            setupError = null,
            result = {};
          let afterReads = 0,
            cands = 0,
            pendingCap;
          const fault = (key, kind) => {
            if (fired.has(key)) return;
            fired.add(key);
            events.push({ type: "fault", key, kind });
            if (kind === "undefined") throw undefined;
            throw new Error(
              kind === "limit" ? "PDF_RASTER_LIMIT" : `PUBLIC_${key.toUpperCase()}_FAULT`,
            );
          };
          g.__BL_RUN1_CAP__ = opt.run1Cap;
          g.__BL_EVENT__ = (row) => {
            events.push(row);
            if (row.type === "p-nominal" && opt.setupDeny) pendingCap = row.resident + row.P - 1;
          };
          g.__BL_CAP__ = ({ tag }) => {
            if (tag?.k === "after-read") {
              const n = afterReads++;
              if (opt.afterReadCap?.ordinal === n) return opt.afterReadCap.cap;
            }
            if (pendingCap !== undefined) {
              const cap = pendingCap;
              pendingCap = undefined;
              return cap;
            }
          };
          g.__BL_CAND__ = () => {
            const k = cands++;
            if (opt.candDeny?.ordinal === k) pendingCap = opt.candDeny.cap;
            if (opt.abortAtCand === k) controller.abort();
          };
          g.__BL_NATIVE_FAULT__ = (tag) => {
            if (opt.nativeFault && tag?.k === "after-read" && tag.cand) fault("native", "error");
          };
          g.__BL_PS__ = (kind, receipt) => {
            if (kind === "support-create") {
              supports.push(receipt);
              return void events.push({ type: kind, index: supports.length - 1 });
            }
            const index = kind === "support-dispose" ? supports.indexOf(receipt) : -1;
            events.push({ type: kind, index });
            if (kind === "abo-dispose" && opt.aboDispose) fault("abo", opt.aboDispose);
            if (kind === "support-dispose" && index > 0 && opt.supportDispose)
              fault("support", opt.supportDispose);
          };
          g.__BL_CTORFAULT__ = (site, ctx) => {
            const f = opt.ctorFault;
            if (!f || f.site !== site || g.__BL_CTOR__ !== f.ctor) return;
            if (ctx && f.stuck) {
              marked.add(ctx);
              stuck.push(ctx.canvas);
            }
            fault(`ctor-${site}`, f.kind);
          };
          g.__BL_REL__ = (ctx) => {
            if (marked.has(ctx)) {
              events.push({ type: "release-fault" });
              throw new Error("PUBLIC_RELEASE_FAULT");
            }
          };
          // Normal releases retain only an immediate post-release boolean.
          g.__BL_RELEASED__ = (zero) => releaseZero.push(zero === true);
          const hex = async (bytes) =>
            [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
              .map((v) => v.toString(16).padStart(2, "0"))
              .join("");
          const proto = CanvasRenderingContext2D.prototype,
            nativeFill = proto.fillText;
          try {
            const { createTwoPassPixelBridge } =
              await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
            const { createPinnedPageReplay } =
              await import("/lib/trace/record-extract/pinned-page-replay.ts");
            const { collectPageStructure } =
              await import("/lib/trace/record-extract/pdf-structure.ts");
            const { snapshotPdfOperators } =
              await import("/lib/trace/record-extract/read-adapter.ts");
            const { createPixelRegionBudget } =
              await import("/lib/trace/record-extract/pixel-region-index.ts");
            const regionBudget = createPixelRegionBudget();
            const assets = "/trace-pdfjs/6.3.289/",
              pdfjs = await import(assets + "pdf.mjs");
            pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
            // Match the canonical lifetime harness: observe fillText only. Wrapping
            // fill/stroke/strokeText before native proof registration is not equivalent.
            if (instrumented)
              proto.fillText = function (...args) {
                if (this === context) {
                  const t = this.getTransform();
                  calls[phase - 1].push(
                    JSON.stringify({
                      args: Array.from(args),
                      font: this.font,
                      alpha: this.globalAlpha,
                      fill: this.fillStyle,
                      transform: [t.a, t.b, t.c, t.d, t.e, t.f],
                    }),
                  );
                }
                return Reflect.apply(nativeFill, this, args);
              };
            if (!instrumented) {
              for (const key of [
                "EVENT",
                "CAP",
                "CAND",
                "NATIVE_FAULT",
                "PS",
                "RUN1_CAP",
                "CTOR",
                "CTORFAULT",
                "REL",
                "RELEASED",
              ])
                delete g[`__BL_${key}__`];
            }
            bridge = createTwoPassPixelBridge(document);
            const bytes = await (
              await fetch("/tests/fixtures/record-extract/pdf/" + fixture.name)
            ).arrayBuffer();
            loading = pdfjs.getDocument({
              data: new Uint8Array(bytes),
              fontExtraProperties: true,
              isEvalSupported: false,
              verbosity: 0,
              cMapUrl: assets + "cmaps/",
              cMapPacked: true,
              standardFontDataUrl: assets + "standard_fonts/",
              wasmUrl: assets + "wasm/",
            });
            const pdfPage = await (await loading.promise).getPage(fixture.page);
            const source = snapshotPdfOperators(
              await pdfPage.getOperatorList(),
              pdfjs.OPS.constructPath,
            );
            const sourceBefore = JSON.stringify(source),
              viewport = pdfPage.getViewport({ scale: 1 });
            const refs = [
              ...new Set(
                source.fnArray.flatMap((op, i) =>
                  op === pdfjs.OPS.setFont ? [source.argsArray[i][0]] : [],
                ),
              ),
            ];
            await Promise.all(
              refs.map((id) => new Promise((done) => pdfPage.commonObjs.get(id, done))),
            );
            const signal = controller.signal;
            const replay = createPinnedPageReplay({
              page: pdfPage,
              source,
              OPS: pdfjs.OPS,
              viewport,
              signal,
            });
            try {
              output = await bridge.observePage({
                regionBudget,
                operators: source,
                OPS: pdfjs.OPS,
                viewport,
                signal,
                supportedPaints: "fill-and-stroke",
                supportedClips: "rectangular-end-path",
                supportedGeometry: "source-paths",
                resolveFont: (id) => pdfPage.commonObjs.get(id),
                render({ canvas, context: ctx, operationsFilter }) {
                  phase++;
                  context = ctx;
                  const task = replay.render({ canvas, context: ctx, operationsFilter });
                  return {
                    cancel: () => task.cancel(),
                    promise: task.promise.then(() => {
                      frames.push(
                        new Uint8ClampedArray(
                          ctx.getImageData(0, 0, canvas.width, canvas.height).data,
                        ),
                      );
                      context = undefined;
                    }),
                  };
                },
                getTextPaints: () =>
                  collectPageStructure(
                    source,
                    {
                      page: fixture.page,
                      width: viewport.width,
                      height: viewport.height,
                      transform: viewport.transform,
                    },
                    pdfjs.OPS,
                    replay.getRecordedBBoxes(),
                    fixture.sourceRules ? { sourceRules: true } : undefined,
                  ).textPaints ?? [],
              });
            } catch (error) {
              failure = error instanceof Error ? error.message : String(error);
            }
            result = {
              stuckLive: stuck.map((cv) => cv.width > 0 && cv.height > 0),
              releasedCanvasZero: [...releaseZero],
              supportRevoked: supports.map((receipt) => {
                try {
                  void receipt.paints;
                  return false;
                } catch {
                  return true;
                }
              }),
              renders: phase,
              dims: [viewport.width, viewport.height],
              sourceUnchanged: JSON.stringify(source) === sourceBefore,
              wholeRGBA:
                frames.length === 2 &&
                frames[0].length === frames[1].length &&
                frames[0].every((v, i) => v === frames[1][i]),
              ...(output
                ? {
                    finalFrameVerified: output.pixels.finalFrameVerified,
                    passes: output.pixels.passes,
                    paintCount: output.pixels.paintCount,
                    stats: { ...output.pixels.stats },
                    assessmentJSON: JSON.stringify(output.pixels.assessments),
                    layoutJSON: JSON.stringify(output.layoutItems),
                    glyphJSON: JSON.stringify(output.glyphs),
                  }
                : {}),
            };
          } catch (error) {
            setupError = String(error?.stack ?? error);
          } finally {
            // Harness-only cleanup, after recording stuck native dimensions.
            for (const cv of stuck) cv.width = cv.height = 0;
            bridge?.dispose();
            await loading?.destroy();
            proto.fillText = nativeFill;
            for (const key of [
              "EVENT",
              "CAP",
              "CAND",
              "NATIVE_FAULT",
              "PS",
              "RUN1_CAP",
              "CTOR",
              "CTORFAULT",
              "REL",
              "RELEASED",
            ])
              delete g[`__BL_${key}__`];
          }
          return {
            ...result,
            loaded: g.__BL_LOADED__ ?? null,
            setupError,
            failure,
            issued: !!output,
            events,
            calls,
            frameHashes: await Promise.all(frames.map(hex)),
          };
        },
        { opt, fixture, instrumented: variant !== "bare" },
      );
      if (anchorErrors.length) throw new Error(ANCHOR(anchorErrors.join(" | ")));
      if (value.setupError) throw new Error(SETUP(value.setupError));
      assert.deepEqual(external, [], SETUP("external origin requested"));
      assert.deepEqual(errors, [], SETUP("browser page error"));
      return value;
    } finally {
      await page.close();
    }
  }

  const evs = (v, type) => v.events.filter((e) => e.type === type);
  const at = (v, type, from = 0) => v.events.findIndex((e, i) => i >= from && e.type === type);
  const rows = (v) => v.events.map((e, i) => ({ ...e, i }));
  const ledger = (e) => e.type === "reserve" || e.type === "release";
  const afterReads = (v) =>
    rows(v)
      .filter((e) => e.type === "reserve" && e.tag === "after-read")
      .map((e, ordinal) => ({ ...e, ordinal }));
  function pool(v, minimum = 2) {
    const p = evs(v, "p-nominal");
    assert.equal(p.length, 1, PREMISE("exactly one backdrop pool selection"));
    assert.ok(
      p[0].P > 0 && p[0].candidates >= minimum,
      PREMISE(`need >=${minimum} candidates, got ${p[0].candidates}`),
    );
    return p[0];
  }
  const strip = (event) => {
    const copy = { ...event };
    delete copy.held;
    delete copy.ready;
    delete copy.win;
    delete copy.active;
    return copy;
  };
  const disposals = (v) =>
    v.events
      .filter((e) => e.type === "abo-dispose" || (e.type === "support-dispose" && e.index > 0))
      .map((e) => `${e.type}:${e.index}`);
  function successful(v, cls, nativeObserved = true) {
    const denied = v.events.filter((e) => e.type === "reserve" && !e.ok);
    assert.equal(
      v.failure,
      null,
      cls(`page rejected ${v.failure} denied=${JSON.stringify(denied)}`),
    );
    assert.equal(v.issued, true, cls("no result"));
    assert.equal(v.sourceUnchanged, true, cls("source mutated"));
    assert.equal(v.wholeRGBA, true, cls("pass frames differ"));
    assert.equal(v.finalFrameVerified, true, cls("final frame not verified"));
    assert.equal(v.passes, 2, cls("two-pass result missing"));
    assert.equal(v.renders, 2, cls("normal render count"));
    if (nativeObserved) {
      assert.ok(v.calls[0].length > 0, PREMISE("no tracked native paint calls"));
      assert.deepEqual(v.calls[0], v.calls[1], cls("pass native call parity"));
    } else assert.deepEqual(v.calls, [[], []], SETUP("bare must have no native tracker"));
  }
  function sameOutputs(c, b) {
    for (const key of ["assessmentJSON", "layoutJSON", "glyphJSON"])
      assert.equal(c[key], b[key], RED(`${key} differs`));
    assert.deepEqual(c.frameHashes, b.frameHashes, RED("native frame hashes differ"));
    assert.deepEqual(c.calls, b.calls, RED("native call trace differs"));
    assert.deepEqual(
      evs(c, "read-native"),
      evs(b, "read-native"),
      RED("native read trace differs"),
    );
    assert.equal(c.stats.readBytes, b.stats.readBytes, RED("read debt differs"));
    assert.ok(c.stats.peakBytes <= b.stats.peakBytes, RED("logical peak increased"));
  }

  const leaseRows = (v) =>
    rows(v).filter((e) => e.tag === "backdrop-acquire" || e.tag === "backdrop-refund");
  const pageBytesOf = (v) => {
    const charges = evs(v, "p-charge-before");
    assert.equal(charges.length, 1, PREMISE("exactly one candidate pageBytes charge observation"));
    const B = charges[0].pageBytes;
    assert.ok(
      Number.isSafeInteger(B) && B > 0,
      PREMISE("actual charged pageBytes must be positive safe integer"),
    );
    return B;
  };
  const activeAmount = (v, p = pool(v)) => p.P - 2 * pageBytesOf(v);
  const classifyTail = (
    v,
    target,
    cap,
    normal,
    label = "ACTIVE_PEAK_TAIL_UNFINISHABLE_AT_FIXED_CAP",
  ) => {
    assert.ok(
      v.events
        .filter((e, i) => i >= target.i && e.type === "reserve")
        .every((e) => e.maxPeak <= cap),
      RED("cap restored after target"),
    );
    if (!v.failure) {
      successful(v, RED);
      sameOutputs(v, normal);
      return;
    }
    assert.equal(v.failure, LIMIT, RED("tail failure must be LIMIT"));
    assert.equal(v.issued, false, RED("tail failure issued partial result"));
    const denied = rows(v).filter((e) => e.type === "reserve" && !e.ok);
    assert.equal(denied.length, 1, RED("exactly one tail denial"));
    const d = denied[0];
    assert.ok(
      d.i > target.i && d.ok === false && d.maxPeak === cap && d.resident + d.bytes > cap,
      RED("tail refusal is not an actual later fixed-cap guard denial"),
    );
    if (d.tag === "backdrop-acquire") {
      // Distinct later-paint admission can legitimately fail after this target
      // succeeded. This is not a retry of the same acquire or a final success.
      assert.ok(
        Number.isSafeInteger(target.paintId) &&
          Number.isSafeInteger(d.paintId) &&
          d.paintId > target.paintId,
        RED("later acquire must belong to a distinct later paint"),
      );
      const all = rows(v);
      const candidate = all.filter((e) => e.i < d.i && e.type === "cand-before").at(-1);
      assert.ok(
        candidate && candidate.i > target.i && candidate.paintId === d.paintId,
        RED("later acquire lacks its own native candidate boundary"),
      );
      assert.equal(
        all.find((e) => e.i > candidate.i && e.type === "reserve")?.i,
        d.i,
        RED("later acquire must be first reserve at its candidate boundary"),
      );
      const attempts = leaseRows(v).filter((e) => e.type === "reserve" && e.paintId === d.paintId);
      assert.equal(attempts.length, 1, RED("later acquire was retried"));
      assert.ok(
        !leaseRows(v).some(
          (e) => e.i > target.i && e.type === "reserve" && e.paintId === target.paintId,
        ),
        RED("target paint acquire was retried"),
      );
      assert.equal(d.bytes, activeAmount(v), RED("later guard requested a non-A pool"));
      assert.deepEqual(
        [d.obs, d.sup, d.held, d.ready, d.win],
        [false, false, 0, false, true],
        RED("later denied acquire must precede both constructors with no live lease"),
      );
      assert.ok(
        !v.events
          .slice(d.i + 1)
          .some((e) =>
            ["support-create", "support-return", "constructors-returned", "read-native"].includes(
              e.type,
            ),
          ),
        RED("later denied acquire created helper or read native pixels"),
      );
      assert.ok(
        !leaseRows(v).some((e) => e.i > d.i && e.type === "release"),
        RED("later denied acquire was refunded"),
      );
      console.log(
        "ACTIVE_PEAK_DISTINCT_LATER_ACQUIRE_UNFINISHABLE_AT_FIXED_CAP",
        JSON.stringify({
          targetPaintId: target.paintId,
          laterPaintId: d.paintId,
          stage: d.i,
          tag: d.tag,
          bytes: d.bytes,
          resident: d.resident,
          cap,
          retries: 0,
          issued: false,
        }),
      );
    } else {
      console.log(
        label,
        JSON.stringify({
          stage: d.i,
          tag: d.tag ?? null,
          bytes: d.bytes,
          resident: d.resident,
          cap,
        }),
      );
    }
  };
  return {
    run,
    evs,
    at,
    rows,
    ledger,
    afterReads,
    pool,
    successful,
    sameOutputs,
    strip,
    disposals,
    leaseRows,
    activeAmount,
    pageBytesOf,
    WORKING_SHA,
    classifyTail,
    FIXTURE_SHA,
    RAW_SHA,
    PARENT_SHA,
    CASES,
    LIMIT,
    PREMISE,
    SETUP,
    RED,
  };
}
