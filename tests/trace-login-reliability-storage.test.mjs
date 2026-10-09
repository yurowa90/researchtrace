import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { traceHarness } from "./trace-script-harness.mjs";

function meter(h) {
  const c = { open: 0, find: 0 },
    sa = h.context.SpreadsheetApp,
    open = sa.openById;
  sa.openById = (id) => {
    c.open++;
    return open(id);
  };
  for (const b of h.books.values())
    for (const s of b.sheets.values()) {
      const getRange = s.getRange.bind(s);
      s.getRange = (...a) => {
        const r = getRange(...a),
          tf = r.createTextFinder;
        r.createTextFinder = (k) => {
          c.find++;
          return tf(k);
        };
        return r;
      };
    }
  return c;
}
const keys = ["directory", "entry/s1/e1", "entry/s2/e2", "student/s1", "audit/a1"];

test("one tracePost opens the school workbook no more often than a single get, and a commit locates each key once", async () => {
  const h = traceHarness();
  await h.store.commit({
    id: randomUUID(),
    changes: keys.map((key) => ({ key, revision: 0, value: { v: 0 } })),
  });
  const c = meter(h);
  assert.equal(h.send("trace.get", { key: "directory" }).ok, true);
  const single = c.open;
  c.open = 0;
  assert.equal(h.send("trace.getMany", { keys }).ok, true);
  assert.equal(c.open, single, "getMany reopened the workbook per key");
  c.open = 0;
  c.find = 0;
  assert.equal(
    h.send("trace.commit", {
      id: randomUUID(),
      changes: keys.map((key) => ({ key, revision: 1, value: { v: 1 } })),
    }).ok,
    true,
  );
  assert.equal(c.open, single, "commit reopened the workbook per read/put");
  assert.ok(
    c.find <= keys.length + 1,
    "commit searched for a row it had already validated under the lock: " + c.find,
  );
  for (const key of keys) assert.deepEqual((await h.store.get(key)).value, { v: 1 });
  assert.equal(
    h.send("trace.commit", {
      id: randomUUID(),
      changes: [{ key: "directory", revision: 1, value: {} }],
    }).code,
    "CONFLICT",
  );
});

test("handles never outlive a tracePost, including a failed one, and direct traceRead stays uncached", async () => {
  const h = traceHarness(),
    book = h.books.get(h.config.spreadsheetId);
  await h.store.commit({
    id: randomUUID(),
    changes: [{ key: "directory", revision: 0, value: { n: 1 } }],
  });
  assert.equal(
    h.send("trace.commit", {
      id: randomUUID(),
      changes: [{ key: "directory", revision: 0, value: {} }],
    }).code,
    "CONFLICT",
  );
  const docs = book.sheets.get("_trace_documents");
  book.sheets.delete("_trace_documents");
  assert.throws(() => h.context.traceRead(h.config, "directory"), /NOT_CONFIGURED/);
  assert.equal(h.send("trace.get", { key: "directory" }).code, "NOT_CONFIGURED");
  book.sheets.set("_trace_documents", docs);
  assert.equal(
    JSON.stringify(h.context.traceRead(h.config, "directory").value),
    JSON.stringify({ n: 1 }),
  );
});

test("a nested read for another spreadsheet inside tracePost reads that spreadsheet", async () => {
  const h = traceHarness(),
    ctx = h.context;
  const id = JSON.parse(
    ctx.UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/files?fields=id", {
      method: "post",
      payload: JSON.stringify({ name: "other", parents: ["root"] }),
    }).getContentText(),
  ).id;
  ctx.traceInitTables(h.books.get(id));
  const other = { ...h.config, spreadsheetId: id };
  await h.store.commit({
    id: randomUUID(),
    changes: [{ key: "directory", revision: 0, value: { school: "main" } }],
  });
  ctx.traceCommit(other, {
    id: randomUUID(),
    changes: [{ key: "directory", revision: 0, value: { school: "other" } }],
  });
  const dispatch = ctx.traceDispatch;
  let seen;
  ctx.traceDispatch = (c, op, d) => {
    const r = dispatch(c, op, d);
    seen = [r.value, ctx.traceRead(other, "directory").value, ctx.traceRead(c, "directory").value];
    return r;
  };
  try {
    assert.equal(h.send("trace.get", { key: "directory" }).ok, true);
  } finally {
    ctx.traceDispatch = dispatch;
  }
  assert.equal(
    JSON.stringify(seen),
    JSON.stringify([{ school: "main" }, { school: "other" }, { school: "main" }]),
  );
});

test("blob-backed values still pass the private-folder checks on every decode in one request", async () => {
  const h = traceHarness(),
    big = "x".repeat(40000);
  await h.store.commit({
    id: randomUUID(),
    changes: [
      { key: "doc-a", revision: 0, value: { big } },
      { key: "doc-b", revision: 0, value: { big } },
    ],
  });
  assert.equal(h.send("trace.getMany", { keys: ["doc-a", "doc-b"] }).ok, true);
  const cells = h.books.get(h.config.spreadsheetId).getSheetByName("_trace_documents").cells;
  const blobB = cells.find((r) => r?.[0] === "doc-b")[2].slice(6);
  h.files.get(blobB).parent = "records";
  assert.equal(h.send("trace.getMany", { keys: ["doc-a", "doc-b"] }).ok, false);
});

test("a request reuses each sheet handle without reusing decoded values or authorization", async () => {
  const h = traceHarness(),
    book = h.books.get(h.config.spreadsheetId);
  await h.store.commit({
    id: randomUUID(),
    changes: ["directory", "doc-a", "doc-b"].map((key) => ({ key, revision: 0, value: { v: 1 } })),
  });
  const lookups = [],
    get = book.getSheetByName.bind(book);
  book.getSheetByName = (name) => {
    lookups.push(name);
    return get(name);
  };
  assert.equal(h.send("trace.getMany", { keys: ["directory", "doc-a", "doc-b"] }).ok, true);
  assert.deepEqual(lookups, ["_trace_documents"]);
  const sheet = get("_trace_documents");
  sheet.cells.find((row) => row[0] === "directory")[2] = JSON.stringify({ v: 2 });
  assert.deepEqual(h.send("trace.get", { key: "directory" }).data.value, { v: 2 });
  h.files.get(h.config.spreadsheetId).shared = true;
  assert.equal(h.send("trace.get", { key: "directory" }).code, "PRIVATE_STORAGE_REQUIRED");
});

test("commit locates existing changes once after taking the writer lock", async () => {
  const h = traceHarness();
  const requestId = "aaaaaaaa-request-new";
  await h.store.commit({
    id: "aaaaaaaa-request-seed",
    changes: keys.map((key) => ({ key, revision: 0, value: { v: 0 } })),
  });
  const c = meter(h);
  const result = h.send("trace.commit", {
    id: requestId,
    changes: keys.map((key) => ({ key, revision: 1, value: { v: 1 } })),
  });
  assert.equal(result.ok, true);
  assert.equal(c.find, keys.length + 1, "one row search per changed key and durable receipt");
});

test("commit fully decodes guards before any writes, including corrupt or moved overflow values", async () => {
  for (const corruption of ["inline", "overflow-json", "overflow-parent", "overflow-acl"]) {
    const h = traceHarness();
    await h.store.commit({
      id: randomUUID(),
      changes: [
        {
          key: "guard",
          revision: 0,
          value: { big: "x".repeat(corruption === "inline" ? 1 : 40000) },
        },
        { key: "target", revision: 0, value: { n: 1 } },
      ],
    });
    const row = h.books
      .get(h.config.spreadsheetId)
      .sheets.get("_trace_documents")
      .cells.find((row) => row[0] === "guard");
    if (corruption === "inline") row[2] = "{";
    else {
      const file = h.files.get(row[2].slice(6));
      if (corruption === "overflow-json") file.bytes = Buffer.from("{");
      if (corruption === "overflow-parent") file.parent = "records";
      if (corruption === "overflow-acl") file.shared = true;
    }
    const request = {
      id: randomUUID(),
      changes: [
        { key: "guard", revision: 1 },
        { key: "target", revision: 1, value: { n: 2 } },
      ],
    };
    assert.equal(h.send("trace.commit", request).ok, false, corruption);
    assert.deepEqual((await h.store.get("target")).value, { n: 1 });
    assert.equal(
      h.context.traceRead(h.config, request.id, h.context.traceLedger(request.id)).value,
      null,
    );
  }
});

test("guard-only changes, duplicate rejection, CAS, batch failure and lost receipts preserve atomicity", async () => {
  const h = traceHarness();
  await h.store.commit({
    id: randomUUID(),
    changes: [
      { key: "guard", revision: 0, value: { n: 1 } },
      { key: "target", revision: 0, value: { n: 1 } },
    ],
  });
  const request = {
    id: randomUUID(),
    changes: [
      { key: "guard", revision: 1 },
      { key: "target", revision: 1, value: { n: 2 } },
    ],
  };
  h.failBatch();
  assert.equal(h.send("trace.commit", request).ok, false);
  assert.equal((await h.store.get("target")).revision, 1);
  h.loseBatch();
  assert.equal(h.send("trace.commit", request).ok, false);
  assert.equal(h.send("trace.commit", request).ok, true);
  assert.equal((await h.store.get("target")).revision, 2);
  assert.equal((await h.store.get("guard")).revision, 1);
  assert.equal(
    h.send("trace.commit", {
      ...request,
      changes: [{ key: "target", revision: 2, value: { n: 3 } }],
    }).code,
    "INVALID_STATE",
  );
  assert.equal(
    h.send("trace.commit", {
      id: randomUUID(),
      changes: [{ key: "target", revision: 1, value: { n: 3 } }],
    }).code,
    "CONFLICT",
  );
  assert.equal(
    h.send("trace.commit", {
      id: randomUUID(),
      changes: [
        { key: "target", revision: 2 },
        { key: "target", revision: 2, value: null },
      ],
    }).code,
    "INVALID_STATE",
  );
  assert.equal((await h.store.get("target")).revision, 2);
});

test("structural non-read operations see recreated sheets and never cache missing sheet handles", () => {
  const h = traceHarness(),
    ctx = h.context,
    book = h.books.get(h.config.spreadsheetId),
    dispatch = ctx.traceDispatch;
  const seen = [];
  ctx.traceDispatch = (config, op, data) => {
    if (op !== "trace.recovery") return dispatch(config, op, data);
    seen.push(ctx.traceRead(config, "directory").value);
    book.sheets.delete("_trace_documents");
    assert.throws(() => ctx.traceRead(config, "directory"), /NOT_CONFIGURED/);
    ctx.traceInitTables(book);
    seen.push(ctx.traceRead(config, "directory").value);
    return { checked: true };
  };
  assert.equal(h.send("trace.recovery", {}).ok, true);
  assert.deepEqual(seen, [null, null]);
});
