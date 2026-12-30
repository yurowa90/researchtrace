"use client";
import { useState } from "react";
import type { ResearchNote } from "@/lib/trace/inquiry-links";
import { questionTimeline } from "@/lib/trace/inquiry-timeline";
import "./inquiry-timeline.css";

export function InquiryTimeline({
  notes,
  selected,
  onSelect,
}: {
  notes: ResearchNote[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const [comparison, setComparison] = useState<{ first: string; second: string }>();
  const compared = comparison?.first === selected ? comparison.second : "";
  const { years, options, pair } = questionTimeline(notes, selected, compared);
  // Drop stale IDs when either selection leaves the page or is no longer eligible.
  if (comparison && !pair.length) setComparison(undefined);

  return (
    <section className="inq-timeline" aria-label="학생 질문 타임라인">
      <h5>학생 질문 타임라인</h5>
      {years.length ? (
        <>
          <small>
            현재 페이지의 질문입니다. 제목을 고르면 본문을 볼 수 있습니다. 같은 연도 안에서는 작성
            순서를 알 수 없습니다.
          </small>
          <div className="inq-years">
            {years.map(({ year, questions }) => (
              <div className="inq-year" key={year}>
                <strong>{year}년</strong>
                <div className="inq-question-chips">
                  {questions.map(({ id, label }) => (
                    <button
                      type="button"
                      key={id}
                      aria-pressed={selected === id}
                      onClick={() => onSelect(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {options.length > 0 && (
            <label>
              다른 연도 질문
              <select
                aria-label="다른 연도 질문"
                value={compared}
                onChange={(event) => {
                  const second = event.target.value;
                  setComparison(second ? { first: selected, second } : undefined);
                }}
              >
                <option value="">나란히 읽을 질문 선택</option>
                {options.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {pair.length > 0 && (
            <section className="inq-question-pair" aria-label="연도별 질문 비교">
              {pair.map(({ id, label, body }) => (
                <article key={id}>
                  <h5>{label}</h5>
                  <p>{body}</p>
                </article>
              ))}
            </section>
          )}
          <small>
            {years.length === 1
              ? "이 페이지에는 한 연도의 질문만 있습니다."
              : "서로 다른 연도의 질문을 골라 표현과 근거를 직접 비교하세요."}{" "}
            세특과의 관련성이나 질문의 발전 여부는 교사가 판단합니다.
          </small>
        </>
      ) : (
        <small>현재 페이지에 학생이 작성한 질문이 없습니다.</small>
      )}
    </section>
  );
}
