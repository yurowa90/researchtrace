import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

// The positive pixel fixtures use pinned Darwin arm64 font and overlap geometry.
// Run the independent native contribution and frozen reference on BOTH engines.
const macGroups = [
  ["bridge-backdrop-active-peak"],
  ["bridge-backdrop-lease"],
  [
    "bridge-composition-budget",
    "bridge-source-faithful-overhang",
    "captured-group-witness-leaf-grouping-pretests",
    "reader-stroke-cap-policy",
    "reader-noop-background-policy",
  ],
  [
    "bridge-prefix-background",
    "bridge-composition-stage-budget",
    "captured-group-witness-frozen-reference",
  ],
].map((group) => group.map((name) => name + ".test.mjs"));

export function browserGroups(files) {
  for (const name of macGroups.flat())
    if (!files.includes(name)) throw Error("Missing pixel fixture " + name);
  const macOnly = new Set(macGroups.slice(0, -1).flat());
  const linux = Array.from({ length: 12 }, () => []);
  [...files]
    .sort()
    .filter((name) => !macOnly.has(name))
    .forEach((name, i) => linux[i % linux.length].push(name));
  return { linux, darwin: macGroups };
}

if (import.meta.main) {
  const [os, shard] = process.argv.slice(2);
  const platform = process.platform;
  if (
    !(os === "ubuntu-24.04" && platform === "linux" && process.arch === "x64") &&
    !(os === "macos-15" && platform === "darwin" && process.arch === "arm64")
  )
    throw Error("Unexpected browser runtime");
  const files = readdirSync("tests/browser").filter((name) => name.endsWith(".test.mjs"));
  const group = browserGroups(files)[platform][Number(shard) - 1];
  if (!group?.length) throw Error("Invalid or empty shard");
  console.log("Browser files:", group.join(", "));
  const result = spawnSync(
    process.execPath,
    [
      "--test",
      "--test-concurrency=1",
      "--test-reporter=tap",
      ...group.map((name) => "tests/browser/" + name),
    ],
    { stdio: "inherit" },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
