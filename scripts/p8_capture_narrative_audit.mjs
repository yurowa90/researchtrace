// Chief-only offline capture. No input writes, binding repair, API or source approval.
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { resolve, join, dirname, basename, relative, isAbsolute, sep } from "node:path";

const { values } = parseArgs({
  options: {
    "ir-dir": { type: "string" },
    "out-dir": { type: "string" },
    count: { type: "string" },
  },
});
if (!values["ir-dir"] || !values["out-dir"] || !["1", "25"].includes(values.count))
  throw Error("ARGUMENTS");
const input = realpathSync(resolve(values["ir-dir"]));
const requestedOut = resolve(values["out-dir"]);
const out = join(realpathSync(dirname(requestedOut)), basename(requestedOut));
const inside = relative(input, out);
if (inside === "" || (!isAbsolute(inside) && inside !== ".." && !inside.startsWith(".." + sep)))
  throw Error("OUTPUT_IN_INPUT");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const decode = (bytes) => {
  // Keep an initial BOM in the supplied string; stripping it would repair a
  // source that the current API rejects as JSON_INVALID.
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw Error("INPUT_ENCODING");
  }
};

// Extract the original JSON value slice, so nested duplicate keys still reach
// the API's validator. JSON.parse + stringify would silently discard them.
function wrappedContext(bytes) {
  const text = decode(bytes);
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw Error("CONTEXT_WRAPPER_INVALID");
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    !Object.hasOwn(parsed, "context") ||
    !parsed.context ||
    typeof parsed.context !== "object" ||
    Array.isArray(parsed.context)
  )
    throw Error("CONTEXT_WRAPPER_INVALID");
  const skip = (at) => {
    while (/[ \t\r\n]/u.test(text[at] ?? "")) at++;
    return at;
  };
  const stringEnd = (start) => {
    for (let at = start + 1; at < text.length; at++) {
      if (text[at] === "\\") at++;
      else if (text[at] === '"') return at + 1;
    }
    throw Error("CONTEXT_WRAPPER_INVALID");
  };
  const valueEnd = (start) => {
    if (text[start] === '"') return stringEnd(start);
    if (text[start] === "{" || text[start] === "[") {
      let depth = 0;
      for (let at = start; at < text.length; at++) {
        if (text[at] === '"') at = stringEnd(at) - 1;
        else if (text[at] === "{" || text[at] === "[") depth++;
        else if ((text[at] === "}" || text[at] === "]") && --depth === 0) return at + 1;
      }
    } else {
      let at = start;
      while (at < text.length && !/[,\]} \t\r\n]/u.test(text[at])) at++;
      return at;
    }
    throw Error("CONTEXT_WRAPPER_INVALID");
  };
  let at = skip(0) + 1;
  let selected = null;
  while (text[skip(at)] !== "}") {
    at = skip(at);
    const endKey = stringEnd(at);
    const key = JSON.parse(text.slice(at, endKey));
    const start = skip(skip(endKey) + 1);
    const end = valueEnd(start);
    if (key === "context") {
      if (selected !== null) throw Error("CONTEXT_WRAPPER_INVALID");
      selected = text.slice(start, end);
    }
    at = skip(end);
    if (text[at] === ",") at++;
    else break;
  }
  if (selected === null) throw Error("CONTEXT_WRAPPER_INVALID");
  return selected;
}

process.umask(0o077);
mkdirSync(out, { mode: 0o700 }); // EEXIST is intentional; completion is never reused.
const codePaths = [
  "../lib/trace/record-extract/contracts.ts",
  "../lib/trace/record-extract/local-semantic.ts",
  "../lib/trace/record-extract/local-narrative.ts",
  "../lib/trace/record-extract/local-joint-narratives.ts",
  "../lib/trace/record-extract/local-narrative-links.ts",
];
const codeHashes = Object.fromEntries(
  codePaths.map((path) => [path, hash(readFileSync(new URL(path, import.meta.url)))]),
);
const captureScriptSha256 = hash(readFileSync(new URL(import.meta.url)));
const inventory = [];
for (let i = 1; i <= Number(values.count); i++) {
  const alias = `S${String(i).padStart(3, "0")}`;
  const paths = {
    ir: join(input, `${alias}.json`),
    narrativeContext: join(input, `${alias}.joint-context-private.json`),
    jointContext: join(input, `${alias}.joint-scope-private.json`),
    linkContext: join(input, `${alias}.joint-frame-link-context-private.json`),
  };
  const bytes = Object.fromEntries(
    Object.entries(paths).map(([key, path]) => [key, readFileSync(path)]),
  );
  inventory.push({ alias, paths, bytes });
}
const { analyzeLocalNarratives } = await import("../lib/trace/record-extract/local-narrative.ts");
const { analyzeLocalJointNarratives } =
  await import("../lib/trace/record-extract/local-joint-narratives.ts");
const { analyzeLocalJointNarrativeFrameLinks } =
  await import("../lib/trace/record-extract/local-narrative-links.ts");
const verifyInputs = ({ paths, bytes }) => {
  for (const [key, path] of Object.entries(paths))
    if (hash(readFileSync(path)) !== hash(bytes[key])) throw Error("INPUT_CHANGED");
};
const save = (name, bytes) => writeFileSync(join(out, name), bytes, { flag: "wx", mode: 0o600 });
const documents = [];
for (const item of inventory) {
  const { alias, bytes } = item;
  verifyInputs(item);
  const irText = decode(bytes.ir);
  const baseText = wrappedContext(bytes.narrativeContext);
  const jointText = decode(bytes.jointContext);
  const linkText = wrappedContext(bytes.linkContext);
  // Each original context is passed unchanged. API throws abort without a
  // completion manifest; returned rejections are captured without rewriting.
  const base = await analyzeLocalNarratives(irText, baseText);
  const joint = await analyzeLocalJointNarratives(irText, baseText, jointText);
  const links = await analyzeLocalJointNarrativeFrameLinks(irText, baseText, jointText, linkText);
  const analysisBytes = Buffer.from(JSON.stringify({ base, joint, links }));
  verifyInputs(item);
  save(`${alias}.base-context.json`, baseText);
  save(`${alias}.joint-context.json`, bytes.jointContext);
  save(`${alias}.link-context.json`, linkText);
  save(`${alias}.json`, analysisBytes);
  documents.push({
    alias,
    irSha256: hash(bytes.ir),
    narrativeContextFileSha256: hash(bytes.narrativeContext),
    jointContextFileSha256: hash(bytes.jointContext),
    linkContextFileSha256: hash(bytes.linkContext),
    narrativeContextSha256: hash(baseText),
    jointContextSha256: hash(bytes.jointContext),
    linkContextSha256: hash(linkText),
    analysisSha256: hash(analysisBytes),
    base: {
      mappingVersion: base.mappingVersion,
      parentDataDigest: base.parentDataDigest,
      contextDigest: base.contextDigest,
    },
    joint: {
      mappingVersion: joint.mappingVersion,
      parentDataDigest: joint.parentDataDigest,
      contextDigest: joint.contextDigest,
      jointContextDigest: joint.jointContextDigest,
      jointDigest: joint.jointDigest,
    },
    links: {
      mappingVersion: links.mappingVersion,
      parentDataDigest: links.parentDataDigest,
      narrativeContextDigest: links.narrativeContextDigest,
      jointContextDigest: links.jointContextDigest,
      jointDigest: links.jointDigest,
      linkContextDigest: links.linkContextDigest,
    },
  });
}
for (const item of inventory) verifyInputs(item);
for (const [path, digest] of Object.entries(codeHashes))
  if (hash(readFileSync(new URL(path, import.meta.url))) !== digest) throw Error("CODE_CHANGED");
if (hash(readFileSync(new URL(import.meta.url))) !== captureScriptSha256)
  throw Error("CODE_CHANGED");
save(
  "capture-manifest-private.json",
  JSON.stringify({
    kind: "trace.private-narrative-audit-capture.v1",
    node: process.version,
    codeHashes,
    captureScriptSha256,
    loaderHashed: false,
    contextPolicy: "original supplied contexts; no binding repair",
    resultMeaning: "current parser outputs; not source verification or approval",
    documents,
  }),
);
console.log(JSON.stringify({ captured: documents.length, inputMutation: false }));
