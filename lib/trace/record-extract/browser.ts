import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import type { Attachment } from "../model";
import { recordPdfBlock } from "./readiness";
import { base64url } from "../crypto";
import type { ParseContext, ParseResult } from "./parse";
import { createObservedRecordReader, type ObservedRecordReader } from "./observed-read";
import type { buildDiagnostics } from "./diagnostics";
import type { SourceRef } from "./types";

const assets = "/trace-pdfjs/6.3.289/";
const fallback =
  "PDF에서 글자를 읽지 못했습니다. 암호가 걸려 있거나 스캔본이거나 지원하지 않는 서식일 수 있습니다. 원문을 확인해 CSV 양식으로 등록하세요.";
class BrowserRecordError extends Error {}
const readFailures = {
  fetch:
    "PDF를 불러오는 중 연결이 끊겼습니다. 잠시 후 'PDF 읽기'를 다시 시도하거나 CSV 양식을 이용하세요. [PDF_FETCH]",
  integrity:
    "PDF 원본 정보를 확인하지 못했습니다. 'PDF 읽기'를 다시 시도해 보고, 계속 실패하면 관리자에게 등록 파일 확인을 요청하세요. [PDF_INTEGRITY]",
  module:
    "PDF 읽기 도구를 불러오지 못했습니다. 네트워크 연결을 확인한 뒤 화면을 새로고침하거나 관리자에게 문의하세요. [PDF_MODULE]",
  open: "PDF 문서를 열지 못했습니다. 'PDF 읽기'를 다시 시도해 보고, 계속 실패하면 CSV 양식을 이용하세요. [PDF_OPEN]",
  text: "PDF에서 글자를 읽는 중 문제가 발생했습니다. 'PDF 읽기'를 다시 시도하거나 CSV 양식으로 입력해 주세요. [PDF_TEXT]",
  parse:
    "PDF 내용과 구조를 분석하지 못했습니다. 원문을 확인해 CSV 양식으로 입력하세요. [PDF_PARSE]",
};
const limitRecovery =
  "추출 결과를 저장하지 않았습니다. 원문과 대조한 자료는 ‘모의 서류평가 → 관리자 · 시트 양식과 자료 가져오기’에서 CSV로 등록할 수 있습니다. 해당 종류의 기존 자료가 모두 교체되므로 먼저 범위를 확인하세요.";
const stoppedReads = {
  cancel: "PDF 읽기가 취소되었습니다. 다시 진행하려면 'PDF 읽기'를 눌러 주세요. [PDF_CANCELLED]",
  timeout: "PDF 읽기가 60초를 넘어 중단됐습니다. " + limitRecovery + " [PDF_TIMEOUT]",
  password:
    "암호 입력이 필요한 PDF는 자동으로 읽지 않습니다. CSV 양식을 이용하세요. [PDF_PASSWORD]",
};
export type BrowserRecordSession = {
  read(
    context: ParseContext,
  ): Promise<ParseResult & { diagnostics: ReturnType<typeof buildDiagnostics> }>;
  render(canvas: HTMLCanvasElement, page: number, source?: SourceRef): Promise<void>;
  destroy(): Promise<void>;
};
/** Authorized bytes and PDF resources stay in this disposable browser session only. */
export function browserRecordSession(
  studentId: string,
  file: Attachment,
  onAccessLost?: (expired: boolean) => void,
): BrowserRecordSession {
  const controller = new AbortController();
  let task: PDFDocumentLoadingTask | undefined;
  let document: PDFDocumentProxy | undefined;
  let observedReader: ObservedRecordReader | undefined;
  let rendering: { task: RenderTask; settled: boolean; cancelled: boolean } | undefined;
  let closing: Promise<void> | undefined;
  let renderGeneration = 0;
  let disposed = false;
  let stopReason: keyof typeof stoppedReads | undefined;
  let readStarted = false;
  let readPending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    if (disposed || controller.signal.aborted)
      throw new BrowserRecordError("추출 작업이 취소되거나 제한 시간을 넘었습니다.");
  };
  const cancelPreview = (preview: typeof rendering) => {
    if (!preview || preview.settled || preview.cancelled) return;
    preview.cancelled = true;
    try {
      preview.task.cancel();
    } catch {
      /* Still wait for its promise. */
    }
  };
  function destroy(reason: keyof typeof stoppedReads = "cancel"): Promise<void> {
    if (closing) return closing;
    if (!disposed) stopReason = reason;
    disposed = true;
    renderGeneration++;
    controller.abort();
    clearTimeout(timer);
    const preview = rendering;
    cancelPreview(preview);
    // Never await the outer read: its catch itself waits for this cleanup.
    closing = (async () => {
      let failed = false;
      try {
        const results = await Promise.allSettled([
          Promise.resolve().then(() => observedReader?.destroy()),
          preview?.task.promise,
        ]);
        // A cancelled preview normally rejects; reader cleanup must succeed.
        failed = results[0].status === "rejected";
      } finally {
        try {
          await task?.destroy();
        } catch {
          failed = true;
        }
        document = undefined;
        task = undefined;
        observedReader = undefined;
        rendering = undefined;
      }
      if (failed) throw new BrowserRecordError(readFailures.text);
    })();
    // Timeout/password callers cannot leave an unhandled cleanup rejection.
    void closing.catch(() => undefined);
    return closing;
  }
  return {
    destroy,
    async read(context) {
      check();
      if (readStarted)
        throw new BrowserRecordError(
          "PDF 읽기는 세션당 한 번만 가능합니다. 추출을 다시 시작하세요.",
        );
      readStarted = true;
      readPending = true;
      let stage: keyof typeof readFailures = "fetch";
      timer = setTimeout(() => void destroy("timeout"), 60_000);
      try {
        const blocked = recordPdfBlock(file);
        if (blocked) throw new BrowserRecordError(blocked);
        const expectedBytes = file.bytes;
        const response = await fetch(
          "/api/trace/files?" + new URLSearchParams({ student: studentId, id: file.id }),
          { signal: controller.signal, cache: "no-store", credentials: "same-origin" },
        );
        check();
        // The file API also hides a revoked assignment or a student session behind 404.
        if ([401, 403, 404].includes(response.status)) onAccessLost?.(response.status === 401);
        if (
          !response.ok ||
          !response.body ||
          !response.headers.get("content-type")?.toLowerCase().startsWith("application/pdf")
        )
          throw new BrowserRecordError("현재 학생부 PDF를 읽을 권한과 연결 상태를 확인하세요.");
        const reader = response.body.getReader();
        // One bounded buffer. Reject surplus bytes before copying, even for a
        // chunked response without Content-Length. Never retain the chunk list.
        const bytes = new Uint8Array(expectedBytes);
        const mismatch = "연결된 PDF의 크기나 형식이 변경되었습니다. 목록을 새로 불러오세요.";
        let count = 0;
        try {
          for (;;) {
            const part = await reader.read();
            check();
            if (part.done) break;
            if (part.value.byteLength > expectedBytes - count)
              throw new BrowserRecordError(mismatch);
            bytes.set(part.value, count);
            count += part.value.byteLength;
          }
        } finally {
          await reader.cancel().catch(() => undefined);
          reader.releaseLock();
        }
        if (count !== expectedBytes || new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-")
          throw new BrowserRecordError(mismatch);
        stage = "integrity";
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
        const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
        if (file.sha256 !== base64url(digest) && file.sha256 !== hex)
          throw new BrowserRecordError("연결된 PDF 판본이 변경되었습니다. 목록을 새로 불러오세요.");
        check();
        stage = "module";
        const moduleUrl = new URL(assets + "pdf.mjs", window.location.origin).href;
        const pdfjs = (await import(/* @vite-ignore */ moduleUrl)) as typeof import("pdfjs-dist");
        check();
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          assets + "pdf.worker.mjs",
          window.location.origin,
        ).href;
        observedReader = createObservedRecordReader(globalThis.document, pdfjs);
        const options = {
          data: bytes,
          fontExtraProperties: true,
          verbosity: 0,
          isEvalSupported: false,
          cMapUrl: assets + "cmaps/",
          cMapPacked: true,
          standardFontDataUrl: assets + "standard_fonts/",
          wasmUrl: assets + "wasm/",
          iccUrl: assets + "iccs/",
        };
        stage = "open";
        task = pdfjs.getDocument(options);
        task.onPassword = () => void destroy("password");
        const opened = await task.promise;
        check();
        document = opened;
        if (document.numPages > 40)
          throw new BrowserRecordError("추출은 최대 40쪽까지 지원합니다. CSV 양식을 이용하세요.");
        stage = "text";
        const result = await observedReader.read(document, context, controller.signal);
        check();
        clearTimeout(timer);
        return result;
      } catch (problem) {
        let code: unknown;
        try {
          if (problem instanceof Error) code = problem.message;
        } catch {
          /* Ignore foreign error getters. */
        }
        const fixed =
          code === "PDF_OBSERVED_PARSE_FAILED"
            ? readFailures.parse
            : code === "PDF_IMAGE_NOT_VERIFIED"
              ? "이미지가 포함된 PDF는 일부 기록의 글자층을 확인할 수 없어 추출을 중단합니다. CSV 양식으로 입력하세요."
              : code === "PDF_RASTER_LIMIT"
                ? "PDF 원문 화면을 검증하는 데 필요한 작업량이 한도를 넘었습니다. " +
                  limitRecovery +
                  " [PDF_RASTER_LIMIT]"
                : code === "PDF_TEXT_LIMIT"
                  ? "PDF 글자 수가 추출 상한을 넘습니다. CSV 양식으로 입력하세요. [PDF_TEXT_LIMIT]"
                  : readFailures[stage];
        const message = stopReason
          ? stoppedReads[stopReason]
          : problem instanceof BrowserRecordError
            ? problem.message
            : fixed;
        await destroy().catch(() => undefined);
        throw new BrowserRecordError(message);
      } finally {
        readPending = false;
      }
    },
    async render(canvas, number, source) {
      check();
      if (readPending)
        throw new BrowserRecordError("PDF 읽기가 끝난 뒤 원문을 확인하세요. [PDF_READ_PENDING]");

      if (!document) throw new BrowserRecordError(fallback);
      const generation = ++renderGeneration;
      const previous = rendering;
      cancelPreview(previous);
      await previous?.task.promise.catch(() => undefined);
      if (generation !== renderGeneration) return;
      check();
      const page = await document.getPage(number);
      if (generation !== renderGeneration) return;
      check();
      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(1.5, 900 / original.width) });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext("2d");
      if (!context) throw new BrowserRecordError("원문 화면을 그리지 못했습니다.");
      const current = {
        task: page.render({ canvas, canvasContext: context, viewport }),
        settled: false,
        cancelled: false,
      };
      rendering = current;
      try {
        await current.task.promise;
      } catch (problem) {
        if (generation !== renderGeneration) return;
        throw problem;
      } finally {
        current.settled = true;
        if (rendering === current) rendering = undefined;
      }
      if (generation !== renderGeneration) return;
      check();
      if (source) {
        const [x, y, w, h] = source.bbox;
        context.fillStyle = "rgba(255,180,0,0.25)";
        context.strokeStyle = "#9a5500";
        context.lineWidth = 2;
        context.fillRect(
          x * viewport.width,
          y * viewport.height,
          w * viewport.width,
          h * viewport.height,
        );
        context.strokeRect(
          x * viewport.width,
          y * viewport.height,
          w * viewport.width,
          h * viewport.height,
        );
      }
    },
  };
}
