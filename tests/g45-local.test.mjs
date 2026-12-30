import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { localReader } from "../scripts/g37-local-reader.mjs";
import { runInNewContext } from "node:vm";
async function code() {
  const p = await localReader(process.cwd());
  p.configResolved({ command: "serve", server: { host: "127.0.0.1", hmr: false } });
  const path = resolve("lib/trace/record-extract/page-support.ts");
  return p.transform(await readFile(path, "utf8"), path).code;
}
test("G45 only partitions expensive local masks without extra calls on tall single runs", async () => {
  const { probeLocalMask } = await import("../scripts/g45-mask.mjs");
  assert.equal(
    probeLocalMask(64, [
      { x: 1, y: 1, width: 1 },
      { x: 1, y: 2, width: 1 },
    ]),
    false,
  );
  const line = Array.from({ length: 220 }, (_, y) => ({ x: 1, y, width: 1 }));
  assert.equal(probeLocalMask(16, line), false);
  assert.equal(
    probeLocalMask(
      8,
      line.map((r) => ({ ...r, x: r.y % 2 })),
    ),
    true,
  );
  assert.equal(probeLocalMask(4, line), false);
  assert.ok((await code()).includes("allowPacking && probeLocalMask(count, tiles)"));
});
test("G45 only own dense pixel rows survive prototype setters and iterator substitution", async () => {
  const { localRows } = await import("../scripts/g45-mask.mjs");
  const actual = runInNewContext(`(()=>{
    const {make,seal,has,release}= (${localRows.toString()})();
    const alien=Array(64).fill(1);
    let getters=0;
    Object.defineProperty(Array.prototype,"63",{get(){getters++;return 999},set(){},configurable:true});
    const row=make();
    for(let i=0;i<64;i++)row[i]=i;
    const groups=[[row]];
    Array.prototype[Symbol.iterator]=function*(){yield alien};
    seal(groups,()=>true);
    const ok=Object.hasOwn(row,63)&&row[63]===63&&Object.isFrozen(row)&&has(row)&&!has(alien)&&getters===0;
    release(groups);
    return ok&&!has(row);
  })()`);
  assert.equal(actual, true);
});

test("G45 narrow timing experiment keeps the 60-second message and timer in agreement", async () => {
  const p = await localReader(process.cwd(), { schoolDeadline: true });
  p.configResolved({ command: "serve", server: { host: "127.0.0.1", hmr: false } });
  for (const partial of [
    "lib/trace/record-extract/browser.ts",
    "app/school/portal.tsx",
    "app/school/record-extraction.tsx",
  ]) {
    const path = resolve(partial);
    const raw = await readFile(path, "utf8");
    const code = p.transform(raw, path)?.code ?? raw;
    assert.match(code, /60초/);
    if (partial.endsWith("browser.ts")) assert.match(code, /destroy\("timeout"\), 60_000/);
  }
});
test("G45 repeated font comparison covers each 32-byte block and resets its scratch read allowance", async () => {
  const p = await localReader(process.cwd());
  p.configResolved({ command: "serve", server: { host: "127.0.0.1", hmr: false } });
  const path = resolve("lib/trace/record-extract/glyph-ink-observer.ts");
  const fast = p.transform(await readFile(path, "utf8"), path).code;
  assert.match(fast, /left\.getUint32\(i \+ 28, true\)/);
  const { compareFontRange } = await import("../scripts/g41-fast.mjs");
  for (const n of [31, 32, 33, 64, 69, 97]) {
    const x = new Uint8Array(n + 1).subarray(1),
      y = x.slice();
    for (let i = 0; i < n; i++) {
      x[i] = 1;
      assert.equal(compareFontRange(x, y), false);
      x[i] = 0;
      assert.equal(compareFontRange(x, y), true);
    }
  }
  assert.match(await code(), /finally\s*\{\s*slack\s*=\s*0;/);
});

test("G45 releases planner identities before the provenance budget is allocated", async () => {
  const p = await localReader(process.cwd(), { schoolDeadline: true });
  p.configResolved({ command: "serve", server: { host: "127.0.0.1", hmr: false } });
  const path = resolve("lib/trace/record-extract/two-pass-pixel-bridge.ts");
  const bridge = p.transform(await readFile(path, "utf8"), path).code;
  const release = "release(retireProjectionRows(support));";
  assert.equal(bridge.split(release).length, 2);
  const events = [
    "reserve(support.stats.retainedBytes);",
    "plan = planInPhase(",
    "release(workspace);",
    release,
    "release(plannerInputBytes);",
    "const available = maxPeak - resident;",
    "reserve(sparsePool);",
  ];
  let previous = -1;
  for (const event of events) {
    const at = bridge.indexOf(event, previous + 1);
    assert.ok(at > previous, event);
    previous = at;
  }
  assert.match(
    await code(),
    /if \(canShare && results\) pixelRows.release\(results\);\s*if \(results\) results.length = 0;/,
  );
});
