import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { browserGroups } from "../scripts/ci-browser.mjs";

const files = readdirSync("tests/browser").filter((name) => name.endsWith(".test.mjs"));
const workflow = readFileSync(".github/workflows/ci.yml", "utf8");

test("CI runs every browser file with all render controls and no empty shards", () => {
  const groups = browserGroups(files);
  assert.deepEqual(groups, browserGroups([...files].reverse()));
  const linux = groups.linux.flat();
  const mac = groups.darwin.flat();
  for (const [platform, shards] of Object.entries(groups)) {
    assert.ok(shards.every((group) => group.length > 0));
    assert.equal(new Set(shards.flat()).size, shards.flat().length);
    const ids = shards.map((_, i) => i + 1);
    if (platform === "linux") assert.ok(workflow.includes("shard: [" + ids.join(", ") + "]"));
    else
      assert.deepEqual(
        [...workflow.matchAll(/os: macos-15, shard: (\d+)/g)].map((m) => Number(m[1])),
        ids,
      );
  }
  assert.deepEqual([...new Set([...linux, ...mac])].sort(), [...files].sort());
  for (const name of [
    "bridge-composition-stage-budget",
    "bridge-prefix-background",
    "p8-pixel-observer-pdfjs",
    "source-row-contribution",
    "sparse-finish-reservation-native-pretests",
    "captured-group-witness-frozen-reference",
  ]) {
    for (const list of [linux, mac]) assert.ok(list.includes(name + ".test.mjs"));
  }
  // Keep the immutable Darwin-native pixel hashes, row target and byte counts.
  for (const pinned of [
    "bridge-source-faithful-overhang",
    "single-fill-table-fill",
    "single-fill-dense-cost",
    "single-fill-dense",
    "single-fill-negative",
    "single-fill-proof-fault",
    "captured-group-witness-leaf-fault-controls",
  ]) {
    assert.ok(mac.includes(pinned + ".test.mjs"), pinned);
  }
  assert.equal(groups.darwin.length, 1, "one standard ARM runner for the serial pixel suite");
  const serial = [
    "marker-registration-characterization",
    "p8-marker-observation-pretests",
    "school",
    "record-session",
    "single-fill-counter-diagnostic",
    "p1-frozen-manifest-premises",
    "p1-current-candidate-pretests",
  ];
  const positions = serial.map((name) =>
    groups.linux.findIndex((shard) => shard.includes(name + ".test.mjs")),
  );
  assert.ok(!positions.includes(-1));
  assert.equal(
    new Set(positions).size,
    serial.length,
    "long native and portal suites run on independent hosts",
  );
  assert.ok(linux.includes("g45-mask.test.mjs"));
  assert.ok(
    browserGroups([...files, "new.test.mjs"])
      .linux.flat()
      .includes("new.test.mjs"),
  );
  assert.throws(() =>
    browserGroups(files.filter((f) => f !== "bridge-prefix-background.test.mjs")),
  );
});

test("CI mounts only tracked browser sources outside the denied work directory", () => {
  assert.match(workflow, /mktemp -d \/tmp\/trace-ci\./);
  assert.match(workflow, /git archive --format=tar HEAD \| tar -xf - -C "\$dir"/);
  assert.match(
    workflow,
    /cd "\$dir"[\s\S]*pnpm install --frozen-lockfile[\s\S]*node scripts\/ci-browser.mjs/,
  );
});
