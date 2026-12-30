import type { Attachment } from "../model";

// Inclusive limit for a reviewed source PDF. JSON requests and storage have separate limits.
export const PDF_READ_LIMIT = 16 * 1024 * 1024;

function validSize(bytes: number) {
  return Number.isSafeInteger(bytes) && bytes > 0;
}

export function recordPdfSize(bytes: number) {
  return validSize(bytes) ? bytes.toLocaleString("ko-KR") + "바이트" : "크기 미확인";
}

// Passing the size check says nothing about the contents or the user's permissions.
export function recordPdfBlock(file: Pick<Attachment, "bytes" | "contentType">): string | null {
  if (!validSize(file.bytes) || file.contentType !== "application/pdf") {
    return "파일 정보를 확인할 수 없어 자동 추출을 시작할 수 없습니다.";
  }
  return file.bytes > PDF_READ_LIMIT
    ? "자동 추출은 " + recordPdfSize(PDF_READ_LIMIT) + " 이하의 PDF만 지원합니다."
    : null;
}
