// Local reader only. Preserve the live OPS reads on both sides of each filter.
import { createHash } from "node:crypto";

const pin = "e626f1fde267083d3f99991bd7825abd3d6c4b3a9fe36351f31074d4d4dfce5e";
export function accelerateOps(code) {
  if (createHash("sha256").update(code).digest("hex") !== pin) throw Error("G45_OPS_INPUT");
  const edit = (from, to, count = 1) => {
    if (code.split(from).length !== count + 1) throw Error("G45_OPS_SHAPE");
    code = code.replaceAll(from, () => to);
  };
  edit(
    "function own(value: unknown): unknown {",
    `const sameOpsNumber = Object.is;
type FlatOps = { names: string[]; values: Record<string, number> };
function own(value: unknown, expected?: FlatOps): unknown {`,
  );
  // The original copy still validates every child, including nested data
  // on mismatch. A getter may change later fields, so never stop early.
  edit(
    "    if (keys.length > 2048) reject();",
    `    if (keys.length > 2048) reject();
    if (depth === 0 && expected) {
      let matches = keys.length === expected.names.length;
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const child = copy((v as Record<string, unknown>)[key], depth + 1);
        if (key !== expected.names[i] || !sameOpsNumber(child, expected.values[key])) matches = false;
      }
      return matches ? expected.values : null;
    }`,
  );
  // Only cache keys of the private frozen copy. Integer-like keys could be
  // reordered by copying a Proxy into a plain record, so leave them generic.
  edit(
    "  const operators = own(input.OPS);",
    `  const operators = own(input.OPS);
  const names = operators && typeof operators === "object" && !Array.isArray(operators)
    ? Object.keys(operators) : undefined;
  const values = operators as Record<string, number>;
  const flatOps = names?.every(key => /^[a-zA-Z]/.test(key) && Number.isFinite(values[key]))
    ? { names, values } : undefined;`,
  );
  edit("same(own(input.OPS), operators)", "same(own(input.OPS, flatOps), operators)", 2);
  return code;
}
