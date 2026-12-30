"use client";

import { useState } from "react";
import { patternById } from "@/lib/trace/inquiry-links";
import { inquiryIssues, topicLabels } from "./inquiry-issues";
import type { MapLayer } from "@/lib/trace/record-map-model";
import "./inquiry-perspectives.css";

import { verdicts } from "./inquiry-judgment";

export function InquiryPerspectives({
  layers,
  open,
}: {
  layers: MapLayer[];
  open: (revision: number, id: string) => void;
}) {
  const rows = inquiryIssues(layers);
  if (!rows.length) return null;
  return (
    <IssueList
      key={JSON.stringify(layers.map(({ id, dataRevision }) => [id, dataRevision]))}
      rows={rows}
      open={open}
    />
  );
}

function IssueList({
  rows,
  open,
}: {
  rows: ReturnType<typeof inquiryIssues>;
  open: (revision: number, id: string) => void;
}) {
  const [filter, setFilter] = useState("all");
  const matching = (value: string) =>
    value === "all" ? rows : rows.filter((row) => row.topics.some((topic) => topic === value));
  const visible = matching(filter);
  return (
    <section className="inq-perspectives" aria-label="탐구 추천 판단 비교">
      <h5>탐구 추천 판단 비교</h5>
      <p className="map-muted">
        같은 세특과 연수 활동에서 두 교사가 다른 판단을 고른 경우를 먼저 보여 줍니다. 판단이 같아도
        근거와 해석은 다를 수 있습니다.
      </p>
      <label className="map-field">
        <span>판단 비교 필터</span>
        <select
          aria-label="판단 비교 필터"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="all">전체 · {rows.length}건</option>
          {Object.entries(topicLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label} · {matching(value).length}건
            </option>
          ))}
        </select>
      </label>
      <p className="map-muted" aria-live="polite">
        {visible.length ? visible.length + "건 표시" : "선택한 조건에 해당하는 비교가 없습니다."} 한
        사례가 여러 조건에 해당할 수 있습니다. 토론 의견을 쓰기 전에 대상 지도를 확인하세요.
      </p>
      {visible.map(({ revision, evidenceId, activity, prompt, perspectives, topics }) => (
        <article key={JSON.stringify([revision, evidenceId, activity.id])}>
          <header>
            <h6>
              {activity.id} · {activity.title}
            </h6>
            <button type="button" onClick={() => open(revision, evidenceId)}>
              세특 원문 열기 · {evidenceId} · v{revision}
            </button>
          </header>
          <p>
            <strong>
              {topics.includes("different") ? topicLabels.different : "같은 판단 선택"}
            </strong>
            {topics
              .filter((topic) => topic !== "different")
              .map((topic) => (
                <span key={topic}> · {topicLabels[topic]}</span>
              ))}
          </p>
          <div className="map-compare-grid">
            {perspectives.map(({ layerId, authorName, title, judgment }) => (
              <div key={layerId}>
                <p>
                  {authorName} · {title}
                </p>
                <strong>{verdicts[judgment.verdict]}</strong>
                <dl>
                  <dt>판단 이유</dt>
                  <dd>{judgment.reason || "미입력"}</dd>
                  <dt>교사 질문</dt>
                  <dd>{judgment.question || "미입력"}</dd>
                </dl>
              </div>
            ))}
          </div>
          <details>
            <summary>교사 토론에서 확인할 근거</summary>
            <p>
              {topics.includes("different")
                ? "각자 판단을 내릴 때 근거로 삼은 세특 문장은 어디인가요?"
                : "두 분이 근거로 삼은 행동과 그 해석은 어떻게 같거나 다른가요?"}
            </p>
            {topics.includes("hold") && <p>판단을 보류한 이유와 더 필요한 관찰은 무엇인가요?</p>}
            {topics.includes("missed") && <p>추천 목록에 없던 이 사례를 어떤 단서로 찾았나요?</p>}
            <dl>
              <dt>연수 사례 기준</dt>
              <dd>{activity.criterion}</dd>
              <dt>필요한 근거</dt>
              <dd>{patternById.get(activity.pattern)?.need}</dd>
              <dt>보류 조건</dt>
              <dd>
                {activity.exclusion} {patternById.get(activity.pattern)?.hold}
              </dd>
            </dl>
          </details>
          <div className="inq-prompt">
            <strong>상담 질문 제안 · 연수자료 {activity.pattern}</strong>
            <p>{prompt}</p>
            <small>자료집의 예시 질문입니다. 두 교사의 합의나 학생의 수행을 뜻하지 않습니다.</small>
          </div>
        </article>
      ))}
    </section>
  );
}
