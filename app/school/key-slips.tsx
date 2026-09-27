"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Member, Student } from "@/lib/trace/model";
import { validateCustomKey } from "@/lib/trace/key-policy";
import { customKeyMessages } from "@/lib/trace/key-messages";

export function openKeySlips(studentId?: string) {
  window.dispatchEvent(new CustomEvent("trace-open-key-slips", { detail: studentId }));
}
const classId = (s: Student) => `${s.year}/${s.grade}/${s.className}`;
const classLabel = (value: string) => {
  const [year, grade, className] = value.split("/");
  return `${year}학년도 ${grade}학년 ${className}`;
};
const symbols: Record<string, string> = {
  "!": "느낌표",
  "?": "물음표",
  "@": "골뱅이",
  "&": "앤드",
  "/": "슬래시",
};
type IssuedKey = { studentId: string; loginId: string; key: string | null; custom: boolean };
type Slip = IssuedKey & { name: string; year: number; date: string };

export function KeySlips({
  students,
  members,
  disabled,
}: {
  students: Student[];
  members: Member[];
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [custom, setCustom] = useState(false);
  const [key, setKey] = useState("");
  const [releaseTrusted, setReleaseTrusted] = useState(false);
  const [slips, setSlips] = useState<Slip[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef("");
  const running = useRef(false);
  const section = useRef<HTMLElement>(null);
  const eligible = students.filter(
    (s) =>
      s.status === "active" &&
      (s.accountId === null ||
        members.some((m) => m.id === s.accountId && m.role === "student" && m.email === null)),
  );
  const classes = [...new Set(eligible.map(classId))].sort();
  const rows = eligible
    .filter((s) => classId(s) === group)
    .sort((a, b) => a.number.localeCompare(b.number));
  const targets = rows.filter((s) => selected.includes(s.id));
  const reissue = targets.some((s) => s.accountId !== null);
  const validation = custom && targets.length === 1 ? validateCustomKey(key, targets[0]) : null;
  const locked = busy || disabled || slips.length > 0;
  function changed() {
    request.current = "";
    setMessage("");
  }
  function choose(value: string, studentId?: string) {
    changed();
    setGroup(value);
    setSelected(
      studentId
        ? [studentId]
        : eligible.filter((s) => classId(s) === value && s.accountId === null).map((s) => s.id),
    );
    setKey("");
    setCustom(false);
    setReleaseTrusted(false);
  }
  useEffect(() => {
    const show = (event: Event) => {
      setOpen(true);
      if (!busy && !slips.length && !key) {
        const id = (event as CustomEvent<string | undefined>).detail;
        const student = eligible.find((s) => s.id === id);
        choose(student ? classId(student) : group || classes[0] || "", student?.id);
      }
      requestAnimationFrame(() => section.current?.scrollIntoView({ block: "start" }));
    };
    window.addEventListener("trace-open-key-slips", show);
    return () => window.removeEventListener("trace-open-key-slips", show);
  });
  useEffect(() => {
    if (!slips.length && !key && !busy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [slips.length, key, busy]);
  async function issue() {
    if (
      locked ||
      running.current ||
      !targets.length ||
      targets.length > 40 ||
      (custom && (!validation?.ok || targets.length !== 1))
    )
      return;
    if (
      reissue &&
      !window.confirm(
        "선택한 학생의 인증키를 재발급할까요? 기존 키와 로그인 세션은 사용할 수 없게 됩니다.",
      )
    )
      return;
    running.current = true;
    setBusy(true);
    setMessage("");
    request.current ||= crypto.randomUUID();
    try {
      const response = await fetch("/api/trace/school", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "issueStudentKeys",
          requestId: request.current,
          input: {
            studentIds: targets.map((s) => s.id),
            ...(reissue ? { reissue: true, releaseTrusted } : {}),
            ...(custom ? { key } : {}),
          },
        }),
      });
      const result = (await response.json()) as {
        keys?: IssuedKey[];
        withheld?: boolean;
        error?: string;
      };
      if (!response.ok) throw new Error(result.error || "발급하지 못했습니다.");
      setKey("");
      request.current = "";
      setSelected([]);
      if (result.withheld) {
        setMessage("발급은 완료됐지만 키를 다시 보여 줄 수 없습니다. 재발급하세요.");
      } else {
        setSlips(
          (result.keys ?? [])
            .filter((k) => !k.custom && k.key !== null)
            .map((k) => {
              const student = targets.find((s) => s.id === k.studentId)!;
              return {
                ...k,
                name: student.name,
                year: student.year,
                date: new Date().toLocaleDateString("ko-KR"),
              };
            }),
        );
        setMessage(
          custom
            ? "직접 지정한 인증키를 저장했습니다. 입력한 키는 다시 표시하지 않습니다."
            : "발급한 쪽지를 인쇄한 뒤 화면에서 지우세요.",
        );
      }
      window.dispatchEvent(new Event("trace-roster-saved"));
    } catch (error) {
      setMessage(
        (error as Error).message + " 같은 입력으로 다시 누르면 같은 요청 번호로 확인합니다.",
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="trace-card" ref={section}>
      <button className="trace-button" onClick={() => openKeySlips()}>
        학급 인증키 발급
      </button>
      {open && (
        <>
          <h2>학생 인증키 발급·재발급</h2>
          <fieldset disabled={locked}>
            <label>
              학급{" "}
              <select value={group} onChange={(e) => choose(e.target.value)}>
                <option value="">학급 선택</option>
                {classes.map((value) => (
                  <option key={value} value={value}>
                    {classLabel(value)}
                  </option>
                ))}
              </select>
            </label>
            <p>미발급 학생을 기본 선택합니다. 한 번에 최대 40명까지 발급할 수 있습니다.</p>
            {rows.map((s) => (
              <label key={s.id} style={{ display: "block" }}>
                <input
                  type="checkbox"
                  checked={selected.includes(s.id)}
                  onChange={(e) => {
                    changed();
                    setSelected(
                      e.target.checked ? [...selected, s.id] : selected.filter((id) => id !== s.id),
                    );
                    setCustom(false);
                    setKey("");
                    setReleaseTrusted(false);
                  }}
                />{" "}
                {s.number} {s.name} · {s.accountId === null ? "미발급" : "발급됨"}
              </label>
            ))}
            <p>선택 {targets.length}명</p>
            <label>
              <input
                type="checkbox"
                checked={custom}
                disabled={targets.length !== 1}
                onChange={(e) => {
                  changed();
                  setCustom(e.target.checked);
                  setKey("");
                }}
              />{" "}
              한 명의 인증키 직접 지정
            </label>
            {custom && (
              <label style={{ display: "block" }}>
                직접 지정할 인증키
                <input
                  type="password"
                  autoComplete="new-password"
                  spellCheck={false}
                  value={key}
                  onChange={(e) => {
                    changed();
                    setKey(e.target.value);
                  }}
                />
                {validation && !validation.ok && (
                  <span role="alert">{customKeyMessages[validation.reason]}</span>
                )}
              </label>
            )}
            {reissue && (
              <label style={{ display: "block" }}>
                <input
                  type="checkbox"
                  checked={releaseTrusted}
                  onChange={(e) => {
                    changed();
                    setReleaseTrusted(e.target.checked);
                  }}
                />{" "}
                기존 신뢰 기기도 해제
              </label>
            )}
            <button
              className="trace-button"
              disabled={!targets.length || targets.length > 40 || (custom && !validation?.ok)}
              onClick={() => void issue()}
            >
              {reissue ? "선택 학생 재발급" : "선택 학생 발급"}
            </button>
          </fieldset>
          {message && <p role="status">{message}</p>}
          {!!slips.length && (
            <div className="trace-toolbar">
              <button className="trace-button" onClick={() => window.print()}>
                쪽지 인쇄
              </button>
              <button
                className="trace-button"
                onClick={() => {
                  setSlips([]);
                  setKey("");
                  setMessage("");
                }}
              >
                인쇄 완료·화면에서 지우기
              </button>
            </div>
          )}
        </>
      )}
      {!!slips.length &&
        createPortal(
          <div className="trace-key-slips-print">
            <style>{`
        .trace-key-slips-print { background: white; color: black; padding: 20px; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: 12px; }
        .trace-key-slips-print > h2 { grid-column: 1 / -1; }
        .trace-key-slip { border: 1px dashed #555; padding: 16px; break-inside: avoid; }
        @media print {
          body > :not(.trace-key-slips-print) { display: none !important; }
          .trace-key-slips-print { display: grid !important; grid-template-columns: repeat(2, 1fr); padding: 0; }
          .trace-key-slips-print, .trace-key-slips-print * { visibility: visible !important; }
          .trace-key-slips-print > h2 { display: none; }
        }
      `}</style>
            <h2>인증키 쪽지 인쇄 미리보기</h2>
            {slips.map((s) => (
              <article className="trace-key-slip" key={s.studentId}>
                <h3>
                  {s.year}학년도 · {s.name}
                </h3>
                <p>아이디: {s.loginId}</p>
                <p>
                  인증키:{" "}
                  <strong style={{ fontFamily: "monospace", fontSize: "1.5em" }}>
                    {s.key?.match(/.{1,4}/g)?.join(" ")}
                  </strong>
                </p>
                <p>발급일: {s.date}</p>
                <p>
                  {Object.entries(symbols)
                    .filter(([symbol]) => s.key?.includes(symbol))
                    .map(([symbol, name]) => `${symbol} ${name}`)
                    .join(" · ")}
                </p>
                <p>
                  영문 대소문자 구분 없음 · 진급해도 키 유지 · 잃어버리면 담임 선생님을 통해 재발급
                </p>
              </article>
            ))}
          </div>,
          document.body,
        )}
    </section>
  );
}
