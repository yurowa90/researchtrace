"use client";
import { catalog, type Activity } from "@/lib/trace/inquiry-links";
import type { InquiryJudgment } from "@/lib/trace/record-map-model";
import type { ReviewActivity } from "@/lib/trace/review-model";
import "./inquiry-judgment.css";

export const verdicts = {
  fit: "적합",
  reject: "부적합",
  hold: "보류",
  missed: "추천 누락",
} as const;
const ranked = ["fit", "reject", "hold"] as const;
const manual = ["missed", "hold"] as const;

export function JudgmentList({
  items,
  rows,
  choose,
}: {
  items: InquiryJudgment[];
  rows: ReviewActivity[];
  choose: (id: string, activity: Activity) => void;
}) {
  if (!items.length) return null;
  return (
    <details className="inq-reviews">
      <summary>
        검토한 활동 {items.length}개 · 이유 미입력 {items.filter((j) => !j.reason.trim()).length}개
      </summary>
      <div>
        {items.map((j) => {
          const row = rows.find((r) => r.id === j.evidenceId);
          const activity = catalog.find((a) => a.id === j.activityId);
          if (!row || !activity) return null;
          return (
            <button
              key={JSON.stringify([row.id, activity.id])}
              type="button"
              onClick={() => choose(row.id, activity)}
            >
              <strong>{verdicts[j.verdict]}</strong> {row.grade}학년 {row.subject} · {activity.id}{" "}
              {activity.title}
              <small>{j.reason || "판단 이유를 입력해 주세요."}</small>
            </button>
          );
        })}
      </div>
    </details>
  );
}

export function JudgmentEditor({
  items,
  evidenceId,
  activity,
  rank,
  locked,
  update,
}: {
  items: InquiryJudgment[];
  evidenceId: string;
  activity: Activity;
  rank: number;
  locked: boolean;
  update: (next: InquiryJudgment[]) => void;
}) {
  const current = items.find((j) => j.evidenceId === evidenceId && j.activityId === activity.id);
  const onList = rank > 0 && rank <= 5;
  const full = !current && items.length >= 80;
  const disabled = locked || full;
  function replace(next?: InquiryJudgment) {
    if (disabled) return;
    if (!current) {
      if (next) update([...items, next]);
      return;
    }
    update(
      next ? items.map((j) => (j === current ? next : j)) : items.filter((j) => j !== current),
    );
  }
  return (
    <section aria-label="추천 검토" className="inq-decision">
      <div>
        <h5>추천 검토</h5>
        <strong>
          {onList
            ? "표시 후보 · " + rank + "순위"
            : rank
              ? "표시 범위 밖 · " + rank + "순위"
              : "추천 조건 미충족"}
        </strong>
      </div>
      <small>
        이 사례가 세특을 해석하는 데 도움이 되는지 판단하세요. 학생에 대한 평가로 사용하지 않습니다.
      </small>
      <div role="group" aria-label="추천 판단">
        {(onList ? ranked : manual).map((verdict) => (
          <button
            type="button"
            key={verdict}
            disabled={disabled}
            aria-pressed={current?.verdict === verdict}
            onClick={() =>
              replace({
                evidenceId,
                activityId: activity.id,
                verdict,
                reason: current?.reason ?? "",
                question: current?.question ?? "",
              })
            }
          >
            {verdicts[verdict]}
          </button>
        ))}
      </div>
      {current && (
        <>
          <label>
            판단 이유
            <textarea
              aria-label="판단 이유"
              value={current.reason}
              maxLength={600}
              disabled={disabled}
              aria-invalid={!current.reason.trim()}
              placeholder="원문에서 확인한 근거와 판단을 적어 주세요."
              onChange={(e) => replace({ ...current, reason: e.target.value })}
            />
          </label>
          <label>
            후속 상담 질문
            <textarea
              aria-label="후속 상담 질문"
              value={current.question}
              maxLength={300}
              disabled={disabled}
              placeholder="선택 사항 · 학생에게 다음에 물어볼 내용"
              onChange={(e) => replace({ ...current, question: e.target.value })}
            />
          </label>
          {!disabled && (
            <button type="button" onClick={() => replace()}>
              판단 지우기
            </button>
          )}
        </>
      )}
      <small>
        {locked
          ? "내 비공개 초안에서만 수정할 수 있습니다."
          : full
            ? "한 지도에 80개까지 검토할 수 있습니다."
            : "지도 하단에서 비공개 초안을 저장하세요. 작성자와 관리자가 확인할 수 있고, 지도를 공유하면 담당 교사도 볼 수 있습니다. 학생 기록 원문을 옮겨 적지 마세요."}
      </small>
    </section>
  );
}
