import type { StudentPortfolioData } from "./student-portfolio";

type Entry = StudentPortfolioData["entries"][number];
type Counts = Record<Entry["kind"], number>;

const koreaDate = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function promptFor({ plan, activity, reflection, question, feedback }: Counts) {
  if (!plan) {
    if (activity) return "활동을 시작할 때 궁금했던 점과 그때 선택한 방법을 계획에 정리해 보세요.";
    if (question) return "질문 하나를 골라 어떤 자료나 관찰로 답을 찾을지 계획에 적어 보세요.";
    if (feedback) return "공개된 피드백에서 더 알아보고 싶은 점을 찾아 탐구 질문을 만들어 보세요.";
    return "성찰에서 더 알아보고 싶은 점을 골라 다음 계획을 세워 보세요.";
  }
  if (!activity)
    return "계획에서 실제로 해 본 일이 있다면 과정과 관찰한 결과를 활동에 적어 보세요.";
  if (!reflection) return "활동에서 예상과 달랐던 점과 그 이유를 성찰에 적어 보세요.";
  if (feedback) return "공개된 피드백에서 다음 탐구에 활용할 제안을 하나 골라 보세요.";
  return "성찰을 다시 읽고 다음 탐구에서 바꿔 볼 조건을 질문으로 남겨 보세요.";
}

// Only summarize entries already returned by the student portfolio endpoint.
export function portfolioOverview(records: Entry[], year: string, kind: string) {
  const years = [...new Set(records.map((entry) => entry.year))].sort((a, b) => b - a);
  const scoped = records.filter((entry) => !year || String(entry.year) === year);
  const groups = years
    .filter((value) => !year || String(value) === year)
    .map((value) => {
      const counts: Counts = { plan: 0, activity: 0, reflection: 0, question: 0, feedback: 0 };
      const dates = new Map<Entry["kind"], number>();
      for (const entry of scoped) {
        if (entry.year !== value) continue;
        counts[entry.kind]++;
        const previous = dates.get(entry.kind) ?? -Infinity;
        dates.set(entry.kind, Math.max(previous, Date.parse(entry.createdAt)));
      }
      const latest: Partial<Record<Entry["kind"], string>> = {};
      for (const [key, time] of dates) {
        latest[key] = Number.isFinite(time)
          ? koreaDate.format(time).replace(/\s/g, "").replace(/\.$/, "")
          : "시각 확인 필요";
      }
      return { year: value, counts, latest, prompt: promptFor(counts) };
    });
  return { years, groups, entries: scoped.filter((entry) => !kind || entry.kind === kind) };
}
