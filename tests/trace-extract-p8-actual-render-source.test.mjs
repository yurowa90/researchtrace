// Actual DISPLAY source contracts. Public synthetic objects only; no browser/native proof.
import test from "node:test";
import assert from "node:assert/strict";
import { createPinnedPageReplay } from "../lib/trace/record-extract/pinned-page-replay.ts";

const OPS = { constructPath: 91, dependency: 1, paintImageXObject: 85, transform: 12 };
const pathArgs = () => [22, [[0, 1, 1, 1, 2, 2, 4]], [1, 1, 2, 2]];
const canonical = () => ({
  fnArray: [91, 1, 85, 12],
  argsArray: [pathArgs(), ["oplist-image", "g_font"], ["oplist-image", 64, 64], [1, 0, 0, 1, 0, 0]],
});
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
function fixture(drive, configure = () => {}) {
  const source = canonical(),
    ops = { ...OPS };
  const viewport = { width: 10, height: 10, transform: [1, 0, 0, -1, 0, 10] };
  const controller = new AbortController();
  const downstream = [],
    lookups = [],
    calls = [];
  // PDFPageProxy owns stable pools, shared by every InternalRenderTask.
  const objs = new Map();
  const commonObjs = new Map([["g_font", Object.freeze({ publicFont: true })]]);
  let renders = 0,
    cleanups = 0,
    cancels = 0,
    replay;
  const page = {
    recordedBBoxes: null,
    objs,
    commonObjs,
    cleanup() {
      cleanups++;
      objs.clear();
      return true;
    },
    // This OPLIST source deliberately does NOT describe DISPLAY resource names.
    async getOperatorList() {
      return structuredClone(source);
    },
    render(options) {
      const pass = ++renders;
      const full = structuredClone(source);
      const displayID = "display-image-" + pass;
      full.argsArray[1][0] = displayID;
      full.argsArray[2][0] = displayID;
      const operatorList = { fnArray: [], argsArray: [], lastChunk: false };
      const actualResource = Object.freeze({ publicResource: displayID });
      const oplistResource = Object.freeze({ publicResource: "oplist-image" });
      objs.set(displayID, actualResource);
      objs.set("oplist-image", oplistResource);
      const internal = { operatorList, operatorListIdx: 0, objs, commonObjs };
      const task = {
        _internalRenderTask: internal,
        promise: undefined,
        cancel() {
          assert.equal(this, task);
          cancels++;
        },
      };
      const append = (from, to, last = false) => {
        operatorList.fnArray.push(...full.fnArray.slice(from, to));
        operatorList.argsArray.push(...full.argsArray.slice(from, to));
        operatorList.lastChunk = last;
      };
      const step = (index, { unresolved = false, assertResource = false } = {}) => {
        internal.operatorListIdx = index;
        // PDF.js invokes the filter before fetching/executing the current args.
        if (options.operationsFilter(index) !== true) throw Error("FILTER_SKIPPED_OPERATION");
        const list = internal.operatorList;
        const op = list.fnArray[index],
          args = list.argsArray[index];
        if (op === OPS.constructPath) {
          // Model the one documented cache mutation, after the numeric pre-filter read.
          args[1][0] = Object.freeze({ syntheticPathCache: true });
        }
        if (op === OPS.paintImageXObject) {
          const resolvedID = replay.resolveImageID(source.argsArray[index][0]);
          const pool = resolvedID.startsWith("g_") ? commonObjs : objs;
          const directSource = (args[0].startsWith("g_") ? commonObjs : objs).get(args[0]);
          lookups.push(resolvedID);
          calls.push(directSource);
          if (assertResource) assert.equal(pool.get(resolvedID), directSource);
        }
        internal.operatorListIdx = unresolved ? index : index + 1;
      };
      // Rendering starts in a later microtask, after the RenderTask has been returned.
      task.promise = Promise.resolve().then(async () => {
        await drive({
          pass,
          full,
          append,
          step,
          task,
          internal,
          operatorList,
          objs,
          commonObjs,
          source,
          ops,
          viewport,
          controller,
          replay,
          downstream,
          lookups,
        });
        page.recordedBBoxes = { generation: pass };
      });
      return task;
    },
  };
  configure({ source, ops, viewport });
  replay = createPinnedPageReplay({ page, source, OPS: ops, viewport, signal: controller.signal });
  return {
    replay,
    controller,
    downstream,
    lookups,
    calls,
    render: () =>
      replay.render({
        canvas: {},
        context: {},
        operationsFilter(index) {
          downstream.push(index);
          return true;
        },
      }),
    stats: () => ({ renders, cleanups, cancels }),
  };
}
async function rejected(f) {
  await assert.rejects(f.render().promise);
  assert.throws(() => f.replay.resolveImageID("oplist-image"));
  assert.throws(() => f.replay.getRecordedBBoxes());
  assert.throws(() => f.render());
}

test("actual DISPLAY IDs bind direct source identity on both mixed passes", async () => {
  const f = fixture(async ({ append, step }) => {
    append(0, 4, true);
    for (let i = 0; i < 4; i++) step(i, { assertResource: true });
  });
  await f.render().promise;
  const first = f.replay.getRecordedBBoxes();
  await f.render().promise;
  assert.notEqual(first, f.replay.getRecordedBBoxes());
  assert.deepEqual(f.lookups, ["display-image-1", "display-image-2"]);
  assert.equal(f.calls.length, 2);
  assert.equal(f.stats().cleanups, 1);
});

test("streaming accepts a numeric path before its cache mutation and later image chunk", async () => {
  const f = fixture(async ({ append, step, operatorList, downstream }) => {
    append(0, 2);
    step(0);
    assert.equal(operatorList.lastChunk, false);
    assert.deepEqual(downstream, [0]);
    await Promise.resolve();
    append(2, 4, true);
    step(1);
    step(2, { assertResource: true });
    step(3);
  });
  await f.render().promise;
  assert.deepEqual(f.downstream, [0, 1, 2, 3]);
});

test("unresolved image dependency may repeat without repeating observer admission", async () => {
  const f = fixture(async ({ append, step, objs, full }) => {
    append(0, 2);
    step(0);
    const image = objs.get(full.argsArray[2][0]);
    objs.delete(full.argsArray[2][0]);
    step(1, { unresolved: true });
    await Promise.resolve();
    objs.set(full.argsArray[2][0], image);
    append(2, 4, true);
    step(1);
    step(2, { assertResource: true });
    step(3);
  });
  await f.render().promise;
  assert.deepEqual(f.downstream, [0, 1, 2, 3]);
});

test("actual paint repetition and skipped indices are rejected", async () => {
  for (const sequence of [
    [0, 1, 2, 2, 3],
    [0, 2, 3],
  ]) {
    const f = fixture(async ({ append, step }) => {
      append(0, 4, true);
      for (const i of sequence) step(i);
    });
    await rejected(f);
  }
});

test("actual numeric path changes are rejected before downstream admission", async () => {
  const f = fixture(async ({ full, append, step }) => {
    full.argsArray[0][1][0][1] = 9;
    append(0, 4, true);
    for (let i = 0; i < 4; i++) step(i);
  });
  await rejected(f);
  assert.deepEqual(f.downstream, []);
});

test("DISPLAY dependency mismatch and many-to-one resource mapping are rejected", async () => {
  const mismatch = fixture(async ({ full, append, step }) => {
    full.argsArray[1][0] = "different-display";
    append(0, 4, true);
    for (let i = 0; i < 4; i++) step(i);
  });
  await rejected(mismatch);
  const merged = fixture(
    async ({ full, append, step }) => {
      full.argsArray[1][2] = full.argsArray[2][0];
      full.argsArray[4][0] = full.argsArray[2][0];
      append(0, 5, true);
      for (let i = 0; i < 5; i++) step(i);
    },
    ({ source }) => {
      source.argsArray[1].push("second-image");
      source.fnArray.push(OPS.paintImageXObject);
      source.argsArray.push(["second-image", 64, 64]);
    },
  );
  await rejected(merged);
});

test("native resolution requires lastChunk and complete exact operator consumption", async () => {
  for (const mode of ["not-final", "unconsumed-tail", "extra-tail"]) {
    const f = fixture(async ({ full, append, step }) => {
      if (mode === "extra-tail") {
        full.fnArray.push(OPS.transform);
        full.argsArray.push([1, 0, 0, 1, 0, 0]);
      }
      append(0, full.fnArray.length, mode !== "not-final");
      const count = mode === "unconsumed-tail" ? 3 : full.fnArray.length;
      for (let i = 0; i < count; i++) step(i);
    });
    await rejected(f);
  }
});

test("actual operator-list identity replacement is latched even after restoration", async () => {
  const f = fixture(async ({ append, step, internal, operatorList }) => {
    append(0, 4, true);
    step(0);
    internal.operatorList = {
      ...operatorList,
      fnArray: [...operatorList.fnArray],
      argsArray: [...operatorList.argsArray],
    };
    let caught = false;
    try {
      step(1);
    } catch {
      caught = true;
    }
    internal.operatorList = operatorList;
    // Do not let a test assertion manufacture the rejection under test.
    if (!caught) {
      step(2);
      step(3);
      return;
    }
    try {
      step(1);
    } catch {
      /* restored identity must remain failed */
    }
  });
  await rejected(f);
});

test("abort while streaming revokes resource lookup and waits for native settlement", async () => {
  const entered = deferred(),
    gate = deferred();
  const f = fixture(async ({ append, step }) => {
    append(0, 2);
    step(0);
    step(1, { unresolved: true });
    entered.resolve();
    await gate.promise;
  });
  const task = f.render();
  let settled = false;
  const result = task.promise.then(
    () => {
      settled = true;
      return false;
    },
    () => {
      settled = true;
      return true;
    },
  );
  await entered.promise;
  // Dependency-only provisional aliases are not resource access authority.
  let provisionalLookupRejected = false;
  try {
    f.replay.resolveImageID("oplist-image");
  } catch {
    provisionalLookupRejected = true;
  }
  f.controller.abort();
  assert.throws(() => f.replay.resolveImageID("oplist-image"));
  assert.throws(() => f.render());
  await Promise.resolve();
  assert.equal(settled, false);
  assert.equal(f.stats().cancels, 1);
  gate.resolve();
  assert.equal(await result, true);
  assert.throws(() => f.replay.getRecordedBBoxes());
  assert.equal(provisionalLookupRejected, true);
});

// False is a native skip, not a mock exception. Idx updates at chunk end only.
function boundaryProbe({ downstream = () => true, swap } = {}) {
  const source = {
    fnArray: [OPS.transform, OPS.transform],
    argsArray: [
      [1, 0, 0, 1, 0, 0],
      [1, 0, 0, 1, 1, 0],
    ],
  };
  const objs = new Map(),
    commonObjs = new Map();
  const observations = { firstRejected: false, restoredRejected: false, executed: [], cancels: 0 };
  const page = {
    objs,
    commonObjs,
    recordedBBoxes: null,
    cleanup: () => true,
    getOperatorList: async () => structuredClone(source),
    render(options) {
      const operatorList = { ...structuredClone(source), lastChunk: true };
      const internal = { operatorList, operatorListIdx: 0, objs, commonObjs };
      const task = {
        _internalRenderTask: internal,
        cancel() {
          assert.equal(this, task);
          observations.cancels++;
        },
        promise: undefined,
      };
      const execute = (index) => {
        if (options.operationsFilter(index)) observations.executed.push(index);
      };
      task.promise = Promise.resolve().then(() => {
        execute(0);
        if (swap) {
          const restore = swap({ page, task, internal, operatorList });
          try {
            execute(1);
          } catch {
            observations.firstRejected = true;
          }
          restore();
          try {
            execute(1);
          } catch {
            observations.restoredRejected = true;
          }
        } else execute(1);
        internal.operatorListIdx = 2;
        page.recordedBBoxes = {};
      });
      return task;
    },
  };
  const replay = createPinnedPageReplay({
    page,
    source,
    OPS,
    viewport: { width: 10, height: 10, transform: [1, 0, 0, -1, 0, 10] },
    signal: new AbortController().signal,
  });
  return {
    replay,
    observations,
    render: () =>
      replay.render({
        canvas: {},
        context: {},
        operationsFilter: downstream,
      }),
  };
}

test("actual source rejects downstream false instead of approving skipped operations", async () => {
  const f = boundaryProbe({ downstream: (index) => index !== 0 });
  await assert.rejects(f.render().promise);
  assert.deepEqual(f.observations.executed, []);
  assert.throws(() => f.replay.getRecordedBBoxes());
  assert.throws(() => f.render());
});

for (const slot of [
  "task",
  "fnArray",
  "argsArray",
  "page.objs",
  "page.commonObjs",
  "task.objs",
  "task.commonObjs",
]) {
  test("actual source latches " + slot + " identity replacement after restoration", async () => {
    const f = boundaryProbe({
      swap({ page, task, internal, operatorList }) {
        let holder, key, replacement;
        if (slot === "task") {
          holder = task;
          key = "_internalRenderTask";
          replacement = { ...internal };
        } else if (slot === "fnArray" || slot === "argsArray") {
          holder = operatorList;
          key = slot;
          replacement = [...operatorList[slot]];
        } else {
          const [owner, name] = slot.split(".");
          holder = owner === "page" ? page : internal;
          key = name;
          replacement = new Map(holder[key]);
        }
        const original = holder[key];
        holder[key] = replacement;
        return () => {
          holder[key] = original;
        };
      },
    });
    await assert.rejects(f.render().promise);
    assert.equal(f.observations.firstRejected, true);
    assert.equal(f.observations.restoredRejected, true);
    assert.deepEqual(f.observations.executed, [0]);
    assert.equal(f.observations.cancels, 1);
    assert.throws(() => f.replay.getRecordedBBoxes());
    assert.throws(() => f.render());
  });
}
