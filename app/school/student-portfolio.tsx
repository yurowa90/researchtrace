"use client";

import { useEffect, useRef, useState } from "react";
import { portfolioOverview } from "./portfolio-overview";
import "./portfolio-overview.css";
import { PortfolioQuestions } from "./portfolio-questions";
import { StudentGradeDisplay, parseStudentGradePublication } from "./student-grades";

export type StudentPortfolioData = {
  grades?: ReturnType<typeof parseStudentGradePublication>;
  student: { name: string; number: string; year: number };
  entries: Array<{
    id: string;
    kind: "plan" | "activity" | "reflection" | "question" | "feedback";
    title: string;
    body: string;
    year: number;
    revision: number;
    createdAt: string;
    updatedAt: string;
    authorName: string;
  }>;
  generatedAt: string;
  sourceVersion: string;
};

const labels = {
  plan: "계획",
  activity: "활동",
  reflection: "성찰",
  question: "질문",
  feedback: "공개된 피드백",
} as const;

function portfolioData(value: unknown): StudentPortfolioData {
  const object = (item: unknown): Record<string, unknown> => {
    if (!item || typeof item !== "object" || Array.isArray(item))
      throw new Error("자료 형식을 확인할 수 없습니다.");
    return item as Record<string, unknown>;
  };
  const text = (item: unknown): string => {
    if (typeof item !== "string") throw new Error("자료 형식을 확인할 수 없습니다.");
    return item;
  };
  const integer = (item: unknown): number => {
    if (typeof item !== "number" || !Number.isSafeInteger(item))
      throw new Error("자료 형식을 확인할 수 없습니다.");
    return item;
  };
  const root = object(value),
    student = object(root.student);
  if (!Array.isArray(root.entries)) throw new Error("자료 형식을 확인할 수 없습니다.");
  return {
    grades: parseStudentGradePublication(root.grades ?? null),
    student: {
      name: text(student.name),
      number: text(student.number),
      year: integer(student.year),
    },
    entries: root.entries.map((item) => {
      const entry = object(item),
        kind = text(entry.kind);
      if (!Object.prototype.hasOwnProperty.call(labels, kind))
        throw new Error("공개할 수 없는 기록 종류가 포함되어 있습니다.");
      return {
        id: text(entry.id),
        kind: kind as keyof typeof labels,
        title: text(entry.title),
        body: text(entry.body),
        year: integer(entry.year),
        revision: integer(entry.revision),
        createdAt: text(entry.createdAt),
        updatedAt: text(entry.updatedAt),
        authorName: text(entry.authorName),
      };
    }),
    generatedAt: text(root.generatedAt),
    sourceVersion: text(root.sourceVersion),
  };
}

export function StudentPortfolioPanel({
  studentId,
  refreshToken,
}: {
  studentId: string;
  refreshToken: string;
}) {
  return (
    <LiveStudentPortfolioPanel
      key={JSON.stringify([studentId, refreshToken])}
      studentId={studentId}
      refreshToken={refreshToken}
    />
  );
}

function LiveStudentPortfolioPanel({
  studentId,
  refreshToken,
}: {
  studentId: string;
  refreshToken: string;
}) {
  const scope = JSON.stringify([studentId, refreshToken]);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{
    scope: string;
    retry: number;
    data?: StudentPortfolioData;
    error?: string;
    retryable?: boolean;
    notice?: string;
  } | null>(null);
  const generation = useRef(0);
  const printController = useRef<AbortController | null>(null);
  const [printBusy, setPrintBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController(),
      current = ++generation.current;
    void (async () => {
      let retryable = true;
      try {
        if (!studentId) throw new Error("학생을 선택해 주세요.");
        const response = await fetch(
          `/api/trace/portfolio?${new URLSearchParams({ student: studentId })}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );
        if (!response.ok) {
          if (response.status === 413) {
            retryable = false;
            throw new Error(
              "공개 기록이 300건을 초과했습니다. 관리자에게 출력 범위 조정을 문의하세요. 일부 기록만 출력하지는 않았습니다.",
            );
          }
          if (response.status === 409)
            throw new Error(
              "자료가 변경되었거나 인증키 발급 전입니다. 새로 불러온 뒤에도 계속되면 관리자에게 문의하세요.",
            );
          throw new Error("포트폴리오 자료를 불러오지 못했습니다.");
        }
        const data = portfolioData(await response.json());
        if (!controller.signal.aborted && current === generation.current)
          setResult({ scope, retry, data });
      } catch (error) {
        if (!controller.signal.aborted && current === generation.current) {
          setResult({
            scope,
            retry,
            retryable,
            error:
              error instanceof Error ? error.message : "포트폴리오 자료를 불러오지 못했습니다.",
          });
        }
      }
    })();
    return () => {
      controller.abort();
      printController.current?.abort();
    };
  }, [studentId, scope, retry]);
  const visible = result?.scope === scope && result.retry === retry ? result : null;
  async function verifyAndPrint() {
    if (!visible?.data || printController.current) return;
    const controller = new AbortController();
    printController.current = controller;
    const current = generation.current;
    const prior = visible.data;
    setPrintBusy(true);
    try {
      const response = await fetch(
        `/api/trace/portfolio?${new URLSearchParams({ student: studentId })}`,
        { cache: "no-store", signal: controller.signal },
      );
      if (!response.ok)
        throw new Error(
          response.status === 413
            ? "공개 기록이 300건을 초과하여 인쇄할 수 없습니다. 관리자에게 문의하세요."
            : "인쇄 전 공개 자료를 확인하지 못했습니다. 다시 불러오세요.",
        );
      const fresh = portfolioData(await response.json());
      if (controller.signal.aborted || current !== generation.current) return;
      if (
        fresh.sourceVersion !== prior.sourceVersion ||
        fresh.grades?.version !== prior.grades?.version
      ) {
        setResult({
          scope,
          retry,
          data: fresh,
          notice:
            "공개 자료가 변경되었습니다. 갱신된 내용을 검토한 뒤 인쇄 버튼을 다시 눌러 주세요.",
        });
        return;
      }
      window.print();
    } catch (error) {
      if (!controller.signal.aborted && current === generation.current)
        setResult({
          scope,
          retry,
          error:
            error instanceof Error
              ? error.message
              : "인쇄 전 자료 확인에 실패했습니다. 다시 불러오세요.",
        });
    } finally {
      if (!controller.signal.aborted && current === generation.current) setPrintBusy(false);
      if (printController.current === controller) printController.current = null;
    }
  }
  if (visible?.data)
    return (
      <StudentPortfolio
        key={scope}
        data={visible.data}
        onPrint={() => void verifyAndPrint()}
        printBusy={printBusy}
        printNotice={visible.notice}
      />
    );
  if (visible?.error)
    return (
      <section className="trace-card">
        <p role="alert">{visible.error}</p>
        {visible.retryable !== false && (
          <button type="button" onClick={() => setRetry((value) => value + 1)}>
            다시 불러오기
          </button>
        )}
      </section>
    );
  return (
    <section className="trace-card" aria-busy="true">
      <p role="status">포트폴리오를 불러오는 중입니다.</p>
    </section>
  );
}

function displayTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "시각 확인 필요"
    : date.toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
}

export type SyntheticPortfolioGrades = {
  synthetic: true;
  semesters: Array<{ label: string; overall: number }>;
};

function SyntheticGrades({ grades }: { grades: SyntheticPortfolioGrades }) {
  const rows = grades.semesters.filter((row) => Number.isFinite(row.overall));
  const minimum = rows.length ? Math.min(...rows.map((row) => row.overall)) : 0;
  const maximum = rows.length ? Math.max(...rows.map((row) => row.overall)) : 1;
  const x = (index: number) => 45 + (index * 510) / Math.max(1, rows.length - 1);
  const y = (value: number) => 175 - ((value - minimum) / (maximum - minimum || 1)) * 130;
  return (
    <section aria-labelledby="synthetic-grades-title">
      <h3 id="synthetic-grades-title">가상 성적 · 화면 검증용</h3>
      <p>
        실제 학생 성적이 아닙니다. 아래 값은 그래프와 표를 확인하기 위한 가상 자료이며 성적 산정이나
        비교에 사용하지 않습니다.
      </p>
      {!rows.length ? (
        <p>표시할 가상 성적 자료가 없습니다.</p>
      ) : (
        <>
          <svg
            viewBox="0 0 600 225"
            role="img"
            aria-label="가상 성적 학기별 평균값 추이"
            style={{ width: "100%", maxWidth: 600 }}
          >
            <text x="10" y="20">
              가상 자료 · 실제 학생 성적 아님
            </text>
            <line x1="45" x2="555" y1="175" y2="175" stroke="currentColor" />
            <polyline
              points={rows.map((row, index) => `${x(index)},${y(row.overall)}`).join(" ")}
              fill="none"
              stroke="#126a70"
              strokeWidth="3"
            />
            {rows.map((row, index) => (
              <g key={index}>
                <circle cx={x(index)} cy={y(row.overall)} r="4" fill="#126a70">
                  <title>
                    {row.label}: {row.overall}
                  </title>
                </circle>
                <text x={x(index)} y={y(row.overall) - 10} textAnchor="middle">
                  {row.overall}
                </text>
                <text x={x(index)} y="205" textAnchor="middle">
                  {row.label}
                </text>
              </g>
            ))}
          </svg>
          <table>
            <caption>가상 성적 학기별 평균값 · 실제 학생 성적 아님</caption>
            <thead>
              <tr>
                <th scope="col">학기</th>
                <th scope="col">가상 평균값</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index}>
                  <th scope="row">{row.label}</th>
                  <td>{row.overall}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

export function StudentPortfolio({
  data,
  syntheticGrades,
  onPrint,
  printBusy = false,
  printNotice,
}: {
  data: StudentPortfolioData;
  syntheticGrades?: SyntheticPortfolioGrades;
  onPrint?: () => void;
  printBusy?: boolean;
  printNotice?: string;
}) {
  const [year, setYear] = useState("");
  const [kind, setKind] = useState("");
  const { years, groups, entries } = portfolioOverview(data.entries, year, kind);

  return (
    <section
      className="trace-card trace-student-portfolio"
      aria-labelledby="student-portfolio-title"
      aria-busy={printBusy}
    >
      <style>{`
        @media print {
          html, body { height: auto !important; overflow: visible !important; }
          body *:not(:has(.trace-student-portfolio)):not(.trace-student-portfolio):not(.trace-student-portfolio *) { display: none !important; }
          body *:has(.trace-student-portfolio) { display: block !important; position: static !important; transform: none !important; overflow: visible !important; height: auto !important; min-height: 0 !important; width: auto !important; margin: 0 !important; padding: 0 !important; }
          .trace-student-portfolio { position: static; width: auto; margin: 0; border: 0; }
          .trace-student-portfolio .portfolio-controls { display: none; }
          .trace-student-portfolio .trace-entry { break-inside: avoid; }
        }
      `}</style>
      <h2 id="student-portfolio-title">내 포트폴리오</h2>
      <p className="portfolio-controls">
        공개된 기록 최대 300건을 한 번에 출력할 수 있습니다. 초안과 철회한 피드백은 포함하지
        않습니다.
      </p>
      <p>
        {data.student.name} · {data.student.number} · {data.student.year}학년도
      </p>
      <p>
        계획에서 탐구 질문과 방법을 정하고, 활동에서 과정을 기록한 뒤, 성찰에서 배운 점과 다음
        계획을 이어 보세요.
      </p>
      {syntheticGrades?.synthetic === true ? (
        <SyntheticGrades grades={syntheticGrades} />
      ) : data.grades ? (
        <StudentGradeDisplay publication={data.grades} />
      ) : (
        <p>성적 자료는 아직 공개되지 않았습니다.</p>
      )}
      <PortfolioQuestions key={data.sourceVersion} entries={data.entries} disabled={printBusy} />
      {groups.length > 0 && (
        <section className="portfolio-overview portfolio-controls" aria-label="학년도별 탐구 기록">
          <h3>학년도별 탐구 기록</h3>
          <p>
            선택한 학년도의 모든 종류를 집계했어요. 날짜는 종류별 최근 작성일(한국 시간)이에요.
            건수를 누르면 아래 목록과 인쇄 범위가 바뀌어요. 이 요약은 인쇄되지 않아요.
          </p>
          {groups.map((group) => (
            <div key={group.year} className="portfolio-overview-year">
              <h4>{group.year}학년도</h4>
              <ul>
                {(Object.keys(labels) as (keyof typeof labels)[]).map((type) => {
                  const selected = year === String(group.year) && kind === type;
                  const count = group.counts[type];
                  return (
                    <li key={type}>
                      {count ? (
                        <>
                          <button
                            type="button"
                            aria-label={`${group.year}학년도 ${labels[type]} ${count}건`}
                            aria-pressed={selected}
                            disabled={printBusy}
                            onClick={() => {
                              setYear(String(group.year));
                              setKind(selected ? "" : type);
                            }}
                          >
                            {labels[type]} {count}건
                          </button>
                          <small>{group.latest[type]}</small>
                        </>
                      ) : (
                        <span>{labels[type]} 0건</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <p>{group.prompt}</p>
            </div>
          ))}
        </section>
      )}
      <div className="trace-toolbar portfolio-controls">
        <label>
          학년도{" "}
          <select
            disabled={printBusy}
            aria-label="포트폴리오 학년도"
            value={year}
            onChange={(event) => setYear(event.target.value)}
          >
            <option value="">전체 학년도</option>
            {year && !groups.length && <option value={year}>{year}학년도 (현재 기록 없음)</option>}
            {years.map((value) => (
              <option key={value} value={value}>
                {value}학년도
              </option>
            ))}
          </select>
        </label>
        <label>
          기록 종류{" "}
          <select
            disabled={printBusy}
            aria-label="포트폴리오 기록 종류"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            <option value="">전체 종류</option>
            {Object.entries(labels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {(year || kind) && (
          <button
            type="button"
            className="trace-button"
            disabled={printBusy}
            onClick={() => {
              setYear("");
              setKind("");
            }}
          >
            전체 기록 보기
          </button>
        )}
        <button type="button" disabled={printBusy} onClick={onPrint ?? (() => window.print())}>
          포트폴리오 인쇄
        </button>
      </div>
      {printBusy && (
        <p className="portfolio-controls" role="status">
          인쇄 전 공개 자료를 확인하는 중입니다.
        </p>
      )}
      {printNotice && (
        <p className="portfolio-controls" role="status">
          {printNotice}
        </p>
      )}
      <p className="portfolio-controls">
        현재 선택한 기록을 인쇄합니다. 인쇄 창에서 미리보기와 저장 위치를 확인하세요.
      </p>
      <p aria-live="polite" aria-atomic="true">
        선택 범위: {year ? `${year}학년도` : "전체 학년도"} ·{" "}
        {kind ? labels[kind as keyof typeof labels] : "전체 종류"} · {entries.length}건
      </p>
      <p>
        <small>
          생성 시각: {displayTime(data.generatedAt)} (한국 시간) · 자료 판본:{" "}
          {data.sourceVersion || "미기재"}
        </small>
      </p>
      {entries.length === 0 ? (
        <p role="status">
          {data.entries.length === 0
            ? "아직 공개된 포트폴리오 기록이 없습니다. 연구 공간에서 계획·활동·성찰·질문을 작성해 보세요."
            : "선택한 학년도와 종류에 해당하는 기록이 없습니다."}
        </p>
      ) : (
        entries.map((entry) => (
          <article className="trace-entry" key={entry.id}>
            <small>
              {entry.year}학년도 · {labels[entry.kind]} · {entry.authorName} · 기록 판본{" "}
              {entry.revision}
            </small>
            <h3>{entry.title}</h3>
            <p className="trace-body" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {entry.body}
            </p>
            <small>
              작성: {displayTime(entry.createdAt)} · 수정: {displayTime(entry.updatedAt)} (한국
              시간)
            </small>
          </article>
        ))
      )}
    </section>
  );
}
