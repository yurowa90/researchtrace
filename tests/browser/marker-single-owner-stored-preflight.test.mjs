// Public H0/B1 stored-owner observation only; execution belongs to the coordinator.
// No marker query, refusal bypass, candidate, or product-acceptance assertion.
// Reader source proofs do not certify the bridge's private two-pass proof lists.
import { viteZodPrefix } from "./vite-zod-path.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";
import { protectedPixelFixture } from "../fixtures/record-extract/protected-pixel-corpus.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const observedPath = "/lib/trace/record-extract/observed-read.ts";
const observedSha = "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa";
const contractPath = "tests/fixtures/record-extract/marker-single-owner-contract.json";
const contractSha = "e2989f11538bc89f851c1d0674afa8b84bcddabfd439e3d3090623b16b79e044";
const pdfjsSha = "495588717f62303a839e91a5343deebf1b41f52e2f9f6361e73dee6ea6a4355e";
const assets = "/trace-pdfjs/6.3.289/";
const pdfPath = "/tests/fixtures/record-extract/pdf/synthetic-marker-single-owner-full-base.pdf";
const pdfSha = "8e7f4cf0ed0ce440c589583a78129846d1bfd73b0aa33ff422129faf6236dbfc";
// Independently rendered original PDF.js bbox, frozen before this reader test;
// this is not copied from the observed reader or inferred from the layout.
const originalNativeBBox = [0.2265625, 0.4921875, 0.2421875, 0.5078125];
const anchor = "        const covers = (\n";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

// The same single seam as marker-owner-preflight, after expectedOwners and before
// covers. Only copied numeric leaves escape. No pixels API/query is invoked.
const hook = String.raw`
        if (number === 2) {
          const soNeed = (ok) => { if (!ok) throw Error("SINGLE_OWNER_SOURCE_PREMISE"); };
          let soOrder = -1;
          for (let i = 0; i < captured.fnArray.length; i++)
            if (captured.fnArray[i] === OPS.showText) soOrder = i;
          soNeed(soOrder >= 0);
          const soArgs = captured.argsArray[soOrder];
          soNeed(Array.isArray(soArgs) && soArgs.length === 1 && Array.isArray(soArgs[0]));
          const soRaw = soArgs[0];
          soNeed(soRaw.length === 2 && soRaw.every((g, i) => g && typeof g === "object" &&
            g.unicode === String(i + 1) && g.width === 500 && typeof g.fontChar === "string"));
          let soFont, soScale, soMatrix, soMode, soSize, soTc, soTw, soTs;
          for (let i = 0; i < soOrder; i++) {
            const op = captured.fnArray[i], args = captured.argsArray[i];
            if (op === OPS.setFont) { soFont = args[0]; soSize = args[1]; }
            else if (op === OPS.setHScale) soScale = args[0];
            else if (op === OPS.setTextMatrix) soMatrix = Array.from(args[0]);
            else if (op === OPS.setTextRenderingMode) soMode = args[0];
            else if (op === OPS.setCharSpacing) soTc = args[0];
            else if (op === OPS.setWordSpacing) soTw = args[0];
            else if (op === OPS.setTextRise) soTs = args[0];
          }
          soNeed(soSize === 10 && soScale === 42.85714 && soMode === 0 &&
            soTc === 0 && soTw === 0 && soTs === 0 && soMatrix.length === 6 &&
            soMatrix.every((n,i) => n === [1,0,0,1,170,525][i]));
          const soLayouts = output.layoutItems.filter((row) => row.operatorOrder === soOrder);
          const soActual = output.glyphs.filter((row) => row.operatorOrder === soOrder);
          const soProofs = (structure.textPaints ?? []).filter((row) => row.order === soOrder);
          const soStored = expectedOwners.get(soOrder);
          soNeed(soLayouts.length === 1 && soLayouts[0].text === "12" &&
            soActual.length === 2 && soProofs.length === 1 && soStored);
          const soGlyphs = soActual.map((g,i) => {
            soNeed(g.glyphOrdinal === i && g.unicode === soRaw[i].unicode &&
              g.fontRef === soFont && g.fontChar === soRaw[i].fontChar && g.paints.length === 1);
            const p = g.paints[0];
            soNeed(p.kind === "fill" && p.callOrdinal === i && p.bbox && p.bbox.length === 4);
            return [g.operatorOrder,g.glyphOrdinal,g.unicode.codePointAt(0),soRaw[i].width,
              p.callOrdinal,0,...p.bbox];
          });
          globalThis.__SINGLE_OWNER_STORED__?.({
            page: 2, order: soOrder,
            cells: sourceCells.map((cell,id) => [id,cell.x0,cell.y0,cell.x1,cell.y1]),
            layout: [soLayouts[0].x,soLayouts[0].y,soLayouts[0].width,soLayouts[0].height],
            stored: [soStored.owner === undefined ? -1 : soStored.owner,soStored.ambiguous ? 1 : 0],
            storedBoxes: soStored.boxes.map((box) => [...box]),
            glyphs: soGlyphs,
            proof: [soProofs[0].order,soProofs[0].visible ? 1 : 0,...soProofs[0].bbox],
          });
        }
`;

async function readCase(browser, enabled, zodPrefix) {
  let server, cache, context;
  let applied = 0;
  try {
    cache = await mkdtemp(resolve(tmpdir(), "p8-stored-owner-"));
    server = await createServer({
      root,
      configFile: false,
      envDir: false,
      cacheDir: cache,
      optimizeDeps: { noDiscovery: true },
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0, hmr: false },
      plugins: enabled
        ? [
            {
              name: "public-single-owner-numeric-copy",
              enforce: "pre",
              transform(code, id) {
                const canonical = resolve(root, observedPath.slice(1));
                if (id.split("?")[0] !== canonical) return;
                assert.equal(id, canonical, "CANONICAL_OBSERVED_MODULE_ONLY");
                assert.equal(hash(code), observedSha, "RAW_OBSERVED_PIN");
                assert.equal(code.split(anchor).length, 2, "UNIQUE_AFTER_OWNERS_SEAM");
                const transformed = code.replace(anchor, hook + anchor);
                assert.equal(transformed.replace(hook, ""), code, "EXACT_ORIGINAL_RECOVERY");
                assert.equal(++applied, 1, "SINGLE_TRANSFORM");
                return { code: transformed, map: null };
              },
            },
          ]
        : [],
    });
    await server.listen();
    const origin = server.resolvedUrls.local[0];
    context = await browser.newContext({ serviceWorkers: "block" });
    const denied = [],
      errors = [];
    const page = await context.newPage();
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
          body: '<!doctype html><html dir="ltr"><title>Public stored owner premise</title></html>',
        });
      if (
        url.pathname === pdfPath ||
        url.pathname.startsWith(assets) ||
        url.pathname.startsWith("/lib/trace/") ||
        (url.pathname.startsWith(zodPrefix) && url.pathname.endsWith(".js"))
      )
        return route.continue();
      denied.push(url.pathname);
      return route.abort();
    });
    await page.goto(origin);
    const value = await page.evaluate(
      async ({ pdfPath, pdfSha, parseContext }) => {
        const { createObservedRecordReader } =
          await import("/lib/trace/record-extract/observed-read.ts");
        const pdfjs = await import("/trace-pdfjs/6.3.289/pdf.mjs");
        if (pdfjs.version !== "6.3.289") throw Error("PINNED_RUNTIME");
        const assets = "/trace-pdfjs/6.3.289/";
        pdfjs.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.mjs";
        const response = await fetch(pdfPath);
        if (!response.ok) throw Error("PUBLIC_INPUT_REQUIRED");
        const bytes = await response.arrayBuffer();
        const actual = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
          .map((n) => n.toString(16).padStart(2, "0"))
          .join("");
        if (actual !== pdfSha) throw Error("SERVED_INPUT_PIN");
        const reader = createObservedRecordReader(document, pdfjs);
        const captures = [],
          canvases = [],
          contexts = [];
        let loading,
          snapshot,
          hits = 0,
          destroyed = false;
        globalThis.__SINGLE_OWNER_STORED__ = (copy) => {
          snapshot = structuredClone(copy);
          hits++;
        };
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
          if (pdf.numPages !== 3) throw Error("THREE_PAGES_REQUIRED");
          const originalGetPage = pdf.getPage.bind(pdf),
            wrapped = new WeakSet();
          pdf.getPage = async (pageNumber) => {
            const current = await originalGetPage(pageNumber);
            if (!wrapped.has(current)) {
              wrapped.add(current);
              const originalRender = current.render.bind(current);
              current.render = (options) => {
                const canvas = options.canvas,
                  ctx = options.canvasContext ?? canvas.getContext("2d");
                canvases.push(canvas);
                contexts.push(ctx);
                const index = captures.length,
                  task = originalRender(options);
                // Register before returning the original task. Copy the full RGBA
                // synchronously on completion, before reader disposal can clear it.
                const capture = task.promise.then(() => {
                  if (!ctx || canvas.width !== 750 || canvas.height !== 1050)
                    throw Error("FULL_FRAME_REQUIRED");
                  const rgba = new Uint8Array(ctx.getImageData(0, 0, 750, 1050).data),
                    chunks = [];
                  for (let i = 0; i < rgba.length; i += 32768)
                    chunks.push(String.fromCharCode(...rgba.subarray(i, i + 32768)));
                  return {
                    index,
                    page: pageNumber,
                    width: 750,
                    height: 1050,
                    rgba: btoa(chunks.join("")),
                  };
                });
                capture.catch(() => {});
                captures.push(capture);
                return task;
              };
            }
            return current;
          };
          const result = await reader.read(
            pdf,
            { ...parseContext, sha256: actual, layoutVersion: "TRACE-auto-2" },
            new AbortController().signal,
          );
          const frames = await Promise.all(captures);
          await reader.destroy();
          await loading.destroy();
          destroyed = true;
          return {
            result,
            frames,
            snapshot,
            hits,
            cleanup: {
              readerAndDocumentDestroyed: destroyed,
              canvasesReleased:
                canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0),
              contextsRestored: contexts.every((ctx) =>
                ["fillText", "strokeText", "clip", "save", "restore", "drawImage"].every(
                  (key) => !Object.hasOwn(ctx, key),
                ),
              ),
            },
          };
        } finally {
          delete globalThis.__SINGLE_OWNER_STORED__;
          try {
            await reader.destroy();
          } finally {
            if (!destroyed) await loading?.destroy();
          }
        }
      },
      {
        pdfPath,
        pdfSha,
        parseContext: { ...protectedPixelFixture().context, extractorVersion: "TRACE-extract-2" },
      },
    );
    assert.deepEqual(denied, [], "LOOPBACK_GET_ALLOWLIST_ONLY");
    assert.deepEqual(errors, [], "NO_PAGE_ERRORS");
    assert.equal(applied, enabled ? 1 : 0);
    return value;
  } finally {
    try {
      await context?.close();
    } finally {
      try {
        await server?.close();
      } finally {
        if (cache) await rm(cache, { recursive: true, force: true });
      }
    }
  }
}

function containingCells(cells, box) {
  return cells
    .filter(
      ([, l, t, r, b]) =>
        box[0] >= l && box[1] >= t && box[0] + box[2] <= r && box[1] + box[3] <= b,
    )
    .map(([id]) => id);
}
function numericOnly(value) {
  return Array.isArray(value)
    ? value.every(numericOnly)
    : typeof value === "number" && Number.isFinite(value);
}

test(
  "single declared non-target owner is stored without changing reader JSON or native frames",
  { timeout: 240000 },
  async (t) => {
    const raw = await readFile(resolve(root, contractPath));
    assert.equal(hash(raw), contractSha, "FROZEN_CONTRACT");
    const contract = JSON.parse(raw);
    assert.equal(contract.variants.full.sha256, pdfSha);
    assert.equal(contract.variants.full.file, pdfPath.split("/").at(-1));
    assert.equal(hash(await readFile(resolve(root, pdfPath.slice(1)))), pdfSha);
    assert.equal(hash(await readFile(resolve(root, observedPath.slice(1)))), observedSha);
    assert.equal(
      hash(await readFile(resolve(root, "public", assets.slice(1), "pdf.mjs"))),
      pdfjsSha,
    );
    assert.equal(
      hash(await readFile(resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"))),
      "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
    );
    const zodPrefix = await viteZodPrefix(root);
    const browser = await chromium.launch({ headless: true });
    try {
      const off = await readCase(browser, false, zodPrefix);
      const on = await readCase(browser, true, zodPrefix);
      assert.equal(
        JSON.stringify(on.result),
        JSON.stringify(off.result),
        "COMPLETE_READER_JSON_UNCHANGED",
      );
      assert.equal(off.hits, 0);
      assert.equal(on.hits, 1, "PAGE2_POST_STORED_OWNER_HOOK_REACHED_ONCE");
      for (const run of [off, on]) {
        assert.deepEqual(
          run.frames.map((f) => f.page),
          [1, 1, 2, 2, 3, 3],
          "ORIGINAL_TWO_PASS_ORDER",
        );
        assert.deepEqual(run.cleanup, {
          readerAndDocumentDestroyed: true,
          canvasesReleased: true,
          contextsRestored: true,
        });
      }
      for (let i = 0; i < off.frames.length; i++) {
        const { rgba: a, ...before } = off.frames[i],
          { rgba: b, ...after } = on.frames[i];
        assert.deepEqual(after, before);
        const aa = Buffer.from(a, "base64"),
          bb = Buffer.from(b, "base64");
        assert.equal(aa.length, 750 * 1050 * 4);
        assert.equal(Buffer.compare(aa, bb), 0, "FULL_RGBA_BYTES_UNCHANGED");
      }
      const s = on.snapshot;
      assert.equal(s.page, 2);
      assert.equal(Number.isSafeInteger(s.order) && s.order >= 0, true);
      for (const value of Object.values(s))
        assert.equal(numericOnly(value), true, "NUMERIC_COPIES_ONLY");
      const scale = 42.85714 / 100,
        right = 170 + 2 * 500 * 10 * 0.001 * scale;
      const expectedLayout = [170 / 750, 515 / 1050, (right - 170) / 750, 10 / 1050];
      s.layout.forEach((v, i) =>
        assert.ok(Math.abs(v - expectedLayout[i]) < 1e-12, "SOURCE_ADVANCE_LAYOUT_MATH"),
      );
      assert.deepEqual(s.storedBoxes, [s.layout]);
      const owners = containingCells(s.cells, s.layout);
      assert.equal(owners.length, 1, "ALL_SOURCE_CELLS_UNIQUE_CONTAINMENT");
      const declared = s.cells.filter((row) =>
        row.slice(1).every((v, i) => v === contract.geometry.expectedOwnerNormalized[i]),
      );
      const target = s.cells.filter((row) =>
        row.slice(1).every((v, i) => v === contract.geometry.targetNormalized[i]),
      );
      assert.equal(declared.length, 1);
      assert.equal(target.length, 1);
      assert.equal(owners[0], declared[0][0]);
      assert.notEqual(owners[0], target[0][0]);
      assert.deepEqual(s.stored, [owners[0], 0], "STORED_OWNER_MATCHES_INDEPENDENT_SOURCE_OWNER");
      assert.equal(s.glyphs.length, 2);
      for (const [i, g] of s.glyphs.entries()) {
        assert.deepEqual(g.slice(0, 6), [s.order, i, 49 + i, 500, i, 0]);
        assert.deepEqual(
          containingCells(s.cells, g.slice(6)),
          owners,
          "ACTUAL_PAINT_OWNER_AGREES_WITH_SOURCE_OWNER",
        );
      }
      const [l, top, r, bottom] = originalNativeBBox;
      assert.deepEqual(
        s.proof,
        [s.order, 1, l, top, r - l, bottom - top],
        "SOURCE_PROOF_MATCHES_FROZEN_ORIGINAL_NATIVE_BBOX",
      );
      assert.ok(
        l < 0.52 && r > 0.24 && top < 0.53 && bottom > 0.485,
        "RECORDED_BBOX_INTRUDES_TARGET",
      );
      t.diagnostic(
        JSON.stringify({
          scope: "H0/B1 stored source owner only",
          order: s.order,
          storedOwner: s.stored[0],
          ambiguous: false,
          glyphOrdinals: [0, 1],
          framesCompared: 6,
          privateBridgeTwoPassProofEquality: "NOT_PROVEN",
          productAcceptance: "NOT_ASSERTED",
        }),
      );
    } finally {
      await browser.close();
    }
  },
);
