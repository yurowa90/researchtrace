import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PDFJS_VERSION = "6.3.289";
export const PDFJS_PUBLIC_PATH = `/trace-pdfjs/${PDFJS_VERSION}`;

// PDF parsing stays in the browser. Copy the pinned distribution as same-origin
// assets instead of importing its runtime into the Cloudflare Worker bundle.
export async function preparePdfjsAssets(root = fileURLToPath(new URL("../", import.meta.url))) {
  const require = createRequire(resolve(root, "package.json"));
  const source = dirname(require.resolve("pdfjs-dist/package.json"));
  const metadata = JSON.parse(await readFile(resolve(source, "package.json"), "utf8"));
  if (metadata.version !== PDFJS_VERSION) throw new Error("PDFJS_VERSION_MISMATCH");
  const destination = resolve(root, `public${PDFJS_PUBLIC_PATH}`);
  await mkdir(destination, { recursive: true });
  for (const [from, to] of [
    ["build/pdf.mjs", "pdf.mjs"],
    ["build/pdf.worker.mjs", "pdf.worker.mjs"],
    ["cmaps", "cmaps"],
    ["standard_fonts", "standard_fonts"],
    ["wasm", "wasm"],
    ["iccs", "iccs"],
    ["LICENSE", "LICENSE"],
  ]) {
    await cp(resolve(source, from), resolve(destination, to), { recursive: true });
  }
  await writeFile(
    resolve(destination, "version.json"),
    JSON.stringify({ name: "pdfjs-dist", version: PDFJS_VERSION, license: "Apache-2.0" }) + "\n",
  );
  return destination;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await preparePdfjsAssets();
  console.log(`Prepared same-origin PDF.js ${PDFJS_VERSION} browser assets.`);
}
