// Astra pinned-replay contracts with public synthetic page objects. No PDF/student data.
import test from "node:test";
import assert from "node:assert/strict";
const modulePath = "../lib/trace/record-extract/pinned-page-replay.ts";
const OPS = { constructPath: 91 };
const source = { fnArray: [91], argsArray: [[22, [[0, 1, 1, 1, 2, 2, 4]], [1, 1, 2, 2]]] };
const viewport = { width: 10, height: 10, transform: [1, 0, 0, -1, 0, 10] };
const options = { canvas: {}, context: {}, operationsFilter: () => true };
function fixture(config = {}) {
  let renders = 0,
    cleanups = 0,
    lists = 0,
    cancels = 0;
  const controller = new AbortController();
  let input;
  const page = {
    objs: new Map(),
    commonObjs: new Map(),
    recordedBBoxes: null,
    cleanup() {
      cleanups++;
      return config.cleanup !== false;
    },
    async getOperatorList() {
      lists++;
      return config.getList ? config.getList() : structuredClone(source);
    },
    render(options) {
      renders++;
      const operatorList = { ...structuredClone(input.source), lastChunk: true };
      const internal = {
        operatorList,
        operatorListIdx: 0,
        objs: page.objs,
        commonObjs: page.commonObjs,
      };
      const task = {
        _internalRenderTask: internal,
        promise: Promise.resolve().then(() => {
          for (let i = 0; i < operatorList.fnArray.length; i++) {
            internal.operatorListIdx = i;
            options.operationsFilter(i);
            internal.operatorListIdx = i + 1;
          }
          if (!config.stale) page.recordedBBoxes = { generation: renders };
        }),
        cancel() {
          assert.equal(this, task);
          cancels++;
        },
      };
      return task;
    },
  };
  input = { page, source, OPS, viewport, signal: controller.signal };
  return {
    page,
    controller,
    input,
    stats: () => ({ renders, cleanups, lists, cancels }),
  };
}
async function create(f) {
  const { createPinnedPageReplay } = await import(modulePath);
  return createPinnedPageReplay(f.input);
}
test("pinned replay refreshes operator cache and fresh bbox generation for every pass", async () => {
  const f = fixture(),
    r = await create(f);
  await r.render(options).promise;
  const first = r.getRecordedBBoxes();
  await r.render(options).promise;
  const second = r.getRecordedBBoxes();
  assert.notEqual(first, second);
  assert.deepEqual(f.stats(), { renders: 2, cleanups: 1, lists: 1, cancels: 0 });
});
test("pinned replay stops when page cleanup cannot complete", async () => {
  const f = fixture({ cleanup: false }),
    r = await create(f);
  await r.render(options).promise;
  await assert.rejects(r.render(options).promise);
  assert.deepEqual(f.stats(), { renders: 1, cleanups: 1, lists: 0, cancels: 0 });
});
test("pinned replay cancellation during fresh list prevents render launch", async () => {
  let resolve;
  const list = new Promise((done) => (resolve = done));
  const f = fixture({ getList: () => list }),
    r = await create(f);
  await r.render(options).promise;
  const pending = r.render(options);
  await Promise.resolve();
  pending.cancel();
  resolve(structuredClone(source));
  await assert.rejects(pending.promise);
  assert.equal(f.stats().renders, 1);
});
test("pinned replay rejects fresh source command changes before rendering", async () => {
  const changed = structuredClone(source);
  changed.argsArray[0][1][0][1] = 9;
  const f = fixture({ getList: () => changed }),
    r = await create(f);
  await r.render(options).promise;
  await assert.rejects(r.render(options).promise);
  assert.equal(f.stats().renders, 1);
});
test("pinned replay cannot reuse a stale bbox proof", async () => {
  const f = fixture({ stale: true }),
    r = await create(f);
  f.page.recordedBBoxes = { old: true };
  await assert.rejects(r.render(options).promise);
  assert.throws(() => r.getRecordedBBoxes());
});
test("pinned replay forwards native cancellation receiver and waits for settlement", async () => {
  const f = fixture(),
    r = await create(f);
  let done;
  f.page.render = function () {
    const task = {
      _internalRenderTask: {
        operatorList: { ...structuredClone(f.input.source), lastChunk: true },
        operatorListIdx: 0,
        objs: f.page.objs,
        commonObjs: f.page.commonObjs,
      },
      promise: new Promise((resolve) => (done = resolve)),
      cancel() {
        assert.equal(this, task);
      },
    };
    return task;
  };
  const pending = r.render(options);
  await Promise.resolve();
  pending.cancel();
  assert.throws(() => r.getRecordedBBoxes());
  assert.throws(() => r.render(options));
  assert.equal(f.stats().cleanups, 0);
  done();
  await assert.rejects(pending.promise);
});

test("path-free replay retains cached image identities without cleanup", async () => {
  const f = fixture();
  const image = { fnArray: [85], argsArray: [["synthetic-image", 64, 64]] };
  f.input.source = image;
  f.page.getOperatorList = async () => structuredClone(image);
  const r = await create(f);
  await r.render(options).promise;
  const first = r.getRecordedBBoxes();
  await r.render(options).promise;
  assert.notEqual(first, r.getRecordedBBoxes());
  assert.equal(f.stats().cleanups, 0);
  assert.equal(f.stats().renders, 2);
});

test("path-free replay still rejects cached image identity changes", async () => {
  const f = fixture();
  f.input.source = { fnArray: [85], argsArray: [["synthetic-image", 64, 64]] };
  f.page.getOperatorList = async () => ({
    fnArray: [85],
    argsArray: [["different-image", 64, 64]],
  });
  const r = await create(f);
  await r.render(options).promise;
  await assert.rejects(r.render(options).promise);
  assert.equal(f.stats().cleanups, 0);
  assert.equal(f.stats().renders, 1);
});
