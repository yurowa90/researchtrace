"use client";
import { useEffect, useRef, useState } from "react";
import { losesExtendedFields } from "@/lib/trace/record-extract/review";
import type { ReviewView } from "@/lib/trace/review-model";
import {
  parseReviewSheet,
  reviewSheetKinds,
  reviewSheetTemplate,
  type ReviewSheetKind,
} from "@/lib/trace/review-sheets";
const labels: Record<ReviewSheetKind, string> = {
  grades: "교과 성적",
  attendance: "출결",
  activities: "창체·세특",
  benchmarks: "비교 집단 성적",
};
const columnLabels: Record<string, string> = {
  grade: "학년",
  semester: "학기",
  subject: "과목",
  subjectGroup: "교과군",
  credits: "학점",
  scale: "성적 체계",
  rank: "등급",
  achievement: "성취도",
  rawScore: "원점수",
  major: "주요교과",
  recommended: "권장과목",
  core: "핵심과목",
  sourcePage: "원문 페이지",
  schoolDays: "수업일수",
  illness: "질병 결석",
  unexcused: "미인정 결석",
  other: "기타 결석",
  late: "지각",
  early: "조퇴",
  missed: "결과",
  note: "출결 메모",
  kind: "기록 종류",
  area: "활동 영역",
  text: "기록 내용",
  population: "비교 집단",
  year: "자료 연도",
  university: "대학",
  department: "학과",
  admission: "전형",
  scope: "과목 범위",
  mean: "평균 등급",
  sampleSize: "표본 수",
  source: "출처",
  definition: "집계 정의",
  courseBasis: "과목 분류 기준",
};
const cellLabels: Record<string, string> = {
  rank9: "9등급",
  rank5: "5등급",
  achievement: "성취도",
  creative: "창체",
  subject: "세특",
  school: "교내 전체",
  applicants: "과거 지원자",
  all: "전체",
  major: "주요교과",
  recommended: "권장과목",
  core: "핵심과목",
};
function cellValue(key: string, value: unknown) {
  if (value === null) return "미확인";
  if (typeof value === "boolean") return value ? "포함" : "제외";
  return ["scale", "kind", "population", "scope"].includes(key)
    ? cellLabels[String(value)] || String(value)
    : String(value);
}
function template(kind: ReviewSheetKind) {
  const url = URL.createObjectURL(
      new Blob([reviewSheetTemplate(kind)], { type: "text/csv;charset=utf-8" }),
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = `TRACE-${labels[kind]}-빈양식.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function ReviewSheetImport({
  view,
  reload,
  onDirty,
  disabled = false,
}: {
  view: ReviewView;
  reload: () => Promise<void>;
  onDirty?: (dirty: boolean) => void;
  disabled?: boolean;
}) {
  const [kind, setKind] = useState<ReviewSheetKind>("grades"),
    [text, setText] = useState("");
  // Untouched fields always follow the current source. Explicit edits survive
  // refreshes so that a conflict does not discard the administrator's input.
  const [sourceLabelDraft, setSourceLabel] = useState<string | null>(null),
    [sourceVersionDraft, setSourceVersion] = useState<string | null>(null),
    [courseBasisDraft, setCourseBasis] = useState<string | null>(null);
  const sourceLabel = sourceLabelDraft ?? view.data.sourceLabel,
    sourceVersion = sourceVersionDraft ?? view.data.sourceVersion,
    courseBasis = courseBasisDraft ?? view.data.courseBasis;
  type CheckedPreview = ReturnType<typeof parseReviewSheet> & {
    kind: ReviewSheetKind;
    studentId: string;
    dataRevision: number;
    benchmarkRevision: number;
    dataSnapshot: ReviewView["data"];
  };
  const [preview, setPreview] = useState<CheckedPreview | null>(null),
    [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [lossConfirmed, setLossConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const fileRead = useRef(0),
    request = useRef<{ digest: string; id: string } | null>(null),
    saving = useRef(false);
  const stale = Boolean(
    preview &&
    (preview.studentId !== view.student.id ||
      preview.kind !== kind ||
      (kind === "benchmarks"
        ? preview.benchmarkRevision !== view.benchmarkRevision
        : preview.dataRevision !== view.dataRevision)),
  );
  const dirty = Boolean(
    text ||
    preview ||
    reading ||
    busy ||
    (sourceLabelDraft !== null && sourceLabelDraft !== view.data.sourceLabel) ||
    (sourceVersionDraft !== null && sourceVersionDraft !== view.data.sourceVersion) ||
    (courseBasisDraft !== null && courseBasisDraft !== view.data.courseBasis),
  );
  const locked = disabled || busy;
  useEffect(() => {
    onDirty?.(dirty);
  }, [onDirty, dirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
  if (view.viewer.role !== "admin" || view.readOnly) return null;
  function reset() {
    setPreview(null);
    setConfirmed(false);
    setLossConfirmed(false);
    setError("");
    setStatus("");
    request.current = null;
  }
  function discard() {
    fileRead.current++;
    setReading(false);
    setText("");
    setSourceLabel(null);
    setSourceVersion(null);
    setCourseBasis(null);
    if (fileInput.current) fileInput.current.value = "";
    reset();
  }
  const extendedLoss =
    !!preview &&
    kind !== "benchmarks" &&
    losesExtendedFields(preview.dataSnapshot, {
      ...preview.dataSnapshot,
      [kind]: preview.rows,
    } as ReviewView["data"]);
  async function save() {
    if (
      locked ||
      reading ||
      saving.current ||
      !preview ||
      !preview.rows.length ||
      !confirmed ||
      (extendedLoss && !lossConfirmed) ||
      stale ||
      view.maintenance
    )
      return;
    saving.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      if (kind !== "benchmarks" && (!sourceLabel.trim() || !sourceVersion.trim()))
        throw new Error("자료 출처와 자료 버전을 입력하세요.");
      const action = kind === "benchmarks" ? "saveBenchmarks" : "saveData",
        input =
          kind === "benchmarks"
            ? { revision: preview.benchmarkRevision, rows: preview.rows }
            : {
                revision: preview.dataRevision,
                ...(extendedLoss ? { allowExtendedFieldLoss: true } : {}),
                data: {
                  ...preview.dataSnapshot,
                  [kind]: preview.rows,
                  sourceLabel: sourceLabel.trim(),
                  sourceVersion: sourceVersion.trim(),
                  courseBasis: courseBasis.trim(),
                },
              };
      const encoder = new TextEncoder();
      if (encoder.encode(JSON.stringify(input)).byteLength > 1_000_000)
        throw new Error(
          "기존 자료와 합친 저장 내용이 약 1MB 한도를 넘습니다. 가져올 행 수나 긴 기록의 분량을 줄여 다시 검사하세요. 입력한 내용은 유지했습니다.",
        );
      const payload = { studentId: view.student.id, action, input },
        digest = JSON.stringify(payload);
      if (request.current?.digest !== digest) request.current = { digest, id: crypto.randomUUID() };
      const body = JSON.stringify({ ...payload, requestId: request.current.id });
      if (encoder.encode(body).byteLength > 1024 * 1024)
        throw new Error(
          "저장 요청 전체가 약 1MB 한도를 넘습니다. 가져올 행 수나 긴 기록의 분량을 줄여 다시 검사하세요. 입력한 내용은 유지했습니다.",
        );
      const response = await fetch("/api/trace/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        cache: "no-store",
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error || "시트 자료를 반영하지 못했습니다.");
      discard();
      setStatus("자료를 반영했습니다. 기존 평가는 작성 당시 자료 버전을 유지합니다.");
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      saving.current = false;
    }
  }
  const existing = kind === "benchmarks" ? view.benchmarks.length : view.data[kind].length;
  return (
    <details className="trace-card review-import">
      <summary>관리자 · 시트 양식과 자료 가져오기</summary>
      <p>
        Google 시트에서 CSV로 내려받은 파일을 검사한 뒤 반영합니다. 시트 자동 연결은 아직 설정하지
        않습니다. 실제 데이터가 없어도 빈 양식을 먼저 받을 수 있습니다.
      </p>
      <div className="trace-toolbar">
        {reviewSheetKinds.map((k) => (
          <button key={k} type="button" className="trace-button" onClick={() => template(k)}>
            {labels[k]} 양식 받기
          </button>
        ))}
      </div>
      <p>
        <a href="/templates/review-guide.txt" target="_blank" rel="noreferrer">
          열 이름·입력값·작성 규칙 보기
        </a>
      </p>
      <label className="trace-field">
        가져올 시트 종류
        <select
          aria-label="가져올 시트 종류"
          disabled={locked}
          value={kind}
          onChange={(e) => {
            fileRead.current++;
            setReading(false);
            setKind(e.target.value as ReviewSheetKind);
            setText("");
            reset();
          }}
        >
          {reviewSheetKinds.map((k) => (
            <option key={k} value={k}>
              {labels[k]}
            </option>
          ))}
        </select>
      </label>
      {kind !== "benchmarks" ? (
        <div className="trace-grid">
          <label className="trace-field">
            자료 출처
            <input
              disabled={locked}
              value={sourceLabel}
              maxLength={200}
              onChange={(e) => {
                setSourceLabel(e.target.value);
                setConfirmed(false);
              }}
              placeholder="예: 해당 학생의 학교생활기록부"
            />
          </label>
          <label className="trace-field">
            자료 버전
            <input
              disabled={locked}
              value={sourceVersion}
              maxLength={100}
              onChange={(e) => {
                setSourceVersion(e.target.value);
                setConfirmed(false);
              }}
              placeholder="예: 2026-1학기 확인본"
            />
          </label>
          <label className="trace-field">
            주요·권장·핵심과목 분류 기준
            <input
              disabled={locked}
              value={courseBasis}
              maxLength={300}
              onChange={(e) => {
                setCourseBasis(e.target.value);
                setConfirmed(false);
              }}
              placeholder="대학·학과·입학연도와 기준 출처"
            />
          </label>
        </div>
      ) : (
        <p>
          학교 전체 또는 대학·학과 지원자 집계값만 입력하세요. 표본 10명 미만은 반영하지 않습니다.
          이름·학번 등 개인별 자료를 넣지 마세요.
        </p>
      )}
      <label className="trace-field">
        시트 CSV 파일
        <input
          type="file"
          accept=".csv,text/csv"
          ref={fileInput}
          disabled={locked}
          onChange={async (e) => {
            const file = e.target.files?.[0],
              attempt = ++fileRead.current;
            reset();
            setText("");
            setReading(false);
            if (!file) return;
            if (file.size > 1024 * 1024) {
              setError("1MB 이하 CSV 파일을 선택하세요.");
              return;
            }
            setReading(true);
            try {
              const contents = await file.text();
              if (attempt === fileRead.current) setText(contents);
            } catch {
              if (attempt === fileRead.current) setError("CSV 파일을 읽지 못했습니다.");
            } finally {
              if (attempt === fileRead.current) setReading(false);
            }
          }}
        />
      </label>
      <label className="trace-field">
        CSV 내용
        <textarea
          aria-label="CSV 내용"
          rows={5}
          value={text}
          disabled={locked}
          onChange={(e) => {
            fileRead.current++;
            setReading(false);
            setText(e.target.value);
            reset();
          }}
          placeholder="헤더가 포함된 CSV를 붙여 넣어도 됩니다."
        />
      </label>
      <button
        type="button"
        className="trace-button"
        disabled={locked || reading || !text.trim()}
        onClick={() => {
          reset();
          try {
            setPreview({
              ...parseReviewSheet(kind, text),
              kind,
              studentId: view.student.id,
              dataRevision: view.dataRevision,
              benchmarkRevision: view.benchmarkRevision,
              dataSnapshot: structuredClone(view.data),
            });
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        형식 검사와 미리보기
      </button>
      <button type="button" className="trace-button" disabled={locked || !dirty} onClick={discard}>
        시트 입력 취소
      </button>
      {preview && (
        <div>
          <p role="status">
            형식 검사 완료: {preview.rows.length}행. 현재 {existing}행을 이 자료로 교체합니다.
          </p>
          <p>
            빈 양식은 반영하지 않습니다. 다른 종류의 시트는 유지됩니다. 출처·버전·과목 분류 기준은
            현재 학생의 전체 자료묶음에 적용됩니다. 비교 집단 시트는 학교 공용 비교 자료 전체를
            교체합니다.
          </p>
          {stale && (
            <p className="trace-error" role="alert">
              검사 이후 저장된 자료가 변경되었습니다. 입력한 CSV와 수정한 출처 정보는 유지했습니다.
              교체 범위를 확인하고 형식 검사와 미리보기를 다시 실행하세요.
            </p>
          )}
          <div style={{ overflowX: "auto", maxHeight: 280 }}>
            <table>
              <caption>앞 5행 미리보기</caption>
              <thead>
                <tr>
                  {Object.keys(preview.rows[0] || {})
                    .filter((k) => k !== "id")
                    .map((k) => (
                      <th
                        key={k}
                        style={{
                          padding: 8,
                          borderBottom: "1px solid #cbded8",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {columnLabels[k] || k}
                      </th>
                    ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, 5).map((row, i) => (
                  <tr key={i}>
                    {Object.entries(row)
                      .filter(([k]) => k !== "id")
                      .map(([k, v]) => (
                        <td
                          key={k}
                          style={{
                            padding: 8,
                            borderBottom: "1px solid #e4ece8",
                            maxWidth: 320,
                            whiteSpace: "pre-wrap",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {cellValue(k, v)}
                        </td>
                      ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {extendedLoss && (
            <p className="trace-error">
              <label>
                <input
                  type="checkbox"
                  aria-label="확장 정보 손실 확인"
                  checked={lossConfirmed}
                  disabled={locked || stale}
                  onChange={(e) => setLossConfirmed(e.target.checked)}
                />{" "}
                이 CSV로 교체하면 원문 출처·과목평균·표준편차·수강자수·사유별 출결·활동시간 등의
                확장 정보가 사라지는 것을 확인했습니다.
              </label>
            </p>
          )}
          <label>
            <input
              type="checkbox"
              disabled={locked || stale}
              checked={confirmed && !stale}
              onChange={(e) => setConfirmed(e.target.checked)}
            />{" "}
            자료·대상 학생·교체 범위와 교사 전용 공개 범위를 확인했습니다.
          </label>
          <p>
            <button
              type="button"
              className="trace-button"
              disabled={
                locked ||
                reading ||
                stale ||
                !confirmed ||
                (extendedLoss && !lossConfirmed) ||
                !preview.rows.length ||
                view.maintenance
              }
              onClick={() => void save()}
            >
              {busy ? "반영 중…" : "검토한 시트 반영"}
            </button>
          </p>
        </div>
      )}
      {error && (
        <p className="trace-error" role="alert">
          {error}
        </p>
      )}
      {status && (
        <p className="trace-status" role="status">
          {status}
        </p>
      )}
    </details>
  );
}
