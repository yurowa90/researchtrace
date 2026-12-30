"use client";

import { useState } from "react";
import { questionTimeline } from "@/lib/trace/inquiry-timeline";
import type { StudentPortfolioData } from "./student-portfolio";
import "./portfolio-questions.css";

export function PortfolioQuestions({
  entries,
  disabled,
}: {
  entries: StudentPortfolioData["entries"];
  disabled: boolean;
}) {
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const { years, options, pair } = questionTimeline(entries, first, second, "학년도");
  // Resolve both IDs against the same published snapshot and display the earlier year first.
  const selected = entries
    .filter((entry) => pair.some((q) => q.id === entry.id))
    .sort((a, b) => a.year - b.year);
  return (
    <section className="portfolio-questions portfolio-controls" aria-label="내 탐구 질문 비교">
      <h3>내 탐구 질문 비교</h3>
      {years.length < 2 ? (
        <p>
          {years.length
            ? "아직 한 학년도에만 질문이 있어요. 다른 학년도에도 질문을 기록하면 나란히 볼 수 있어요."
            : "연구 공간에서 ‘질문’을 선택해 첫 질문을 남겨 보세요. 서로 다른 학년도의 질문을 비교할 수 있어요."}
        </p>
      ) : (
        <>
          <p>서로 다른 학년도의 질문을 하나씩 골라 보세요. 이 비교 화면은 인쇄되지 않아요.</p>
          <div className="pq-pickers">
            <label>
              기준 질문
              <select
                disabled={disabled}
                value={first}
                onChange={(e) => {
                  setFirst(e.target.value);
                  setSecond("");
                }}
              >
                <option value="">질문 선택</option>
                {years
                  .flatMap((group) => group.questions)
                  .map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.label}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              다른 학년도 질문
              <select
                disabled={disabled || !options.length}
                value={second}
                onChange={(e) => setSecond(e.target.value)}
              >
                <option value="">
                  {first ? "비교할 질문 선택" : "기준 질문을 먼저 선택하세요"}
                </option>
                {options.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {selected.length === 2 && (
            <>
              <p className="pq-order">학년도순으로 읽기</p>
              <div className="pq-pair" aria-live="polite">
                {selected.map((entry) => (
                  <article key={entry.id}>
                    <small>
                      {entry.year}학년도 · {entry.id === first ? "기준 질문" : "비교 질문"}
                    </small>
                    <h4>{entry.title}</h4>
                    <p>{entry.body}</p>
                  </article>
                ))}
              </div>
              <p className="pq-prompt">
                두 질문에서 무엇을 알아보고 싶었나요? 달라진 조건이나 새로 확인하고 싶은 점을 다음
                성찰에 적어 보세요.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
