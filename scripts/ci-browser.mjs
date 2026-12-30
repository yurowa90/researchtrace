import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

// These original pixel positions, digests and memory schedules were captured on
// Darwin ARM. Keep their exact assertions together on one standard runner.
const macOnly = new Set(
  [
    "bridge-backdrop-active-peak",
    "bridge-backdrop-lease",
    "bridge-composition-budget",
    "bridge-source-faithful-overhang",
    "captured-group-witness-leaf-grouping-pretests",
    "reader-stroke-cap-policy",
    "reader-noop-background-policy",
    "captured-group-witness-leaf-fault-controls",
    "single-fill-table-fill",
    "single-fill-dense-cost",
    "single-fill-dense",
    "single-fill-negative",
    "single-fill-proof-fault",
  ].map((name) => name + ".test.mjs"),
);
const dual = [
  "bridge-prefix-background",
  "bridge-composition-stage-budget",
  "captured-group-witness-frozen-reference",
  "p8-pixel-observer-pdfjs",
  "source-row-contribution",
  "sparse-finish-reservation-native-pretests",
].map((name) => name + ".test.mjs");

// Assign the longest native and school suites first, one per Linux host.
// New files still participate automatically via the sorted remainder.
const longSuites = [
  "p8-marker-observation-pretests",
  "marker-registration-characterization",
  "school",
  "record-session",
  "single-fill-counter-diagnostic",
  "p1-frozen-manifest-premises",
  "p1-current-candidate-pretests",
].map((name) => name + ".test.mjs");

export function browserGroups(files) {
  const macFiles = [...macOnly, ...dual];
  for (const name of [...macFiles, ...longSuites])
    if (!files.includes(name)) throw Error("Missing browser fixture " + name);
  const linux = Array.from({ length: 12 }, () => []);
  const rest = files.filter((name) => !macOnly.has(name) && !longSuites.includes(name)).sort();
  [...longSuites, ...rest].forEach((name, i) => linux[i % linux.length].push(name));
  return { linux, darwin: [macFiles] };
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
