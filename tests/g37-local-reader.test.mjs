import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.cwd();
const config = { command: "serve", server: { host: "127.0.0.1", hmr: false } };
test("G37 accepts only isolated loopback development without HMR", async () => {
  const { localReader } = await import("../scripts/g37-local-reader.mjs");
  const plugin = await localReader(root);
  for (const settings of [
    {},
    { ...config, command: "build" },
    { ...config, isPreview: true },
    { ...config, server: { ...config.server, middlewareMode: true } },
    { ...config, server: { host: "0.0.0.0", hmr: false } },
    { ...config, server: { host: "127.0.0.1", hmr: true } },
  ])
    assert.throws(() => plugin.configResolved(settings));
  assert.throws(() => plugin.assertApplied());
});
test("G37 composes all verification stages, checks exact sources, leaves the default reader alone", async () => {
  const { localReader } = await import("../scripts/g37-local-reader.mjs");
  const plugin = await localReader(root);
  plugin.configResolved(config);
  const files = [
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
  ];
  for (const file of files) {
    const id = resolve(root, "lib/trace/record-extract/" + file + ".ts");
    const raw = await readFile(id, "utf8");
    assert.throws(() => plugin.transform(raw + " ", id));
    const { code } = plugin.transform(raw, id);
    assert.notEqual(code, raw);
    assert.throws(() => plugin.transform(raw, id));
    assert.throws(() => plugin.transform(raw, id + "?other"));
    if (file === "browser") {
      assert.match(raw, /60_000/);
      assert.match(code, /300_000/);
      assert.doesNotMatch(code, /60초/);
    }
    if (file === "two-pass-pixel-bridge") {
      assert.match(code, /128_000_000/);
      assert.match(code, /64_000_000/);
      assert.match(code, /COMPOSITION_CALL_VISIT_LIMIT = 8_000_000/);
      assert.match(code, /READ_LIMIT = 768 \* 2 \*\* 20/);
    }
    assert.equal(await readFile(id, "utf8"), raw);
  }
  plugin.assertApplied();
  assert.throws(() => plugin.configResolved(config));
  assert.throws(() => plugin.assertApplied());
});

test("G37 local notices match the local timeout without changing other screens", async () => {
  const { localReader } = await import("../scripts/g37-local-reader.mjs");
  const plugin = await localReader(root);
  plugin.configResolved(config);
  for (const part of ["portal", "record-extraction"]) {
    const id = resolve(root, "app/school/" + part + ".tsx");
    const raw = await readFile(id, "utf8");
    const { code } = plugin.transform(raw, id);
    assert.match(code, /300초/);
    assert.equal(code.replace("300초", "60초"), raw);
  }
  assert.equal(plugin.transform("60초", resolve(root, "app/school/other.tsx")), undefined);
});
