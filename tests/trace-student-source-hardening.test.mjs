import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import vm from "node:vm";
import { sourceFixture, singleFrameStep, fixedClock } from "./trace-student-source-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";

const start = (x, id = randomUUID(), year = 2026) => x.admin({ action: "scan-start", id, year });
const step = (x, id) => x.admin({ action: "scan-step", id });

test("source root and all TRACE resources reject file roots, malformed ancestry and overlap", async () => {
  for (const alter of [
    (x) => (x.source.mimeType = "application/pdf"),
    (x) => (x.source.parents = [x.drive.id, "root"]),
    (x) => (x.source.parents = null),
    (x) => (x.source.parents = "root"),
    (x) => (x.drive.parents = [null]),
    (x) => (x.drive.parent = x.source.id),
    (x) => (x.source.owners = [{ emailAddress: "other@example.test" }]),
    (x) => (x.source.driveId = "synthetic-shared-drive"),
    (x) => (x.drive.mimeType = "application/pdf"),
    (x) => (x.h.files.get("records").parent = x.source.id),
  ]) {
    const x = await sourceFixture();
    alter(x);
    assert.deepEqual(x.admin({ action: "capabilities" }), { available: false });
    assert.throws(() => start(x), /INVALID_STATE|PRIVATE_STORAGE_REQUIRED/);
    assert.equal(x.keys("student-scan/").length, 0);
  }
  const missing = await sourceFixture({ files: 1 });
  missing.drive.omitParents = true;
  assert.deepEqual(missing.admin({ action: "capabilities" }), { available: true, version: 2 });
  missing.scan();
  assert.equal(missing.copy(missing.made[0]).bytes, missing.made[0].bytes.length);
  const workbook = await sourceFixture();
  workbook.h.files.get(workbook.h.config.spreadsheetId).parent = workbook.source.id;
  assert.throws(() => start(workbook), /INVALID_STATE/);
  const empty = await sourceFixture();
  empty.grade.omitEmptyListing = true;
  empty.klass.parent = empty.drive.id;
  assert.equal(empty.scan().status, "complete");
  const h = traceHarness({ studentFiles: false });
  assert.deepEqual(h.send("trace.studentFiles", { action: "capabilities" }), {
    ok: false,
    code: "UNKNOWN_OPERATION",
  });
});

test("scan jobs reject changed root or year and old cancellation preserves a newer state", async () => {
  const x = await sourceFixture({ files: 1 }),
    id = randomUUID();
  start(x, id);
  assert.throws(() => start(x, id, 2027), /CONFLICT/);
  const other = x.drive.createFolder("다른 원본");
  x.h.config.studentSourceFolderId = other.id;
  for (const action of ["scan-start", "scan-step", "scan-status"])
    assert.throws(() => x.admin({ action, id, year: 2026 }), /CONFLICT/);
  x.admin({ action: "scan-cancel", id });
  const newer = randomUUID();
  start(x, newer);
  const before = x.h.context.traceRead(x.h.config, "student-files-state");
  x.admin({ action: "scan-cancel", id });
  assert.deepEqual(x.h.context.traceRead(x.h.config, "student-files-state"), before);
  assert.deepEqual(x.h.context.traceRead(x.h.config, "student-scan/" + id).value.queue, []);
  x.scan(newer);
  assert.deepEqual(x.h.context.traceRead(x.h.config, "student-scan/" + newer).value.queue, []);
});

test("queued or indexed paths reject folder renames and reparenting within the source", async () => {
  for (const alter of [
    (x) => (x.grade.name = "1학년"),
    (x) => (x.klass.name = "4반"),
    (x) => (x.klass.parent = x.source.id),
  ]) {
    const x = await sourceFixture({ files: 1 }),
      id = randomUUID();
    start(x, id);
    singleFrameStep(x, id);
    singleFrameStep(x, id);
    alter(x);
    assert.throws(() => step(x, id), /INVALID_STATE/);
    assert.equal(x.row(x.made[0]).value, null);
  }
  const x = await sourceFixture({ files: 1 });
  x.scan();
  x.grade.name = "1학년";
  assert.throws(() => x.copy(x.made[0]), /INVALID_STATE/);
  assert.equal(x.copies().length, 0);
});

test("depth eight works while oversized scan state never spills names into Drive", async () => {
  const x = await sourceFixture();
  let folder = x.source;
  for (let i = 0; i < 8; i++) folder = folder.createFolder("경로" + i);
  const pdf = x.pdf("20301 가상학생.pdf", folder);
  x.scan();
  assert.equal(x.row(pdf).value.path.length, 8);
  assert.equal(x.copy(pdf).bytes, pdf.bytes.length);
  const wide = await sourceFixture();
  for (let i = 0; i < 25; i++) wide.source.createFolder("가상 폴더".repeat(500) + i);
  const before = wide.snapshot();
  assert.throws(() => wide.scan(), /STORAGE_LIMIT/);
  assert.deepEqual(wide.snapshot(), before);
  assert.equal(
    [...wide.h.files.values()].filter((f) => f.name.startsWith("trace-document-")).length,
    0,
  );
});

test("cached copies recheck source ACL, parent and fingerprint after reading bytes", async () => {
  for (const alter of [
    (x, file) => (file.shared = true),
    (x, file) => (file.parent = x.drive.id),
    (_x, file) => (file.version = "2"),
    (x) => (x.grade.shared = true),
  ]) {
    const x = await sourceFixture({ files: 1 }),
      file = x.made[0];
    x.scan();
    x.copy(file);
    const copy = x.copies()[0],
      read = copy.getBlob,
      row = x.blobRow(x.blobId(file));
    copy.getBlob = function () {
      alter(x, file);
      return read.call(this);
    };
    assert.throws(() => x.copy(file), /PRIVATE_STORAGE_REQUIRED|INVALID_STATE|CONFLICT/);
    assert.deepEqual(x.blobRow(x.blobId(file)), row);
    assert.equal(x.copies().length, 1);
  }
});

test("copy rejects multiple parents, duplicate names, copy restrictions and altered MIME", async () => {
  for (const alter of [
    (x, file) => (file.parents = [x.klass.id, x.drive.id]),
    (_x, file) => (file.canCopy = false),
  ]) {
    const x = await sourceFixture({ files: 1 }),
      file = x.made[0];
    x.scan();
    alter(x, file);
    assert.throws(() => x.copy(file), /INVALID_STATE/);
    assert.equal(x.copies().length, 0);
  }
  for (const alter of [
    (x, copy) => (copy.parents = ["records", x.drive.id]),
    (_x, copy) => (copy.mimeType = "text/plain"),
    (x, copy) => x.h.folders.get("records").createFile({ name: copy.name, data: copy.bytes }),
    (_x, copy) => (copy.owners = [{ emailAddress: "other@example.test" }]),
  ]) {
    const x = await sourceFixture({ files: 1 }),
      file = x.made[0];
    x.scan();
    x.copy(file);
    alter(x, x.copies()[0]);
    assert.throws(() => x.copy(file), /INVALID_STATE|PRIVATE_STORAGE_REQUIRED/);
  }
});

test("copy bytes I/O cannot leave shared or moved copies and records unchecked", async () => {
  for (const alter of [
    (_x, copy) => (copy.shared = true),
    (x, copy) => (copy.parent = x.drive.id),
    (x) => (x.h.files.get("records").parent = null),
    (x) => (x.h.files.get("records").shared = true),
  ]) {
    const x = await sourceFixture({ files: 1 }),
      file = x.made[0];
    x.scan();
    x.copy(file);
    const copy = x.copies()[0],
      read = copy.getBlob;
    copy.getBlob = function () {
      alter(x, copy);
      return read.call(this);
    };
    assert.throws(() => x.copy(file), /PRIVATE_STORAGE_REQUIRED|INVALID_STATE/);
  }
});

test("actual byte limit is checked independently and exactly twenty MiB is accepted", async () => {
  const x = await sourceFixture({ files: 1 }),
    file = x.made[0];
  file.bytes = Buffer.alloc(20 * 1024 * 1024);
  file.bytes.write("%PDF-");
  x.scan();
  assert.equal(x.copy(file).bytes, 20 * 1024 * 1024);
  const spoof = await sourceFixture({ files: 1 }),
    big = spoof.made[0];
  big.bytes = Buffer.alloc(20 * 1024 * 1024 + 1);
  big.bytes.write("%PDF-");
  big.metadataSize = 100;
  spoof.scan();
  assert.throws(() => spoof.copy(big), /STORAGE_LIMIT/);
  assert.equal(spoof.copies().length, 0);
});

test(
  "paged DFS scans nine hundred student folders with bounded durable state",
  { timeout: 60000 },
  async (t) => {
    const x = await sourceFixture();
    t.after(fixedClock(x));
    x.klass.parent = x.drive.id;
    x.grade.parent = x.drive.id;
    for (let grade = 1; grade <= 3; grade++) {
      const g = x.source.createFolder(grade + "학년");
      for (let klass = 1; klass <= 10; klass++) {
        const k = g.createFolder(klass + "반");
        for (let student = 1; student <= 30; student++) {
          const folder = k.createFolder("가상학생" + student);
          x.pdf("20301 가상학생.pdf", folder);
        }
      }
    }
    const before = x.snapshot(),
      id = randomUUID();
    let metadata = 0,
      acl = 0,
      steps = 0,
      listings = 0;
    const meta = x.h.context.traceStudentMeta,
      owner = x.h.context.assertOwnerOnly,
      drive = x.h.context.traceLibraryDrive;
    x.h.context.traceStudentMeta = (fileId) => {
      metadata++;
      return meta(fileId);
    };
    x.h.context.assertOwnerOnly = (...args) => {
      acl++;
      return owner(...args);
    };
    x.h.context.traceLibraryDrive = (path) => {
      if (path.startsWith("?q=")) listings++;
      return drive(path);
    };
    start(x, id);
    let job;
    for (let n = 0; n < 3000; n++) {
      job = step(x, id);
      steps++;
      const durable = x.h.context.traceRead(x.h.config, "student-scan/" + id).value;
      assert.ok(durable.queue.length <= 500);
      assert.ok(JSON.stringify(durable).length <= 30000);
      if (job.status === "complete") break;
    }
    assert.equal(job.status, "complete");
    assert.equal(job.done, 900);
    assert.equal(x.keys("student-source/").length, 900);
    assert.ok(steps < 200);
    t.diagnostic(
      JSON.stringify({
        syntheticScan: true,
        steps,
        metadata,
        acl,
        listings,
        total: metadata + acl + listings,
      }),
    );
    assert.deepEqual(x.snapshot(), before);
    const rows = x.admin({ action: "list" }).rows;
    assert.ok(rows.every((r) => r.year === 2026 && r.path.length === 3 && r.pathIds.length === 3));
  },
);

test("scan child metadata is read once per page and ancestry drift aborts before writing", async () => {
  const x = await sourceFixture({ files: 20 }),
    id = randomUUID();
  start(x, id);
  singleFrameStep(x, id);
  singleFrameStep(x, id);
  const meta = x.h.context.traceStudentMeta,
    counts = new Map();
  x.h.context.traceStudentMeta = (fileId) => {
    counts.set(fileId, (counts.get(fileId) || 0) + 1);
    return meta(fileId);
  };
  assert.equal(step(x, id).done, 20);
  for (const file of x.made) assert.equal(counts.get(file.id), 1);
  assert.ok([...counts.values()].reduce((sum, count) => sum + count, 0) <= 60);
  assert.equal(counts.get(x.source.id), 2, "shared preflight memo plus a fresh post-I/O walk");
  for (const alter of [
    (v) => (v.grade.name = "다른 학년"),
    (v) => (v.grade.shared = true),
    (v) => (v.klass.parent = v.source.id),
  ]) {
    const v = await sourceFixture({ files: 1 }),
      scanId = randomUUID();
    start(v, scanId);
    singleFrameStep(v, scanId);
    singleFrameStep(v, scanId);
    const original = v.h.context.traceStudentMeta;
    v.h.context.traceStudentMeta = (fileId) => {
      const live = original(fileId);
      if (fileId === v.made[0].id) alter(v);
      return live;
    };
    assert.throws(() => step(v, scanId), /INVALID_STATE|PRIVATE_STORAGE_REQUIRED/);
    assert.equal(v.row(v.made[0]).value, null);
  }
});

test("missing source sheet reports unavailable and does not persist scan state", async () => {
  const x = await sourceFixture();
  x.h.books.get(x.h.config.spreadsheetId).sheets.delete("_trace_student_sources");
  assert.deepEqual(x.admin({ action: "capabilities" }), { available: false });
  assert.throws(() => start(x), /NOT_CONFIGURED/);
  assert.equal(x.keys("student-scan/").length, 0);
  assert.equal(x.h.context.traceRead(x.h.config, "student-files-state").value, null);
});

test("same-named ancestor replacements cannot change the context of queued or copied sources", async () => {
  for (const scanned of [false, true]) {
    const x = await sourceFixture({ files: 1 }),
      sameName = x.source.createFolder(x.grade.name),
      id = randomUUID();
    if (scanned) x.scan();
    else {
      start(x, id);
      singleFrameStep(x, id);
      singleFrameStep(x, id);
    }
    x.klass.parent = sameName.id;
    assert.throws(() => (scanned ? x.copy(x.made[0]) : step(x, id)), /INVALID_STATE/);
    assert.equal(x.copies().length, 0);
  }
});

test("capabilities distinguish unavailable configuration from transient Drive failures", async () => {
  for (const code of ["GOOGLE_ERROR", "DRIVE_ACCESS_CHECK_FAILED"]) {
    const x = await sourceFixture(),
      original = x.h.context.traceStudentMeta;
    x.h.context.traceStudentMeta = (id) => {
      if (id === x.source.id) throw Error(code);
      return original(id);
    };
    assert.throws(() => x.admin({ action: "capabilities" }), new RegExp(code));
    assert.equal(x.keys("student-scan/").length, 0);
  }
});

test("older source rows with missing or malformed paths require a new scan", async () => {
  const x = await sourceFixture({ files: 1 }),
    file = x.made[0];
  for (const key of ["path", "pathIds"]) {
    for (const value of [undefined, null, "invalid-array"]) {
      x.scan();
      const row = x.row(file);
      if (value === undefined) delete row.value[key];
      else row.value[key] = value;
      await x.h.store.commit({ id: randomUUID(), changes: [row] });
      assert.throws(() => x.copy(file), /CONFLICT/);
      assert.equal(x.copies().length, 0);
    }
  }
  x.scan();
  assert.equal(x.copy(file).bytes, file.bytes.length);
});

test("empty-folder work is capped by frame budget and request memo is never reused", async (t) => {
  const x = await sourceFixture(),
    id = randomUUID();
  t.after(fixedClock(x));
  x.grade.parent = x.drive.id;
  for (let i = 0; i < 50; i++) x.source.createFolder("빈 폴더" + i);
  start(x, id);
  step(x, id);
  let listings = 0;
  const drive = x.h.context.traceLibraryDrive;
  x.h.context.traceLibraryDrive = (path) => {
    if (path.startsWith("?q=")) listings++;
    return drive(path);
  };
  assert.equal(step(x, id).status, "running");
  assert.equal(listings, 20);
  x.drive.shared = true;
  assert.throws(() => step(x, id), /PRIVATE_STORAGE_REQUIRED/);
});

test("later-frame I/O cannot invalidate an earlier folder before the shared commit", async (t) => {
  const x = await sourceFixture(),
    otherGrade = x.source.createFolder("1학년"),
    otherClass = otherGrade.createFolder("1반"),
    first = x.pdf("20301 가상학생.pdf"),
    second = x.pdf("10101 가상학생.pdf", otherClass),
    id = randomUUID(),
    meta = x.h.context.traceStudentMeta;
  t.after(fixedClock(x));
  start(x, id);
  x.h.context.traceStudentMeta = (fileId) => {
    const live = meta(fileId);
    if (fileId === second.id) x.grade.shared = true;
    return live;
  };
  assert.throws(() => step(x, id), /PRIVATE_STORAGE_REQUIRED/);
  assert.equal(x.row(first).value, null);
  assert.equal(x.row(second).value, null);
  assert.equal(x.admin({ action: "scan-status", id }).done, 0);
});

test("missing source HTTP metadata is unavailable while throttling and server errors remain retryable", async () => {
  const missing = await sourceFixture();
  missing.h.files.delete(missing.source.id);
  assert.deepEqual(missing.admin({ action: "capabilities" }), { available: false });
  assert.throws(
    () => start(missing),
    (error) => error.message === "MISSING_FILE",
  );
  assert.equal(missing.keys("student-scan/").length, 0);
  for (const status of [429, 500, 503]) {
    const x = await sourceFixture(),
      fetch = x.h.context.UrlFetchApp.fetch;
    x.h.context.UrlFetchApp.fetch = (url, options) => {
      if (url.includes("/files/" + x.source.id + "?"))
        return { getResponseCode: () => status, getContentText: () => "synthetic error body" };
      return fetch(url, options);
    };
    assert.throws(() => x.admin({ action: "capabilities" }), /GOOGLE_ERROR/);
  }
});

test("corrupted durable queue rejects before traversal instead of spinning past a VM bound", async (t) => {
  const x = await sourceFixture(),
    id = randomUUID();
  t.after(fixedClock(x));
  start(x, id);
  x.h.context.queueConfig = x.h.config;
  x.h.context.queueJobId = id;
  const validFrame = x.h.context.traceRead(x.h.config, "student-scan/" + id).value.queue[0],
    meta = x.h.context.traceStudentMeta;
  let metadata = 0;
  x.h.context.traceStudentMeta = (fileId) => {
    metadata++;
    return meta(fileId);
  };
  for (const queue of [
    [null],
    null,
    false,
    0,
    "",
    42,
    "invalid",
    {},
    [false],
    [0],
    [""],
    [42],
    ["invalid"],
    [{}],
    [[]],
    [null, validFrame],
  ]) {
    const row = x.h.context.traceRead(x.h.config, "student-scan/" + id);
    row.value.queue = queue;
    await x.h.store.commit({ id: randomUUID(), changes: [row] });
    const revision = x.h.context.traceRead(x.h.config, row.key).revision;
    assert.throws(
      () =>
        vm.runInContext(
          'traceStudentScan(queueConfig,{action:"scan-step",id:queueJobId})',
          x.h.context,
          { timeout: 100 },
        ),
      (error) => error.message === "INVALID_STATE",
    );
    assert.equal(metadata, 0, "damaged queue must reject before Drive metadata I/O");
    assert.equal(x.h.context.traceRead(x.h.config, row.key).revision, revision);
  }
});

test("deadline expiry stops another frame and leaves queued work for the next step", async (t) => {
  const x = await sourceFixture({ files: 1 }),
    id = randomUUID();
  t.after(fixedClock(x));
  start(x, id);
  assert.equal(singleFrameStep(x, id).done, 0);
  const job = x.h.context.traceRead(x.h.config, "student-scan/" + id).value;
  assert.equal(job.queue.at(-1).id, x.grade.id);
  assert.equal(x.row(x.made[0]).value, null);
  assert.equal(step(x, id).done, 1);
});

const sheetSnapshot = (x) =>
  structuredClone(
    [...x.h.books.values()].flatMap((book) =>
      [...book.sheets.values()].map((sheet) => sheet.cells),
    ),
  );

test("invalid HTTP 200 student metadata fails explicitly without state or source writes", async (t) => {
  const cases = [
    ["null", () => "null"],
    ["boolean", () => "true"],
    ["number", () => "7"],
    ["string", () => '"synthetic"'],
    ["array", () => "[]"],
    ["empty object", () => "{}"],
    ["missing ID", (good) => JSON.stringify({ ...good, id: undefined })],
    ["null ID", (good) => JSON.stringify({ ...good, id: null })],
    ["numeric ID", (good) => JSON.stringify({ ...good, id: 42 })],
    ["empty ID", (good) => JSON.stringify({ ...good, id: "" })],
    ["invalid ID", (good) => JSON.stringify({ ...good, id: "../synthetic" })],
    ["different ID", (good) => JSON.stringify({ ...good, id: "different-valid-id" })],
    ["malformed JSON", () => "{not-json"],
  ];
  for (const [label, body] of cases) {
    await t.test(label, async () => {
      const x = await sourceFixture({ files: 1 }),
        id = randomUUID();
      start(x, id);
      const good = x.h.context.traceStudentMeta(x.source.id),
        text = body(good),
        before = sheetSnapshot(x),
        sourceBefore = x.snapshot(),
        fetch = x.h.context.UrlFetchApp.fetch;
      let batches = 0;
      x.h.context.UrlFetchApp.fetch = (url, options) => {
        if (options.method === "post" && url.endsWith(":batchUpdate")) batches++;
        if (url.includes("/files/" + x.source.id + "?"))
          return { getResponseCode: () => 200, getContentText: () => text };
        return fetch(url, options);
      };
      assert.throws(
        () => x.h.context.traceStudentMeta(x.source.id),
        (error) => error.message === "INVALID_STATE",
      );
      assert.deepEqual(x.admin({ action: "capabilities" }), {
        available: false,
        activeScan: { id, year: 2026, status: "running", stage: "scan", done: 0, canResume: false },
      });
      assert.throws(
        () => start(x),
        (error) => error.message === "INVALID_STATE",
      );
      assert.throws(
        () => step(x, id),
        (error) => error.message === "INVALID_STATE",
      );
      assert.equal(batches, 0);
      assert.deepEqual(sheetSnapshot(x), before);
      assert.deepEqual(x.snapshot(), sourceBefore);
    });
  }
});

test("invalid running scan counters reject before Drive or batch writes and remain cancellable", async (t) => {
  const invalid = [undefined, null, "2", 1.5, -1, Number.MAX_SAFE_INTEGER + 1];
  for (const stage of ["scan", "mark"]) {
    for (const field of ["done", "markRow"]) {
      const values = field === "markRow" ? [...invalid, 0, 1] : invalid;
      for (const [index, value] of values.entries()) {
        await t.test(stage + "/" + field + "/" + index, async () => {
          const x = await sourceFixture({ files: 1 }),
            id = randomUUID();
          start(x, id);
          const row = x.h.context.traceRead(x.h.config, "student-scan/" + id);
          row.value.stage = stage;
          if (stage === "mark") row.value.queue = [];
          if (value === undefined) delete row.value[field];
          else row.value[field] = value;
          await x.h.store.commit({ id: randomUUID(), changes: [row] });
          const before = sheetSnapshot(x),
            sourceBefore = x.snapshot(),
            meta = x.h.context.traceStudentMeta,
            fetch = x.h.context.UrlFetchApp.fetch;
          let metadata = 0,
            batches = 0;
          x.h.context.traceStudentMeta = (fileId) => {
            metadata++;
            return meta(fileId);
          };
          x.h.context.UrlFetchApp.fetch = (url, options) => {
            if (options.method === "post" && url.endsWith(":batchUpdate")) batches++;
            return fetch(url, options);
          };
          assert.throws(
            () => step(x, id),
            (error) => error.message === "INVALID_STATE",
          );
          assert.equal(metadata, 0);
          assert.equal(batches, 0);
          assert.deepEqual(sheetSnapshot(x), before);
          assert.deepEqual(x.snapshot(), sourceBefore);
          assert.equal(x.admin({ action: "scan-cancel", id }).status, "cancelled");
        });
      }
    }
  }
});

test("invalid running scan stage rejects before Drive lookup and remains cancellable", async (t) => {
  for (const [index, stage] of [undefined, null, "invalid-stage", 7].entries()) {
    await t.test(String(index), async () => {
      const x = await sourceFixture(),
        id = randomUUID();
      start(x, id);
      const row = x.h.context.traceRead(x.h.config, "student-scan/" + id);
      if (stage === undefined) delete row.value.stage;
      else row.value.stage = stage;
      await x.h.store.commit({ id: randomUUID(), changes: [row] });
      const before = sheetSnapshot(x),
        meta = x.h.context.traceStudentMeta;
      let metadata = 0;
      x.h.context.traceStudentMeta = (fileId) => {
        metadata++;
        return meta(fileId);
      };
      assert.throws(
        () => step(x, id),
        (error) => error.message === "INVALID_STATE",
      );
      assert.equal(metadata, 0);
      assert.deepEqual(sheetSnapshot(x), before);
      assert.equal(x.admin({ action: "scan-cancel", id }).status, "cancelled");
    });
  }
});

test("valid integer counters still complete the mark phase and mark prior sources absent", async () => {
  const x = await sourceFixture({ files: 3 }),
    id = randomUUID();
  x.scan();
  start(x, id);
  const row = x.h.context.traceRead(x.h.config, "student-scan/" + id);
  row.value.stage = "mark";
  row.value.queue = [];
  row.value.done = 0;
  row.value.markRow = 2;
  await x.h.store.commit({ id: randomUUID(), changes: [row] });
  assert.equal(step(x, id).status, "complete");
  assert.ok(x.made.every((file) => x.row(file).value.present === false));
});
