// Draft B8 pretests on public synthetic bytes only. No candidate implementation,
// native observer, source/font lifecycle or elapsed-time claim is supplied here.
// API absence is premise RED; the coordinator owns the separate native RED.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { createHook } from "node:async_hooks";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const LIMIT = 8_000_000;
const MODULES = [
  "lib/trace/record-extract/two-pass-pixel-bridge.ts",
  "lib/trace/record-extract/glyph-ink-observer.ts",
  "lib/trace/record-extract/observed-read.ts",
];
const FIXTURE = "tests/fixtures/record-extract/source-font-byte-proposal.mjs";
const HASHES = [
  "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8",
  "b6f02ae4d72399123338c3a5b34a1dda9e66eafc9203fc01922775aca0a9fe64",
  "20f18592b3be1d261a2bbf7e9ea61c6513af2b380bb2a0fe37af605997b9a8aa",
  "430e23e7d41257759b6204d49f03e1376c9ddb5c0887fe60c5623b8d48bd30a6",
];
const hash = (value) => createHash("sha256").update(value).digest("hex");
const names = [
  "createClosedMarkerAccounting",
  "createClosedSourceAccounting",
  "isClosedSourceAccounting",
  "equalSourceFontBytes",
];

let createCandidate;
async function factory() {
  if (createCandidate) return createCandidate;
  let api;
  try {
    api = await import("../scripts/p8-marker-byte-candidate.mjs");
  } catch (error) {
    if (
      error.code === "ERR_MODULE_NOT_FOUND" &&
      error.message.includes("p8-marker-byte-candidate.mjs")
    )
      assert.fail("B8_API_ABSENT_PREMISE_RED: not native behavior RED");
    throw error;
  }
  assert.equal(typeof api.createMarkerByteCandidate, "function", "B8_FACTORY_API_REQUIRED");
  createCandidate = api.createMarkerByteCandidate;
  return createCandidate;
}
async function candidate(options = {}) {
  return (await factory())({ root, ...options });
}

async function runtime() {
  const p = await candidate({ enabled: true });
  assert.equal(typeof p.runtimeSource, "string", "SAME_GENERATED_GLYPH_RUNTIME_REQUIRED");
  const ast = ts.createSourceFile(
    "public-marker-runtime.ts",
    p.runtimeSource,
    ts.ScriptTarget.Latest,
    true,
  );
  assert.equal(ast.parseDiagnostics.length, 0, "VALID_RUNTIME_TYPESCRIPT");
  assert.equal(ast.statements.some(ts.isImportDeclaration), false, "STANDALONE_RUNTIME");
  const code = ts.transpileModule(p.runtimeSource, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const scope = vm.createContext({ exports: {} });
  vm.runInContext(code, scope, { timeout: 1000 });
  for (const name of names)
    assert.equal(typeof scope.exports[name], "function", "RUNTIME_API: " + name);
  return { ...scope.exports, ast, scope };
}

// The fourth argument is the existing private closed-comparison route. The
// caller derives it from the brand predicate, as the real glyph guard does.
// Calling the private true flag directly is NOT a public authority proof.
function compare(r, a, b, accounting) {
  return r.equalSourceFontBytes(a, b, accounting, r.isClosedSourceAccounting(accounting));
}
function caught(action) {
  try {
    return { threw: false, value: action() };
  } catch (error) {
    return { threw: true, error };
  }
}
function sameThrow(action, sentinel) {
  const result = caught(action);
  assert.equal(result.threw, true, "THROW_REQUIRED");
  assert.equal(result.error, sentinel, "FIRST_ERROR_IDENTITY");
}
function marker(
  r,
  fail = () => {
    throw Error("PDF_RASTER_LIMIT");
  },
  reserve = () => {},
) {
  return r.createClosedMarkerAccounting(reserve, fail);
}
function views(offset, length) {
  const a = new Uint8Array(new ArrayBuffer(length + 16), offset, length);
  const b = new Uint8Array(new ArrayBuffer(length + 16), 7 - offset, length);
  for (let i = 0; i < length; i++) a[i] = (i * 37 + length * 11) % 251;
  b.set(a);
  return { a, b };
}

test("B8 API absence is a premise RED and both off forms preserve raw modules", async () => {
  const modules = ["two-pass-pixel-bridge.ts", "glyph-ink-observer.ts"];
  for (const options of [{}, { enabled: false }]) {
    const p = await candidate(options);
    assert.equal(typeof p.transform, "function");
    for (const file of modules) {
      const id = resolve(root, "lib/trace/record-extract", file);
      assert.equal(
        await p.transform((await readFile(id, "utf8")) + "\n", id),
        undefined,
        "DEFAULT_OFF_MUST_NOT_APPLY_EVEN_TO_DRIFTED_ARGUMENT",
      );
    }
  }
});

test("B8 marker factory exposes only reserve/fail and joins the existing closed brand", async () => {
  const r = await runtime();
  const declarations = r.ast.statements.filter(
    (n) => ts.isFunctionDeclaration(n) && n.name?.text === "createClosedMarkerAccounting",
  );
  assert.equal(declarations.length, 1, "ONE_FACTORY_IN_THE_EXPOSED_RUNTIME_BODY");
  assert.equal(
    declarations[0].parameters.length,
    2,
    "NO_EXTERNAL_CAP_VISIT_OR_INITIAL_COUNT_INPUT",
  );
  const reservations = [],
    reserve = (n) => reservations.push(n),
    a = marker(r, undefined, reserve);
  assert.equal(Object.isFrozen(a), true);
  assert.equal(a.reserve, reserve);
  assert.equal(a.count(), 0);
  assert.equal(r.isClosedMarkerAccounting, undefined, "NO_SEPARATE_MARKER_BRAND_API");
  assert.equal(
    r.isClosedSourceAccounting(a),
    true,
    "MARKER_ENTERS_EXISTING_CLOSED_COMPARISON_BRAND",
  );
  const source = r.createClosedSourceAccounting(reserve);
  assert.equal(r.isClosedSourceAccounting(source), true);
  const before = reservations.length;
  a.visit();
  a.visit(7);
  a.visit(0);
  assert.equal(a.count(), 8);
  assert.equal(reservations.length, before, "VISITS_DO_NOT_CALL_RESERVE");
  a.reserve(19);
  assert.equal(reservations.at(-1), 19);
  assert.equal(a.count(), 8);
  for (const args of [
    [null, () => {}],
    [1, () => {}],
    [() => {}, null],
    [() => {}, 1],
  ]) {
    const failure = caught(() => r.createClosedMarkerAccounting(...args));
    assert.equal(failure.threw, true);
    assert.equal(failure.error?.name, "TypeError");
  }
});

test("B8 geometry visits and successive byte guards consume the same fixed counter", async () => {
  const r = await runtime(),
    a = marker(r);
  a.visit(31);
  for (const n of [0, 1, 7, 8, 9, 17, 4099]) {
    const before = a.count();
    assert.equal(compare(r, new Uint8Array(n), new Uint8Array(n), a), true);
    assert.equal(a.count() - before, 1 + Math.ceil(n / 8), "ONE_LENGTH_PLUS_EIGHT_BYTE_UNITS");
    a.visit(3);
  }
  const expected =
    31 + [0, 1, 7, 8, 9, 17, 4099].reduce((sum, n) => sum + 1 + Math.ceil(n / 8) + 3, 0);
  assert.equal(a.count(), expected);
});

test("B8 every offset, lane and tail compares all bytes with exact closed costs", async () => {
  const r = await runtime();
  for (let offset = 0; offset < 8; offset++)
    for (let n = 0; n < 40; n++) {
      const { a, b } = views(offset, n),
        budget = marker(r);
      assert.equal(compare(r, a, b, budget), true);
      assert.equal(budget.count(), 1 + Math.ceil(n / 8));
      for (let i = 0; i < n; i++) {
        a[i] ^= 1;
        const changed = marker(r);
        assert.equal(compare(r, a, b, changed), false, JSON.stringify({ offset, n, i }));
        assert.equal(changed.count(), 2 + Math.floor(i / 8));
        a[i] ^= 1;
      }
    }
});

test("B8 length mismatch spends one visit and never scans a byte group", async () => {
  const r = await runtime(),
    a = marker(r);
  assert.equal(compare(r, new Uint8Array(3), new Uint8Array(4), a), false);
  assert.equal(a.count(), 1);
});

test("B8 exact 8M geometry plus font budget succeeds; next visit fails without increment", async () => {
  const r = await runtime(),
    sentinel = Object.freeze({ public: "marker-limit" });
  let failures = 0;
  const a = marker(r, () => {
    failures++;
    throw sentinel;
  });
  a.visit(LIMIT - 4);
  assert.equal(compare(r, new Uint8Array(17), new Uint8Array(17), a), true);
  assert.equal(a.count(), LIMIT);
  a.visit(0);
  sameThrow(() => a.visit(), sentinel);
  assert.equal(a.count(), LIMIT, "OVERFLOW_PRESERVES_PREVIOUS_COUNT");
  assert.equal(failures, 1);
  a.visit(0);
  assert.equal(a.count(), LIMIT, "ORDINARY_THROW_IS_NOT_TERMINAL");
});

test("B8 one short font guard fails at its actual unit without hidden geometry credit", async () => {
  const r = await runtime(),
    sentinel = Object.freeze({ public: "font-limit" });
  const a = marker(r, () => {
    throw sentinel;
  });
  a.visit(LIMIT - 3);
  sameThrow(() => compare(r, new Uint8Array(17), new Uint8Array(17), a), sentinel);
  assert.equal(a.count(), LIMIT);
});

test("B8 invalid visit amounts preserve count and callback-thrown values exactly", async () => {
  const r = await runtime();
  for (const n of [-1, 0.5, 1.5, NaN, Infinity, -Infinity, 2 ** 53, LIMIT + 1, "1", null, {}, 1n])
    for (const sentinel of [undefined, Object.freeze({ public: "invalid-amount" })]) {
      let calls = 0;
      const a = marker(r, () => {
        calls++;
        throw sentinel;
      });
      a.visit(11);
      sameThrow(() => a.visit(n), sentinel);
      assert.equal(a.count(), 11, "INVALID_INPUT_DOES_NOT_INCREMENT");
      assert.equal(calls, 1);
      a.visit(1);
      assert.equal(a.count(), 12, "SMALL_VALID_VISIT_RETRIES_AFTER_NORMAL_FAIL_THROW");
    }
});

test("B8 returning fail callbacks poison accounting, including later zero visits", async () => {
  const r = await runtime();
  for (const returned of [undefined, null, true, 0, Object.freeze({ public: "returned" })]) {
    let calls = 0;
    const a = marker(r, () => {
      calls++;
      return returned;
    });
    assert.throws(() => a.visit(LIMIT + 1), { message: "SOURCE_FONT_MARKER_FAIL_RETURNED" });
    assert.equal(a.count(), 0);
    assert.throws(() => a.visit(0), { message: "SOURCE_FONT_MARKER_FAIL_RETURNED" });
    assert.equal(a.count(), 0);
    assert.equal(calls, 1, "POISON_DOES_NOT_INVOKE_EXTERNAL_FAIL_AGAIN");
  }
});

test("B8 fail callback reentry is exact and cannot alter the failed count", async () => {
  const r = await runtime();
  for (const sentinel of [undefined, Object.freeze({ public: "outer-fail" })]) {
    let a,
      calls = 0,
      nested;
    a = marker(r, () => {
      calls++;
      nested = caught(() => a.visit(1));
      throw sentinel;
    });
    a.visit(9);
    sameThrow(() => a.visit(LIMIT), sentinel);
    assert.equal(nested?.threw, true);
    assert.equal(nested.error?.message, "SOURCE_FONT_MARKER_REENTRY");
    assert.equal(calls, 1, "REENTRY_DOES_NOT_CALL_FAIL_RECURSIVELY");
    assert.equal(a.count(), 9);
    a.visit(1);
    assert.equal(a.count(), 10, "NORMAL_FAIL_THROW_REMAINS_RETRYABLE");
  }
  let a, nested;
  a = marker(r, () => {
    nested = caught(() => a.visit(0));
    return true;
  });
  assert.throws(() => a.visit(-1), { message: "SOURCE_FONT_MARKER_FAIL_RETURNED" });
  assert.equal(nested?.threw, true);
  assert.equal(nested.error?.message, "SOURCE_FONT_MARKER_REENTRY");
  assert.throws(() => a.visit(0), { message: "SOURCE_FONT_MARKER_FAIL_RETURNED" });
  assert.equal(a.count(), 0);
});

test("B8 copies, proxies, inheritance and external claims never acquire closed identity", async () => {
  const r = await runtime();
  for (const wrap of [
    (a) => ({ ...a }),
    (a) => new Proxy(a, {}),
    (a) => Object.create(a),
    (a) => ({
      visit: a.visit,
      reserve: a.reserve,
      count: a.count,
      unit: 8,
      limit: LIMIT,
      initial: 0,
    }),
  ]) {
    const closed = marker(r),
      fake = wrap(closed);
    assert.equal(r.isClosedSourceAccounting(fake), false);
    assert.equal(compare(r, new Uint8Array(17), new Uint8Array(17), fake), true);
    assert.equal(closed.count(), 18, "FALSE_BRAND_USES_ORIGINAL_PER_BYTE_SCHEDULE");
  }
  for (const value of [null, undefined, true, 8, "closed", () => {}]) {
    assert.equal(r.isClosedSourceAccounting(value), false);
  }
  const other = await runtime(),
    authentic = marker(r);
  assert.equal(other.isClosedSourceAccounting(authentic), false, "BRAND_IS_RUNTIME_LOCAL");
});

test("B8 untrusted cap/initial/visit properties are never read or registered", async () => {
  const r = await runtime();
  let reads = 0;
  const claims = {};
  for (const key of ["cap", "limit", "initial", "visit", "unit"])
    Object.defineProperty(claims, key, {
      get() {
        reads++;
        throw Error("EXTERNAL_BUDGET_CLAIM_READ");
      },
    });
  const a = r.createClosedMarkerAccounting(
    () => {},
    () => {
      throw Error("PDF_RASTER_LIMIT");
    },
    claims,
  );
  assert.equal(a.count(), 0);
  a.visit(LIMIT);
  assert.equal(a.count(), LIMIT);
  assert.equal(caught(() => a.visit()).threw, true);
  assert.equal(a.count(), LIMIT);
  assert.equal(reads, 0);
});

test("B8 generic byte callbacks retain ascending order, dynamic lookup and short circuit", async () => {
  const r = await runtime(),
    a = new Uint8Array(19),
    b = new Uint8Array(19).fill(7);
  const order = [];
  let calls = 0;
  const dynamic = {
    visit() {
      calls++;
      dynamic.visit = () => {
        const i = order.length;
        order.push(i);
        a[i] = b[i];
      };
    },
  };
  assert.equal(compare(r, a, b, dynamic), true);
  assert.equal(calls, 1);
  assert.deepEqual(
    order,
    Array.from({ length: 19 }, (_, i) => i),
  );
  let visits = 0;
  const late = {
    visit() {
      if (++visits === 3) throw Error("UNREACHABLE_LATE_ERROR");
    },
  };
  assert.equal(compare(r, Uint8Array.of(1, 0), Uint8Array.of(0, 0), late), false);
  assert.equal(visits, 2);
  for (const sentinel of [undefined, null, Object.freeze({ public: "generic-identity" })]) {
    let at = 0;
    const failing = {
      visit() {
        if (++at === 2) throw sentinel;
      },
    };
    sameThrow(() => compare(r, Uint8Array.of(1), Uint8Array.of(0), failing), sentinel);
    assert.equal(at, 2);
  }
});

test("B8 fixed closed buffers reject SAB, RAB, detached and proxy views on either side", async () => {
  const r = await runtime();
  const detached = new ArrayBuffer(4),
    detachedView = new Uint8Array(detached);
  structuredClone(detached, { transfer: [detached] });
  const invalid = [
    new Uint8Array(new SharedArrayBuffer(4)),
    new Uint8Array(new ArrayBuffer(4, { maxByteLength: 8 })),
    detachedView,
    new Proxy(new Uint8Array(4), {}),
    new Uint8ClampedArray(4),
    new DataView(new ArrayBuffer(4)),
  ];
  assert.equal(
    Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "resizable")?.get instanceof Function,
    true,
    "NODE24_RAB_PREMISE_REQUIRED_NO_SKIP",
  );
  for (const value of invalid)
    for (const side of [0, 1]) {
      const accounting = marker(r),
        good = new Uint8Array(4);
      assert.equal(
        caught(() =>
          side === 0 ? compare(r, value, good, accounting) : compare(r, good, value, accounting),
        ).threw,
        true,
      );
      assert.equal(accounting.count(), 1, "UNSUPPORTED_CLOSED_BUFFER_HAS_NO_GENERIC_FALLBACK");
    }
});

test("B8 existing source factory keeps its original counter and unit8 comparison semantics", async () => {
  const r = await runtime(),
    reserve = () => {},
    source = r.createClosedSourceAccounting(reserve);
  assert.equal(Object.isFrozen(source), true);
  assert.equal(source.reserve, reserve);
  assert.equal(source.count(), 0);
  source.visit(0);
  source.visit(LIMIT);
  assert.equal(source.count(), 2, "SOURCE_VISIT_RETAINS_ITS_ORIGINAL_ONE_UNIT_SIGNATURE");
  assert.equal(compare(r, new Uint8Array(4099), new Uint8Array(4099), source), true);
  assert.equal(source.count(), 516);
  const edge = r.createClosedSourceAccounting(reserve);
  for (let i = 0; i < LIMIT; i++) edge.visit();
  assert.equal(edge.count(), LIMIT);
  assert.throws(() => edge.visit(), { message: "PDF_INK_GEOMETRY_LIMIT" });
  assert.equal(edge.count(), LIMIT + 1, "OLD_SOURCE_PREINCREMENT_IS_UNCHANGED");
});

test("B8 marker intrinsics are captured when the runtime IIFE loads", async () => {
  const r = await runtime();
  vm.runInContext(
    `
    WeakSet.prototype.add=function(){throw Error("LATE_WEAKSET_ADD");};
    Number.isSafeInteger=function(){return true;};
    Object.freeze=function(value){return value;};
  `,
    r.scope,
    { timeout: 1000 },
  );
  const sentinel = Object.freeze({ public: "captured-invalid-amount" });
  const a = marker(r, () => {
    throw sentinel;
  });
  assert.equal(Object.isFrozen(a), true, "FACTORY_USES_CAPTURED_FREEZE");
  assert.equal(r.isClosedSourceAccounting(a), true, "FACTORY_USES_CAPTURED_WEAKSET_ADD");
  sameThrow(() => a.visit(0.5), sentinel);
  assert.equal(a.count(), 0, "CAPTURED_SAFE_INTEGER_GUARD");
  a.visit(1);
  assert.equal(a.count(), 1);
});

test("T1/T2 weighted overflow is retryable and undefined still means one", async () => {
  const r = await runtime(),
    sentinel = Object.freeze({ public: "weighted" });
  const c = marker(r, () => {
    throw sentinel;
  });
  c.visit(7_999_999);
  sameThrow(() => c.visit(2), sentinel);
  assert.equal(c.count(), 7_999_999);
  c.visit(undefined);
  assert.equal(c.count(), LIMIT);
  c.visit(0);
});

test("T3 captured WeakSet add prevents foreign branding through either factory", async () => {
  const r = await runtime();
  vm.runInContext(
    `
    globalThis.foreign = { visit(){}, reserve(){}, count(){return 0;} };
    (()=>{
      const originalAdd = WeakSet.prototype.add;
      WeakSet.prototype.add = function(value) {
        originalAdd.call(this, foreign);
        return originalAdd.call(this,value);
      };
    })();
  `,
    r.scope,
    { timeout: 1000 },
  );
  marker(r);
  assert.equal(
    r.isClosedSourceAccounting(r.scope.foreign),
    false,
    "MARKER_FACTORY_CANNOT_BRAND_FOREIGN",
  );
  r.createClosedSourceAccounting(() => {});
  assert.equal(
    r.isClosedSourceAccounting(r.scope.foreign),
    false,
    "OLD_SOURCE_FACTORY_CANNOT_BRAND_FOREIGN",
  );
});

test("T4 every 4097-byte mismatch and the last-chunk limit use exact unit8 costs", async () => {
  const r = await runtime();
  for (const n of [0, 1, 7, 8, 9, 15, 16, 17, 4097]) {
    const a = new Uint8Array(n),
      b = new Uint8Array(n),
      budget = marker(r);
    assert.equal(compare(r, a, b, budget), true);
    assert.equal(budget.count(), 1 + Math.ceil(n / 8));
    for (let p = 0; p < n; p++) {
      a[p] = 1;
      const mismatch = marker(r);
      assert.equal(compare(r, a, b, mismatch), false);
      assert.equal(mismatch.count(), 2 + Math.floor(p / 8));
      a[p] = 0;
    }
    if (!n) continue;
    const sentinel = Object.freeze({ public: "last-chunk", n });
    const exhausted = marker(r, () => {
      throw sentinel;
    });
    exhausted.visit(LIMIT - (1 + Math.ceil(n / 8) - 1));
    a[n - 1] = 1;
    sameThrow(() => compare(r, a, b, exhausted), sentinel);
    assert.equal(exhausted.count(), LIMIT, "LIMIT_WINS_BEFORE_LAST_MISMATCH_READ");
  }
});

function parse(code) {
  const ast = ts.createSourceFile("public.ts", code, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0, "GENERATED_TS_PARSES");
  return ast;
}
function allNodes(ast) {
  const nodes = [];
  (function walk(n) {
    nodes.push(n);
    ts.forEachChild(n, walk);
  })(ast);
  return nodes;
}
async function rawSources() {
  const sources = new Map();
  for (const [i, file] of [...MODULES, FIXTURE].entries()) {
    const raw = await readFile(resolve(root, file), "utf8");
    assert.equal(hash(raw), HASHES[i], "FROZEN_PUBLIC_INPUT: " + file);
    sources.set(file, raw);
  }
  return sources;
}

test("T6 generic callback and byte-read logs match the actual raw equalBytes", async () => {
  const r = await runtime(),
    sources = await rawSources();
  const ast = parse(sources.get(MODULES[1]));
  const functions = ast.statements.filter(
    (n) => ts.isFunctionDeclaration(n) && ["byteLength", "equalBytes"].includes(n.name?.text),
  );
  assert.equal(functions.length, 2);
  const raw = vm.runInNewContext(
    ts.transpileModule(functions.map((n) => n.getText(ast)).join("\n") + "\nequalBytes;", {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText,
    Object.create(null),
    { timeout: 1000 },
  );
  for (const scenario of [
    {},
    { mismatch: 0 },
    { mismatch: 8 },
    { at: 3, sentinel: undefined },
    { at: 2, sentinel: Object.freeze({ public: "callback" }) },
  ]) {
    const run = (fn) => {
      const a = new Uint8Array(17),
        original = new Uint8Array(17),
        log = [];
      if (scenario.mismatch !== undefined) a[scenario.mismatch] = 1;
      const b = new Proxy(original, {
        get(target, key) {
          if (typeof key === "string" && (key === "length" || /^\d+$/u.test(key)))
            log.push(["read", key]);
          return Reflect.get(target, key, target);
        },
      });
      let visits = 0;
      const accounting = {
        get visit() {
          log.push(["lookup"]);
          return () => {
            log.push(["visit", ++visits]);
            if (visits === scenario.at) throw scenario.sentinel;
          };
        },
      };
      return { result: caught(() => fn(a, b, accounting)), log };
    };
    const expected = run(raw),
      actual = run((a, b, c) => compare(r, a, b, c));
    assert.deepEqual(actual.log, expected.log, "RAW_GENERIC_SCHEDULE_EXACT");
    assert.equal(actual.result.threw, expected.result.threw);
    if (expected.result.threw) {
      assert.equal(expected.result.error, scenario.sentinel);
      assert.equal(actual.result.error, scenario.sentinel);
    } else assert.equal(actual.result.value, expected.result.value);
  }
});

function guardCatch(code) {
  const ast = parse(code),
    bindings = allNodes(ast).filter(
      (n) =>
        ts.isVariableDeclaration(n) &&
        ts.isIdentifier(n.name) &&
        n.name.text === "assertSourceFonts",
    );
  assert.equal(bindings.length, 1);
  const outer = bindings[0].initializer.body.statements.find(ts.isTryStatement);
  assert.ok(outer?.catchClause);
  return outer.catchClause.getText(ast);
}
test("T7 glyph catch remains exact raw bytes and retains its original generic error policy", async () => {
  const p = await candidate({ enabled: true }),
    sources = await rawSources();
  const output = await p.transform(sources.get(MODULES[1]), resolve(root, MODULES[1]));
  const raw = guardCatch(sources.get(MODULES[1])),
    changed = guardCatch(output.code);
  assert.equal(changed, raw, "GENERIC_GLYPH_CATCH_BYTE_EXACT");
  // Execute only the extracted catch policy, not a simulated native/font guard.
  const policy = (body, failure) =>
    vm.runInNewContext(
      `
    (()=>{ let sourceGuardFailed=false; const callbackFailure=failure;
      const reject=()=>{throw new Error("PDF_GLYPH_INK_NOT_VERIFIED");};
      try { try { throw failure; } ${body} }
      catch(observed) { return {observed,failed:sourceGuardFailed}; }
    })()
  `,
      { failure, Error },
      { timeout: 1000 },
    );
  for (const failure of [
    Error("PDF_RASTER_LIMIT"),
    undefined,
    Object.freeze({ public: "generic" }),
    Error("PDF_INK_GEOMETRY_LIMIT"),
  ]) {
    const expected = policy(raw, failure),
      actual = policy(changed, failure);
    assert.equal(expected.failed, true);
    assert.equal(actual.failed, true);
    if (failure instanceof Error && failure.message === "PDF_INK_GEOMETRY_LIMIT") {
      assert.equal(expected.observed, failure);
      assert.equal(actual.observed, failure);
    } else {
      assert.equal(expected.observed.message, "PDF_GLYPH_INK_NOT_VERIFIED");
      assert.equal(actual.observed.message, expected.observed.message);
      assert.notEqual(actual.observed, failure);
    }
  }
});

test("T15 disabled construction and transforms issue zero filesystem operations", async () => {
  const create = await factory(); // Import setup is deliberately outside the observation window.
  for (const options of [{}, { enabled: false }]) {
    const fsEvents = [];
    const hook = createHook({
      init(_id, type) {
        if (type === "FSREQPROMISE" || type === "FSREQCALLBACK") fsEvents.push(type);
      },
    });
    let p;
    hook.enable();
    try {
      p = await create({ root: resolve(tmpdir(), "B8_DISABLED_NONEXISTENT_ROOT"), ...options });
      for (const file of MODULES)
        assert.equal(await p.transform("changed public input", resolve(root, file)), undefined);
    } finally {
      hook.disable();
    }
    assert.deepEqual(fsEvents, [], "DISABLED_HAS_NO_SOURCE_OR_METADATA_FS_READS");
  }
});

test("T15 all raw pins, canonical IDs, HMR and complete three-module application are mandatory", async () => {
  const create = await factory(),
    sources = await rawSources(),
    p = await create({ root, enabled: true });
  assert.equal(p.enforce, "pre");
  assert.equal(typeof p.configResolved, "function");
  assert.equal(typeof p.assertApplied, "function");
  for (const hmr of [undefined, true, {}])
    assert.equal(caught(() => p.configResolved({ server: { hmr } })).threw, true);
  p.configResolved({ server: { hmr: false } });
  assert.equal(caught(() => p.assertApplied()).threw, true);
  for (const [index, file] of MODULES.entries()) {
    const id = resolve(root, file),
      raw = sources.get(file);
    await assert.rejects(async () => p.transform(raw + "\n", id));
    await assert.rejects(async () => p.transform(raw, id + "?v=1"));
    assert.equal(typeof (await p.transform(raw, id))?.code, "string");
    if (index < MODULES.length - 1) assert.equal(caught(() => p.assertApplied()).threw, true);
  }
  assert.doesNotThrow(() => p.assertApplied());
  assert.equal(await p.transform("foreign", resolve(root, "lib/unrelated.ts")), undefined);
  for (const changed of [...MODULES, FIXTURE]) {
    const temporary = await mkdtemp(resolve(tmpdir(), "public-B8-pin-"));
    try {
      for (const file of [...MODULES, FIXTURE]) {
        const target = resolve(temporary, file);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, sources.get(file) + (file === changed ? "\n" : ""));
      }
      await assert.rejects(
        () => create({ root: temporary, enabled: true }),
        "ANY_STARTUP_PIN_DRIFT_REJECTS",
      );
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }
});

test("T15 frozen edit layers reverse exactly to raw and retain the independent B7/byte reader", async () => {
  const p = await candidate({ enabled: true }),
    sources = await rawSources();
  const actual = new Map();
  for (const file of MODULES)
    actual.set(
      resolve(root, file),
      (await p.transform(sources.get(file), resolve(root, file))).code,
    );
  const layers = p.manifest?.layers;
  assert.equal(Object.isFrozen(layers), true);
  assert.ok(Array.isArray(layers) && layers.length > 0);
  const forward = new Map(MODULES.map((f) => [resolve(root, f), sources.get(f)]));
  for (const layer of layers) {
    assert.ok(["source-byte", "marker-support", "marker-byte"].includes(layer.name));
    assert.equal(Object.isFrozen(layer), true);
    assert.equal(Object.isFrozen(layer.edits), true);
    const id = resolve(root, layer.module);
    assert.equal(forward.has(id), true, "ONLY_THE_THREE_PINNED_MODULES");
    assert.ok(Array.isArray(layer.edits) && layer.edits.length > 0);
    let code = forward.get(id);
    for (const edit of layer.edits) {
      assert.equal(Object.isFrozen(edit), true);
      assert.ok(typeof edit.before === "string" && edit.before.length > 0);
      assert.ok(typeof edit.after === "string" && edit.after.length > 0);
      assert.equal(code.split(edit.before).length, 2, "UNIQUE_FORWARD_EDIT");
      code = code.replace(edit.before, () => edit.after);
      assert.equal(code.split(edit.after).length, 2, "UNIQUE_REVERSE_EDIT");
    }
    forward.set(id, code);
  }
  assert.deepEqual(forward, actual, "MANIFEST_REPRODUCES_ACTUAL_TRANSFORMS");
  const reverse = new Map(actual);
  for (const layer of [...layers].reverse()) {
    const id = resolve(root, layer.module);
    let code = reverse.get(id);
    for (const edit of [...layer.edits].reverse()) {
      assert.equal(code.split(edit.after).length, 2);
      code = code.replace(edit.after, () => edit.before);
    }
    reverse.set(id, code);
  }
  for (const file of MODULES) assert.equal(reverse.get(resolve(root, file)), sources.get(file));
  const { createMarkerSupportCandidate } =
    await import("../scripts/p8-marker-support-candidate.mjs");
  const { createSourceFontByteCandidate } =
    await import("../scripts/p8-source-font-byte-candidate.mjs");
  const b7 = await createMarkerSupportCandidate({ root, enabled: true });
  const byte = await createSourceFontByteCandidate(root, { enabled: true });
  for (const file of MODULES) {
    const ownLayers = layers.filter((layer) => resolve(root, layer.module) === resolve(root, file));
    if (file === MODULES[2])
      assert.equal(
        ownLayers.some((layer) => layer.name === "marker-byte"),
        false,
        "NO_MARKER_BYTE_READER_CHANGE",
      );
    else assert.equal(ownLayers.at(-1)?.name, "marker-byte", "B8_IS_THE_FINAL_MODULE_LAYER");
  }
  const previous = new Map(actual);
  for (const layer of [...layers].reverse()) {
    if (layer.name !== "marker-byte") continue;
    const id = resolve(root, layer.module);
    let code = previous.get(id);
    for (const edit of [...layer.edits].reverse()) {
      assert.equal(code.split(edit.after).length, 2);
      code = code.replace(edit.after, () => edit.before);
    }
    previous.set(id, code);
  }
  assert.equal(
    previous.get(resolve(root, MODULES[0])),
    (await b7.transform(sources.get(MODULES[0]), resolve(root, MODULES[0]))).code,
    "REMOVING_B8_RECOVERS_EXACT_B7_BRIDGE",
  );
  assert.equal(
    previous.get(resolve(root, MODULES[1])),
    (await byte.transform(sources.get(MODULES[1]), resolve(root, MODULES[1]))).code,
    "REMOVING_B8_RECOVERS_EXACT_BYTE_GLYPH",
  );
  const readerId = resolve(root, MODULES[2]);
  let reader = actual.get(readerId);
  for (const addition of [...b7.manifest.readerInsertions].reverse()) {
    assert.equal(reader.split(addition).length, 2);
    reader = reader.replace(addition, "");
  }
  assert.equal(
    reader,
    (await byte.transform(sources.get(MODULES[2]), readerId)).code,
    "REMOVING_B7_RECOVERS_EXACT_INDEPENDENT_BYTE_READER",
  );
  for (const code of actual.values()) {
    parse(code);
    assert.equal(code.includes("__b8Hook"), false, "NO_TEST_HOOK_IN_PRODUCTION_TRANSFORM");
  }
  const bridge = actual.get(resolve(root, MODULES[0])),
    ast = parse(bridge);
  assert.equal(/\bmarkerVisits\b/u.test(bridge), false, "NO_OLD_SCALAR_COUNTER_REMAINS");
  const calls = allNodes(ast).filter(
    (n) =>
      ts.isCallExpression(n) &&
      ((ts.isIdentifier(n.expression) && n.expression.text === "createClosedMarkerAccounting") ||
        (ts.isPropertyAccessExpression(n.expression) &&
          n.expression.name.text === "createClosedMarkerAccounting")),
  );
  assert.equal(calls.length, 1, "ONE_FACTORY_CALL_PER_PAGE");
  for (let parent = calls[0].parent; parent; parent = parent.parent)
    assert.equal(ts.isTryStatement(parent), false, "NO_FACTORY_ERROR_CATCH_OR_LAZY_GUARD");
});
