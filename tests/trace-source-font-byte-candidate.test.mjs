// Public synthetic Vite-transform candidate contracts, not a browser/native
// source-font lifetime proof, a production change, or an elapsed-time claim.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const GLYPH = "lib/trace/record-extract/glyph-ink-observer.ts";
const OBSERVED = "lib/trace/record-extract/observed-read.ts";
const FIXTURE = "tests/fixtures/record-extract/source-font-byte-proposal.mjs";
const FILES = [GLYPH, OBSERVED, FIXTURE];
const LIMIT = 8_000_000;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
let runtimeSerial = 0;
async function api() {
  let candidate;
  try {
    candidate = await import("../scripts/p8-source-font-byte-candidate.mjs");
  } catch (error) {
    if (
      error.code === "ERR_MODULE_NOT_FOUND" &&
      error.message.includes("source-font-byte-candidate")
    )
      assert.fail("API_ABSENT: candidate plugin missing; not behavioral RED");
    throw error;
  }
  assert.equal(typeof candidate.createSourceFontByteCandidate, "function");
  return candidate;
}
async function temporaryRoot(action) {
  const root = await mkdtemp(resolve(tmpdir(), "trace-source-byte-candidate-synthetic-"));
  try {
    for (const relative of FILES) {
      const target = resolve(root, relative);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, await readFile(resolve(ROOT, relative)));
    }
    return await action(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
async function transformed(plugin, relative, suffix = "") {
  const source = await readFile(resolve(ROOT, relative), "utf8");
  const result = await plugin.transform.call({}, source, resolve(ROOT, relative) + suffix);
  const code = typeof result === "string" ? result : result?.code;
  assert.equal(typeof code, "string", "ENABLED_TRANSFORM_REQUIRED");
  return { source, code };
}
async function runtime() {
  const candidate = await api();
  const plugin = await candidate.createSourceFontByteCandidate(ROOT);
  assert.equal(typeof plugin.runtimeSource, "string");
  const parsed = ts.createSourceFile(
    "candidate-runtime.mjs",
    plugin.runtimeSource,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  assert.equal(parsed.statements.some(ts.isImportDeclaration), false);
  const address =
    "data:text/javascript;base64," + Buffer.from(plugin.runtimeSource).toString("base64");
  const generated = await import(address + "#independent-" + runtimeSerial++);
  for (const name of [
    "createClosedSourceAccounting",
    "isClosedSourceAccounting",
    "equalSourceFontBytes",
    "readSourceByteCandidateMetrics",
  ])
    assert.equal(typeof generated[name], "function");
  return generated;
}
function wrap(closed) {
  let visits = 0;
  return {
    accounting: {
      visit() {
        visits++;
        closed.visit();
      },
      reserve(bytes) {
        closed.reserve(bytes);
      },
    },
    visits: () => visits,
  };
}
function functionBody(source, name) {
  const ast = ts.createSourceFile(
    "public.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const found = ast.statements.filter(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === name,
  );
  assert.equal(found.length, 1, "PUBLIC_FUNCTION_ANCHOR_CHANGED");
  return found[0].body.getText(ast).slice(1, -1).trim();
}

test("actual product baseline costs 4100 visits for 4099 bytes, a different work contract", async (t) => {
  const source = await readFile(resolve(ROOT, GLYPH), "utf8");
  const ast = ts.createSourceFile(GLYPH, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const functions = ast.statements.filter(
    (node) =>
      ts.isFunctionDeclaration(node) && ["byteLength", "equalBytes"].includes(node.name?.text),
  );
  assert.equal(functions.length, 2);
  const scope = { Object, Uint8Array };
  runInNewContext(
    ts.transpileModule(
      functions.map((node) => node.getText(ast)).join("\n") + "\nglobalThis.compare = equalBytes;",
      { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
    ).outputText,
    scope,
  );
  let visits = 0;
  assert.equal(
    scope.compare(new Uint8Array(4099), new Uint8Array(4099), {
      visit() {
        visits++;
      },
    }),
    true,
  );
  assert.equal(visits, 4100);
  assert.notEqual(visits, 514, "BASELINE_IS_NOT_THE_NEW_UNIT8_CONTRACT");
  t.diagnostic(
    "Legacy baseline=4100; candidate requirement=514. API absence is a separate premise failure.",
  );
});

test("plugin defaults on, is enforce-pre, isolates off instances and ignores unrelated IDs", async () => {
  const candidate = await api();
  const on = await candidate.createSourceFontByteCandidate(ROOT);
  const off = await candidate.createSourceFontByteCandidate(ROOT, { enabled: false });
  assert.equal(on.enforce, "pre");
  assert.equal(off.enforce, "pre");
  const source = await readFile(resolve(ROOT, GLYPH), "utf8");
  assert.equal(await off.transform.call({}, source, resolve(ROOT, GLYPH)), undefined);
  assert.equal(
    await on.transform.call({}, "public unrelated", resolve(ROOT, "lib/unrelated.ts")),
    undefined,
  );
  assert.notEqual((await transformed(on, GLYPH)).code, source);
  assert.equal(await off.transform.call({}, source, resolve(ROOT, GLYPH)), undefined);
  await assert.rejects(
    Promise.resolve().then(() =>
      on.transform.call({}, source, resolve(ROOT, GLYPH) + "?public-candidate-test"),
    ),
    { message: "SOURCE_BYTE_CANDIDATE_MODULE_ID" },
  );
});

test("startup rejects drift in either source and the protected fixture", async () => {
  const candidate = await api();
  for (const relative of FILES)
    await temporaryRoot(async (root) => {
      const target = resolve(root, relative);
      await writeFile(target, (await readFile(target, "utf8")) + "\n// synthetic hash drift\n");
      await assert.rejects(candidate.createSourceFontByteCandidate(root), {
        message: "SOURCE_BYTE_CANDIDATE_SOURCE_MISMATCH",
      });
    });
});

test("transform rejects changed source arguments by hash after valid startup", async () => {
  const candidate = await api();
  const plugin = await candidate.createSourceFontByteCandidate(ROOT);
  for (const [relative, anchor] of [
    [GLYPH, "function equalBytes("],
    [
      OBSERVED,
      "const sourceFontAccounting = Object.freeze({ visit: step, reserve: reserveSource });",
    ],
  ]) {
    const source = await readFile(resolve(ROOT, relative), "utf8");
    assert.equal(source.split(anchor).length, 2, "PUBLIC_ANCHOR_PREMISE");
    const altered = source.replace(anchor, "/* synthetic missing anchor */");
    await assert.rejects(
      Promise.resolve().then(() => plugin.transform.call({}, altered, resolve(ROOT, relative))),
      (error) =>
        ["SOURCE_BYTE_CANDIDATE_SOURCE_MISMATCH", "SOURCE_BYTE_CANDIDATE_ANCHOR_MISMATCH"].includes(
          error.message,
        ),
    );
  }
});

test("generated glyph preserves original generic body and guard callback/latch boundaries", async () => {
  const candidate = await api();
  const plugin = await candidate.createSourceFontByteCandidate(ROOT);
  const { source, code } = await transformed(plugin, GLYPH);
  assert.ok(code.includes(functionBody(source, "equalBytes")), "GENERIC_EQUAL_BYTES_BODY_CHANGED");
  for (const anchor of [
    "requested.reserve(256);",
    "if (bytes === undefined) requested.visit();",
    "else requested.reserve(bytes);",
    "callbackFailure = error;",
    "if (sourceGuardFailed || !checkingSourceFonts || sourceSignal.aborted) reject();",
  ])
    assert.ok(code.includes(anchor), "GUARD_BOUNDARY_CHANGED: " + anchor);
  const guard = code.indexOf("const assertSourceFonts = (requested?: SourceFontAccounting) => {");
  assert.ok(guard >= 0);
  const latch = code.indexOf("checkingSourceFonts = true;", guard);
  const callback = code.indexOf("requested.reserve(256);", guard);
  assert.ok(latch > guard && callback > latch, "CALLBACK_MUST_FOLLOW_REENTRANCY_LATCH");
  assert.match(code.slice(guard), /closedComparison\s*=\s*isClosedSourceAccounting\(requested\)/u);
  assert.match(code, /export\s+(?:function|const|\{)[\s\S]*createClosedSourceAccounting/u);
  assert.match(code, /readSourceByteCandidateMetrics/u);
});

test("generated observer precharges 512 and keeps both source-font query boundaries", async () => {
  const candidate = await api();
  const plugin = await candidate.createSourceFontByteCandidate(ROOT);
  const { code } = await transformed(plugin, OBSERVED);
  const reserve = code.indexOf("reserveSource(512);");
  const factory = code.indexOf("createClosedSourceAccounting(reserveSource)", reserve);
  assert.ok(reserve >= 0 && factory > reserve, "METADATA_MUST_BE_CHARGED_BEFORE_CLOSED_FACTORY");
  assert.equal(
    (code.match(/output\.pixels\.assertCurrentSourceFonts\(sourceFontAccounting\)/gu) ?? []).length,
    2,
  );
  assert.ok(code.includes("const result = unsupportedSemanticAnchor(items);"));
  assert.ok(code.includes("64 * 2 ** 20 - sourceMetadataBytes"));
});

test("explicit true compares through an unbranded wrapper with exactly 514 shared visits", async () => {
  const generated = await runtime();
  const closed = generated.createClosedSourceAccounting(() => {}),
    wrapped = wrap(closed);
  assert.equal(generated.isClosedSourceAccounting(closed), true);
  assert.equal(generated.isClosedSourceAccounting(wrapped.accounting), false);
  assert.equal(
    generated.equalSourceFontBytes(
      new Uint8Array(4099),
      new Uint8Array(4099),
      wrapped.accounting,
      true,
    ),
    true,
  );
  assert.equal(closed.count(), 514);
  assert.equal(wrapped.visits(), 514, "FAST_PATH_MUST_USE_THE_GUARD_WRAPPER_VISIT");
  const metrics = generated.readSourceByteCandidateMetrics();
  assert.equal(metrics.closedComparisons, 1);
  assert.equal(metrics.genericComparisons, 0);
  assert.equal(metrics.closedByteVisits, 514);
  assert.equal(metrics.factories, 1);
  assert.equal(metrics.activeClosedGuards, 0);
});

test("default or false stays bytewise even with genuine closed accounting", async () => {
  const generated = await runtime();
  for (const flag of [undefined, false]) {
    const closed = generated.createClosedSourceAccounting(() => {});
    assert.equal(
      generated.equalSourceFontBytes(new Uint8Array(4099), new Uint8Array(4099), closed, flag),
      true,
    );
    assert.equal(closed.count(), 4100);
  }
  const metrics = generated.readSourceByteCandidateMetrics();
  assert.equal(metrics.genericComparisons, 2);
  assert.equal(metrics.closedComparisons, 0);
  assert.equal(metrics.closedByteVisits, 0);
});

test("copied, inherited, proxy and unit claims do not brand a requested object", async () => {
  const generated = await runtime();
  for (const make of [
    (closed) => ({ ...closed }),
    (closed) => Object.create(closed),
    (closed) => new Proxy(closed, {}),
    (closed) => ({ ...closed, unit: 8 }),
  ]) {
    const closed = generated.createClosedSourceAccounting(() => {}),
      forged = make(closed);
    assert.equal(generated.isClosedSourceAccounting(forged), false);
    assert.equal(
      generated.equalSourceFontBytes(
        new Uint8Array(9),
        new Uint8Array(9),
        forged,
        generated.isClosedSourceAccounting(forged),
      ),
      true,
    );
    assert.equal(closed.count(), 10);
  }
});

test("explicit true exact and one-short budgets use the same fixed 8M counter", async () => {
  const generated = await runtime();
  for (const short of [false, true]) {
    const closed = generated.createClosedSourceAccounting(() => {}),
      wrapped = wrap(closed);
    for (let index = 0; index < LIMIT - 4 + Number(short); index++) closed.visit();
    const compare = () =>
      generated.equalSourceFontBytes(
        new Uint8Array(17),
        new Uint8Array(17),
        wrapped.accounting,
        true,
      );
    if (short) {
      assert.throws(compare, { message: "PDF_INK_GEOMETRY_LIMIT" });
      assert.equal(closed.count(), LIMIT + 1);
    } else {
      assert.equal(compare(), true);
      assert.equal(closed.count(), LIMIT);
    }
    assert.equal(wrapped.visits(), 4);
  }
  assert.equal(
    generated.readSourceByteCandidateMetrics().closedByteVisits,
    8,
    "ATTEMPTED_VISITS_INCLUDE_THE_FAILING_LIMIT_VISIT",
  );
});

test("inline closed comparison rejects disguised types, shared, resizable and detached ranges", async () => {
  const generated = await runtime();
  const disguised = new Uint16Array(2);
  Object.setPrototypeOf(disguised, Uint8Array.prototype);
  const shared = new Uint8Array(new SharedArrayBuffer(4));
  const resizable = new Uint8Array(new ArrayBuffer(4, { maxByteLength: 8 }));
  const buffer = new ArrayBuffer(4),
    detached = new Uint8Array(buffer);
  structuredClone(buffer, { transfer: [buffer] });
  for (const source of [disguised, shared, resizable, detached]) {
    const closed = generated.createClosedSourceAccounting(() => {});
    assert.throws(
      () =>
        generated.equalSourceFontBytes(source, new Uint8Array(4), wrap(closed).accounting, true),
      { message: "SOURCE_FONT_BYTE_PROPOSAL_UNSUPPORTED" },
    );
  }
});

test("generic callbacks keep dynamic lookup, per-byte mutation and undefined throws", async () => {
  const generated = await runtime();
  const source = new Uint8Array(9),
    owned = new Uint8Array(9).fill(7);
  let next = 0,
    first = 0;
  const accounting = {
    visit() {
      first++;
      accounting.visit = () => {
        source[next] = owned[next];
        next++;
      };
    },
  };
  assert.equal(generated.equalSourceFontBytes(source, owned, accounting, false), true);
  assert.equal(first, 1);
  assert.equal(next, 9);
  let caught = false;
  try {
    generated.equalSourceFontBytes(
      new Uint8Array(1),
      new Uint8Array(1),
      {
        visit() {
          throw undefined;
        },
      },
      false,
    );
  } catch (error) {
    caught = true;
    assert.equal(error, undefined);
  }
  assert.equal(caught, true);
});

test("runtime imports and plugin transforms do not write production or protected fixture files", async () => {
  const candidate = await api();
  const before = await Promise.all(
    FILES.map(async (relative) => hash(await readFile(resolve(ROOT, relative)))),
  );
  const plugin = await candidate.createSourceFontByteCandidate(ROOT);
  await transformed(plugin, GLYPH);
  await transformed(plugin, OBSERVED);
  await runtime();
  const after = await Promise.all(
    FILES.map(async (relative) => hash(await readFile(resolve(ROOT, relative)))),
  );
  assert.deepEqual(after, before);
});

// Generated runtime must retain the independently reviewed byte oracle too.
test("generated closed runtime checks each byte including unaligned offsets and tails", async () => {
  const generated = await runtime();
  for (let offset = 0; offset < 8; offset++)
    for (let n = 0; n < 40; n++) {
      const a = new Uint8Array(new ArrayBuffer(n + 16), offset, n),
        b = new Uint8Array(n);
      for (let i = 0; i < n; i++) a[i] = b[i] = (i * 31 + n) % 251;
      const compare = () =>
        generated.equalSourceFontBytes(
          a,
          b,
          wrap(generated.createClosedSourceAccounting(() => {})).accounting,
          true,
        );
      assert.equal(compare(), true);
      for (let i = 0; i < n; i++) {
        a[i] ^= 1;
        assert.equal(compare(), false);
        a[i] ^= 1;
      }
    }
  assert.throws(
    () => generated.equalSourceFontBytes(new Uint8Array(), new Uint8Array(), undefined, true),
    { message: "SOURCE_FONT_BYTE_PROPOSAL_UNSUPPORTED" },
  );
});

test("local runner gate requires both transformed modules and disabled HMR", async () => {
  const candidate = await api();
  const plugin = await candidate.createSourceFontByteCandidate(ROOT);
  assert.throws(() => plugin.assertApplied(), { message: "SOURCE_BYTE_CANDIDATE_INCOMPLETE" });
  await transformed(plugin, GLYPH);
  assert.throws(() => plugin.assertApplied(), { message: "SOURCE_BYTE_CANDIDATE_INCOMPLETE" });
  await transformed(plugin, OBSERVED);
  assert.doesNotThrow(() => plugin.assertApplied());
  assert.throws(() => plugin.configResolved({ server: { hmr: true } }), {
    message: "SOURCE_BYTE_CANDIDATE_HMR_NOT_DISABLED",
  });
  assert.doesNotThrow(() => plugin.configResolved({ server: { hmr: false } }));
});

test("generated closed length mismatch charges the first visit only", async () => {
  const generated = await runtime();
  for (const n of [0, 1, 7, 8, 9, 33])
    for (const other of [n + 1, Math.max(0, n - 1)]) {
      if (other === n) continue;
      const c = generated.createClosedSourceAccounting(() => {});
      assert.equal(
        generated.equalSourceFontBytes(
          new Uint8Array(n),
          new Uint8Array(other),
          wrap(c).accounting,
          true,
        ),
        false,
      );
      assert.equal(c.count(), 1);
    }
});
