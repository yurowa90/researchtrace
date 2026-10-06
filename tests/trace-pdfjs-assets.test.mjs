import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, symlink, readFile, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { preparePdfjsAssets, PDFJS_VERSION } from "../scripts/prepare-pdfjs-assets.mjs";

test("PDF runtime, worker, fonts and CMaps are pinned same-origin assets with license", async () => {
  const directory = await mkdtemp(resolve(tmpdir(), "trace-pdfjs-assets-"));
  const root = fileURLToPath(new URL("../", import.meta.url));
  try {
    await symlink(resolve(root, "node_modules"), resolve(directory, "node_modules"), "dir");
    const target = await preparePdfjsAssets(directory);
    const digest = (data) => createHash("sha256").update(data).digest("hex");
    for (const name of ["pdf.mjs", "pdf.worker.mjs"]) {
      assert.equal(
        digest(await readFile(resolve(target, name))),
        digest(await readFile(resolve(root, "node_modules/pdfjs-dist/build", name))),
      );
    }
    for (const name of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
      assert.equal((await stat(resolve(target, name))).isDirectory(), true);
    }
    assert.match(await readFile(resolve(target, "LICENSE"), "utf8"), /Apache License/);
    assert.deepEqual(JSON.parse(await readFile(resolve(target, "version.json"), "utf8")), {
      name: "pdfjs-dist",
      version: PDFJS_VERSION,
      license: "Apache-2.0",
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
