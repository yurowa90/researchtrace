import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { localReader } from "../scripts/g37-local-reader.mjs";

test("G38 dense masks use existing parent probes before either leaf shortcut without changing ledger limits", async () => {
  const p = await localReader(process.cwd());
  p.configResolved({ command: "serve", server: { host: "127.0.0.1", hmr: false } });
  const id = resolve("lib/trace/record-extract/page-support.ts");
  const { code } = p.transform(await readFile(id, "utf8"), id);
  assert.ok(code.includes("const probeDenseMask ="));
  assert.match(code, /if \(!probeDenseMask && finalFrontier && tiles !== full\)/);
  assert.match(code, /!probeDenseMask &&\s*count <= 128/);
  assert.ok(code.includes("leafReadBytes <= readBytes - reads"));
  assert.ok(code.includes("frontierUpper <= readBytes - reads"));
  assert.ok(code.includes("leafReadBytes <= selectionQuota - selected"));
});

test("G38 a single vertical run per row keeps the previous grouped leaf path", async () => {
  const { shouldProbeMask } = await import("../scripts/g38-local-fast.mjs");
  assert.equal(shouldProbeMask(9, 228, 228), false);
  assert.equal(shouldProbeMask(9, 227, 228), false);
  assert.equal(shouldProbeMask(9, 229, 228), true);
  assert.equal(shouldProbeMask(8, 2000, 228), false);
  assert.equal(shouldProbeMask(16, 128, 100), false);
  assert.equal(shouldProbeMask(16, 129, 100), true);
});
