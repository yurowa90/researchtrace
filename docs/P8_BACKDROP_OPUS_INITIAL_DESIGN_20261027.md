# Backdrop P lease: initial design and public pretests

No tools were run and no files were edited. Every premise and RED prediction below is unverified until root runs it.

## verdict

**Conditional GO for committing the pretests. NO-GO for the product implementation until the gate below passes.**

The universally preserving variant appears feasible as a one-file change of about 15 lines. That variant is: setup unchanged, inactive P returned before run1, P reacquired per candidate, and a shadow applied to the two witness selectors only. Because of that, I do not propose the no-witness fallback. It stays the contingency if static premise BP9 or T4 fails.

## algorithm

This is a design sketch for `lib/trace/record-extract/two-pass-pixel-bridge.ts`. It has not been applied.

1. **State, next to `let backdropPool = 0;`.** Three states, kept separate:
   - `backdropPool` stays the nominal P. It is still set at the original site and keeps its old meaning until the window ends.
   - `let backdropHeld = 0;` is the actual live candidate lease, either 0 or P.
   - `let backdropWindow = false;` marks the stretch where the original code would still hold P. It is used only for selection.

2. **`closeBackdrop`.** Detach the lease first. Then run the original try/finally unchanged. Release the lease only if control falls through both disposals normally.
   ```ts
   const held = backdropHeld;
   backdropHeld = 0; // a lease whose disposal throws is stranded, never refunded
   try { backdropObservation?.dispose(); }
   finally { backdropObservation = undefined; backdropSupport?.dispose(); backdropSupport = undefined; }
   if (held) release(held);
   ```
   - No catch is added, so error identity, finally-override, `throw undefined`, and outer `cleanupFailed` behave exactly as before.
   - A retry of support dispose in the outer finally finds `held === 0`, so it cannot refund. This covers the duplicate-close and unproven-cleanup cases.

3. **Shadow helper, placed after `release`.** It is used only by the two selectors:
   ```ts
   const selectionResident = () => resident + (backdropWindow && !backdropHeld ? backdropPool : 0);
   ```
   - `finishExtraHint` uses `Math.max(0, maxPeak - selectionResident())`.
   - `selectPeakLimit` uses `const available = maxPeak - selectionResident();`.
   - `reserve`, `release`, `peak`, `charge`, and `retainBytes` keep using the live `resident` only.

4. **Acquire in `before()`.** Widen the existing guard to:
   `if (backdropObservation || backdropSupport || !backdropPool || backdropHeld || !backdropWindow) reject();`
   Then `reserve(backdropPool); backdropHeld = backdropPool;` runs immediately before `observePageSupport`.

5. **Immediately before `const verification = await run(1);`:**
   `if (backdropPool) { backdropWindow = true; release(backdropPool); }`

6. **After run1.** The order stays `release(groupPool)` → `closeBackdrop()` → window end. The old nominal `release(backdropPool)` is replaced by `backdropWindow = false; backdropPool = 0;`. Each candidate lease was already returned by its own close.

What does not change:
- The read precharge `charge(candidates*pageBytes*6)` stays at its original site.
- The initial `reserve(backdropPool)`, the planner, sparse, and helper limits, and the outer catch/finally are untouched.
- There is no alias, copy, re-read, lazy tile, or API change.

## memoryProof

**Paired invariant.** Let R_o be the baseline resident and R_n the candidate resident at the same common ledger operation.
- Before run1: R_n = R_o, because the code is identical.
- From run1 entry until the original P release site: R_n = R_o − P·[window ∧ held=0], where held = 0 during inactive stretches and held = P while a candidate is active.

**Induction.**
- At run1 entry, one release of P sets the inactive state.
- Every common `reserve(b)` or `release(b)` moves both residents by b.
- Admission is monotone: R_n ≤ R_o, so any reserve the baseline admits, the candidate also admits.
- The acquire needs R_n + P = R_o ≤ maxPeak. Every reachable baseline state satisfies that, so on baseline-reachable paths the acquire never fails.
- No reserve can happen between the acquire and helper creation, or between the two disposals and the refund, because neither interval contains a callback.
- At the original release site the candidate does no ledger operation and the baseline releases P, so R_n = R_o afterwards.

**Selection parity.** Every quantity that reads `resident` is listed below.
- Support partition `peakBytes`: chosen before P.
- Planner workspace: setup.
- `sparse available` and `oldSparsePool`: setup.
- Witness `finishExtraHint` and `selectPeakLimit`: the only run1 readers. The shadow makes `selectionResident = R_o` exactly.
- `reserve` admission and `peak`: live values.

All helpers inside run1 receive fixed limits:
- reference support `{2·pageBytes, refLimit}`
- the actual backdrop observation (ABO) `{4·pageBytes, 19·pageBytes+4096, visits}`
- group observers
- contribution probes
- witness `{readAllowance, witnessPeakLimit, witnessVisitLimit}`
- native transform `min(maxPeak, 128 MiB)`
- `sparsePool`
- image pools

So **no adaptive pool can claim the released P**. Only fixed-size reserves that the baseline also issues, in the same order, can use it.

**Consequences.**
- On baseline-success inputs, the sequences of native calls, reads, visits, errors, and results are identical.
- `peak_n ≤ peak_o`, and read debt is equal.
- On baseline LIMIT at an inactive-window reserve, the candidate may progress. It can later hit LIMIT at the acquire or in the shadowed selector, which is an old LIMIT moving later, never a new one.
- Shadow is never credit. After a stranded dispose, the shadow overcounts by P, which only shrinks the witness extra, and only on an already failing page.

## compatibility

- **No API, error-code, cap, or byte-trace changes.** The one public numeric delta is `pixels.stats.peakBytes`, which is ≤ baseline and equal when there are no candidates.
- **Errors match the baseline except where a LIMIT may progress.**
  - The new acquire guards are unreachable on baseline paths.
  - Under artificially lowered caps, an acquire denial fails before helper creation. The baseline in that situation is already over cap and fails at its next positive reserve, with the same LIMIT code.
- **Cleanup order and first-error precedence are unchanged.** That includes `undefined` throws and non-resource errors.
- **Refund rules.**
  - The terminal close refunds P only when both disposals return normally.
  - A failed creation, where no helper object exists, refunds at terminal close. That is not early.
- **Existing tests.** The groupPool → closeBackdrop order is preserved. In PDF A, groupPool is probably 0 because all marker groups get a `reason`, so that order check is vacuous there. It is covered by the existing regression tests.

## risks

1. **BP9, static, root greps.**
   - Nothing in run1 catches a bridge reserve/retain LIMIT and continues adaptively. Check the glyph-ink-observer native-transform `retainBytes` path and the page-support witness `finishPeakAccounting.retainBytes` path. If any caller falls back, progression could diverge from a baseline success path. Smallest fix: in `retainBytes`, also deny when `amount > maxPeak - selectionResident()`. This is a shadow debit, not credit.
   - Selectors are invoked only at the pass-1 preamble and at witness finish. The active-selector branch is then vacuous; T4 logs the selector states.
2. **Consumers of `peakBytes`.** Grep for any comparison of `peakBytes` across implementations or against a stored value.
3. **Synthetic PDFs may not satisfy the bridge proofs.** Typed-array `constructPath` args, `minimumDeviceStroke`, and standard-font mode 2 are all unproven. A failure is classified SETUP_FAIL or MISSING_PREMISE, not RED. Fallback: root substitutes a public fixture that has these properties.
4. **Tracked native calls.** The test wraps `fill`, `stroke`, `fillText`, and `strokeText` after the imports, extending the precedent the existing test sets with `fillText`. If wrapping breaks owner proofs, the run reports SETUP_FAIL. Then reduce tracking to `fillText` only and rely on frame and read-native hashes.
5. **Frozen anchors.** If the implementer edits an anchored line, the run reports MISSING_ANCHOR instead of RED. The anchored lines are listed in the gate.

## pretests

### file

`tests/browser/bridge-backdrop-lease.test.mjs`. It also needs the fixture `tests/fixtures/record-extract/two-pass-bridge-before-backdrop-lease.txt`, whose SHA must be `2044b02a…`.

### codeLines

```js
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

// Public pretests: inactive backdropPool lease. "baseline" serves the frozen
// fixture text at the REAL bridge id (relative imports resolve unchanged);
// "product" serves the working tree. Faults only LOWER maxPeak (Math.min) or
// throw from public read/dispose seams. Logical ledger only, not heap/RSS/GC.
const root = fileURLToPath(new URL("../../", import.meta.url));
const BRIDGE = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
const SUPPORT = resolve(root, "lib/trace/record-extract/page-support.ts");
const FIXTURE = resolve(
  root,
  "tests/fixtures/record-extract/two-pass-bridge-before-backdrop-lease.txt",
);
const FIXTURE_SHA = "2044b02a5a7bb043b65611a65dded78c6bc4f13c2411e36e16afcbee7fa6fbb5";
const LIMIT = "PDF_RASTER_LIMIT";
const sha = (text) => createHash("sha256").update(text).digest("hex");
const label = (kind) => (message) => `${kind}: ${message}`;
const PREMISE = label("MISSING_PREMISE"),
  ANCHOR = label("MISSING_ANCHOR"),
  SETUP = label("SETUP_FAIL"),
  RED = label("RED");
const G = "(globalThis as any)";
const STATE = "nominalP: backdropPool, obs: !!backdropObservation, sup: !!backdropSupport";

// Frozen anchors: the implementation must leave each line byte-identical.
const BRIDGE_PATCHES = [
  [
    "      const maxPeak = PEAK_LIMIT + (imagesEnabled ? 128 * 2 ** 20 : 0);",
    `      let maxPeak = PEAK_LIMIT + (imagesEnabled ? 128 * 2 ** 20 : 0);
      const __blMax0 = maxPeak;
      let __blTag: any = undefined;
      const __blE = (row: any) => ${G}.__BL_EVENT__?.(row);`,
  ],
  [
    `      const reserve = (bytes: number) => {
        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak - resident)
          throw resourceError();`,
    `      const reserve = (bytes: number) => {
        const __cap = ${G}.__BL_CAP__?.({ bytes, resident, tag: __blTag });
        if (typeof __cap === "number" && __cap < maxPeak) maxPeak = __cap;
        __blE({ type: "reserve", bytes, resident, maxPeak, reads, tag: __blTag?.k,
          tagCand: __blTag?.cand, ${STATE},
          ok: Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= maxPeak - resident });
        if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxPeak - resident)
          throw resourceError();`,
  ],
  [
    "      const release = (bytes: number) => {\n        resident -= bytes;\n      };",
    `      const release = (bytes: number) => {
        __blE({ type: "release", bytes, resident, reads, ${STATE} });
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
              __blE({ type: "cand-before", paintId: source.paintId, resident, ${STATE} });
              ${G}.__BL_CAND__?.(source.paintId);`,
  ],
  [
    "              const ink = support!.paints[paintAt];",
    `              __blE({ type: "after-backdrop-done", paintId: pending.paint.source.paintId, resident, ${STATE} });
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
                      __blE({ type: "witness-hint", finishExtraHint, witnessFinishPeakLimit, resident, ${STATE} });`,
  ],
  [
    "                            return witnessPeakLimit + selectedFinishExtra;",
    `                            __blE({ type: "witness-select", selectedFinishExtra, resident, ${STATE} });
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
    `        __blE({ type: "run1-call", resident, reads, peak, nominalP: backdropPool });
        {
          const __c = ${G}.__BL_RUN1_CAP__;
          if (typeof __c === "number" && __c < maxPeak) maxPeak = __c;
        }
        const verification = await run(1);
        if (${G}.__BL_RESTORE__) maxPeak = __blMax0;
        __blE({ type: "run1-end", resident, reads, peak });`,
  ],
];
const SUPPORT_PATCHES = [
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
      if (variant === "baseline" && id.split("?")[0] === BRIDGE) return readFile(FIXTURE, "utf8");
    },
    transform(code, id) {
      const path = id.split("?")[0];
      if (path === SUPPORT) return { code: apply("page-support", code, SUPPORT_PATCHES), map: null };
      if (path !== BRIDGE) return;
      const loaded = JSON.stringify(`${variant}:${sha(code)}`);
      return {
        code: `${G}.__BL_LOADED__ = ${loaded};\n` + apply("bridge", code, BRIDGE_PATCHES),
        map: null,
      };
    },
  };
}

// Deterministic public synthetic PDFs (offsets computed; no external data).
function pdf(content, resources) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources ${resources} /Contents 4 0 R >>`,
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const at = Buffer.byteLength(out, "latin1");
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out +=
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("") +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
// Two single-M/L minimum-device round-cap diagonals, then non-candidate fills.
const STROKES =
  "0 0 0 RG 0 w 1 J 0 j\n20 20 m 60 50 l S\n0 0 1 rg 30 120 40 40 re f\n" +
  "120 30 m 170 80 l S\n1 0 0 rg 110 120 50 50 re f\n0 1 0 rg 80 80 20 20 re f";
const PDFS = {
  a: pdf(STROKES, "<< >>"),
  b: pdf(
    STROKES + "\nBT /F1 28 Tf 2 Tr 0 0 0 rg 0 0 0 RG 1 w 30 165 Td (HI) Tj ET",
    "<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>",
  ),
};

const servers = {};
let browser;
before(async () => {
  const fixture = await readFile(FIXTURE, "utf8").catch(() => {
    throw new Error(SETUP("baseline fixture missing"));
  });
  if (sha(fixture) !== FIXTURE_SHA) throw new Error(PREMISE("fixture SHA is not 2044…"));
  await mkdir(resolve(root, "work"), { recursive: true });
  for (const variant of ["baseline", "product"]) {
    const anchorErrors = [];
    const cache = await mkdtemp(resolve(root, `work/backdrop-lease-${variant}-`));
    const server = await createServer({
      configFile: false,
      root,
      cacheDir: cache,
      plugins: [overlay(variant, anchorErrors)],
      optimizeDeps: { noDiscovery: true },
      server: { host: "127.0.0.1", port: 0 },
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
  const page = await browser.newPage(),
    external = [],
    errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(origin).origin) {
      external.push(url.origin);
      return route.abort();
    }
    if (url.pathname === "/")
      return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>lease</title>" });
    if (url.pathname === "/__public/backdrop.pdf")
      return route.fulfill({ contentType: "application/pdf", body: PDFS[opt.pdf ?? "a"] });
    return route.continue();
  });
  try {
    await page.goto(origin);
    const value = await page.evaluate(async (opt) => {
      const g = globalThis,
        events = [],
        calls = [[], []],
        frames = [];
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
        throw new Error(kind === "limit" ? "PDF_RASTER_LIMIT" : `PUBLIC_${key.toUpperCase()}_FAULT`);
      };
      g.__BL_RESTORE__ = !!opt.restore;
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
      const hex = async (bytes) =>
        [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
          .map((v) => v.toString(16).padStart(2, "0"))
          .join("");
      const proto = CanvasRenderingContext2D.prototype,
        tracked = ["fill", "stroke", "fillText", "strokeText"],
        natives = tracked.map((m) => proto[m]);
      try {
        const { createTwoPassPixelBridge } =
          await import("/lib/trace/record-extract/two-pass-pixel-bridge.ts");
        const { createPinnedPageReplay } =
          await import("/lib/trace/record-extract/pinned-page-replay.ts");
        const { collectPageStructure } = await import("/lib/trace/record-extract/pdf-structure.ts");
        const { snapshotPdfOperators } = await import("/lib/trace/record-extract/read-adapter.ts");
        const assets = "/trace-pdfjs/6.3.289/",
          pdfjs = await import(assets + "pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        tracked.forEach((m, k) => {
          proto[m] = function (...args) {
            if (this === context) {
              const t = this.getTransform();
              calls[phase - 1].push(
                JSON.stringify([m, args.filter((a) => typeof a !== "object"), this.globalAlpha,
                  String(this.fillStyle), String(this.strokeStyle), this.lineWidth,
                  [t.a, t.b, t.c, t.d, t.e, t.f]]),
              );
            }
            return Reflect.apply(natives[k], this, args);
          };
        });
        bridge = createTwoPassPixelBridge(document);
        const bytes = await (await fetch("/__public/backdrop.pdf")).arrayBuffer();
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
        const pdfPage = await (await loading.promise).getPage(1);
        const source = snapshotPdfOperators(await pdfPage.getOperatorList(), pdfjs.OPS.constructPath);
        const sourceBefore = JSON.stringify(source),
          viewport = pdfPage.getViewport({ scale: 1 });
        const refs = [
          ...new Set(
            source.fnArray.flatMap((op, i) => (op === pdfjs.OPS.setFont ? [source.argsArray[i][0]] : [])),
          ),
        ];
        await Promise.all(refs.map((id) => new Promise((done) => pdfPage.commonObjs.get(id, done))));
        const signal = controller.signal;
        const replay = createPinnedPageReplay({ page: pdfPage, source, OPS: pdfjs.OPS, viewport, signal });
        try {
          output = await bridge.observePage({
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
                  frames.push(new Uint8ClampedArray(ctx.getImageData(0, 0, canvas.width, canvas.height).data));
                  context = undefined;
                }),
              };
            },
            getTextPaints: () =>
              collectPageStructure(
                source,
                { page: 1, width: viewport.width, height: viewport.height, transform: viewport.transform },
                pdfjs.OPS,
                replay.getRecordedBBoxes(),
              ).textPaints ?? [],
          });
        } catch (error) {
          failure = error instanceof Error ? error.message : String(error);
        }
        result = {
          dims: [viewport.width, viewport.height],
          sourceUnchanged: JSON.stringify(source) === sourceBefore,
          wholeRGBA:
            frames.length === 2 &&
            frames[0].length === frames[1].length &&
            frames[0].every((v, i) => v === frames[1][i]),
          ...(output
            ? {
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
        bridge?.dispose();
        await loading?.destroy();
        tracked.forEach((m, k) => (proto[m] = natives[k]));
        for (const key of ["EVENT", "CAP", "CAND", "NATIVE_FAULT", "PS", "RESTORE", "RUN1_CAP"])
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
    }, opt);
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
function pool(v) {
  const p = evs(v, "p-nominal");
  assert.equal(p.length, 1, PREMISE("exactly one backdrop pool selection"));
  assert.ok(p[0].P > 0 && p[0].candidates >= 2, PREMISE(`need >=2 candidates, got ${p[0].candidates}`));
  return p[0];
}
function successful(v, cls) {
  const denied = v.events.filter((e) => e.type === "reserve" && !e.ok);
  assert.equal(v.failure, null, cls(`page rejected ${v.failure} denied=${JSON.stringify(denied)}`));
  assert.equal(v.issued, true, cls("no result"));
  assert.equal(v.sourceUnchanged, true, cls("source mutated"));
  assert.equal(v.wholeRGBA, true, cls("pass frames differ"));
  assert.ok(v.calls[0].length > 0, PREMISE("no tracked native paint calls"));
  assert.deepEqual(v.calls[0], v.calls[1], cls("pass native call parity"));
}
function sameOutputs(c, b) {
  for (const key of ["assessmentJSON", "layoutJSON", "glyphJSON"])
    assert.equal(c[key], b[key], RED(`${key} differs`));
  assert.deepEqual(c.frameHashes, b.frameHashes, RED("native frame hashes differ"));
  assert.deepEqual(c.calls, b.calls, RED("native call trace differs"));
  assert.deepEqual(evs(c, "read-native"), evs(b, "read-native"), RED("native read trace differs"));
  assert.equal(c.stats.readBytes, b.stats.readBytes, RED("read debt differs"));
  assert.ok(c.stats.peakBytes <= b.stats.peakBytes, RED("logical peak increased"));
}

let bA, cA;
test("T3a GREEN: setup/planner/sparse choices exact; success, native, source, read, cap parity", async () => {
  bA = await run("baseline");
  assert.equal(bA.loaded, `baseline:${FIXTURE_SHA}`, PREMISE("baseline overlay not at real bridge id"));
  successful(bA, SETUP);
  const p = pool(bA),
    pageBytes = bA.dims[0] * bA.dims[1] * 4,
    s = at(bA, "run1-call");
  assert.equal(evs(bA, "cand-before").length, p.candidates, PREMISE("each candidate observed once"));
  assert.equal(evs(bA, "support-create").length, 1 + p.candidates, PREMISE("support = partition+candidates"));
  assert.equal(p.reads - evs(bA, "p-charge-before")[0].reads, 6 * pageBytes * p.candidates,
    PREMISE("6*pageBytes candidate read precharge"));
  assert.equal(rows(bA).filter((e) => e.i > s && ledger(e) && e.bytes === p.P).length, 1,
    PREMISE("baseline: one P-sized op after run1 (nominal release)"));
  cA = await run("product");
  console.log("BACKDROP_LEASE_PRODUCT", JSON.stringify({ loaded: cA.loaded,
    productIsBaseline: cA.loaded === `product:${FIXTURE_SHA}` }));
  successful(cA, RED);
  const setup = (v) =>
    v.events.slice(0, at(v, "run1-call")).filter((e) => !(e.type === "release" && e.bytes === p.P));
  assert.deepEqual(setup(cA), setup(bA), RED("setup/planner/sparse/support prefix changed"));
  for (const type of ["p-nominal", "p-charge-before", "planner-workspace", "sparse-pool"])
    assert.deepEqual(evs(cA, type), evs(bA, type), RED(`${type} changed`));
  sameOutputs(cA, bA);
  for (const v of [bA, cA])
    assert.ok(evs(v, "reserve").every((e) => e.maxPeak === 128 * 2 ** 20), RED("ordinary cap changed"));
  console.log("BACKDROP_LEASE_PEAK", JSON.stringify({ baseline: bA.stats.peakBytes, product: cA.stats.peakBytes }));
});

test("T3b RED: run1 inactive ledger exactly P lower, active equal, one paired lease per candidate", async () => {
  assert.ok(bA && cA, SETUP("controls unavailable"));
  const p = pool(bA),
    bs = at(bA, "run1-call"),
    bEnd = rows(bA).find((e) => e.i > at(bA, "run1-end") && e.type === "release" && e.bytes === p.P)?.i,
    cs = at(cA, "run1-call");
  assert.ok(bEnd, PREMISE("baseline post-run1 P release not found"));
  const pre = cA.events.slice(0, cs).filter(ledger).at(-1);
  assert.ok(pre?.type === "release" && pre.bytes === p.P, RED("inactive P not released immediately before run1"));
  assert.equal(cA.events[cs].resident, bA.events[bs].resident - p.P, RED("run1 entry resident not P lower"));
  const pick = (v, s) => rows(v).filter((e) => e.i > s && ledger(e) && e.bytes !== p.P);
  const B = pick(bA, bs),
    C = pick(cA, cs);
  assert.equal(C.length, B.length, RED("run1+ ledger sequence diverged"));
  B.forEach((b, k) => {
    const c = C[k];
    assert.deepEqual([c.type, c.bytes, c.tag, c.obs, c.sup, c.reads], [b.type, b.bytes, b.tag, b.obs, b.sup, b.reads],
      RED(`ledger op ${k} differs`));
    const expected = b.i < bEnd && !b.obs && !b.sup ? p.P : 0;
    assert.equal(b.resident - c.resident, expected, RED(`resident delta op ${k} ${b.type}/${b.tag ?? ""} != ${expected}`));
  });
  const ops = rows(cA).filter((e) => e.i > cs && ledger(e) && e.bytes === p.P);
  const acq = ops.filter((e) => e.type === "reserve"),
    rel = ops.filter((e) => e.type === "release");
  assert.equal(acq.length, p.candidates, RED("one acquisition per candidate"));
  assert.equal(rel.length, p.candidates, RED("one refund per acquisition; no nominal post-run1 release"));
  acq.forEach((a, k) => {
    assert.ok(a.ok && !a.obs && !a.sup, RED("acquire must precede helper creation"));
    assert.ok(a.i < rel[k].i && (acq[k + 1]?.i ?? Infinity) > rel[k].i, RED("leases overlap"));
    const between = cA.events.slice(a.i, rel[k].i);
    assert.ok(between.some((e) => e.type === "abo-dispose") &&
      between.some((e) => e.type === "support-dispose" && e.index > 0), RED("refund before both disposals"));
    assert.ok(!rel[k].obs && !rel[k].sup, RED("refund while helper referenced"));
  });
  assert.ok(ops.every((e) => e.i < at(cA, "run1-end")), RED("P op after run1 (double close)"));
});

test("T1 RED: inactive held P blocks a genuine after-read reserve; returned lease lets the page finish", async () => {
  assert.ok(bA && cA, SETUP("controls unavailable"));
  const p = pool(bA),
    end = at(bA, "run1-end"),
    R = rows(bA);
  const cand = new Set(evs(bA, "cand-before").map((e) => e.paintId));
  const lastClose = Math.max(...R.filter((e) => e.type === "after-backdrop-done" && cand.has(e.paintId)).map((e) => e.i));
  const t0 = afterReads(bA).find((e) => e.i > lastClose && e.i < end && e.tagCand === false &&
    e.nominalP === p.P && !e.obs && !e.sup);
  assert.ok(t0, PREMISE("no inactive after-read after the last candidate close"));
  const need = Math.max(...R.filter((e) => e.type === "reserve" && e.i >= t0.i && e.i < end)
    .map((e) => e.resident + e.bytes)) - p.P;
  const cap = t0.resident + t0.bytes - 1;
  assert.ok(need <= cap && cap < t0.maxPeak, PREMISE(`empty stage-cap window need=${need} cap=${cap}`));
  const opt = { afterReadCap: { ordinal: t0.ordinal, cap }, restore: true };
  const b = await run("baseline", opt);
  assert.equal(b.failure, LIMIT, PREMISE(`baseline did not reject at stage cap: ${b.failure}`));
  const denied = rows(b).filter((e) => e.type === "reserve" && !e.ok);
  assert.equal(denied.length, 1, PREMISE("baseline must deny exactly once"));
  const d = denied[0];
  assert.deepEqual([d.tag, d.tagCand, d.bytes, d.resident, d.maxPeak, d.nominalP, d.obs, d.sup],
    ["after-read", false, t0.bytes, t0.resident, cap, p.P, false, false],
    PREMISE("denial is not oldP-held / no-active-helper after-read"));
  assert.deepEqual(b.events.slice(0, d.i), bA.events.slice(0, t0.i), PREMISE("prefix before denial diverged"));
  assert.equal(b.events.slice(d.i).filter((e) => e.type === "read-native").length, 0,
    PREMISE("native read after denied reserve"));
  console.log("BACKDROP_LEASE_INACTIVE_STAGE", JSON.stringify({ ordinal: t0.ordinal, bytes: t0.bytes, cap, need, P: p.P }));
  const c = await run("product", opt);
  assert.equal(c.failure, null, RED("inactive backdropPool still held at staged after-read reserve"));
  successful(c, RED);
  sameOutputs(c, bA);
  const r = afterReads(c)[t0.ordinal];
  assert.deepEqual([r.ok, r.resident, r.maxPeak], [true, t0.resident - p.P, cap], RED("stage reserve not from returned P"));
});

test("T2 GREEN control: active held P fails identically; setup denial acquires/refunds nothing", async () => {
  assert.ok(bA, SETUP("control unavailable"));
  const p = pool(bA);
  const t = afterReads(bA).find((e) => e.tagCand && e.obs && e.sup && e.nominalP === p.P);
  assert.ok(t, PREMISE("no active candidate after-read"));
  const opt = { afterReadCap: { ordinal: t.ordinal, cap: t.resident + t.bytes - 1 } };
  const b = await run("baseline", opt),
    c = await run("product", opt);
  const deny = (v) => rows(v).filter((e) => e.type === "reserve" && !e.ok)
    .map(({ tag, tagCand, bytes, resident, obs, sup, nominalP }) => ({ tag, tagCand, bytes, resident, obs, sup, nominalP }));
  assert.equal(b.failure, LIMIT, PREMISE("baseline active stage did not reject"));
  assert.deepEqual(deny(b), [{ tag: "after-read", tagCand: true, bytes: t.bytes, resident: t.resident,
    obs: true, sup: true, nominalP: p.P }], PREMISE("baseline active denial shape"));
  assert.equal(c.failure, LIMIT, RED("active-P control changed error"));
  assert.deepEqual(deny(c), deny(b), RED("active-P control must fail at same reserve/resident"));
  const bs = await run("baseline", { setupDeny: true }),
    cs = await run("product", { setupDeny: true });
  assert.equal(bs.failure, LIMIT, PREMISE("setup P reserve denial not reached"));
  assert.equal(cs.failure, bs.failure, RED("setup denial error changed"));
  assert.deepEqual(cs.events, bs.events, RED("no-acquire setup failure added lease events"));
});

test("T5 RED: lease contract under acquire/dispose/main/abort faults", async (t) => {
  assert.ok(bA, SETUP("control unavailable"));
  const p = pool(bA),
    first = afterReads(bA).find((e) => e.tagCand),
    cand0 = evs(bA, "cand-before")[0];
  assert.ok(first && cand0, PREMISE("first candidate rows"));
  const mains = {
    ok: {},
    resource: { afterReadCap: { ordinal: first.ordinal, cap: first.resident + first.bytes - 1 } },
    native: { nativeFault: true },
  };
  const cells = [];
  for (const [main, mo] of Object.entries(mains))
    for (const abo of [undefined, "error"])
      for (const sup of [undefined, "error"])
        if (main !== "ok" || abo || sup)
          cells.push({ name: `${main}/abo:${abo ?? "ok"}/sup:${sup ?? "ok"}`, opt: { ...mo, aboDispose: abo, supportDispose: sup } });
  cells.push(
    { name: "ok/abo:undefined", opt: { aboDispose: "undefined" } },
    { name: "ok/abo:limit", opt: { aboDispose: "limit" } },
    { name: "resource/sup:limit", opt: { ...mains.resource, supportDispose: "limit" } },
    { name: "native/sup:undefined", opt: { ...mains.native, supportDispose: "undefined" } },
    { name: "abort-at-candidate", opt: { abortAtCand: 0 } },
    { name: "acquire-denied", opt: { candDeny: { ordinal: 0, cap: cand0.resident - 1 } }, deny: true },
  );
  const fired = (v, key) => v.events.some((e) => e.type === "fault" && e.key === key);
  const disposals = (v) => v.events.filter((e) => e.type === "abo-dispose" ||
    (e.type === "support-dispose" && e.index > 0)).map((e) => `${e.type}:${e.index}`);
  for (const cell of cells)
    await t.test(cell.name, async () => {
      const b = await run("baseline", cell.opt),
        c = await run("product", cell.opt);
      assert.notEqual(b.failure, null, PREMISE("baseline fault did not fail the page"));
      if (cell.opt.aboDispose) assert.ok(fired(b, "abo"), PREMISE("abo dispose fault not reached"));
      if (cell.opt.supportDispose) assert.ok(fired(b, "support"), PREMISE("support dispose fault not reached"));
      if (cell.opt.nativeFault) assert.ok(fired(b, "native"), PREMISE("native fault not reached"));
      if (cell.opt.afterReadCap || cell.deny)
        assert.ok(b.events.some((e) => e.type === "reserve" && !e.ok), PREMISE("staged denial not reached"));
      assert.equal(c.failure, b.failure, RED("public first-error precedence changed"));
      assert.equal(c.issued, false, RED("partial result issued"));
      const s = at(c, "run1-call");
      assert.ok(s >= 0, SETUP("run1 not reached"));
      const ops = rows(c).filter((e) => e.i > s && ledger(e) && e.bytes === p.P);
      if (cell.deny) {
        assert.deepEqual(ops.map((e) => [e.type, e.ok, e.obs, e.sup]), [["reserve", false, false, false]],
          RED("acquire must be denied before helper creation, refund 0"));
        assert.equal(evs(c, "support-create").length, 1, RED("helper created without lease"));
        return;
      }
      const refund = !cell.opt.aboDispose && !cell.opt.supportDispose;
      const acq = ops.filter((e) => e.type === "reserve"),
        rel = ops.filter((e) => e.type === "release");
      assert.deepEqual(acq.map((e) => e.ok), [true], RED("exactly one successful acquisition"));
      assert.equal(rel.length, refund ? 1 : 0,
        RED(refund ? "proven close must refund P once" : "unproven disposal must not refund P"));
      assert.deepEqual(disposals(c), disposals(b), RED("dispose attempts/order changed"));
      if (refund) {
        const between = c.events.slice(acq[0].i, rel[0].i);
        assert.ok(between.some((e) => e.type === "abo-dispose") &&
          between.some((e) => e.type === "support-dispose" && e.index > 0), RED("refund before both disposals"));
      }
    });
});

test("T4 GREEN guard (stage B): both witness selectors and finish retain identical", async () => {
  const b = await run("baseline", { pdf: "b" });
  const wp = evs(b, "witness-pool")[0];
  if (b.failure || !wp?.groups)
    throw new Error(PREMISE(`stage B mode-2 page: failure=${b.failure} groups=${wp?.groups ?? 0}`));
  successful(b, SETUP);
  pool(b);
  const W = (v) => v.events
    .filter((e) => e.type === "witness-hint" || e.type === "witness-select" ||
      (e.type === "reserve" && e.tag === "witness-retain"))
    .map((e) => ({ type: e.type, hint: e.finishExtraHint, limit: e.witnessFinishPeakLimit,
      selected: e.selectedFinishExtra, bytes: e.type === "reserve" ? e.bytes : undefined,
      ok: e.ok, obs: e.obs, sup: e.sup }));
  assert.ok(W(b).some((e) => e.type === "witness-select"), PREMISE("selectPeakLimit not exercised"));
  console.log("BACKDROP_LEASE_WITNESS_STATES",
    JSON.stringify(W(b).map((e) => [e.type, e.obs || e.sup ? "active" : "inactive"])));
  const c = await run("product", { pdf: "b" });
  successful(c, RED);
  sameOutputs(c, b);
  assert.deepEqual(W(c), W(b), RED("witness hint/selection/retain drifted"));
  const s = at(b, "run1-call"),
    e1 = at(b, "run1-end");
  const cap = Math.max(...rows(b).filter((e) => e.type === "reserve" && e.i > s && e.i < e1 &&
    e.tag !== "witness-retain").map((e) => e.resident + e.bytes));
  const bound = Math.min(wp.witnessPeakLimit, 128 * 2 ** 20 - wp.witnessPeakLimit);
  const hint = evs(b, "witness-hint")[0];
  if (!(cap - hint.resident < bound)) throw new Error(PREMISE(`headroom cannot bind hint (${cap - hint.resident}>=${bound})`));
  const opt = { pdf: "b", run1Cap: cap, restore: true };
  const bl = await run("baseline", opt);
  if (bl.failure) throw new Error(PREMISE(`lowered stage B baseline failed: ${bl.failure}`));
  assert.ok(evs(bl, "witness-hint")[0].finishExtraHint < bound, PREMISE("hint not headroom-bound"));
  const cl = await run("product", opt);
  assert.equal(cl.failure, null, RED("headroom-bound witness stage failed on product"));
  sameOutputs(cl, bl);
  assert.deepEqual(W(cl), W(bl), RED("headroom-bound witness selection drifted (unshadowed P)"));
});
```

### rootBaselinePremises

Root verifies each of these; the model has not executed any of them.

- **BP1.** The fixture SHA is `2044…`. The product SHA is logged, and before implementation `productIsBaseline` is true.
- **BP2.** The overlay is effective: `bA.loaded === "baseline:2044…"`.
- **BP3.** Every anchor is unique in both files (no MISSING_ANCHOR). For page-support, the `abo-dispose` anchor relies on the `type ActualRegionBinding` suffix.
- **BP4.** PDF A succeeds on the baseline with P > 0, at least 2 candidates, `support-create` = 1 + candidates, and a precharge of exactly 6·pageBytes·n.
- **BP5.** There is an inactive after-read t0 after the last candidate close, and `need ≤ cap`.
- **BP6.** The staged baseline is denied exactly at t0, with `nominalP = P`, `obs = sup = false`, an identical prefix, and no native read after the denial. This is the "old P held, no active objects" proof.
- **BP7.** An active candidate after-read exists and the baseline denies there.
- **BP8.** Stage B (staged): PDF B yields `witnessGroups > 0`, P > 0, and an exercised `selectPeakLimit`. Otherwise it reports MISSING_PREMISE; root may substitute a public mode-2 fixture.
- **BP9.** Static greps as listed under risks: no catch-and-continue of bridge reserve/retain LIMIT, and selector call sites limited to the preamble and finish.
- **BP10.** Grep for consumers that compare `peakBytes` across implementations.

### expectedRED

Expected results on the current product, before implementation:

| Test | Expected result |
|---|---|
| T1 | `RED: inactive backdropPool still held at staged after-read reserve` |
| T3b | `RED: inactive P not released immediately before run1` |
| T5 | Every non-deny cell reports `RED: exactly one successful acquisition`; the deny cell reports `RED: acquire must be denied…` |
| T3a, T2 | GREEN |
| T4 | GREEN, or MISSING_PREMISE for stage B |

T4 is a parity guard and cannot be RED before implementation. Optional "test the test": a mutant that adds `release(P)` before run1 and `reserve(P)` after it, with no shadow, should fail the lowered-headroom stage of T4.

How to classify results: anything prefixed MISSING_ANCHOR, MISSING_PREMISE, or SETUP_FAIL is a harness or fixture issue, not a RED. Only messages prefixed `RED:` count.

## implementationGate

1. Root copies the current bridge to the fixture path, verifies SHA `2044…`, and adds the test file.
2. Root runs the pretests and confirms that classification matches expectedRED and that every BP holds. Root also reruns `two-pass-pixel-bridge.test.mjs`, `bridge-sparse-lifetime-budget.test.mjs`, and `observed-read.test.mjs`, which should all be GREEN.
3. Commit the pretests and fixture. Do not touch the product.
4. Implement the one-file change in §algorithm. Every anchor in `BRIDGE_PATCHES` must remain byte-identical.
5. Rerun everything: all GREEN, T4 non-premise if stage B is available, and the existing regressions unchanged.
6. If BP9 fails, apply the shadow-debit `retainBytes` guard. If T4 cannot be made exact, fall back to the no-witness variant (`witnessGroups.length` → original lifetime) and add a test that checks the fallback against the baseline.
7. Final Opus review plus CI. No deployment.