import {
  courseMetrics,
  type AnalyzedCourse,
  type CourseProjection,
} from "@/lib/trace/course-analysis";
import { emptyValueLabel } from "@/lib/trace/record-extract/value-label";

function exclusionLabel(item: AnalyzedCourse, { config }: CourseProjection) {
  const { row, unit, creditExclusion, averageExclusion } = item;
  if (creditExclusion) {
    if (row.valueStates?.credits && row.valueStates.credits !== "value")
      return `이수량 ${emptyValueLabel(row, "credits")}`;
    return creditExclusion;
  }
  if (unit !== config.unit) return unit === "credit" ? "학점 기록" : "단위 기록";
  if (row.scale === "achievement" || row.achievement.trim().toUpperCase() === "P")
    return averageExclusion;
  if (row.scale !== config.scale) return row.scale === "rank5" ? "5등급제" : "9등급제";
  return `석차등급 ${emptyValueLabel(row, "rank", row.rank === null ? "미기재" : "미확인")}`;
}

export function courseScopeSummary(projection: CourseProjection) {
  const { rows, config } = projection;
  function summarize(label: string, members: AnalyzedCourse[], empty = "지정 과목 없음") {
    const metrics = courseMetrics(members, config);
    const reasons = new Map<string, number>();
    for (const member of members) {
      if (!member.averageExclusion) continue;
      const reason = exclusionLabel(member, projection);
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    }
    const status = !rows.length
      ? "성적 미제공"
      : !members.length
        ? empty
        : metrics.held
          ? "비고 미확인"
          : reasons.size
            ? Array.from(reasons, ([reason, count]) => `${reason} ${count}건`).join(" · ")
            : "모두 산정";
    return {
      label,
      display: metrics.display,
      totalCredits: metrics.totalCredits,
      averageCredits: metrics.averageCredits,
      averageCount: metrics.held || !members.length ? null : metrics.averageCount,
      count: members.length,
      status,
    };
  }
  return [
    summarize("전 교과", rows),
    summarize(
      "주요교과",
      rows.filter(({ row }) => row.major),
    ),
    summarize(
      "권장 과목",
      rows.filter(({ row }) => row.recommended),
    ),
    summarize(
      "핵심 과목",
      rows.filter(({ row }) => row.core),
    ),
    summarize(
      "선택 교과군",
      rows.filter((item) => item.related),
      config.groups.length ? "해당 기록 없음" : "교과군 미선택",
    ),
  ];
}
