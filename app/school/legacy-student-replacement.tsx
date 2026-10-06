"use client";

import { useRef, useState } from "react";
import type { Member, Student } from "@/lib/trace/model";
import { normalizeStudentName } from "@/lib/trace/student-roster";
import { parseStudentNumber } from "@/lib/trace/student-number";

type ReplacementInput = {
  studentId: string;
  accountId: string;
  directoryRevision: number;
  year: number;
  number: string;
  name: string;
  reason: "legacy-test-roster";
  confirmed: true;
};

export function LegacyStudentReplacement({
  student,
  member,
  directoryRevision,
  visibleEntries,
  visibleFiles,
  disabled,
  run,
  onReplaced,
  canReplace,
}: {
  student: Student;
  member?: Member;
  directoryRevision: number;
  visibleEntries: number;
  visibleFiles: number;
  disabled: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
  onReplaced: (newStudentId: string) => void;
  canReplace: () => boolean;
}) {
  const [name, setName] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [preview, setPreview] = useState<ReplacementInput | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [requestId, setRequestId] = useState("");
  const executing = useRef(false);
  const eligible =
    student.status === "active" &&
    !student.replacement &&
    typeof student.accountId === "string" &&
    member?.id === student.accountId &&
    member.role === "student" &&
    member.studentId === student.id &&
    member.active &&
    typeof member.email === "string" &&
    Boolean(parseStudentNumber(student.number));
  if (!eligible) return null;
  const typed = preview ? `${preview.year}-${preview.number} ${preview.name}` : "";
  const blocked = visibleEntries > 0 || visibleFiles > 0;
  async function replace() {
    if (disabled || executing.current || !preview || confirmation !== typed || blocked) return;
    if (!canReplace()) return;
    executing.current = true;
    setSubmitted(true);
    try {
      const response = await fetch("/api/trace/school", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId,
          action: "replaceLegacyTestStudent",
          input: preview,
        }),
      });
      const result = (await response.json()) as {
        saved?: boolean;
        oldStudentId?: string;
        newStudentId?: string;
        error?: string;
      };
      if (!response.ok) {
        // A definite refusal permits a new preview. Transport failures keep the
        // exact request for receipt replay because the commit may have succeeded.
        if (response.status === 400 || response.status === 409) setSubmitted(false);
        throw new Error(result.error || "교체를 처리하지 못했습니다.");
      }
      if (
        !result.saved ||
        result.oldStudentId !== student.id ||
        typeof result.newStudentId !== "string" ||
        !/^[0-9a-f-]{36}$/.test(result.newStudentId)
      )
        throw new Error("결과를 확인하지 못했습니다. 같은 작업 번호로 다시 확인하세요.");
      onReplaced(result.newStudentId);
    } finally {
      executing.current = false;
    }
  }
  return (
    <details className="trace-card">
      <summary>이메일 테스트 명부를 새 학생 명부로 교체</summary>
      <p>
        이전 계정의 접속을 회수하고 이전 신원과 이력을 따로 보관합니다. 같은 학번에 새 영구 ID의
        미발급 명부를 만들며 자동 학급만 연결합니다.
      </p>
      <p>
        이 화면의 기록 {visibleEntries}건 · 파일 {visibleFiles}건. 전체 과거 이력의 부재를 뜻하지
        않습니다. 서버가 현재 기록·파일·검토 자료와 계정 연결을 다시 검사합니다.
      </p>
      {blocked && (
        <p role="alert">현재 자료가 있어 자동 교체할 수 없습니다. 별도 검토가 필요합니다.</p>
      )}
      {!preview ? (
        <>
          <label className="trace-field">
            새 학생 이름
            <input
              value={name}
              maxLength={80}
              disabled={disabled || blocked}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
            />
          </label>
          <button
            className="trace-button"
            type="button"
            disabled={disabled || blocked || normalizeStudentName(name) === null}
            onClick={() => {
              const normalized = normalizeStudentName(name);
              if (!normalized || !canReplace()) return;
              setRequestId(crypto.randomUUID());
              setConfirmation("");
              setPreview({
                studentId: student.id,
                accountId: student.accountId!,
                directoryRevision,
                year: student.year,
                number: student.number,
                name: normalized,
                reason: "legacy-test-roster",
                confirmed: true,
              });
            }}
          >
            교체 미리보기
          </button>
        </>
      ) : (
        <>
          <dl>
            <dt>이전 명부</dt>
            <dd>
              {student.year}-{student.number} · {student.name} · {member.email}
            </dd>
            <dt>이전 영구 ID</dt>
            <dd>{student.id}</dd>
            <dt>이전 계정 ID</dt>
            <dd>{preview.accountId}</dd>
            <dt>새 명부</dt>
            <dd>
              {preview.year}-{preview.number} · {preview.name} · 인증키 미발급
            </dd>
            <dt>작업 번호</dt>
            <dd>{requestId}</dd>
          </dl>
          <p>
            이전 명부는 ‘교체 보관된 이전 명부’로 남습니다. PDF 연결은 교체 후 학생부 가져오기에서
            따로 진행합니다.
          </p>
          <label className="trace-field">
            확인하려면 ‘{typed}’을 그대로 입력하세요
            <input
              aria-label="명부 교체 확인 문구"
              value={confirmation}
              disabled={disabled || submitted}
              onChange={(e) => setConfirmation(e.target.value)}
              autoComplete="off"
            />
          </label>
          <button
            className="trace-button"
            type="button"
            disabled={disabled || blocked || confirmation !== typed}
            onClick={() => void run(replace)}
          >
            {submitted ? "같은 작업 번호로 교체 결과 확인" : "이전 명부 보관 후 새 명부 만들기"}
          </button>
          <button
            className="trace-button"
            type="button"
            disabled={disabled || submitted}
            onClick={() => {
              setPreview(null);
              setConfirmation("");
            }}
          >
            다시 준비
          </button>
          {submitted && (
            <p role="status">
              응답이 끊기면 입력을 바꾸지 않고 같은 작업 번호로 결과를 확인하세요.
            </p>
          )}
        </>
      )}
    </details>
  );
}
