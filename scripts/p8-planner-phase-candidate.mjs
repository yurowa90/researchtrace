// Local experiment only. Apply after owned-source and opaque-sharing.
// Both pass-1 reservations and the parent peak stay charged throughout.
import { createHash } from "node:crypto";
import { resolve } from "node:path";

const need = (value) => {
  if (!value) throw Error("PLANNER_PHASE_PREMISE");
};
const bridgeEdits = [
  [
    'import { planTextCompositions } from "./text-composition-plan";',
    'import { planTextCompositions, planInPhase } from "./text-composition-plan";',
  ],
  [
    "          reserve(workspace);",
    `          // Only synchronous scratch can overlap the next native pass.
          // Never lend group retained bytes, input pixels or their validation costs.
          const idleBytes = groupTransientPeak + backdropPool + witnessPool;
          const phaseScratch =
            active && !disposed && !backdropWindow && !backdropObservation &&
            !backdropSupport && backdropHeld === 0 && !witnessObservation &&
            Number.isSafeInteger(groupTransientPeak) && groupTransientPeak >= 0 &&
            Number.isSafeInteger(groupPool) && groupTransientPeak <= groupPool &&
            Number.isSafeInteger(backdropPool) && backdropPool >= 0 &&
            Number.isSafeInteger(witnessPool) && witnessPool >= 0 &&
            Number.isSafeInteger(idleBytes) && idleBytes <= resident &&
            groupPool + backdropPool + witnessPool <= resident
              ? Math.min(PEAK_LIMIT - workspace, idleBytes)
              : 0;
          reserve(workspace);`,
  ],
  ["            plan = planTextCompositions({", "            plan = planInPhase(workspace, {"],
  ["                peakBytes: workspace,", "                peakBytes: workspace + phaseScratch,"],
];
// Admission previously counted the whole future pool during the prelude.
// P stays charged until the window opens. Only A is ever reserved in it.
// Limit overlap to the measured temporary work and P-A, never the live lease.
const passEdit = [
  `        const requiredPassOneWorkspaceBytes =
          passFixedBytes + textSidebandBytes + preludeExtraPeak!;`,
  `        const fullPassNeed = passFixedBytes + textSidebandBytes + preludeExtraPeak!;
        const overlap =
          Number.isSafeInteger(fullPassNeed) && fullPassNeed > available &&
          !backdropWindow && !backdropObservation && !backdropSupport &&
          !backdropReady && backdropHeld === 0 &&
          Number.isSafeInteger(backdropPool) && backdropPool <= resident &&
          Number.isSafeInteger(backdropActivePool) && backdropActivePool > 0 &&
          backdropPool - backdropActivePool === 2 * pageBytes
            ? Math.min(preludeExtraPeak!, 2 * pageBytes)
            : 0;
        const requiredPassOneWorkspaceBytes = fullPassNeed - overlap;`,
];
// For previously refused pages without witnesses, keep the planned concurrent
// ceiling but charge each live probe against the shared ledger before opening.
// Claims survive until disposal, including a throwing disposer.
const deferredEdits = [
  [
    "if (trace[traceAt++] !== encoded) reject();",
    `if (trace[traceAt++] !== encoded) reject();
                // Single-pass equality has consumed this private string. Keep
                // its slot charged and preserve trace.length for the final check.
                if (helperOnDemand) {
                  trace[traceAt - 1] = "";
                  release(encoded.length * 2);
                }`,
  ],
  ["helperActive = 0;", "helperActive = 0, helperOnDemand = false;"],
  [
    "helperActive -= claim;",
    "helperActive -= claim;\n              if (helperOnDemand) release(claim);",
  ],
  [
    "            release(held);\n          }\n          if (failed) throw firstError;",
    "            if (!helperOnDemand) release(held);\n          }\n          if (failed) throw firstError;",
  ],
  [
    "helperActive += helperPeak;",
    "if (helperOnDemand) reserve(helperPeak);\n            helperActive += helperPeak;",
  ],
  [
    passEdit[1],
    passEdit[1] +
      `
        let passAvailable = available;
        if (requiredPassOneWorkspaceBytes > available && overlap > 0 &&
            !witnessGroups.length && !helperOnDemand && helperActive === 0 &&
            preludeExtraPeak! >= pageBytes && backdropActivePool >= pageBytes &&
            Number.isSafeInteger(helperHeld) && helperHeld > 0 && helperHeld <= resident &&
            helperHeld + backdropPool <= resident && available >= 0 &&
            requiredPassOneWorkspaceBytes <= available + helperHeld) {
          release(helperHeld);
          helperOnDemand = true;
          passAvailable += helperHeld;
        }`,
  ],
  [
    "requiredPassOneWorkspaceBytes > available\n",
    "requiredPassOneWorkspaceBytes > passAvailable\n",
  ],
  [
    "Math.floor(available / 2)) - (helperHeld ? pageBytes : 0)",
    "Math.floor(passAvailable / 2)) - (helperHeld ? pageBytes : 0)",
  ],
  [
    "Math.min(oldSparsePool, available - requiredPassOneWorkspaceBytes)",
    // The initial frame read is released in finally before native paints.
    // During that read the backdrop window has returned the entire pool.
    // While painting, only its inactive gap and the retired frame are free.
    // Never spend more than the half-pool bound or bypass a live reserve().
    "Math.min(oldSparsePool, passAvailable - requiredPassOneWorkspaceBytes + (helperOnDemand ? pageBytes : 0))",
  ],
];
const plannerEdits = [
  [
    "export function planTextCompositions(input: unknown) {",
    `export function planTextCompositions(input: unknown) {
  return planInPhase(undefined, input);
}
// This second entry can only restrict selection and results within the input cap.
export function planInPhase(original: number | undefined, input: unknown) {`,
  ],
  [
    "  if (!peakLimit || !visitLimit) throw new Error(LIMIT);",
    `  if (!peakLimit || !visitLimit) throw new Error(LIMIT);
  const selectionLimit = original === undefined ? peakLimit : original;
  if (!Number.isSafeInteger(selectionLimit) || selectionLimit <= 0 || selectionLimit > peakLimit)
    throw new Error(LIMIT);
  let resultBytes = 0;
  const chargeResult = (bytes: number) => {
    if (bytes > selectionLimit - resultBytes) throw new Error(LIMIT);
    charge(bytes);
    resultBytes += bytes;
  };`,
  ],
  [
    "  const available = peakLimit - resident - compactSavedBytes - retiredBytes;",
    "  const available = selectionLimit - resident - compactSavedBytes - retiredBytes;",
  ],
  ...["64", "64 + shared[i].length * 8", "n * 8 + 64"].map((bytes) => [
    "charge(" + bytes + ");",
    "chargeResult(" + bytes + ");",
  ]),
];
// Only skip complete, aligned, empty spans of the owned immutable scan mask.
// The visit before the load remains charged. An open run must close normally.
const blankEdit = [
  `              const pixel = y * width + x,
                on = x < width && (mask[pixel >>> 3] & (1 << (pixel & 7))) !== 0;`,
  `              const pixel = y * width + x;
              const byte = x < width ? mask[pixel >>> 3] : 0;
              if (start < 0 && x + 8 <= width && (pixel & 7) === 0 && byte === 0) {
                x += 7;
                continue;
              }
              const on = (byte & (1 << (pixel & 7))) !== 0;`,
];
// The mask starts empty and only mark() sets bits. Include the union of
// all source supports AND the requested rectangle. The extra column closes
// a run even when its last pixel is at the right edge of the page.
const markedEdits = [
  [
    `          const mask = new Uint8Array(maskBytes);
          const mark = (pixel: number) => {
            visitMarker();
            mask[pixel >>> 3] |= 1 << (pixel & 7);
          };`,
    `          const mask = new Uint8Array(maskBytes);
          let minRow = height, maxRow = -1, minCol = width, maxCol = -1;
          const mark = (pixel: number) => {
            visitMarker();
            if (!Number.isSafeInteger(pixel) || pixel < 0 || pixel >= width * height)
              throw resourceError();
            const y = Math.floor(pixel / width), x = pixel - y * width;
            if (y < minRow) minRow = y;
            if (y > maxRow) maxRow = y;
            if (x < minCol) minCol = x;
            if (x > maxCol) maxCol = x;
            mask[pixel >>> 3] |= 1 << (pixel & 7);
          };`,
  ],
  [
    `          for (let y = 0; y < height; y++) {
            let start = -1;
            for (let x = 0; x <= width; x++) {
              visitMarker();`,
    `          for (let y = minRow; y <= maxRow; y++) {
            let start = -1;
            for (let x = minCol; x <= maxCol + 1; x++) {
              visitMarker();`,
  ],
];
// Additional flags apply only after the existing composition graph has
// propagated all failures. Never repair a failed edge by changing the graph.
const inkEdits = [
  [
    "        const assessments = copyOwned(provenance.paints);",
    `        const assessments = copyOwned(provenance.paints);
        reserve(64 + paints.length);
        const exclusiveFills = new Uint8Array(paints.length);
        for (let i = 0; i < paints.length; i++) {
          visitComposition();
          const a = paints[i], b = paints[i + 1], r = assessments[i], t = assessments[i+1];
          if (!b || !t || r.paintId !== i || t.paintId !== i+1 ||
              r.source.kind !== "text-fill" || t.source.kind !== "text-fill" ||
              r.disturbedAt !== i+1 || r.clipLoss || r.occludedSameColor || r.boundaryContact ||
              t.clipLoss || t.occludedSameColor || t.boundaryContact ||
              a.sourceSlot?.state.mode !== 0 || b.sourceSlot?.state.mode !== 0 ||
              a.source.operatorOrder >= b.source.operatorOrder ||
              !a.glyph?.unicode.trim() || !b.glyph?.unicode.trim()) continue;
          if (provenance.hasExclusiveInk(i)) exclusiveFills[i] = 1;
        }`,
  ],
  [
    "        release(paints.length * 8);\n        for (const pair of pairs) {",
    `        release(paints.length * 8);
        for (let i = 0; i < paints.length; i++) {
          visitComposition();
          if (exclusiveFills[i]) composedFlags[i] = 1;
        }
        release(64 + paints.length);
        for (const pair of pairs) {`,
  ],
];
const pin = (sha, edits) => ({
  sha,
  edits: Object.freeze(edits.map(([before, after]) => Object.freeze({ before, after }))),
});

export function createPlannerPhaseCandidate({
  root,
  enabled = false,
  passHeadroom = false,
  deferHelper = false,
  skipBlankBytes = false,
  boundMarkedPixels = false,
  exclusiveInk = false,
}) {
  need(
    typeof root === "string" &&
      typeof enabled === "boolean" &&
      typeof passHeadroom === "boolean" &&
      typeof exclusiveInk === "boolean" &&
      typeof skipBlankBytes === "boolean" &&
      typeof boundMarkedPixels === "boolean" &&
      (!boundMarkedPixels || skipBlankBytes) &&
      typeof deferHelper === "boolean" &&
      (!deferHelper || passHeadroom),
  );
  const dir = resolve(root, "lib/trace/record-extract");
  const targets = new Map([
    [
      resolve(dir, "two-pass-pixel-bridge.ts"),
      pin("c3b40b8c510d41e9a87e822a48ad6b412ec6452705b012966c75a135bfcc6455", [
        ...bridgeEdits,
        ...(passHeadroom ? [passEdit] : []),
        ...(deferHelper ? deferredEdits : []),
        ...(skipBlankBytes ? [blankEdit] : []),
        ...(boundMarkedPixels ? markedEdits : []),
        ...(exclusiveInk ? inkEdits : []),
      ]),
    ],
    [
      resolve(dir, "text-composition-plan.ts"),
      pin("d2e0ee0aaeb4c01956ed10a1e1568833fd1e316901fb62e7c859b0f4b2780b30", plannerEdits),
    ],
  ]);
  const applied = new Set();
  let ready = false;
  return {
    name: "local-planner-phase-candidate",
    enforce: "pre",
    configResolved(config) {
      ready = config?.server?.hmr === false;
      need(!enabled || ready);
    },
    edits(id) {
      return enabled ? targets.get(id)?.edits : undefined;
    },
    transform(input, id) {
      if (!enabled) return;
      const target = targets.get(id.split(/[?#]/)[0]);
      if (!target) return;
      need(
        ready &&
          targets.has(id) &&
          !applied.has(id) &&
          createHash("sha256").update(input).digest("hex") === target.sha,
      );
      let code = input;
      for (const { before, after } of target.edits) {
        need(code.split(before).length === 2);
        code = code.replace(before, () => after);
        need(code.split(after).length === 2);
      }
      let inverse = code;
      for (const { before, after } of [...target.edits].reverse())
        inverse = inverse.replace(after, () => before);
      need(inverse === input);
      applied.add(id);
      return { code, map: null };
    },
    assertApplied() {
      need(!enabled || (ready && applied.size === targets.size));
    },
  };
}

// Called only after the local reader has verified its full upstream source pin.
// On overlap-only admission the prelude fits, but a later backdrop can still
// collide with the reserved ceiling for dormant probes. Freeze the sparse size
// first. Return only the dormant lease, never the ceiling for live probes.
export function deferOverlapHelpers(code, shareSparse = false, sharePrelude = false) {
  need(typeof sharePrelude === "boolean" && (!sharePrelude || shareSparse));
  need(typeof shareSparse === "boolean");
  const anchor = "        reserve(sparsePool);";
  for (const required of [
    anchor,
    "if (helperOnDemand) reserve(helperPeak);",
    "if (helperOnDemand) release(claim);",
    "if (!helperOnDemand) release(held);",
    "let passAvailable = available;",
  ]) {
    need(code.split(required).length === 2);
  }
  need(!code.includes("const overlapOnlyPass ="));
  // Do not change the legacy split or the half-pool ceiling. Only tight mode
  // may budget part of a returned lease, before sparsePool is charged in full.
  const declaration = "const sparsePool = Math.max(";
  if (shareSparse) {
    need(code.split(declaration).length === 2);
    need(code.split("const oldSparsePool = Math.max(").length === 2);
    code = code.replace(declaration, "let sparsePool = Math.max(");
    const draw = "              reserve(backdropActivePool);";
    need(code.split(draw).length === 2);
    code = code.replace(
      draw,
      () => `              // Charge the helper on demand at a late collision. Preserve the
              // previously selected sparse size and the ceiling for live probes.
              if (!helperOnDemand && helperActive===0 && !witnessGroups.length &&
                  backdropWindow && !backdropReady && backdropHeld===0 &&
                  Number.isSafeInteger(helperHeld) && helperHeld>0 && helperHeld<=resident &&
                  backdropActivePool>maxPeak-resident &&
                  backdropActivePool<=maxPeak-(resident-helperHeld)) {
                release(helperHeld);
                helperOnDemand=true;
              }
${draw}`,
    );
  }
  const reclaimed = shareSparse
    ? "sparsePool = Math.min(oldSparsePool, sparsePool + Math.min(pageBytes, helperHeld));"
    : "";
  // A normal pass may fit the prelude but leave less than a frame for
  // tracking pixel history. Keep the original sparse cap and all live charges.
  const prelude = sharePrelude
    ? `
        // With witnesses present all helper and witness reservations stay live.
        // The initial frame read ends before the active backdrop is acquired.
        if (witnessGroups.length && !helperOnDemand && helperActive === 0 &&
            fullPassNeed <= available && sparsePool < pageBytes &&
            preludeExtraPeak! >= pageBytes && backdropActivePool >= pageBytes &&
            !backdropWindow && !backdropObservation && !backdropSupport &&
            !backdropReady && backdropHeld === 0 && Number.isSafeInteger(backdropPool) &&
            backdropPool <= resident && backdropPool - backdropActivePool === 2 * pageBytes)
          sparsePool = Math.min(oldSparsePool, sparsePool + pageBytes);`
    : "";
  const tightStart = shareSparse
    ? ` || (fullPassNeed <= available && sparsePool < oldSparsePool &&
           sparsePool < pageBytes &&
           !backdropWindow && !backdropObservation && !backdropSupport &&
           !backdropReady && backdropHeld === 0 && Number.isSafeInteger(backdropPool) &&
           backdropPool - backdropActivePool === 2 * pageBytes)`
    : "";
  return code.replace(
    anchor,
    () => `        const overlapOnlyPass =
          ((overlap > 0 && fullPassNeed > available && requiredPassOneWorkspaceBytes <= available)${tightStart}) &&
          !helperOnDemand && !witnessGroups.length && helperActive === 0 &&
          preludeExtraPeak! >= pageBytes && backdropActivePool >= pageBytes &&
          Number.isSafeInteger(helperHeld) && helperHeld > 0 &&
          helperHeld <= resident - backdropPool;
        if (overlapOnlyPass) {
          release(helperHeld);
          helperOnDemand = true;
          ${reclaimed}
        }${prelude}
${anchor}`,
  );
}
