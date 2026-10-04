import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hash } from "../lib/trace/crypto.ts";
import {
  ready,
  auditPrefix,
  sheetSnapshot,
  backupCandidate,
} from "./trace-student-import-helper.mjs";

const rejected = (run, status = 409, code) =>
  assert.rejects(
    run,
    (e) =>
      (e.status === status || (status === 400 && e.name === "ZodError")) &&
      (code === undefined || e.code === code),
  );
const importFile = (x, input = x.input()) => x.svc.importDriveFile(x.adminAcc, input);
const detach = (x, attachment, extra = {}) => ({
  requestId: randomUUID(),
  studentId: x.st.student.id,
  fileId: attachment.id,
  ...extra,
});

test("exact import attaches verified copied bytes and an atomic canonical audit receipt", async () => {
  const x = await ready(),
    req = x.input();
  const commits = [],
    finalize = x.h.store.finalizeStudentFile;
  x.h.store.finalizeStudentFile = async (actor, input) => {
    commits.push(input);
    return finalize(actor, input);
  };
  const priorState = await x.h.store.get("student-files-state");
  const result = await importFile(x, req);
  assert.equal(result.saved, true);
  assert.equal(result.fileId, await hash("student-link/" + x.adminAcc.id + "/" + req.requestId));
  const [file] = await x.attachments();
  assert.equal(file.id, result.fileId);
  assert.equal(file.blobId, x.blobId(x.made[0]));
  assert.equal(file.contentType, "application/pdf");
  assert.deepEqual(
    await x.svc.file(x.t.account, x.st.student.id, file.id).catch((e) => e.status),
    404,
  );
  assert.equal(file.source.fileId, req.sourceId);
  assert.equal(file.source.fingerprint, req.fingerprint);
  assert.equal(x.row(x.made[0]).value.imported.studentId, req.studentId);
  assert.equal(x.row(x.made[0]).value.imported.fileId, file.id);
  assert.equal(commits.length, 1);
  const keys = commits[0].changes.map((c) => c.key);
  for (const key of [
    "student/" + req.studentId,
    "student-source/" + req.sourceId,
    "student-files-state",
  ])
    assert.ok(keys.includes(key));
  const auditKey = auditPrefix + x.adminAcc.id + "/" + req.requestId;
  assert.ok(keys.includes(auditKey));
  const receipt = await x.h.store.get(auditKey);
  assert.equal(typeof receipt.value.digest, "string");
  assert.deepEqual(receipt.value.result, result);
  assert.equal((await x.h.store.get("student-files-state")).revision, priorState.revision + 1);
  assert.equal(x.copies().length, 1);
  assert.match(file.name, /2026/);
  assert.ok(!file.name.includes("가상학생"));
});

for (const [label, mutate] of [
  [
    "name mismatch",
    (x) => {
      x.made[0].name = "20301 다른가상이름.pdf";
    },
  ],
  [
    "folder mismatch",
    (x) => {
      x.klass.name = "4반";
    },
  ],
  [
    "duplicate on a later list page",
    (x) => {
      for (let i = 0; i < 105; i++) x.pdf(`209${String(i + 1).padStart(2, "0")} 채움${i}.pdf`);
      x.pdf("20301 가상학생1.pdf");
    },
  ],
])
  test("server exact classification rejects " + label, async () => {
    const x = await ready();
    mutate(x);
    x.scan();
    await rejected(() => importFile(x), 409, "NOT_EXACT");
    assert.deepEqual(await x.attachments(), []);
    assert.equal(x.copies().length, 0);
  });

for (const confirmed of [undefined, false, "true", 1])
  test("manual import requires literal confirmation: " + String(confirmed), async () => {
    const x = await ready();
    await rejected(() => importFile(x, x.input(undefined, { mode: "manual", confirmed })), 400);
    assert.equal(x.copies().length, 0);
  });

for (const [label, mutate] of [
  ["exact", () => {}],
  [
    "name mismatch",
    (x) => {
      x.made[0].name = "20301 다른가상이름.pdf";
    },
  ],
  [
    "folder mismatch",
    (x) => {
      x.klass.name = "4반";
    },
  ],
  [
    "no matching roster number",
    (x) => {
      x.made[0].name = "20302 없는가상학생.pdf";
    },
  ],
])
  test(
    "confirmed manual import permits " + label + " for an active same-year student",
    async () => {
      const x = await ready();
      mutate(x);
      x.scan();
      const result = await importFile(x, x.input(undefined, { mode: "manual", confirmed: true }));
      assert.equal(result.saved, true);
      assert.equal((await x.attachments()).length, 1);
    },
  );

for (const [label, mutate] of [
  ["missing", async (x) => x.change(x.row(x.made[0]).key, (v) => ({ ...v, present: false }))],
  [
    "unsupported",
    async (x) => {
      x.made[0].mimeType = "application/octet-stream";
      x.scan();
    },
  ],
  [
    "excluded",
    async (x) => {
      x.made[0].name = "학급통합.pdf";
      x.scan();
    },
  ],
  [
    "duplicate",
    async (x) => {
      x.pdf("20301 가상학생1 (1).pdf");
      x.scan();
    },
  ],
  [
    "changed attached source",
    async (x) => {
      await importFile(x);
      x.made[0].version = "2";
      x.scan();
    },
  ],
])
  test("manual cannot override " + label, async () => {
    const x = await ready();
    await mutate(x);
    const before = await x.attachments(),
      copies = x.copies().length;
    await rejected(() => importFile(x, x.input(undefined, { mode: "manual", confirmed: true })));
    assert.deepEqual(await x.attachments(), before);
    assert.equal(x.copies().length, copies);
  });

for (const [label, mutate] of [
  ["graduated", (x) => x.graduate()],
  [
    "another year",
    (x) =>
      x.change("directory", (d) => ({
        ...d,
        students: d.students.map((s) => (s.id === x.st.student.id ? { ...s, year: 2025 } : s)),
      })),
  ],
])
  test("manual cannot attach to " + label + " students", async () => {
    const x = await ready();
    await mutate(x);
    await rejected(() => importFile(x, x.input(undefined, { mode: "manual", confirmed: true })));
    assert.equal(x.copies().length, 0);
  });

test("import replays exactly, detects reused input, and keeps same-source same-student unchanged", async () => {
  const x = await ready(),
    req = x.input(),
    first = await importFile(x, req);
  const snapshot = sheetSnapshot(x);
  assert.deepEqual(await importFile(x, req), first);
  assert.deepEqual(sheetSnapshot(x), snapshot);
  await rejected(
    () => importFile(x, { ...req, mode: "manual", confirmed: true }),
    409,
    "REQUEST_REUSED",
  );
  const again = await importFile(x);
  assert.equal(again.saved, true);
  assert.equal(again.unchanged, true);
  assert.equal(again.fileId, first.fileId);
  assert.equal((await x.attachments()).length, 1);
  assert.equal(x.copies().length, 1);
  const [attachment] = await x.attachments();
  await rejected(
    () => x.svc.detachFile(x.adminAcc, detach(x, attachment, { requestId: req.requestId })),
    409,
    "REQUEST_REUSED",
  );
  const unchangedRequest = x.input();
  assert.equal((await importFile(x, unchangedRequest)).unchanged, true);
  await rejected(
    () => importFile(x, { ...unchangedRequest, mode: "manual", confirmed: true }),
    409,
    "REQUEST_REUSED",
  );
});

for (const [location, match] of [
  ["active", "source"],
  ["archive", "source"],
  ["active", "blob"],
  ["archive", "blob"],
])
  test(`global ${location} ${match} attachment blocks import without relying on imported hint`, async () => {
    const x = await ready(),
      other = await x.f.register("다른가상학생", "student", { number: "20309", year: 2025 });
    const copied = x.copy(x.made[0]);
    const file = {
      id: randomUUID(),
      year: 2025,
      name: "2025.pdf",
      bytes: copied.bytes,
      sha256: copied.sha256,
      blobId: copied.id,
      contentType: "application/pdf",
      createdAt: new Date().toISOString(),
    };
    if (match === "source") {
      file.source = { kind: "drive", fileId: x.made[0].id, fingerprint: "different-version" };
      file.blobId = randomUUID();
    }
    if (location === "archive") {
      await x.change("archive-index", (v) => [
        ...(v || []),
        { ...other.student, status: "graduated" },
      ]);
      await x.change("directory", (d) => ({
        ...d,
        students: d.students.filter((s) => s.id !== other.student.id),
      }));
    }
    await x.change((location === "archive" ? "archive/" : "student/") + other.student.id, () => ({
      entries: [],
      files: [file],
    }));
    await x.change(x.row(x.made[0]).key, (v) => ({ ...v, imported: undefined }));
    await rejected(() => importFile(x), 409, "SOURCE_ATTACHED");
    assert.deepEqual(await x.attachments(), []);
  });

test("same source linked to another active student is blocked before manual classification", async () => {
  const x = await ready();
  await importFile(x);
  const other = await x.f.register("다른가상학생", "student", { number: "20309" });
  await rejected(
    () =>
      importFile(
        x,
        x.input(undefined, { studentId: other.student.id, mode: "manual", confirmed: true }),
      ),
    409,
    "SOURCE_ATTACHED",
  );
});

for (const status of ["running", "cancelled", "absent"])
  test("import requires completed scan state: " + status, async () => {
    const x = await ready();
    await x.change("student-files-state", (v) => (status === "absent" ? null : { ...v, status }));
    await rejected(() => importFile(x));
    assert.equal(x.copies().length, 0);
  });

for (const [field, value] of [
  ["scanId", "old-synthetic-scan"],
  ["configHash", "old-synthetic-config"],
  ["year", 2025],
  ["present", false],
])
  test("source snapshot rejects mismatched " + field, async () => {
    const x = await ready();
    await x.change(x.row(x.made[0]).key, (v) => ({ ...v, [field]: value }));
    await rejected(() => importFile(x));
    assert.equal(x.copies().length, 0);
  });

test("caller fingerprint must match current source", async () => {
  const x = await ready();
  await rejected(() => importFile(x, x.input(undefined, { fingerprint: "A".repeat(43) })));
  assert.equal(x.copies().length, 0);
});

test("source listing classifies all pages within one unchanged completed snapshot", async () => {
  const x = await ready(120),
    pages = [],
    list = x.h.store.studentFiles;
  x.h.store.studentFiles = async (actor, input) => {
    if (input.action === "list") pages.push(input);
    return list(actor, input);
  };
  const result = await x.svc.studentFileSources(x.adminAcc, 2026);
  assert.equal(result.items.length, 120);
  assert.equal(result.counts.exact, 1);
  assert.ok(pages.length <= 2);
  assert.ok(pages.every((p) => p.limit === 100));
});

test("source listing rejects a newer scan started between pages", async () => {
  const x = await ready(120),
    list = x.h.store.studentFiles;
  let once = true;
  x.h.store.studentFiles = async (actor, input) => {
    const result = await list(actor, input);
    if (input.action === "list" && once) {
      once = false;
      x.admin({ action: "scan-start", id: randomUUID(), year: 2026 });
    }
    return result;
  };
  await rejected(() => x.svc.studentFileSources(x.adminAcc, 2026));
});

test("more than 100 student documents are read in bounded batches and import succeeds", async () => {
  const x = await ready();
  await x.change("directory", (d) => ({
    ...d,
    students: [
      ...d.students,
      ...Array.from({ length: 120 }, (_, i) => ({
        id: "synthetic-roster-" + i,
        name: "가상명부" + i,
        number: `1${String(Math.floor(i / 30) + 1).padStart(2, "0")}${String((i % 30) + 1).padStart(2, "0")}`,
        grade: 1,
        className: `${Math.floor(i / 30) + 1}반`,
        year: 2026,
        status: "active",
        accountId: null,
      })),
    ],
  }));
  const sizes = [],
    many = x.h.store.getMany;
  x.h.store.getMany = async (keys) => {
    sizes.push(keys.length);
    return many(keys);
  };
  assert.equal((await importFile(x)).saved, true);
  assert.ok(sizes.some((n) => n === 100));
  assert.ok(sizes.every((n) => n <= 100));
  assert.equal((await x.attachments()).length, 1);
});

for (const fault of ["fail", "lose"])
  test(
    "finalize " + fault + " batch after copy preserves one copy and retries safely",
    async () => {
      const x = await ready(),
        req = x.input(),
        copy = x.h.store.copySource;
      let once = true;
      x.h.store.copySource = async (...args) => {
        const result = await copy(...args);
        if (once) {
          once = false;
          if (fault === "fail") x.h.failBatch();
          else x.h.loseBatch();
        }
        return result;
      };
      await assert.rejects(() => importFile(x, req));
      assert.equal(x.copies().length, 1);
      assert.equal((await x.attachments()).length, fault === "lose" ? 1 : 0);
      assert.equal((await importFile(x, req)).saved, true);
      assert.equal(x.copies().length, 1);
      assert.equal((await x.attachments()).length, 1);
    },
  );

for (const [label, mutate] of [
  [
    "directory revision",
    (x) => x.change("directory", (d) => ({ ...d, schoolName: "다른가상학교" })),
  ],
  ["graduation", (x) => x.graduate()],
  [
    "maintenance",
    (x) => x.svc.write(x.adminAcc.id, randomUUID(), "maintenance", { enabled: true }),
  ],
  [
    "credential version",
    (x) =>
      x.change("account/" + x.adminAcc.id, (a) => ({
        ...a,
        credentialVersion: a.credentialVersion + 1,
      })),
  ],
  [
    "source root",
    (x) => {
      x.h.config.studentSourceFolderId = x.grade.id;
    },
  ],
  [
    "owner",
    (x) => {
      x.h.config.ownerEmail = "another-owner@example.test";
    },
  ],
  [
    "live source version without row change",
    (x) => {
      x.made[0].version = "2";
    },
  ],
  [
    "live source sharing without row change",
    (x) => {
      x.made[0].shared = true;
    },
  ],
  ["source row revision", (x) => x.change(x.row(x.made[0]).key, (v) => ({ ...v }))],
  ["another completed state revision", (x) => x.change("student-files-state", (v) => ({ ...v }))],
])
  test("finalize refuses post-copy race: " + label, async () => {
    const x = await ready(),
      req = x.input(),
      copy = x.h.store.copySource,
      owner = x.h.config.ownerEmail;
    x.h.store.copySource = async (...args) => {
      const result = await copy(...args);
      await mutate(x);
      return result;
    };
    if (["credential version", "owner", "live source sharing without row change"].includes(label))
      await assert.rejects(
        () => importFile(x, req),
        (e) => [403, 409, 503].includes(e.status),
      );
    else await rejected(() => importFile(x, req));
    // Restore only the fixture transport's owner setting after asserting the
    // rejection so the following signed metadata reads can observe no writes.
    if (label === "owner") x.h.config.ownerEmail = owner;
    assert.equal(x.copies().length, 1);
    assert.deepEqual(await x.attachments(), []);
    assert.equal(x.keys(auditPrefix).length, 0);
  });

test("a reloaded request succeeds after a directory race without duplicating the retained copy", async () => {
  const x = await ready(),
    copy = x.h.store.copySource;
  x.h.store.copySource = async (...args) => {
    const result = await copy(...args);
    await x.change("directory", (d) => ({ ...d, schoolName: "가상수정" }));
    return result;
  };
  await rejected(() => importFile(x));
  x.h.store.copySource = copy;
  assert.equal((await importFile(x)).saved, true);
  assert.equal(x.copies().length, 1);
});

test("logical detach audits, preserves the copy, and prevents old receipt and URL revival", async () => {
  const x = await ready(),
    req = x.input();
  await x.f.group([x.t], [x.st]);
  await importFile(x, req);
  const [file] = await x.attachments(),
    det = detach(x, file);
  assert.equal((await x.svc.file(x.t.account, x.st.student.id, file.id)).bytes.length, file.bytes);
  const result = await x.svc.detachFile(x.adminAcc, det);
  assert.equal(result.saved, true);
  assert.deepEqual(await x.svc.detachFile(x.adminAcc, det), result);
  assert.deepEqual(await x.attachments(), []);
  assert.equal(x.row(x.made[0]).value.imported, undefined);
  assert.ok((await x.h.store.get(auditPrefix + x.adminAcc.id + "/" + det.requestId)).value);
  assert.equal(x.copies().length, 1);
  await rejected(() => x.svc.file(x.t.account, x.st.student.id, file.id), 404);
  await rejected(() => importFile(x, req), 409, "STALE_REQUEST");
  const next = await importFile(x);
  assert.notEqual(next.fileId, file.id);
  assert.equal(x.copies().length, 1);
  await rejected(() => importFile(x, req), 409, "STALE_REQUEST");
  await rejected(() => x.svc.file(x.t.account, x.st.student.id, file.id), 404);
});

for (const hint of ["absent source", "different attachment"])
  test("detach tolerates " + hint + " and only clears its own imported hint", async () => {
    const x = await ready();
    await importFile(x);
    const [file] = await x.attachments();
    const foreign = { studentId: "synthetic-other-student", fileId: "synthetic-other-file" };
    await x.change(x.row(x.made[0]).key, (v) =>
      hint === "absent source" ? null : { ...v, imported: foreign },
    );
    assert.equal((await x.svc.detachFile(x.adminAcc, detach(x, file))).saved, true);
    assert.deepEqual(await x.attachments(), []);
    assert.equal(x.copies().length, 1);
    if (hint !== "absent source") assert.deepEqual(x.row(x.made[0]).value.imported, foreign);
  });

test("backup after detach preserves the receipt and blocks stale import after isolated restore", async () => {
  const x = await ready(),
    req = x.input();
  await importFile(x, req);
  await x.svc.detachFile(x.adminAcc, detach(x, (await x.attachments())[0]));
  const backup = await backupCandidate(x);
  const auditKey = auditPrefix + x.adminAcc.id + "/" + req.requestId;
  assert.ok(x.h.context.traceRead(backup.candidate, auditKey).value);
  await backup.activate();
  assert.equal(x.row(x.made[0]).value, null);
  assert.equal(
    (await x.h.store.get("secure-result/" + x.adminAcc.id + "_" + req.requestId)).value,
    null,
  );
  x.scan();
  await rejected(() => importFile(x, req), 409, "STALE_REQUEST");
  assert.deepEqual(await x.attachments(), []);
  assert.equal((await importFile(x)).saved, true);
});

test("attached originals survive actual backup rehearsal and same-target restored import stays unchanged", async () => {
  const x = await ready();
  await importFile(x);
  const [file] = await x.attachments(),
    backup = await backupCandidate(x);
  assert.equal(backup.job.rehearsal.verifiedFiles, 1);
  assert.equal(
    x.h.context.traceRead(backup.candidate, "student/" + x.st.student.id).value.files.length,
    1,
  );
  await backup.activate();
  assert.equal(x.row(x.made[0]).value, null);
  x.scan();
  const restoredCopyId = x.blobRow(file.blobId).driveId;
  assert.equal(x.h.files.get(restoredCopyId).name, "original-" + file.blobId);
  const copies = x.copies().length;
  const result = await importFile(x);
  assert.equal(result.saved, true);
  assert.equal(result.unchanged, true);
  assert.equal(result.fileId, file.id);
  assert.equal(x.copies().length, copies);
  assert.equal((await x.attachments()).length, 1);
  assert.equal((await x.svc.file(x.adminAcc, x.st.student.id, file.id)).bytes.length, file.bytes);
  await x.svc.detachFile(x.adminAcc, detach(x, file));
  const relinked = await importFile(x);
  assert.equal(relinked.saved, true);
  assert.notEqual(relinked.fileId, file.id);
  assert.equal(x.copies().length, copies);
  assert.equal(x.blobRow(file.blobId).driveId, restoredCopyId);
  assert.equal(x.h.files.get(restoredCopyId).trashed, false);
  assert.equal((await x.attachments()).length, 1);
});

test("imported files preserve teacher ACL and hide all source metadata from teacher projections", async () => {
  const x = await ready();
  await x.f.group([x.t], [x.st]);
  await importFile(x);
  const [file] = await x.attachments();
  assert.equal((await x.svc.file(x.t.account, x.st.student.id, file.id)).bytes.length, file.bytes);
  const unassigned = await x.f.register("다른가상교사", "teacher");
  await rejected(() => x.svc.file(unassigned.account, x.st.student.id, file.id), 404);
  await rejected(() => x.svc.file(x.st.account, x.st.student.id, file.id), 404);
  for (const actorAndPerspective of [[x.t.account], [x.adminAcc, "teacher:" + x.t.account.id]]) {
    const view = await x.svc.view(actorAndPerspective[0], x.st.student.id, actorAndPerspective[1]);
    assert.equal(view.document.files.length, 1);
    assert.equal(Object.hasOwn(view.document.files[0], "source"), false);
  }
  for (const actorAndPerspective of [[x.st.account], [x.adminAcc, "student"]])
    assert.deepEqual(
      (await x.svc.view(actorAndPerspective[0], x.st.student.id, actorAndPerspective[1])).document
        .files,
      [],
    );
  assert.ok((await x.svc.view(x.adminAcc, x.st.student.id)).document.files[0].source);
});

test("maintenance denies import and detach while completed source listing remains readable", async () => {
  const x = await ready();
  await importFile(x);
  const [file] = await x.attachments();
  await x.svc.write(x.adminAcc.id, randomUUID(), "maintenance", { enabled: true });
  await rejected(() => importFile(x));
  await rejected(() => x.svc.detachFile(x.adminAcc, detach(x, file)));
  assert.equal((await x.svc.studentFileSources(x.adminAcc, 2026)).items.length, 1);
});

test("service denies teacher, student and stale administrator sessions before source operations", async () => {
  const x = await ready(),
    calls = [],
    original = x.h.store.studentFiles;
  x.h.store.studentFiles = async (...args) => {
    calls.push(args);
    return original(...args);
  };
  for (const actor of [x.t.account, x.st.account]) {
    await rejected(() => x.svc.studentFileSources(actor, 2026), 403);
    await rejected(() => x.svc.importDriveFile(actor, x.input()), 403);
    await rejected(() => x.svc.detachFile(actor, detach(x, { id: randomUUID() })), 403);
  }
  await x.change("account/" + x.adminAcc.id, (a) => ({
    ...a,
    credentialVersion: a.credentialVersion + 1,
  }));
  await assert.rejects(
    () => importFile(x),
    (e) => [401, 409].includes(e.status),
  );
  assert.equal(calls.length, 0);
});

test("two concurrent imports of one source create exactly one logical attachment", async () => {
  const x = await ready(),
    other = await x.f.register("다른가상학생", "student", { number: "20309" });
  // Both requests must be permitted review cases before they race. Exact
  // candidates cannot be redirected through manual mode to another student.
  x.made[0].name = "20301 가상검토이름.pdf";
  x.scan();
  const copy = x.h.store.copySource;
  let release;
  const bothReady = new Promise((resolve) => {
    release = resolve;
  });
  let arrived = 0;
  x.h.store.copySource = async (...args) => {
    const result = await copy(...args);
    if (++arrived === 2) release();
    await bothReady;
    return result;
  };
  const results = await Promise.allSettled([
    importFile(x, x.input(undefined, { mode: "manual", confirmed: true })),
    importFile(
      x,
      x.input(undefined, { studentId: other.student.id, mode: "manual", confirmed: true }),
    ),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const [failure] = results.filter((r) => r.status === "rejected");
  assert.equal(failure.reason.status, 409);
  assert.equal((await x.attachments()).length + (await x.attachments(other.student)).length, 1);
  assert.equal(x.copies().length, 1);
});

test("import receipt and attachment identifiers are scoped to the current administrator", async () => {
  const x = await ready(2),
    requestId = randomUUID();
  const first = await importFile(x, x.input(x.made[0], { requestId }));
  const other = await x.f.register("가상학생2", "student", { number: "20302" });
  // Simulate a completed administrator handoff in the fixture, maintaining
  // the single active administrator directory invariant.
  await x.change("account/" + x.adminAcc.id, (a) => ({ ...a, active: false }));
  await x.change("account/" + x.t.account.id, (a) => ({ ...a, role: "admin" }));
  await x.change("directory", (d) => ({
    ...d,
    members: d.members
      .filter((m) => m.id !== x.adminAcc.id)
      .map((m) => (m.id === x.t.account.id ? { ...m, role: "admin" } : m)),
  }));
  const admin = (await x.svc.actor(x.t.account.id)).value;
  const second = await x.svc.importDriveFile(
    admin,
    x.input(x.made[1], { requestId, studentId: other.student.id }),
  );
  assert.equal(second.saved, true);
  assert.equal(first.fileId, await hash("student-link/" + x.adminAcc.id + "/" + requestId));
  assert.equal(second.fileId, await hash("student-link/" + admin.id + "/" + requestId));
  assert.notEqual(second.fileId, first.fileId);
  assert.equal((await x.attachments()).length, 1);
  assert.equal((await x.attachments(other.student)).length, 1);
});

test("an existing target document ID collision rejects import without replacement", async () => {
  const x = await ready(),
    req = x.input(),
    id = await hash("student-link/" + x.adminAcc.id + "/" + req.requestId);
  await x.svc.attach(
    x.adminAcc.id,
    randomUUID(),
    x.st.student.id,
    2026,
    "2026.pdf",
    new Uint8Array(x.made[0].bytes),
    "application/pdf",
  );
  await x.change("student/" + x.st.student.id, (doc) => ({
    ...doc,
    files: doc.files.map((f) => ({ ...f, id })),
  }));
  const before = await x.attachments();
  await rejected(() => importFile(x, req));
  assert.deepEqual(await x.attachments(), before);
});

test("logical detach succeeds when the original Drive file no longer exists", async () => {
  const x = await ready();
  await importFile(x);
  const [file] = await x.attachments();
  x.h.files.delete(x.made[0].id);
  assert.equal((await x.svc.detachFile(x.adminAcc, detach(x, file))).saved, true);
  assert.deepEqual(await x.attachments(), []);
  assert.equal(x.copies().length, 1);
});

for (const restored of [false, true])
  test(`conflicting size and bytes metadata rejects ${restored ? "restored" : "existing"} copies`, async () => {
    const x = await ready();
    await importFile(x);
    if (restored) {
      const backup = await backupCandidate(x);
      await backup.activate();
      x.scan();
    }
    const [file] = await x.attachments(),
      old = x.blobRow(file.blobId);
    x.h.context.traceWriteBlobRow(x.h.config, file.blobId, {
      ...old,
      size: file.bytes,
      bytes: file.bytes + 1,
    });
    assert.throws(() => x.copy(x.made[0]), /HASH_MISMATCH/);
    const audits = x.keys(auditPrefix).length;
    await rejected(() => importFile(x), 503);
    assert.equal(x.keys(auditPrefix).length, audits);
    assert.equal((await x.attachments()).length, 1);
  });
