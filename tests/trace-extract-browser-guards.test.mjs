import test from "node:test";
import assert from "node:assert/strict";
import { browserRecordSession } from "../lib/trace/record-extract/browser.ts";
import { recordFixture } from "./fixtures/record-extract/corpus.mjs";

const fixture = () => {
  const { context } = recordFixture();
  return {
    context,
    file: {
      id: context.attachmentId,
      sha256: context.sha256,
      bytes: 20,
      contentType: "application/pdf",
      name: "TEST_ONLY.pdf",
      year: 2026,
    },
  };
};

test("PDF client shows only fixed errors even when a transport error contains Korean PDF prose", async (t) => {
  const { context, file } = fixture();
  const canary = "PDF 합성 비공개 오류 본문 표지";
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error(canary);
  });
  const session = browserRecordSession(context.studentId, file);
  await assert.rejects(session.read(context), (error) => {
    assert.equal(error.message.includes(canary), false);
    assert.ok(error.message.includes("CSV"));
    return true;
  });
  await session.destroy();
});

test("PDF client rejects zero-sized or oversized metadata without starting a request", async (t) => {
  const { context, file } = fixture();
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("TEST ONLY request must not start");
  });
  for (const bytes of [0, -1, 1_000_000, 1_000_001]) {
    const session = browserRecordSession(context.studentId, { ...file, bytes });
    await assert.rejects(session.read(context));
    await session.destroy();
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("disposed PDF sessions never reopen a file request", async (t) => {
  const { context, file } = fixture();
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("TEST ONLY disposed request");
  });
  const session = browserRecordSession(context.studentId, file);
  await session.destroy();
  await assert.rejects(session.read(context));
  assert.equal(fetch.mock.callCount(), 0);
});

test("PDF client stops an oversized stream and cancels the reader", async (t) => {
  const { context, file } = fixture();
  let cancelled = false;
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(1_000_000));
          },
          cancel() {
            cancelled = true;
          },
        }),
        { headers: { "Content-Type": "application/pdf" } },
      ),
  );
  const session = browserRecordSession(context.studentId, file);
  await assert.rejects(session.read(context), /1MB/);
  assert.equal(cancelled, true);
});

test("PDF client rejects size, magic and digest mismatches before loading the PDF engine", async (t) => {
  const { context, file } = fixture();
  for (const [bytes, metadataBytes, expected] of [
    [new TextEncoder().encode("%PDF-TEST_ONLY"), 20, /크기나 형식/],
    [new TextEncoder().encode("BAD!!TEST_ONLY"), 14, /크기나 형식/],
    [new TextEncoder().encode("%PDF-TEST_ONLY"), 14, /판본/],
  ]) {
    const fetch = t.mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(bytes, {
          headers: { "Content-Type": "application/pdf" },
        }),
    );
    const session = browserRecordSession(context.studentId, { ...file, bytes: metadataBytes });
    await assert.rejects(session.read(context), expected);
    fetch.mock.restore();
  }
});
