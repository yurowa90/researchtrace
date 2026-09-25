// Resolve application aliases for offline maintenance scripts. This provides no
// Cloudflare bindings, authentication substitutes, environment files or network.
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const base = resolve(root, specifier.slice(2));
      if (!base.startsWith(root + sep)) throw new Error("Local alias is outside the project.");
      const file = [base + ".ts", resolve(base, "index.ts")].find(existsSync);
      if (file) return nextResolve(pathToFileURL(file).href, context);
    }
    if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
      const base = fileURLToPath(new URL(specifier, context.parentURL));
      if (existsSync(base + ".ts")) return nextResolve(pathToFileURL(base + ".ts").href, context);
    }
    return nextResolve(specifier, context);
  },
});
