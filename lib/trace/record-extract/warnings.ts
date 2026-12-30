import type { ExtractionIssue } from "./types";

export const nameMask = "[이름 가림]";
export const warningLabels = {
  masked: "창체 이름 가림",
  attendance: "출결 공란",
  clubBlank: "동아리 특기사항 공란",
  remark: "성적 비고 미확인",
  scale: "성적 체계 예외",
  credits: "미이수 과목 학점 누락",
  missing: "기재 여부 확인",
  behavior: "행동특성 분량",
  subject: "교과 세특 분량",
  creative: "창체 분량",
  individual: "개인별 세특 분량",
  length: "본문 분량",
  other: "추가 확인",
};

export function warningGroup(
  issue: ExtractionIssue,
  kinds: readonly string[],
): keyof typeof warningLabels {
  switch (issue.code) {
    case "MISSING_VALUE":
      if (/^activities\/[^/]+\/redacted_name$/.test(issue.path)) return "masked";
      if (issue.path === "sections/6") return "clubBlank";
      if (/^grades\/\d+$/.test(issue.path)) return "credits";
      return "missing";
    case "ATTENDANCE_INCOMPLETE":
      return "attendance";
    case "REMARK_UNRESOLVED":
      return "remark";
    case "ROW_SCALE_EXCEPTION":
      return "scale";
    case "TEXT_LENGTH_EXCEEDED": {
      const index = /^activities\/(\d+)$/.exec(issue.path)?.[1];
      const kind = index === undefined ? undefined : kinds[Number(index)];
      return kind === "creative" ||
        kind === "subject" ||
        kind === "behavior" ||
        kind === "individual"
        ? kind
        : "length";
    }
    default:
      return "other";
  }
}

export function warningSummary(issues: ExtractionIssue[], kinds: readonly string[]) {
  const counts: Partial<Record<keyof typeof warningLabels, number>> = {};
  for (const issue of issues) {
    if (issue.severity !== "warning") continue;
    const key = warningGroup(issue, kinds);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

export function warningAdvice(group: keyof typeof warningLabels) {
  switch (group) {
    case "masked":
      return "이름과 같은 표현을 가렸습니다. 원문에서 가림 위치와 나머지 본문을 대조하세요. 잘못 가린 행은 제외하세요.";
    case "attendance":
      return "빈칸이나 점을 0으로 바꾸지 말고 수업일수와 사유별 횟수를 대조하세요.";
    case "clubBlank":
      return "동아리 활동 시간과 특기사항 공란을 확인하세요. 빈 본문은 활동으로 저장하지 않습니다.";
    case "remark":
      return "해당 성적 행에서 비고 원문을 따로 확인하세요.";
    case "scale":
      return "과목에 적용된 등급과 성취도 체계를 확인하세요.";
    case "credits":
      return "미이수 표기와 학점 공란을 확인하세요. 이 과목은 성적에 포함되지 않습니다.";
    case "creative":
    case "subject":
    case "behavior":
    case "individual":
    case "length":
      return "분량 기준을 넘었습니다. 본문을 자르지 않았으니 앞뒤 문장과 다음 쪽 연결을 확인하세요.";
    default:
      return "원문에서 누락이나 잘못 읽은 값이 있는지 확인하세요.";
  }
}
