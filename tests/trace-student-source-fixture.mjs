import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { traceHarness } from "./trace-script-harness.mjs";
import { fixture } from "./trace-fixture.mjs";

// Freeze only the Apps Script clock. Request timestamps still come from the
// harness host clock; the test remains within the signed request's time window.
export function fixedClock(x) {
  const original = x.h.context.Date,
    epoch = Date.now();
  x.h.context.Date = class extends Date {
    static now() {
      return epoch;
    }
  };
  return () => {
    x.h.context.Date = original;
  };
}

// Advance the clock after one frame's I/O so queued-folder tests can inspect
// unprocessed work without relying on the normal number of frames per step.
export function singleFrameStep(x, id) {
  const original = x.h.context.Date,
    epoch = Date.now();
  let calls = 0;
  x.h.context.Date = class extends Date {
    static now() {
      return epoch + calls++ * 5000;
    }
  };
  try {
    return x.admin({ action: "scan-step", id });
  } finally {
    x.h.context.Date = original;
  }
}

// Synthetic Drive tree only: fictional names, no real Drive or network access.
export async function sourceFixture({ load = true, configure = true, files = 0 } = {}) {
  const h = traceHarness({ studentFiles: load });
  const f = await fixture(h.store),
    t = await f.register("source-teacher", "teacher"),
    s = await f.register("source-student");
  const drive = h.folders.get("root").createFolder("내 드라이브");
  drive.parent = null;
  h.files.get("root").parent = drive.id;
  const source = drive.createFolder("학생부 원본"),
    grade = source.createFolder("2학년"),
    klass = grade.createFolder("3반");
  const pdf = (name, parent = klass, content = "%PDF-1.7 synthetic") =>
    parent.createFile({ name, data: Buffer.from(content) });
  const made = Array.from({ length: files }, (_, i) =>
    pdf(`203${String(i + 1).padStart(2, "0")} 가상학생${i + 1}.pdf`),
  );
  if (configure) h.config.studentSourceFolderId = source.id;
  const call = (actor, data) =>
    h.rpc("trace.studentFiles", { ...data, actorId: actor.id, version: actor.credentialVersion });
  const admin = (data) => call(f.admin, data);
  function scan(id = randomUUID(), year = 2026) {
    admin({ action: "scan-start", id, year });
    for (let i = 0; i < 300; i++) {
      const job = admin({ action: "scan-step", id });
      if (job.status === "complete") return job;
    }
    assert.fail("scan did not complete");
  }
  const row = (file) => h.context.traceRead(h.config, "student-source/" + file.id);
  const blobId = (file) =>
    h.context.traceHashText("student-copy/" + file.id + "/" + row(file).value.fingerprint);
  const copy = (file) =>
    admin({ action: "copy", sourceId: file.id, fingerprint: row(file).value.fingerprint });
  const copies = () => [...h.files.values()].filter((x) => x.name.startsWith("trace-original-"));
  const blobRow = (id) => h.context.traceRead(h.config, id, "_trace_blobs").value;
  const keys = (prefix) =>
    [...h.books.get(h.config.spreadsheetId).sheets.values()].flatMap((sheet) =>
      sheet.cells.map((c) => c?.[0]).filter((k) => typeof k === "string" && k.startsWith(prefix)),
    );
  function snapshot(id = source.id, out = []) {
    for (const x of h.files.values())
      if (x.parent === id) {
        out.push(
          [
            x.id,
            x.name,
            x.mimeType,
            x.shared,
            x.trashed,
            x.version,
            x.bytes.toString("base64"),
          ].join("|"),
        );
        if (x.folder) snapshot(x.id, out);
      }
    return out.sort();
  }
  return {
    h,
    f,
    t,
    s,
    drive,
    source,
    grade,
    klass,
    pdf,
    made,
    call,
    admin,
    scan,
    row,
    blobId,
    copy,
    copies,
    blobRow,
    keys,
    snapshot,
  };
}
