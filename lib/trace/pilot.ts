import { runtimeValue } from "@/lib/site-runtime";

// This pilot excludes original PDFs until the free Worker file path is verified.
export function isTeacherPilot() {
  return runtimeValue("TRACE_PILOT_MODE") === "teacher-review";
}

export function isFeedbackOpen() {
  return isTeacherPilot() || runtimeValue("TRACE_FEEDBACK_MODE") === "open";
}

export function studentFeedbackOpen() {
  return !isTeacherPilot() && runtimeValue("TRACE_FEEDBACK_MODE") === "open";
}

export function schoolPortalFlags() {
  return {
    pilot: isTeacherPilot(),
    feedback: isFeedbackOpen(),
    studentFeedback: studentFeedbackOpen(),
  };
}

export const pilotFilesUnavailable =
  "교사 프로토타입에서는 학생부 PDF 업로드·다운로드를 제공하지 않습니다. 시트 양식과 모의 서류평가를 이용해 주세요.";
export const pilotLibraryUnavailable =
  "교사 프로토타입에서는 자료실 파일 전송과 Drive 자료 가져오기·게시를 제공하지 않습니다. 시트 양식과 모의 서류평가를 이용해 주세요.";
