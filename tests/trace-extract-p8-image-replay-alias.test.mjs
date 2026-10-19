// Astra mixed-resource precontracts. Synthetic operator lists only.
import test from "node:test";
import assert from "node:assert/strict";
import { createPinnedPageReplay } from "../lib/trace/record-extract/pinned-page-replay.ts";
const OPS = { constructPath: 91, dependency: 1, paintImageXObject: 85, transform: 12 };
const source = {
  fnArray: [91, 1, 85, 85, 12],
  argsArray: [
    [22, [[0, 1, 1, 1, 2, 2, 4]], [1, 1, 2, 2]],
    ["old", "font"],
    ["old", 64, 64],
    ["old", 64, 64],
    [1, 0, 0, 1, 0, 0],
  ],
};
const options = { canvas: {}, context: {}, operationsFilter: () => true };
function actualTask(page, source, options, afterStep = async () => {}, cancel = () => {}) {
  const operatorList = { ...structuredClone(source), lastChunk: true };
  const internal = {
    operatorList,
    operatorListIdx: 0,
    objs: page.objs,
    commonObjs: page.commonObjs,
  };
  const task = {
    _internalRenderTask: internal,
    promise: Promise.resolve().then(async () => {
      for (let i = 0; i < operatorList.fnArray.length; i++) {
        internal.operatorListIdx = i;
        options.operationsFilter(i);
        await afterStep(i);
        internal.operatorListIdx = i + 1;
      }
      page.recordedBBoxes = {};
    }),
    cancel() {
      assert.equal(this, task);
      cancel();
    },
  };
  return task;
}
function setup(change = () => {}, wait) {
  const fresh = structuredClone(source);
  fresh.argsArray[1][0] = "new";
  fresh.argsArray[2][0] = "new";
  fresh.argsArray[3][0] = "new";
  change(fresh);
  let renders = 0,
    cleanups = 0,
    done,
    cancels = 0;
  const lookedUp = [];
  const controller = new AbortController();
  let replay;
  const page = {
    objs: new Map(),
    commonObjs: new Map(),
    recordedBBoxes: null,
    cleanup() {
      cleanups++;
      return true;
    },
    getOperatorList() {
      return wait === "native" ? Promise.resolve(fresh) : (wait ?? Promise.resolve(fresh));
    },
    render(options) {
      renders++;
      const pass = renders;
      return actualTask(
        page,
        pass === 1 ? source : fresh,
        options,
        async (index) => {
          if (index === 2) {
            lookedUp.push(replay.resolveImageID("old"));
            if (pass === 2 && wait === "native")
              await new Promise((r) => {
                done = r;
              });
          }
        },
        () => {
          cancels++;
        },
      );
    },
  };
  replay = createPinnedPageReplay({
    page,
    source: structuredClone(source),
    OPS,
    viewport: { width: 10, height: 10, transform: [1, 0, 0, -1, 0, 10] },
    signal: controller.signal,
  });
  return {
    replay,
    page,
    controller,
    stats: () => ({ renders, cleanups, cancels, lookedUp }),
    settle: () => done(),
  };
}
test("mixed replay binds fresh image names only during native render", async () => {
  const f = setup();
  assert.equal(typeof f.replay.resolveImageID, "function");
  assert.throws(() => f.replay.resolveImageID("old"));
  await f.replay.render(options).promise;
  const first = f.replay.getRecordedBBoxes();
  assert.throws(() => f.replay.resolveImageID("old"));
  await f.replay.render(options).promise;
  assert.notEqual(first, f.replay.getRecordedBBoxes());
  assert.deepEqual(f.stats(), { renders: 2, cleanups: 1, cancels: 0, lookedUp: ["old", "new"] });
  assert.throws(() => f.replay.resolveImageID("undeclared"));
});
for (const [name, change] of [
  [
    "repeat split",
    (f) => {
      f.argsArray[3][0] = "split";
    },
  ],
  [
    "paint-only rename",
    (f) => {
      f.argsArray[1][0] = "old";
    },
  ],
  [
    "dependency-only rename",
    (f) => {
      f.argsArray[2][0] = f.argsArray[3][0] = "old";
    },
  ],
  [
    "dependency reorder",
    (f) => {
      f.argsArray[1].reverse();
    },
  ],
  [
    "dependency added",
    (f) => {
      f.argsArray[1].push("new");
    },
  ],
  [
    "dependency removed",
    (f) => {
      f.argsArray[1].pop();
    },
  ],
  [
    "font changed",
    (f) => {
      f.argsArray[1][1] = "other-font";
    },
  ],
  [
    "path changed",
    (f) => {
      f.argsArray[0][1][0][1] = 9;
    },
  ],
  [
    "CTM changed",
    (f) => {
      f.argsArray[4][4] = 1;
    },
  ],
  [
    "image width",
    (f) => {
      f.argsArray[2][1] = 63;
    },
  ],
  [
    "image height",
    (f) => {
      f.argsArray[2][2] = 63;
    },
  ],
  [
    "opcode changed",
    (f) => {
      f.fnArray[3] = 12;
    },
  ],
  [
    "extra image argument",
    (f) => {
      f.argsArray[2].push(0);
    },
  ],
])
  test(`mixed replay rejects ${name} atomically`, async () => {
    const f = setup(change);
    await f.replay.render(options).promise;
    await assert.rejects(f.replay.render(options).promise);
    assert.equal(f.stats().renders, 1);
    assert.throws(() => f.replay.resolveImageID("old"));
    assert.throws(() => f.replay.render(options));
  });
test("mixed replay does not publish a mapping while fresh operators are pending", async () => {
  let resolve;
  const f = setup(
    () => {},
    new Promise((r) => {
      resolve = r;
    }),
  );
  await f.replay.render(options).promise;
  const next = f.replay.render(options);
  assert.throws(() => f.replay.resolveImageID("old"));
  f.controller.abort();
  resolve(structuredClone(source));
  await assert.rejects(next.promise);
  assert.equal(f.stats().renders, 1);
});
test("mixed replay cannot merge two canonical image identities", async () => {
  const own = structuredClone(source);
  own.argsArray[3][0] = "other";
  own.argsArray[1].push("other");
  const fresh = structuredClone(own);
  fresh.argsArray[1] = ["new", "font", "new"];
  fresh.argsArray[2][0] = fresh.argsArray[3][0] = "new";
  let renders = 0;
  const page = {
    objs: new Map(),
    commonObjs: new Map(),
    recordedBBoxes: null,
    cleanup: () => true,
    getOperatorList: async () => fresh,
    render(options) {
      renders++;
      return actualTask(page, renders === 1 ? own : fresh, options);
    },
  };
  const r = createPinnedPageReplay({
    page,
    source: own,
    OPS,
    viewport: { width: 10, height: 10, transform: [1, 0, 0, -1, 0, 10] },
    signal: new AbortController().signal,
  });
  assert.equal(typeof r.resolveImageID, "function");
  await r.render(options).promise;
  await assert.rejects(r.render(options).promise);
  assert.equal(renders, 1);
});

test("mixed native cancellation revokes lookup immediately and waits for settlement", async () => {
  const f = setup(() => {}, "native");
  await f.replay.render(options).promise;
  const pending = f.replay.render(options);
  await new Promise(setImmediate);
  assert.equal(f.replay.resolveImageID("old"), "new");
  assert.throws(() => f.replay.resolveImageID("undeclared"));
  f.controller.abort();
  assert.throws(() => f.replay.resolveImageID("old"));
  assert.throws(() => f.replay.render(options));
  assert.equal(f.stats().cancels, 1);
  f.settle();
  await assert.rejects(pending.promise);
});

for (const field of ["source", "OPS", "viewport"])
  test(`mixed lookup latches observed ${field} mutation after restoration`, async () => {
    const originalSource = structuredClone(source),
      ownOPS = { ...OPS };
    const viewport = { width: 10, height: 10, transform: [1, 0, 0, -1, 0, 10] };
    let settle;
    const page = {
      objs: new Map(),
      commonObjs: new Map(),
      recordedBBoxes: null,
      cleanup: () => true,
      getOperatorList: async () => originalSource,
      render(options) {
        return actualTask(page, originalSource, options, async (index) => {
          if (index === 2)
            await new Promise((r) => {
              settle = r;
            });
        });
      },
    };
    const r = createPinnedPageReplay({
      page,
      source: originalSource,
      OPS: ownOPS,
      viewport,
      signal: new AbortController().signal,
    });
    const pending = r.render(options);
    await new Promise(setImmediate);
    assert.equal(r.resolveImageID("old"), "old");
    const target =
      field === "source" ? originalSource.argsArray[4] : field === "OPS" ? ownOPS : viewport;
    const key = field === "source" ? 4 : field === "OPS" ? "transform" : "width";
    const before = target[key];
    target[key] = before + 1;
    let firstRejected = false,
      restoredRejected = false,
      finalRejected = false;
    try {
      r.resolveImageID("old");
    } catch {
      firstRejected = true;
    }
    target[key] = before;
    try {
      r.resolveImageID("old");
    } catch {
      restoredRejected = true;
    }
    settle();
    try {
      await pending.promise;
    } catch {
      finalRejected = true;
    }
    assert.equal(firstRejected, true);
    assert.equal(restoredRejected, true);
    assert.equal(finalRejected, true);
    assert.throws(() => r.getRecordedBBoxes());
  });
