// Independent public synthetic prototype tests only. No product integration,
// operating limit change, actual source-font guard, abort/reentrancy proof, or
// claim of production safety or elapsed-time improvement.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const LIMIT = 8_000_000;
const unsupported = (error) => error?.message === "SOURCE_FONT_BYTE_PROPOSAL_UNSUPPORTED";
async function api() {
  let proposal;
  try {
    proposal = await import("../tests/fixtures/record-extract/source-font-byte-proposal.mjs");
  } catch (error) {
    if (
      error.code === "ERR_MODULE_NOT_FOUND" &&
      error.message.includes("source-font-byte-proposal")
    )
      assert.fail("API_ABSENT: disconnected comparison prototype; not behavioral RED");
    throw error;
  }
  for (const name of [
    "createClosedSourceAccounting",
    "isClosedSourceAccounting",
    "equalSourceFontBytes",
  ])
    assert.equal(typeof proposal[name], "function", "API_ABSENT: " + name);
  return proposal;
}
function counter(proposal, mode) {
  if (mode === "closed") return proposal.createClosedSourceAccounting(() => {});
  let visits = 0;
  return {
    visit() {
      visits++;
    },
    count() {
      return visits;
    },
  };
}
function views(offset, length) {
  const source = new Uint8Array(new ArrayBuffer(length + 16), offset, length);
  const owned = new Uint8Array(new ArrayBuffer(length + 16), 7 - offset, length);
  for (let index = 0; index < length; index++) source[index] = (index * 37 + length * 11) % 251;
  owned.set(source);
  return { source, owned };
}
function thrownIdentity(action, sentinel) {
  let caught;
  let threw = false;
  try {
    action();
  } catch (error) {
    caught = error;
    threw = true;
  }
  assert.equal(threw, true, "CALLBACK_THROW_WAS_NOT_PROPAGATED");
  assert.strictEqual(caught, sentinel, "CALLBACK_SENTINEL_IDENTITY_CHANGED");
}

test("all offsets 0..7 and lengths 0..39 preserve matches and every flipped byte", async () => {
  const proposal = await api();
  for (const mode of ["closed", "generic"])
    for (let offset = 0; offset < 8; offset++)
      for (let length = 0; length < 40; length++) {
        const { source, owned } = views(offset, length);
        const accounting = counter(proposal, mode);
        assert.equal(proposal.equalSourceFontBytes(source, owned, accounting), true);
        assert.equal(accounting.count(), 1 + (mode === "closed" ? Math.ceil(length / 8) : length));
        for (let index = 0; index < length; index++) {
          source[index] ^= 1;
          const changed = counter(proposal, mode);
          assert.equal(
            proposal.equalSourceFontBytes(source, owned, changed),
            false,
            JSON.stringify({ mode, offset, length, index }),
          );
          assert.equal(
            changed.count(),
            1 + (mode === "closed" ? Math.floor(index / 8) + 1 : index + 1),
          );
          source[index] ^= 1;
        }
      }
});

test("4099 bytes cost 514 closed visits and 4100 generic visits without skipping bytes", async () => {
  const proposal = await api();
  const source = new Uint8Array(4099),
    owned = new Uint8Array(source);
  for (const [mode, expected] of [
    ["closed", 514],
    ["generic", 4100],
  ]) {
    const accounting = counter(proposal, mode);
    assert.equal(proposal.equalSourceFontBytes(source, owned, accounting), true);
    assert.equal(accounting.count(), expected);
  }
});

test("length mismatch charges exactly one visit in both paths", async () => {
  const proposal = await api();
  for (const mode of ["closed", "generic"]) {
    const accounting = counter(proposal, mode);
    assert.equal(
      proposal.equalSourceFontBytes(new Uint8Array(3), new Uint8Array(4), accounting),
      false,
    );
    assert.equal(accounting.count(), 1);
  }
});

test("closed identity is frozen and shares one counter across visits and comparisons", async () => {
  const proposal = await api();
  const reservations = [];
  const reserve = (bytes) => reservations.push(bytes);
  const accounting = proposal.createClosedSourceAccounting(reserve);
  assert.equal(Object.isFrozen(accounting), true);
  assert.equal(proposal.isClosedSourceAccounting(accounting), true);
  assert.equal(accounting.reserve, reserve);
  assert.equal(accounting.count(), 0);
  const before = reservations.length;
  assert.equal(
    proposal.equalSourceFontBytes(new Uint8Array(9), new Uint8Array(9), accounting),
    true,
  );
  accounting.visit();
  assert.equal(
    proposal.equalSourceFontBytes(new Uint8Array(1), new Uint8Array(1), accounting),
    true,
  );
  assert.equal(accounting.count(), 6);
  assert.equal(reservations.length, before, "VISIT_MUST_NOT_INVOKE_THE_RESERVE_CALLBACK");
  accounting.reserve(7);
  assert.equal(reservations.at(-1), 7);
  assert.equal(accounting.count(), 6);
});

test("closed comparison succeeds exactly at fixed 8M then the next visit exceeds it", async () => {
  const proposal = await api();
  const accounting = proposal.createClosedSourceAccounting(() => {});
  const need = 4; // length 17: one length visit and three complete byte groups.
  for (let index = 0; index < LIMIT - need; index++) accounting.visit();
  assert.equal(
    proposal.equalSourceFontBytes(new Uint8Array(17), new Uint8Array(17), accounting),
    true,
  );
  assert.equal(accounting.count(), LIMIT);
  assert.throws(() => accounting.visit(), { message: "PDF_INK_GEOMETRY_LIMIT" });
  assert.equal(accounting.count(), LIMIT + 1);
});

test("one visit short of the required closed comparison preserves the limit error", async () => {
  const proposal = await api();
  const accounting = proposal.createClosedSourceAccounting(() => {});
  for (let index = 0; index < LIMIT - 3; index++) accounting.visit();
  assert.throws(
    () => proposal.equalSourceFontBytes(new Uint8Array(17), new Uint8Array(17), accounting),
    { message: "PDF_INK_GEOMETRY_LIMIT" },
  );
  assert.equal(accounting.count(), LIMIT + 1);
});

test("copies, proxies, inherited methods and unit claims never acquire closed identity", async () => {
  const proposal = await api();
  const wrappers = [
    (closed) => ({ ...closed }),
    (closed) => new Proxy(closed, {}),
    (closed) => Object.create(closed),
    (closed) => ({ visit: closed.visit, reserve: closed.reserve, count: closed.count, unit: 8 }),
  ];
  for (const wrap of wrappers) {
    const closed = proposal.createClosedSourceAccounting(() => {}),
      forged = wrap(closed);
    assert.equal(proposal.isClosedSourceAccounting(forged), false);
    assert.equal(
      proposal.equalSourceFontBytes(new Uint8Array(17), new Uint8Array(17), forged),
      true,
    );
    assert.equal(closed.count(), 18, "UNBRANDED_ACCOUNTING_MUST_VISIT_EVERY_BYTE");
  }
  let getters = 0;
  const fake = {
    get unit() {
      getters++;
      throw Error("FAKE_UNIT_READ");
    },
    visit() {},
  };
  assert.equal(proposal.isClosedSourceAccounting(fake), false);
  assert.equal(proposal.equalSourceFontBytes(new Uint8Array(1), new Uint8Array(1), fake), true);
  assert.equal(getters, 0);
  for (const value of [null, undefined, true, 8, "closed", () => {}])
    assert.equal(proposal.isClosedSourceAccounting(value), false);
});

test("generic callback runs before every ascending byte comparison", async () => {
  const proposal = await api();
  const source = new Uint8Array(19),
    owned = Uint8Array.from({ length: 19 }, (_, index) => index + 1);
  const order = [];
  let visits = 0;
  const accounting = {
    visit() {
      visits++;
      if (visits > 1) {
        const index = visits - 2;
        order.push(index);
        source[index] = owned[index];
      }
    },
  };
  assert.equal(proposal.equalSourceFontBytes(source, owned, accounting), true);
  assert.deepEqual(
    order,
    Array.from({ length: 19 }, (_, index) => index),
  );
  assert.equal(visits, 20);
});

test("generic visit is looked up again after a callback replaces it", async () => {
  const proposal = await api();
  const source = new Uint8Array(9),
    owned = new Uint8Array(9).fill(7);
  let byte = 0,
    first = 0;
  const accounting = {
    visit() {
      first++;
      accounting.visit = () => {
        source[byte] = owned[byte];
        byte++;
      };
    },
  };
  assert.equal(proposal.equalSourceFontBytes(source, owned, accounting), true);
  assert.equal(first, 1);
  assert.equal(byte, 9);
});

test("generic first mismatch returns before a later callback error can fire", async () => {
  const proposal = await api();
  const sentinel = Object.freeze({ synthetic: "late-error" });
  let visits = 0;
  const accounting = {
    visit() {
      if (++visits === 3) throw sentinel;
    },
  };
  assert.equal(
    proposal.equalSourceFontBytes(Uint8Array.of(1, 0), Uint8Array.of(0, 0), accounting),
    false,
  );
  assert.equal(visits, 2);
});

test("generic callback throw precedes that byte mismatch and preserves even undefined", async () => {
  const proposal = await api();
  for (const sentinel of [
    undefined,
    null,
    Object.freeze({ synthetic: "identity" }),
    Error("SYNTHETIC"),
  ]) {
    let visits = 0;
    const accounting = {
      visit() {
        if (++visits === 3) throw sentinel;
      },
    };
    thrownIdentity(
      () => proposal.equalSourceFontBytes(Uint8Array.of(0, 1), Uint8Array.of(0, 0), accounting),
      sentinel,
    );
    assert.equal(visits, 3);
  }
});

test("omitted accounting retains ordinary legacy comparison outcomes", async () => {
  const proposal = await api();
  assert.equal(proposal.equalSourceFontBytes(new Uint8Array(0), new Uint8Array(0)), true);
  assert.equal(proposal.equalSourceFontBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 2)), true);
  assert.equal(proposal.equalSourceFontBytes(Uint8Array.of(1, 2), Uint8Array.of(1, 3)), false);
  assert.equal(proposal.equalSourceFontBytes(new Uint8Array(1), new Uint8Array(2)), false);
});

test("fast path rejects shared buffers instead of silently using the generic path", async (t) => {
  const proposal = await api();
  if (typeof SharedArrayBuffer !== "function") return t.skip("SharedArrayBuffer unavailable");
  for (const sharedSide of ["source", "owned"]) {
    const shared = new Uint8Array(new SharedArrayBuffer(8)),
      ordinary = new Uint8Array(8);
    const accounting = proposal.createClosedSourceAccounting(() => {});
    assert.throws(
      () =>
        proposal.equalSourceFontBytes(
          sharedSide === "source" ? shared : ordinary,
          sharedSide === "owned" ? shared : ordinary,
          accounting,
        ),
      unsupported,
    );
  }
});

test("fast path rejects resizable buffers on either side", async (t) => {
  const proposal = await api();
  if (typeof ArrayBuffer.prototype.resize !== "function")
    return t.skip("Resizable ArrayBuffer unavailable");
  for (const resizableSide of ["source", "owned"]) {
    const resizable = new Uint8Array(new ArrayBuffer(8, { maxByteLength: 16 }));
    const ordinary = new Uint8Array(8),
      accounting = proposal.createClosedSourceAccounting(() => {});
    assert.throws(
      () =>
        proposal.equalSourceFontBytes(
          resizableSide === "source" ? resizable : ordinary,
          resizableSide === "owned" ? resizable : ordinary,
          accounting,
        ),
      unsupported,
    );
  }
});

test("fast path rejects detached buffers even when both apparent lengths are zero", async () => {
  const proposal = await api();
  for (const detachedSide of ["source", "owned"]) {
    const buffer = new ArrayBuffer(8),
      detached = new Uint8Array(buffer);
    structuredClone(buffer, { transfer: [buffer] });
    const ordinary = new Uint8Array(0),
      accounting = proposal.createClosedSourceAccounting(() => {});
    assert.throws(
      () =>
        proposal.equalSourceFontBytes(
          detachedSide === "source" ? detached : ordinary,
          detachedSide === "owned" ? detached : ordinary,
          accounting,
        ),
      unsupported,
    );
  }
});

test("source own buffer, byteOffset and byteLength values cannot override intrinsic ranges", async () => {
  const proposal = await api();
  const { source, owned } = views(5, 17);
  Object.defineProperties(source, {
    buffer: { value: new ArrayBuffer(0) },
    byteOffset: { value: 999999 },
    byteLength: { value: 0 },
  });
  const accounting = proposal.createClosedSourceAccounting(() => {});
  assert.equal(proposal.equalSourceFontBytes(source, owned, accounting), true);
  assert.equal(accounting.count(), 4);
  assert.equal(Object.hasOwn(owned, "buffer"), false);
  assert.equal(Object.hasOwn(owned, "byteOffset"), false);
  assert.equal(Object.hasOwn(owned, "byteLength"), false);
});

test("source range shadow getters are not invoked in either accounting path", async () => {
  const proposal = await api();
  for (const mode of ["closed", "generic"]) {
    const { source, owned } = views(3, 9);
    let getters = 0;
    for (const key of ["buffer", "byteOffset", "byteLength"])
      Object.defineProperty(source, key, {
        get() {
          getters++;
          throw Error("SHADOW_RANGE_READ");
        },
      });
    const accounting = counter(proposal, mode);
    assert.equal(proposal.equalSourceFontBytes(source, owned, accounting), true);
    assert.equal(accounting.count(), mode === "closed" ? 3 : 10);
    assert.equal(getters, 0);
  }
});

test("closed path rejects a non-byte typed array disguised with Uint8Array.prototype", async () => {
  const proposal = await api();
  const source = new Float64Array([0]);
  const owned = new Float64Array([-0]);
  assert.notDeepEqual(new Uint8Array(source.buffer), new Uint8Array(owned.buffer));
  Object.setPrototypeOf(source, Uint8Array.prototype);
  Object.setPrototypeOf(owned, Uint8Array.prototype);
  assert.equal(source instanceof Uint8Array, true);
  assert.equal(owned instanceof Uint8Array, true);
  assert.throws(
    () =>
      proposal.equalSourceFontBytes(
        source,
        owned,
        proposal.createClosedSourceAccounting(() => {}),
      ),
    unsupported,
  );
});

test("closed intrinsic element type cannot be forged by an own toStringTag", async () => {
  const proposal = await api();
  const source = new Uint16Array([0x0100]);
  Object.setPrototypeOf(source, Uint8Array.prototype);
  Object.defineProperty(source, Symbol.toStringTag, { value: "Uint8Array" });
  assert.equal(Object.prototype.toString.call(source), "[object Uint8Array]");
  assert.throws(
    () =>
      proposal.equalSourceFontBytes(
        source,
        new Uint8Array(2),
        proposal.createClosedSourceAccounting(() => {}),
      ),
    unsupported,
  );
});

test("closed owned range and length shadows are ignored while generic reads owned length", async () => {
  const proposal = await api();
  const source = new Uint8Array(9),
    owned = new Uint8Array(9);
  const sentinel = Object.freeze({ synthetic: "owned-length" });
  let getters = 0;
  for (const key of ["length", "buffer", "byteOffset", "byteLength"])
    Object.defineProperty(owned, key, {
      get() {
        getters++;
        throw sentinel;
      },
    });
  const closed = proposal.createClosedSourceAccounting(() => {});
  assert.equal(proposal.equalSourceFontBytes(source, owned, closed), true);
  assert.equal(closed.count(), 3);
  assert.equal(getters, 0);
  thrownIdentity(() => proposal.equalSourceFontBytes(source, owned, { visit() {} }), sentinel);
  assert.equal(getters, 1);
});

test("generic traces match the actual product functions for mutations, dynamic length and thrown values", async () => {
  const proposal = await api();
  const name = new URL("../lib/trace/record-extract/glyph-ink-observer.ts", import.meta.url);
  const sourceText = readFileSync(name, "utf8");
  const ast = ts.createSourceFile(
    name.pathname,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const fragments = ast.statements
    .filter(
      (node) =>
        ts.isFunctionDeclaration(node) && ["byteLength", "equalBytes"].includes(node.name?.text),
    )
    .map((node) => node.getText(ast));
  assert.equal(fragments.length, 2, "FROZEN_COMPARISON_FUNCTIONS_CHANGED");
  assert.equal(
    createHash("sha256").update(fragments.join("\n")).digest("hex"),
    "ea6b0b1da6daae3c350f6293cd5c5afd9c1b4b13a78730639259bd7e2e7e4a11",
    "FROZEN_COMPARISON_BYTES_CHANGED",
  );
  const scope = { Object, Uint8Array };
  runInNewContext(
    ts.transpileModule(fragments.join("\n") + "\nglobalThis.compare = equalBytes;", {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText,
    scope,
  );
  const run = (compare, scenario, n) => {
    const a = new Uint8Array(n),
      b = new Uint8Array(n),
      trace = [];
    const sentinel =
      scenario === "throwUndefined" ? undefined : Object.freeze({ synthetic: "trace" });
    let calls = 0;
    const accounting = {
      visit() {
        trace.push(["visit", ++calls]);
        if (scenario === "replace" && calls === 1)
          accounting.visit = () => {
            trace.push(["replacement", ++calls]);
          };
        if (scenario === "mutate" && calls === 3 && n > 1) a[1] = 1;
        if (scenario.startsWith("throw") && calls === 3) throw sentinel;
      },
    };
    if (scenario === "length" || scenario === "shorten")
      Object.defineProperty(b, "length", {
        get() {
          trace.push(["length", calls]);
          return scenario === "shorten" && calls > 3 ? Math.min(n, 2) : n;
        },
      });
    try {
      return { trace, result: compare(a, b, accounting), threw: false };
    } catch (error) {
      return { trace, threw: true, sentinel: error === sentinel, kind: typeof error };
    }
  };
  for (const n of [0, 1, 9, 17])
    for (const scenario of [
      "steady",
      "replace",
      "mutate",
      "throwUndefined",
      "throwObject",
      "length",
      "shorten",
    ])
      assert.deepEqual(
        run(proposal.equalSourceFontBytes, scenario, n),
        run(scope.compare, scenario, n),
        JSON.stringify({ scenario, n }),
      );
});

test("closed unsupported inputs consume exactly the initial visit", async () => {
  const proposal = await api();
  const detachedBuffer = new ArrayBuffer(8);
  const detached = new Uint8Array(detachedBuffer);
  structuredClone(detachedBuffer, { transfer: [detachedBuffer] });
  const invalid = [
    detached,
    new Proxy(new Uint8Array(8), {}),
    new Uint8ClampedArray(8),
    new Uint8Array(new SharedArrayBuffer(8)),
    new Uint8Array(new ArrayBuffer(8, { maxByteLength: 16 })),
  ];
  for (const bytes of invalid) {
    const accounting = proposal.createClosedSourceAccounting(() => {});
    assert.throws(
      () => proposal.equalSourceFontBytes(bytes, new Uint8Array(8), accounting),
      unsupported,
    );
    assert.equal(accounting.count(), 1);
  }
});

test("closed path accepts actual Uint8Array bytes from a different realm", async () => {
  const proposal = await api();
  const source = runInNewContext("new Uint8Array([1, 2, 3])");
  assert.equal(source instanceof Uint8Array, false);
  const accounting = proposal.createClosedSourceAccounting(() => {});
  assert.equal(proposal.equalSourceFontBytes(source, Uint8Array.of(1, 2, 3), accounting), true);
  assert.equal(accounting.count(), 2);
});
