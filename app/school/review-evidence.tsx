"use client";
import { emptyValueLabel } from "@/lib/trace/record-extract/value-label";

import { useEffect, useId, useRef, useState } from "react";
import type { ReviewEvidence } from "@/lib/trace/review-evidence";
import "./review-evidence.css";

type Props = {
  studentId: string;
  viewerId: string;
  revision: number;
  evidenceId: string;
  archive?: boolean;
  onAccessLost?: (expired: boolean) => void;
  onClose: () => void;
};

export function EvidenceDrawer(props: Props) {
  return (
    <EvidenceDialog
      key={[props.studentId, props.viewerId, props.revision, props.evidenceId, props.archive].join(
        "/",
      )}
      {...props}
    />
  );
}

function EvidenceDialog({
  studentId,
  viewerId,
  revision,
  evidenceId,
  archive = false,
  onAccessLost,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null),
    close = useRef<HTMLButtonElement>(null),
    headingId = useId();
  const [result, setResult] = useState<ReviewEvidence | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    const priorFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    element?.showModal();
    close.current?.focus();
    return () => {
      element?.close();
      if (priorFocus?.isConnected) priorFocus.focus();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      student: studentId,
      revision: String(revision),
      id: evidenceId,
    });
    if (archive) query.set("archive", "true");
    void (async () => {
      try {
        const response = await fetch("/api/trace/review/evidence?" + query, {
          signal: controller.signal,
          cache: "no-store",
        });
        const body = (await response.json().catch(() => null)) as
          (ReviewEvidence & { error?: unknown; code?: unknown }) | null;
        if (controller.signal.aborted) return;
        if (
          response.status === 401 ||
          response.status === 403 ||
          (response.status === 404 && body?.code !== "REVIEW_TARGET_MISSING") ||
          (response.ok && typeof body?.viewerId === "string" && body.viewerId !== viewerId)
        ) {
          onAccessLost?.(response.status === 401);
          throw new Error("현재 계정의 자료 접근 권한을 확인하지 못했습니다.");
        }
        if (!body || typeof body !== "object") throw new Error("근거 응답을 확인하지 못했습니다.");
        if (!response.ok)
          throw new Error(
            typeof body.error === "string" ? body.error : "근거를 불러오지 못했습니다.",
          );
        if (
          body.viewerId !== viewerId ||
          body.studentId !== studentId ||
          body.evidenceId !== evidenceId ||
          body.dataRevision !== revision ||
          body.row?.id !== evidenceId ||
          !["grade", "activity"].includes(body.kind) ||
          !Number.isSafeInteger(body.currentRevision) ||
          body.currentRevision < revision
        )
          throw new Error(
            "화면과 근거의 계정·학생·자료 버전이 일치하지 않습니다. 다시 열어 주세요.",
          );
        if (!controller.signal.aborted) setResult(body);
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : "근거를 불러오지 못했습니다.");
      }
    })();
    return () => controller.abort();
  }, [studentId, viewerId, revision, evidenceId, archive, onAccessLost]);
  return (
    <dialog
      ref={dialog}
      className="trace-evidence-dialog"
      aria-labelledby={headingId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="trace-evidence-header">
        <div>
          <p className="trace-evidence-eyebrow">교사 전용 · 구조화된 학생부 근거</p>
          <h2 id={headingId}>평가 근거 확인</h2>
        </div>
        <button ref={close} type="button" onClick={onClose} aria-label="평가 근거 닫기">
          닫기
        </button>
      </header>
      <div className="trace-evidence-content">
        {!result && !error && <p role="status">선택한 자료 버전의 근거를 불러오는 중입니다.</p>}
        {error && (
          <p role="alert" className="trace-evidence-error">
            {error}
          </p>
        )}
        {result && (
          <>
            <span
              className={
                result.dataRevision === result.currentRevision
                  ? "trace-evidence-badge"
                  : "trace-evidence-badge trace-evidence-historical"
              }
            >
              {result.dataRevision === result.currentRevision ? "현재 자료" : "과거 자료"} · 버전{" "}
              {result.dataRevision}
            </span>
            {result.retracted && (
              <p className="trace-evidence-notice">
                철회된 자료의 근거입니다. 당시 원문과 판단을 보존하며 재검토가 필요합니다.
              </p>
            )}
            {result.dataRevision !== result.currentRevision && (
              <p className="trace-evidence-notice">
                이 판단을 작성할 때 사용한 과거 자료입니다. 현재 자료 버전은{" "}
                {result.currentRevision}입니다.
              </p>
            )}
            <h3>
              {result.kind === "grade"
                ? result.row.subject + " 성적"
                : result.row.kind === "creative"
                  ? result.row.area
                  : result.row.kind === "individual"
                    ? "개인별 세부능력 및 특기사항"
                    : result.row.kind === "behavior"
                      ? "행동특성 및 종합의견"
                      : result.row.subject + " 세부능력 및 특기사항"}
            </h3>
            <dl className="trace-evidence-meta">
              <div>
                <dt>학년·학기</dt>
                <dd>
                  {result.row.grade}학년 ·{" "}
                  {result.row.semester === null
                    ? emptyValueLabel(result.row, "semester", "학기 구분 없음")
                    : result.row.semester + "학기"}
                </dd>
              </div>
              <div>
                <dt>교과군</dt>
                <dd>{result.row.subjectGroup || "해당 없음"}</dd>
              </div>
              <div>
                <dt>이수 학점</dt>
                <dd>{result.row.credits ?? emptyValueLabel(result.row, "credits", "미입력")}</dd>
              </div>
              <div>
                <dt>자료 이름</dt>
                <dd>{result.sourceLabel || "미입력"}</dd>
              </div>
              <div>
                <dt>출처 판본</dt>
                <dd>{result.sourceVersion || "미입력"}</dd>
              </div>
              <div>
                <dt>원문 위치</dt>
                <dd>{result.row.sourcePage || "미입력"}</dd>
              </div>
              <div>
                <dt>근거 번호</dt>
                <dd>{result.evidenceId}</dd>
              </div>
            </dl>
            {result.row.sourceRef?.length ? (
              <p className="trace-evidence-notice">
                원문 출처:{" "}
                {result.row.sourceRef
                  .map((ref) => ref.page)
                  .filter((page, i, all) => all.indexOf(page) === i)
                  .join(", ")}
                쪽 · {result.row.sourceRef[0].extractorVersion} /{" "}
                {result.row.sourceRef[0].layoutVersion}
              </p>
            ) : null}
            {result.kind === "activity" ? (
              <section aria-label="활동 기록 전체 내용">
                <h4>활동 기록</h4>
                <p className="trace-evidence-notice">
                  {result.row.originalArea ? `원문 영역: ${result.row.originalArea} · ` : ""}
                  {result.row.hours !== undefined
                    ? `이수시간: ${result.row.hours ?? emptyValueLabel(result.row, "hours", "미기재")}`
                    : ""}
                </p>
                <p className="trace-evidence-text">{result.row.text}</p>
              </section>
            ) : (
              <>
                <section aria-label="과목 성적 상세">
                  <h4>성적 정보</h4>
                  <dl className="trace-evidence-meta">
                    <div>
                      <dt>성적 체계</dt>
                      <dd>
                        {result.row.scale === "rank9"
                          ? "9등급제"
                          : result.row.scale === "rank5"
                            ? "5등급제"
                            : "성취도"}
                      </dd>
                    </div>
                    <div>
                      <dt>석차 등급</dt>
                      <dd>
                        {result.row.scale === "achievement"
                          ? emptyValueLabel(result.row, "rank", "해당 없음")
                          : (result.row.rank ?? emptyValueLabel(result.row, "rank", "미입력"))}
                      </dd>
                    </div>
                    <div>
                      <dt>성취도</dt>
                      <dd>
                        {result.row.achievement ||
                          emptyValueLabel(result.row, "achievement", "미입력")}
                      </dd>
                    </div>
                    <div>
                      <dt>원점수</dt>
                      <dd>
                        {result.row.rawScore ?? emptyValueLabel(result.row, "rawScore", "미입력")}
                      </dd>
                    </div>
                    <div>
                      <dt>과목평균</dt>
                      <dd>
                        {result.row.subjectMean ??
                          emptyValueLabel(result.row, "subjectMean", "미기재")}
                      </dd>
                    </div>
                    <div>
                      <dt>표준편차</dt>
                      <dd>
                        {result.row.stdDev ?? emptyValueLabel(result.row, "stdDev", "미산출")}
                      </dd>
                    </div>
                    <div>
                      <dt>수강자수</dt>
                      <dd>
                        {result.row.enrollmentCount ??
                          emptyValueLabel(result.row, "enrollmentCount", "미기재")}
                      </dd>
                    </div>
                    <div>
                      <dt>성취도 분포</dt>
                      <dd>
                        {result.row.achievementDistribution
                          ? Object.entries(result.row.achievementDistribution)
                              .map(([level, value]) => `${level}: ${value}%`)
                              .join(" · ")
                          : emptyValueLabel(result.row, "achievementDistribution")}
                      </dd>
                    </div>
                    <div>
                      <dt>학년도·단위</dt>
                      <dd>
                        {result.row.schoolYear ?? "미기재"} ·{" "}
                        {result.row.creditUnit === "unit"
                          ? "단위"
                          : result.row.creditUnit === "credit"
                            ? "학점"
                            : "미기재"}
                      </dd>
                    </div>
                    <div>
                      <dt>과목 분류</dt>
                      <dd>
                        {[
                          result.row.major && "주요교과",
                          result.row.recommended && "권장과목",
                          result.row.core && "핵심과목",
                        ]
                          .filter(Boolean)
                          .join(" · ") || "일반 과목"}
                      </dd>
                    </div>
                  </dl>
                </section>
                {result.courseBasis && (
                  <section>
                    <h4>과목 분류 기준</h4>
                    <p className="trace-evidence-text">{result.courseBasis}</p>
                  </section>
                )}
              </>
            )}
            {(result.row.rawValues || result.row.valueStates) && (
              <details>
                <summary>원문 표기와 값 상태</summary>
                <dl className="trace-evidence-meta">
                  {Object.entries(result.row.rawValues || {}).map(([key, value]) => (
                    <div key={key}>
                      <dt>{key}</dt>
                      <dd>
                        {value || "빈칸"} ·{" "}
                        {(result.row.valueStates as Record<string, string> | undefined)?.[key] ||
                          "상태 미기재"}
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
