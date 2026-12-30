// Default-off diagnostics for two frozen public planner inputs. No product edits.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import ts from "typescript";

const MODULE = "lib/trace/record-extract/text-composition-plan.ts";
const RAW = "f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771";
const VALIDATION = "2d00dc8fa6887a27de4712270f759d4614a2a4992b1087f431a574f2fb21ac4b";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const need = (value) => {
  if (!value) throw Error("PLANNER_CHARGE_OBSERVER_PREMISE");
};
export const CHARGE_ROLES = Object.freeze({
  PAINTS_ENVELOPE: 0,
  PAINT_OBJECT: 1,
  SOURCE_OBJECT: 2,
  SOURCE_KIND: 3,
  SIGNATURE: 4,
  SUPPORT_PIXELS: 5,
  CLIPPED_PIXELS: 6,
  OPAQUE_PIXELS: 7,
  CLEAR_PIXELS: 8,
  SLOT_OBJECT: 9,
  SLOT_ORIGIN: 10,
  SLOT_ADVANCE: 11,
  SLOT_END_DESCRIPTOR: 12,
  SLOT_END_ARRAY: 13,
  SLOT_TJ_ARRAY: 14,
  SLOT_TJ_OBJECT: 15,
  STATE_OBJECT: 16,
  STATE_FONT_REF: 17,
  STATE_FONT_MATRIX: 18,
  STATE_DEVICE_MATRIX: 19,
  EMPTY_RESULT: 20,
  DENSE_WORKSPACE: 21,
  DENSE_SHARED: 22,
  BAND_WORKSPACE: 23,
  BAND_SHARED: 24,
  PROPAGATION_QUEUE: 25,
  INCLUDED_FLAGS: 26,
  PAIR_RESULT: 27,
  FINAL_RESULT: 28,
});

/** Self-contained init script. Buffer cost is diagnostic overhead, not RSS or a
 * planner reservation. invalidEvents includes conflicting terminal events.
 * sinkFailures counts faults caught INSIDE this fixed sink; a foreign sink
 * throwing past its own guard cannot be counted by the swallowing call sites.
 * Protocol: op,row,role,site,bytes,resident,peak,visits,cap,n,completed,D,R,
 * preResident,prePeak,preVisits,failKind. Every argument is positional.
 * Ops: 1 enter, 2 sample, 4 accepted, 5 failed, 6 paint boundary,
 * 7 constructed return, 8 step guard, 9 initial limits.
 */
export function initPlannerChargeObserver() {
  try {
    const old = Object.getOwnPropertyDescriptor(globalThis, "__p8PlannerChargeNumbers");
    const oldSink = Object.getOwnPropertyDescriptor(globalThis, "__p8PlannerChargeWrite");
    if (old || oldSink) {
      if (
        old &&
        oldSink &&
        old.value instanceof Float64Array &&
        old.value.length === 9420 &&
        old.value[0] === 1 &&
        old.value[1] === 64 &&
        old.value[6] === 27 &&
        old.value[8] === 147 &&
        typeof oldSink.value === "function" &&
        old.writable === false &&
        old.configurable === false &&
        oldSink.writable === false &&
        oldSink.configurable === false
      )
        return;
      throw 0;
    }
    const numbers = new Float64Array(9420);
    numbers[0] = 1;
    numbers[1] = 64;
    numbers[4] = 40;
    numbers[5] = 29;
    numbers[6] = 27;
    numbers[7] = 3;
    numbers[8] = 147;
    numbers[11] = 1;
    const finite = Number.isFinite;
    const sink = (
      op,
      row,
      role = 0,
      site = 0,
      bytes = 0,
      resident = 0,
      peak = 0,
      visits = 0,
      cap = 0,
      n = -1,
      completed = 0,
      saved = -1,
      retired = -1,
      preResident = 0,
      prePeak = 0,
      preVisits = 0,
      failKind = 0,
    ) => {
      try {
        if (op === 1) {
          if (role !== 0 && role !== 1) {
            numbers[9]++;
            return -1;
          }
          if (numbers[2] >= 64) {
            numbers[3]++;
            return -1;
          }
          const next = numbers[2]++,
            at = 12 + next * 147;
          numbers[at] = 1;
          numbers[at + 1] = role;
          numbers[at + 2] = numbers[at + 10] = numbers[at + 21] = -1;
          numbers[at + 8] = numbers[at + 9] = role ? 0 : -1;
          numbers[at + 25] = numbers[at + 26] = role ? 0 : -1;
          return next;
        }
        // Overflow/unavailable rows produce no fabricated records or invalid events.
        if (row === -1) return -1;
        if (
          !finite(row) ||
          row % 1 ||
          row < 0 ||
          row >= numbers[2] ||
          !finite(op) ||
          op < 2 ||
          op > 9 ||
          op === 3 ||
          op % 1 ||
          !finite(resident) ||
          !finite(peak) ||
          !finite(visits) ||
          !finite(cap) ||
          !finite(n) ||
          !finite(completed) ||
          !finite(saved) ||
          !finite(retired)
        ) {
          numbers[9]++;
          return -1;
        }
        const at = 12 + row * 147;
        if (
          numbers[at] & 30 ||
          completed < numbers[at + 3] ||
          completed < 0 ||
          completed % 1 ||
          n < -1 ||
          n % 1 ||
          (n < 0 ? completed !== 0 : completed > n) ||
          (numbers[at + 2] >= 0 && n !== numbers[at + 2])
        ) {
          numbers[9]++;
          return -1;
        }
        if (op === 4 || op === 5) {
          if (!finite(role) || role % 1 || role < 0 || role >= 29) {
            numbers[9]++;
            return -1;
          }
          // Static role + variant mapping. No per-charge object/array is built.
          if (role === 0) site = 1;
          else if (role === 1 || role === 2 || role === 9 || role === 15 || role === 16) site = 2;
          else if (role === 3 || role === 4 || role === 17) site = 3;
          else if (role >= 5 && role <= 8) site = numbers[at + 1] ? 15 : 4;
          else if (
            role === 10 ||
            role === 11 ||
            role === 13 ||
            role === 14 ||
            role === 18 ||
            role === 19
          )
            site = 4;
          else if (role === 12) site = 5;
          else site = role - 14;
          const bucket = at + 27 + role * 3;
          if (
            numbers[bucket + 1] > numbers[bucket] ||
            numbers[bucket] < 0 ||
            numbers[bucket + 1] < 0
          ) {
            numbers[9]++;
            return -1;
          }
        }
        numbers[at + 2] = n;
        numbers[at + 3] = completed;
        numbers[at + 4] = resident;
        numbers[at + 5] = peak;
        numbers[at + 6] = visits;
        numbers[at + 7] = cap;
        numbers[at + 8] = saved;
        numbers[at + 9] = retired;
        const bucket = at + 27 + role * 3;
        if (op === 4) {
          if (typeof bytes !== "number" || !finite(bytes) || bytes < 0) {
            numbers[9]++;
            return -1;
          }
          numbers[bucket]++;
          numbers[bucket + 1]++;
          numbers[bucket + 2] += bytes;
        } else if (op === 5) {
          if (
            !finite(preResident) ||
            !finite(prePeak) ||
            !finite(preVisits) ||
            (failKind !== 1 && failKind !== 2 && failKind !== 3)
          ) {
            numbers[9]++;
            return -1;
          }
          numbers[bucket]++;
          numbers[at] |= 4;
          numbers[at + 10] = role;
          let kind = 0;
          if (typeof bytes !== "number") kind = 4;
          else if (bytes !== bytes) kind = 1;
          else if (bytes === Infinity) kind = 2;
          else if (bytes === -Infinity) kind = 3;
          numbers[at + 11] = kind ? 0 : bytes;
          numbers[at + 12] = kind;
          numbers[at + 13] = preResident;
          numbers[at + 14] = prePeak;
          numbers[at + 15] = preVisits;
          numbers[at + 16] = cap;
          numbers[at + 17] = n;
          numbers[at + 18] = completed;
          numbers[at + 19] = saved;
          numbers[at + 20] = retired;
          numbers[at + 21] = site;
          numbers[at + 22] = resident;
          numbers[at + 23] = peak;
          numbers[at + 24] = failKind;
        } else if (op === 6) {
          numbers[at + 25] = saved;
          numbers[at + 26] = retired;
        } else if (op === 7) numbers[at] |= 2;
        else if (op === 8) numbers[at] |= 8;
        else if (op === 9) numbers[at] |= 16;
        return row;
      } catch {
        numbers[10]++;
        return -1;
      }
    };
    Object.defineProperty(globalThis, "__p8PlannerChargeNumbers", { value: numbers });
    Object.defineProperty(globalThis, "__p8PlannerChargeWrite", { value: sink });
  } catch {
    try {
      Object.defineProperty(globalThis, "__p8PlannerChargeInitFailure", { value: 1 });
    } catch {
      /* Installation failures never change planner control flow. */
    }
  }
}

const callees = new Set(["charge", "array", "object", "string", "pixels"]);
function callsIn(tree) {
  const calls = [];
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      callees.has(node.expression.text)
    )
      calls.push(node);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return calls;
}
function enclosingHelper(node) {
  for (let parent = node.parent; parent; parent = parent.parent)
    if (
      ts.isArrowFunction(parent) &&
      ts.isVariableDeclaration(parent.parent) &&
      ts.isIdentifier(parent.parent.name) &&
      callees.has(parent.parent.name.text)
    )
      return parent;
}

// Each literal is selected by its original callee and public syntax anchor,
// never by runtime byte size. The two shared sites are ordered in source.
function reservationInventory(tree, variant) {
  const calls = callsIn(tree),
    counts = { charge: 0, array: 0, object: 0, string: 0, pixels: 0 };
  const literals = new Set();
  let shared = 0;
  const records = calls.map((node) => {
    const callee = node.expression.text,
      args = node.arguments,
      a = args[0]?.getText(tree),
      b = args[1]?.getText(tree);
    counts[callee]++;
    let role, site;
    if (callee === "object") {
      role = { "v:7": 9, "tj:3": 15, "state:11": 16, "v:8": 1, "source:5": 2 }[`${a}:${b}`];
    } else if (callee === "string") {
      role = { 'data(source, "kind")': 3, 'data(v, "signature")': 4, 'data(state, "fontRef")': 17 }[
        a
      ];
    } else if (callee === "pixels") {
      role = {
        'data(v, "support")': 5,
        'data(v, "clipped")': 6,
        'data(v, "opaqueOverwritePixels")': 7,
        'data(v, "fullyClearedPixels")': 8,
      }[a];
    } else if (callee === "array") {
      role = {
        'data(v, "origin")': 10,
        'data(v, "advance")': 11,
        "endDescriptor.value": 13,
        'data(v, "tjBefore")': 14,
        'data(state, "fontMatrix")': 18,
        'data(state, "deviceTextMatrix")': 19,
      }[a];
      if (a === "v") {
        need(variant === "raw");
        role = "p8Role";
      }
    } else {
      const direct = {
        "n * 128": [0, 1],
        32: [12, 5],
        64: [20, 6],
        "area * 13": [21, 7],
        "fixed + 15 * width * rows": [23, 9],
        "n * 8": [25, 11],
        n: [26, 12],
        "64 + shared[i].length * 8": [27, 13],
        "n * 8 + 64": [28, 14],
      }[a];
      if (direct) [role, site] = direct;
      else if (a === "16") {
        role = shared++ ? 24 : 22;
        site = role === 22 ? 8 : 10;
      } else {
        const helper = enclosingHelper(node)?.parent.name.text;
        site = { object: 2, string: 3, array: 4, pixels: 15 }[helper];
        need(
          (helper === "object" && a === "32 + fields * 32") ||
            (helper === "string" && a === "v.length * 2") ||
            (helper === "array" && a === "32 + length * (8 + borrowed)") ||
            (helper === "pixels" &&
              variant !== "raw" &&
              a === "(compact ? 128 : 32) + length * ((compact ? 4 : 8) + borrowed)"),
        );
        role = "p8Role";
      }
    }
    need(role !== undefined);
    if (typeof role === "number") {
      need(!literals.has(role));
      literals.add(role);
    } else need(enclosingHelper(node));
    need(
      args.length ===
        (callee === "charge"
          ? 1
          : callee === "array"
            ? a === "v"
              ? 4
              : 3
            : callee === "pixels"
              ? 1
              : 2),
    );
    return { node, callee, role, site };
  });
  need(
    counts.charge === (variant === "raw" ? 14 : 15) &&
      counts.array === (variant === "raw" ? 7 : 6) &&
      counts.object === 5 &&
      counts.string === 3 &&
      counts.pixels === 4 &&
      shared === 2 &&
      literals.size === 29,
  );
  for (let role = 0; role < 29; role++) need(literals.has(role));
  return records;
}

function checkBindings(code, records) {
  const tree = ts.createSourceFile(MODULE, code, ts.ScriptTarget.Latest, true);
  need(tree.parseDiagnostics.length === 0);
  const host = {
    getSourceFile: (name) => (name === MODULE ? tree : undefined),
    getDefaultLibFileName: () => "lib.d.ts",
    writeFile() {},
    getCurrentDirectory: () => "",
    getDirectories: () => [],
    fileExists: (name) => name === MODULE,
    readFile: (name) => (name === MODULE ? code : undefined),
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
  };
  const checker = ts
    .createProgram([MODULE], { noLib: true, noResolve: true }, host)
    .getTypeChecker();
  const calls = callsIn(tree);
  need(calls.length === records.length);
  const helpers = new Map();
  const insertedSymbols = new Set();
  function declarations(node) {
    if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node)) &&
      ts.isIdentifier(node.name) &&
      node.name.text.startsWith("p8")
    ) {
      const symbol = checker.getSymbolAtLocation(node.name);
      need(symbol);
      insertedSymbols.add(symbol);
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      callees.has(node.name.text) &&
      ts.isArrowFunction(node.initializer)
    )
      helpers.set(node.name.text, checker.getSymbolAtLocation(node.name));
    ts.forEachChild(node, declarations);
  }
  declarations(tree);
  function checkInserted(node) {
    if (ts.isIdentifier(node) && node.text.startsWith("p8"))
      need(insertedSymbols.has(checker.getSymbolAtLocation(node)));
    ts.forEachChild(node, checkInserted);
  }
  checkInserted(tree);
  for (let i = 0; i < calls.length; i++) {
    const node = calls[i],
      record = records[i],
      callee = node.expression.text;
    need(
      callee === record.callee &&
        checker.getSymbolAtLocation(node.expression) === helpers.get(callee),
    );
    const index = callee === "array" ? 4 : callee === "pixels" ? 1 : callee === "charge" ? 1 : 2;
    const role = node.arguments[index];
    need(node.arguments.length === index + 1);
    if (typeof record.role === "number")
      need(ts.isNumericLiteral(role) && +role.text === record.role);
    else {
      const helper = enclosingHelper(node),
        parameter = helper?.parameters.find((p) => p.name.getText(tree) === "p8Role");
      need(
        parameter &&
          ts.isIdentifier(role) &&
          checker.getSymbolAtLocation(role) === checker.getSymbolAtLocation(parameter.name),
      );
    }
    if (callee === "array")
      need(
        node.arguments[3].kind ===
          (record.role === "p8Role" ? ts.SyntaxKind.TrueKeyword : ts.SyntaxKind.FalseKeyword),
      );
  }
}

export async function createPlannerChargeObserver({ root, enabled = false, variant = "raw" }) {
  need(
    typeof root === "string" &&
      typeof enabled === "boolean" &&
      (variant === "raw" || variant === "validation-retirement"),
  );
  const id = resolve(root, MODULE),
    raw = await readFile(id, "utf8");
  need(hash(raw) === RAW);
  const pin = variant === "raw" ? RAW : VALIDATION;
  const manifest = {
    enabled,
    variant,
    module: MODULE,
    rawSHA256: RAW,
    inputSHA256: pin,
    outputSHA256: pin,
    inverseSHA256: pin,
    edits: Object.freeze([]),
  };
  let applied = false;
  return {
    name: "local-planner-charge-observer",
    enforce: "pre",
    manifest,
    configResolved(config) {
      need(!enabled || config?.server?.hmr === false);
    },
    transform(input, requestedId) {
      if (requestedId.split("?")[0] !== id) return;
      need(requestedId === id && hash(input) === pin);
      if (!enabled) return;
      need(!applied);
      const tree = ts.createSourceFile(MODULE, input, ts.ScriptTarget.Latest, true);
      need(tree.parseDiagnostics.length === 0);
      need(!input.includes("p8Role") && !input.includes("p8Charge"));
      const records = reservationInventory(tree, variant),
        edits = [];
      let code = input;
      const edit = (label, before, after) => {
        need(code.split(before).length === 2);
        code = code.replace(before, () => after);
        need(code.split(after).length === 2);
        edits.push(Object.freeze({ label, before, after }));
      };
      // Unique numeric argument inserts are removed exactly once by the inverse.
      // Descending offsets keep every original argument byte and evaluation.
      const insertions = records
        .map((record, index) => {
          const { node, callee, role } = record;
          const trailing = node.arguments.hasTrailingComma;
          let tail = trailing ? "" : ",";
          if (callee === "array" && node.arguments.length === 3) tail += " false,";
          tail += ` /* p8 reservation ${index} */ ${role}`;
          return { at: node.end - 1, tail };
        })
        .sort((a, b) => b.at - a.at);
      for (const { at, tail } of insertions) {
        code = code.slice(0, at) + tail + code.slice(at);
        edits.push(Object.freeze({ label: "reservation argument", before: "", after: tail }));
      }
      edit(
        "object role",
        "const object = (v: unknown, fields: number)",
        "const object = (v: unknown, fields: number, p8Role: number)",
      );
      edit(
        "string role",
        "const string = (v: unknown, max: number)",
        "const string = (v: unknown, max: number, p8Role: number)",
      );
      edit(
        "array role",
        "item: (v: unknown) => T, typed = false)",
        "item: (v: unknown) => T, typed = false, p8Role: number)",
      );
      edit(
        "pixels role",
        "const pixels = (v: unknown)",
        "const pixels = (v: unknown, p8Role: number)",
      );
      const d = variant === "raw" ? "-1" : "compactSavedBytes";
      const r = variant === "raw" ? "-1" : "retiredBytes";
      const sample =
        "resident, peak, visits, peakLimit, p8ChargeN, p8ChargeCompleted, " + d + ", " + r;
      const observe = (op) =>
        `try { p8ChargeSink?.(${op}, p8ChargeRow, 0, 0, 0, ${sample}); } catch { /* diagnostic only */ }`;
      edit(
        "entry capture",
        "  const charge = (bytes: number) => {",
        `  let p8ChargeSink: ((op: number, row: number, role?: number, site?: number, bytes?: unknown, resident?: number, peak?: number, visits?: number, cap?: number, n?: number, completed?: number, saved?: number, retired?: number, preResident?: number, prePeak?: number, preVisits?: number, failKind?: number) => number) | undefined;
  let p8ChargeRow = -1, p8ChargeN = -1, p8ChargeCompleted = 0;
  try {
    p8ChargeSink = (globalThis as any).__p8PlannerChargeWrite;
    if (typeof p8ChargeSink === "function") p8ChargeRow = p8ChargeSink(1, -1, ${variant === "raw" ? 0 : 1});
    else p8ChargeSink = undefined;
  } catch { p8ChargeSink = undefined; }
  const charge = (bytes: number, p8Role: number) => {`,
      );
      edit(
        "guard and original body",
        `    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > peakLimit - resident)
      throw new Error(LIMIT);
    resident += bytes;
    peak = Math.max(peak, resident);`,
        `    const p8ChargePreResident = resident, p8ChargePrePeak = peak, p8ChargePreVisits = visits;
    let p8ChargeRefused = false, p8ChargeResidentUpdated = false;
    try {
      if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > peakLimit - resident) {
        const p8ChargeLimitError = new Error(LIMIT);
        p8ChargeRefused = true;
        throw p8ChargeLimitError;
      }
      resident += bytes;
      p8ChargeResidentUpdated = true;
      peak = Math.max(peak, resident);
    } catch (p8ChargeError) {
      try { p8ChargeSink?.(5, p8ChargeRow, p8Role, 0, bytes, ${sample}, p8ChargePreResident, p8ChargePrePeak, p8ChargePreVisits, p8ChargeRefused ? 1 : p8ChargeResidentUpdated ? 2 : 3); } catch { /* diagnostic only */ }
      throw p8ChargeError;
    }
    try { p8ChargeSink?.(4, p8ChargeRow, p8Role, 0, bytes, ${sample}); } catch { /* diagnostic only */ }`,
      );
      edit(
        "step guard",
        "    if (visits >= visitLimit) throw new Error(LIMIT);",
        `    if (visits >= visitLimit) {
      const p8ChargeStepError = new Error(LIMIT);
      ${observe(8)}
      throw p8ChargeStepError;
    }`,
      );
      edit(
        "initial limit guard",
        "  if (!peakLimit || !visitLimit) throw new Error(LIMIT);",
        `  if (!peakLimit || !visitLimit) {
    const p8ChargeInitError = new Error(LIMIT);
    ${observe(9)}
    throw p8ChargeInitError;
  }`,
      );
      edit(
        "validated n",
        '  const n = integer(data(raw, "length"), 100_000);',
        `  const n = integer(data(raw, "length"), 100_000);
  p8ChargeN = n;
  ${observe(2)}`,
      );
      const boundary =
        variant === "raw"
          ? "    previousMode0Fill = mode0Fill;"
          : "    retirePaint(p, prefixOpen);";
      edit(
        "completed paint boundary",
        boundary,
        `${boundary}
    p8ChargeCompleted++;
    ${observe(6)}`,
      );
      // Construct/freeze first. A throwing Object.freeze cannot mark a return.
      edit(
        "empty constructed return",
        `    return Object.freeze({
      pairs: Object.freeze([]),
      eligiblePaintIds: Object.freeze([]),
      stats: Object.freeze({ peakBytes: peak, visits }),
    });`,
        `    const p8ChargeEmptyResult = Object.freeze({
      pairs: Object.freeze([]),
      eligiblePaintIds: Object.freeze([]),
      stats: Object.freeze({ peakBytes: peak, visits }),
    });
    ${observe(7)}
    return p8ChargeEmptyResult;`,
      );
      edit(
        "final constructed return",
        `  return Object.freeze({
    pairs: Object.freeze(pairs),
    eligiblePaintIds: Object.freeze(eligiblePaintIds),
    stats: Object.freeze({ peakBytes: peak, visits }),
  });`,
        `  const p8ChargeFinalResult = Object.freeze({
    pairs: Object.freeze(pairs),
    eligiblePaintIds: Object.freeze(eligiblePaintIds),
    stats: Object.freeze({ peakBytes: peak, visits }),
  });
  ${observe(7)}
  return p8ChargeFinalResult;`,
      );
      checkBindings(code, records);
      let inverse = code;
      for (const { before, after } of [...edits].reverse()) {
        need(inverse.split(after).length === 2);
        inverse = inverse.replace(after, () => before);
      }
      need(inverse === input);
      manifest.outputSHA256 = hash(code);
      manifest.inverseSHA256 = hash(inverse);
      manifest.edits = Object.freeze(edits);
      Object.freeze(manifest);
      applied = true;
      return { code, map: null };
    },
    assertApplied() {
      need(applied);
    },
  };
}
