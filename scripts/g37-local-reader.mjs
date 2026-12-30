import { groupParentRuns } from "./g46-local-raster.mjs";
import { accelerateOps } from "./g45-ops.mjs";
import { shareUnclipped, projectPixelRows, registerPixelRows } from "./g45-mask.mjs";
// Explicit opt-in for loopback tests only. Never imported by either school build.
import { lockLocalOperators, packLocalRuns, reuseLocalLeaves } from "./g41-fast.mjs";
import { accelerateGlyph, shouldProbeMask } from "./g38-local-fast.mjs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { localLayoutCandidate } from "./p8-local-layout-candidate.mjs";
import { denseMembershipCandidate } from "./p8-dense-membership-candidate.mjs";
import { createOwnedSourceCandidate } from "./p8-owned-source-candidate.mjs";
import { createPlannerCompactCandidate } from "./p8-planner-compact-candidate.mjs";
import { createPlannerOpaqueSharingCandidate } from "./p8-planner-opaque-sharing-candidate.mjs";
import { createPlannerPhaseCandidate } from "./p8-planner-phase-candidate.mjs";
import { orderedHeaderCandidate } from "./p8-ordered-header-candidate.mjs";

function need(ok) {
  if (!ok) throw Error("G37_READER_PRECONDITION");
}
function once(code, from, to) {
  need(code.split(from).length === 2);
  return code.replace(from, () => to);
}
export async function localReader(root, { schoolDeadline = false } = {}) {
  need(typeof schoolDeadline === "boolean");
  const options = { root, enabled: true };
  const layers = [
    localLayoutCandidate({ ...options, maskCreativeName: true }),
    denseMembershipCandidate({
      ...options,
      packedHistory: true,
      exclusiveInk: true,
      retireHistory: true,
    }),
    await createOwnedSourceCandidate(options),
    await createPlannerCompactCandidate({
      ...options,
      preserveSelection: true,
      retirePrefix: true,
      retireValidationOnly: true,
    }),
    await createPlannerOpaqueSharingCandidate(options),
    createPlannerPhaseCandidate({
      ...options,
      passHeadroom: true,
      deferHelper: true,
      skipBlankBytes: true,
      boundMarkedPixels: true,
      exclusiveInk: true,
    }),
    orderedHeaderCandidate({
      ...options,
      bindHeader: true,
      overlapHelpers: true,
      packBackdrop: true,
      tightBackdrop: true,
      meterReplay: true,
      sharePrelude: true,
      boundedTable: true,
    }),
  ];
  const dir = resolve(root, "lib/trace/record-extract");
  // The existing plugins pin their own input modules. Pin the remaining two
  // before changing only the local timeout and cumulative native visit count.
  const pins = new Map([
    ["browser", "d677b5b512ca157acb4a861b1d7c2f9dacafad13e685991e297c5489669b466a"],
    ["native-transform-recipe", "3c2ebf29795d7ac01d63446b711f12846bb8979977947f16c6ed511bceebed02"],
  ]);
  const sources = new Map();
  for (const name of [
    "browser",
    "observed-read",
    "two-pass-pixel-bridge",
    "text-composition-plan",
    "glyph-ink-observer",
    "page-support",
    "sparse-pixel-provenance",
    "neis-parser",
    "native-transform-recipe",
    "pinned-page-replay",
  ]) {
    const id = resolve(dir, name + ".ts");
    const raw = await readFile(id, "utf8");
    if (pins.has(name)) need(createHash("sha256").update(raw).digest("hex") === pins.get(name));
    sources.set(id, raw);
  }
  const notices = new Set(
    ["portal", "record-extraction"].map((name) => resolve(root, "app/school/" + name + ".tsx")),
  );
  const used = new Set();
  let ready = false;
  return {
    name: "trace-g37-local-reader",
    enforce: "pre",
    configResolved(config) {
      ready = false;
      need(
        used.size === 0 &&
          config.command === "serve" &&
          !config.isPreview &&
          !config.server?.middlewareMode &&
          config.server?.hmr === false &&
          config.server.host === "127.0.0.1",
      );
      for (const layer of layers) layer.configResolved?.(config);
      ready = true;
    },
    transform(input, id) {
      if (notices.has(id)) {
        need(ready);
        if (schoolDeadline) return;
        return { code: once(input, "60초", "300초"), map: null };
      }
      if (!sources.has(id.split(/[?#]/)[0])) return;
      need(ready && input === sources.get(id) && !used.has(id));
      let code = input;
      for (const layer of layers) {
        code = layer.transform(code, id)?.code ?? code;
      }
      const originalDeadline = schoolDeadline && id === resolve(dir, "browser.ts");
      if (!schoolDeadline && id === resolve(dir, "browser.ts"))
        code = once(once(code, "60_000", "300_000"), "60초", "300초");
      // Keep the 8M single-call limit and the original raster read and memory guards.
      if (id === resolve(dir, "two-pass-pixel-bridge.ts"))
        code = once(
          once(
            code,
            "const COMPOSITION_VISIT_LIMIT = 32_000_000,",
            "const COMPOSITION_VISIT_LIMIT = 128_000_000,",
          ),
          "visits: 32_000_000,",
          "visits: 64_000_000,",
        );
      if (id === resolve(dir, "native-transform-recipe.ts"))
        code = once(
          code,
          'const visitLimit = integer(data<number>(limits, "visits"), 32_000_000);',
          'const visitLimit = integer(data<number>(limits, "visits"), 64_000_000);',
        );
      if (id === resolve(dir, "two-pass-pixel-bridge.ts")) {
        const afterPlan = "compositionVisits += plan.stats.visits;";
        code =
          'import {retireProjectionRows} from "./page-support";\n' +
          once(code, afterPlan, afterPlan + "\n          release(retireProjectionRows(support));");
      }
      if (id === resolve(dir, "glyph-ink-observer.ts"))
        code = lockLocalOperators(accelerateGlyph(code));
      if (id === resolve(dir, "page-support.ts")) {
        // Bound the cross product of paints and candidate runs. On a dense mask
        // use the existing parent probe, charging every replay and pixel as usual.
        need(
          createHash("sha256").update(code).digest("hex") ===
            "2bdb07310957bae153b86bc726dcb2c632a702d1fb1cf0bd00b58123233cf052",
        );
        code = once(
          code,
          "if (finalFrontier && tiles !== full) {",
          `const probeDenseMask = tiles !== full && shouldProbeMask(count, tiles.length, height);
          if (!probeDenseMask && finalFrontier && tiles !== full) {`,
        );
        code = once(code, "count <= 128 &&", "!probeDenseMask && count <= 128 &&");
        code += "\n" + shouldProbeMask.toString() + "\n";
        code = registerPixelRows(shareUnclipped(reuseLocalLeaves(packLocalRuns(code))));
        code = groupParentRuns(code);
      }
      if (id === resolve(dir, "sparse-pixel-provenance.ts")) {
        code = once(
          code,
          "value += part * 2 ** (c * 8);\n  }\n  return value;",
          "value |= part << (c * 8);\n  }\n  return value >>> 0;",
        );
      }
      if (id === resolve(dir, "pinned-page-replay.ts")) code = accelerateOps(code);
      if (id === resolve(dir, "text-composition-plan.ts")) code = projectPixelRows(code);
      need(originalDeadline ? input === code : input !== code);
      used.add(id);
      return { code, map: null };
    },
    assertApplied() {
      need(ready && used.size === sources.size);
      for (const layer of layers) layer.assertApplied?.();
    },
  };
}
