import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sourceFixture, singleFrameStep } from "./trace-student-source-fixture.mjs";
import { checkGoogleConfig } from "../scripts/check-school-settings.mjs";
import { preparePackage } from "../scripts/prepare-school-package.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url)),
  T = { timeout: 60000 },
  start = (x, id = randomUUID()) => x.admin({ action: "scan-start", id, year: 2026 }),
  step = (x, id) => x.admin({ action: "scan-step", id });

test(
  "capabilities need a private configured root outside TRACE that never contains TRACE",
  T,
  async () => {
    const x = await sourceFixture({ configure: false });
    assert.deepEqual(x.admin({ action: "capabilities" }), { available: false });
    const inside = x.h.folders.get("records").createFolder("inside");
    for (const id of [inside.id, "root", "records", x.drive.id]) {
      x.h.config.studentSourceFolderId = id;
      assert.deepEqual(x.admin({ action: "capabilities" }), { available: false });
      assert.throws(() => start(x), /INVALID_STATE/);
    }
    x.h.config.studentSourceFolderId = x.source.id;
    assert.deepEqual(x.admin({ action: "capabilities" }), { available: true, version: 2 });
    x.drive.shared = true;
    assert.deepEqual(x.admin({ action: "capabilities" }), { available: false });
    assert.throws(() => start(x), /PRIVATE_STORAGE_REQUIRED/);
    x.drive.shared = false;
    x.source.trashed = true;
    assert.deepEqual(x.admin({ action: "capabilities" }), { available: false });
    x.source.trashed = false;
    x.h.context.traceStudentFiles = undefined;
    assert.throws(() => x.admin({ action: "capabilities" }), /UNKNOWN_OPERATION/);
  },
);

test(
  "only the current active admin may act; maintenance blocks scan and copy writes",
  T,
  async () => {
    const x = await sourceFixture({ files: 1 }),
      file = x.made[0],
      id = randomUUID();
    for (const data of [
      { action: "capabilities" },
      { action: "list" },
      { action: "scan-start", id, year: 2026 },
      { action: "scan-status", id },
      { action: "copy", sourceId: file.id, fingerprint: "A".repeat(43) },
    ]) {
      assert.throws(() => x.call(x.t.account, data), /FORBIDDEN/);
      assert.throws(() => x.call(x.s.account, data), /FORBIDDEN/);
    }
    const stale = { id: x.f.admin.id, credentialVersion: x.f.admin.credentialVersion + 1 };
    assert.throws(() => x.call(stale, { action: "list" }), /FORBIDDEN/);
    x.scan();
    const running = randomUUID();
    start(x, running);
    await x.f.service.write(x.f.admin.id, randomUUID(), "maintenance", { enabled: true });
    assert.throws(() => start(x), /CONFLICT/);
    assert.throws(() => step(x, running), /CONFLICT/);
    assert.throws(() => x.copy(file), /CONFLICT/);
    assert.equal(x.copies().length, 0);
    assert.equal(x.admin({ action: "list" }).rows.length, 1);
    const account = x.h.context.traceRead(x.h.config, "account/" + x.f.admin.id);
    await x.h.store.commit({
      id: randomUUID(),
      changes: [
        {
          key: account.key,
          revision: account.revision,
          value: { ...account.value, active: false },
        },
      ],
    });
    assert.throws(() => x.admin({ action: "list" }), /FORBIDDEN/);
  },
);

test(
  "scan pages at most 20 files per step, records path segments, skips shortcuts and native docs, marks absence",
  T,
  async () => {
    const x = await sourceFixture({ files: 45 }),
      shortcut = x.pdf("20399 가상학생.pdf"),
      native = x.pdf("20398 가상학생");
    shortcut.mimeType = "application/vnd.google-apps.shortcut";
    native.mimeType = "application/vnd.google-apps.document";
    const before = x.snapshot(),
      id = randomUUID();
    assert.deepEqual(start(x, id), { id, status: "running", stage: "scan", year: 2026, done: 0 });
    assert.deepEqual(x.snapshot(), before);
    let job,
      done = 0;
    for (let i = 0; i < 100; i++) {
      job = step(x, id);
      assert.ok(job.done - done <= 20, "more than one page per step");
      done = job.done;
      if (job.status === "complete") break;
    }
    assert.deepEqual([job.status, job.done], ["complete", 45]);
    assert.deepEqual(x.snapshot(), before);
    assert.equal(x.keys("student-source/").length, 45);
    const sheet = x.h.books.get(x.h.config.spreadsheetId).getSheetByName("_trace_student_sources");
    assert.ok(sheet.cells.some((c) => String(c?.[0]).startsWith("student-source/")));
    for (const file of x.made) {
      const value = x.row(file).value;
      assert.deepEqual(
        [value.path, value.rootId, value.scanId, value.present, value.parentId],
        [["2학년", "3반"], x.source.id, id, true, x.klass.id],
      );
      assert.match(value.fingerprint, /^[A-Za-z0-9_-]{43}$/);
    }
    assert.equal(x.row(shortcut).value, null);
    assert.equal(x.row(native).value, null);
    assert.equal(x.admin({ action: "scan-status", id }).status, "complete");
    x.made[0].trashed = true;
    x.made[1].parent = x.drive.id;
    x.scan();
    assert.deepEqual(
      x.made.slice(0, 3).map((f) => x.row(f).value.present),
      [false, false, true],
    );
    assert.equal(x.keys("student-source/").length, 45);
  },
);

test(
  "lost step replies converge without duplicate rows; cancel freezes the job and frees the scanner",
  T,
  async () => {
    const x = await sourceFixture({ files: 25 }),
      id = randomUUID();
    assert.throws(
      () => x.admin({ action: "scan-start", id: "bad id", year: 2026 }),
      /INVALID_STATE/,
    );
    assert.throws(() => x.admin({ action: "scan-start", id, year: 1999 }), /INVALID_STATE/);
    start(x, id);
    assert.throws(() => start(x), /CONFLICT/);
    assert.equal(start(x, id).id, id);
    let job = x.admin({ action: "scan-status", id });
    for (let i = 0; i < 100 && job.status !== "complete"; i++) {
      x.h.loseBatch();
      assert.throws(() => step(x, id));
      job = x.admin({ action: "scan-status", id });
      if (job.status !== "complete") job = step(x, id);
    }
    assert.equal(job.status, "complete");
    const keys = x.keys("student-source/");
    assert.deepEqual([keys.length, new Set(keys).size], [25, 25]);
    const second = randomUUID();
    start(x, second);
    step(x, second);
    assert.equal(x.admin({ action: "scan-cancel", id: second }).status, "cancelled");
    const revision = x.h.context.traceRead(x.h.config, "student-scan/" + second).revision;
    assert.equal(step(x, second).status, "cancelled");
    assert.equal(x.h.context.traceRead(x.h.config, "student-scan/" + second).revision, revision);
    assert.equal(start(x).status, "running");
  },
);

test(
  "traversal fails closed on shared ancestors or files, cycles, moved queued folders and depth; large fanout completes",
  T,
  async () => {
    for (const target of ["grade", "file"]) {
      const x = await sourceFixture({ files: 2 });
      (target === "grade" ? x.grade : x.made[0]).shared = true;
      assert.throws(() => x.scan(), /PRIVATE_STORAGE_REQUIRED/);
      assert.equal(x.row(x.made[1]).value, null);
    }
    for (const [steps, move] of [
      [1, (x) => (x.grade.parent = x.klass.id)],
      [2, (x) => (x.klass.parent = x.drive.id)],
    ]) {
      const x = await sourceFixture({ files: 2 }),
        id = randomUUID();
      start(x, id);
      for (let i = 0; i < steps; i++) singleFrameStep(x, id);
      move(x);
      assert.throws(() => step(x, id), /INVALID_STATE/);
      assert.equal(x.row(x.made[0]).value, null);
    }
    const deep = await sourceFixture();
    let folder = deep.source;
    for (let i = 0; i < 9; i++) folder = folder.createFolder("단계" + i);
    deep.pdf("20301 가상학생.pdf", folder);
    assert.throws(() => deep.scan(), /INVALID_STATE/);
    const wide = await sourceFixture();
    for (let i = 0; i < 501; i++) wide.source.createFolder("폴더" + i);
    // A fanout limit caused ordinary large folder trees to stall. Depth-first,
    // paginated traversal must finish while keeping each job below its size cap.
    const wideId = randomUUID();
    start(wide, wideId);
    let wideJob;
    for (let i = 0; i < 800; i++) {
      wideJob = step(wide, wideId);
      if (wideJob.status === "complete") break;
    }
    assert.equal(wideJob.status, "complete");
  },
);

test("jobs, list and copy stay bound to the root stored at scan start", T, async () => {
  const x = await sourceFixture({ files: 2 }),
    other = x.drive.createFolder("다른 원본"),
    stray = x.pdf("20302 가상학생.pdf", other),
    running = randomUUID();
  x.scan();
  start(x, running);
  x.h.config.studentSourceFolderId = other.id;
  assert.throws(() => step(x, running), /CONFLICT/);
  assert.equal(x.admin({ action: "scan-cancel", id: running }).status, "cancelled");
  assert.throws(() => x.copy(x.made[0]), /CONFLICT/);
  assert.equal(x.copies().length, 0);
  assert.deepEqual(x.admin({ action: "list" }).rows, []);
  x.scan();
  assert.deepEqual(
    x.admin({ action: "list" }).rows.map((r) => [r.id, r.rootId, r.path]),
    [[stray.id, other.id, []]],
  );
  assert.equal(x.row(x.made[0]).value.present, true);
});

test("admin list pages source rows by cursor without taking the writer lock", T, async () => {
  const x = await sourceFixture({ files: 45 }),
    lock = x.h.context.LockService.getScriptLock;
  x.scan();
  x.h.context.LockService.getScriptLock = () => ({
    waitLock() {
      throw Error("writer busy");
    },
    hasLock: () => false,
    releaseLock() {},
  });
  try {
    const seen = [];
    let page = x.admin({ action: "list" });
    for (let i = 0; i < 10; i++) {
      assert.ok(page.rows.length <= 25);
      seen.push(...page.rows);
      if (!page.nextCursor) break;
      assert.ok(Number.isSafeInteger(page.nextCursor) && page.nextCursor >= 2);
      page = x.admin({ action: "list", cursor: page.nextCursor });
    }
    assert.equal(page.nextCursor, null);
    assert.equal(seen.length, 45);
    assert.deepEqual(new Set(seen.map((r) => r.id)), new Set(x.made.map((f) => f.id)));
    assert.ok(seen.every((r) => r.path.join("/") === "2학년/3반" && r.present === true));
    assert.deepEqual(x.admin({ action: "capabilities" }), { available: true, version: 2 });
    assert.throws(() => start(x));
    assert.throws(() => x.copy(x.made[0]));
  } finally {
    x.h.context.LockService.getScriptLock = lock;
  }
  assert.throws(() => x.admin({ action: "list", cursor: 1 }), /INVALID_STATE/);
});

test(
  "copy makes one deterministic private original that survives a lost reply; putBlob is unchanged",
  T,
  async () => {
    const x = await sourceFixture({ files: 1 }),
      [source] = x.made;
    x.scan();
    const before = x.snapshot(),
      id = x.blobId(source),
      expected = {
        id,
        sha256: createHash("sha256").update(source.bytes).digest("base64url"),
        bytes: source.bytes.length,
      };
    x.h.loseBatch();
    assert.throws(() => x.copy(source));
    assert.deepEqual(x.copy(source), expected);
    assert.deepEqual(x.copy(source), expected);
    const [copy] = x.copies();
    assert.deepEqual(
      [x.copies().length, copy.name, copy.parent, copy.shared],
      [1, "trace-original-" + id, "records", false],
    );
    assert.deepEqual(x.blobRow(id), {
      driveId: copy.id,
      sha256: expected.sha256,
      size: expected.bytes,
    });
    assert.deepEqual(Buffer.from(await x.h.store.getBlob(id)), source.bytes);
    assert.deepEqual(x.snapshot(), before);
    const legacy = randomUUID(),
      bytes = new Uint8Array(Buffer.from("%PDF-legacy-synthetic"));
    await x.h.store.putBlob(legacy, bytes);
    assert.deepEqual(Buffer.from(await x.h.store.getBlob(legacy)), Buffer.from(bytes));
    await assert.rejects(() => x.h.store.putBlob(id, bytes), /INVALID_STATE/);
    assert.equal(x.copies().filter((c) => c.name === "trace-original-" + id).length, 1);
  },
);

test(
  "copy rejects stale, historical, moved, shared, non-PDF or oversized sources before side effects",
  T,
  async () => {
    const x = await sourceFixture({ files: 5 }),
      [stale, trashed, moved, shared, fresh] = x.made,
      historical = x.pdf("20321 가상학생.pdf"),
      notPdf = x.pdf("20322 가상학생.pdf", x.klass, "plain synthetic text"),
      text = x.pdf("20323 가상학생.pdf"),
      large = x.pdf(
        "20324 가상학생.pdf",
        x.klass,
        Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(20 * 1024 * 1024)]),
      ),
      records = x.h.files.get("records");
    text.mimeType = "text/plain";
    x.scan();
    historical.trashed = true;
    x.scan();
    historical.trashed = false;
    const reject = (file, pattern, fingerprint = x.row(file).value.fingerprint) => {
      const size = x.h.files.size;
      assert.throws(() => x.admin({ action: "copy", sourceId: file.id, fingerprint }), pattern);
      assert.equal(x.h.files.size, size);
      assert.equal(x.copies().length, 0);
      assert.equal(x.blobRow(x.blobId(file)), null);
    };
    reject(stale, /CONFLICT/, "A".repeat(43));
    reject(historical, /CONFLICT/);
    stale.version = "2";
    reject(stale, /CONFLICT/);
    trashed.trashed = true;
    reject(trashed, /CONFLICT/);
    moved.parent = x.drive.id;
    reject(moved, /CONFLICT|INVALID_STATE/);
    shared.shared = true;
    reject(shared, /PRIVATE_STORAGE_REQUIRED/);
    reject(notPdf, /INVALID_STATE/);
    reject(text, /INVALID_STATE/);
    reject(large, /STORAGE_LIMIT/);
    for (const [target, key, value, pattern] of [
      [x.grade, "shared", true, /PRIVATE_STORAGE_REQUIRED/],
      [records, "shared", true, /PRIVATE_STORAGE_REQUIRED/],
      [records, "parent", null, /INVALID_STATE/],
    ]) {
      const prior = target[key];
      target[key] = value;
      reject(fresh, pattern);
      target[key] = prior;
    }
    assert.equal(x.copy(fresh).bytes, fresh.bytes.length);
  },
);

test(
  "copy checks reused copies and rechecks the source afterwards without deleting orphans",
  T,
  async () => {
    const x = await sourceFixture({ files: 2 }),
      [racing, decoy] = x.made,
      makeCopy = racing.makeCopy;
    x.scan();
    racing.makeCopy = function (...args) {
      const made = makeCopy.apply(this, args);
      racing.version = "2";
      return made;
    };
    assert.throws(() => x.copy(racing), /CONFLICT/);
    assert.equal(x.blobRow(x.blobId(racing)), null);
    assert.deepEqual(
      x.copies().map((c) => c.name),
      ["trace-original-" + x.blobId(racing)],
    );
    const id = x.blobId(decoy),
      planted = x.h.folders
        .get("records")
        .createFile({ name: "trace-original-" + id, data: Buffer.from("%PDF-other") });
    assert.throws(() => x.copy(decoy), /HASH_MISMATCH/);
    planted.shared = true;
    assert.throws(() => x.copy(decoy), /PRIVATE_STORAGE_REQUIRED/);
    assert.equal(x.blobRow(id), null);
    assert.equal(x.copies().length, 2);
  },
);

test("failures expose only fixed codes and no source details reach console", T, async () => {
  const x = await sourceFixture({ files: 2 }),
    logs = [];
  x.h.context.console = Object.fromEntries(
    ["log", "info", "warn", "error", "debug"].map((k) => [
      k,
      (...a) => logs.push(a.map(String).join(" ")),
    ]),
  );
  x.scan();
  x.made[0].version = "9";
  const reply = x.h.send("trace.studentFiles", {
    action: "copy",
    sourceId: x.made[0].id,
    fingerprint: x.row(x.made[0]).value.fingerprint,
    actorId: x.f.admin.id,
    version: x.f.admin.credentialVersion,
  });
  assert.deepEqual(reply, { ok: false, code: "CONFLICT" });
  x.made[1].shared = true;
  assert.throws(() => x.scan(), /PRIVATE_STORAGE_REQUIRED/);
  const text = logs.join(" ");
  assert.ok(!text.includes("가상학생") && !text.includes("원본") && !text.includes(x.source.id));
});

test("optional studentSourceFolderId is validated and the package ships six files", T, async () => {
  const id = () => randomUUID(),
    config = {
      folderId: id(),
      ownerEmail: "drive-owner@example.test",
      secret: randomBytes(32).toString("base64url"),
      spreadsheetId: id(),
      recordsFolderId: id(),
      referencesFolderId: id(),
      resultsFolderId: id(),
      backupsFolderId: id(),
    };
  assert.deepEqual(checkGoogleConfig(config), []);
  const valid = { ...config, studentSourceFolderId: id() };
  assert.deepEqual(checkGoogleConfig(valid), []);
  for (const bad of [
    "",
    "short",
    "../folder-outside-root",
    "replace-with-source-folder",
    config.folderId,
    config.recordsFolderId,
    config.spreadsheetId,
    config.backupsFolderId,
  ])
    assert.ok(
      checkGoogleConfig({ ...config, studentSourceFolderId: bad }).includes(
        "studentSourceFolderId",
      ),
      bad,
    );
  const parent = resolve(repo, "work/student-source-test-" + randomUUID());
  await mkdir(parent, { recursive: true, mode: 0o700 });
  try {
    const manifest = await preparePackage(valid, resolve(parent, "package"));
    assert.deepEqual(manifest.files.map((f) => f.name).sort(), [
      "Code.gs",
      "SchoolBackup.gs",
      "SchoolLibrary.gs",
      "SchoolStore.gs",
      "SchoolStudentFiles.gs",
      "appsscript.json",
    ]);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
