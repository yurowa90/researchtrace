// B7/RP2 public native pretest on the frozen H0/H1 single-owner input.
// Root executes the native browser. This additive hook makes one live bridge
// query after owner-map construction; original reader decisions remain intact.
// baseline-red proves the old refusal first, then fails only the verified expectation.
// Candidate setup failures are premises, never a behavior RED.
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
const mode = process.env.P8_MARKER_SUPPORT_MODE ?? "candidate";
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

// The same single seam as H1, after expectedOwners and before covers. The
// additional call uses the original marker and exact original target tile.
// It supplies no owner, support or trust assertion to the bridge.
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
          const soTargets = sourceCells.map((cell,id) => ({cell,id})).filter(({cell}) =>
            cell.x0 === .24 && cell.y0 === .485 && cell.x1 === .52 && cell.y1 === .53);
          soNeed(soTargets.length === 1 && soTargets[0].cell.items.length === 0);
          const soTarget = soTargets[0];
          const soMarkers = output.pixels.geometry().filter((row) => row.callOrdinal === 0 &&
            row.segments.length === 1 && row.segments[0].x0 === .24 &&
            row.segments[0].y0 === .485 && row.segments[0].x1 === .52 && row.segments[0].y1 === .53);
          soNeed(soMarkers.length === 1);
          const soMarker = soMarkers[0];
          soNeed(captured.fnArray[soMarker.operatorOrder] === OPS.constructPath &&
            captured.argsArray[soMarker.operatorOrder][0] === OPS.stroke);
          const soTile = [soTarget.cell.x0,soTarget.cell.y0,
            soTarget.cell.x1-soTarget.cell.x0,soTarget.cell.y1-soTarget.cell.y0];
          const soCrossing = (structure.textPaints ?? []).filter(({bbox:b}) =>
            b[0] < soTile[0]+soTile[2] && b[0]+b[2] > soTile[0] &&
            b[1] < soTile[1]+soTile[3] && b[1]+b[3] > soTile[1]);
          soNeed(soCrossing.some((p) => p.order === soOrder));
          output.pixels.assertCurrentSourceFonts();
          const soReply = output.pixels.inspectMarker(soMarker.paintId, [soTile]);
          output.pixels.assertCurrentSourceFonts();
          const soDirect = {status:soReply.status,
            reason:soReply.status === "verified" ? null : soReply.reason};
          globalThis.__SINGLE_OWNER_STORED__?.({
            page: 2, order: soOrder,
            target: [soTarget.id,...soTile,soTarget.cell.items.length],
            marker: [soMarker.paintId,soMarker.operatorOrder],
            crossingOrders: soCrossing.map((p) => p.order),
            direct: soDirect,
            cells: sourceCells.map((cell,id) => [id,cell.x0,cell.y0,cell.x1,cell.y1]),
            layout: [soLayouts[0].x,soLayouts[0].y,soLayouts[0].width,soLayouts[0].height],
            stored: [soStored.owner === undefined ? -1 : soStored.owner,soStored.ambiguous ? 1 : 0],
            storedBoxes: soStored.boxes.map((box) => [...box]),
            glyphs: soGlyphs,
            proof: [soProofs[0].order,soProofs[0].visible ? 1 : 0,...soProofs[0].bbox],
          });
        }
`;

const pairedInputs = Object.freeze({
  grouped: {
    file: "synthetic-marker-bbox-pair-grouped.pdf",
    sha: "4ba21029ca3ed961ec34e2335da4b1409eae812175cfb03828d63a298881bff1",
  },
  split: {
    file: "synthetic-marker-bbox-pair-split.pdf",
    sha: "a64266e88d1f7cf574c971b37d854f63c5d2454e1a97538d235b82319db4328b",
  },
  tj: {
    file: "synthetic-marker-bbox-pair-tj.pdf",
    sha: "698ee00190dc4c9ad58e0da3d8140a9f8c548c4b895032b49855cfca6821d879",
  },
});
const pairedHook = String.raw`
        if (number === 2) {
          const ngNeed = (ok) => { if (!ok) throw Error("PAIRED_OWNER_PREMISE"); };
          const ngMeaningful = output.layoutItems.filter((r) => r.text.trim());
          const ngLast = ngMeaningful[ngMeaningful.length-1];
          ngNeed(ngLast);
          const ngProbe = ngLast.text.replace(/\s/gu, "") === "12" ? [ngLast] : ngMeaningful.slice(-2);
          ngNeed(ngProbe.map((r) => r.text.replace(/\s/gu, "")).join("") === "12");
          const ngOrders = ngProbe.map((r) => r.operatorOrder);
          const ngTargets = sourceCells.map((cell,id) => ({cell,id})).filter(({cell}) =>
            cell.x0 === .24 && cell.y0 === .485 && cell.x1 === .52 && cell.y1 === .53);
          ngNeed(ngTargets.length === 1 && ngTargets[0].cell.items.length === 0);
          const ngTarget = ngTargets[0];
          const ngMarkers = output.pixels.geometry().filter((r) => r.callOrdinal === 0 && r.segments.length === 1 &&
            r.segments[0].x0 === .24 && r.segments[0].y0 === .485 && r.segments[0].x1 === .52 && r.segments[0].y1 === .53);
          ngNeed(ngMarkers.length === 1);
          const ngMarker = ngMarkers[0];
          ngNeed(captured.fnArray[ngMarker.operatorOrder] === OPS.constructPath &&
            captured.argsArray[ngMarker.operatorOrder][0] === OPS.stroke);
          const ngTile = [.24,.485,.52-.24,.53-.485];
          output.pixels.assertCurrentSourceFonts();
          const ngReply = output.pixels.inspectMarker(ngMarker.paintId,[ngTile]);
          output.pixels.assertCurrentSourceFonts();
          globalThis.__SINGLE_OWNER_STORED__?.({
            page:2, target:[ngTarget.id,...ngTile,0],marker:[ngMarker.paintId,ngMarker.operatorOrder],
            cells:sourceCells.map((c,id)=>[id,c.x0,c.y0,c.x1,c.y1]),
            layouts:ngProbe.map((r)=>[r.operatorOrder,r.x,r.y,r.width,r.height]),
            probeProofs:(structure.textPaints??[]).filter((r)=>ngOrders.includes(r.order))
              .map((r)=>[r.order,r.visible?1:0,...r.bbox]),
            crossingOrders:(structure.textPaints??[]).filter((r)=>
              r.bbox[0]<ngTile[0]+ngTile[2]&&r.bbox[0]+r.bbox[2]>ngTile[0]&&
              r.bbox[1]<ngTile[1]+ngTile[3]&&r.bbox[1]+r.bbox[3]>ngTile[1]).map((r)=>r.order),
            owners:ngOrders.map((order)=>{
              const r=expectedOwners.get(order);ngNeed(r);
              return [order,r.owner===undefined?-1:r.owner,r.ambiguous?1:0,r.boxes.map((b)=>[...b])];
            }),
            direct:{status:ngReply.status,reason:ngReply.status==="verified"?null:ngReply.reason},
          });
        }
`;
const registrationAnchor = "          markersPrepared = true;";
const registrationHook = String.raw`
          if (number === 2) globalThis.__SINGLE_OWNER_STORED__?.({
            registration:[...registeredMarkers],boundaries:[...registeredBoundaries]
          });
`;

let createCandidate;
async function requireCandidateAPI() {
  if (createCandidate) return createCandidate;
  let api;
  try {
    api = await import("../../scripts/p8-marker-support-candidate.mjs");
  } catch (cause) {
    throw new Error("MARKER_SUPPORT_CANDIDATE_API_ABSENT_PREMISE_RED", { cause });
  }
  assert.equal(typeof api.createMarkerSupportCandidate, "function", "SUPPORT_CANDIDATE_API");
  createCandidate = api.createMarkerSupportCandidate;
  return createCandidate;
}

async function readCase(browser, enabled, zodPrefix, candidateEnabled = false, kind = "single") {
  const input =
    kind === "single" ? { file: pdfPath.split("/").at(-1), sha: pdfSha } : pairedInputs[kind];
  const inputPath = "/tests/fixtures/record-extract/pdf/" + input.file;
  const activeHook = kind === "single" ? hook : pairedHook;
  assert.equal(
    hash(await readFile(resolve(root, inputPath.slice(1)))),
    input.sha,
    "FROZEN_PAIRED_INPUT",
  );
  let server, cache, context;
  let applied = 0,
    candidate;
  const changedModules = new Set();
  if (candidateEnabled) {
    const create = await requireCandidateAPI();
    const off = await create({ root, enabled: false });
    for (const name of [observedPath, "/lib/trace/record-extract/two-pass-pixel-bridge.ts"]) {
      const id = resolve(root, name.slice(1));
      assert.equal(
        await off.transform.call({}, await readFile(id, "utf8"), id),
        undefined,
        "DEFAULT_OFF_IDENTITY_BOTH_MODULES",
      );
    }
    candidate = await create({ root, enabled: true });
    assert.equal(typeof candidate.assertApplied, "function", "BOTH_MODULES_APPLICATION_ASSERTION");
  }
  try {
    cache = await mkdtemp(resolve(tmpdir(), "p8-marker-support-rp2-"));
    server = await createServer({
      root,
      configFile: false,
      envDir: false,
      cacheDir: cache,
      optimizeDeps: { noDiscovery: true },
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0, hmr: false },
      plugins:
        enabled || candidate
          ? [
              {
                ...candidate,
                name: "public-marker-support-live-query",
                enforce: "pre",
                async transform(code, id) {
                  const canonical = resolve(root, observedPath.slice(1));
                  if (id.split("?")[0] === canonical) {
                    assert.equal(id, canonical, "CANONICAL_OBSERVED_MODULE_ONLY");
                    assert.equal(hash(code), observedSha, "RAW_OBSERVED_PIN");
                  }
                  // The candidate receives canonical unmodified raw bytes. Only after its
                  // own checks does the observation-only hook enter its generated module.
                  const changed = candidate
                    ? await candidate.transform.call(this, code, id)
                    : undefined;
                  if (
                    candidate &&
                    [
                      canonical,
                      resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"),
                    ].includes(id)
                  ) {
                    assert.equal(
                      hash(code),
                      id === canonical
                        ? observedSha
                        : "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
                      "BOTH_RAW_MODULE_PINS",
                    );
                    assert.equal(
                      typeof changed?.code,
                      "string",
                      "CANDIDATE_MUST_TRANSFORM_BOTH_MODULES",
                    );
                    assert.notEqual(changed.code, code, "READER_AND_BRIDGE_BOTH_CHANGE");
                    changedModules.add(id);
                  }
                  if (id !== canonical || !enabled) return changed;
                  const original = changed?.code ?? code;
                  assert.equal(original.split(anchor).length, 2, "UNIQUE_AFTER_OWNERS_SEAM");
                  assert.equal(
                    original.split(registrationAnchor).length,
                    2,
                    "UNIQUE_ORIGINAL_REGISTRATION_END",
                  );
                  const transformed = original
                    .replace(anchor, activeHook + anchor)
                    .replace(registrationAnchor, registrationHook + registrationAnchor);
                  assert.equal(
                    transformed.replace(activeHook, "").replace(registrationHook, ""),
                    original,
                    "EXACT_CANDIDATE_OR_RAW_RECOVERY",
                  );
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
          body: '<!doctype html><html dir="ltr"><title>Public marker support baseline preflight</title></html>',
        });
      if (
        url.pathname === inputPath ||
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
          registrationHits = 0,
          registrations,
          destroyed = false;
        globalThis.__SINGLE_OWNER_STORED__ = (copy) => {
          if (Object.hasOwn(copy, "registration")) {
            registrations = structuredClone(copy);
            registrationHits++;
          } else {
            snapshot = structuredClone(copy);
            hits++;
          }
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
            registrations,
            registrationHits,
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
        pdfPath: inputPath,
        pdfSha: input.sha,
        parseContext: { ...protectedPixelFixture().context, extractorVersion: "TRACE-extract-2" },
      },
    );
    assert.deepEqual(denied, [], "LOOPBACK_GET_ALLOWLIST_ONLY");
    assert.deepEqual(errors, [], "NO_PAGE_ERRORS");
    assert.equal(applied, enabled ? 1 : 0);
    candidate?.assertApplied();
    if (candidate)
      assert.deepEqual(
        [...changedModules].sort(),
        [
          resolve(root, observedPath.slice(1)),
          resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts"),
        ].sort(),
        "BOTH_CANONICAL_CANDIDATE_MODULES_APPLIED",
      );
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

function compareNativeAndCleanup(before, after) {
  assert.deepEqual(
    after.frames.map((f) => f.page),
    [1, 1, 2, 2, 3, 3],
    "TWO_NATIVE_PASSES_PER_PAGE",
  );
  assert.deepEqual(
    after.cleanup,
    {
      readerAndDocumentDestroyed: true,
      canvasesReleased: true,
      contextsRestored: true,
    },
    "CANDIDATE_CLEANUP_UNCHANGED",
  );
  assert.equal(after.frames.length, before.frames.length);
  for (let i = 0; i < before.frames.length; i++) {
    const { rgba: a, ...left } = before.frames[i],
      { rgba: b, ...right } = after.frames[i];
    assert.deepEqual(right, left);
    const bytes = Buffer.from(a, "base64");
    assert.equal(bytes.length, 750 * 1050 * 4);
    assert.ok(bytes.equals(Buffer.from(b, "base64")), "FULL_ORIGINAL_RGBA_EXACT");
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
  "B7 single-owner: original RP2 refusal and candidate verified expectation",
  { timeout: 240000 },
  async (t) => {
    assert.ok(
      ["baseline-preflight", "baseline-red", "candidate"].includes(mode),
      "EXPLICIT_NATIVE_TEST_MODE",
    );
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
    if (mode === "candidate") await requireCandidateAPI();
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
      assert.equal(on.registrationHits, 1, "ORIGINAL_READER_REGISTRATION_PATH_REACHED");
      assert.equal(
        on.registrations.registration.includes(on.snapshot.marker[0]),
        false,
        "RAW_READER_TARGET_MARKER_REMAINS_REJECTED",
      );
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
      for (const [key, value] of Object.entries(s))
        if (key !== "direct") assert.equal(numericOnly(value), true, "NUMERIC_COPIES_ONLY");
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
      assert.deepEqual(
        s.target.slice(1),
        [0.24, 0.485, 0.52 - 0.24, 0.53 - 0.485, 0],
        "EXACT_EMPTY_SOURCE_TARGET",
      );
      assert.equal(s.crossingOrders.includes(s.order), true, "PROBE_PROOF_REALLY_CROSSES_TARGET");
      assert.equal(s.marker.length, 2);
      t.diagnostic(
        JSON.stringify({
          mode,
          direct: s.direct,
          target: s.target,
          sourceOrder: s.order,
          crossingOrders: s.crossingOrders,
          storedOwner: s.stored,
          marker: s.marker,
          framesCompared: 6,
          readerJSONUnchanged: true,
        }),
      );
      assert.deepEqual(
        s.direct,
        { status: "refuse", reason: "source-text-in-target-tiles" },
        "RP2_EXACT_ORIGINAL_BRIDGE_REFUSAL_REQUIRED",
      );
      if (mode !== "baseline-preflight") {
        const actual = mode === "candidate" ? await readCase(browser, true, zodPrefix, true) : on;
        assert.equal(actual.hits, 1, "CANDIDATE_POST_OWNER_QUERY_REACHED");
        compareNativeAndCleanup(off, actual);
        const { direct: oldReply, ...oldSource } = s;
        const { direct: newReply, ...newSource } = actual.snapshot;
        assert.deepEqual(
          oldReply,
          { status: "refuse", reason: "source-text-in-target-tiles" },
          "RAW_REFUSAL_PRECEDES_CANDIDATE_EXPECTATION",
        );
        assert.deepEqual(newSource, oldSource, "OWNER_SOURCE_NATIVE_BINDINGS_UNCHANGED");
        t.diagnostic(
          JSON.stringify({
            mode,
            candidateDirect: newReply,
            readerJSONChanged: JSON.stringify(actual.result) !== JSON.stringify(off.result),
          }),
        );
        assert.deepEqual(
          newReply,
          { status: "verified", reason: null },
          "B7_SUPPORT_EXCEPTION_VERIFIED_RED; later contribution refusal means positive premise not met",
        );
        assert.equal(
          actual.registrationHits,
          1,
          "CANDIDATE_READER_REGISTRATION_PATH_EXECUTED_ONCE",
        );
        assert.equal(
          actual.registrations.registration.includes(actual.snapshot.marker[0]),
          true,
          "CANDIDATE_READER_TARGET_MARKER_REGISTERED",
        );
      }
    } finally {
      await browser.close();
    }
  },
);

// Grouped/TJ have no unique source owner and remain negative controls.
// The independent original bbox oracle shows that only the FIRST split row
// crosses the target: its other owner is irrelevant to the overlapping-row rule.
// RO-4 separately rejects two genuinely overlapping rows with different owners.
if (mode === "candidate")
  for (const kind of Object.keys(pairedInputs))
    test(
      "B7 reader " +
        (kind === "split" ? "single-crossing-row positive control: " : "owner negative: ") +
        kind,
      { timeout: 240000 },
      async (t) => {
        await requireCandidateAPI();
        const referenceBytes = await readFile(
          resolve(root, "tests/fixtures/record-extract/marker-native-bbox-reference.json"),
        );
        assert.equal(
          hash(referenceBytes),
          "7a581da136dd21265b1608e6d316f75b97766ac144bdc2df16c8f7f8cadde9f1",
          "PINNED_INDEPENDENT_ORIGINAL_BBOX_REFERENCE",
        );
        const reference = JSON.parse(referenceBytes.toString("utf8"));
        assert.equal(reference.coordinateFormat, "normalized xyxy");
        assert.equal(reference.pdfjsSha256, pdfjsSha, "REFERENCE_PDFJS_BYTES");
        const originalBoxes = reference.variants[kind].recordedBBoxes;
        assert.equal(
          reference.variants[kind].pdfSha256,
          pairedInputs[kind].sha,
          "REFERENCE_BOUND_TO_EXACT_PAIRED_PDF",
        );
        const zodPrefix = await viteZodPrefix(root);
        const browser = await chromium.launch({ headless: true });
        try {
          const raw = await readCase(browser, true, zodPrefix, false, kind);
          const actual = await readCase(browser, true, zodPrefix, true, kind);
          assert.equal(raw.hits, 1, "RAW_PAIRED_OWNER_HOOK_REACHED");
          assert.equal(actual.hits, 1, "CANDIDATE_PAIRED_OWNER_HOOK_REACHED");
          compareNativeAndCleanup(raw, actual);
          const { direct: rawDirect, ...rawSource } = raw.snapshot;
          const { direct: candidateDirect, ...candidateSource } = actual.snapshot;
          assert.deepEqual(
            rawDirect,
            { status: "refuse", reason: "source-text-in-target-tiles" },
            "RAW_PAIRED_RP2_REFUSAL",
          );
          assert.deepEqual(candidateSource, rawSource, "PAIRED_SOURCE_OWNER_METADATA_UNCHANGED");
          // Compare EACH run directly with the pre-candidate native oracle. The
          // candidate output is not the raw run's expected bbox or vice versa.
          for (const snapshot of [raw.snapshot, actual.snapshot]) {
            assert.equal(snapshot.probeProofs.length, originalBoxes.length);
            assert.deepEqual(
              snapshot.probeProofs.map((r) => r[0]),
              snapshot.layouts.map((r) => r[0]),
              "PROOF_SOURCE_ORDER_JOIN",
            );
            assert.deepEqual(
              snapshot.probeProofs.map((r) => r[1]),
              originalBoxes.map(() => 1),
              "PROBE_ROWS_VISIBLE",
            );
            assert.deepEqual(
              snapshot.probeProofs.map(([, , x, y, w, h]) => [x, y, x + w, y + h]),
              originalBoxes,
              "PROOFS_MATCH_INDEPENDENT_ORIGINAL_NATIVE_BBOXES",
            );
            if (kind === "split") {
              const target = [0.24, 0.485, 0.52, 0.53];
              assert.deepEqual(snapshot.target.slice(1, 5), [
                target[0],
                target[1],
                target[2] - target[0],
                target[3] - target[1],
              ]);
              const crossingIndices = originalBoxes.flatMap(([l, t, r, b], i) =>
                l < target[2] && r > target[0] && t < target[3] && b > target[1] ? [i] : [],
              );
              assert.deepEqual(crossingIndices, [0], "ORIGINAL_SPLIT_HAS_ONE_CROSSING_PROBE");
              assert.deepEqual(
                snapshot.crossingOrders,
                crossingIndices.map((i) => snapshot.layouts[i][0]),
                "ENTIRE_PAGE_HAS_ONLY_THE_FIRST_SPLIT_ROW_CROSSING",
              );
            }
          }
          const s = actual.snapshot;
          assert.equal(s.owners.length, kind === "split" ? 2 : 1);
          for (const [order, owner, ambiguous, boxes] of s.owners) {
            const layouts = s.layouts.filter((r) => r[0] === order).map((r) => r.slice(1));
            assert.deepEqual(boxes, layouts, "ORIGINAL_OWNER_LAYOUT_JOIN");
            const ids = boxes.map((box) => containingCells(s.cells, box));
            if (kind === "split") {
              assert.equal(ambiguous, 0);
              assert.ok(owner >= 0 && owner !== s.target[0]);
              assert.deepEqual(ids, [[owner]], "INDEPENDENT_UNIQUE_SOURCE_OWNER");
            } else {
              assert.equal(owner, -1);
              assert.equal(ambiguous, 1);
              assert.ok(
                ids.every((a) => a.length === 0),
                "SOURCE_SPANS_SEVERAL_CELLS",
              );
            }
          }
          if (kind === "split")
            assert.notEqual(s.owners[0][1], s.owners[1][1], "TWO_DIFFERENT_NON_TARGET_OWNERS");
          assert.equal(actual.registrationHits, 1, "CANDIDATE_READER_REGISTRATION_PATH_EXECUTED");
          t.diagnostic(
            JSON.stringify({
              kind,
              probeProofs: s.probeProofs,
              crossingOrders: s.crossingOrders,
              owners: s.owners.map((r) => r.slice(0, 3)),
              markerRegistered: actual.registrations.registration.includes(s.marker[0]),
            }),
          );
          if (kind === "split") {
            assert.deepEqual(
              candidateDirect,
              { status: "verified", reason: null },
              "SINGLE_CROSSING_ROW_BRIDGE_VERIFIED",
            );
            assert.equal(
              actual.registrations.registration.includes(s.marker[0]),
              true,
              "SINGLE_CROSSING_ROW_TARGET_REGISTERED",
            );
          } else {
            assert.equal(
              actual.registrations.registration.includes(s.marker[0]),
              false,
              "OWNER_NEGATIVE_TARGET_NOT_REGISTERED",
            );
            assert.deepEqual(
              actual.result,
              raw.result,
              "OWNER_NEGATIVE_COMPLETE_READER_JSON_UNCHANGED",
            );
          }
          t.diagnostic(
            JSON.stringify({
              kind,
              owners: s.owners.map((r) => r.slice(0, 3)),
              candidateDirect,
              markerRegistered: kind === "split",
              ...(kind === "split" ? {} : { wholeReaderJSONUnchanged: true }),
              fullRGBAFrames: 6,
            }),
          );
        } finally {
          await browser.close();
        }
      },
    );
