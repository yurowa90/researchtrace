import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("image modules import without browser or VideoFrame globals", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "./tests/register.mjs",
      "--input-type=module",
      "-e",
      `
    import assert from 'node:assert/strict';
    assert.equal(typeof document, 'undefined');
    assert.equal(typeof window, 'undefined');
    assert.equal(typeof VideoFrame, 'undefined');
    await import('./lib/trace/record-extract/image-source-authority.ts');
    await import('./lib/trace/record-extract/page-support.ts');
  `,
    ],
    {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      encoding: "utf8",
      timeout: 10000,
      maxBuffer: 16384,
    },
  );
  assert.equal(result.status, 0, result.stderr);
});
