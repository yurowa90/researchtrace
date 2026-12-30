import assert from "node:assert/strict";
import { test } from "node:test";
import {
  original,
  selectedSource,
  tree,
  declaration,
  integerCap,
  prop,
  lifetime,
  bridgeLedger,
  ts,
  find,
  unique,
  js,
  mode,
} from "./profile-helpers.mjs";
const MiB = 2 ** 20;
const source = await selectedSource("two-pass-pixel-bridge.ts");
const nativeSource = await selectedSource("native-transform-recipe.ts");
const raster = { message: "PDF_RASTER_LIMIT" };
const notVerified = { message: "PDF_NATIVE_TRANSFORM_NOT_VERIFIED" };
const num = (n) => {
  assert.ok(ts.isNumericLiteral(n));
  return Number(n.getText().replaceAll("_", ""));
};

test("BOTH_GREEN: original disk source is still native32/shared32/read768", () => {
  const b = tree(original("two-pass-pixel-bridge.ts")),
    n = tree(original("native-transform-recipe.ts"));
  assert.equal(declaration(b, "READ_LIMIT").getText(), "768 * 2 ** 20");
  assert.equal(num(declaration(b, "COMPOSITION_VISIT_LIMIT")), 32_000_000);
  assert.equal(num(prop(prop(lifetime(b), "limits"), "visits")), 32_000_000);
  assert.equal(num(integerCap(n, "visitLimit")), 32_000_000);
});
test("PROFILE_RED: actual charge accepts 1536MiB exact then refuses +1 without debt change", () => {
  const b = bridgeLedger(source, 7);
  assert.doesNotThrow(() => b.charge(1536 * MiB - 7));
  assert.equal(b.state().reads, 1536 * MiB);
  assert.throws(() => b.charge(1), raster);
  assert.equal(b.state().reads, 1536 * MiB);
});
test("PROFILE_RED: actual shared consumeVisits accepts 128M exact then refuses +1 atomically", () => {
  const b = bridgeLedger(source, 0, 17);
  assert.doesNotThrow(() => b.consumeVisits(128_000_000 - 17));
  assert.equal(b.state().compositionVisits, 128_000_000);
  assert.throws(() => b.consumeVisits(1), raster);
  assert.equal(b.state().compositionVisits, 128_000_000);
});
test("PROFILE_RED: actual visitComposition records existing +1 overshoot at 128M", () => {
  const b = bridgeLedger(source, 0, 128_000_000 - 1);
  assert.doesNotThrow(() => b.visitComposition());
  assert.equal(b.state().compositionVisits, 128_000_000);
  assert.throws(() => b.visitComposition(), raster);
  assert.equal(b.state().compositionVisits, 128_000_001, "existing ++ then check, not atomic");
});
test("PROFILE_RED: actual bridge constructor request and native admission are 64M", () => {
  const b = tree(source),
    n = tree(nativeSource);
  assert.equal(num(prop(prop(lifetime(b), "limits"), "visits")), 64_000_000);
  assert.equal(num(integerCap(n, "visitLimit")), 64_000_000);
});
test("BOTH_GREEN: current-profile read/shared exact and +1 preserve debt", () => {
  const b = bridgeLedger(source);
  b.charge(b.limits.read);
  assert.throws(() => b.charge(1), raster);
  b.consumeVisits(b.limits.shared);
  assert.throws(() => b.consumeVisits(1), raster);
  assert.equal(b.state().reads, b.limits.read);
  assert.equal(b.state().compositionVisits, b.limits.shared);
});
test("BOTH_GREEN: readAllowance preserves future reservation and local512MiB", () => {
  const limit = bridgeLedger(source).limits.read,
    future = 31;
  assert.throws(() => bridgeLedger(source, limit - future + 1).readAllowance(future), raster);
  assert.equal(bridgeLedger(source, limit - future).readAllowance(future), 0);
  assert.equal(bridgeLedger(source, limit - future - 41).readAllowance(future), 41);
  assert.equal(bridgeLedger(source).readAllowance(future), 512 * MiB);
  assert.equal(bridgeLedger(source, limit - future - 512 * MiB).readAllowance(future), 512 * MiB);
  for (const bad of [NaN, -1, 1.5, 2 ** 53, "31"])
    assert.throws(() => bridgeLedger(source).readAllowance(bad), raster);
});
test("BOTH_GREEN: shared consumeVisits invalid values refuse without debt", () => {
  for (const bad of [NaN, -1, 1.5, 2 ** 53, "64000000"]) {
    const b = bridgeLedger(source, 0, 13);
    assert.throws(() => b.consumeVisits(bad), raster);
    assert.equal(b.state().compositionVisits, 13);
  }
});
test("BOTH_GREEN: original reserve128MiB +1 refusal and release preserve memory", () => {
  const b = bridgeLedger(source);
  b.reserve(128 * MiB);
  assert.equal(b.state().resident, 128 * MiB);
  assert.throws(() => b.reserve(1), raster);
  assert.equal(b.state().resident, 128 * MiB);
  b.release(128 * MiB);
  assert.equal(b.state().resident, 0);
  assert.equal(b.state().peak, 128 * MiB);
});
test("BOTH_GREEN: native integer rejects invalid inputs and admission cap +1", () => {
  const n = tree(nativeSource);
  const f = unique(
    find(n, (x) => ts.isFunctionDeclaration(x) && x.name?.text === "integer"),
    "integer",
  );
  const integer = new Function(
    js(
      `const reject=()=>{throw Error('PDF_NATIVE_TRANSFORM_NOT_VERIFIED')}; ${f.getText(n)}; return integer;`,
    ),
  )();
  const cap = num(integerCap(n, "visitLimit"));
  assert.equal(integer(cap, cap), cap);
  assert.throws(() => integer(cap + 1, cap), notVerified);
  for (const bad of [NaN, -1, 1.5, 2 ** 53, "64000000"])
    assert.throws(() => integer(bad, cap), notVerified);
});
test("BOTH_GREEN: transformed memory, replay, planner and lifetime subordinate ceilings stay fixed", () => {
  const b = tree(source),
    n = tree(nativeSource),
    limits = prop(lifetime(b), "limits");
  for (const name of ["nodeLimit", "depthLimit", "ceiling"])
    assert.equal(num(integerCap(n, name)), 8_000_000);
  assert.equal(integerCap(n, "byteLimit").getText(), "128 * 2 ** 20");
  assert.equal(num(prop(limits, "nodes")), 8_000_000);
  assert.equal(num(prop(limits, "depth")), 8_000_000);
  assert.equal(prop(limits, "bytes").getText(), "Math.min(maxPeak, 128 * 2 ** 20)");
  assert.equal(num(declaration(b, "COMPOSITION_CALL_VISIT_LIMIT")), 8_000_000);
  assert.equal(declaration(b, "LOCAL_READ_LIMIT").getText(), "512 * 2 ** 20");
  assert.equal(declaration(b, "PEAK_LIMIT").getText(), "128 * 2 ** 20");
});
console.log(
  `PUBLIC_NUMERIC_PROFILE=${mode}; original AST functions; no native/browser/25-record proof`,
);

test("BOTH_GREEN: full bridge/native text changes only four approved numeric anchors", () => {
  const only = (text, before, after) => {
    assert.equal(text.split(before).length, 2, `unique expected numeric anchor ${before}`);
    return text.replace(before, () => after);
  };
  let expectedBridge = original("two-pass-pixel-bridge.ts");
  let expectedNative = original("native-transform-recipe.ts");
  if (mode === "candidate") {
    expectedBridge = only(
      expectedBridge,
      "const READ_LIMIT = 768 * 2 ** 20,",
      "const READ_LIMIT = 1536 * 2 ** 20,",
    );
    expectedBridge = only(
      expectedBridge,
      "const COMPOSITION_VISIT_LIMIT = 32_000_000,",
      "const COMPOSITION_VISIT_LIMIT = 128_000_000,",
    );
    expectedBridge = only(
      expectedBridge,
      "bytes: Math.min(maxPeak, 128 * 2 ** 20),\n                  visits: 32_000_000,",
      "bytes: Math.min(maxPeak, 128 * 2 ** 20),\n                  visits: 64_000_000,",
    );
    expectedNative = only(
      expectedNative,
      'integer(data<number>(limits, "visits"), 32_000_000);',
      'integer(data<number>(limits, "visits"), 64_000_000);',
    );
  }
  assert.equal(
    source,
    expectedBridge,
    "all bridge guard/memory/source logic retained byte for byte",
  );
  assert.equal(
    nativeSource,
    expectedNative,
    "all native guard/memory/replay logic retained byte for byte",
  );
});
