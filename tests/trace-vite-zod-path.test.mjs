import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { viteZodPrefix } from "./browser/vite-zod-path.mjs";

for (const inside of [true, false]) {
  test(`Vite only allows Zod at its exact ${inside ? "root-relative" : "external"} package path`, async (t) => {
    const base = await mkdtemp(join(tmpdir(), "trace 한글 "));
    t.after(() => rm(base, { recursive: true, force: true }));
    const root = join(base, "app");
    const store = "node_modules/.pnpm/zod@3.25.76/node_modules/zod";
    const target = join(inside ? root : join(base, "app sibling"), store);
    await mkdir(join(root, "node_modules"), { recursive: true });
    await mkdir(target, { recursive: true });
    await symlink(target, join(root, "node_modules/zod"), "dir");
    const prefix = await viteZodPrefix(root);
    const expected = inside
      ? "/" + store + "/"
      : "/@fs" + pathToFileURL(await realpath(target)).pathname + "/";
    assert.equal(prefix, expected);
    for (const [file, allowed] of [
      ["index.js", true],
      ["v3/index.js", true],
      ["../other/index.js", false],
      ["../zod-extra/index.js", false],
      ["%2e%2e/other/index.js", false],
    ]) {
      assert.equal(
        new URL(expected + file, "http://127.0.0.1").pathname.startsWith(prefix),
        allowed,
      );
    }
  });
}
