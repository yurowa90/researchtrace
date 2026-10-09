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
    assert.ok(error.message.includes("PDF_FETCH"));
    return true;
  });
  await session.destroy();
});

test("PDF module loading failure is distinct from an unreadable document and leaks no exception", async (t) => {
  const { context, file } = fixture();
  const bytes = new TextEncoder().encode("%PDF-TEST_ONLY");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const sha256 = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(bytes, {
        headers: { "Content-Type": "application/pdf" },
      }),
  );
  const priorWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      get location() {
        throw new Error("TEST_ONLY_PRIVATE_MODULE_EXCEPTION");
      },
    },
  });
  t.after(() => {
    if (priorWindow) Object.defineProperty(globalThis, "window", priorWindow);
    else delete globalThis.window;
  });
  const session = browserRecordSession(context.studentId, { ...file, bytes: bytes.length, sha256 });
  await assert.rejects(session.read(context), (error) => {
    assert.ok(error.message.includes("PDF_MODULE"));
    assert.equal(error.message.includes("TEST_ONLY_PRIVATE_MODULE_EXCEPTION"), false);
    return true;
  });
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
