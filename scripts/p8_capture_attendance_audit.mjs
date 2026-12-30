// Chief-only offline diagnostic. Never writes to the input directory or an API.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { resolve, join } from "node:path";

const { values } = parseArgs({
  options: {
    "ir-dir": { type: "string" },
    "out-dir": { type: "string" },
    count: { type: "string" },
  },
});
if (!values["ir-dir"] || !values["out-dir"] || !["1", "25"].includes(values.count))
  throw Error("ARGUMENTS");
const input = resolve(values["ir-dir"]);
const out = resolve(values["out-dir"]);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
process.umask(0o077);
mkdirSync(out, { mode: 0o700 }); // Existing output is an error, never stale success.
const codePaths = [
  "../lib/trace/record-extract/local-attendance.ts",
  "../lib/trace/record-extract/contracts.ts",
];
const codeHashes = Object.fromEntries(
  codePaths.map((path) => [path, hash(readFileSync(new URL(path, import.meta.url)))]),
);
const { analyzeLocalAttendance } = await import("../lib/trace/record-extract/local-attendance.ts");
const documents = [];
for (let i = 1; i <= Number(values.count); i++) {
  const alias = `S${String(i).padStart(3, "0")}`;
  const irPath = join(input, `${alias}.json`);
  const irBytes = readFileSync(irPath);
  const ir = JSON.parse(irBytes.toString("utf8"));
  const norm = (text) =>
    typeof text === "string" ? text.normalize("NFC").replace(/\s/gu, "") : "";
  // Diagnostic selection only; the PDF-side denominator is inventoried independently.
  const tableKinds = {};
  for (const [index, block] of ir.blocks.entries()) {
    const top = block.table?.cells?.[0];
    if (
      block.type === "table" &&
      norm(top?.[0]?.text) === "학년" &&
      norm(top?.[1]?.text) === "수업일수"
    )
      tableKinds[`p${block.pageNumber}-b${index}`] = "attendance";
  }
  const context = { tableKinds };
  const contextBytes = Buffer.from(JSON.stringify(context));
  const envelope = await analyzeLocalAttendance(irBytes.toString("utf8"), JSON.stringify(context));
  const analysisBytes = Buffer.from(JSON.stringify(envelope));
  if (hash(irBytes) !== hash(readFileSync(irPath))) throw Error("INPUT_CHANGED");
  writeFileSync(join(out, `${alias}.context.json`), contextBytes, { flag: "wx", mode: 0o600 });
  writeFileSync(join(out, `${alias}.json`), analysisBytes, { flag: "wx", mode: 0o600 });
  documents.push({
    alias,
    irSha256: hash(irBytes),
    contextSha256: hash(contextBytes),
    analysisSha256: hash(analysisBytes),
    parentDataDigest: envelope.parentDataDigest,
    contextDigest: envelope.contextDigest,
  });
}
for (const [path, digest] of Object.entries(codeHashes))
  if (hash(readFileSync(new URL(path, import.meta.url))) !== digest) throw Error("CODE_CHANGED");
writeFileSync(
  join(out, "capture-manifest-private.json"),
  JSON.stringify({
    kind: "trace.private-attendance-audit-capture.v1",
    node: process.version,
    codeHashes,
    contextSelection: "IR leading attendance headers only; not user approval",
    documents,
  }),
  { flag: "wx", mode: 0o600 },
);
console.log(JSON.stringify({ captured: documents.length, inputMutation: false }));
