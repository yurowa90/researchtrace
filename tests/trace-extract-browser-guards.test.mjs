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
  for (const bytes of [0, -1, 16_777_217, 20_971_520]) {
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

test("PDF integrity exceptions expose only their fixed stage code", async (t) => {
  const { context, file } = fixture();
  const bytes = new TextEncoder().encode("%PDF-TEST_ONLY");
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(bytes, {
        headers: { "Content-Type": "application/pdf" },
      }),
  );
  t.mock.method(crypto.subtle, "digest", async () => {
    throw new Error("TEST_ONLY_PRIVATE_HASH_ERROR");
  });
  const session = browserRecordSession(context.studentId, { ...file, bytes: bytes.length });
  await assert.rejects(session.read(context), (error) => {
    assert.deepEqual(error.message.match(/PDF_[A-Z]+/g), ["PDF_INTEGRITY"]);
    assert.equal(error.message.includes("TEST_ONLY_PRIVATE_HASH_ERROR"), false);
    return true;
  });
});

for (const timedOut of [false, true]) {
  test(`PDF ${timedOut ? "timeout" : "cancellation"} takes precedence over transport failure`, async (t) => {
    const { context, file } = fixture();
    if (timedOut) t.mock.timers.enable({ apis: ["setTimeout"] });
    t.mock.method(
      globalThis,
      "fetch",
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("TEST_ONLY_PRIVATE_ABORT")), {
            once: true,
          });
        }),
    );
    const session = browserRecordSession(context.studentId, file);
    const rejected = assert.rejects(session.read(context), (error) => {
      assert.deepEqual(error.message.match(/PDF_[A-Z]+/g), [
        timedOut ? "PDF_TIMEOUT" : "PDF_CANCELLED",
      ]);
      assert.equal(error.message.includes("TEST_ONLY_PRIVATE_ABORT"), false);
      if (timedOut) {
        assert.match(error.message, /60초/);
        assert.match(error.message, /저장하지 않았/);
        assert.match(error.message, /모의 서류평가.*CSV/);
      }
      return true;
    });
    if (timedOut) t.mock.timers.tick(60_000);
    else await session.destroy();
    await rejected;
  });
}

for (const sizes of [[1_000_000], [999_999, 1], [16_777_216, 1]])
  test(
    "PDF client stops an oversized stream and cancels the reader: " + sizes.join("+"),
    async (t) => {
      const { context, file } = fixture();
      let cancelled = false;
      t.mock.method(
        globalThis,
        "fetch",
        async () =>
          new Response(
            new ReadableStream({
              start(controller) {
                for (const size of sizes) controller.enqueue(new Uint8Array(size));
              },
              cancel() {
                cancelled = true;
              },
            }),
            { headers: { "Content-Type": "application/pdf" } },
          ),
      );
      const session = browserRecordSession(context.studentId, {
        ...file,
        bytes: sizes[0] === 16_777_216 ? 16_777_216 : 999_999,
      });
      await assert.rejects(session.read(context), /크기나 형식/);
      assert.equal(cancelled, true);
    },
  );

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

test("PDF preview cannot steal an active extraction render slot", async (t) => {
  const { context, file } = fixture();
  let rejectFetch;
  t.mock.method(
    globalThis,
    "fetch",
    () =>
      new Promise((_, reject) => {
        rejectFetch = reject;
      }),
  );
  const session = browserRecordSession(context.studentId, file),
    reading = session.read(context);
  try {
    await assert.rejects(session.render({}, 1), /PDF_READ_PENDING/);
  } finally {
    rejectFetch(new Error("synthetic transport cancellation"));
    await assert.rejects(reading);
    await session.destroy();
  }
});

test("G34 timeout and raster limits explain the unsaved result and safe alternative", async (t) => {
  const { context, file } = fixture();
  // Produce an internal resource refusal without reading any real document.
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("PDF_RASTER_LIMIT");
  });
  const session = browserRecordSession(context.studentId, file);
  await assert.rejects(session.read(context), (e) => {
    assert.match(e.message, /원문.*검증/);
    assert.match(e.message, /저장하지 않았/);
    assert.match(e.message, /모의 서류평가.*CSV/);
    assert.match(e.message, /PDF_RASTER_LIMIT/);
    return true;
  });
});
