"use client";

import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import type { StudentGradeService } from "@/lib/trace/student-grade-service";

type GradeView = Awaited<ReturnType<StudentGradeService["view"]>>;
type Publication = NonNullable<GradeView["publication"]>;
type Management = Awaited<ReturnType<StudentGradeService["manage"]>>;
const finite = z.number().finite();
const pointSchema = z.object({
  numerator: finite.nonnegative().nullable(),
  denominator: finite.nonnegative().nullable(),
  exactNumerator: z.string().regex(/^\d+$/).nullable(),
  exactDenominator: z.string().regex(/^\d+$/).nullable(),
  average: finite.nullable(),
  display: z.string().regex(/^(?:[1-9]\.\d{2}|자료 없음|보류)$/),
  totalCredits: finite.nonnegative().nullable(),
  held: z.boolean().default(false),
  excludedCount: z.number().int().nonnegative(),
});
const summarySchema = z.object({
  scale: z.enum(["rank5", "rank9"]).nullable(),
  semesters: z
    .array(
      pointSchema.extend({
        grade: z.number().int().min(1).max(3),
        semester: z.number().int().min(1).max(2),
      }),
    )
    .length(6),
  cumulative: pointSchema,
});
const rowsSchema = z.array(
  z.object({
    grade: z.number().int().min(1).max(3),
    semester: z.number().int().min(1).max(2),
    subject: z.string(),
    subjectGroup: z.string(),
    credits: finite.nonnegative(),
    creditUnit: z.enum(["unit", "credit"]).nullable(),
    scale: z.enum(["rank5", "rank9", "achievement"]),
    rank: finite.nullable(),
    achievement: z.string(),
    rawScore: finite.nullable(),
    major: z.boolean(),
    recommended: z.boolean(),
    core: z.boolean(),
  }),
);
const publicationSchema = z.object({
  publishedAt: z.string(),
  version: z.string(),
  rows: rowsSchema,
  summary: summarySchema,
});
export function parseStudentGradePublication(value: unknown): Publication | null {
  return publicationSchema.nullable().parse(value);
}

const viewSchema = z.object({
  student: z.object({ name: z.string(), number: z.string(), year: z.number().int() }),
  publication: publicationSchema.nullable(),
});
const managementSchema = z.object({
  reports: z.array(z.object({ message: z.string(), at: z.string(), actorName: z.string() })),
  dataRevision: z.number().int().nonnegative(),
  publicationRevision: z.number().int().nonnegative(),
  state: z.enum(["published", "withdrawn", "unpublished"]),
  rows: rowsSchema,
  summary: summarySchema.nullable(),
});

export function StudentGradeDisplay({ publication }: { publication: Publication }) {
  const id = useId();
  const { summary, rows } = publication;
  const maximum = summary.scale === "rank5" ? 5 : 9;
  const x = (i: number) => 48 + i * 106;
  const y = (v: number) => 28 + ((v - 1) / (maximum - 1)) * 184;
  const label = (grade: number, semester: number) => `${grade}학년 ${semester}학기`;
  return (
    <div className="trace-grade-display">
      <style>{`
        .trace-grade-display table { border-collapse: collapse; width: 100%; margin: 1rem 0; font-size: .9rem; }
        .trace-grade-display th, .trace-grade-display td { padding: .5rem .6rem; border-bottom: 1px solid #d2d9dc; text-align: left; vertical-align: top; }
        .trace-grade-display thead th { background: #edf5f4; }
        .trace-grade-display caption { text-align: left; font-weight: 600; padding: .5rem 0; }
        .trace-grade-display figure { margin: 1rem 0; }
        @media print {
          .trace-grade-display table { font-size: 9pt; width: 100%; table-layout: fixed; }
          .trace-grade-display th, .trace-grade-display td { padding: 4pt; overflow-wrap: anywhere; }
          .trace-grade-display thead { display: table-header-group; }
          .trace-grade-display tr { break-inside: avoid; }
          .trace-grade-display > div { overflow: visible !important; }
          .trace-grade-display svg { max-height: 190pt; }
        }
      `}</style>
      <p>공개 시각: {publication.publishedAt}</p>
      <p>
        석차등급에 이수 학점을 곱한 가중평균입니다. 성취평가·P/F·등급 미기재 및 학점 미확인 과목은
        평균에서 제외합니다. 5등급제와 9등급제는 혼합하거나 환산하지 않습니다.
      </p>
      <p>
        누적 가중평균: <strong>{summary.cumulative.display}</strong> · 누적 이수 학점:{" "}
        {summary.cumulative.totalCredits} · 평균 산정 학점: {summary.cumulative.denominator} · 제외
        과목: {summary.cumulative.excludedCount}
      </p>
      {summary.scale && summary.semesters.some((p) => p.average !== null) ? (
        <figure>
          <svg
            viewBox="0 0 632 256"
            role="img"
            aria-labelledby={`${id}-title ${id}-desc`}
            style={{ width: "100%", maxWidth: 700 }}
          >
            <title id={`${id}-title`}>공개 성적 6학기 가중평균 추이</title>
            <desc id={`${id}-desc`}>
              {maximum}등급제입니다. 숫자가 낮을수록 높은 성취이며 결측 학기는 연결하지 않습니다.
              학기별 정확한 표시값은 아래 표와 같습니다.
            </desc>
            {Array.from({ length: maximum }, (_, i) => i + 1).map((value) => (
              <g key={value}>
                <line x1="48" x2="578" y1={y(value)} y2={y(value)} stroke="#d2d9dc" />
                <text x="32" y={y(value) + 4} textAnchor="end" fill="currentColor">
                  {value}
                </text>
              </g>
            ))}
            {summary.semesters.map((point, i) => (
              <g key={i}>
                <text x={x(i)} y="240" textAnchor="middle" fill="currentColor">
                  {point.grade}-{point.semester}
                </text>
                {point.average !== null && (
                  <>
                    {i > 0 && summary.semesters[i - 1].average !== null && (
                      <line
                        x1={x(i - 1)}
                        y1={y(summary.semesters[i - 1].average!)}
                        x2={x(i)}
                        y2={y(point.average)}
                        stroke="#126a70"
                        strokeWidth="2.6"
                      />
                    )}
                    <circle cx={x(i)} cy={y(point.average)} r="4" fill="#126a70">
                      <title>
                        {label(point.grade, point.semester)}: {point.display}
                      </title>
                    </circle>
                  </>
                )}
              </g>
            ))}
          </svg>
          <figcaption>{maximum}등급제 · 학점 가중평균</figcaption>
        </figure>
      ) : (
        <p>평균 추이를 표시할 자료가 없습니다.</p>
      )}
      <div style={{ overflowX: "auto" }} tabIndex={0} aria-label="학기별 성적표 가로 스크롤">
        <table>
          <caption>공개 성적 학기별 평균과 이수 학점</caption>
          <thead>
            <tr>
              <th scope="col">학기</th>
              <th scope="col">가중평균</th>
              <th scope="col">이수 학점</th>
              <th scope="col">평균 산정 학점</th>
              <th scope="col">제외 과목 수</th>
            </tr>
          </thead>
          <tbody>
            {summary.semesters.map((point) => (
              <tr key={`${point.grade}-${point.semester}`}>
                <th scope="row">{label(point.grade, point.semester)}</th>
                <td>{point.display}</td>
                <td>{point.totalCredits}</td>
                <td>{point.denominator}</td>
                <td>{point.excludedCount}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">누적</th>
              <td>{summary.cumulative.display}</td>
              <td>{summary.cumulative.totalCredits}</td>
              <td>{summary.cumulative.denominator}</td>
              <td>{summary.cumulative.excludedCount}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div style={{ overflowX: "auto" }} tabIndex={0} aria-label="과목별 성적표 가로 스크롤">
        <table>
          <caption>공개 과목별 성적</caption>
          <thead>
            <tr>
              {["학기", "교과군", "과목", "학점·단위", "체계", "등급", "성취도", "원점수"].map(
                (name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                <td>{label(row.grade, row.semester)}</td>
                <td>{row.subjectGroup || "—"}</td>
                <th scope="row">{row.subject}</th>
                <td>
                  {row.credits > 0 && row.creditUnit !== null
                    ? `${row.credits} ${row.creditUnit === "unit" ? "단위" : "학점"}`
                    : "미확인"}
                </td>
                <td>
                  {{ rank5: "5등급제", rank9: "9등급제", achievement: "성취평가" }[row.scale]}
                </td>
                <td>{row.rank ?? "미기재"}</td>
                <td>{row.achievement || "미기재"}</td>
                <td>{row.rawScore ?? "미기재"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type WriteInput =
  | { action: "publish"; confirmed: true; dataRevision: number; publicationRevision: number }
  | { action: "retract"; publicationRevision: number }
  | { action: "report"; publicationVersion: string; message: string };
type Request = { studentId: string; requestId: string; input: WriteInput };
export function StudentGradePanel(props: {
  studentId: string;
  role: "admin" | "teacher" | "student";
  refreshToken: string;
}) {
  return (
    <GradePanel
      key={JSON.stringify([props.studentId, props.role, props.refreshToken])}
      {...props}
    />
  );
}
function GradePanel({
  studentId,
  role,
}: {
  studentId: string;
  role: "admin" | "teacher" | "student";
}) {
  const [data, setData] = useState<GradeView | null>(null);
  const [management, setManagement] = useState<Management | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retryRequest, setRetryRequest] = useState<Request | null>(null);
  const generation = useRef(0);
  const mutation = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      generation.current++;
      mutation.current?.abort();
    },
    [],
  );
  useEffect(() => {
    const controller = new AbortController();
    const current = ++generation.current;
    void (async () => {
      try {
        const url = `/api/trace/student-grades?${new URLSearchParams({ student: studentId })}`;
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        if (!response.ok)
          throw new Error(
            response.status === 409
              ? "자료가 변경되었습니다. 새로 불러오세요."
              : "성적을 불러오지 못했습니다.",
          );
        const result = viewSchema.parse(await response.json());
        let privateData: Management | null = null;
        if (role === "admin") {
          const managed = await fetch(`${url}&manage=true`, {
            cache: "no-store",
            signal: controller.signal,
          });
          if (!managed.ok) throw new Error("검수 자료를 불러오지 못했습니다.");
          privateData = managementSchema.parse(await managed.json());
        }
        if (!controller.signal.aborted && generation.current === current) {
          setData(result);
          setManagement(privateData);
        }
      } catch {
        if (!controller.signal.aborted && generation.current === current) {
          setData(null);
          setManagement(null);
          setError("성적 자료를 확인하지 못했습니다. 새로 불러오세요.");
        }
      }
    })();
    return () => controller.abort();
  }, [studentId, role, refresh]);
  function reload() {
    setError("");
    setData(null);
    setManagement(null);
    setRetryRequest(null);
    setConfirmed(false);
    setRefresh((v) => v + 1);
  }
  async function write(input: WriteInput, previous?: Request) {
    if (busy) return;
    const request = previous ?? { studentId, requestId: crypto.randomUUID(), input };
    const controller = new AbortController();
    mutation.current = controller;
    const current = generation.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/trace/student-grades", {
        method: "POST",
        cache: "no-store",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      if (!response.ok) {
        if (response.status === 503) {
          setRetryRequest(request);
          throw new Error("처리 결과를 확인하지 못했습니다. 같은 요청을 재시도할 수 있습니다.");
        }
        setRetryRequest(null);
        throw new Error(
          response.status === 409
            ? "자료가 변경되었습니다. 새로 불러온 뒤 다시 검수하세요."
            : "요청을 처리하지 못했습니다. 새로 불러오세요.",
        );
      }
      if (!controller.signal.aborted && generation.current === current) {
        setRetryRequest(null);
        setMessage("");
        setNotice(
          input.action === "report"
            ? " 오류제보를 접수했습니다."
            : input.action === "publish"
              ? "성적을 발행했습니다."
              : "성적 공개를 철회했습니다.",
        );
        reload();
      }
    } catch (failure) {
      if (!controller.signal.aborted && generation.current === current) {
        setData(null);
        setManagement(null);
        setConfirmed(false);
        setError(failure instanceof Error ? failure.message : "요청을 처리하지 못했습니다.");
      }
    } finally {
      if (!controller.signal.aborted && generation.current === current) setBusy(false);
    }
  }
  return (
    <section className="trace-card trace-student-grades" aria-busy={busy || (!data && !error)}>
      <h2>공개 성적</h2>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">성적을 불러오는 중입니다.</p>}
      {data && (
        <>
          <p>
            {data.student.name} · {data.student.number} · {data.student.year}학년도
          </p>
          {data.publication ? (
            <StudentGradeDisplay publication={data.publication} />
          ) : (
            <p>현재 공개된 성적이 없습니다.</p>
          )}
        </>
      )}
      {retryRequest?.input.action === "report" && !data && (
        <label className="portfolio-controls">
          성적 오류제보
          <textarea aria-label="성적 오류제보" value={message} readOnly disabled />
        </label>
      )}
      <div className="portfolio-controls">
        <button type="button" disabled={busy} onClick={reload}>
          성적 새로 불러오기
        </button>
        {retryRequest && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void write(retryRequest.input, retryRequest)}
          >
            같은 요청 재시도
          </button>
        )}
      </div>
      {role === "admin" && management && (
        <section className="portfolio-controls" aria-label="관리자 성적 검수">
          <h3>성적 검수·발행</h3>
          {management.reports.length > 0 && (
            <section aria-label="성적 오류제보 목록">
              <h4>교사 오류제보</h4>
              {management.reports.map((report, index) => (
                <article key={index}>
                  <p>
                    {report.actorName} · {report.at}
                  </p>
                  <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                    {report.message}
                  </p>
                </article>
              ))}
            </section>
          )}
          <p>
            현재 상태:{" "}
            {{ published: "공개", withdrawn: "철회", unpublished: "미발행" }[management.state]}
          </p>
          {management.summary ? (
            <>
              <h4>발행할 성적 미리보기</h4>
              <StudentGradeDisplay
                publication={{
                  rows: management.rows,
                  summary: management.summary,
                  publishedAt: "발행 전 검수 자료",
                  version: "preview",
                }}
              />
              <label>
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />{" "}
                과목별 성적과 제외 과목을 원문과 대조했고 학생에게 공개할 내용을 확인했습니다.
              </label>
              <button
                type="button"
                disabled={busy || !confirmed || !management.rows.length}
                onClick={() =>
                  void write({
                    action: "publish",
                    confirmed: true,
                    dataRevision: management.dataRevision,
                    publicationRevision: management.publicationRevision,
                  })
                }
              >
                검수한 성적 발행
              </button>
            </>
          ) : (
            <p>발행할 성적 자료가 없습니다.</p>
          )}
          <button
            type="button"
            disabled={busy || management.state !== "published"}
            onClick={() =>
              void write({ action: "retract", publicationRevision: management.publicationRevision })
            }
          >
            성적 공개 철회
          </button>
        </section>
      )}
      {role === "teacher" && (data?.publication || retryRequest?.input.action === "report") && (
        <form
          className="portfolio-controls"
          onSubmit={(event) => {
            event.preventDefault();
            if (data?.publication)
              void write({
                action: "report",
                publicationVersion: data.publication.version,
                message: message.trim(),
              });
          }}
        >
          <label>
            성적 오류제보
            <textarea
              value={message}
              maxLength={2000}
              disabled={busy || !!retryRequest}
              onChange={(event) => setMessage(event.target.value)}
            />
          </label>
          <p>
            오류가 있는 과목과 확인할 내용을 적어 주세요. 성적 수정과 공개는 관리자가 검수합니다.
          </p>
          <button
            disabled={busy || !!retryRequest || !data?.publication || !message.trim()}
            type="submit"
          >
            오류제보 보내기
          </button>
        </form>
      )}
    </section>
  );
}
