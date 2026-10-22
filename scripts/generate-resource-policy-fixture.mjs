// Public synthetic only. Explicit existing Python/font; no install or overwrite.
import { readFile, writeFile, stat } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve, isAbsolute } from "node:path";
import { markerObservationFixture } from "../tests/fixtures/record-extract/mode2-marker-consumer-corpus.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const python = process.env.TRACE_SYNTHETIC_PYTHON,
  font = process.env.TRACE_SYNTHETIC_FONT;
const args = process.argv.slice(2);
if (args.length !== 1 || !args[0].startsWith("--out-dir="))
  throw Error("ONE_EXPLICIT_OUTPUT_DIRECTORY_REQUIRED");
const directory = args[0].slice("--out-dir=".length);
if (!python || !font || !isAbsolute(python) || !isAbsolute(font) || !isAbsolute(directory))
  throw Error("EXPLICIT_EXISTING_ABSOLUTE_PATHS_REQUIRED");
if (!(await stat(python)).isFile() || !(await stat(directory)).isDirectory())
  throw Error("EXISTING_PYTHON_AND_OUTPUT_DIRECTORY_REQUIRED");
await readFile(font);
const original = await readFile(
  resolve(root, "scripts/generate-mode2-marker-consumer-fixtures.mjs"),
  "utf8",
);
const match = original.match(/const code = String.raw`([\s\S]*?)`;\nconst result =/);
if (!match) throw Error("PUBLIC_RENDERER_ANCHOR_CHANGED");
const once = (source, anchor, replacement) => {
  if (source.split(anchor).length !== 2) throw Error("PUBLIC_RENDERER_ANCHOR_NOT_UNIQUE");
  return source.replace(anchor, replacement);
};
let code = once(
  match[1],
  "  spec=page.get('publicMarker'); kind=spec['kind'] if spec else ''",
  `  spec=page.get('publicMarker'); kind=spec['kind'] if spec else ''
  for _ in range(v['operators']):
   c.saveState(); c.translate(0,0); c.restoreState()
  for _ in range(v['depth']):
   c.saveState(); c.translate(0,0)
  c.saveState(); c.setFillColorRGB(.25,.25,.25)
  for n in range(v['paints']):
   c.rect(740+(n%4),20+(n//4)*2,.5,.5,stroke=0,fill=1)
  c.restoreState()`,
);
code = once(
  code,
  "  c.showPage()",
  "  for _ in range(v['depth']): c.restoreState()\n  c.showPage()",
);
const filename = "synthetic-resource-depth-16.pdf";
const payload = {
  font,
  variants: [
    {
      kind: "depth-16",
      operators: 0,
      paints: 0,
      depth: 16,
      pages: markerObservationFixture("normal").pages,
      destination: resolve(directory, filename),
    },
  ],
};
const result = spawnSync(python, ["-c", code], {
  cwd: root,
  input: JSON.stringify(payload),
  encoding: "utf8",
  maxBuffer: 65536,
});
if (result.status !== 0) throw Error("PUBLIC_RESOURCE_GENERATION_FAILED");
const bytes = await readFile(resolve(directory, filename));
const manifest = {
  synthetic: true,
  file: filename,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  bytes: bytes.length,
  recipeDepthInput: 16,
  nativeValidated: false,
};
await writeFile(
  resolve(directory, "resource-policy-manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
  { flag: "wx" },
);
process.stdout.write(JSON.stringify(manifest) + "\n");
