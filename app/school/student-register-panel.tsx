"use client";

import { useRef, useState } from "react";
import type { Student } from "@/lib/trace/model";
import { parseStudentNumber } from "@/lib/trace/student-number";
import { parseStudentPaste, planRegistration, splitRegistration } from "@/lib/trace/student-roster";

const messages: Record<string, string> = {
  YEAR_OUT_OF_RANGE: "재학생의 학년도부터 다음 학년도까지 선택하세요.",
  INVALID_ROWS: "학번과 이름의 형식을 확인하세요.",
  DUPLICATE_NUMBERS: "입력 안에 같은 학번이 여러 번 있습니다.",
  NAME_CONFLICT: "기존 학생과 이름이 다른 학번을 확인하세요.",
  ALIAS_RETIRED: "과거에 사용한 학번은 다시 배정할 수 없습니다.",
  NUMBER_TAKEN: "다른 재학생이 사용 중인 학번입니다.",
  GROUP_CONFLICT: "같은 번호의 그룹이 자동 학급 규칙과 다릅니다. 그룹 설정을 확인하세요.",
  REQUEST_REUSED: "작업 번호가 다른 입력에 사용됐습니다. 입력을 확인하고 새로 미리보기 하세요.",
};
type Snapshot = { students: Student[] };
type Plan = ReturnType<typeof planRegistration>;

export function StudentRegisterPanel({
  disabled,
  reload,
  initial,
  onComplete,
}: {
  disabled: boolean;
  reload: () => Promise<void>;
  initial?: { year: number; paste: string };
  onComplete?: () => Promise<void>;
}) {
  const [year, setYear] = useState(initial?.year ?? new Date().getFullYear());
  const [paste, setPaste] = useState(initial?.paste ?? "");
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [classGroups, setClassGroups] = useState(true);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(0);
  const job = useRef("");
  const running = useRef(false);
  const parsed = parseStudentPaste(paste);
  const rows = [
    ...parsed.rows,
    ...(number || name ? [{ number: number.trim(), name: name.trim() }] : []),
  ];
  const invalid =
    !plan ||
    plan.yearOutOfRange ||
    parsed.errors.length > 0 ||
    plan.invalid.length > 0 ||
    plan.duplicates.length > 0 ||
    plan.nameConflicts.length > 0 ||
    plan.retired.length > 0 ||
    !rows.length;
  function changed() {
    job.current = crypto.randomUUID();
    setPlan(null);
    setDone(0);
    setMessage("");
  }
  async function preview() {
    if (disabled || running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/trace/school?archive=true", { cache: "no-store" });
      const data = (await response.json()) as Snapshot & { error?: string };
      if (!response.ok) throw new Error(data.error || "명부를 읽지 못했습니다.");
      setPlan(
        planRegistration(
          { students: data.students.filter((s) => s.status === "active") },
          data.students.filter((s) => s.status === "graduated"),
          year,
          rows,
        ),
      );
      if (!job.current) job.current = crypto.randomUUID();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  async function register() {
    if (disabled || running.current || invalid) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    const parts = splitRegistration(rows, job.current);
    try {
      for (let i = done; i < parts.length; i++) {
        const response = await fetch("/api/trace/school", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "registerStudents",
            requestId: parts[i].requestId,
            input: { year, students: parts[i].students, classGroups },
          }),
        });
        const result = (await response.json()) as { error?: string; code?: string };
        if (!response.ok)
          throw new Error(
            [
              messages[result.code || ""] || result.error || "등록하지 못했습니다.",
              response.status === 409 || response.status === 503
                ? "입력을 보존했습니다. 충돌·점검 상태를 확인한 뒤 같은 작업 번호로 재시도하세요."
                : "입력을 확인하세요.",
            ].join(" "),
          );
        setDone(i + 1);
        await reload();
      }
      setMessage("학생 등록을 완료했습니다. 인증키 발급 전에는 로그인할 수 없습니다.");
      await onComplete?.();
    } catch (error) {
      setMessage(
        (error as Error).message +
          " 입력을 바꾸지 않고 다시 누르면 같은 작업 번호로 이어서 처리합니다.",
      );
      await reload();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  const counts = new Map<string, number>();
  for (const row of rows) {
    const p = parseStudentNumber(row.number);
    if (p) {
      const label = `${p.grade}학년 ${p.className}`;
      counts.set(label, (counts.get(label) || 0) + 1);
    }
  }
  return (
    <section className="trace-card" style={{ minWidth: 0, overflowWrap: "anywhere" }}>
      <h2>학생 등록</h2>
      <p>학년도·학번·이름으로 등록합니다. 인증키는 별도로 발급합니다.</p>
      <fieldset
        disabled={disabled || busy}
        style={{ minWidth: 0, border: 0, padding: 0 }}
        onChange={changed}
      >
        <label className="trace-field">
          <span>학년도</span>
          <input
            type="number"
            min={2000}
            max={2100}
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          />
        </label>
        <label className="trace-field">
          <span>학번,이름 붙여넣기 (쉼표 또는 탭 구분)</span>
          <textarea
            rows={6}
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            style={{ width: "100%", minWidth: 0, boxSizing: "border-box" }}
          />
        </label>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
            gap: 12,
          }}
        >
          <label className="trace-field">
            <span>한 명 추가 · 학번</span>
            <input value={number} maxLength={10} onChange={(e) => setNumber(e.target.value)} />
          </label>
          <label className="trace-field">
            <span>한 명 추가 · 이름</span>
            <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
          </label>
        </div>
        <label>
          <input
            type="checkbox"
            checked={classGroups}
            onChange={(e) => setClassGroups(e.target.checked)}
          />{" "}
          자동 학급 그룹에 배정
        </label>
      </fieldset>
      <button
        className="trace-button"
        disabled={disabled || busy || done > 0}
        onClick={() => void preview()}
      >
        미리보기
      </button>
      {parsed.errors.length > 0 && <p>해석 실패 원문 행: {parsed.errors.join(", ")}</p>}
      {plan && (
        <div aria-live="polite">
          <p>
            추가 {plan.add.length}명 · 건너뛰기 {plan.skip.length}명
          </p>
          <p>{[...counts].map(([label, count]) => `${label} ${count}명`).join(" · ")}</p>
          {plan.yearOutOfRange && <p>{messages.YEAR_OUT_OF_RANGE}</p>}
          {plan.skip.length > 0 && <p>건너뛸 학번: {plan.skip.join(", ")}</p>}
          {plan.invalid.length > 0 && (
            <p>
              형식 오류 입력 행 (머리글·빈 줄·해석 실패 행 제외):{" "}
              {plan.invalid.map((i) => i + 1).join(", ")}
            </p>
          )}
          {plan.duplicates.length > 0 && <p>중복 학번: {plan.duplicates.join(", ")}</p>}
          {plan.nameConflicts.length > 0 && <p>이름 충돌 학번: {plan.nameConflicts.join(", ")}</p>}
          {plan.retired.length > 0 && <p>재사용 금지 학번: {plan.retired.join(", ")}</p>}
          <button
            className="trace-button"
            disabled={disabled || busy || Boolean(invalid) || done === Math.ceil(rows.length / 500)}
            onClick={() => void register()}
          >
            등록 / 같은 작업 재시도
          </button>
          <p>
            완료한 묶음: {done} / {Math.ceil(rows.length / 500)} (최대 500명씩 저장)
          </p>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
