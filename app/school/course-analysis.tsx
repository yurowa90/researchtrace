"use client";

import { useId, useState } from "react";
import type { GradeRow } from "@/lib/trace/review-model";
import { emptyValueLabel } from "@/lib/trace/record-extract/value-label";
import {
  coursePresets,
  courseAnalysisCsv,
  projectCourseAnalysis,
  updateCourseSelection,
  initialCourseSelection,
  formatCourseAmount as number,
  type CourseSelection,
  type CoursePreset,
  type CourseProjection,
  type CourseUnit,
  type CourseMetadata,
} from "@/lib/trace/course-analysis";
import { courseScopeSummary } from "./course-scope-summary";
import "./course-analysis.css";

const units = ["credit", "unit"] as const;
const unitLabel = (unit: CourseUnit) => (unit === "credit" ? "학점" : "단위");
const colors = [
  "#126a70",
  "#ad552b",
  "#555eaa",
  "#637b37",
  "#923b72",
  "#556879",
  "#8b6c24",
  "#397557",
];

export function CourseAnalysis({
  rows,
  metadata,
}: {
  rows: GradeRow[];
  metadata?: CourseMetadata;
}) {
  const titleId = useId();
  const [selection, setSelection] = useState<CourseSelection>(() => initialCourseSelection(rows));
  const projection = projectCourseAnalysis(rows, selection);
  const selectedGroups = selection.groups.map((group) => group || "교과군 미입력").join(" · ");
  const missingGroups =
    selection.preset === "custom"
      ? []
      : coursePresets[selection.preset].groups.filter(
          (group) => !projection.groups.includes(group),
        );
  const update = (action: Parameters<typeof updateCourseSelection>[1]) =>
    setSelection((current) => updateCourseSelection(current, action, projection.groups));
  const exportCsv = () => {
    const url = URL.createObjectURL(
      new Blob([courseAnalysisCsv(projection, metadata)], { type: "text/csv;charset=utf-8" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "trace-course-analysis.csv";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="review-card course-analysis" aria-labelledby={titleId}>
      <div className="course-analysis-heading">
        <h3 id={titleId}>교과 이수·성취 분석</h3>
        <button type="button" onClick={exportCsv} disabled={!projection.rows.length}>
          분석 CSV 내보내기
        </button>
      </div>
      <p className="review-source">
        선택한 학년의 제공 기록을 집계합니다. 전체 합계는 졸업 총이수량이 아닙니다. 단위와 학점은
        각각 계산하고, 5등급과 9등급은 환산하지 않습니다.
      </p>
      <fieldset className="course-group-selection">
        <legend>관련 교과군 직접 선택</legend>
        <label className="course-preset-label">
          교과군 예시
          <select
            aria-label="관련 교과군 예시"
            value={selection.preset}
            onChange={(event) =>
              update({ type: "preset", preset: event.target.value as CoursePreset })
            }
          >
            <option value="custom">직접 선택</option>
            {Object.entries(coursePresets).map(([value, preset]) => (
              <option key={value} value={value}>
                {preset.label}
              </option>
            ))}
          </select>
        </label>
        <div className="course-group-options">
          {projection.groups.map((group) => (
            <label key={group}>
              <input
                type="checkbox"
                checked={selection.groups.includes(group)}
                onChange={(event) =>
                  update({ type: "group", group, checked: event.target.checked })
                }
              />
              {group || "교과군 미입력"}
            </label>
          ))}
        </div>
        <p className="review-source">
          예시는 공식 권장 교과가 아닙니다. 예시와 이름이 같은 등록 교과군만 선택하며, 직접 변경하면
          직접 선택으로 유지합니다.
        </p>
        {missingGroups.length > 0 && (
          <p className="review-source">
            예시 중 제공 기록에 없는 교과군은 선택되지 않았습니다. ({missingGroups.join(" · ")})
          </p>
        )}
      </fieldset>
      <div className="review-filter-row course-analysis-filters">
        <label>
          학년 범위
          <select
            aria-label="분석 학년 범위"
            value={selection.grade}
            onChange={(event) =>
              setSelection((current) => ({
                ...current,
                grade: event.target.value as CourseSelection["grade"],
              }))
            }
          >
            <option value="all">전체 학년</option>
            {[1, 2, 3].map((grade) => (
              <option key={grade} value={grade}>
                {grade}학년
              </option>
            ))}
          </select>
        </label>
        <label>
          평균 방식
          <select
            aria-label="분석 평균 방식"
            value={selection.average}
            onChange={(event) =>
              setSelection((current) => ({
                ...current,
                average: event.target.value as CourseSelection["average"],
              }))
            }
          >
            <option value="weighted">이수량 가중평균</option>
            <option value="simple">과목 단순평균</option>
          </select>
        </label>
        <label>
          성적 체계
          <select
            aria-label="분석 성적 체계"
            value={selection.scale}
            onChange={(event) =>
              setSelection((current) => ({
                ...current,
                scale: event.target.value as CourseSelection["scale"],
              }))
            }
          >
            <option value="rank9">9등급제</option>
            <option value="rank5">5등급제</option>
          </select>
        </label>
        <label>
          추이 이수 단위
          <select
            aria-label="추이 이수 단위"
            value={selection.unit}
            onChange={(event) =>
              setSelection((current) => ({ ...current, unit: event.target.value as CourseUnit }))
            }
          >
            <option value="credit">학점 기록</option>
            <option value="unit">단위 기록</option>
          </select>
        </label>
      </div>
      <h4>교과 범위별 누적 성적</h4>
      <div className="review-table-wrap">
        <table>
          <caption>
            <span className="review-sr-only">교과 범위별 누적 성적 · </span>
            {selection.grade === "all" ? "전체 학년" : `${selection.grade}학년`} ·{" "}
            {selection.scale === "rank5" ? "5" : "9"}등급제 · {unitLabel(selection.unit)} 기록
            {selectedGroups && ` · 선택 교과군 (${selectedGroups})`}
          </caption>
          <thead>
            <tr>
              <th scope="col">교과 범위</th>
              <th scope="col">{selection.average === "weighted" ? "가중평균" : "단순평균"} 등급</th>
              <th scope="col">산정 / 이수 {unitLabel(selection.unit)}</th>
              <th scope="col">산정 / 전체 과목 수</th>
              <th scope="col">평균 제외 사유 · 자료 상태</th>
            </tr>
          </thead>
          <tbody>
            {courseScopeSummary(projection).map((scope) => (
              <tr key={scope.label}>
                <th scope="row">{scope.label}</th>
                <td>
                  <strong>{scope.display}</strong>
                </td>
                <td>
                  {number(scope.averageCredits)} / {number(scope.totalCredits)}
                </td>
                <td>
                  {scope.averageCount === null ? "—" : `${scope.averageCount} / ${scope.count}`}
                </td>
                <td>{scope.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="review-source">
        학기별 과목 기록을 모아 계산합니다. 주요·권장·핵심은 자료에 지정된 과목만 포함하며 서로 겹칠
        수 있습니다. 지정 과목이 없어도 미이수를 뜻하지 않습니다. 학교·지원자와의 비교는 아래 학업
        기초에서 전 교과·주요·권장·핵심 중 한 범위를 선택해 확인하세요.
      </p>
      <div className="review-table-wrap">
        <table>
          <caption>이수량 요약 · 학점과 단위 별도 집계</caption>
          <thead>
            <tr>
              <th>이수 단위</th>
              <th>전체 이수량</th>
              <th>선택 교과군 이수량</th>
              <th>선택 교과군 비중</th>
              <th>집계 과목 수</th>
            </tr>
          </thead>
          <tbody>
            {units.map((unit) => {
              const t = projection.totals[unit];
              return (
                <tr key={unit}>
                  <th>{unitLabel(unit)}</th>
                  <td>{number(t.total)}</td>
                  <td>{number(t.related)}</td>
                  <td>{t.share === null ? "—" : `${number(t.share)}%`}</td>
                  <td>{t.count}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="review-source" role="status" aria-live="polite">
        선택 교과군: {selectedGroups || "선택 없음"}. 이수 집계 제외 {projection.excludedCount}과목.
        미확인 이수량·단위는 집계에서 제외하며 아래 원자료에 이유를 표시합니다.
      </p>
      {!rows.length && (
        <p className="review-empty">
          등록된 성적 자료가 없습니다. 자료가 제공되면 교과군별 이수량과 추이를 확인할 수 있습니다.
        </p>
      )}
      <h4>학년별 이수량</h4>
      <div className="review-table-wrap">
        <table>
          <caption>학년별 교과군 이수량</caption>
          <thead>
            <tr>
              <th>학년</th>
              <th>이수 단위</th>
              {projection.groups.map((group) => (
                <th key={group}>
                  {group || "교과군 미입력"}
                  {selection.groups.includes(group) && (
                    <span className="course-related-label">선택</span>
                  )}
                </th>
              ))}
              <th>전체</th>
              <th>선택 교과군</th>
              <th>비중</th>
            </tr>
          </thead>
          <tbody>
            {projection.years.flatMap((year) =>
              units.map((unit) => {
                const t = year.totals[unit];
                return (
                  <tr key={`${year.grade}-${unit}`}>
                    <th>{year.grade}학년</th>
                    <td>{unitLabel(unit)}</td>
                    {year.groups.map((group) => (
                      <td key={group.group}>{number(group[unit])}</td>
                    ))}
                    <td>{number(t.total)}</td>
                    <td>{number(t.related)}</td>
                    <td>{t.share === null ? "—" : `${number(t.share)}%`}</td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>
      <div className="course-chart-pair">
        <div>
          <h4>전 교과·선택 교과군 6학기 추이</h4>
          <CourseTrend
            projection={projection}
            lines={[
              {
                name: "전 교과",
                color: colors[0],
                values: projection.semesters.map((s) => s.all.mean),
                displays: projection.semesters.map((s) => s.all.display),
              },
              {
                name: "선택 교과군",
                color: colors[1],
                values: projection.semesters.map((s) => s.related.mean),
                displays: projection.semesters.map((s) => s.related.display),
              },
            ]}
          />
        </div>
        <div>
          <h4>선택 교과군별 6학기 추이</h4>
          <CourseTrend
            projection={projection}
            lines={selection.groups.map((group, index) => ({
              name: group || "교과군 미입력",
              color: colors[index % colors.length],
              dash: index >= colors.length ? "6 4" : undefined,
              values: projection.semesters.map(
                (s) => s.groups.find((g) => g.group === group)?.mean ?? null,
              ),
              displays: projection.semesters.map(
                (s) => s.groups.find((g) => g.group === group)?.display ?? "—",
              ),
            }))}
          />
        </div>
      </div>
      <p className="review-source">
        {unitLabel(selection.unit)} 기록 · {selection.scale === "rank5" ? "5" : "9"}등급제 ·{" "}
        {selection.average === "weighted" ? "이수량 가중평균" : "과목 단순평균"}. 숫자가 낮을수록
        높은 등급이며 빈 학기는 선으로 연결하지 않습니다. 화면 평균은 정확한 분수로 소수 둘째
        자리까지 반올림합니다. CSV는 계산값과 화면 표시 평균을 함께 제공합니다.
      </p>
      <div className="review-table-wrap">
        <table>
          <caption>6학기 평균과 산정 범위</caption>
          <thead>
            <tr>
              <th>학기</th>
              <th>전 교과 평균</th>
              <th>선택 교과군 평균</th>
              <th>전 교과 산정 / 전체 {unitLabel(selection.unit)}</th>
              <th>선택 교과군 산정 / 전체 {unitLabel(selection.unit)}</th>
              <th>전 교과 / 선택 산정 과목 수</th>
              <th>자료 상태</th>
            </tr>
          </thead>
          <tbody>
            {projection.semesters.map((s) => (
              <tr key={s.label}>
                <th>{s.label}</th>
                <td>{s.all.display}</td>
                <td>{s.related.display}</td>
                <td>
                  {number(s.all.averageCredits)} / {number(s.all.totalCredits)}
                </td>
                <td>
                  {number(s.related.averageCredits)} / {number(s.related.totalCredits)}
                </td>
                <td>
                  {s.all.held ? "보류" : s.all.averageCount} /{" "}
                  {s.related.held ? "보류" : s.related.averageCount}
                </td>
                <td>
                  {!s.inScope
                    ? "선택 학년 밖"
                    : s.all.held
                      ? "비고 미확인 · 보류"
                      : s.provided
                        ? "제공 기록"
                        : "미제공"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selection.groups.length > 0 && (
        <div className="review-table-wrap">
          <table>
            <caption>선택 교과군별 6학기 평균</caption>
            <thead>
              <tr>
                <th>학기</th>
                <th>교과군</th>
                <th>평균</th>
                <th>산정 / 전체 {unitLabel(selection.unit)}</th>
                <th>산정 과목 수</th>
              </tr>
            </thead>
            <tbody>
              {projection.semesters.flatMap((s) =>
                s.groups.map((g) => (
                  <tr key={`${s.label}-${g.group}`}>
                    <th>{s.label}</th>
                    <td>{g.group || "교과군 미입력"}</td>
                    <td>{g.display}</td>
                    <td>
                      {number(g.averageCredits)} / {number(g.totalCredits)}
                    </td>
                    <td>{g.averageCount}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      )}
      <details className="course-calculation">
        <summary>계산 기준과 비교 자료의 한계</summary>
        <p>
          가중평균은 Σ(석차등급 × 이수량) / Σ(등급 산정 과목 이수량), 단순평균은 등급 합 / 등급 산정
          과목 수입니다. 두 방식 모두 확인된 양수 이수량과 선택한 이수 단위·등급 체계의 과목만
          사용합니다.
        </p>
        <p>
          성취도·P 과목은 이수량에만 포함합니다. 평균 제외 과목은 석차등급으로 환산하지 않습니다.
          과거 v1 자료에서 이수 단위 필드가 없으면 기존 계약에 따라 학점으로 처리하며, 명시적으로
          미확인인 값은 제외합니다.
        </p>
        <p>
          현재 비교 자료는 전 교과·주요교과·권장 과목·핵심 과목 범위만 제공합니다. 자유롭게 선택한
          교과군의 학교·지원자 평균은 계산할 수 없습니다. 기존 비교는 아래 학업 기초 화면에서
          확인하세요.
        </p>
      </details>
      <p className="review-source">
        자유 선택 교과군의 비교 집단 통계는 제공하지 않습니다. 이 분석은 합격 가능성이나 역량의 자동
        판정이 아닙니다.
      </p>
      <details>
        <summary>분석 원자료 · {projection.rows.length}과목</summary>
        <div className="review-table-wrap">
          <table>
            <caption>분석 원자료와 제외 사유</caption>
            <thead>
              <tr>
                <th>학기</th>
                <th>교과군 / 과목</th>
                <th>이수량 / 단위</th>
                <th>체계</th>
                <th>등급 / 성취도</th>
                <th>원점수</th>
                <th>과목평균</th>
                <th>표준편차</th>
                <th>수강자수</th>
                <th>원문 쪽수</th>
                <th>이수 집계</th>
                <th>평균 산정</th>
              </tr>
            </thead>
            <tbody>
              {projection.rows.map((item) => {
                const r = item.row;
                return (
                  <tr key={r.id}>
                    <td>
                      {r.grade}-{r.semester}
                    </td>
                    <th>
                      {r.subjectGroup || "교과군 미입력"} / {r.subject}
                      {item.related && <span className="course-related-label">선택</span>}
                    </th>
                    <td>
                      {r.valueStates?.credits && r.valueStates.credits !== "value"
                        ? emptyValueLabel(r, "credits")
                        : number(Number.isFinite(r.credits) ? r.credits : null)}{" "}
                      {item.unit ? unitLabel(item.unit) : "구분 미확인"}
                      {r.creditUnit === undefined && <small> (v1 학점)</small>}
                    </td>
                    <td>
                      {r.scale === "achievement"
                        ? "성취도"
                        : r.scale === "rank5"
                          ? "5등급"
                          : "9등급"}
                    </td>
                    <td>
                      {r.valueStates?.rank && r.valueStates.rank !== "value"
                        ? emptyValueLabel(r, "rank")
                        : (r.rank ?? "—")}{" "}
                      / {r.achievement || emptyValueLabel(r, "achievement")}
                    </td>
                    <td>{r.rawScore ?? emptyValueLabel(r, "rawScore")}</td>
                    <td>{r.subjectMean ?? emptyValueLabel(r, "subjectMean")}</td>
                    <td>{r.stdDev ?? emptyValueLabel(r, "stdDev")}</td>
                    <td>{r.enrollmentCount ?? emptyValueLabel(r, "enrollmentCount")}</td>
                    <td>
                      {r.sourceRef?.map((ref) => ref.page).join(", ") || r.sourcePage || "미입력"}
                    </td>
                    <td>{item.held ? "비고 미확인 · 보류" : item.creditExclusion || "포함"}</td>
                    <td>{item.held ? "비고 미확인 · 보류" : item.averageExclusion || "포함"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function CourseTrend({
  projection,
  lines,
}: {
  projection: CourseProjection;
  lines: {
    name: string;
    color: string;
    values: (number | null)[];
    displays: string[];
    dash?: string;
  }[];
}) {
  const id = useId(),
    max = projection.config.scale === "rank5" ? 5 : 9;
  const x = (index: number) => 42 + index * 102;
  const y = (value: number) => 20 + ((value - 1) / (max - 1)) * 180;
  if (!lines.some((line) => line.values.some((v) => v !== null)))
    return (
      <p className="review-empty">
        이 범위에서 평균을 산출할 자료가 없습니다. 교과군·학년·등급 체계·이수 단위 선택을
        확인하세요.
      </p>
    );
  return (
    <figure className="review-chart course-trend">
      <svg viewBox="0 0 594 244" role="img" aria-labelledby={`${id}-title ${id}-desc`}>
        <title id={`${id}-title`}>
          교과 분석 · {lines.map((line) => line.name).join(" · ")} 6학기 평균
        </title>
        <desc id={`${id}-desc`}>
          {max}등급제입니다. 빈 학기는 연결하지 않습니다. 정확한 평균과 산정 범위는 아래 표에서
          확인할 수 있습니다.
        </desc>
        {Array.from({ length: max }, (_, i) => i + 1).map((value) => (
          <g key={value}>
            <line x1="42" x2="552" y1={y(value)} y2={y(value)} className="review-chart-grid" />
            <text x="28" y={y(value) + 4} textAnchor="end">
              {value}
            </text>
          </g>
        ))}
        {projection.semesters.map((s, index) => (
          <text key={s.label} x={x(index)} y="230" textAnchor="middle">
            {s.label}
          </text>
        ))}
        {lines.map((line) => (
          <g key={line.name}>
            {line.values.map((value, index) =>
              value === null ? null : (
                <g key={index}>
                  {index > 0 && line.values[index - 1] !== null && (
                    <line
                      x1={x(index - 1)}
                      y1={y(line.values[index - 1]!)}
                      x2={x(index)}
                      y2={y(value)}
                      stroke={line.color}
                      strokeWidth="2.5"
                      strokeDasharray={line.dash}
                    />
                  )}
                  <circle cx={x(index)} cy={y(value)} r="4" fill={line.color}>
                    <title>
                      {line.name} {projection.semesters[index].label}: {line.displays[index]}등급
                    </title>
                  </circle>
                </g>
              ),
            )}
          </g>
        ))}
      </svg>
      <figcaption>
        {lines.map((line) => (
          <span key={line.name}>
            <i
              style={{ borderTopColor: line.color, borderTopStyle: line.dash ? "dashed" : "solid" }}
            />
            {line.name}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
