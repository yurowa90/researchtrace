"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ReviewEvidence } from "@/lib/trace/review-evidence";
import "./review-evidence.css";

type Props = {
  studentId: string;
  viewerId: string;
  revision: number;
  evidenceId: string;
  archive?: boolean;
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
        const body = (await response.json()) as ReviewEvidence & { error?: unknown };
        if (!body || typeof body !== "object") throw new Error("근거 응답을 확인하지 못했습니다.");
        if (!response.ok)
          throw new Error(
            typeof body.error === "string" ? body.error : "근거를 불러오지 못했습니다.",
          );
        if (
          body.studentId !== studentId ||
          body.viewerId !== viewerId ||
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
  }, [studentId, viewerId, revision, evidenceId, archive]);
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
                  : result.row.subject + " 세부능력 및 특기사항"}
            </h3>
            <dl className="trace-evidence-meta">
              <div>
                <dt>학년·학기</dt>
                <dd>
                  {result.row.grade}학년 ·{" "}
                  {result.row.semester === null ? "학기 구분 없음" : result.row.semester + "학기"}
                </dd>
              </div>
              <div>
                <dt>교과군</dt>
                <dd>{result.row.subjectGroup || "해당 없음"}</dd>
              </div>
              <div>
                <dt>이수 학점</dt>
                <dd>{result.row.credits ?? "미입력"}</dd>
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
            {result.kind === "activity" ? (
              <section aria-label="활동 기록 전체 내용">
                <h4>활동 기록</h4>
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
                          ? "해당 없음"
                          : (result.row.rank ?? "미입력")}
                      </dd>
                    </div>
                    <div>
                      <dt>성취도</dt>
                      <dd>{result.row.achievement || "미입력"}</dd>
                    </div>
                    <div>
                      <dt>원점수</dt>
                      <dd>{result.row.rawScore ?? "미입력"}</dd>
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
          </>
        )}
      </div>
    </dialog>
  );
}
