import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";

const path = new URL("../lib/trace/record-extract/pinned-page-replay.ts", import.meta.url);
const raw = await readFile(path, "utf8");
async function candidate() {
  const { accelerateOps } = await import("../scripts/g45-ops.mjs");
  return accelerateOps(raw);
}

async function load(code) {
  const instrumented = code
    .replace('"./read-adapter"', JSON.stringify(new URL("./read-adapter.ts", path).href))
    .replace(
      "return Object.freeze(result);",
      `if (Object.hasOwn(result, "constructPath")) copies++;
    return Object.freeze(result);`,
    );
  return import(
    "data:text/javascript," +
      encodeURIComponent("export let copies = 0;\n" + stripTypeScriptTypes(instrumented))
  );
}

// A single synthetic operator. The page, task and source are distinct objects.
async function run(module, setup) {
  const events = [];
  const state = setup(events);
  const source = { fnArray: [5], argsArray: [null] };
  let cancelled = 0;
  const page = {
    objs: {},
    commonObjs: {},
    recordedBBoxes: null,
    render({ operationsFilter }) {
      return {
        _internalRenderTask: {
          objs: page.objs,
          commonObjs: page.commonObjs,
          operatorList: { ...structuredClone(source), lastChunk: true },
        },
        cancel() {
          cancelled++;
        },
        promise: Promise.resolve().then(() => {
          operationsFilter(0);
          page.recordedBBoxes = {};
        }),
      };
    },
  };
  const before = module.copies;
  let outcome = "ok";
  try {
    const replay = module.createPinnedPageReplay({
      page,
      source,
      signal: new AbortController().signal,
      viewport: { width: 2, height: 2, transform: [1, 0, 0, 1, 0, 0] },
      get OPS() {
        events.push("read");
        return state.ops;
      },
    });
    await replay.render({
      canvas: {},
      context: {},
      operationsFilter() {
        events.push("filter");
        state.change?.();
        return true;
      },
    }).promise;
    replay.getRecordedBBoxes();
  } catch (error) {
    outcome = error.message;
  }
  return { result: { outcome, cancelled, events }, copies: module.copies - before };
}

test("G45 pins the original replay and copies a numeric OPS table only once", async () => {
  const { accelerateOps } = await import("../scripts/g45-ops.mjs");
  assert.throws(() => accelerateOps(raw + " "));
  const code = await candidate();
  assert.throws(() => accelerateOps(code));
  const setup = (events) => ({
    get ops() {
      return {
        constructPath: 91,
        get fill() {
          events.push("fill");
          return 5;
        },
      };
    },
  });
  const base = await run(await load(raw), setup);
  const fast = await run(await load(code), setup);
  assert.equal(base.result.outcome, "ok");
  assert.ok(base.copies > 1);
  assert.deepEqual(fast.result, base.result);
  assert.equal(fast.copies, 1);
});

test("G45 rechecks OPS order, keys, finite values, signed zero and getters after the filter", async () => {
  const original = await load(raw),
    fast = await load(await candidate());
  for (const next of [
    () => ({ constructPath: 91, fill: -0 }),
    () => ({ fill: 0, constructPath: 91 }),
    () => ({ constructPath: 91 }),
    () => ({ constructPath: 91, fill: 0, extra: 1 }),
    () => ({ constructPath: 91, fill: Infinity }),
    () => ({ constructPath: 91, fill: "0" }),
    (events) => ({
      constructPath: 92,
      get fill() {
        events.push("late");
        return {
          get x() {
            events.push("nested");
            return 0;
          },
        };
      },
    }),
    () => ({
      constructPath: 91,
      get fill() {
        throw Error("changed");
      },
    }),
    () => null,
    () => [91, 0],
    () => new Uint8Array([91, 0]),
  ]) {
    const setup = (events) => ({
      ops: { constructPath: 91, fill: 0 },
      change() {
        this.ops = next(events);
      },
    });
    const base = await run(original, setup);
    assert.equal(base.result.outcome, "PDF_PINNED_PAGE_REPLAY_NOT_VERIFIED");
    assert.equal(base.result.cancelled, 1);
    assert.deepEqual((await run(fast, setup)).result, base.result);
  }
});

test("G45 preserves ordinary ownership for unusual tables and detects in-place mutations", async () => {
  const original = await load(raw),
    fast = await load(await candidate());
  for (const setup of [
    () => ({ ops: Object.assign(Object.create(null), { constructPath: 91, fill: 5 }) }),
    () => ({ ops: { constructPath: 91, nested: { data: new Uint8Array([1, 2]) } } }),
    () => ({
      ops: new Proxy(
        { constructPath: 91, 1: 1, 2: 2 },
        { ownKeys: () => ["2", "1", "constructPath"] },
      ),
    }),
    () => ({
      ops: { constructPath: 91, fill: 5 },
      change() {
        this.ops.fill++;
      },
    }),
    () => ({
      ops: { constructPath: 91, nested: [1] },
      change() {
        this.ops.nested[0]++;
      },
    }),
  ]) {
    const base = await run(original, setup);
    assert.equal(
      base.result.outcome,
      setup().change ? "PDF_PINNED_PAGE_REPLAY_NOT_VERIFIED" : "ok",
    );
    assert.deepEqual((await run(fast, setup)).result, base.result);
  }
});
