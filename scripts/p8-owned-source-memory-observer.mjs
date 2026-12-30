// Public-code-only, insert-only observer. Install AFTER createOwnedSourceCandidate.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import ts from "typescript";

const BRIDGE = "lib/trace/record-extract/two-pass-pixel-bridge.ts";
const PLANNER = "lib/trace/record-extract/text-composition-plan.ts";
const RAW = Object.freeze({
  [BRIDGE]: "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
  [PLANNER]: "f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771",
});
const CANDIDATE_BRIDGE = Object.freeze([
  "1ae0eb1c6b38cd034af173d76313d751e52a2c111e91362f9eba7079c2d18b38",
  "c3b40b8c510d41e9a87e822a48ad6b412ec6452705b012966c75a135bfcc6455",
]);
const COMPACT_PLANNER = "dc60eb3593aad47cb2e6d0e506157a87d9e35783a0edb014a9ab51c2b4563bb4";
const hash = (code) => createHash("sha256").update(code).digest("hex");
const need = (ok) => {
  if (!ok) throw Error("OWNED_SOURCE_MEMORY_OBSERVER_PREMISE");
};

/** Pass directly to page.addInitScript. No closure dependencies or product data.
 * __p8OwnedSourceMemoryNumbers is a fixed Float64Array: eight header numbers,
 * then 64 rows of 12 numbers. Header: version, capacity, columns, used rows,
 * overflow attempts, invalid events, caught sink failures, bridge ordinal.
 * Row: kind(1 bridge/2 planner), page ordinal(0 unlinked), prior retained/limit,
 * M/visits, preplanner resident/planner resident, workspace/available, peak,
 * status(1 started, 2 reached workspace/completed, 4 first charge failure),
 * first failed bytes, resident at failure, limit at failure, branch
 * (0 unreached, 1 no candidate, 2 dense, 3 band).
 * Negative failure sentinels are intentional. M is the producer's net resident
 * increase at return, NOT RSS or a new retained-lease getter measurement.
 */
export function initOwnedSourceMemoryObserver() {
  try {
    const numbers = new Float64Array(8 + 64 * 12);
    numbers[0] = 1;
    numbers[1] = 64;
    numbers[2] = 12;
    let pendingPage = 0;
    const finite = Number.isFinite;
    const validRow = (row) =>
      typeof row === "number" && row >= 0 && row < numbers[3] && row % 1 === 0;
    const sink = (op, row, a = 0, b = 0, c = 0, d = 0) => {
      try {
        if (op === 8 && !finite(a)) a = -2; // Nonfinite attempted charge sentinel.
        if (!finite(op) || !finite(row) || !finite(a) || !finite(b) || !finite(c) || !finite(d)) {
          numbers[5]++;
          return -1;
        }
        if (op === 1 || op === 5) {
          const page = op === 1 ? ++numbers[7] : pendingPage;
          if (op === 5) pendingPage = 0;
          if (numbers[3] >= 64) {
            numbers[4]++;
            return -1;
          }
          const next = numbers[3]++,
            at = 8 + next * 12;
          numbers[at] = op === 1 ? 1 : 2;
          numbers[at + 1] = page;
          numbers[at + 7] = 1;
          numbers[at + 8] = numbers[at + 9] = numbers[at + 10] = -1;
          return next;
        }
        if (!validRow(row)) {
          numbers[5]++;
          return -1;
        }
        const at = 8 + row * 12;
        if (op === 2) {
          numbers[at + 2] = a; // Existing priorRegionRetained, no new stats call.
        } else if (op === 3) {
          numbers[at + 3] = a; // Net producer-held M, numeric locals only.
        } else if (op === 4) {
          numbers[at + 4] = a;
          numbers[at + 5] = b;
          numbers[at + 6] = c;
          numbers[at + 7] |= 2;
          pendingPage = numbers[at + 1];
        } else if (op === 6 || op === 7) {
          numbers[at + 2] = d;
          numbers[at + 3] = c;
          numbers[at + 4] = a;
          numbers[at + 6] = b;
          if (op === 7) numbers[at + 7] |= 2;
        } else if (op === 8) {
          if (!(numbers[at + 7] & 4)) {
            numbers[at + 7] |= 4;
            numbers[at + 8] = a;
            numbers[at + 9] = b;
            numbers[at + 10] = c;
          }
        } else if (op === 9) {
          numbers[at + 11] = a;
          numbers[at + 5] = b;
        } else {
          numbers[5]++;
          return -1;
        }
        return row;
      } catch {
        numbers[6]++;
        return -1;
      }
    };
    Object.defineProperty(globalThis, "__p8OwnedSourceMemoryNumbers", { value: numbers });
    Object.defineProperty(globalThis, "__p8OwnedSourceMemoryWrite", { value: sink });
  } catch {
    // Allocation/installation failure is explicit without escaping addInitScript.
    try {
      Object.defineProperty(globalThis, "__p8OwnedSourceMemoryInitFailure", { value: 1 });
    } catch {
      /* Even an unrecordable installation failure cannot affect product flow. */
    }
  }
}

const helper = `
function p8OwnedSourceMemoryWrite(op: number, row: number, a = 0, b = 0, c = 0, d = 0): number {
  try {
    const value = (globalThis as any).__p8OwnedSourceMemoryWrite?.(op, row, a, b, c, d);
    return typeof value === "number" && value >= 0 && value < 64 && value % 1 === 0 ? value : -1;
  } catch { return -1; }
}
`;

/** enabled selects the actual candidate mode; observation is active in BOTH modes.
 * Only the two public product inputs are read. Candidate outputs are hash pinned
 * independently; this plugin never imports or executes the candidate composer.
 */
export async function createOwnedSourceMemoryObserver({
  root,
  enabled = false,
  compactPlanner = false,
}) {
  need(
    typeof root === "string" && typeof enabled === "boolean" && typeof compactPlanner === "boolean",
  );
  const plannerInput = compactPlanner ? COMPACT_PLANNER : RAW[PLANNER];
  for (const name of [BRIDGE, PLANNER]) {
    need(hash(await readFile(resolve(root, name), "utf8")) === RAW[name]);
  }
  const applied = new Set();
  const evidence = [];
  const ids = new Map([BRIDGE, PLANNER].map((name) => [resolve(root, name), name]));
  return {
    name: "local-owned-source-memory-observer",
    enforce: "pre",
    manifest: Object.freeze({
      rawSHA256: RAW,
      candidateEnabled: enabled,
      inputSHA256: Object.freeze({ [BRIDGE]: CANDIDATE_BRIDGE[+enabled], [PLANNER]: plannerInput }),
      rows: 64,
      columns: 12,
      evidence,
    }),
    configResolved(config) {
      need(config?.server?.hmr === false);
    },
    transform(input, id) {
      const name = ids.get(id.split("?")[0]);
      if (!name) return;
      need(id === resolve(root, name));
      need(hash(input) === (name === BRIDGE ? CANDIDATE_BRIDGE[+enabled] : plannerInput));
      const ast = ts.createSourceFile(name, input, ts.ScriptTarget.Latest, true);
      need(ast.parseDiagnostics.length === 0);
      let ownedSourceDeclarations = 0;
      const visit = (node) => {
        if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.name.text === "ownedSourcePage"
        )
          ownedSourceDeclarations++;
        ts.forEachChild(node, visit);
      };
      visit(ast);
      need(ownedSourceDeclarations === (name === BRIDGE && enabled ? 1 : 0));
      let code = input;
      const edits = [];
      const insert = (label, anchor, addition, before = false) => {
        need(anchor.length > 0 && code.split(anchor).length === 2);
        const replacement = before ? addition + anchor : anchor + addition;
        code = code.replace(anchor, () => replacement);
        need(code.split(replacement).length === 2);
        edits.push({ label, before: anchor, after: replacement });
      };
      if (name === BRIDGE) {
        insert("module helper", "type PageInput = Omit<", helper, true);
        insert(
          "bridge row",
          "      let reads = 0,\n        resident = 0,\n        peak = 0;",
          "\n      const p8OwnedMemoryRow = p8OwnedSourceMemoryWrite(1, -1);\n      let p8OwnedSourceBaseline = 0;",
        );
        insert(
          "prior retained",
          "        reserve(priorRegionRetained);",
          "\n        p8OwnedSourceMemoryWrite(2, p8OwnedMemoryRow, priorRegionRetained);\n        p8OwnedSourceBaseline = resident;\n        p8OwnedSourceMemoryWrite(3, p8OwnedMemoryRow, 0);",
        );
        if (enabled) {
          insert(
            "producer M",
            "        const operators = ownedSourcePage.operators, OPS = ownedSourcePage.OPS, viewport = ownedSourcePage.viewport;",
            "\n        p8OwnedSourceMemoryWrite(3, p8OwnedMemoryRow, resident - p8OwnedSourceBaseline);",
          );
        }
        insert(
          "preplanner workspace",
          "          const workspace = Math.min(PEAK_LIMIT, maxPeak - resident);",
          "\n          p8OwnedSourceMemoryWrite(4, p8OwnedMemoryRow, resident, workspace, peak);",
        );
      } else {
        insert(
          "module helper",
          "export function planTextCompositions(input: unknown) {",
          helper,
          true,
        );
        insert(
          "planner row",
          "  let peakLimit = 128 * 2 ** 20,\n    visitLimit = 8_000_000;",
          "\n  const p8OwnedMemoryRow = p8OwnedSourceMemoryWrite(5, -1);",
        );
        insert(
          "first failed charge",
          "  const charge = (bytes: number) => {",
          "\n    if (bytes !== bytes || bytes % 1 !== 0 || bytes < 0 || bytes > 9007199254740991 || bytes > peakLimit - resident)\n      p8OwnedSourceMemoryWrite(8, p8OwnedMemoryRow, bytes, resident, peakLimit);\n",
        );
        insert(
          "charged peak",
          "    peak = Math.max(peak, resident);",
          "\n    p8OwnedSourceMemoryWrite(6, p8OwnedMemoryRow, resident, peak, visits, peakLimit);",
        );
        insert(
          "no candidate",
          "  if (!hasCandidate) {",
          "\n    p8OwnedSourceMemoryWrite(9, p8OwnedMemoryRow, 1, peakLimit - resident);",
        );
        insert(
          "empty completion",
          "    charge(64); // result, stats and both empty arrays, before allocation",
          "\n    p8OwnedSourceMemoryWrite(7, p8OwnedMemoryRow, resident, peak, visits, peakLimit);",
        );
        insert(
          "dense choice",
          "  if (area * 13 <= available) {",
          "\n    p8OwnedSourceMemoryWrite(9, p8OwnedMemoryRow, 2, available);",
        );
        const anchor = "    // Only owned, validated projections enter this fallback.";
        insert(
          "band choice",
          anchor,
          "    p8OwnedSourceMemoryWrite(9, p8OwnedMemoryRow, 3, available);\n",
          true,
        );
        // Final visits include the eligible-ID loop; record immediately before return.
        insert(
          "final stats",
          "  return Object.freeze({\n    pairs: Object.freeze(pairs),",
          "  p8OwnedSourceMemoryWrite(7, p8OwnedMemoryRow, resident, peak, visits, peakLimit);\n",
          true,
        );
      }
      let inverse = code;
      for (const edit of [...edits].reverse()) {
        need(inverse.split(edit.after).length === 2);
        inverse = inverse.replace(edit.after, () => edit.before);
      }
      need(inverse === input);
      need(
        ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true).parseDiagnostics.length === 0,
      );
      applied.add(name);
      evidence.push(
        Object.freeze({
          module: name,
          inputSHA256: hash(input),
          outputSHA256: hash(code),
          inverseSHA256: hash(inverse),
          anchors: Object.freeze(
            edits.map((edit) => Object.freeze({ label: edit.label, anchor: edit.before })),
          ),
        }),
      );
      return { code, map: null };
    },
    assertApplied() {
      need(applied.size === 2);
    },
  };
}
