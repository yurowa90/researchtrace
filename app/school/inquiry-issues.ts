import { inquiryPerspectives } from "@/lib/trace/inquiry-perspectives";
import type { MapLayer } from "@/lib/trace/record-map-model";

export const topicLabels = {
  different: "판단 다름",
  hold: "보류 포함",
  missed: "추천 누락 포함",
  noQuestion: "교사 질문 없음",
};
type Topic = keyof typeof topicLabels;

function priority({ topics }: { topics: Topic[] }) {
  if (topics.includes("different")) return 0;
  if (topics.includes("hold")) return 1;
  if (topics.includes("missed")) return 2;
  return 3;
}

// Compare explicit choices only. Optional questions have no effect on ordering.
export function inquiryIssues(layers: MapLayer[]) {
  return inquiryPerspectives(layers)
    .map((row) => {
      const choices = row.perspectives.map(({ judgment }) => judgment.verdict);
      const topics: Topic[] = [];
      if (choices[0] !== choices[1]) topics.push("different");
      if (choices.includes("hold")) topics.push("hold");
      if (choices.includes("missed")) topics.push("missed");
      if (row.perspectives.every(({ judgment }) => !judgment.question.trim()))
        topics.push("noQuestion");
      return { ...row, topics };
    })
    .sort((a, b) => priority(a) - priority(b));
}
