// Public synthetic async snapshot regressions. No files, accounts or student data.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  adaptLocalKordoc,
  readLocalKordocFile,
} from "../lib/trace/record-extract/local-candidate.ts";

const scope = () => ({ viewerId: "synthetic-teacher", studentId: "synthetic-student" });
const bytes = () =>
  new TextEncoder().encode(
    JSON.stringify({
      success: true,
      fileType: "pdf",
      pageCount: 1,
      pages: [{ pageNumber: 1, markdown: "가상 내용" }],
      blocks: [{ type: "paragraph", pageNumber: 1, text: "가상 기록" }],
    }),
  ).buffer;
async function baseline() {
  const c = await adaptLocalKordoc(bytes(), scope());
  assert.equal(c.binding.studentId, "synthetic-student", "PREMISE: valid adapter baseline");
}

test("adapt snapshots call-time scope before its asynchronous digest", async () => {
  await baseline();
  const observed = [];
  for (const replacement of ["", "synthetic-other-student"]) {
    const selected = scope();
    const pending = adaptLocalKordoc(bytes(), selected);
    selected.studentId = replacement;
    const c = await pending;
    observed.push(c.binding.studentId);
  }
  assert.deepEqual(observed, ["synthetic-student", "synthetic-student"]);
});

test("adapt snapshots observed input length before caller transfers the ArrayBuffer", async () => {
  await baseline();
  const input = bytes(),
    originalLength = input.byteLength;
  const expectedDigest = createHash("sha256").update(new Uint8Array(input)).digest("hex");
  const pending = adaptLocalKordoc(input, scope());
  const transferred = structuredClone(input, { transfer: [input] });
  assert.equal(input.byteLength, 0, "PREMISE: caller buffer is detached while pending");
  assert.equal(transferred.byteLength, originalLength);
  const c = await pending;
  assert.equal(c.provenance.inputDigest.value, expectedDigest);
  assert.deepEqual(c.provenance.inputByteLength, { status: "observed", value: originalLength });
});

test("file adapter snapshots call-time scope while arrayBuffer is deferred", async () => {
  await baseline();
  const input = bytes(),
    selected = scope();
  let resolveRead;
  const deferred = new Promise((resolve) => {
    resolveRead = resolve;
  });
  let requested = false;
  const pending = readLocalKordocFile(
    {
      size: input.byteLength,
      arrayBuffer() {
        requested = true;
        return deferred;
      },
    },
    selected,
  );
  assert.equal(requested, true, "PREMISE: file read is pending");
  selected.studentId = "synthetic-other-student";
  resolveRead(input);
  const c = await pending;
  assert.equal(c.binding.studentId, "synthetic-student");
});
