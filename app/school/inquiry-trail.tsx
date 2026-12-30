"use client";

import { useMemo, useState } from "react";
import { buildTrail, trailParts, type TrailGroup } from "@/lib/trace/inquiry-trail";
import type { ReviewActivity } from "@/lib/trace/review-model";
import "./inquiry-trail.css";

type Props = {
  rows: ReviewActivity[];
  open: (id: string) => void;
  explore: (id: string) => void;
};
const period = (row: ReviewActivity) =>
  row.grade + "학년 " + (row.semester ? row.semester + "학기" : "학기 미기재");
const crossGrade = (g: TrailGroup) => g.rows.some((r) => r.grade !== g.rows[0].grade);
const crossSubject = (g: TrailGroup) =>
  new Set(g.rows.map((r) => r.subject.replace(/\s/g, "")).filter(Boolean)).size > 1;
const filters = [
  { name: "전체", matches: () => true },
  { name: "여러 학년", matches: crossGrade },
  { name: "여러 과목", matches: crossSubject },
];

export function InquiryTrail({ rows, open, explore }: Props) {
  const { groups, isolated } = useMemo(() => buildTrail(rows), [rows]);
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState(0);
  const list = groups.filter(filters[filter].matches);
  const active = list.find((g) => g.term === term) ?? list[0];
  return (
    <section className="inq-trail" aria-label="학년·교과 탐구 흐름">
      <div className="trail-intro">
        <div>
          <h5>학년·교과 탐구 흐름</h5>
          <p>
            세특 두 곳 이상에 나온 교과 개념을 모았습니다. 같은 말이 다시 나와도 후속 탐구나 성장을
            뜻하지는 않습니다.
          </p>
        </div>
        <div className="trail-filters" role="group" aria-label="공통 개념 범위">
          {filters.map((f, i) => (
            <button
              key={f.name}
              type="button"
              aria-pressed={filter === i}
              onClick={() => setFilter(i)}
            >
              {f.name} {groups.filter(f.matches).length}
            </button>
          ))}
        </div>
      </div>
      {active ? (
        <>
          <div className="trail-topics" role="group" aria-label="공통 개념">
            {list.map((g) => (
              <button
                key={g.term}
                type="button"
                aria-pressed={active === g}
                onClick={() => setTerm(g.term)}
              >
                {g.term} · {g.rows.length}건
              </button>
            ))}
          </div>
          <TrailDetail key={active.term} group={active} open={open} explore={explore} />
        </>
      ) : (
        <p role="status">
          {groups.length
            ? "이 범위에서 반복된 개념이 없습니다."
            : "두 곳 이상에서 일치하는 교과 개념이 없습니다. 세특별로 직접 탐색하세요."}
        </p>
      )}
      {isolated.length > 0 && (
        <details className="trail-rest">
          <summary>공통 개념이 확인되지 않은 세특 · {isolated.length}건</summary>
          <div>
            {isolated.map((r) => (
              <button key={r.id} type="button" onClick={() => explore(r.id)}>
                {period(r)} · {r.subject} {r.sourcePage && "· " + r.sourcePage + "쪽"}
              </button>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

// One selected concept is the hub. Only direct mentions are rendered.
// Keep every row accessible in the evidence list even when the diagram is paged.
function TrailDetail({
  group,
  open,
  explore,
}: Pick<Props, "open" | "explore"> & { group: TrailGroup }) {
  const { term, rows } = group;
  const [selectedId, choose] = useState(rows[0].id);
  const index = Math.max(
    0,
    rows.findIndex((r) => r.id === selectedId),
  );
  const [listOnly, toggle] = useState(false);
  const start = Math.floor(index / 6) * 6;
  const visible = rows.slice(start, start + 6);
  const selected = rows[index];
  const height = Math.max(208, visible.length * 72 + 24);
  const mid = height / 2;
  return (
    <div className="trail-detail">
      <div className="trail-overview">
        <div className="trail-switch">
          <strong>{term}</strong>
          <button type="button" onClick={() => toggle(!listOnly)}>
            {listOnly ? "그림으로 보기" : "근거 목록 보기"}
          </button>
        </div>
        {!listOnly && (
          <div
            className="trail-plot"
            role="group"
            aria-label={term + " 직접 연결 그래프"}
            style={{ height }}
          >
            <svg viewBox={"0 0 1000 " + height} preserveAspectRatio="none" aria-hidden="true">
              {visible.map((row, i) => {
                const y = ((i + 0.5) * height) / visible.length;
                return (
                  <path
                    key={row.id}
                    d={`M 235 ${mid} C 405 ${mid} 390 ${y} 560 ${y}`}
                    className={start + i === index ? "is-current" : ""}
                  />
                );
              })}
            </svg>
            <div className="trail-hub">
              <strong>{term}</strong>
              <small>세특 {rows.length}건</small>
            </div>
            <div className="trail-points">
              {visible.map((row, i) => (
                <button
                  type="button"
                  key={row.id}
                  aria-pressed={index === start + i}
                  onClick={() => choose(row.id)}
                >
                  <span>
                    {start + i + 1}. {period(row)}
                  </span>
                  <strong>{row.subject}</strong>
                </button>
              ))}
            </div>
          </div>
        )}
        {listOnly ? (
          <div className="trail-all">
            {rows.map((r, i) => (
              <button
                key={r.id}
                type="button"
                onClick={() => choose(r.id)}
                aria-pressed={index === i}
              >
                {period(r)} · {r.subject} · {i + 1}
              </button>
            ))}
          </div>
        ) : (
          rows.length > 6 && (
            <div className="trail-switch">
              <button
                type="button"
                disabled={start === 0}
                onClick={() => choose(rows[start - 6].id)}
              >
                이전 묶음
              </button>
              <small>
                {start + 1}–{start + visible.length} / {rows.length}
              </small>
              <button
                type="button"
                disabled={start + 6 >= rows.length}
                onClick={() => choose(rows[start + 6].id)}
              >
                다음 묶음
              </button>
            </div>
          )
        )}
        <small>
          선을 따라 과목을 누르면 해당 문장을 확인합니다. 학기가 없는 기록은 학년 안에서 시점을
          추정하지 않습니다.
        </small>
      </div>
      <div className="trail-inspector">
        <h5>원문에서 확인할 대목</h5>
        <article aria-live="polite">
          <small>
            {period(selected)} · {selected.subject}{" "}
            {selected.sourcePage && " · " + selected.sourcePage + "쪽"}
          </small>
          <p>
            {trailParts(selected.text, term).map((part, i) =>
              part.mark ? <mark key={i}>{part.text}</mark> : part.text,
            )}
          </p>
        </article>
        <div className="trail-links">
          {rows.map((row, i) => (
            <div key={row.id} className={i === index ? "trail-current" : ""}>
              <button
                type="button"
                onClick={() => {
                  choose(row.id);
                  open(row.id);
                }}
                aria-label={`근거 확인 ${period(row)} ${row.subject} ${i + 1}`}
              >
                {i + 1}. {period(row)} · {row.subject} ↗
              </button>
              <button
                type="button"
                onClick={() => explore(row.id)}
                aria-label={`탐구 연결로 보기 ${period(row)} ${row.subject} ${i + 1}`}
              >
                탐구 연결로 보기
              </button>
            </div>
          ))}
        </div>
        <small>
          과목명을 누르면 원문 근거가 열립니다. ‘탐구 연결로 보기’에서 학생 기록과 비교할 수
          있습니다.
        </small>
      </div>
    </div>
  );
}
