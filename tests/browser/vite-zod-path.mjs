import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Match Vite's root-relative or external URL without admitting the rest of pnpm's store.
export async function viteZodAssets(root) {
  const zod = await realpath(resolve(root, "node_modules/zod"));
  const base = pathToFileURL(await realpath(root)).pathname + "/";
  const dir = pathToFileURL(zod).pathname + "/";
  if (dir === base) throw new Error("Zod cannot be the Vite root");
  const prefix = dir.startsWith(base) ? "/" + dir.slice(base.length) : "/@fs" + dir;
  return { zod, prefix };
}

export async function viteZodPrefix(root) {
  return (await viteZodAssets(root)).prefix;
}
