import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import type { Attachment } from "../model";
import { base64url } from "../crypto";
import { parseRecord, type ParseContext, type ParseResult, type TextPage } from "./parse";
import {
  snapshotPdfOperators,
  selectExtractionContext,
  paintedTextItems,
  reconcileCellTextItems,
} from "./read-adapter";
import { collectPageStructure, type PageStructure } from "./pdf-structure";
import { collectTextLayouts } from "./pdf-text-layout";
import { closedCells } from "./ruled-layout";
import { buildDiagnostics } from "./diagnostics";
import type { SourceRef } from "./types";

const documentGlobalCanvas = () => globalThis.document.createElement("canvas");

const assets = "/trace-pdfjs/6.3.289/";
const fallback =
  "PDF 글자층을 읽지 못했습니다. 암호·스캔본·지원하지 않는 서식은 CSV 양식으로 입력하세요.";
class BrowserRecordError extends Error {}
const readFailures = {
  fetch:
    "PDF를 가져오는 중 연결이 끊겼습니다. 잠시 뒤 추출을 다시 시작하거나 CSV 양식을 이용하세요. [PDF_FETCH]",
  integrity: "PDF 판본을 확인하지 못했습니다. 브라우저와 파일 연결을 확인하세요. [PDF_INTEGRITY]",
  module:
    "PDF 처리 모듈을 불러오지 못했습니다. 사이트 파일 연결과 브라우저를 확인하세요. [PDF_MODULE]",
  open: "PDF 문서를 여는 중 실패했습니다. 파일 연결과 PDF 처리 모듈을 확인하거나 CSV 양식을 이용하세요. [PDF_OPEN]",
  text: "PDF 글자층을 읽는 중 실패했습니다. PDF 처리 모듈과 글자층을 확인하거나 CSV 양식을 이용하세요. [PDF_TEXT]",
  parse: "PDF 구조를 분석하지 못했습니다. CSV 양식으로 입력하세요. [PDF_PARSE]",
};
const stoppedReads = {
  cancel: "추출 작업이 취소되었습니다. 추출을 다시 시작하세요. [PDF_CANCELLED]",
  timeout: "PDF 읽기 제한 시간을 넘었습니다. 잠시 뒤 추출을 다시 시작하세요. [PDF_TIMEOUT]",
  password: "암호가 필요한 PDF는 자동 추출하지 않습니다. CSV 양식을 이용하세요. [PDF_PASSWORD]",
};
export type BrowserRecordSession = {
  read(
    context: ParseContext,
  ): Promise<ParseResult & { diagnostics: ReturnType<typeof buildDiagnostics> }>;
  render(canvas: HTMLCanvasElement, page: number, source?: SourceRef): Promise<void>;
  destroy(): Promise<void>;
};
/** Authorized bytes and PDF resources stay in this disposable browser session only. */
export function browserRecordSession(studentId: string, file: Attachment): BrowserRecordSession {
  const controller = new AbortController();
  let task: PDFDocumentLoadingTask | undefined;
  let document: PDFDocumentProxy | undefined;
  let rendering: RenderTask | undefined;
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
  async function destroy(reason: keyof typeof stoppedReads = "cancel") {
    if (!disposed) stopReason = reason;
    disposed = true;
    renderGeneration++;
    controller.abort();
    clearTimeout(timer);
    rendering?.cancel();
    await task?.destroy().catch(() => undefined);
    document = undefined;
    task = undefined;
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
        if (
          !Number.isSafeInteger(file.bytes) ||
          file.bytes <= 0 ||
          file.bytes >= 1_000_000 ||
          file.contentType !== "application/pdf"
        )
          throw new BrowserRecordError(
            "추출은 1MB 미만의 글자층 PDF를 지원합니다. CSV 양식을 이용하세요.",
          );
        const response = await fetch(
          "/api/trace/files?" + new URLSearchParams({ student: studentId, id: file.id }),
          { signal: controller.signal, cache: "no-store", credentials: "same-origin" },
        );
        if (
          !response.ok ||
          !response.body ||
          !response.headers.get("content-type")?.toLowerCase().startsWith("application/pdf")
        )
          throw new BrowserRecordError("현재 학생부 PDF를 읽을 권한과 연결 상태를 확인하세요.");
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let count = 0;
        try {
          for (;;) {
            const part = await reader.read();
            check();
            if (part.done) break;
            count += part.value.byteLength;
            if (count >= 1_000_000)
              throw new BrowserRecordError(
                "추출 PDF가 1MB 한도를 넘습니다. CSV 양식을 이용하세요.",
              );
            chunks.push(part.value);
          }
        } finally {
          await reader.cancel().catch(() => undefined);
          reader.releaseLock();
        }
        const bytes = new Uint8Array(count);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.length;
        }
        chunks.length = 0;
        if (count !== file.bytes || new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-")
          throw new BrowserRecordError(
            "연결된 PDF의 크기나 형식이 변경되었습니다. 목록을 새로 불러오세요.",
          );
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
        const options = {
          data: bytes,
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
        document = await task.promise;
        check();
        if (document.numPages > 40)
          throw new BrowserRecordError("추출은 최대 40쪽까지 지원합니다. CSV 양식을 이용하세요.");
        stage = "text";
        const pages: TextPage[] = [];
        let itemCount = 0;
        let paintedCharacters = 0;
        const layoutPages: TextPage["items"][] = [];
        let nativeLayout = false;
        const imageOperators = new Set([
          pdfjs.OPS.paintImageXObject,
          pdfjs.OPS.paintInlineImageXObject,
          pdfjs.OPS.paintInlineImageXObjectGroup,
          pdfjs.OPS.paintImageXObjectRepeat,
          pdfjs.OPS.paintImageMaskXObject,
          pdfjs.OPS.paintImageMaskXObjectGroup,
          pdfjs.OPS.paintImageMaskXObjectRepeat,
          pdfjs.OPS.paintSolidColorImageMask,
        ]);
        for (let number = 1; number <= document.numPages; number++) {
          const page = await document.getPage(number);
          const operators = await page.getOperatorList();
          check();
          const hasImages = operators.fnArray.some((operator) => imageOperators.has(operator));
          const structured = ["TRACE-auto-2", "TRACE-neis-ruled-1"].includes(context.layoutVersion);
          if (hasImages && !structured)
            throw new BrowserRecordError(
              "이미지가 포함된 PDF는 일부 기록의 글자층을 확인할 수 없어 추출을 중단합니다. CSV 양식으로 입력하세요.",
            );
          const captured = structured
            ? snapshotPdfOperators(operators, pdfjs.OPS.constructPath)
            : undefined;
          const content = await page.getTextContent({ disableNormalization: structured });
          check();
          itemCount += content.items.length;
          if (itemCount > 50_000)
            throw new BrowserRecordError(
              "PDF 글자 수가 추출 상한을 넘습니다. CSV 양식을 이용하세요.",
            );
          const viewport = page.getViewport({ scale: 1 });
          let structure: PageStructure | undefined;
          if (captured) {
            if (
              !Number.isFinite(viewport.width) ||
              !Number.isFinite(viewport.height) ||
              viewport.width <= 0 ||
              viewport.height <= 0 ||
              viewport.width > 4096 ||
              viewport.height > 4096 ||
              Math.ceil(viewport.width) * Math.ceil(viewport.height) > 8_000_000
            )
              throw new BrowserRecordError(
                "PDF 화면 크기가 추출 한도를 넘습니다. CSV 양식을 이용하세요. [PDF_RASTER_LIMIT]",
              );
            const canvas = documentGlobalCanvas();
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            try {
              rendering = page.render({
                canvas,
                canvasContext: canvas.getContext("2d")!,
                viewport,
                recordOperations: true,
              });
              await rendering.promise;
              check();
              structure = collectPageStructure(
                captured,
                {
                  page: number,
                  width: viewport.width,
                  height: viewport.height,
                  transform: viewport.transform,
                },
                pdfjs.OPS,
                page.recordedBBoxes,
              );
            } finally {
              canvas.width = 1;
              canvas.height = 1;
              rendering = undefined;
            }
          }
          if (captured && structure) {
            const painted = paintedTextItems(captured, structure, pdfjs.OPS.showText);
            paintedCharacters += painted.reduce((sum, item) => sum + item.text.length, 0);
            if (paintedCharacters > 50_000)
              throw new BrowserRecordError("PDF 글자 수가 추출 상한을 넘습니다. [PDF_TEXT_LIMIT]");
            const compare = (value: string) => value.normalize("NFC").replace(/\s/gu, "");
            const sourceText = content.items
              .flatMap((item) => ("str" in item ? [item.str] : []))
              .join("");
            if (compare(sourceText) !== compare(painted.map((item) => item.text).join("")))
              throw new BrowserRecordError(
                "PDF 문자와 그리기 경계의 일치를 확인하지 못했습니다. [PDF_TEXT_COVERAGE]",
              );
          }
          pages.push({
            page: number,
            width: viewport.width,
            height: viewport.height,
            hasImages,
            structure,
            items: content.items.flatMap((item) => {
              if (!("str" in item) || !item.str.trim()) return [];
              const t = pdfjs.Util.transform(viewport.transform, item.transform);
              const height = Math.hypot(t[2], t[3]);
              return [
                {
                  text: item.str,
                  x: t[4] / viewport.width,
                  y: (t[5] - height) / viewport.height,
                  width: item.width / viewport.width,
                  height: height / viewport.height,
                  fontId: 0,
                  hasEOL: item.hasEOL,
                },
              ];
            }),
          });
          if (number === 1)
            nativeLayout =
              selectExtractionContext(pages, context).layoutVersion === "TRACE-neis-ruled-1";
          if (nativeLayout && captured && structure) {
            layoutPages.push(
              collectTextLayouts(
                captured,
                { width: viewport.width, height: viewport.height, transform: viewport.transform },
                pdfjs.OPS,
                (id) => page.commonObjs.get(id),
                structure.textPaints ?? [],
              ),
            );
          }
        }
        stage = "parse";
        const selected = selectExtractionContext(pages, context);
        if (selected.layoutVersion === "TRACE-neis-ruled-1") {
          for (let i = 0; i < pages.length; i++) {
            const page = pages[i];
            const cells = closedCells(page.page, page.structure!.rules, page.items);
            if (!cells)
              throw new BrowserRecordError("PDF 표 경계를 확인하지 못했습니다. [PDF_PARSE]");
            page.items = reconcileCellTextItems(page.items, layoutPages[i], cells);
          }
        }
        const result = parseRecord(pages, selected);
        const diagnostics = buildDiagnostics(pages, result);
        pages.length = 0;
        check();
        clearTimeout(timer);
        return { ...result, diagnostics };
      } catch (problem) {
        const message = stopReason
          ? stoppedReads[stopReason]
          : problem instanceof BrowserRecordError
            ? problem.message
            : readFailures[stage];
        await destroy();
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
      previous?.cancel();
      await previous?.promise.catch(() => undefined);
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
      const current = page.render({ canvas, canvasContext: context, viewport });
      rendering = current;
      try {
        await current.promise;
      } catch (problem) {
        if (generation !== renderGeneration) return;
        throw problem;
      } finally {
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
